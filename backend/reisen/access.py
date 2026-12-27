"""Wer welche Reise sehen und bearbeiten darf – die eine Quelle für Abfragen (docs/travel/TRAVEL_MODULE_BOUNDARIES.md).

Die Objekt-Berechtigungen der API (reisen/permissions.py) prüfen eine einzelne Reise; hier stehen dieselben Regeln als
Abfragen für Listen, Kalender, „Heute“, Suche, Connections und die core-Hooks. Nichts davon kennt HTTP.

- sehen: Ersteller (Trip.owner) und jede Teilnahme, gleich welcher Rolle;
- Inhalt bearbeiten: Ersteller und Teilnahmen mit Rolle OWNER/EDITOR (WRITABLE_ROLES).

`Trip.objects` blendet Entwürfe ohne Datum aus (E5); wer Entwürfe braucht, nimmt `Trip.with_drafts` ausdrücklich.
"""

from __future__ import annotations

from django.db.models import Q

from .models import Trip
from .permissions import WRITABLE_ROLES

MAX_ID = 2_147_483_647


def member_q(user, prefix: str = '') -> Q:
    """Bedingung „gehört zu einer Reise, die die Person sieht“; `prefix='trip__'` für Inhalte einer Reise.
    Abfragen damit brauchen `.distinct()` (mehrere Teilnahmen ergeben sonst Dubletten)."""
    return Q(**{f'{prefix}owner': user}) | Q(**{f'{prefix}participants__user': user})


def trips_visible_to(user):
    """Datierte Reisen, die eine Person sehen darf – siehe TripParticipant-Docstring zur Trennung owner/participants."""
    return Trip.objects.filter(member_q(user)).distinct()


def trips_editable_by(user):
    """Datierte Reisen, deren Inhalt die Person ändern darf (wie TripContentAccessPermission beim Schreiben)."""
    return Trip.objects.filter(Q(owner=user) | Q(participants__user=user, participants__role__in=WRITABLE_ROLES)).distinct()


def trip_id_param(raw) -> int | None:
    """`?trip=` als gültige ID oder None. Ungültige Werte („abc“, „-1“, zu groß) führten früher zu HTTP 500
    (Bestandsanalyse 30.11.2026, R3); jetzt verhalten sie sich wie eine unbekannte Reise."""
    raw = '' if raw is None else str(raw)
    if not raw.isdecimal() or len(raw) > 19:
        return None
    value = int(raw)
    return value if 1 <= value <= MAX_ID else None
