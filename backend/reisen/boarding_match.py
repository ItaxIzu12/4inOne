"""Bordkarte ↔ Flug (Reisen V2 Stufe 3, verschärft 05.12.2026, docs/travel/TRAVEL_FLIGHT_SYSTEM.md § 5): deterministisch
beim Lesen zugeordnet – gleiche Reise und Flugtag, dann dieselbe Flugnummer oder (nur wenn eine Seite keine Flugnummer
hat) dieselbe Strecke (IATA). Verschiedene Flugnummern passen nie, auch nicht über die Strecke; ein Treffer über die
Flugnummer geht einem über die Strecke vor. Passen dann noch mehrere Flüge, wird nichts zugeordnet – lieber keine
Bordkarte am Flug als die falsche.

Seit dem Original-Import (docs/travel/TRAVEL_BOARDING_PASS_IMPORT.md) bestätigt die Person die Zuordnung selbst: Dann
gilt nur der gespeicherte Flug (`booking`, auch „keiner“), nie eine automatische Zuordnung. Ersetzte Versionen hängen
an keinem Flug."""

from __future__ import annotations

import re


def _norm(value: str) -> str:
    return re.sub(r'[^A-Z0-9]', '', (value or '').upper())


def flight_no(value: str) -> str:
    # „LH 0716“ und „LH716“ sind derselbe Flug
    m = re.fullmatch(r'([A-Z0-9]{2})0*(\d+)[A-Z]?', _norm(value))
    return f'{m.group(1)}{m.group(2)}' if m else _norm(value)


def matches(bp, booking) -> bool:
    if bp.trip_id != booking.trip_id or booking.kind != 'FLIGHT':
        return False
    if bp.flight_date and bp.flight_date != booking.start_date:
        return False
    if bp.flight_number and booking.flight_number:
        return flight_no(bp.flight_number) == flight_no(booking.flight_number)
    return bool(bp.from_code and bp.to_code) and (_norm(bp.from_code), _norm(bp.to_code)) == (_norm(booking.from_place), _norm(booking.to_place))


def candidates(bp, bookings) -> list[int]:
    """Passende, nicht stornierte Flüge. Passt ein Flug über die Flugnummer, zählen nur diese – eine gleiche Nummer
    ist ein stärkerer Beleg als nur die gleiche Strecke."""
    found = [b for b in bookings if b.status != 'CANCELLED' and matches(bp, b)]
    by_number = [b for b in found if bp.flight_number and b.flight_number]
    return [b.pk for b in (by_number or found)]


def match_for(bp, bookings) -> int | None:
    """Der eine passende Flug – oder None, wenn keiner oder mehrere passen."""
    found = candidates(bp, bookings)
    return found[0] if len(found) == 1 else None


def assigned_booking(bp, bookings) -> int | None:
    """Flug, an dem die Bordkarte hängt: bestätigt (gespeichert) oder – für ältere Bordkarten – automatisch."""
    if bp.superseded_by_id:
        return None
    if bp.confirmed_at:
        return next((b.pk for b in bookings if b.pk == bp.booking_id and b.status != 'CANCELLED'), None)
    return match_for(bp, bookings)
