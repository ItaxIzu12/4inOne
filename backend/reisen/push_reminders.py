"""Push-Erinnerungen aus Reisen (Reisen V2 E8, docs/DECISIONS.md D36). Läuft alle 5 Minuten
(`manage.py send_push_notifications`) und schickt, was im Fenster der letzten 30 Minuten fällig wurde:

- CHECKIN    „Online-Check-in ist offen“ – wenn `checkin_opens_at` eines Flugs erreicht ist;
- DEPARTURE  „Abflug/Abfahrt in 3 Stunden“ – Flug und Zug mit Uhrzeit;
- TRIP_START „Morgen geht's los“ – am Vortag um 18 Uhr (Zeitzone des Servers, also zu Hause).

Empfänger: alle, die mitreisen und die Buchung sehen dürfen („Nur ich“ nur die Person selbst), mit eingeschaltetem
Thema und mindestens einem Gerät. Jede Mitteilung je Person genau einmal (core.PushDelivery); ändert sich die Zeit,
gilt sie als neue Mitteilung. Abgesagte Reisen, stornierte Buchungen und Entwürfe lösen nichts aus. Inhalt so knapp
wie möglich: was, wann – keine Buchungsnummern, keine Dokumente."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, time, timedelta
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from django.conf import settings
from django.db import IntegrityError, transaction
from django.utils import timezone

from core import webpush
from core.models import PushDelivery, PushSubscription, UserPreference
from core.push_delivery import deliver

from . import lifecycle
from .booking_moments import route
from .models import Trip, TripBooking, TripParticipant

WINDOW = timedelta(minutes=30)
DEPARTURE_LEAD = timedelta(hours=3)
TRIP_START_HOUR = time(18, 0)
KEEP_DELIVERIES = timedelta(days=60)
TOPIC_FIELD = {'CHECKIN': 'push_checkin', 'DEPARTURE': 'push_departure', 'TRIP_START': 'push_trip_start'}


@dataclass(frozen=True)
class Reminder:
    topic: str
    key: str
    title: str
    body: str
    url: str
    trip_id: int
    only_user: int | None = None  # „Nur ich“-Buchung: nur diese Person


def _zone(name: str) -> ZoneInfo:
    try:
        return ZoneInfo(name) if name else ZoneInfo(settings.TIME_ZONE)
    except (ZoneInfoNotFoundError, ValueError):
        return ZoneInfo(settings.TIME_ZONE)


def _clock(at: datetime, tz_name: str) -> str:
    return at.astimezone(_zone(tz_name)).strftime('%H:%M')


def _trip_url(trip_id: int, tab: str = '') -> str:
    return f'/reisen/meine-reisen?trip={trip_id}' + (f'&tab={tab}' if tab else '')


def _bookings():
    return (
        TripBooking.objects.exclude(status=TripBooking.Status.CANCELLED)
        .filter(trip__status__in=lifecycle.REMINDER_STATUSES)
        .select_related('trip')
    )


def _private_to(b: TripBooking) -> int | None:
    return b.created_by_id if b.visibility == TripBooking.Visibility.PRIVATE else None


def due_reminders(now: datetime) -> list[Reminder]:
    since = now - WINDOW
    out: list[Reminder] = []

    for b in _bookings().filter(kind=TripBooking.Kind.FLIGHT, checked_in_at__isnull=True, checkin_opens_at__gt=since, checkin_opens_at__lte=now):
        label = ' '.join(x for x in (b.flight_number, route(b)) if x)
        out.append(Reminder('CHECKIN', f'checkin:{b.pk}:{int(b.checkin_opens_at.timestamp())}', 'Online-Check-in ist offen',
                            f'Flug {label} am {b.starts_at.astimezone(_zone(b.start_tz)).strftime("%d.%m.")} um {_clock(b.starts_at, b.start_tz)}.',
                            _trip_url(b.trip_id, 'buchungen'), b.trip_id, _private_to(b)))

    for b in _bookings().filter(kind__in=[TripBooking.Kind.FLIGHT, TripBooking.Kind.TRAIN], start_time__isnull=False,
                                starts_at__gt=since + DEPARTURE_LEAD, starts_at__lte=now + DEPARTURE_LEAD):
        what = 'Abflug' if b.kind == TripBooking.Kind.FLIGHT else 'Abfahrt'
        label = ' '.join(x for x in (b.flight_number, route(b)) if x)
        out.append(Reminder('DEPARTURE', f'departure:{b.pk}:{int(b.starts_at.timestamp())}', f'{what} in 3 Stunden',
                            f'{label} um {_clock(b.starts_at, b.start_tz)} Uhr Ortszeit.', _trip_url(b.trip_id, 'buchungen'),
                            b.trip_id, _private_to(b)))

    home = _zone('')
    local_now, local_since = now.astimezone(home), since.astimezone(home)
    days = {local_since.date() + timedelta(days=1), local_now.date() + timedelta(days=1)}
    trips = Trip.objects.filter(start_date__in=days, status__in=lifecycle.REMINDER_STATUSES)
    for trip in trips:
        due = datetime.combine(trip.start_date - timedelta(days=1), TRIP_START_HOUR, tzinfo=home)
        if since < due <= now:
            out.append(Reminder('TRIP_START', f'tripstart:{trip.pk}:{trip.start_date.isoformat()}', 'Morgen geht’s los',
                                f'{trip.title} – ein Blick in Packliste und Ablauf lohnt sich.', _trip_url(trip.pk), trip.pk))
    return out


def _recipients(reminder: Reminder) -> set[int]:
    trip = Trip.objects.filter(pk=reminder.trip_id).only('owner_id').first()
    if trip is None:
        return set()
    members = set(TripParticipant.objects.filter(trip_id=reminder.trip_id, user__isnull=False).values_list('user_id', flat=True))
    members.add(trip.owner_id)
    if reminder.only_user is not None:
        members &= {reminder.only_user}
    if not members:
        return set()
    with_devices = set(PushSubscription.objects.filter(user_id__in=members).values_list('user_id', flat=True))
    # Thema aus: Einstellung vorhanden und False. Ohne Einstellung gilt der Standard (an).
    off = set(UserPreference.objects.filter(user_id__in=with_devices, **{TOPIC_FIELD[reminder.topic]: False}).values_list('user_id', flat=True))
    return with_devices - off


def send_due(now: datetime | None = None, dry_run: bool = False) -> dict:
    now = now or timezone.now()
    stats = {'due': 0, 'sent': 0, 'skipped': 0, 'failed': 0}
    if not webpush.enabled():
        return stats
    for reminder in due_reminders(now):
        stats['due'] += 1
        payload = webpush.notification_payload(reminder.title, reminder.body, reminder.url, reminder.key.rsplit(':', 1)[0])
        for user_id in _recipients(reminder):
            if dry_run:
                stats['sent'] += 1
                continue
            try:
                with transaction.atomic():
                    PushDelivery.objects.create(user_id=user_id, key=reminder.key[:120])
            except IntegrityError:
                stats['skipped'] += 1  # schon verschickt (auch bei gleichzeitigem Lauf)
                continue
            urgency = 'high' if reminder.topic == 'DEPARTURE' else 'normal'
            results = [deliver(sub, payload, urgency=urgency) for sub in PushSubscription.objects.filter(user_id=user_id)]
            stats['sent' if any(results) else 'failed'] += 1
    if not dry_run:
        PushDelivery.objects.filter(sent_at__lt=timezone.now() - KEEP_DELIVERIES).delete()
    return stats
