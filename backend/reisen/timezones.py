"""Ortszeit und Zeitzonen in Reisen (Reisen V2 Stufe 2, docs/reisen/REISEN_PRODUCT_SPECIFICATION.md § 5).

Zeitgebundene Angaben einer Reise werden als Ortszeit (Datum, optional Uhrzeit) plus IANA-Zeitzone des Ortes
eingegeben; gespeichert wird zusätzlich der daraus berechnete Zeitpunkt (UTC) zum Sortieren und für Erinnerungen.
Nur Standardbibliothek (zoneinfo). Keine stille Umrechnung älterer Einträge ohne Zeitzone.
"""

from __future__ import annotations

from datetime import date, datetime, time
from functools import lru_cache
from zoneinfo import ZoneInfo, available_timezones

from django.conf import settings


@lru_cache(maxsize=1)
def _valid() -> frozenset[str]:
    return frozenset(available_timezones())


def is_valid(name: str) -> bool:
    return bool(name) and name in _valid()


def zone(name: str | None) -> ZoneInfo:
    """Die Zone oder – ohne Angabe – die Zeitzone des Servers (wie bisher)."""
    return ZoneInfo(name if name and is_valid(name) else settings.TIME_ZONE)


def to_instant(day: date, clock: time | None, name: str | None) -> datetime:
    """Ortszeit → Zeitpunkt. Ohne Uhrzeit gilt 00:00 Ortszeit (nur zum Sortieren)."""
    return datetime.combine(day, clock or time(0, 0), tzinfo=zone(name))


def local_parts(instant: datetime | None, name: str | None) -> tuple[str, str] | None:
    """Zeitpunkt → („YYYY-MM-DD“, „HH:MM“) in der Zone."""
    if instant is None:
        return None
    local = instant.astimezone(zone(name))
    return local.date().isoformat(), local.strftime('%H:%M')
