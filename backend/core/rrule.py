"""Wiederholungsregeln nach RFC 5545 (RRULE) – eine gemeinsame Logik für eigene Termine (organisation/services.py) und
Kalender-Abos (organisation/subscriptions.py). Seit Planner Phase 02 (08.12.2026) hier statt nur im Abo-Code.

Unterstützt: FREQ=DAILY/WEEKLY/MONTHLY/YEARLY mit INTERVAL, COUNT, UNTIL, WKST (ignoriert, Woche beginnt Montag),
BYDAY (bei MONTHLY/YEARLY auch mit Rang wie 1MO oder -1FR), BYMONTHDAY, BYMONTH und BYSETPOS. Nicht unterstützt:
BYYEARDAY, BYWEEKNO, BYHOUR/BYMINUTE/BYSECOND, FREQ unter einem Tag.

Zeit und Zeitzonen: Vorkommen behalten die lokale Uhrzeit des Beginns in dessen Zeitzone (IANA, ZoneInfo), auch über
die Sommerzeit-Umstellung. Fällt die Uhrzeit in eine Lücke (z. B. 02:30 am Tag der Umstellung auf Sommerzeit), gilt
nach RFC 5545 § 3.3.5 der Versatz vor der Lücke – das Vorkommen liegt dann effektiv eine Stunde später (03:30). Ist die
Uhrzeit doppelt (Umstellung auf Winterzeit), gilt das erste Vorkommen (`fold=0`).

Begrenzung: Es wird nie unbegrenzt in die Zukunft erzeugt. `expand` arbeitet nur bis `window_end`, höchstens `limit`
Vorkommen und höchstens MAX_STEPS Perioden; ohne COUNT springt es direkt in die Nähe von `window_start`.
"""

from __future__ import annotations

import calendar
import re
from datetime import date, datetime, timedelta, timezone as dt_timezone
from zoneinfo import ZoneInfo

WEEKDAYS = {'MO': 0, 'TU': 1, 'WE': 2, 'TH': 3, 'FR': 4, 'SA': 5, 'SU': 6}
FREQUENCIES = ('DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY')
SUPPORTED = {'FREQ', 'INTERVAL', 'COUNT', 'UNTIL', 'WKST', 'BYDAY', 'BYMONTHDAY', 'BYMONTH', 'BYSETPOS'}
MAX_STEPS = 5000
MAX_COUNT = 1000
MAX_INTERVAL = 999


class RuleError(ValueError):
    """Verständliche Meldung, warum eine Regel nicht angenommen wird."""


def parse(text: str) -> dict[str, str]:
    """„FREQ=WEEKLY;BYDAY=MO,WE“ (auch mit Präfix „RRULE:“) → {'FREQ': 'WEEKLY', 'BYDAY': 'MO,WE'}."""
    body = (text or '').strip()
    if body.upper().startswith('RRULE:'):
        body = body[6:]
    rule: dict[str, str] = {}
    for part in body.upper().split(';'):
        if not part.strip():
            continue
        if '=' not in part:
            raise RuleError('Die Wiederholungsregel ist unvollständig.')
        key, value = part.split('=', 1)
        if key.strip() in rule:
            raise RuleError(f'{key.strip()} steht doppelt in der Regel.')
        rule[key.strip()] = value.strip()
    return rule


def ints(value: str, low: int, high: int) -> list[int] | None:
    """„1,15,-1“ → [1, 15, -1]; None bei ungültigen Werten (dann wird die Regel nicht geraten)."""
    try:
        numbers = [int(v) for v in value.split(',') if v.strip()]
    except ValueError:
        return None
    return numbers if numbers and all(low <= abs(n) <= high and n != 0 for n in numbers) else None


def byday(value: str) -> list[tuple[int | None, int]] | None:
    """„MO,WE“ → [(None, 0), (None, 2)]; „1MO,-1FR“ → [(1, 0), (-1, 4)]."""
    specs = []
    for part in value.split(','):
        m = re.match(r'^([+-]?\d{1,2})?(MO|TU|WE|TH|FR|SA|SU)$', part.strip())
        if not m:
            return None
        specs.append((int(m[1]) if m[1] else None, WEEKDAYS[m[2]]))
    return specs


def month_days(year: int, month: int, monthdays: list[int] | None, weekdays: list[tuple[int | None, int]] | None, default_day: int) -> list[date]:
    """Tage eines Monats nach BYMONTHDAY bzw. BYDAY (mit Rang wie „1MO“ oder „-1FR“); ungültige Tage entfallen (RFC 5545)."""
    last = calendar.monthrange(year, month)[1]
    days: set[int] = set()
    if monthdays:
        days |= {d if d > 0 else last + 1 + d for d in monthdays}
    elif weekdays:
        for rank, weekday in weekdays:
            matches = [d for d in range(1, last + 1) if date(year, month, d).weekday() == weekday]
            if rank is None:
                days |= set(matches)
            elif 1 <= abs(rank) <= len(matches):
                days.add(matches[rank - 1] if rank > 0 else matches[rank])
    else:
        days.add(default_day)
    return [date(year, month, d) for d in sorted(days) if 1 <= d <= last]


