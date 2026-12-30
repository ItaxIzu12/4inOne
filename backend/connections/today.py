"""„Heute“ aus allen Bereichen — eine Antwort, ein Blick (D8: fokussiert).

Jeder Abschnitt nutzt dieselbe Sichtbarkeitsregel wie seine Domain
(ADR-001). Nichts wird kopiert, alles wird beim Aufruf gelesen:

- Organisation: eigene Termine und Aufgaben (organisation.views.today_data), Termine aus abonnierten Kalendern.
- Haushalt: fällige Aufgaben für mich oder niemanden, Ordnerfristen der
  nächsten Tage (nicht für Kind-Konten, wie im Haushaltsordner selbst),
  offene Einkäufe.
- Reisen: Termine heute in der Ortszeit (schedule.py, wie „Plan“), fällige Reiseaufgaben (für mich, oder niemandem
  zugeteilt und ich darf die Reise bearbeiten – dieselbe Regel wie die Erinnerung, reisen/due_rules.py), eigene
  Erinnerungen von heute, laufende und bald beginnende Reisen.
- Finanzen: nur die EIGENEN privaten Zahlen des Monats.
- Vorschläge: die wichtigsten offenen (connections/suggestions.py).

Ein Abschnitt, den die Person nicht hat (kein Haushalt), ist `null` — das
Frontend blendet ihn dann aus, statt eine leere Karte zu zeigen.

Fällt ein Bereich aus, bleibt der Rest nutzbar (D42, Stufe 2): sein Name steht in `failed`, der Fehler im Protokoll.
Mit `tomorrow=1` kommen der morgige Tag und die nächste Haushaltsaufgabe danach dazu – nach denselben Regeln wie heute."""

import logging
from datetime import timedelta

from django.db import transaction
from django.db.models import Q, Sum
from django.utils import timezone

from connections import link_suggestions, maintenance_planner, open_tasks, suggestions
from connections.models import ObjectType
from connections.registry import KINDS
from connections.schedule import on_day, subscribed_events, trip_events
from finanzen.calculation import money, month_figures
from finanzen.services import month_bounds
from haushalt import services as haushalt_services
from haushalt.models import ShoppingItem, Task as HouseholdTask
from organisation import services as organisation_services
from organisation.views import today_data
from reisen.lifecycle import reminder_trips

DEADLINE_DAYS = 14
TRIP_LEAD_DAYS = 14
NEXT_TASK_DAYS = 14
LIST_LIMIT = 8
SUGGESTION_LIMIT = 3

logger = logging.getLogger(__name__)


def _with_overdue(rows, today):
    return [{**row, 'overdue': row['due_date'] < today.isoformat()} for row in rows]


def _open_deadlines(user, household, today, days, planned_day=None):
    """Fristen des Haushaltsordners. Eine Wartung, die an `planned_day` schon als eigener Termin im Kalender steht, wäre
    dort ein zweites Mal dasselbe – sie bleibt nur als Termin."""
    rows = haushalt_services.upcoming_deadlines(household, today, days)
    if planned_day and any(row['art'] == 'wartung' and row['date'] == planned_day for row in rows):
        planned = maintenance_planner.planned_on(user, planned_day)
        rows = [row for row in rows if not (row['date'] == planned_day and row['ref'] in planned)]
    return rows


def _haushalt(user, today, ahead=False):
    """`ahead` (neue Navigation, D42): dazu die nächste Aufgabe nach morgen; doppelte Wartungen entfallen."""
    membership = haushalt_services.membership_for(user)
    if membership is None:
        return None
    household = membership.household
    due = open_tasks.household(user, household).filter(due_date__lte=today).order_by('due_date', 'due_time', 'id')
    tasks = _with_overdue(open_tasks.household_rows(user, due[:LIST_LIMIT]), today)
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
            for row in _open_deadlines(user, household, today, DEADLINE_DAYS, today if ahead else None)
        ]
    more = {}
    if ahead:
        coming = open_tasks.household(user, household).filter(
            due_date__gt=today + timedelta(days=1), due_date__lte=today + timedelta(days=NEXT_TASK_DAYS)
        ).order_by('due_date', 'due_time', 'id')[:1]
        more['next_task'] = next(iter(open_tasks.household_rows(user, coming)), None)
    return {
        **more,
        'tasks': tasks,
        'task_count': due.count(),
        'deadlines': deadlines[:LIST_LIMIT],
        'shopping_open': ShoppingItem.objects.filter(
            shopping_list__household=household, is_checked=False
        ).count(),
    }


def _trip_day(user, trips, day, tz):
    """Programmpunkte, Buchungen und eigene Erinnerungen eines Tages – dieselben Zeilen wie in „Plan“ (schedule.py)."""
    return on_day(trip_events(user, trips, day, day, tz), day)[:LIST_LIMIT]


