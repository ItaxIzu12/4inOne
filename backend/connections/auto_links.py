"""Connection Engine V2 — abgeleitete Verbindungen (01.11.2026, docs/CONNECTION_ENGINE_V2_AUDIT.md).

Grundregel (Entscheidung „A: abgeleitet“): Es gibt genau EINE Quelle (Vertrag, Gerät, Reise, Sparziel, Haushalt).
Was in Finanzen („Geplant“) oder Organisation (Kalender, Aufgaben) erscheint, wird bei jedem Lesen aus dieser Quelle
berechnet. Daraus folgen die Engine-Regeln ohne Abgleich-Code:

- UPDATE: Ändert sich die Quelle, ändert sich alles Abgeleitete beim nächsten Lesen — nur für die Zukunft, weil
  Finanzen „Geplant“ nur für den laufenden und künftige Monate rechnet; gebuchte Ausgaben sind nie betroffen.
- IDEMPOTENZ/CONCURRENCY: je Person, Art und Quelle höchstens eine AutoLink-Zeile (Datenbank-Constraint); erneutes
  Anlegen liefert dieselbe Zeile. Abgeleitete Einträge können sich nicht verdoppeln, weil sie nicht gespeichert sind.
- KONFLIKTE: Es gibt keine Kopie, die jemand von Hand ändern könnte — geändert wird an der Quelle.
- PAUSE: nichts erscheint, die Einstellung bleibt. UNLINK: Zeile weg, Protokoll bleibt; echte Buchungen, Termine und
  Aufgaben werden nie angefasst.
- RECHTE: Die Quelle wird bei jedem Lesen gegen IHRE Regel geprüft (connections/registry.py). Wer den Zugang verliert
  (Haushalt verlassen, aus Reise entfernt), sieht ab sofort nichts mehr davon. Vertragsbeträge nur für die Person,
  die sie eingetragen hat (haushalt.services.can_see_cost).
- KEINE ERFUNDENEN DATEN: Erinnerungen nur mit bestätigten Angaben (Vertragsende UND Kündigungsfrist, eingetragener
  Wartungstermin, Zieldatum). Fehlt etwas, sagt `problem`, was — es wird nichts geraten.
"""

from __future__ import annotations

import calendar
from dataclasses import dataclass
from datetime import date, timedelta
from decimal import Decimal

from django.db import IntegrityError, transaction
from django.utils import timezone

from connections.models import AutoAction, AutoKind, AutoLink, AutoLinkEvent, AutoStatus, HiddenDerivedItem, ObjectType
from connections.registry import KINDS
from core.invitations import display_name
from core.models import federal_state_for
from reisen.booking_moments import place_day

SOURCE_TYPE = {
    AutoKind.CONTRACT_FINANCE: ObjectType.CONTRACT,
    AutoKind.CONTRACT_REMINDER: ObjectType.CONTRACT,
    AutoKind.DEVICE_MAINTENANCE: ObjectType.DEVICE,
    AutoKind.TRIP_CALENDAR: ObjectType.TRIP,
    AutoKind.TRIP_ITINERARY: ObjectType.TRIP,
    AutoKind.TRIP_FINANCE: ObjectType.TRIP,
    AutoKind.TRIP_ABSENCE: ObjectType.TRIP,
    AutoKind.SAVINGS_REMINDER: ObjectType.SAVINGS_GOAL,
    AutoKind.PAYMENT_CALENDAR: ObjectType.PAYMENT_RULE,
    AutoKind.HOUSEHOLD_TASKS: 'HOUSEHOLD',
}
# Welche Verbindungen eine Quelle anbietet (Reihenfolge = Anzeige)
KINDS_FOR_SOURCE = {
    ObjectType.CONTRACT: [AutoKind.CONTRACT_FINANCE, AutoKind.CONTRACT_REMINDER],
    ObjectType.DEVICE: [AutoKind.DEVICE_MAINTENANCE],
    ObjectType.TRIP: [AutoKind.TRIP_CALENDAR, AutoKind.TRIP_ITINERARY, AutoKind.TRIP_FINANCE, AutoKind.TRIP_ABSENCE],
    ObjectType.SAVINGS_GOAL: [AutoKind.SAVINGS_REMINDER],
    ObjectType.PAYMENT_RULE: [AutoKind.PAYMENT_CALENDAR],
    'HOUSEHOLD': [AutoKind.HOUSEHOLD_TASKS],
}
MONTHS = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember']


class AutoLinkError(Exception):
    def __init__(self, message: str, status: int = 400):
        super().__init__(message)
        self.message = message
        self.status = status


# --------------------------------------------------------------------------- Quellen und Rechte


def _household_of(user):
    from haushalt.services import membership_for

    membership = membership_for(user)
    return membership.household if membership is not None else None


def visible_source(user, kind: str, source_id: int):
    """Die Quelle, wenn die Person sie sehen darf — sonst None (fremd und nicht vorhanden sind gleich)."""
    source_type = SOURCE_TYPE[kind]
    if source_type == 'HOUSEHOLD':
        household = _household_of(user)
        return household if household is not None and household.pk == source_id else None
    return KINDS[source_type].visible(user).filter(pk=source_id).first()


def _visible_sources(user, kind: str, ids: set[int]) -> dict[int, object]:
    if not ids:
        return {}
    source_type = SOURCE_TYPE[kind]
    if source_type == 'HOUSEHOLD':
        household = _household_of(user)
        return {household.pk: household} if household is not None and household.pk in ids else {}
    return {obj.pk: obj for obj in KINDS[source_type].visible(user).filter(pk__in=ids)}


# --------------------------------------------------------------------------- Fachregeln je Art


def _de(day: date) -> str:
    return day.strftime('%d.%m.%Y')


def _euro(value: Decimal) -> str:
    return f'{value:,.2f} €'.replace(',', 'X').replace('.', ',').replace('X', '.')


CYCLE_MONTHS = {'MONTHLY': 1, 'QUARTERLY': 3, 'YEARLY': 12}
CYCLE_LABEL = {'MONTHLY': 'monatlich', 'QUARTERLY': 'vierteljährlich', 'YEARLY': 'jährlich', 'ONE_TIME': 'einmalig'}


