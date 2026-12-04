"""E8: Push-Erinnerungen aus Reisen verschicken (reisen/push_reminders.py). Gedacht für einen Lauf alle 5 Minuten:

    python manage.py send_push_notifications

Ohne VAPID-Schlüssel passiert nichts. Mehrfaches Ausführen schickt nichts doppelt; --dry-run zählt nur."""

from django.core.management.base import BaseCommand

from reisen.push_reminders import send_due


class Command(BaseCommand):
    help = 'Schickt fällige Push-Erinnerungen (Check-in, Abflug, Reisebeginn) an eingeschaltete Geräte.'

    def add_arguments(self, parser):
        parser.add_argument('--dry-run', action='store_true', help='Nur zählen, nichts senden und nichts vermerken.')

    def handle(self, *args, **options):
        stats = send_due(dry_run=options['dry_run'])
        self.stdout.write(
            f"Push: {stats['due']} fällig, {stats['sent']} gesendet, {stats['skipped']} schon verschickt, "
            f"{stats['failed']} fehlgeschlagen" + (' (Probelauf)' if options['dry_run'] else '')
        )
