"""„Plan“ (D42, docs/LUMIKNOT_V3_PLAN.md Stufe 3): Termine, offene Aufgaben und Reisen aus allen Bereichen, nur lesend.

Wie bei „Heute“ (today.py) gilt je Abschnitt die Sichtbarkeitsregel des Bereichs, nichts wird kopiert oder gespeichert:

- Termine: eigene und geteilte (organisation), abonnierte Kalender, Programmpunkte, Buchungen und eigene Erinnerungen der
  sichtbaren Reisen, dazu die Fristen und Zahlungen, die die Person in ihren Kalender geholt hat (auto_links.py).
- Aufgaben: eigene (Organisation), Haushaltsaufgaben für mich oder niemanden – auch ohne Verbindung –, Reiseaufgaben
  nach derselben Regel wie die Erinnerung (reisen/due_rules.py).
- Reisen: Zeiträume der sichtbaren, nicht abgesagten Reisen.
- Erledigt (nur mit `done=1`): was die Person in den letzten Wochen abgehakt hat, aus den Verläufen der Bereiche.

`shared` sagt je Zeile, ob außer mir noch jemand den Eintrag im Bereich sieht, `shared_label` mit wem (Kalender, Haushalt,
Mitreisende). Finanzen, Dokumente, Abos und eigene Erinnerungen sind immer persönlich; Beträge stehen hier nie.

Abgehakt wird im Bereich selbst; Auswahl und Zeilenform der Aufgaben teilt sich die Seite mit „Heute“ (open_tasks.py).
"""

from datetime import date, timedelta

from django.db.models import F
from django.utils import timezone
from rest_framework.exceptions import ValidationError

from connections import auto_links, maintenance_planner, open_tasks
from connections.models import AutoKind, ObjectType
from connections.registry import KINDS
from connections.schedule import in_period, span, subscribed_events, trip_events
from connections.today import section_reader
from core.invitations import display_name
from core.models import HouseholdMembership
from haushalt import services as haushalt_services
from organisation import services as organisation_services
from reisen.lifecycle import reminder_trips
from reisen.models import Trip, TripBooking, TripParticipant

MAX_DAYS = 62
# Je Bereich; darüber sagt `truncated`, dass die Liste nicht vollständig ist
TASK_LIMIT = 200
DONE_DAYS = 30


def _period(start, end) -> tuple[date, date]:
    try:
        first, last = date.fromisoformat(str(start)), date.fromisoformat(str(end))
    except ValueError:
        raise ValidationError({'start': 'Bitte Beginn und Ende als JJJJ-MM-TT angeben.'}) from None
    if last < first or (last - first).days >= MAX_DAYS:
        raise ValidationError({'end': f'Der Zeitraum darf höchstens {MAX_DAYS} Tage umfassen.'})
    # Am Rand des Kalenders ließe sich der Tag davor oder danach nicht mehr rechnen
    if first.year < 1900 or last.year > 2200:
        raise ValidationError({'start': 'Dieser Zeitraum liegt zu weit entfernt.'})
    return first, last


def _plan_row(row, *fields) -> dict:
    return {name: row[name] for name in (*fields, 'date', 'end_date', 'time')}


def _sharing(shared: bool, label: str = '') -> dict:
    return {'shared': shared, 'shared_label': label if shared else ''}


PRIVATE = _sharing(False)


def _event_sharing(user, event) -> dict:
    """Nur was die Person im Kalender auch sieht: Empfänger erfahren nicht, wer einen Termin sonst noch sieht."""
    if event.calendar_id:
        return _sharing(True, event.calendar.name)
    if event.owner_id != user.pk:
        return _sharing(True, f'Von {display_name(event.owner)}')
    return _sharing(bool(event.shares.all()), 'Von dir geteilt')