def contract_finance_problem(entry, user) -> str:
    from haushalt.models import FolderEntry
    from haushalt.services import can_see_cost, contract_status

    if not can_see_cost(entry, user):
        return 'Den Betrag hat jemand anderes eingetragen — er bleibt privat und lässt sich nur von dieser Person planen.'
    if entry.cost is None or entry.cost <= 0:
        return 'Trage zuerst den Betrag ein — ohne Betrag gibt es nichts zu planen.'
    if entry.billing_cycle != 'MONTHLY' and entry.start_date is None:
        return 'Für nicht monatliche Zahlungen fehlt das Startdatum — sonst ist unklar, in welchem Monat gezahlt wird.'
    if contract_status(entry) == FolderEntry.Status.ENDED:
        return 'Der Vertrag ist beendet.'
    return ''


def contract_payment_days(entry, start: date, end: date) -> list[date]:
    """Zahlungstage eines Vertrags im Zeitraum [start, end). Monatlich: jeden Monat am Tag des Startdatums (sonst 1.),
    am Monatsende gekappt; vierteljährlich/jährlich: ab dem Startmonat im Rhythmus; einmalig: nur am Startdatum.
    Vor dem Start und nach dem Ende (ohne automatische Verlängerung) nichts."""
    days: list[date] = []
    anchor = entry.start_date
    month = date(start.year, start.month, 1)
    while month < end:
        last = calendar.monthrange(month.year, month.month)[1]
        if entry.billing_cycle == 'ONE_TIME':
            due = anchor if anchor and anchor.year == month.year and anchor.month == month.month else None
        else:
            step = CYCLE_MONTHS.get(entry.billing_cycle, 1)
            offset = (month.year - anchor.year) * 12 + (month.month - anchor.month) if anchor else 0
            due = month.replace(day=min(anchor.day if anchor else 1, last)) if offset % step == 0 else None
        if due is not None and start <= due < end:
            started = anchor is None or due >= anchor
            running = entry.end_date is None or due <= entry.end_date or entry.auto_renewal
            if started and running:
                days.append(due)
        month = (month.replace(day=28) + timedelta(days=4)).replace(day=1)
    return days


def contract_reminder_day(entry) -> tuple[date | None, str]:
    """(Kündigungstag, Problem). Nur mit Vertragsende UND eingetragener Kündigungsfrist — nie geraten (QA-04)."""
    from haushalt.models import FolderEntry
    from haushalt.services import cancellation_deadline, contract_status, has_notice_period

    status = contract_status(entry)
    if status in (FolderEntry.Status.CANCELLED, FolderEntry.Status.ENDED):
        return None, 'Der Vertrag ist gekündigt oder beendet — es gibt keine Kündigungsfrist mehr.'
    if entry.end_date is None and not has_notice_period(entry):
        return None, 'Vertragsende und Kündigungsfrist fehlen — ohne sie erfindet Lumiknot keine Frist.'
    if entry.end_date is None:
        return None, 'Das Vertragsende fehlt — ohne Laufzeitende lässt sich keine Kündigungsfrist berechnen.'
    if not has_notice_period(entry):
        return None, 'Die Kündigungsfrist fehlt — trage sie ein (z. B. 1 Monat), dann entsteht die Erinnerung.'
    day = cancellation_deadline(entry)
    if day is not None and day < timezone.localdate():
        return day, 'Die Kündigungsfrist ist vorbei — trage bei Verlängerung das neue Laufzeitende ein.'
    return day, ''


def device_maintenance_day(entry) -> tuple[date | None, str]:
    from haushalt.models import FolderEntry

    if entry.status == FolderEntry.Status.RETIRED:
        return None, 'Das Gerät ist außer Betrieb.'
    if entry.maintenance_due_date is None:
        return None, 'Es ist kein Wartungstermin eingetragen — trage „Nächste Wartung“ ein.'
    return entry.maintenance_due_date, ''


def savings_day(goal) -> tuple[date | None, str]:
    """Zieldatum, sonst der Endmonat des Sparzeitraums (1. des Monats) — beides von der Person eingetragen.
    Offener Zeitraum ohne Zieldatum → kein Termin (nichts geraten)."""
    if goal.target_date is not None:
        return goal.target_date, ''
    if goal.plan_end_month is not None:
        return goal.plan_end_month.replace(day=1), ''
    return None, 'Das Sparziel hat kein Ende (offener Zeitraum) — es gibt keinen Termin zum Erinnern.'


def renewal_day(entry) -> date | None:
    """Planner Phase 09: Tag, an dem sich ein laufender Vertrag automatisch verlängert (= eingetragenes Laufzeitende).
    Gekündigt, beendet, ohne Verlängerung oder ohne Ende → None. Vergangene Tage zeigen nichts mehr an."""
    from haushalt.models import FolderEntry
    from haushalt.services import contract_status

    if not entry.auto_renewal or entry.end_date is None or entry.end_date < timezone.localdate():
        return None
    if contract_status(entry) in (FolderEntry.Status.CANCELLED, FolderEntry.Status.ENDED):
        return None
    return entry.end_date


def warranty_day(entry) -> date | None:
    """Planner Phase 09: Ende der (spätesten) Herstellergarantie eines Geräts, solange es nicht ausgemustert ist."""
    from haushalt.models import FolderEntry

    if entry.status == FolderEntry.Status.RETIRED:
        return None
    return entry.warranty_end_date


def trip_problem(trip) -> str:
    return 'Die Reise ist abgesagt.' if getattr(trip, 'status', '') == 'CANCELLED' else ''


FINANCE_CURRENCY = 'EUR'
TRIP_OWNER_ONLY = 'Nur wer die Reise angelegt hat'


