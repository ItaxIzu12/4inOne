"""Travel R6 (20.12.2026, docs/travel/TRAVEL_REMINDER_SYSTEM.md § 5): eine Regel je Frage, geteilt von den
Erinnerungen (Glocke und Push, `push_reminders.py`/`reminders.py`), „Heute“ (`connections/today.py`) und der
E-Mail-Zusammenfassung (`connections/reminders.py`, baut auf „Heute“ auf). So meldet kein Kanal etwas, das ein anderer
für diese Person nicht zeigt.

- Vorbereitungsaufgaben: an die zuständige Person; ohne Zuständigkeit an alle, die die Reise bearbeiten dürfen
  (Regeln § 2, „Vorbereitung“). Wer nur ansehen darf, bekommt Aufgaben ohne Zuständigkeit weder als Erinnerung noch
  in „Heute“ oder per E-Mail.
- Eigene Erinnerungen (R5): nur die eigenen, in Reisen, die die Person noch sieht und die nicht abgesagt oder
  abgeschlossen sind; in „Heute“ und in der E-Mail am Tag ihres Zeitpunkts.
"""

from __future__ import annotations

from datetime import datetime

from django.db.models import Q, QuerySet

from .access import trips_editable_by
from .models import TripReminder


def task_audience_q(user) -> Q:
    """Aufgaben, die diese Person angehen: ihr zugeteilt, oder niemandem und sie darf die Reise bearbeiten."""
    return Q(assignee=user) | Q(assignee__isnull=True, trip__in=trips_editable_by(user))


def own_reminders_between(user, trips: QuerySet, start: datetime, end: datetime) -> QuerySet[TripReminder]:
    """Eigene Erinnerungen mit Zeitpunkt in [start, end) in diesen Reisen (Aufrufer reicht nur sichtbare, aktive)."""
    return (TripReminder.objects.filter(owner=user, trip__in=trips, remind_at__gte=start, remind_at__lt=end)
            .select_related('trip').order_by('remind_at', 'id'))
