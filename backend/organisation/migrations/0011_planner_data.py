"""Planner Phase 02 (08.12.2026): bestehende Daten in das neue Fundament übernehmen – nur ergänzend, nichts wird gelöscht.

1. Ganztägige Termine: start_date/end_date aus starts_at/ends_at (Mitternacht in Europe/Berlin, wie bisher gespeichert).
2. Freitext-Projekte an Aufgaben: je Person und Text (ohne Groß/Klein) ein PersonalProject, Aufgabe verweist darauf.
   Das Textfeld `project` bleibt unverändert erhalten (Rückweg möglich).

Rückwärts: die neuen Felder werden geleert; die Texte waren nie verändert. Die Projekt-Tabelle selbst entfernt erst
0010 rückwärts (dabei gehen in der neuen Oberfläche angelegte Projekte, Listen usw. verloren – vor einem Rückweg sichern).
"""

from datetime import datetime, time
from zoneinfo import ZoneInfo

from django.db import migrations

ZONE = 'Europe/Berlin'


def forwards(apps, schema_editor):
    Event = apps.get_model('organisation', 'PersonalEvent')
    Task = apps.get_model('organisation', 'PersonalTask')
    Project = apps.get_model('organisation', 'PersonalProject')
    tz = ZoneInfo(ZONE)
    for event in Event.objects.filter(all_day=True, start_date__isnull=True).iterator():
        start = event.starts_at.astimezone(tz).date()
        end = event.ends_at.astimezone(tz).date() if event.ends_at else None
        event.start_date = start
        event.end_date = end if end and end > start else None
        event.starts_at = datetime.combine(start, time.min, tzinfo=tz)
        event.ends_at = datetime.combine(event.end_date, time.min, tzinfo=tz) if event.end_date else None
        event.timezone = ZONE
        event.save(update_fields=['start_date', 'end_date', 'starts_at', 'ends_at', 'timezone'])
    cache: dict[tuple[int, str], int] = {}
    for task in Task.objects.exclude(project='').filter(project_ref__isnull=True).order_by('id').iterator():
        title = task.project.strip()
        if not title:
            continue
        key = (task.owner_id, title.casefold())
        if key not in cache:
            project = Project.objects.filter(owner_id=task.owner_id, title__iexact=title, kind='PROJECT').first()
            if project is None:
                project = Project.objects.create(owner_id=task.owner_id, title=title[:120], kind='PROJECT', status='ACTIVE')
            cache[key] = project.pk
        Task.objects.filter(pk=task.pk).update(project_ref_id=cache[key])


def backwards(apps, schema_editor):
    Event = apps.get_model('organisation', 'PersonalEvent')
    Task = apps.get_model('organisation', 'PersonalTask')
    Event.objects.update(start_date=None, end_date=None)
    Task.objects.update(project_ref=None)


class Migration(migrations.Migration):
    dependencies = [('organisation', '0010_planner_foundation')]
    operations = [migrations.RunPython(forwards, backwards)]