def trip_budget_in_finance_currency(trip):
    """E6 (02.12.2026): Reisebudget in der Währung von Finanzen (V1 nur EUR, docs/FINANZEN_V1.md Nr. 6). Andere
    Reisewährungen zum aktuellen EZB-Richtkurs, auf ganze Euro gerundet (Planwert, kein Buchungsbetrag). Liefert
    (Betrag, Kurs) oder (None, None), wenn gerade kein Kurs vorliegt – dann wird nichts geraten."""
    from decimal import ROUND_HALF_UP, Decimal

    from core.fx import convert, get_rate

    if trip.currency == FINANCE_CURRENCY:
        return trip.budget_amount, None
    rate = get_rate(trip.currency, FINANCE_CURRENCY)
    if rate is None:
        return None, None
    return convert(trip.budget_amount, rate).quantize(Decimal('1'), rounding=ROUND_HALF_UP), rate


def trip_finance_problem(trip, user) -> str:
    """R3: Das Reisebudget erscheint als geplante Ausgabe im Monat der Abreise – nur mit eingetragenem Budget in Euro
    (Finanzen rechnet in Euro) und nur für die Person, die die Reise angelegt hat (das Budget gilt der ganzen Gruppe;
    wie viel davon jemand selbst trägt, weiß Lumiknot nicht — es wird nichts geraten)."""
    if trip.owner_id != user.pk:
        return f'{TRIP_OWNER_ONLY}, kann ihr Budget in Finanzen planen – es gilt für die ganze Reisegruppe.'
    if getattr(trip, 'status', '') == 'CANCELLED':
        return 'Die Reise ist abgesagt.'
    if trip.budget_amount is None or trip.budget_amount <= 0:
        return 'Trage zuerst ein Reisebudget ein — ohne Betrag gibt es nichts zu planen.'
    if trip.currency != FINANCE_CURRENCY and trip_budget_in_finance_currency(trip)[0] is None:
        return f'Für {trip.currency} liegt gerade kein aktueller Richtkurs vor – sobald er da ist, plant Finanzen den Betrag in Euro.'
    return ''


def describe(user, kind: str, source) -> tuple[str, str]:
    """(Vorschau, Problem): was genau in welchem Bereich erscheint — oder warum nichts erscheinen kann."""
    if kind == AutoKind.CONTRACT_FINANCE:
        problem = contract_finance_problem(source, user)
        if problem:
            return '', problem
        from haushalt.services import cost_on

        today = timezone.localdate()
        start = f' ab {MONTHS[source.start_date.month - 1]} {source.start_date.year}' if source.start_date else ''
        upcoming = ''
        if source.next_cost is not None and source.next_cost_from and source.next_cost_from > today:
            upcoming = f', ab {_de(source.next_cost_from)} {_euro(source.next_cost)}'
        return (f'Finanzen › Geplant: {_euro(cost_on(source, today))} {CYCLE_LABEL.get(source.billing_cycle, "")}{start}'
                f'{upcoming} — keine Buchung.', '')
    if kind == AutoKind.CONTRACT_REMINDER:
        day, problem = contract_reminder_day(source)
        if problem and day is None:
            return '', problem
        from haushalt.services import reminder_lead_day

        lead = reminder_lead_day(source, day)
        ahead = f' Hinweis {source.reminder_lead_days} Tage vorher ({_de(lead)}).' if lead else ''
        return f'Organisation › Kalender: „Kündigen bis: {source.name}“ am {_de(day)}.{ahead}', problem
    if kind == AutoKind.DEVICE_MAINTENANCE:
        day, problem = device_maintenance_day(source)
        return (f'Organisation › Kalender: „Wartung: {source.name}“ am {_de(day)}.', '') if day else ('', problem)
    if kind == AutoKind.TRIP_CALENDAR:
        problem = trip_problem(source)
        if problem:
            return '', problem
        cancel = getattr(source, 'free_cancellation_until', None)
        reminder = f' Dazu die Erinnerung „kostenlos stornieren“ am {_de(cancel)}.' if cancel else ''
        return f'Organisation › Kalender: {source.title} vom {_de(source.start_date)} bis {_de(source.end_date)} (ganztägig).{reminder}', ''
    if kind == AutoKind.TRIP_ITINERARY:
        problem = trip_problem(source)
        if problem:
            return '', problem
        first = source.tripevents.order_by('starts_at', 'id').first()
        if first is None:
            return 'Organisation › Kalender: die Programmpunkte aus „Ablauf“ mit Uhrzeit – sobald du welche einträgst.', ''
        count = source.tripevents.count()
        when = timezone.localtime(first.starts_at)
        points = '1 Programmpunkt' if count == 1 else f'{count} Programmpunkte'
        return (f'Organisation › Kalender: {points} mit Uhrzeit, z. B. „{first.title}“ am {_de(when.date())} um '
                f'{when:%H:%M}.', '')
    if kind == AutoKind.TRIP_FINANCE:
        problem = trip_finance_problem(source, user)
        if problem:
            return '', problem
        month = f'{MONTHS[source.start_date.month - 1]} {source.start_date.year}'
        amount, rate = trip_budget_in_finance_currency(source)
        converted = (f' (≈ aus {source.budget_amount} {source.currency} zum Richtkurs vom {_de(rate.rate_date)}; der tatsächliche '
                     f'Kurs deiner Bank kann abweichen)') if rate else ''
        return (f'Finanzen › Geplant: {_euro(amount)}{converted} im {month} (Abreise) — keine Buchung. Eine Ausgabe '
                f'mit dem Namen „{source.title}“ in diesem Monat ersetzt den Planwert.', '')
    if kind == AutoKind.TRIP_ABSENCE:
        problem = trip_problem(source) or ('' if _household_of(user) is not None else
                                           'Du bist in keinem Haushalt – sobald du einem beitrittst, sehen die anderen dort, dass du unterwegs bist.')
        if problem:
            return '', problem
        return (f'Haushalt › Heute: „{display_name(user)} unterwegs“ vom {_de(source.start_date)} bis {_de(source.end_date)} – '
                f'die anderen im Haushalt sehen nur deinen Namen und den Zeitraum, kein Reiseziel und keine Details.', '')
    if kind == AutoKind.SAVINGS_REMINDER:
        day, problem = savings_day(source)
        if not day:
            return '', problem
        when = f'am {_de(day)}' if source.target_date else f'im {MONTHS[day.month - 1]} {day.year} (letzter Monat)'
        return f'Organisation › Kalender: „Sparziel: {source.title}“ {when} — löst keine Zahlung aus.', ''
    if kind == AutoKind.HOUSEHOLD_TASKS:
        return 'Organisation › Aufgaben: offene Haushaltsaufgaben, die dir oder niemandem zugewiesen sind. Erledigen gilt für beide Ansichten.', ''
    if kind == AutoKind.PAYMENT_CALENDAR:
        day, problem = payment_next_day(source, user)
        if day is None:
            return '', problem
        return (f'Organisation › Kalender: „Zahlung: {source.title}“ an jedem Fälligkeitstag, nächster am {_de(day)} — '
                f'nur ein Hinweis, gebucht wird erst beim Bestätigen in Finanzen.', '')
    return '', ''


