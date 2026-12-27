from django.core.management.base import BaseCommand

from connections import consistency


class Command(BaseCommand):
    help = (
        'Prüft die Connection Engine auf Reste (Verbindungen, abgeleitete Verbindungen und ausgeblendete Einträge ohne '
        'Quelle, Wartungstermine ohne Termin). Mit --fix wird repariert – Quelldaten der Bereiche werden nie verändert.'
    )

    def add_arguments(self, parser):
        parser.add_argument('--fix', action='store_true', help='Gefundene Reste reparieren.')

    def handle(self, *args, **options):
        report = consistency.check(fix=options['fix'])
        for label, count in (('Verbindungen ohne Objekt', report.orphan_connections),
                             ('Abgeleitete Verbindungen ohne Quelle', report.orphan_auto_links),
                             ('Ausgeblendete Einträge ohne Quelle', report.orphan_hidden_items),
                             ('Wartungstermine ohne Termin', report.stale_maintenance_links)):
            self.stdout.write(f'{label}: {count}')
        if not report.problems:
            self.stdout.write(self.style.SUCCESS('Alles konsistent.'))
        elif options['fix']:
            self.stdout.write(self.style.SUCCESS(f'{report.problems} Rest(e) repariert.'))
        else:
            self.stdout.write(self.style.WARNING(f'{report.problems} Rest(e) gefunden – mit --fix reparieren.'))
