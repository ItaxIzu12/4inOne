"""Reise-Erinnerungen in der Glocke (Travel R1, 18.12.2026, docs/travel/TRAVEL_REMINDER_SYSTEM.md und
TRAVEL_NOTIFICATION_RULES.md).

Dieselben fälligen Vorkommen wie für Push (`push_reminders.due_reminders`), aber an alle Berechtigten – auch ohne Gerät
und ohne Push-Schlüssel. Gespeichert wird nur Verweis und Fälligkeit (`core.Notification`, Art REMINDER, eindeutig je
Person und Schlüssel); den Text baut `notices()` beim Anzeigen aus der aktuellen Quelle. Ist die Quelle weg,
storniert, nicht mehr sichtbar oder ihr Zeitpunkt geändert, erscheint die Zeile nicht mehr.

Travel R3 (18.12.2026): auch Hotel-Check-in/-out, Mietwagen, Programmpunkte, Vorbereitungsaufgaben und Dokumente,
Abfahrt auch für Bus, Fähre und Transfer (Regeln in TRAVEL_NOTIFICATION_RULES.md § 2).

Travel R5 (19.12.2026): eigene Erinnerungen (`CUSTOM`, `TripReminder`), nur an die Person selbst.
"""

from __future__ import annotations

from datetime import datetime

from django.db import IntegrityError, transaction
from django.utils import timezone

from core.models import Notification

from . import lifecycle, reminder_prefs
from .access import trips_visible_to
from .booking_moments import route
from .models import TripBooking, TripEvent, TripReminder, TripTask, TravelDocument
from .push_reminders import (
    CAR_LEAD, EVENT_LEAD, LATE_AFTER, departure_lead, departure_title, document_due, event_reservation_due, event_zone,
    stay_in_due, stay_out_due, still_valid, task_due, trip_start_due,
)

AREA = 'reisen'


def deliver_inapp(now: datetime | None = None, dry_run: bool = False) -> dict:
    """Fällige Erinnerungen in die Glocke. Doppelte oder gleichzeitige Läufe sind sicher (eindeutiger Schlüssel)."""
    now = now or timezone.now()
    stats = {'due': 0, 'created': 0, 'skipped': 0, 'expired': 0, 'removed': 0}
    # Nachholen nach einem Ausfall: nur, was noch gilt (Regel 9); Verfallenes nur zählen.
    reminders, stats['expired'] = still_valid(now)
    for reminder in reminders:
        stats['due'] += 1
        members = reminder_prefs.members(reminder.trip_id, reminder.only_user, reminder.editors_only)
        # R4: wer die Art in der Glocke ausgeschaltet hat, bekommt keine Zeile
        for user_id in reminder_prefs.allowed(members, reminder.topic, reminder_prefs.INAPP):
            if dry_run:
                stats['created'] += 1
                continue
            try:
                with transaction.atomic():
                    Notification.objects.create(
                        user_id=user_id, kind=Notification.Kind.REMINDER, key=reminder.key[:120], area=AREA,
                        topic=reminder.topic, due_at=reminder.due_at, ref_id=reminder.trip_id, source_id=reminder.source_id,
                    )
            except IntegrityError:
                stats['skipped'] += 1
                continue
            stats['created'] += 1
    if not dry_run:
        stats['removed'] = cleanup()
    return stats


def cleanup() -> int:
    """Aufräumen der Glocke (R1: nach 60 Tagen; Travel R6: auch sofort, wenn die Reise gelöscht ist oder die Person
    nicht mehr dazugehört). Solche Zeilen waren schon unsichtbar (`notices` liefert für sie nichts), belegten aber
    Plätze in der Liste (`core.notifications.REMINDER_LIMIT`). Die Glocke speichert keinen Inhalt, nur Verweise."""
    from django.db.models import Exists, OuterRef, Q

    from core.notifications import KEEP_REMINDERS

    from .models import Trip

    rows = Notification.objects.filter(kind=Notification.Kind.REMINDER, area=AREA)
    member = Trip.objects.filter(pk=OuterRef('ref_id')).filter(
        Q(owner_id=OuterRef('user_id')) | Q(participants__user_id=OuterRef('user_id')))
    # Alter nach der echten Uhr: `created_at` ist die echte Anlagezeit, auch wenn der Lauf mit anderem `now` rechnet
    old, _ = rows.filter(created_at__lt=timezone.now() - KEEP_REMINDERS).delete()
    gone, _ = rows.exclude(Exists(member)).delete()
    return old + gone