def payment_next_day(rule, user) -> tuple[date | None, str]:
    """Nächster offener Zahlungstag einer Regel (dieselbe Rechnung wie Finanzen, inkl. Vertragsplan) oder ein Grund."""
    from finanzen.recurrence import occurrences_for

    if not rule.active:
        return None, 'Die wiederkehrende Zahlung ist pausiert.'
    today = timezone.localdate()
    upcoming = [o for o in occurrences_for(user, today, today + timedelta(days=400), rules=[rule]) if o.status in ('planned', 'due')]
    if not upcoming:
        return None, 'Es steht keine Zahlung mehr an (Ende erreicht oder Vertrag beendet).'
    return upcoming[0].date, ''


# --------------------------------------------------------------------------- Verwalten (CREATE/PAUSE/RESUME/UNLINK/STATUS)


def _log(user, kind: str, source_id: int, action: str) -> None:
    AutoLinkEvent.objects.create(owner=user, kind=kind, source_id=source_id, action=action)


def link_state(user, link: AutoLink | None, kind: str, source) -> dict:
    preview, problem = describe(user, kind, source)
    return {
        'kind': kind,
        'label': AutoKind(kind).label,
        'link_id': link.pk if link else None,
        'status': link.status if link else None,
        'preview': preview,
        'problem': problem,
        # Anlegen ist auch mit Problem erlaubt (z. B. Frist kommt später) — außer der Betrag gehört jemand anderem
        'available': not (
            (kind == AutoKind.CONTRACT_FINANCE and problem.startswith('Den Betrag hat jemand anderes'))
            or (kind == AutoKind.TRIP_FINANCE and problem.startswith(TRIP_OWNER_ONLY))
        ),
    }


def states_for(user, source_type: str, source_id: int) -> list[dict]:
    kinds = KINDS_FOR_SOURCE.get(source_type)
    if not kinds:
        raise AutoLinkError('Für diese Art gibt es keine Verbindungen.', 400)
    source = visible_source(user, kinds[0], source_id)
    if source is None:
        raise AutoLinkError('Nicht gefunden.', 404)
    links = {l.kind: l for l in AutoLink.objects.filter(owner=user, kind__in=kinds, source_id=source_id)}
    return [link_state(user, links.get(kind), kind, source) for kind in kinds]


def create(user, kind: str, source_id: int) -> tuple[AutoLink, bool]:
    """Idempotent: gibt es die Verbindung schon (auch parallel angelegt), kommt dieselbe zurück — nie zwei."""
    if kind not in AutoKind.values:
        raise AutoLinkError('Diese Verbindung gibt es nicht.', 400)
    source = visible_source(user, kind, source_id)
    if source is None:
        raise AutoLinkError('Nicht gefunden.', 404)
    if not link_state(user, None, kind, source)['available']:
        raise AutoLinkError(describe(user, kind, source)[1], 403)
    existing = AutoLink.objects.filter(owner=user, kind=kind, source_id=source_id).first()
    if existing is not None:
        return existing, False
    try:
        with transaction.atomic():
            link = AutoLink.objects.create(owner=user, kind=kind, source_id=source_id)
            _log(user, kind, source_id, AutoAction.CREATE)
    except IntegrityError:  # gleichzeitig angelegt → die andere gewinnt
        return AutoLink.objects.get(owner=user, kind=kind, source_id=source_id), False
    return link, True


def _own_link(user, link_id: int) -> AutoLink:
    link = AutoLink.objects.filter(owner=user, pk=link_id).first()
    # Eigene Zeile, aber die Quelle ist nicht mehr sichtbar → wie nicht vorhanden behandeln
    if link is None or visible_source(user, link.kind, link.source_id) is None:
        raise AutoLinkError('Nicht gefunden.', 404)
    return link


def set_status(user, link_id: int, status: str) -> AutoLink:
    if status not in AutoStatus.values:
        raise AutoLinkError('Unbekannter Status.', 400)
    with transaction.atomic():
        link = _own_link(user, link_id)
        link = AutoLink.objects.select_for_update().get(pk=link.pk)
        if link.status != status:
            link.status = status
            link.save(update_fields=['status', 'updated_at'])
            _log(user, link.kind, link.source_id, AutoAction.PAUSE if status == AutoStatus.PAUSED else AutoAction.RESUME)
    return link


def unlink(user, link_id: int) -> None:
    """Hebt nur die Verbindung auf — Quelle, Buchungen, Termine und Aufgaben bleiben unverändert (QA-09)."""
    with transaction.atomic():
        link = _own_link(user, link_id)
        _log(user, link.kind, link.source_id, AutoAction.UNLINK)
        link.delete()


def remove_for_source(kinds: list[str], source_id: int) -> None:
    """Quelle gelöscht (Signal): Verbindungen aller Personen entfernen, im Protokoll vermerken."""
    for link in AutoLink.objects.filter(kind__in=kinds, source_id=source_id):
        _log(link.owner, link.kind, link.source_id, AutoAction.SOURCE_GONE)
        link.delete()
    # Ausgeblendete Einträge dieser Quelle sind gegenstandslos (Planner Phase 09)
    source_types = {SOURCE_TYPE[k] for k in kinds if SOURCE_TYPE.get(k) != 'HOUSEHOLD'}
    HiddenDerivedItem.objects.filter(source_type__in=source_types, source_id=source_id).delete()