def parse_until(value: str, zone) -> datetime | None:
    """UNTIL als Datum (ganzer Tag zählt) oder Datum-Zeit (lokal oder mit Z) → aware datetime."""
    m = re.match(r'^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?$', value.strip())
    if not m:
        return None
    try:
        if m[4] is None:
            return datetime(int(m[1]), int(m[2]), int(m[3]), 23, 59, 59, tzinfo=zone)
        wall = datetime(int(m[1]), int(m[2]), int(m[3]), int(m[4]), int(m[5]), int(m[6] or 0))
        return wall.replace(tzinfo=dt_timezone.utc) if m[7] else wall.replace(tzinfo=zone)
    except ValueError:
        return None


def format_until(moment: datetime) -> str:
    """aware datetime → UNTIL in UTC (RFC 5545 verlangt UTC, wenn DTSTART eine Zeitzone hat)."""
    return moment.astimezone(dt_timezone.utc).strftime('%Y%m%dT%H%M%SZ')


def validate(text: str) -> str:
    """Prüft eine Regel für eigene Termine und gibt sie normalisiert zurück (Schlüssel in fester Reihenfolge).
    Strenger als `expand`: unbekannte Teile werden abgelehnt statt ignoriert, COUNT und INTERVAL sind begrenzt."""
    rule = parse(text)
    unknown = set(rule) - SUPPORTED
    if unknown:
        raise RuleError(f'Nicht unterstützt: {", ".join(sorted(unknown))}.')
    if rule.get('FREQ') not in FREQUENCIES:
        raise RuleError('FREQ muss DAILY, WEEKLY, MONTHLY oder YEARLY sein.')
    if 'COUNT' in rule and 'UNTIL' in rule:
        raise RuleError('COUNT und UNTIL dürfen nicht zusammen stehen.')
    for key, high in (('INTERVAL', MAX_INTERVAL), ('COUNT', MAX_COUNT)):
        if key in rule:
            if not rule[key].isdigit() or not 1 <= int(rule[key]) <= high:
                raise RuleError(f'{key} muss eine Zahl von 1 bis {high} sein.')
    if 'UNTIL' in rule and parse_until(rule['UNTIL'], ZoneInfo('UTC')) is None:
        raise RuleError('UNTIL ist kein gültiges Datum.')
    if 'BYDAY' in rule:
        days = byday(rule['BYDAY'])
        if days is None:
            raise RuleError('BYDAY ist ungültig.')
        if rule['FREQ'] in ('DAILY', 'WEEKLY') and any(rank is not None for rank, _ in days):
            raise RuleError('Ein Rang wie 1MO ist nur bei MONTHLY oder YEARLY möglich.')
    if 'BYMONTHDAY' in rule and ints(rule['BYMONTHDAY'], 1, 31) is None:
        raise RuleError('BYMONTHDAY ist ungültig.')
    if 'BYMONTH' in rule and (ints(rule['BYMONTH'], 1, 12) is None or rule['BYMONTH'].count('-')):
        raise RuleError('BYMONTH ist ungültig.')
    if 'BYSETPOS' in rule:
        if ints(rule['BYSETPOS'], 1, 366) is None:
            raise RuleError('BYSETPOS ist ungültig.')
        if rule['FREQ'] not in ('MONTHLY', 'YEARLY'):
            raise RuleError('BYSETPOS ist nur bei MONTHLY oder YEARLY möglich.')
    order = ['FREQ', 'INTERVAL', 'COUNT', 'UNTIL', 'BYMONTH', 'BYMONTHDAY', 'BYDAY', 'BYSETPOS', 'WKST']
    return ';'.join(f'{key}={rule[key]}' for key in order if key in rule)


def simple_rule(choice: str, first: date) -> dict[str, str]:
    """Die einfachen Rhythmen (täglich/wöchentlich/monatlich/jährlich) als Regel – so verhält sich „monatlich am 31.“
    wie bisher (letzter Tag kürzerer Monate) statt diese Monate nach RFC 5545 auszulassen."""
    if choice == 'daily':
        return {'FREQ': 'DAILY'}
    if choice == 'weekly':
        return {'FREQ': 'WEEKLY'}
    if choice == 'monthly':
        if first.day <= 28:
            return {'FREQ': 'MONTHLY'}
        return {'FREQ': 'MONTHLY', 'BYMONTHDAY': ','.join(str(d) for d in range(28, first.day + 1)), 'BYSETPOS': '-1'}
    if choice == 'yearly':
        if first.month == 2 and first.day == 29:
            return {'FREQ': 'YEARLY', 'BYMONTH': '2', 'BYMONTHDAY': '28,29', 'BYSETPOS': '-1'}
        return {'FREQ': 'YEARLY'}
    raise RuleError('Unbekannter Rhythmus.')


