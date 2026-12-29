"""„Heute“ aus allen Bereichen — eine Antwort, ein Blick (D8: fokussiert).

Jeder Abschnitt nutzt dieselbe Sichtbarkeitsregel wie seine Domain
(ADR-001). Nichts wird kopiert, alles wird beim Aufruf gelesen:

- Organisation: eigene Termine und Aufgaben (organisation.views.today_data).
- Haushalt: fällige Aufgaben für mich oder niemanden, Ordnerfristen der
  nächsten Tage (nicht für Kind-Konten, wie im Haushaltsordner selbst),
  offene Einkäufe.
- Reisen: Termine heute, fällige Reiseaufgaben (für mich, oder niemandem zugeteilt und ich darf die Reise bearbeiten –
  dieselbe Regel wie die Erinnerung, reisen/due_rules.py), eigene Erinnerungen von heute, laufende und bald
  beginnende Reisen.
- Finanzen: nur die EIGENEN privaten Zahlen des Monats.
- Vorschläge: die wichtigsten offenen (connections/suggestions.py).

Ein Abschnitt, den die Person nicht hat (kein Haushalt), ist `null` — das
Frontend blendet ihn dann aus, statt eine leere Karte zu zeigen.

Fällt ein Bereich aus, bleibt der Rest nutzbar (D42, Stufe 2): sein Name steht in `failed`, der Fehler im Protokoll.
Mit `tomorrow=1` kommt der morgige Tag dazu – nach denselben Regeln wie heute."""

import logging
from datetime import date, datetime, time, timedelta
from zoneinfo import ZoneInfo

from django.db import transaction
from django.db.models import Q, Sum

from connections import link_suggestions, suggestions
from connections.models import ObjectType
from connections.registry import KINDS
from finanzen.calculation import money, month_figures
from finanzen.services import month_bounds
from haushalt import services as haushalt_services
from haushalt.models import ShoppingItem, Task as HouseholdTask
from organisation import services as organisation_services
from organisation.models import PersonalTask
from organisation.views import today_data
from reisen.lifecycle import reminder_trips
from reisen.models import Trip, TripEvent, TripTask

DEADLINE_DAYS = 14
TRIP_LEAD_DAYS = 14
LIST_LIMIT = 8
SUGGESTION_LIMIT = 3

logger = logging.getLogger(__name__)


def _household_tasks(user, household):
    """Offene Haushaltsaufgaben für mich oder niemanden (ohne Datumsgrenze)."""
    return HouseholdTask.objects.filter(household=household, is_done=False, is_paused=False, archived_at__isnull=True).filter(
        Q(assigned_to=user) | Q(assigned_to__isnull=True)
    )


def _haushalt(user, today):
    membership = haushalt_services.membership_for(user)
    if membership is None:
        return None
    household = membership.household
    due = (
        _household_tasks(user, household)
        .filter(due_date__lte=today)
        .select_related('assigned_to')
        .order_by('due_date', 'due_time', 'id')
    )
    tasks = [
        {
            'id': task.pk,
            'title': task.title,
            'due_date': task.due_date.isoformat(),
            'due_time': task.due_time.strftime('%H:%M') if task.due_time else None,
            'overdue': task.due_date < today,
            'mine': task.assigned_to_id == user.pk,
        }
        for task in due[:LIST_LIMIT]
    ]
    deadlines = []
    if not haushalt_services.is_child_account(membership):
        # Dieselbe Fristenlogik wie „Demnächst“ im Haushalt, nur mit dem
        # kürzeren Horizont des Tagesüberblicks.
        deadlines = [
            {
                'entry_id': row['entry_id'],
                'art': row['art'],
                'title': row['title'],
                'date': row['date'].isoformat(),
                'days': row['days'],
            }
            for row in haushalt_services.upcoming_deadlines(household, today, DEADLINE_DAYS)
        ]
    return {
        'tasks': tasks,
        'task_count': due.count(),
        'deadlines': deadlines[:LIST_LIMIT],
        'shopping_open': ShoppingItem.objects.filter(
            shopping_list__household=household, is_checked=False
        ).count(),
    }