# --------------------------------------------------------------------------- Abgeleitetes lesen


def _active(user, kind: str) -> dict[int, AutoLink]:
    return {l.source_id: l for l in AutoLink.objects.filter(owner=user, kind=kind, status=AutoStatus.ACTIVE)}


def contract_planned(user, start: date, end: date, month_rows) -> list[dict]:
    """CON-01 für finanzen.calculation.planned_expenses: aktive Verträge als „Geplant“ im Zahlungsmonat.

    - Nur laufender und künftige Monate (wie wiederkehrende Posten) → Preisänderungen wirken nur nach vorn (QA-02),
      Vergangenes und gebuchte Ausgaben bleiben unberührt (QA-03).
    - Wird im Monat eine Ausgabe mit dem Vertragsnamen als Notiz gebucht, ersetzt sie den Planwert — nie doppelt (QA-01)."""
    from haushalt.services import cost_on

    if start < timezone.localdate().replace(day=1):
        return []
    links = _active(user, AutoKind.CONTRACT_FINANCE)
    if not links:
        return []
    booked = {(note or '').strip().casefold() for note in month_rows.filter(type='EXPENSE').values_list('description', flat=True)}
    # D27: Hat der Vertrag in Finanzen eine Zahlungsregel, ist sie die einzige Quelle für „geplant“ — nie beides.
    from finanzen.models import PaymentRule

    ruled = set(PaymentRule.objects.filter(owner=user, source_type='CONTRACT').values_list('source_id', flat=True))
    items = []
    for entry in _visible_sources(user, AutoKind.CONTRACT_FINANCE, set(links)).values():
        if entry.pk in ruled or contract_finance_problem(entry, user) or entry.name.strip().casefold() in booked:
            continue
        for day in contract_payment_days(entry, start, end):
            items.append({'kind': 'CONTRACT', 'key': f'contract:{entry.pk}', 'id': None, 'source_id': entry.pk,
                          'title': entry.name.strip(), 'category': None, 'amount': cost_on(entry, day), 'date': day})
    return items


def trip_planned(user, start: date, end: date, month_rows) -> list[dict]:
    """R3 für finanzen.calculation.planned_expenses: verbundene Reisen mit Budget als „Geplant“ im Abreisemonat.

    Wie bei Verträgen nur laufender und künftige Monate; eine Ausgabe mit dem Reisenamen als Notiz im selben Monat
    ersetzt den Planwert (nie doppelt). Reiseausgaben selbst (Reisen › Budget) werden nicht in Finanzen gebucht."""
    if start < timezone.localdate().replace(day=1):
        return []
    links = _active(user, AutoKind.TRIP_FINANCE)
    if not links:
        return []
    booked = {(note or '').strip().casefold() for note in month_rows.filter(type='EXPENSE').values_list('description', flat=True)}
    items = []
    spending = None  # erst bei Bedarf, dann für alle Reisen in zwei Abfragen
    for trip in _visible_sources(user, AutoKind.TRIP_FINANCE, set(links)).values():
        if trip_finance_problem(trip, user) or trip.title.strip().casefold() in booked:
            continue
        if start <= trip.start_date < end:
            # Finance V1: mit der Reise verknüpfte Ausgaben (minus Erstattungen) sind schon Wirklichkeit — geplant bleibt
            # nur der Rest des Budgets, nie doppelt (FCS § 6.5 Nr. 3).
            if spending is None:
                spending = linked_trip_spending_map(user, list(links))
            amount, rate = trip_budget_in_finance_currency(trip)
            if amount is None:
                continue
            remaining = amount - spending.get(trip.pk, 0)
            if remaining > 0:
                # Umgerechnet (E6): der Titel sagt, dass es ein Richtwert ist – passend gebucht wird weiter über den Reisenamen
                title = trip.title.strip() + (f' · ≈ aus {trip.currency} (Richtkurs)' if rate else '')
                items.append({'kind': 'TRIP', 'key': f'trip:{trip.pk}', 'id': None, 'source_id': trip.pk,
                              'title': title, 'category': None, 'amount': remaining, 'date': trip.start_date})
    return items


def linked_trip_spending(user, trip_id: int):
    """Summe der eigenen, nicht gelöschten Transaktionen, die mit der Reise verknüpft sind: Ausgaben − Erstattungen."""
    return linked_trip_spending_map(user, [trip_id]).get(trip_id, 0)


def linked_trip_spending_map(user, trip_ids: list[int]) -> dict:
    """Wie linked_trip_spending, aber für viele Reisen in zwei Abfragen (keine Abfrage je Reise): {Reise-ID: Summe ≥ 0}."""
    from decimal import Decimal

    from django.db.models import Q

    from connections.models import Connection
    from finanzen.models import Transaction

    if not trip_ids:
        return {}
    by_tx: dict[int, set[int]] = {}
    for c in Connection.objects.filter(Q(source_type=ObjectType.TRIP, source_id__in=trip_ids, target_type=ObjectType.TRANSACTION)
                                       | Q(target_type=ObjectType.TRIP, target_id__in=trip_ids, source_type=ObjectType.TRANSACTION)
                                       ).values_list('source_type', 'source_id', 'target_id'):
        source_type, source_id, target_id = c
        trip, tx = (source_id, target_id) if source_type == ObjectType.TRIP else (target_id, source_id)
        by_tx.setdefault(tx, set()).add(trip)
    totals = {trip: Decimal('0') for trip in trip_ids}
    for tx_id, kind, amount in Transaction.objects.filter(owner=user, pk__in=by_tx, currency='EUR', type__in=('EXPENSE', 'REFUND')
                                                          ).values_list('pk', 'type', 'amount'):
        for trip in by_tx[tx_id]:
            totals[trip] += amount if kind == 'EXPENSE' else -amount
    return {trip: max(total, Decimal('0')) for trip, total in totals.items()}