def _ts(at: datetime) -> int:
    return int(at.timestamp())


def _local(at: datetime, tz_name: str) -> datetime:
    from .push_reminders import _zone

    return at.astimezone(_zone(tz_name))


KIND_WORD = {'FLIGHT': 'Flug', 'TRAIN': 'Zug', 'BUS': 'Bus', 'FERRY': 'Fähre', 'TRANSFER': 'Transfer'}
KIND_ICON = {'FLIGHT': 'travel', 'TRAIN': 'train', 'BUS': 'bus', 'FERRY': 'ship', 'TRANSFER': 'car'}
BOOKING_TOPICS = ('CHECKIN', 'DEPARTURE', 'STAY_IN', 'STAY_OUT', 'CAR_PICKUP', 'CAR_DROPOFF')
EVENT_TOPICS = ('EVENT', 'EVENT_RESERVATION')


def _zone_word(tz_name: str, place: str = '') -> str:
    if place:
        return f'Ortszeit {place}'
    return f'Ortszeit {tz_name.split("/")[-1].replace("_", " ")}' if tz_name else 'Ortszeit'


def _sentence(text: str) -> str:
    """Satzende ohne doppelten Punkt nach einem Datum („am 10.05.“)."""
    return text if text.endswith('.') else f'{text}.'


def _label(due: datetime, where: str) -> str:
    return f'fällig {due:%d.%m.}, {due:%H:%M} {where}'


def notices(user, rows) -> dict[int, dict]:
    """core/registry.py › reminder_notices: nur Zeilen, die noch zur aktuellen Quelle passen."""
    from django.conf import settings

    rows = [r for r in rows if r.area == AREA]
    if not rows:
        return {}
    trips = {t.pk: t for t in trips_visible_to(user).filter(pk__in={r.ref_id for r in rows},
                                                              status__in=lifecycle.REMINDER_STATUSES)}
    booking_ids = {r.source_id for r in rows if r.topic in BOOKING_TOPICS}
    bookings = {
        b.pk: b for b in TripBooking.objects.filter(pk__in=booking_ids, trip_id__in=trips)
        .exclude(status=TripBooking.Status.CANCELLED)
        if b.visibility != TripBooking.Visibility.PRIVATE or b.created_by_id == user.pk
    }
    events = {e.pk: e for e in TripEvent.objects.filter(pk__in={r.source_id for r in rows if r.topic in EVENT_TOPICS},
                                                         trip_id__in=trips).select_related('trip')}
    tasks = {t.pk: t for t in TripTask.objects.filter(pk__in={r.source_id for r in rows if r.topic == 'PREP_TASK'},
                                                       trip_id__in=trips, status=TripTask.Status.OPEN).select_related('trip')}
    docs = {d.pk: d for d in TravelDocument.objects.filter(pk__in={r.source_id for r in rows if r.topic == 'DOCUMENT'},
                                                            trip_id__in=trips, owner=user).select_related('trip')}
    own = {r.pk: r for r in TripReminder.objects.filter(pk__in={r.source_id for r in rows if r.topic == 'CUSTOM'},
                                                         trip_id__in=trips, owner=user)}
    out: dict[int, dict] = {}
    for row in rows:
        trip = trips.get(row.ref_id)
        if trip is None:
            continue
        query = {'trip': trip.pk}
        late = bool(row.due_at and row.created_at - row.due_at > LATE_AFTER)  # Regel 8: nach einem Ausfall nachgeholt
        base = {'topic': row.topic, 'link': '/reisen/meine-reisen', 'query': query, 'late': late}
        if row.topic == 'TRIP_START':
            if row.key != f'tripstart:{trip.pk}:{trip.start_date.isoformat()}':
                continue
            due, _ = trip_start_due(trip)
            # Zone nur nennen, wenn sie nicht die des Servers (also zu Hause) ist
            zone = '' if due.tzinfo.key == settings.TIME_ZONE else f' Ortszeit {due.tzinfo.key.split("/")[-1].replace("_", " ")}'
            out[row.pk] = {**base, 'title': 'Morgen geht’s los', 'icon': 'luggage',
                           'text': f'„{trip.title}“ beginnt am {trip.start_date:%d.%m.%Y}. Ein Blick in Packliste und Ablauf lohnt sich.',
                           'due_at': due.isoformat(), 'due_label': f'fällig {due:%d.%m.}, {due:%H:%M} Uhr{zone}'}
            continue
        if row.topic in EVENT_TOPICS:
            notice = _event_notice(row, events.get(row.source_id))
        elif row.topic == 'PREP_TASK':
            notice = _task_notice(row, tasks.get(row.source_id))
        elif row.topic == 'DOCUMENT':
            notice = _document_notice(row, docs.get(row.source_id))
        elif row.topic == 'CUSTOM':
            notice = _custom_notice(row, own.get(row.source_id))
        else:
            notice = _booking_notice(row, bookings.get(row.source_id), late)
        if notice is not None:
            query['tab'] = notice.pop('tab')
            out[row.pk] = {**base, **notice}
    return out


