"""„Plan“ (D42, docs/LUMIKNOT_V3_PLAN.md Stufe 3): Termine, offene Aufgaben und Reisen aus allen Bereichen, nur lesend.

Wie bei „Heute“ (today.py) gilt je Abschnitt die Sichtbarkeitsregel des Bereichs, nichts wird kopiert oder gespeichert:

- Termine: eigene und geteilte (organisation), abonnierte Kalender, Programmpunkte, Buchungen und eigene Erinnerungen der
  sichtbaren Reisen, dazu die Fristen und Zahlungen, die die Person in ihren Kalender geholt hat (auto_links.py).
- Aufgaben: eigene (Organisation), Haushaltsaufgaben für mich oder niemanden – auch ohne Verbindung –, Reiseaufgaben
  nach derselben Regel wie die Erinnerung (reisen/due_rules.py).
- Reisen: Zeiträume der sichtbaren, nicht abgesagten Reisen.

Abgehakt wird im Bereich selbst. `can_complete` sagt vorher, ob er das zulässt: Wer eine Reise nur ansehen darf, sieht
die eigene Aufgabe, kann sie dort aber nicht ändern.
"""

from datetime import date, datetime, time, timedelta

from django.db.models import F, Q
from django.utils import timezone
from rest_framework.exceptions import ValidationError

from connections import auto_links
from connections.models import AutoKind, ObjectType
from connections.registry import KINDS
from connections.today import _clock, _household_tasks, section_reader
from haushalt import services as haushalt_services
from organisation import services as organisation_services, subscriptions
from organisation.models import PersonalTask
from reisen.access import trips_editable_by
from reisen.booking_moments import moments, visible_bookings
from reisen.due_rules import own_reminders_between, task_audience_q
from reisen.lifecycle import reminder_trips
from reisen.models import Trip, TripEvent, TripTask

MAX_DAYS = 62
# Je Bereich; darüber sagt `truncated`, dass die Liste nicht vollständig ist
TASK_LIMIT = 200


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


def _span(starts, ends, all_day, tz) -> dict:
    """Tag(e) und Uhrzeit in `tz`. Endet etwas um Mitternacht, gehört der neue Tag nicht mehr dazu."""
    first = starts.astimezone(tz)
    last = ends.astimezone(tz) if ends else first
    if not all_day and last > first and last.time() == time.min:
        last -= timedelta(microseconds=1)
    return {
        'date': first.date().isoformat(),
        'end_date': last.date().isoformat() if last.date() > first.date() else None,
        'time': None if all_day else first.strftime('%H:%M'),
    }


def _in_period(row, start, end) -> bool:
    return row['date'] <= end.isoformat() and (row['end_date'] or row['date']) >= start.isoformat()


def _organisation_events(user, start, end, tz):
    rows = [
        {'domain': 'organisation', 'kind': 'event', 'id': event.pk, 'title': event.title, 'context': event.location,
         **_span(starts, ends, event.all_day, tz)}
        for event, starts, ends in organisation_services.events_between(user, start, end, tz)
    ]
    # Abos gehören nur der Person selbst; der Name des Abos sagt, woher der Termin kommt
    rows += [
        {'domain': 'organisation', 'kind': 'subscribed', 'id': event.pk, 'title': event.title, 'context': event.subscription.name,
         **_span(event.starts_at, event.ends_at, event.all_day, tz)}
        for event in subscriptions.events_between(user, start, end, tz)
    ]
    return rows


def _derived(user, start, end):
    """Fristen, Dokumente und Zahlungen, die im Kalender eingeschaltet sind. Reisen selbst kommen aus `_reisen`."""
    return [
        {'domain': item['domain'], 'kind': 'deadline', 'id': item['key'], 'title': item['title'], 'context': item['context'],
         'date': item['date'], 'end_date': None, 'time': None, 'source_type': item['source_type'], 'source_id': item['source_id']}
        for item in auto_links.calendar_items(user, start, end)
        if item['kind'] != AutoKind.TRIP_ITINERARY and not item['key'].startswith('trip:')
    ]


def _trips(user):
    return KINDS[ObjectType.TRIP].visible(user).exclude(status__in=(Trip.Status.CANCELLED, Trip.Status.DRAFT)).order_by('start_date', 'id')


def _trip_rows(user, start, end):
    return [
        {'id': t.pk, 'title': t.title, 'destination': t.destination, 'start_date': t.start_date.isoformat(), 'end_date': t.end_date.isoformat()}
        for t in _trips(user).filter(start_date__lte=end, end_date__gte=start)
    ]


