"""Home Phase 06: Start-Lagerorte (Kühlschrank, Gefrierfach, Vorratsschrank, Badezimmer) und Vorratskategorien in jedem
bestehenden Haushalt – nur, was es dort unter diesem Namen noch nicht gibt (neue Haushalte: haushalt/signals.py).
Ändert nichts Bestehendes; rückwärts bleibt alles stehen (es könnte inzwischen verwendet werden)."""

from django.db import migrations

# wie stammdaten.SEED_STORAGE / SEED_SUPPLY_CATEGORIES
SEED_STORAGE = (('Kühlschrank', 'kueche'), ('Gefrierfach', 'kueche'), ('Vorratsschrank', 'kueche'), ('Badezimmer', 'bad'))
SEED_SUPPLY_CATEGORIES = (
    'Milchprodukte', 'Obst & Gemüse', 'Trockenwaren', 'Konserven', 'Getränke', 'Tiefkühlkost', 'Drogerie & Hygiene',
    'Putz- & Waschmittel',
)


def seed(apps, schema_editor):
    Household = apps.get_model('core', 'Household')
    HomeCategory = apps.get_model('haushalt', 'HomeCategory')
    HouseholdRoom = apps.get_model('haushalt', 'HouseholdRoom')
    HouseholdSettings = apps.get_model('haushalt', 'HouseholdSettings')
    StorageLocation = apps.get_model('haushalt', 'StorageLocation')
    for household in Household.objects.all():
        settings, _ = HouseholdSettings.objects.get_or_create(household=household)
        if settings.pantry_seeded:
            continue
        rooms = {r.legacy_key: r for r in HouseholdRoom.objects.filter(household=household, archived_at__isnull=True).exclude(legacy_key='')}
        locations = StorageLocation.objects.filter(household=household)
        taken = {n.lower() for n in locations.values_list('name', flat=True)}
        start = (locations.order_by('-sort_order').values_list('sort_order', flat=True).first() or 0) + 1 if locations.exists() else 0
        for index, (name, room_key) in enumerate(SEED_STORAGE):
            if name.lower() not in taken:
                StorageLocation.objects.create(household=household, name=name, sort_order=start + index, room=rooms.get(room_key))
        taken = {n.lower() for n in HomeCategory.objects.filter(household=household, scope='vorrat').values_list('name', flat=True)}
        for index, name in enumerate(SEED_SUPPLY_CATEGORIES):
            if name.lower() not in taken:
                HomeCategory.objects.create(household=household, scope='vorrat', name=name, sort_order=index)
        settings.pantry_seeded = True
        settings.save(update_fields=['pantry_seeded'])


class Migration(migrations.Migration):
    dependencies = [('haushalt', '0017_vorraete_phase06')]
    operations = [migrations.RunPython(seed, migrations.RunPython.noop)]
