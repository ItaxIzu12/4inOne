"""Web Push zustellen (D36): eine Nachricht an ein gespeichertes Gerät, mit Pflege des Abos.

Protokoll und Verschlüsselung liegen in core/webpush.py (kennt keine Modelle); die HTTP-Endpunkte in core/push_views.py.
Bereiche (z. B. reisen/push_reminders.py) nutzen nur diese Funktion."""

from __future__ import annotations

from django.utils import timezone

from . import webpush
from .models import PushSubscription

MAX_FAILURES = 5


def deliver(sub: PushSubscription, payload: bytes, *, urgency: str = 'normal', topic: str = '') -> bool:
    """Eine Nachricht an ein Gerät; pflegt Erfolg/Fehler am Abo (weg beim Dienst oder 5 Fehlschläge → löschen)."""
    try:
        webpush.send(sub.endpoint, sub.p256dh, sub.auth, payload, urgency=urgency, topic=topic)
    except webpush.PushError as exc:
        if exc.gone or sub.failures + 1 >= MAX_FAILURES:
            sub.delete()
        else:
            PushSubscription.objects.filter(pk=sub.pk).update(failures=sub.failures + 1)
        return False
    PushSubscription.objects.filter(pk=sub.pk).update(failures=0, last_success_at=timezone.now())
    return True