@dataclass
class DerivedItem:
    key: str
    kind: str
    title: str
    date: date
    end_date: date | None
    source_type: str
    source_id: int
    domain: str
    # Mit Uhrzeit (Programmpunkte einer Reise); sonst ganztägig
    starts_at: object = None
    ends_at: object = None
    # Damit man im Kalender sieht, worum es geht: Ort und Zusammenhang (z. B. „Städtereise · Zug“ oder der Reisename)
    location: str = ''
    context: str = ''
    # Planner Phase 09: IANA-Zone des Ortes (Reisen), damit der Kalender „Ortszeit“ zeigen kann; leer = keine Angabe
    timezone: str = ''

    def as_dict(self) -> dict:
        return {'key': self.key, 'kind': self.kind, 'title': self.title, 'date': self.date.isoformat(),
                'end_date': self.end_date.isoformat() if self.end_date else None, 'all_day': self.starts_at is None,
                'starts_at': self.starts_at.isoformat() if self.starts_at else None,
                'ends_at': self.ends_at.isoformat() if self.ends_at else None,
                'location': self.location, 'context': self.context, 'timezone': self.timezone,
                'source_type': self.source_type, 'source_id': self.source_id, 'domain': self.domain}


def _linked_event_keys(user, trip_ids) -> set[tuple[int, str, date]]:
    """(Reise, Titel, Tag) der eigenen Termine, die mit einer dieser Reisen verknüpft sind – dieselben Programmpunkte
    erscheinen dann nicht ein zweites Mal im Kalender."""
    from django.db.models import Q

    from connections.models import Connection
    from organisation.models import PersonalEvent

    pairs: dict[int, set[int]] = {}
    rows = Connection.objects.filter(
        Q(source_type=ObjectType.TRIP, source_id__in=trip_ids, target_type=ObjectType.CALENDAR_EVENT)
        | Q(target_type=ObjectType.TRIP, target_id__in=trip_ids, source_type=ObjectType.CALENDAR_EVENT)
    ).values_list('source_type', 'source_id', 'target_id')
    for source_type, source_id, target_id in rows:
        trip_id, event_id = (source_id, target_id) if source_type == ObjectType.TRIP else (target_id, source_id)
        pairs.setdefault(event_id, set()).add(trip_id)
    keys = set()
    for event in PersonalEvent.objects.filter(owner=user, pk__in=pairs):
        day = timezone.localtime(event.starts_at).date()
        for trip_id in pairs[event.pk]:
            keys.add((trip_id, event.title.strip().casefold(), day))
    return keys


def calendar_items(user, start: date, end: date, include_hidden: bool = False) -> list[dict]:
    """CON-02/04/07/10 für Organisation: abgeleitete, nur lesbare Kalendereinträge im Zeitraum [start, end].

    Planner Phase 09: Einträge, die die Person ausgeblendet hat (HiddenDerivedItem), fehlen – mit `include_hidden`
    kommen sie mit `hidden: true` (für „Ausgeblendet“ und das Wiederherstellen). Die Quelle bleibt immer unverändert."""
    items = _calendar_items(user, start, end)
    hidden = set(HiddenDerivedItem.objects.filter(owner=user, key__in=[i.key for i in items]).values_list('key', flat=True))
    rows = []
    for item in items:
        if item.key in hidden and not include_hidden:
            continue
        row = item.as_dict()
        row['hidden'] = item.key in hidden
        rows.append(row)
    return rows