def _trip_moments(user, trips, day, tz):
    """Programmpunkte, Buchungen mit Uhrzeit und eigene Erinnerungen eines Tages, nach Uhrzeit."""
    from reisen.due_rules import own_reminders_between

    start = datetime.combine(day, time.min, tzinfo=tz)
    end = start + timedelta(days=1)
    events = (
        TripEvent.objects.filter(trip__in=trips, starts_at__lt=end)
        .filter(Q(starts_at__gte=start) | Q(ends_at__gt=start))
        .select_related('trip')
        .order_by('starts_at', 'id')[:LIST_LIMIT]
    )

    # Buchungen des Tages (Reisen V2 Stufe 3): Abflug, Check-in öffnet, Mietwagen … – nur mit Uhrzeit, wie Programmpunkte
    from reisen.booking_moments import moments, visible_bookings

    booking_rows = []
    for booking in visible_bookings(user, trips.values_list('pk', flat=True)).filter(
        Q(starts_at__lt=end, starts_at__gte=start - timedelta(days=1)) | Q(ends_at__gte=start, ends_at__lt=end)
        | Q(checkin_opens_at__gte=start, checkin_opens_at__lt=end)
    ):
        for m in moments(booking):
            if m.starts_at and start <= m.starts_at < end:
                booking_rows.append({'id': booking.pk, 'booking': True, 'trip_id': booking.trip_id, 'trip_title': booking.trip.title,
                                     'title': m.title, 'at': m.starts_at.isoformat(), 'location': m.location})
    # Travel R6: eigene Erinnerungen (R5) mit Zeitpunkt an diesem Tag – Titel ja, die Notiz nie (wie in der Glocke)
    reminder_rows = [{'id': r.pk, 'reminder': True, 'trip_id': r.trip_id, 'trip_title': r.trip.title, 'title': r.title,
                      'at': r.remind_at.isoformat(), 'location': ''}
                     for r in own_reminders_between(user, trips, start, end)[:LIST_LIMIT]]
    event_rows = [
        {
            'id': event.pk,
            'trip_id': event.trip_id,
            'trip_title': event.trip.title,
            'title': event.title,
            'at': event.starts_at.isoformat(),
            'location': event.location,
        }
        for event in events
    ]
    return sorted(event_rows + booking_rows + reminder_rows, key=lambda r: r['at'])[:LIST_LIMIT]


def _reisen(user, today, tz):
    # Nur Reisen, die noch nicht storniert oder abgeschlossen sind – auch nicht per Kalender (reisen/lifecycle.py): eine
    # vergangene Reise meldet keine überfälligen Vorbereitungsaufgaben mehr
    trips = reminder_trips(KINDS[ObjectType.TRIP].visible(user), today)
    current = trips.filter(start_date__lte=today, end_date__gte=today).order_by('start_date', 'id').first()
    upcoming = (
        trips.filter(start_date__gt=today, start_date__lte=today + timedelta(days=TRIP_LEAD_DAYS))
        .order_by('start_date', 'id')
        .first()
    )
    # Fällige Reiseaufgaben (heute oder überfällig): meine, oder niemandem zugeteilt und ich darf die Reise bearbeiten –
    # Travel R6: dieselbe Regel wie die Erinnerung „Vorbereitung“ (reisen/due_rules.py)
    from reisen.due_rules import task_audience_q

    due_tasks = (
        TripTask.objects.filter(trip__in=trips, status=TripTask.Status.OPEN, due_date__lte=today)
        .filter(task_audience_q(user))
        .select_related('trip')
        .order_by('due_date', 'due_time', 'id')[:LIST_LIMIT]
    )

    def trip_info(trip):
        if trip is None:
            return None
        return {
            'id': trip.pk,
            'title': trip.title,
            'destination': trip.destination,
            'start_date': trip.start_date.isoformat(),
            'end_date': trip.end_date.isoformat(),
            'days_until': (trip.start_date - today).days,
        }

    # Reisedokumente, die in den nächsten 30 Tagen ablaufen oder schon abgelaufen sind (Reisen V2 Stufe 4) – nur eigene
    from reisen.models import TravelDocument

    expiring = TravelDocument.objects.filter(owner=user, valid_until__isnull=False, valid_until__lte=today + timedelta(days=30),
                                             valid_until__gte=today - timedelta(days=30)).order_by('valid_until', 'id')[:LIST_LIMIT]
    return {
        'documents': [{'id': d.pk, 'title': d.title, 'valid_until': d.valid_until.isoformat(), 'expired': d.valid_until < today}
                      for d in expiring],
        'current': trip_info(current),
        'upcoming': trip_info(upcoming),
        'events': _trip_moments(user, trips, today, tz),
        'tasks': [
            {
                'id': task.pk,
                'trip_id': task.trip_id,
                'trip_title': task.trip.title,
                'title': task.title,
                'due_date': task.due_date.isoformat(),
                'due_time': task.due_time.strftime('%H:%M') if task.due_time else None,
                'overdue': task.due_date < today,
            }
            for task in due_tasks
        ],
    }


def _finanzen(user, today):
    start, end = month_bounds(today)
    figures = month_figures(user, start, end)
    budget = figures['budget']
    return {
        'month': start.strftime('%Y-%m'),
        'budget': money(budget.amount) if budget else None,
        'expenses': money(figures['expense']),
        'available': money(figures['available']) if budget else None,
        'spent_today': money(
            figures['rows'].filter(type='EXPENSE', datum=today).aggregate(total=Sum('amount'))['total'] or 0
        ),
    }