def _skip(first: datetime, freq: str, interval: int, window_start: datetime | None) -> int:
    """Wie viele Perioden ohne Treffer im Fenster übersprungen werden können (nur ohne COUNT sinnvoll)."""
    if window_start is None:
        return 0
    lower = window_start.astimezone(first.tzinfo).replace(tzinfo=None)
    wall = first.replace(tzinfo=None)
    if lower <= wall:
        return 0
    if freq == 'DAILY':
        periods = (lower.date() - wall.date()).days // interval
    elif freq == 'WEEKLY':
        periods = (lower.date() - wall.date()).days // (7 * interval)
    elif freq == 'MONTHLY':
        periods = ((lower.year - wall.year) * 12 + lower.month - wall.month) // interval
    else:
        periods = (lower.year - wall.year) // interval
    return max(0, periods - 1)


def expand(first: datetime, rule: dict[str, str], window_end: datetime, limit: int, window_start: datetime | None = None) -> list[datetime] | None:
    """Beginn aller Vorkommen ab `first` bis `window_end` (COUNT zählt ab dem ersten Termin) — None, wenn die Regel nicht
    unterstützt ist (dann erscheint nur der erste Termin). `first` ist aware; die Uhrzeit gilt in dessen Zeitzone."""
    freq = rule.get('FREQ')
    if freq not in FREQUENCIES or set(rule) - SUPPORTED:
        return None
    try:
        interval = max(1, int(rule.get('INTERVAL', '1')))
        count = int(rule['COUNT']) if 'COUNT' in rule else None
    except ValueError:
        return None
    until = None
    if 'UNTIL' in rule:
        until = parse_until(rule['UNTIL'], first.tzinfo)
        if until is None:
            return None
    weekdays = byday(rule['BYDAY']) if 'BYDAY' in rule else None
    monthdays = ints(rule['BYMONTHDAY'], 1, 31) if 'BYMONTHDAY' in rule else None
    months = ints(rule['BYMONTH'], 1, 12) if 'BYMONTH' in rule else None
    setpos = ints(rule['BYSETPOS'], 1, 366) if 'BYSETPOS' in rule else None
    if ('BYDAY' in rule and weekdays is None) or ('BYMONTHDAY' in rule and monthdays is None) \
            or ('BYMONTH' in rule and (months is None or any(m < 0 for m in months))) or ('BYSETPOS' in rule and setpos is None):
        return None
    if weekdays and freq in ('DAILY', 'WEEKLY') and any(rank is not None for rank, _ in weekdays):
        return None  # Rang („1MO“) nur bei Monat/Jahr sinnvoll
    if setpos and freq not in ('MONTHLY', 'YEARLY'):
        return None

    wall = first.replace(tzinfo=None)
    zone = first.tzinfo
    clock = wall.time()
    result: list[datetime] = []

    def period_dates(step: int) -> list[date]:
        if freq == 'DAILY':
            day = wall.date() + timedelta(days=step * interval)
            ok = (not weekdays or day.weekday() in {w for _, w in weekdays}) and (not months or day.month in months)
            return [day] if ok else []
        if freq == 'WEEKLY':
            week_start = wall.date() - timedelta(days=wall.weekday()) + timedelta(weeks=step * interval)
            chosen = sorted({w for _, w in weekdays}) if weekdays else [wall.weekday()]
            return [d for d in (week_start + timedelta(days=w) for w in chosen) if not months or d.month in months]
        if freq == 'MONTHLY':
            index = wall.month - 1 + step * interval
            year, month = wall.year + index // 12, index % 12 + 1
            if months and month not in months:
                return []
            days = month_days(year, month, monthdays, weekdays, wall.day)
        else:  # YEARLY
            year = wall.year + step * interval
            days = [d for m in (months or [wall.month]) for d in month_days(year, m, monthdays, weekdays, wall.day)]
        if setpos:
            picked = {days[p - 1] if p > 0 else days[p] for p in setpos if 1 <= abs(p) <= len(days)}
            days = sorted(picked)
        return days

    begin = 0 if count is not None else _skip(first, freq, interval, window_start)
    for step in range(begin, begin + MAX_STEPS):
        candidates = period_dates(step)
        if candidates and datetime.combine(candidates[0], clock).replace(tzinfo=zone) > window_end:
            break
        for day in candidates:
            moment = datetime.combine(day, clock)
            if moment < wall:
                continue
            # fold=0 (Standard): doppelte Uhrzeit → erstes Vorkommen; Lücke → Versatz vor der Lücke (RFC 5545 § 3.3.5)
            aware = moment.replace(tzinfo=zone)
            if (until and aware > until) or aware > window_end or (count is not None and len(result) >= count) or len(result) >= limit:
                return result
            result.append(aware)
    return result
