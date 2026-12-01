"""Bordkarte ↔ Flug (Reisen V2 Stufe 3): deterministisch beim Lesen zugeordnet – gleiche Reise, Flugtag und Strecke
(IATA) oder Flugnummer. Keine gespeicherte Verknüpfung, die veralten könnte."""

from __future__ import annotations

import re


def _norm(value: str) -> str:
    return re.sub(r'[^A-Z0-9]', '', (value or '').upper())


def _flight_no(value: str) -> str:
    # „LH 0716“ und „LH716“ sind derselbe Flug
    m = re.fullmatch(r'([A-Z0-9]{2})0*(\d+)[A-Z]?', _norm(value))
    return f'{m.group(1)}{m.group(2)}' if m else _norm(value)


def matches(bp, booking) -> bool:
    if bp.trip_id != booking.trip_id or booking.kind != 'FLIGHT':
        return False
    if bp.flight_date and bp.flight_date != booking.start_date:
        return False
    if bp.flight_number and booking.flight_number and _flight_no(bp.flight_number) == _flight_no(booking.flight_number):
        return True
    return bool(bp.from_code and bp.to_code) and (_norm(bp.from_code), _norm(bp.to_code)) == (_norm(booking.from_place), _norm(booking.to_place))


def match_for(bp, bookings) -> int | None:
    return next((b.pk for b in bookings if matches(bp, b)), None)