def _tomorrow_organisation(user, day, tz):
    rows = [
        {'domain': 'organisation', 'kind': 'event', 'id': event.pk, 'title': event.title, 'context': event.location,
         # Schon vorher begonnen (mehrtägig): keine Uhrzeit, sie gälte für einen anderen Tag
         'time': None if event.all_day or starts.astimezone(tz).date() < day else starts.astimezone(tz).strftime('%H:%M')}
        for event, starts, _ends in organisation_services.events_between(user, day, day, tz)
    ]
    tasks = PersonalTask.objects.filter(owner=user, due_date=day, status__in=PersonalTask.ACTIVE_STATUSES, archived_at__isnull=True)
    return rows + [
        {'domain': 'organisation', 'kind': 'task', 'id': t.pk, 'title': t.title, 'context': '', 'time': _clock(t.due_time)}
        for t in tasks.order_by('due_time', 'id')
    ]


def _tomorrow_haushalt(user, day):
    membership = haushalt_services.membership_for(user)
    if membership is None:
        return []
    rows = [
        {'domain': 'haushalt', 'kind': 'task', 'id': t.pk, 'title': t.title, 'context': '', 'time': _clock(t.due_time)}
        for t in _household_tasks(user, membership.household).filter(due_date=day).order_by('due_time', 'id')
    ]
    if not haushalt_services.is_child_account(membership):
        rows += [
            {'domain': 'haushalt', 'kind': 'deadline', 'id': d['entry_id'], 'art': d['art'], 'title': d['title'], 'context': '', 'time': None}
            # Von heute aus gerechnet, damit dieselbe Frist hier und unter „Demnächst“ gleich entsteht
            for d in haushalt_services.upcoming_deadlines(membership.household, day - timedelta(days=1), 1)
            if d['date'] == day
        ]
    return rows


def _tomorrow_reisen(user, day, tz):
    from reisen.due_rules import task_audience_q

    trips = reminder_trips(KINDS[ObjectType.TRIP].visible(user), day)
    start = datetime.combine(day, time.min, tzinfo=tz)
    rows = []
    for m in _trip_moments(user, trips, day, tz):
        at = datetime.fromisoformat(m['at']).astimezone(tz)
        rows.append({'domain': 'reisen', 'kind': 'reminder' if m.get('reminder') else 'event', 'id': m['id'], 'trip_id': m['trip_id'],
                     'title': m['title'], 'context': m['trip_title'], 'time': at.strftime('%H:%M') if at >= start else None})
    tasks = TripTask.objects.filter(trip__in=trips, status=TripTask.Status.OPEN, due_date=day).filter(task_audience_q(user))
    return rows + [
        {'domain': 'reisen', 'kind': 'task', 'id': t.pk, 'trip_id': t.trip_id, 'title': t.title, 'context': t.trip.title, 'time': _clock(t.due_time)}
        for t in tasks.select_related('trip').order_by('due_time', 'id')
    ]


def _clock(value):
    return value.strftime('%H:%M') if value else None


def section_reader(page: str):
    """(section, failed): liest Bereiche einzeln, damit einer die Seite nicht mitreißt – auch für „Plan“ (plan.py)."""
    failed = []

    def section(name, read, fallback=None):
        """Der Sicherungspunkt hält die Datenbankverbindung nach einem Fehler benutzbar."""
        try:
            with transaction.atomic():
                return read()
        except Exception:
            logger.exception('„%s“: Abschnitt %s konnte nicht gelesen werden', page, name)
            if name not in failed:
                failed.append(name)
            return fallback

    return section, failed


def today_overview(user, tz_name: str, tomorrow: bool = False) -> dict:
    organisation = today_data(user, tz_name)  # prüft auch die Zeitzone
    tz = ZoneInfo(tz_name)
    today = date.fromisoformat(organisation['date'])
    section, failed = section_reader('Heute')

    result = {
        'date': organisation['date'],
        'timezone': tz_name,
        'organisation': organisation,
        'haushalt': section('haushalt', lambda: _haushalt(user, today)),
        'reisen': section('reisen', lambda: _reisen(user, today, tz)),
        'finanzen': section('finanzen', lambda: _finanzen(user, today)),
        'suggestions': section('vorschlaege', lambda: suggestions.for_user(user, limit=SUGGESTION_LIMIT), []),
        # Höchstens EIN starker Verknüpfungs-Vorschlag — sonst keiner (nie nur, um „Für dich“ zu füllen).
        'link_suggestion': section('vorschlaege', lambda: next(iter(link_suggestions.top_for_user(user)), None)),
    }
    if tomorrow:
        day = today + timedelta(days=1)
        rows = [
            *section('organisation', lambda: _tomorrow_organisation(user, day, tz), []),
            *section('haushalt', lambda: _tomorrow_haushalt(user, day), []),
            *section('reisen', lambda: _tomorrow_reisen(user, day, tz), []),
        ]
        # Mit Uhrzeit zuerst (chronologisch), dann ohne
        rows.sort(key=lambda r: (r['time'] is None, r['time'] or ''))
        result['tomorrow'] = {'date': day.isoformat(), 'items': rows[:LIST_LIMIT], 'count': len(rows)}
    result['failed'] = failed
    return result
