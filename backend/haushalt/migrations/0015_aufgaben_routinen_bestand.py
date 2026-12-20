"""Home Phase 04: bestehende Routinen werden „Nach Kalender“ – genau ihr bisheriges Verhalten (Termin rückt im Rhythmus
weiter, spätes Erledigen verschiebt die Serie nicht). Startpunkt und regulärer Termin = bisherige Fälligkeit.
Dazu die Startkategorien für Aufgaben in jedem bestehenden Haushalt (neue Haushalte: haushalt/signals.py)."""

from django.db import migrations
from django.db.models import F, Q


def forwards(apps, schema_editor):
    Task = apps.get_model('haushalt', 'Task')
    recurring = Task.objects.filter(Q(recurrence_days__isnull=False) | Q(recurrence_months__isnull=False))
    recurring.update(recurrence_mode='kalender', recurrence_start=F('due_date'), series_date=F('due_date'))


SEED_TASK_CATEGORIES = ('Reinigung', 'Wäsche', 'Haushaltsorganisation')  # wie stammdaten.SEED_TASK_CATEGORIES


def seed_categories(apps, schema_editor):
    Household = apps.get_model('core', 'Household')
    HomeCategory = apps.get_model('haushalt', 'HomeCategory')
    HouseholdSettings = apps.get_model('haushalt', 'HouseholdSettings')
    for household in Household.objects.all():
        settings, _ = HouseholdSettings.objects.get_or_create(household=household)
        if settings.task_categories_seeded:
            continue
        taken = {n.lower() for n in HomeCategory.objects.filter(household=household, scope='aufgabe').values_list('name', flat=True)}
        for index, name in enumerate(SEED_TASK_CATEGORIES):
            if name.lower() not in taken:
                HomeCategory.objects.create(household=household, scope='aufgabe', name=name, sort_order=index)
        settings.task_categories_seeded = True
        settings.save(update_fields=['task_categories_seeded'])


def backwards(apps, schema_editor):
    Task = apps.get_model('haushalt', 'Task')
    Task.objects.update(recurrence_mode='', rrule='', recurrence_start=None, series_date=None)


class Migration(migrations.Migration):
    dependencies = [('haushalt', '0014_aufgaben_routinen'), ('core', '0028_haushalt_push')]
    operations = [migrations.RunPython(forwards, backwards), migrations.RunPython(seed_categories, migrations.RunPython.noop)]