class _Shared:
    """Haushalt und Reisen mit anderen – einmal je Anfrage gelesen, erst wenn ein Abschnitt es braucht."""

    def __init__(self, user):
        self.user = user
        self._trips = None
        self._home = None

    @property
    def membership(self):
        return self._household()[0]

    def household(self) -> dict:
        return self._household()[1]

    def _household(self):
        if self._home is None:
            membership = haushalt_services.membership_for(self.user)
            others = bool(membership) and HouseholdMembership.objects.filter(
                household=membership.household).exclude(user=self.user).exists()
            self._home = (membership, _sharing(others, membership.household.name if membership else ''))
        return self._home

    def trip(self, trip_id) -> dict:
        if self._trips is None:
            visible = KINDS[ObjectType.TRIP].visible(self.user)
            foreign = set(visible.exclude(owner=self.user).values_list('pk', flat=True))
            joined = TripParticipant.objects.filter(trip__in=visible.values('pk')).exclude(user=self.user)
            self._trips = foreign | set(joined.values_list('trip_id', flat=True))
        return _sharing(trip_id in self._trips, 'Mitreisende')


def _organisation_events(user, start, end, tz):
    rows = [
        {'domain': 'organisation', 'kind': 'event', 'id': occ.event.pk, 'title': occ.title, 'context': occ.location,
         **span(occ.starts_at, occ.ends_at, occ.event.all_day, tz), **_event_sharing(user, occ.event)}
        for occ in organisation_services.occurrences_between(user, start, end, tz)
    ]
    rows += [
        {'domain': 'organisation', 'kind': 'subscribed', **_plan_row(row, 'id', 'title', 'context'), **PRIVATE}
        for row in subscribed_events(user, start, end, tz)
    ]
    return rows


def _derived(user, start, end, shared):
    """Fristen, Dokumente und Zahlungen, die im Kalender eingeschaltet sind. Reisen selbst kommen aus `_reisen`."""
    items = [item for item in auto_links.calendar_items(user, start, end)
             if item['kind'] != AutoKind.TRIP_ITINERARY and not item['key'].startswith('trip:')]
    # Steht eine Wartung schon als eigener Termin im Kalender, wäre die Frist daneben dasselbe noch einmal
    if any(item['key'].startswith('device:') for item in items):
        planned = maintenance_planner.planned_entries(user, start, end)
        items = [item for item in items if not (item['key'].startswith('device:') and (item['source_id'], item['date']) in planned)]
    bookings = [int(item['key'].split(':')[1]) for item in items if item['key'].startswith('booking-cancel:')]
    private = {f'booking-cancel:{pk}' for pk in TripBooking.objects.filter(
        pk__in=bookings, visibility=TripBooking.Visibility.PRIVATE).values_list('pk', flat=True)} if bookings else set()

    def sharing(item):
        if item['domain'] == 'haushalt':
            return shared.household()
        if item['domain'] == 'reisen' and not item['key'].startswith('document') and item['key'] not in private:
            return shared.trip(item['source_id'])
        return PRIVATE

    return [
        {'domain': item['domain'], 'kind': 'deadline', 'id': item['key'], 'title': item['title'], 'context': item['context'],
         'date': item['date'], 'end_date': None, 'time': None, 'source_type': item['source_type'], 'source_id': item['source_id'],
         **sharing(item)}
        for item in items
    ]


def _trips(user):
    return KINDS[ObjectType.TRIP].visible(user).exclude(status__in=(Trip.Status.CANCELLED, Trip.Status.DRAFT)).order_by('start_date', 'id')


def _trip_rows(user, start, end, shared):
    return [
        {'id': t.pk, 'title': t.title, 'destination': t.destination, 'start_date': t.start_date.isoformat(), 'end_date': t.end_date.isoformat(),
         **shared.trip(t.pk)}
        for t in _trips(user).filter(start_date__lte=end, end_date__gte=start)
    ]


def _trip_events(user, start, end, tz, shared):
    # Alle Reisen, nicht nur die der Woche: Erinnerungen und der Check-in-Beginn liegen oft lange vor der Abreise
    return [
        {'domain': 'reisen', 'kind': row['kind'], 'id': row['key'], **_plan_row(row, 'trip_id', 'title', 'context'), 'local': row['local'],
         **(PRIVATE if row['private'] else shared.trip(row['trip_id']))}
        for row in trip_events(user, _trips(user), start, end, tz)
    ]