def _calendar_items(user, start: date, end: date) -> list[DerivedItem]:
    from haushalt.services import reminder_lead_day

    items: list[DerivedItem] = []
    contracts = _visible_sources(user, AutoKind.CONTRACT_REMINDER, set(_active(user, AutoKind.CONTRACT_REMINDER)))
    for entry in contracts.values():
        day, _problem = contract_reminder_day(entry)
        if day and start <= day <= end:
            items.append(DerivedItem(f'contract:{entry.pk}', AutoKind.CONTRACT_REMINDER, f'Kündigen bis: {entry.name}', day, None, ObjectType.CONTRACT, entry.pk, 'haushalt'))
        lead = reminder_lead_day(entry, day) if day and day >= timezone.localdate() else None
        if lead and start <= lead <= end:
            items.append(DerivedItem(f'contract-lead:{entry.pk}', AutoKind.CONTRACT_REMINDER, f'Kündigung vorbereiten: {entry.name} (bis {_de(day)})', lead, None, ObjectType.CONTRACT, entry.pk, 'haushalt'))
        # Vertragslaufzeit (Finance V1, 29.11.2026): das Ende eines auslaufenden Vertrags (gekündigt oder ohne Verlängerung)
        ends = entry.end_date if entry.end_date and (not entry.auto_renewal or entry.status in ('CANCELLED', 'ENDED')) else None
        if ends and start <= ends <= end:
            items.append(DerivedItem(f'contract-end:{entry.pk}', AutoKind.CONTRACT_REMINDER, f'Vertragsende: {entry.name}', ends, None, ObjectType.CONTRACT, entry.pk, 'haushalt'))
        # Verlängerung (Planner Phase 09): ein laufender Vertrag mit automatischer Verlängerung verlängert sich am
        # eingetragenen Laufzeitende – nur dieses Datum, kein Betrag (Datensparsamkeit), nichts geraten.
        renews = renewal_day(entry)
        if renews and start <= renews <= end:
            items.append(DerivedItem(f'contract-renew:{entry.pk}', AutoKind.CONTRACT_REMINDER, f'Verlängert sich: {entry.name}', renews, None, ObjectType.CONTRACT, entry.pk, 'haushalt'))
    devices = _visible_sources(user, AutoKind.DEVICE_MAINTENANCE, set(_active(user, AutoKind.DEVICE_MAINTENANCE)))
    for entry in devices.values():
        day, _ = device_maintenance_day(entry)
        if day and start <= day <= end:
            items.append(DerivedItem(f'device:{entry.pk}', AutoKind.DEVICE_MAINTENANCE, f'Wartung: {entry.name}', day, None, ObjectType.DEVICE, entry.pk, 'haushalt'))
        # Garantieende (Planner Phase 09): späteste eingetragene Herstellergarantie (Spiegel aus Home Phase 07)
        warranty = warranty_day(entry)
        if warranty and start <= warranty <= end:
            items.append(DerivedItem(f'warranty:{entry.pk}', AutoKind.DEVICE_MAINTENANCE, f'Garantie endet: {entry.name}', warranty, None, ObjectType.DEVICE, entry.pk, 'haushalt'))
    trips = _visible_sources(user, AutoKind.TRIP_CALENDAR, set(_active(user, AutoKind.TRIP_CALENDAR)))
    federal_state = federal_state_for(user) if trips else ''
    for trip in trips.values():
        if not trip_problem(trip) and trip.start_date <= end and trip.end_date >= start:
            # Travel TC4/E3: Werktage im Zeitraum als Anhaltspunkt für Urlaubstage, ohne die Feiertage des eigenen Bundeslands
            from reisen.workdays import workdays, workdays_label

            off = workdays(trip.start_date, trip.end_date, federal_state)
            kind_of_trip = ' · '.join(x for x in (trip.get_travel_type_display() if trip.travel_type else '',
                                                  trip.get_transport_type_display() if trip.transport_type else '',
                                                  workdays_label(off) if off else '') if x)
            items.append(DerivedItem(f'trip:{trip.pk}', AutoKind.TRIP_CALENDAR, trip.title, trip.start_date, trip.end_date, ObjectType.TRIP, trip.pk, 'reisen',
                                     location=trip.destination, context=kind_of_trip))
        # Erinnerung an die kostenlose Stornierung: am letzten Tag, solange er noch kommt (vorbei = nichts mehr zu tun)
        cancel = getattr(trip, 'free_cancellation_until', None)
        if (not trip_problem(trip) and trip.status != 'DONE' and cancel and cancel >= timezone.localdate()
                and start <= cancel <= end):
            what = trip.accommodation.strip() or trip.title
            items.append(DerivedItem(f'trip-cancel:{trip.pk}', AutoKind.TRIP_CALENDAR, f'Letzter Tag: {what} kostenlos stornieren',
                                     cancel, None, ObjectType.TRIP, trip.pk, 'reisen', context=trip.title))
    # Stornofrist aus Unterkunftsbuchungen (Reisen V2 Stufe 3) – wie die Frist der Reise, je sichtbarer Buchung
    calendar_trips = {pk: t for pk, t in trips.items() if not trip_problem(t) and t.status != 'DONE'}
    if calendar_trips:
        from reisen.booking_moments import visible_bookings

        for booking in visible_bookings(user, list(calendar_trips)).filter(kind='STAY', free_cancellation_until__isnull=False):
            cancel = booking.free_cancellation_until
            if cancel >= timezone.localdate() and start <= cancel <= end:
                items.append(DerivedItem(f'booking-cancel:{booking.pk}', AutoKind.TRIP_CALENDAR,
                                         f'Letzter Tag: {booking.title} kostenlos stornieren', cancel, None, ObjectType.TRIP,
                                         booking.trip_id, 'reisen', context=calendar_trips[booking.trip_id].title))
        # Reisedokumente (Planner Phase 09): Ablaufdatum und – falls eingetragen – der Erinnerungstag davor. Nur eigene
        # Dokumente (auch „Für Mitreisende“ geteilte erinnern nur ihre Besitzerin), nur zu Reisen im Kalender.
        from reisen.models import TravelDocument

        for doc in TravelDocument.objects.filter(owner=user, trip_id__in=list(calendar_trips), valid_until__isnull=False):
            context = calendar_trips[doc.trip_id].title
            if start <= doc.valid_until <= end:
                items.append(DerivedItem(f'document:{doc.pk}', AutoKind.TRIP_CALENDAR, f'Läuft ab: {doc.title}', doc.valid_until,
                                         None, ObjectType.TRIP, doc.trip_id, 'reisen', context=context))
            if doc.remind_days_before:
                remind = doc.valid_until - timedelta(days=doc.remind_days_before)
                if remind >= timezone.localdate() and start <= remind <= end:
                    items.append(DerivedItem(f'document-remind:{doc.pk}', AutoKind.TRIP_CALENDAR,
                                             f'Erneuern: {doc.title} (läuft am {_de(doc.valid_until)} ab)', remind, None,
                                             ObjectType.TRIP, doc.trip_id, 'reisen', context=context))
    itinerary = {pk: t for pk, t in _visible_sources(user, AutoKind.TRIP_ITINERARY, set(_active(user, AutoKind.TRIP_ITINERARY))).items()
                 if not trip_problem(t)}
    if itinerary:
        from reisen.models import TripEvent

        linked = _linked_event_keys(user, list(itinerary))
        for event in TripEvent.objects.filter(trip_id__in=itinerary).order_by('starts_at', 'id'):
            # Tag in der Ortszeit des Programmpunkts (Planner Phase 09), ohne Zone wie bisher in der Server-Zeit
            day = place_day(event.starts_at, event.timezone)
            if not start <= day <= end:
                continue
            if (event.trip_id, event.title.strip().casefold(), day) in linked:
                continue
            items.append(DerivedItem(f'trip-event:{event.pk}', AutoKind.TRIP_ITINERARY, event.title, day, None,
                                     ObjectType.TRIP, event.trip_id, 'reisen', event.starts_at, event.ends_at,
                                     location=event.location, context=itinerary[event.trip_id].title,
                                     timezone=event.timezone))
        # Buchungen (Reisen V2 Stufe 3): Check-in/-out, Abflug, Mietwagen, Check-in-Frist – abgeleitet, eine Quelle
        from reisen.booking_moments import moments, visible_bookings

        for booking in visible_bookings(user, list(itinerary)):
            for m in moments(booking):
                # m.day ist schon der Tag am Ort (Ortszeit), auch für Abflug nach Mitternacht
                if start <= m.day <= end:
                    items.append(DerivedItem(m.key, AutoKind.TRIP_ITINERARY, m.title, m.day, None, ObjectType.TRIP, booking.trip_id,
                                             'reisen', m.starts_at, m.ends_at, location=m.location,
                                             context=itinerary[booking.trip_id].title, timezone=m.timezone))
    goals = _visible_sources(user, AutoKind.SAVINGS_REMINDER, set(_active(user, AutoKind.SAVINGS_REMINDER)))
    for goal in goals.values():
        day, _ = savings_day(goal)
        if day and start <= day <= end:
            items.append(DerivedItem(f'goal:{goal.pk}', AutoKind.SAVINGS_REMINDER, f'Sparziel: {goal.title}', day, None, ObjectType.SAVINGS_GOAL, goal.pk, 'finanzen'))
    # Zahlungstermine (Finance V1): offene und bestätigte Vorkommen verbundener Regeln — Quelle bleibt Finanzen,
    # der Kalender zeigt nur an (keine Kopie, keine Buchung; Bestätigen geschieht in Finanzen).
    rules = _visible_sources(user, AutoKind.PAYMENT_CALENDAR, set(_active(user, AutoKind.PAYMENT_CALENDAR)))
    if rules:
        from finanzen.recurrence import occurrences_for

        for o in occurrences_for(user, start, end + timedelta(days=1), rules=list(rules.values())):
            if o.status in ('skipped', 'cancelled'):
                continue
            title = f'Bezahlt: {o.title}' if o.status == 'booked' else f'Zahlung: {o.title}'
            items.append(DerivedItem(f'payment:{o.rule_id}:{o.date.isoformat()}', AutoKind.PAYMENT_CALENDAR, title, o.date, None,
                                     ObjectType.PAYMENT_RULE, o.rule_id, 'finanzen'))
    items.sort(key=lambda i: (i.date, i.title.casefold(), i.key))
    return items


