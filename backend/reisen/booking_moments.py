"""Abgeleitete Momente einer Buchung (Reisen V2 Stufe 3) – für Kalender (`connections/auto_links.py`, „Tagesablauf im
Kalender“) und „Heute“ (`connections/today.py`). Eine Quelle: die Buchung; nichts wird kopiert. Gegenstück im Frontend:
`features/travel/shared/booking-logic.ts` › `bookingMoments`."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date, datetime

from django.db.models import Q

from .models import TripBooking


@dataclass
class Moment:
    key: str
    booking: TripBooking
    title: str
    starts_at: datetime | None  # mit Uhrzeit
    ends_at: datetime | None
    day: date  # Kalendertag (Ortszeit des Ortes)
    location: str = ''
    # IANA-Zone des Ortes (leer = keine Angabe); Planner Phase 09: der Kalender zeigt die Ortszeit dazu
    timezone: str = ''


def place_day(moment: datetime, zone: str) -> date:
    """Kalendertag eines Zeitpunkts in der Zone des Ortes (Abflug 00:30 in Tokio ist Tokioter Datum, nicht das der
    Server-Zone). Ohne oder mit unbekannter Zone: Zeit des Servers wie bisher."""
    from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

    from django.utils import timezone

    if zone:
        try:
            return moment.astimezone(ZoneInfo(zone)).date()
        except (ZoneInfoNotFoundError, ValueError):
            pass
    return timezone.localtime(moment).date()


def visible_bookings(user, trip_ids):
    """Buchungen dieser Reisen, die die Person sehen darf: für Mitreisende oder ihre eigenen „Nur ich“; ohne Stornierte."""
    return (
        TripBooking.objects.filter(trip_id__in=trip_ids)
        .filter(Q(visibility=TripBooking.Visibility.TRIP) | Q(created_by=user))
        .exclude(status=TripBooking.Status.CANCELLED)
        .select_related('trip')
        .order_by('starts_at', 'id')
    )


def route(b: TripBooking) -> str:
    if b.from_place and b.to_place and b.from_place != b.to_place:
        return f'{b.from_place} → {b.to_place}'
    return b.title or b.from_place or b.get_kind_display()


def moments(b: TripBooking) -> list[Moment]:
    timed = b.start_time is not None
    start = b.starts_at if timed else None
    end_timed = b.end_time is not None and b.ends_at is not None
    if b.kind == TripBooking.Kind.STAY:
        out = [Moment(f'booking-in:{b.pk}', b, f'Check-in {b.title}', start, None, b.start_date, b.address, b.start_tz)]
        if b.end_date:
            out.append(Moment(f'booking-out:{b.pk}', b, f'Check-out {b.title}', b.ends_at if end_timed else None, None, b.end_date,
                              b.address, b.end_tz or b.start_tz))
        return out
    if b.kind == TripBooking.Kind.CAR_RENTAL:
        out = [Moment(f'booking-pick:{b.pk}', b, 'Mietwagen abholen', start, None, b.start_date, b.from_place, b.start_tz)]
        if b.end_date:
            out.append(Moment(f'booking-drop:{b.pk}', b, 'Mietwagen zurückgeben', b.ends_at if end_timed else None, None,
                              b.end_date, b.to_place or b.from_place, b.end_tz or b.start_tz))
        return out
    label = {TripBooking.Kind.FLIGHT: 'Flug', TripBooking.Kind.TRAIN: 'Zug', TripBooking.Kind.TRANSFER: 'Transfer'}.get(b.kind)
    title = f'{label} {route(b)}' if label else (b.title or b.get_kind_display())
    if b.kind == TripBooking.Kind.FLIGHT and b.flight_number:
        title = f'{title} · {b.flight_number}'
    out = [Moment(f'booking:{b.pk}', b, title, start, b.ends_at if (timed and end_timed) else None, b.start_date,
                  b.from_place if label else b.address, b.start_tz)]
    if b.kind == TripBooking.Kind.FLIGHT and b.checkin_opens_at:
        out.append(Moment(f'booking-checkin:{b.pk}', b, f'Check-in öffnet: {route(b)}', b.checkin_opens_at, None,
                          place_day(b.checkin_opens_at, b.start_tz), b.airline, b.start_tz))
    return out
