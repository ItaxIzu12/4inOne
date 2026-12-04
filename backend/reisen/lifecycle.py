"""Lebenszyklus einer Reise – die einzige Stelle für Statusregeln (docs/travel/TRAVEL_LIFECYCLE_SYSTEM.md,
Übergänge: docs/travel/TRAVEL_STATUS_TRANSITIONS.md).

Zwei Ebenen, damit kein Hintergrundprozess eine bewusste Entscheidung überschreibt:

* **Gespeichert** (`Trip.status`) ist nur, was eine Person entschieden hat: Entwurf, geplant (PLANNED), bestätigt
  (CONFIRMED – eine geplante Reise, deren Buchungen stehen), abgeschlossen (DONE) oder storniert (CANCELLED).
  Kein Job schreibt dieses Feld.
* **Abgeleitet** (`lifecycle`) ist der fachliche Zustand draft · planned · ongoing · completed · cancelled. Er folgt
  aus der Entscheidung und dem Zeitraum: Eine geplante Reise wird mit dem ersten Reisetag *laufend* und nach dem
  letzten *abgeschlossen* – ohne dass dafür etwas gespeichert wird. Ein manueller Abschluss oder ein Storno
  gewinnt immer gegen den Kalender.

Zeitzonen: Eine Reise läuft, sobald ihr erster Tag am Wohnort ODER am Ziel (`Trip.timezone`) begonnen hat, und ist
erst vorbei, wenn ihr letzter Tag an beiden Orten vorbei ist. So springt eine Reise über die Datumsgrenze nie
vorzeitig auf „abgeschlossen“ und beginnt nie zu spät.

Das Frontend spiegelt diese Regeln in `features/travel/shared/trip-lifecycle.ts`; beide werden gegen dieselbe
Tabelle getestet (`reisen/test_lifecycle.py`, `trip-lifecycle.spec.ts`).
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date, datetime
from enum import StrEnum
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from django.conf import settings
from django.db.models import Q, QuerySet
from django.utils import timezone

from .models import Trip

Status = Trip.Status


class Lifecycle(StrEnum):
    DRAFT = 'draft'
    PLANNED = 'planned'
    ONGOING = 'ongoing'
    COMPLETED = 'completed'
    CANCELLED = 'cancelled'


# Gespeicherte Entscheidungen, bei denen der Kalender den Zustand bestimmt (geplant → laufend → abgeschlossen)
OPEN_STATUSES = (Status.PLANNED, Status.CONFIRMED)
# Wer kein Abschluss oder Storno ist, bekommt Erinnerungen – Entwürfe haben noch keinen Zeitraum
REMINDER_STATUSES = OPEN_STATUSES


@dataclass(frozen=True)
class TripDays:
    """„Heute“ einer Reise: am Wohnort und am Ziel. Ohne Zielzone sind beide gleich."""

    home: date
    destination: date

    @property
    def earliest(self) -> date:
        return min(self.home, self.destination)

    @property
    def latest(self) -> date:
        return max(self.home, self.destination)


def _zone(name: str) -> ZoneInfo | None:
    if not name:
        return None
    try:
        return ZoneInfo(name)
    except (ZoneInfoNotFoundError, ValueError):
        return None


def trip_days(trip_timezone: str = '', now: datetime | None = None) -> TripDays:
    now = now or timezone.now()
    home = timezone.localtime(now, ZoneInfo(settings.TIME_ZONE)).date()
    zone = _zone(trip_timezone)
    return TripDays(home, now.astimezone(zone).date() if zone else home)


def derive(status: str, start: date | None, end: date | None, days: TripDays) -> Lifecycle:
    """Fachlicher Zustand aus Entscheidung und Zeitraum (siehe Moduldoku)."""
    if status == Status.DRAFT or start is None or end is None:
        return Lifecycle.DRAFT
    if status == Status.CANCELLED:
        return Lifecycle.CANCELLED
    if status == Status.DONE:
        return Lifecycle.COMPLETED
    if end < days.earliest:
        return Lifecycle.COMPLETED
    if start <= days.latest:
        return Lifecycle.ONGOING
    return Lifecycle.PLANNED


def lifecycle_of(trip: Trip, now: datetime | None = None) -> Lifecycle:
    return derive(trip.status, trip.start_date, trip.end_date, trip_days(trip.timezone, now))


def is_manual(status: str) -> bool:
    """Abschluss und Storno sind bewusste Entscheidungen; geplant/laufend/vorbei ergibt sich aus dem Kalender."""
    return status in (Status.DONE, Status.CANCELLED)


# ---------------------------------------------------------------- Übergänge
# Ziel-Status je gespeichertem Status. Ob ein Übergang gerade erlaubt ist, entscheidet zusätzlich der Zeitraum
# (transition_error). DRAFT → PLANNED läuft nur über reisen/drafts/<id>/plan/ (dort entsteht der Zeitraum).
TRANSITIONS: dict[str, tuple[str, ...]] = {
    Status.DRAFT: (Status.PLANNED,),
    Status.PLANNED: (Status.CONFIRMED, Status.DONE, Status.CANCELLED),
    Status.CONFIRMED: (Status.PLANNED, Status.DONE, Status.CANCELLED),
    Status.DONE: (Status.PLANNED, Status.CONFIRMED),
    Status.CANCELLED: (Status.PLANNED, Status.CONFIRMED),
}
CREATE_STATUSES = OPEN_STATUSES

MESSAGES = {
    'not_allowed': 'Dieser Statuswechsel ist nicht möglich.',
    'draft': 'Eine Reise mit Zeitraum kann kein Entwurf sein.',
    'create': 'Eine neue Reise ist geplant oder bestätigt – abschließen oder stornieren geht erst danach.',
    'done_before_start': 'Abschließen geht erst ab dem ersten Reisetag. Soll die Reise nicht stattfinden, storniere sie.',
    'resume_past': 'Diese Reise liegt in der Vergangenheit. Lege einen neuen Zeitraum fest, um sie wieder aufzunehmen.',
}


def transition_error(old: str | None, new: str, start: date, end: date, days: TripDays) -> str | None:
    """Fehlertext oder None. `old` None heißt: Reise wird angelegt. Prüft auch, ob der Zielzustand zum (ggf. neuen)
    Zeitraum passt – so entsteht kein Widerspruch wie „abgeschlossen, aber noch nicht begonnen“."""
    if new == Status.DRAFT:
        return MESSAGES['draft']
    if old is None:
        return None if new in CREATE_STATUSES else MESSAGES['create']
    if new != old and new not in TRANSITIONS.get(old, ()):
        return MESSAGES['not_allowed']
    if new == Status.DONE and start > days.latest:
        return MESSAGES['done_before_start']
    # Wiederaufnahme (aus Storno) nur, wenn die Reise noch nicht vorbei ist – sonst erst neuer Zeitraum
    if old == Status.CANCELLED and new in OPEN_STATUSES and end < days.earliest:
        return MESSAGES['resume_past']
    return None


def allowed_statuses(trip: Trip, now: datetime | None = None) -> list[str]:
    """Was die Person jetzt wählen kann – der aktuelle Status steht immer vorn (für Auswahlfelder)."""
    days = trip_days(trip.timezone, now)
    if trip.status == Status.DRAFT:
        return [Status.DRAFT]
    out = [trip.status]
    for target in TRANSITIONS.get(trip.status, ()):
        if transition_error(trip.status, target, trip.start_date, trip.end_date, days) is None:
            out.append(target)
    return out


# ---------------------------------------------------------------- Abfragen
def reminder_trips(queryset: QuerySet[Trip], today: date) -> QuerySet[Trip]:
    """Reisen, für die noch Vorbereitungs- oder Reise-Erinnerungen fällig sein können: nicht storniert, nicht
    abgeschlossen (weder per Hand noch per Kalender), kein Entwurf."""
    return queryset.filter(status__in=REMINDER_STATUSES, end_date__gte=today)


def completed_q(today: date) -> Q:
    """Abgeschlossen: per Hand oder weil der letzte Tag vorbei ist (Storno zählt nicht)."""
    return Q(status=Status.DONE) | (Q(status__in=OPEN_STATUSES) & Q(end_date__lt=today))