def _trip_event(row):
    return {
        'id': row['id'], 'trip_id': row['trip_id'], 'trip_title': row['context'], 'title': row['title'],
        'at': row['at'].isoformat(), 'time': row['time'], 'local': row['local'], 'location': row['location'],
        **({row['kind']: True} if row['kind'] != 'event' else {}),
    }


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
    due_tasks = open_tasks.travel(user, trips).filter(due_date__lte=today).order_by('due_date', 'due_time', 'id')[:LIST_LIMIT]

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
        'events': [_trip_event(row) for row in _trip_day(user, trips, today, tz)],
        'tasks': [{**row, 'trip_title': row['context']} for row in _with_overdue(open_tasks.travel_rows(user, due_tasks), today)],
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


def _subscribed(user, day, tz):
    return on_day(subscribed_events(user, day, day, tz), day)


def _tomorrow_organisation(user, day, tz):
    rows = [
        {'domain': 'organisation', 'kind': 'event', 'id': occ.event.pk, 'title': occ.title, 'context': occ.location,
         # Schon vorher begonnen (mehrtägig): keine Uhrzeit, sie gälte für einen anderen Tag
         'time': None if occ.event.all_day or occ.starts_at.astimezone(tz).date() < day else occ.starts_at.astimezone(tz).strftime('%H:%M')}
        for occ in organisation_services.occurrences_between(user, day, day, tz)
    ]
    rows += [
        {'domain': 'organisation', 'kind': 'subscribed', 'id': row['id'], 'title': row['title'], 'context': row['context'], 'time': row['time']}
        for row in _subscribed(user, day, tz)
    ]
    return rows + [
        {'domain': 'organisation', 'kind': 'task', 'id': t.pk, 'title': t.title, 'context': '', 'time': open_tasks.clock(t.due_time)}
        for t in open_tasks.personal(user).filter(due_date=day).order_by('due_time', 'id')
    ]


def _tomorrow_haushalt(user, day):
    membership = haushalt_services.membership_for(user)
    if membership is None:
        return []
    rows = [
        {'domain': 'haushalt', 'kind': 'task', 'id': t.pk, 'title': t.title, 'context': '', 'time': open_tasks.clock(t.due_time)}
        for t in open_tasks.household(user, membership.household).filter(due_date=day).order_by('due_time', 'id')
    ]
    if not haushalt_services.is_child_account(membership):
        rows += [
            {'domain': 'haushalt', 'kind': 'deadline', 'id': d['entry_id'], 'art': d['art'], 'title': d['title'], 'context': '', 'time': None}
            # Von heute aus gerechnet, damit dieselbe Frist hier und unter „Demnächst“ gleich entsteht
            for d in _open_deadlines(user, membership.household, day - timedelta(days=1), 1, day)
            if d['date'] == day
        ]
    return rows


def _tomorrow_reisen(user, day, tz):
    trips = reminder_trips(KINDS[ObjectType.TRIP].visible(user), day)
    rows = [
        {'domain': 'reisen', 'kind': 'reminder' if row['kind'] == 'reminder' else 'event', 'id': row['id'], 'trip_id': row['trip_id'],
         'title': row['title'], 'context': row['context'], 'time': row['time'], 'local': row['local']}
        for row in _trip_day(user, trips, day, tz)
    ]
    return rows + [
        {'domain': 'reisen', 'kind': 'task', 'id': t.pk, 'trip_id': t.trip_id, 'title': t.title, 'context': t.trip.title, 'time': open_tasks.clock(t.due_time)}
        for t in open_tasks.travel(user, trips).filter(due_date=day).order_by('due_time', 'id')
    ]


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
    tz = organisation_services.zone(tz_name)  # prüft die Zeitzone, bevor ein Bereich gelesen wird
    today = timezone.now().astimezone(tz).date()
    section, failed = section_reader('Heute')
    # Leer statt null: Die App liest `items` immer; dass etwas fehlt, sagt `failed`
    nothing = {'date': today.isoformat(), 'timezone': tz_name, 'items': [], 'event_count': 0, 'open_task_count': 0, 'overdue_count': 0}

    result = {
        'date': today.isoformat(),
        'timezone': tz_name,
        'organisation': section('organisation', lambda: today_data(user, tz_name), nothing),
        # Eigenes Feld: `organisation` ist auch die Antwort von /organisation/today/ und Grundlage der Erinnerungs-E-Mail
        'subscribed': section('organisation', lambda: [
            {'id': row['id'], 'title': row['title'], 'context': row['context'], 'at': row['at'].isoformat(), 'time': row['time']}
            for row in _subscribed(user, today, tz)
        ][:LIST_LIMIT], []),
        'haushalt': section('haushalt', lambda: _haushalt(user, today, ahead=tomorrow)),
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