def _booking_notice(row, b: TripBooking | None, late: bool) -> dict | None:
    if b is None:
        return None
    where = _zone_word(b.start_tz, b.from_place)
    if row.topic == 'CHECKIN':
        if b.checked_in_at or not b.checkin_opens_at or row.key != f'checkin:{b.pk}:{_ts(b.checkin_opens_at)}':
            return None
        due, dep = _local(b.checkin_opens_at, b.start_tz), _local(b.starts_at, b.start_tz)
        number = f' · {b.flight_number}' if b.flight_number else ''
        return {'title': 'Online-Check-in ist offen', 'icon': 'ticket', 'tab': 'buchungen',
                'text': f'Flug {route(b)}{number} am {dep:%d.%m.} um {dep:%H:%M} Uhr {where}.',
                'due_at': b.checkin_opens_at.isoformat(), 'due_label': _label(due, where)}
    if row.topic == 'DEPARTURE':
        if row.key != f'departure:{b.pk}:{_ts(b.starts_at)}' or b.kind not in KIND_WORD:
            return None
        lead = departure_lead(b)
        dep, due = _local(b.starts_at, b.start_tz), _local(b.starts_at - lead, b.start_tz)
        return {'title': departure_title(b, late), 'icon': KIND_ICON[b.kind], 'tab': 'buchungen',
                'text': f'{KIND_WORD[b.kind]} {route(b)} um {dep:%H:%M} Uhr {where}.',
                'due_at': (b.starts_at - lead).isoformat(), 'due_label': _label(due, where)}
    if row.topic in ('STAY_IN', 'STAY_OUT'):
        if b.status not in (TripBooking.Status.BOOKED, TripBooking.Status.CONFIRMED):
            return None
        checkin = row.topic == 'STAY_IN'
        moment = stay_in_due(b) if checkin else stay_out_due(b)
        if moment is None or row.key != f'{"stayin" if checkin else "stayout"}:{b.pk}:{_ts(moment[0])}':
            return None
        tz_name = b.start_tz if checkin else (b.end_tz or b.start_tz)
        stay_where = _zone_word(tz_name, b.to_place or b.from_place)
        due = _local(moment[0], tz_name)
        timed = b.start_time if checkin else b.end_time
        at = _local(b.starts_at if checkin else b.ends_at, tz_name) if timed else None
        day = b.start_date if checkin else b.end_date
        when = f'am {day:%d.%m.} um {at:%H:%M} Uhr' if at else f'am {day:%d.%m.}'
        return {'title': 'Check-in in der Unterkunft' if checkin else 'Check-out aus der Unterkunft', 'icon': 'bed',
                'tab': 'buchungen', 'text': _sentence(f'{b.title or "Unterkunft"} {when}'),
                'due_at': moment[0].isoformat(), 'due_label': _label(due, stay_where)}
    if row.topic in ('CAR_PICKUP', 'CAR_DROPOFF'):
        pickup = row.topic == 'CAR_PICKUP'
        at = b.starts_at if pickup else b.ends_at
        if at is None or not (b.start_time if pickup else b.end_time) or row.key != f'{"carpick" if pickup else "cardrop"}:{b.pk}:{_ts(at - CAR_LEAD)}':
            return None
        tz_name = b.start_tz if pickup else (b.end_tz or b.start_tz)
        place = b.from_place if pickup else (b.to_place or b.from_place)
        car_where = _zone_word(tz_name, place)
        local = _local(at, tz_name)
        return {'title': 'Mietwagen abholen' if pickup else 'Mietwagen zurückgeben', 'icon': 'car', 'tab': 'buchungen',
                'text': f'{b.title or "Mietwagen"} um {local:%H:%M} Uhr' + (f' in {place}.' if place else '.'),
                'due_at': (at - CAR_LEAD).isoformat(), 'due_label': _label(_local(at - CAR_LEAD, tz_name), car_where)}
    return None


