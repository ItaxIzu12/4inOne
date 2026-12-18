"""Reise-Erinnerungen in der Glocke (Travel R1, 18.12.2026, docs/travel/TRAVEL_REMINDER_SYSTEM.md und
TRAVEL_NOTIFICATION_RULES.md).

Dieselben fälligen Vorkommen wie für Push (`push_reminders.due_reminders`), aber an alle Berechtigten – auch ohne Gerät
und ohne Push-Schlüssel. Gespeichert wird nur Verweis und Fälligkeit (`core.Notification`, Art REMINDER, eindeutig je
Person und Schlüssel); den Text baut `notices()` beim Anzeigen aus der aktuellen Quelle. Ist die Quelle weg,
storniert, nicht mehr sichtbar oder ihr Zeitpunkt geändert, erscheint die Zeile nicht mehr.
"""

from __future__ import annotations

from datetime import datetime

from django.db import IntegrityError, transaction
from django.utils import timezone

from core.models import Notification

from . import lifecycle
from .access import trips_visible_to
from .booking_moments import route
from .models import Trip, TripBooking, TripParticipant
from .push_reminders import DEPARTURE_LEAD, LATE_AFTER, departure_title, still_valid, trip_start_due

AREA = 'reisen'


def _members(trip_id: int, only_user: int | None) -> set[int]:
    trip = Trip.objects.filter(pk=trip_id).only('owner_id').first()
    if trip is None:
        return set()
    members = set(TripParticipant.objects.filter(trip_id=trip_id, user__isnull=False).values_list('user_id', flat=True))
    members.add(trip.owner_id)
    if only_user is not None:
        members &= {only_user}
    return members


def deliver_inapp(now: datetime | None = None, dry_run: bool = False) -> dict:
    """Fällige Erinnerungen in die Glocke. Doppelte oder gleichzeitige Läufe sind sicher (eindeutiger Schlüssel)."""
    from core.notifications import KEEP_REMINDERS

    now = now or timezone.now()
    stats = {'due': 0, 'created': 0, 'skipped': 0, 'expired': 0}
    # Nachholen nach einem Ausfall: nur, was noch gilt (Regel 9); Verfallenes nur zählen.
    reminders, stats['expired'] = still_valid(now)
    for reminder in reminders:
        stats['due'] += 1
        for user_id in _members(reminder.trip_id, reminder.only_user):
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
        Notification.objects.filter(kind=Notification.Kind.REMINDER, area=AREA,
                                    created_at__lt=timezone.now() - KEEP_REMINDERS).delete()
    return stats


def _ts(at: datetime) -> int:
    return int(at.timestamp())


def _local(at: datetime, tz_name: str) -> datetime:
    from .push_reminders import _zone

    return at.astimezone(_zone(tz_name))


def notices(user, rows) -> dict[int, dict]:
    """core/registry.py › reminder_notices: nur Zeilen, die noch zur aktuellen Quelle passen."""
    from django.conf import settings

    rows = [r for r in rows if r.area == AREA]
    if not rows:
        return {}
    trips = {t.pk: t for t in trips_visible_to(user).filter(pk__in={r.ref_id for r in rows},
                                                              status__in=lifecycle.REMINDER_STATUSES)}
    booking_ids = {r.source_id for r in rows if r.topic in ('CHECKIN', 'DEPARTURE')}
    bookings = {
        b.pk: b for b in TripBooking.objects.filter(pk__in=booking_ids, trip_id__in=trips)
        .exclude(status=TripBooking.Status.CANCELLED)
        if b.visibility != TripBooking.Visibility.PRIVATE or b.created_by_id == user.pk
    }
    out: dict[int, dict] = {}
    for row in rows:
        trip = trips.get(row.ref_id)
        if trip is None:
            continue
        query = {'trip': trip.pk}
        late = bool(row.due_at and row.created_at - row.due_at > LATE_AFTER)  # Regel 8: nach einem Ausfall nachgeholt
        if row.topic == 'TRIP_START':
            if row.key != f'tripstart:{trip.pk}:{trip.start_date.isoformat()}':
                continue
            due, _ = trip_start_due(trip)
            # Zone nur nennen, wenn sie nicht die des Servers (also zu Hause) ist
            zone = '' if due.tzinfo.key == settings.TIME_ZONE else f' Ortszeit {due.tzinfo.key.split("/")[-1].replace("_", " ")}'
            out[row.pk] = {'topic': row.topic, 'title': 'Morgen geht’s los', 'icon': 'luggage',
                           'text': f'„{trip.title}“ beginnt am {trip.start_date:%d.%m.%Y}. Ein Blick in Packliste und Ablauf lohnt sich.',
                           'due_at': due.isoformat(), 'due_label': f'fällig {due:%d.%m.}, {due:%H:%M} Uhr{zone}',
                           'link': '/reisen/meine-reisen', 'query': query, 'late': late}
            continue
        b = bookings.get(row.source_id)
        if b is None:
            continue
        query['tab'] = 'buchungen'
        where = f'Ortszeit {b.from_place}' if b.from_place else 'Ortszeit'
        if row.topic == 'CHECKIN':
            if b.checked_in_at or not b.checkin_opens_at or row.key != f'checkin:{b.pk}:{_ts(b.checkin_opens_at)}':
                continue
            due, dep = _local(b.checkin_opens_at, b.start_tz), _local(b.starts_at, b.start_tz)
            number = f' · {b.flight_number}' if b.flight_number else ''
            out[row.pk] = {'topic': row.topic, 'title': 'Online-Check-in ist offen', 'icon': 'ticket',
                           'text': f'Flug {route(b)}{number} am {dep:%d.%m.} um {dep:%H:%M} Uhr {where}.',
                           'due_at': b.checkin_opens_at.isoformat(), 'due_label': f'fällig {due:%d.%m.}, {due:%H:%M} {where}',
                           'link': '/reisen/meine-reisen', 'query': query, 'late': late}
        elif row.topic == 'DEPARTURE':
            if row.key != f'departure:{b.pk}:{_ts(b.starts_at)}':
                continue
            dep = _local(b.starts_at, b.start_tz)
            due = _local(b.starts_at - DEPARTURE_LEAD, b.start_tz)
            flight = b.kind == TripBooking.Kind.FLIGHT
            out[row.pk] = {'topic': row.topic, 'title': departure_title(b, late),
                           'icon': 'travel' if flight else 'train',
                           'text': f'{"Flug" if flight else "Zug"} {route(b)} um {dep:%H:%M} Uhr {where}.',
                           'due_at': (b.starts_at - DEPARTURE_LEAD).isoformat(),
                           'due_label': f'fällig {due:%d.%m.}, {due:%H:%M} {where}', 'link': '/reisen/meine-reisen',
                           'query': query, 'late': late}
    return out