def hide_item(user, key: str, day: date) -> tuple[HiddenDerivedItem, bool]:
    """Planner Phase 09: einen abgeleiteten Eintrag im eigenen Kalender ausblenden. Nur, was die Person an diesem Tag
    wirklich sieht (sonst 404 – so lässt sich nichts über fremde Quellen erfragen oder Unsinn speichern). Idempotent:
    erneutes Ausblenden liefert dieselbe Zeile. Die Quelle und die Verbindung bleiben unverändert."""
    key = (key or '').strip()
    if not key or len(key) > 80 or not key.isprintable():
        raise AutoLinkError('Unbekannter Eintrag.', 404)
    existing = HiddenDerivedItem.objects.filter(owner=user, key=key).first()
    if existing:
        return existing, False
    item = next((i for i in _calendar_items(user, day, day) if i.key == key), None)
    if item is None:
        raise AutoLinkError('Diesen Eintrag gibt es an diesem Tag nicht (mehr).', 404)
    try:
        with transaction.atomic():
            return HiddenDerivedItem.objects.create(owner=user, key=key, source_type=item.source_type, source_id=item.source_id), True
    except IntegrityError:  # gleichzeitig zweimal ausgeblendet
        return HiddenDerivedItem.objects.get(owner=user, key=key), False


def unhide_item(user, key: str) -> None:
    """Wieder zeigen. Idempotent: ein nicht (mehr) ausgeblendeter Eintrag ist kein Fehler."""
    HiddenDerivedItem.objects.filter(owner=user, key=(key or '').strip()).delete()


ABSENCE_DAYS = 30


def household_absences(user, today: date | None = None) -> list[dict]:
    """Reisen V2 Stufe 6: Wer aus meinem Haushalt in den nächsten 30 Tagen (oder gerade) unterwegs ist – nur wer das
    für die eigene Reise eingeschaltet hat (TRIP_ABSENCE, Person für Person). Bewusst nur Name und Zeitraum: kein
    Reisetitel, kein Ziel, keine Mitreisenden. Bei jedem Lesen neu geprüft: Mitgliedschaft, Zugriff auf die Reise,
    nicht abgesagt; wer den Haushalt verlässt, verschwindet sofort."""
    from core.models import HouseholdMembership
    from reisen.lifecycle import OPEN_STATUSES

    household = _household_of(user)
    if household is None:
        return []
    today = today or timezone.localdate()
    until = today + timedelta(days=ABSENCE_DAYS)
    member_ids = list(HouseholdMembership.objects.filter(household=household).values_list('user_id', flat=True))
    links = (AutoLink.objects.filter(kind=AutoKind.TRIP_ABSENCE, status=AutoStatus.ACTIVE, owner_id__in=member_ids)
             .select_related('owner'))
    rows = []
    for link in links:
        # Aktiver Haushalt der Person muss derselbe sein (wer in mehreren ist, zeigt es nur dem aktuellen)
        if _household_of(link.owner) != household:
            continue
        trip = (KINDS[ObjectType.TRIP].visible(link.owner).filter(pk=link.source_id, end_date__gte=today, start_date__lte=until)
                .filter(status__in=OPEN_STATUSES).first())  # storniert oder vorzeitig abgeschlossen: nicht mehr unterwegs
        if trip is None:
            continue
        rows.append({
            'key': f'absence:{link.pk}',
            'name': display_name(link.owner),
            'mine': link.owner_id == user.pk,
            'start_date': trip.start_date.isoformat(),
            'end_date': trip.end_date.isoformat(),
            'away_now': trip.start_date <= today,
        })
    rows.sort(key=lambda r: (r['start_date'], r['name']))
    return rows


def household_tasks(user):
    """CON-03: offene Haushaltsaufgaben für Organisation › Aufgaben — derselbe Datensatz (ein logischer Task),
    nur wenn verbunden, ohne Kind-Sperre (Aufgaben sehen alle Mitglieder) und nur mir oder niemandem zugewiesen."""
    from django.db.models import Q
    from haushalt.models import Task as HouseholdTask

    household = _household_of(user)
    if household is None or not AutoLink.objects.filter(owner=user, kind=AutoKind.HOUSEHOLD_TASKS, source_id=household.pk, status=AutoStatus.ACTIVE).exists():
        return HouseholdTask.objects.none()
    return (HouseholdTask.objects.filter(household=household, is_done=False, is_paused=False, archived_at__isnull=True)
            .filter(Q(assigned_to=user) | Q(assigned_to__isnull=True)).order_by('due_date', 'id'))