def _event_notice(row, e: TripEvent | None) -> dict | None:
    if e is None or e.untimed:
        return None
    zone = event_zone(e)
    local = e.starts_at.astimezone(zone)
    where = _zone_word(zone.key, e.location)
    if row.topic == 'EVENT':
        due = e.starts_at - EVENT_LEAD
        if row.key != f'event:{e.pk}:{_ts(due)}':
            return None
        return {'title': 'Gleich im Programm', 'icon': 'calendar', 'tab': 'ablauf',
                'text': f'{e.title} um {local:%H:%M} Uhr' + (f' · {e.location}.' if e.location else '.'),
                'due_at': due.isoformat(), 'due_label': _label(due.astimezone(zone), where)}
    if e.reservation != TripEvent.Reservation.NEEDED:
        return None
    due, _ = event_reservation_due(e)
    if row.key != f'eventres:{e.pk}:{_ts(due)}':
        return None
    return {'title': 'Reservierung noch offen', 'icon': 'calendar', 'tab': 'ablauf',
            'text': f'{e.title} am {local:%d.%m.} um {local:%H:%M} Uhr ist als „Reservierung nötig“ markiert.',
            'due_at': due.isoformat(), 'due_label': _label(due, where)}


def _task_notice(row, t: TripTask | None) -> dict | None:
    if t is None or t.due_date is None:
        return None
    due, _ = task_due(t)
    if row.key != f'preptask:{t.pk}:{_ts(due)}':
        return None
    when = f'heute um {due:%H:%M} Uhr' if t.due_time else f'am {t.due_date:%d.%m.}'
    return {'title': 'Reisevorbereitung fällig', 'icon': 'list-checks', 'tab': 'planung',
            'text': _sentence(f'{t.title} – fällig {when}'), 'due_at': due.isoformat(),
            'due_label': f'fällig {due:%d.%m.}, {due:%H:%M} Uhr'}


def _document_notice(row, d: TravelDocument | None) -> dict | None:
    if d is None:
        return None
    moment = document_due(d)
    if moment is None or row.key != f'document:{d.pk}:{_ts(moment[0])}':
        return None
    during = d.trip.end_date and d.valid_until < d.trip.end_date
    reason = 'läuft vor dem Ende der Reise ab' if during else 'läuft bald ab'
    return {'title': 'Reisedokument prüfen', 'icon': 'file-text', 'tab': 'dokumente',
            'text': f'{d.title} {reason} (gültig bis {d.valid_until:%d.%m.%Y}).',
            'due_at': moment[0].isoformat(), 'due_label': f'fällig {moment[0]:%d.%m.}, {moment[0]:%H:%M} Uhr'}


def _custom_notice(row, r: TripReminder | None) -> dict | None:
    """Travel R5: eigene Erinnerung – ihr Titel und die eingetragene Ortszeit; die Notiz steht nur in der Reise."""
    if r is None or row.key != f'custom:{r.pk}:{_ts(r.remind_at)}':
        return None
    local = _local(r.remind_at, r.timezone)
    from django.conf import settings

    zone = '' if r.timezone in ('', settings.TIME_ZONE) else f' {_zone_word(r.timezone)}'
    return {'title': 'Deine Reiseerinnerung', 'icon': 'bell', 'tab': 'planung',
            'text': _sentence(f'{r.title} – {local:%d.%m.} um {local:%H:%M} Uhr{zone}'),
            'due_at': r.remind_at.isoformat(), 'due_label': f'fällig {local:%d.%m.}, {local:%H:%M} Uhr{zone}'}
