"""Öffentliche Schnittstelle des Bereichs Organisation (docs/ARCHITECTURE.md § 3.1, S5).

Andere Bereiche nutzen Organisation nur über dieses Modul. Bisher braucht nur der Push-Job
(`reisen/management/commands/send_push_notifications.py`) etwas: das Verschicken fälliger Termin-Erinnerungen."""

from organisation.reminder_push import send_due as send_due_calendar_reminders

__all__ = ['send_due_calendar_reminders']
