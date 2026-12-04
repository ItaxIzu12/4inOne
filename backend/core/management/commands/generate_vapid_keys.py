"""E8: einmalig VAPID-Schlüssel für Web Push erzeugen. Ausgabe in die .env übernehmen:

    python manage.py generate_vapid_keys

Den privaten Schlüssel nie weitergeben oder einchecken. Wechselt er, müssen alle Geräte Push neu einschalten."""

from django.core.management.base import BaseCommand

from core.webpush import generate_vapid_keys


class Command(BaseCommand):
    help = 'Erzeugt ein VAPID-Schlüsselpaar für Web-Push-Mitteilungen.'

    def handle(self, *args, **options):
        private, public = generate_vapid_keys()
        self.stdout.write('# In die .env des Servers eintragen (privat halten!):')
        self.stdout.write(f'VAPID_PRIVATE_KEY={private}')
        self.stdout.write('VAPID_SUBJECT=mailto:kontakt@example.org')
        self.stdout.write(f'# Öffentlicher Schlüssel (wird automatisch abgeleitet, nur zur Kontrolle): {public}')
