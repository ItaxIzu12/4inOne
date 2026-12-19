"""E8: Push-Erinnerungen aus Reisen verschicken (reisen/push_reminders.py), seit Planner Phase 05 auch die
Termin-Erinnerungen aus dem Kalender (organisation/reminder_push.py), seit Home Phase 04 die Erinnerungen an
Haushaltsaufgaben (haushalt/reminders.py). Gedacht für einen Lauf alle 5 Minuten:

    python manage.py send_push_notifications

Ohne VAPID-Schlüssel passiert nichts. Mehrfaches Ausführen schickt nichts doppelt; --dry-run zählt nur."""

from django.core.management.base import BaseCommand

from haushalt.public import send_due_household_reminders as send_household_due
from organisation.public import send_due_calendar_reminders as send_calendar_due
from reisen.push_reminders import send_due
from reisen.reminders import deliver_inapp


class Command(BaseCommand):
    help = 'Schickt fällige Push-Erinnerungen (Check-in, Abflug, Reisebeginn, Termine, Haushaltsaufgaben) an eingeschaltete Geräte.'

    def add_arguments(self, parser):
        parser.add_argument('--dry-run', action='store_true', help='Nur zählen, nichts senden und nichts vermerken.')

    def handle(self, *args, **options):
        inapp = deliver_inapp(dry_run=options['dry_run'])  # Travel R1: Glocke, auch ohne Push
        stats = send_due(dry_run=options['dry_run'])
        calendar = send_calendar_due(dry_run=options['dry_run'])
        household = send_household_due(dry_run=options['dry_run'])
        self.stdout.write(
            f"Glocke (Reisen): {inapp['due']} fällig, {inapp['created']} zugestellt, {inapp['skipped']} schon zugestellt, "
            f"{inapp['removed']} aufgeräumt"
            + (' (Probelauf)' if options['dry_run'] else '')
        )
        self.stdout.write(
            f"Haushalt: {household['due']} fällig, {household['sent']} gesendet, {household['skipped']} schon verschickt, "
            f"{household['failed']} fehlgeschlagen" + (' (Probelauf)' if options['dry_run'] else '')
        )
        self.stdout.write(
            f"Kalender: {calendar['due']} fällig, {calendar['sent']} gesendet, {calendar['skipped']} schon verschickt, "
            f"{calendar['failed']} fehlgeschlagen" + (' (Probelauf)' if options['dry_run'] else '')
        )
        self.stdout.write(
            f"Push: {stats['due']} fällig, {stats['sent']} gesendet, {stats['skipped']} schon verschickt, "
            f"{stats['failed']} fehlgeschlagen" + (' (Probelauf)' if options['dry_run'] else '')
        )
