"""Home Phase 04 (12.12.2026): Wiederholung von Haushaltsaufgaben. Verbindlich beschrieben in
docs/home/HOME_RECURRENCE_RULES.md. Reine Funktionen auf Datumswerten – keine Datenbank, keine „Engine“ neben
core/recurrence.py (einfache Intervalle) und core/rrule.py (RFC-5545-Regeln), die hier nur angewendet werden.

Zwei Modelle:
- **Kalender** (`kalender`): Termine liegen auf einer festen Regel ab `recurrence_start` (jeden Montag, jeden zweiten
  Samstag, am 1. des Monats, alle 3 Tage …). Erledigen rückt auf den nächsten regulären Termin NACH dem späteren von
  regulärem Termin und heute – verspätetes Erledigen verschiebt die Serie nicht, verpasste Termine werden nicht
  nachgeholt (keine Rückstau-Datensätze).
- **Erledigung** (`erledigung`): der nächste Termin ist der (lokale) Erledigungstag plus Intervall (alle 7 Tage,
  3 Monate nach der letzten Reinigung …).

Monatsende/Schaltjahr: Monatsintervalle werden immer vom Startdatum gezählt und auf das Monatsende begrenzt
(31.01. → 28./29.02. → 31.03.); jährlich ab dem 29.02. ist in Nicht-Schaltjahren der 28.02. Beim Modell „Erledigung“
zählt der Erledigungstag (31.01. erledigt + 1 Monat = 28./29.02.).

Es wird nie unbegrenzt erzeugt: höchstens `MAX_PREVIEW` Termine je Vorschau, Suche höchstens `SEARCH_YEARS` Jahre.
"""

from __future__ import annotations

from datetime import date, datetime, time, timedelta
from zoneinfo import ZoneInfo

from django.conf import settings

from core import rrule
from core.recurrence import add_months, nth

CALENDAR = 'kalender'
COMPLETION = 'erledigung'
MAX_PREVIEW = 12
SEARCH_YEARS = 10
# Erlaubte Teile einer eigenen Regel: kein COUNT/UNTIL – eine Haushaltsroutine läuft, bis sie pausiert, archiviert oder
# gelöscht wird. Eigene Regeln nur „Nach Kalender“.
ALLOWED_PARTS = {'FREQ', 'INTERVAL', 'BYDAY', 'BYMONTHDAY', 'BYMONTH', 'BYSETPOS'}
MAX_DAYS = 365
MAX_MONTHS = 24


def zone() -> ZoneInfo:
    return ZoneInfo(settings.TIME_ZONE)


def validate_rule(text: str) -> str:
    """Eigene Kalenderregel prüfen und normalisieren (rrule.RuleError mit verständlicher Meldung)."""
    normalized = rrule.validate(text)
    parts = set(rrule.parse(normalized))
    extra = parts - ALLOWED_PARTS
    if extra:
        raise rrule.RuleError(f'Nicht vorgesehen für Haushaltsroutinen: {", ".join(sorted(extra))}.')
    return normalized


def interval_mirror(rule_text: str) -> tuple[int | None, int | None]:
    """Ungefährer Rhythmus einer eigenen Regel für Kennzahlen und Vorschläge, die nur „alle N Tage/Monate“ kennen
    (Serie, Verbindungen): DAILY → Tage, WEEKLY → 7·Tage, MONTHLY → Monate, YEARLY → 12·Monate."""
    rule = rrule.parse(rule_text)
    step = int(rule.get('INTERVAL', '1'))
    freq = rule.get('FREQ')
    if freq == 'DAILY':
        return min(step, MAX_DAYS), None
    if freq == 'WEEKLY':
        return min(7 * step, MAX_DAYS), None
    if freq == 'MONTHLY':
        return None, min(step, MAX_MONTHS)
    return None, min(12 * step, MAX_MONTHS)


def _calendar_dates(start: date, rule_text: str, days: int | None, months: int | None, lower: date, count: int) -> list[date]:
    """Bis zu `count` reguläre Termine ≥ `lower` einer Kalenderserie ab `start`."""
    if rule_text:
        tz = zone()
        # 12:00 statt Mitternacht: kein Tageswechsel durch Sommerzeit-Lücken
        first = datetime.combine(start, time(12)).replace(tzinfo=tz)
        lower_dt = datetime.combine(max(lower, start), time(0)).replace(tzinfo=tz)
        upper = datetime.combine(max(lower, start) + timedelta(days=366 * SEARCH_YEARS), time(23, 59)).replace(tzinfo=tz)
        found = rrule.expand(first, rrule.parse(rule_text), upper, count + 400, window_start=lower_dt) or []
        return [moment.date() for moment in found if moment.date() >= lower][:count]
    if not (days or months):
        return []
    out: list[date] = []
    step = 0
    if lower > start:
        # Direkt in die Nähe springen statt Jahre durchzuzählen.
        step = max(0, (lower - start).days // days - 1) if days else max(0, ((lower.year - start.year) * 12 + lower.month - start.month) // months - 1)
    while len(out) < count and step < 100_000:
        day = nth(start, days, months, step)
        if day >= lower:
            out.append(day)
        step += 1
    return out


def first_on_or_after(start: date, rule_text: str, days: int | None, months: int | None, day: date) -> date | None:
    found = _calendar_dates(start, rule_text, days, months, day, 1)
    return found[0] if found else None


def next_calendar(start: date, rule_text: str, days: int | None, months: int | None, after: date) -> date | None:
    """Erster regulärer Termin strikt nach `after`."""
    return first_on_or_after(start, rule_text, days, months, after + timedelta(days=1))


def after_completion(done_on: date, days: int | None, months: int | None) -> date:
    """Modell „Erledigung“: Erledigungstag + Intervall (Monate auf das Monatsende begrenzt)."""
    if days:
        return done_on + timedelta(days=days)
    return add_months(done_on, months or 1)


def preview(start: date | None, rule_text: str, days: int | None, months: int | None, mode: str, due: date | None,
            from_day: date, count: int = 5) -> list[date]:
    """Die nächsten Termine zur Anzeige (höchstens MAX_PREVIEW). „Erledigung“ kennt nur den aktuellen Termin – die
    folgenden hängen davon ab, wann erledigt wird; gezeigt wird der Rhythmus ab dem aktuellen Termin, falls pünktlich."""
    count = max(1, min(count, MAX_PREVIEW))
    if mode == CALENDAR and start:
        # Ein verschobenes Vorkommen steht vorn; danach die regulären Termine nach dem aktuellen.
        out = [due] if due and due >= from_day else []
        lower = max(from_day, (due + timedelta(days=1)) if due else from_day)
        for day in _calendar_dates(start, rule_text, days, months, lower, count):
            if day not in out:
                out.append(day)
        return out[:count]
    if mode == COMPLETION and due:
        out = [due]
        while len(out) < count:
            out.append(after_completion(out[-1], days, months))
        return out
    return [due] if due else []