def _due_first(queryset):
    """Mit Datum zuerst: Greift die Obergrenze, fehlen die ohne Termin."""
    return queryset.order_by(F('due_date').asc(nulls_last=True), F('due_time').asc(nulls_last=True), 'id')[:TASK_LIMIT + 1]


def _organisation_tasks(user):
    return [{**row, **PRIVATE} for row in open_tasks.personal_rows(_due_first(open_tasks.personal(user)))]


def _haushalt_tasks(user, shared):
    if not shared.membership:
        return []
    rows = open_tasks.household_rows(user, _due_first(open_tasks.household(user, shared.membership.household)))
    return [{**row, **shared.household()} for row in rows]


def _reisen_tasks(user, today, shared):
    trips = reminder_trips(KINDS[ObjectType.TRIP].visible(user), today)
    return [{**row, **shared.trip(row['trip_id'])} for row in open_tasks.travel_rows(user, _due_first(open_tasks.travel(user, trips)))]


def _done_tasks(user, since, section, shared, tz):
    """Zuletzt erledigt, neueste zuerst. Reiseaufgaben merken sich weder Zeitpunkt noch Person: dort zählt die letzte
    Änderung, und `done_on` bleibt leer."""
    def household():
        if not shared.membership:
            return []
        rows = open_tasks.household_done(user, shared.membership.household, since, TASK_LIMIT, tz)
        return [{**r, **shared.household()} for r in rows]

    lists = [
        section('organisation', lambda: [{**r, **PRIVATE} for r in open_tasks.personal_done(user, since, TASK_LIMIT, tz)], []),
        section('haushalt', household, []),
        section('reisen', lambda: [{**r, **shared.trip(r['trip_id'])} for r in open_tasks.travel_done(user, _trips(user), since, TASK_LIMIT)], []),
    ]
    rows = [row for part in lists for row in part]
    rows.sort(key=lambda r: r['done_on'] or '', reverse=True)
    return rows


def plan_overview(user, start, end, tz_name: str, done: bool = False) -> dict:
    tz = organisation_services.zone(tz_name)
    first, last = _period(start, end)
    now = timezone.now()
    today = now.astimezone(tz).date()
    section, failed = section_reader('Plan')
    shared = _Shared(user)

    # Haushaltsfristen und Zahlungen im Kalender hängen an auto_links, nicht am Bereich: eigener Name im Fehlerfall
    items = [
        *section('organisation', lambda: _organisation_events(user, first, last, tz), []),
        *section('reisen', lambda: _trip_events(user, first, last, tz, shared), []),
        *section('verbindungen', lambda: _derived(user, first, last, shared), []),
    ]
    items = [row for row in items if in_period(row, first, last)]
    # Ganztägiges vor Uhrzeiten, wie im Kalender
    items.sort(key=lambda r: (r['date'], r['time'] or '', r['title'].casefold()))

    lists = [
        section('organisation', lambda: _organisation_tasks(user), []),
        section('haushalt', lambda: _haushalt_tasks(user, shared), []),
        section('reisen', lambda: _reisen_tasks(user, today, shared), []),
    ]
    tasks = [task for rows in lists for task in rows[:TASK_LIMIT]]
    tasks.sort(key=lambda t: (t['due_date'] is None, t['due_date'] or '', t['due_time'] is None, t['due_time'] or ''))
    return {
        'start': first.isoformat(),
        'end': last.isoformat(),
        'today': today.isoformat(),
        'timezone': tz_name,
        'items': items,
        'tasks': tasks,
        'trips': section('reisen', lambda: _trip_rows(user, first, last, shared), []),
        **({'done': _done_tasks(user, now - timedelta(days=DONE_DAYS), section, shared, tz)} if done else {}),
        'truncated': any(len(rows) > TASK_LIMIT for rows in lists),
        'failed': failed,
    }