def _trip_events(user, start, end, tz):
    """Programmpunkte und Buchungen in der Ortszeit (`local`: der Ort hat eine eigene Zone), Erinnerungen in meiner Zeit."""
    # Alle Reisen, nicht nur die der Woche: Erinnerungen und der Check-in-Beginn liegen oft lange vor der Abreise
    trips = {t.pk: t for t in _trips(user)}
    if not trips:
        return []
    # Ein Tag Rand für Ortszeiten jenseits der Datumsgrenze; `_in_period` schneidet genau zu
    edge = timedelta(days=1)
    lower = datetime.combine(start - edge, time.min, tzinfo=tz)
    upper = datetime.combine(end + 2 * edge, time.min, tzinfo=tz)
    # Als eigener Termin verknüpfte Programmpunkte stehen schon unter Organisation
    linked = auto_links._linked_event_keys(user, list(trips))

    def row(kind, pk, trip_id, title, span, local):
        return {'domain': 'reisen', 'kind': kind, 'id': pk, 'trip_id': trip_id, 'title': title, 'context': trips[trip_id].title,
                **span, 'local': local}

    def place(name):
        zone = organisation_services.zone_or_default(name) if name else tz
        return zone, zone.key != tz.key

    rows = []
    events = TripEvent.objects.filter(trip_id__in=trips, starts_at__lt=upper).filter(Q(starts_at__gte=lower) | Q(ends_at__gte=lower))
    for event in events.order_by('starts_at', 'id'):
        zone, local = place(event.timezone)
        span = _span(event.starts_at, event.ends_at, False, zone)
        if event.untimed:  # nur der Tag zählt
            span['time'], local = None, False
        if (event.trip_id, event.title.strip().casefold(), timezone.localtime(event.starts_at).date()) not in linked:
            rows.append(row('event', event.pk, event.trip_id, event.title, span, local))
    window = Q()
    for field in ('starts_at', 'ends_at', 'checkin_opens_at'):
        window |= Q(**{f'{field}__gte': lower, f'{field}__lt': upper})
    # Lange Aufenthalte und Fahrten beginnen womöglich vorher und enden später
    window |= Q(starts_at__lt=lower, ends_at__gte=upper)
    for booking in visible_bookings(user, list(trips)).filter(window):
        for m in moments(booking):
            if m.starts_at:
                zone, local = place(m.timezone)
                span = _span(m.starts_at, m.ends_at, False, zone)
            else:
                span, local = {'date': m.day.isoformat(), 'end_date': None, 'time': None}, False
            rows.append(row('booking', m.key, booking.trip_id, m.title, span, local))
    for r in own_reminders_between(user, Trip.objects.filter(pk__in=trips), lower, upper):
        rows.append(row('reminder', r.pk, r.trip_id, r.title, _span(r.remind_at, None, False, tz), False))
    return rows


def _task(domain, task, **more):
    return {'domain': domain, 'id': task.pk, 'title': task.title, 'context': '', 'due_date': task.due_date.isoformat() if task.due_date else None,
            'due_time': _clock(task.due_time), 'can_complete': True, **more}


def _due_first(queryset):
    """Mit Datum zuerst: Greift die Obergrenze, fehlen die ohne Termin."""
    return queryset.order_by(F('due_date').asc(nulls_last=True), F('due_time').asc(nulls_last=True), 'id')[:TASK_LIMIT + 1]


def _organisation_tasks(user):
    tasks = PersonalTask.objects.filter(owner=user, status__in=PersonalTask.ACTIVE_STATUSES, archived_at__isnull=True).select_related('parent')
    return [_task('organisation', t, context=t.parent.title if t.parent else t.project) for t in _due_first(tasks)]


def _haushalt_tasks(user):
    membership = haushalt_services.membership_for(user)
    if membership is None:
        return []
    return [
        # Rhythmus für dieselbe Regel wie im Haushalt: Routinen lassen sich nicht vorarbeiten (tasks-logic › notYetCompletable)
        _task('haushalt', t, recurrence_days=t.recurrence_days, recurrence_months=t.recurrence_months, mine=t.assigned_to_id == user.pk)
        for t in _due_first(_household_tasks(user, membership.household))
    ]


def _reisen_tasks(user, today):
    trips = reminder_trips(KINDS[ObjectType.TRIP].visible(user), today)
    tasks = TripTask.objects.filter(trip__in=trips, status=TripTask.Status.OPEN).filter(task_audience_q(user)).select_related('trip')
    editable = set(trips_editable_by(user).values_list('pk', flat=True))
    return [_task('reisen', t, trip_id=t.trip_id, context=t.trip.title, can_complete=t.trip_id in editable) for t in _due_first(tasks)]


def plan_overview(user, start, end, tz_name: str) -> dict:
    tz = organisation_services.zone(tz_name)
    first, last = _period(start, end)
    today = timezone.now().astimezone(tz).date()
    section, failed = section_reader('Plan')

    # Haushaltsfristen und Zahlungen im Kalender hängen an auto_links, nicht am Bereich: eigener Name im Fehlerfall
    items = [
        *section('organisation', lambda: _organisation_events(user, first, last, tz), []),
        *section('reisen', lambda: _trip_events(user, first, last, tz), []),
        *section('verbindungen', lambda: _derived(user, first, last), []),
    ]
    items = [row for row in items if _in_period(row, first, last)]
    # Ganztägiges vor Uhrzeiten, wie im Kalender
    items.sort(key=lambda r: (r['date'], r['time'] or '', r['title'].casefold()))

    lists = [
        section('organisation', lambda: _organisation_tasks(user), []),
        section('haushalt', lambda: _haushalt_tasks(user), []),
        section('reisen', lambda: _reisen_tasks(user, today), []),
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
        'trips': section('reisen', lambda: _trip_rows(user, first, last), []),
        'truncated': any(len(rows) > TASK_LIMIT for rows in lists),
        'failed': failed,
    }
