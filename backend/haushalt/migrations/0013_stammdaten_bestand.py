"""Haushalt V2 – Bestandsdaten in die Stammdaten übernehmen, ohne etwas zu löschen (docs/home/HOME_DATA_MODEL.md § 5).

1. Jeder Haushalt bekommt die neun früheren festen Räume als eigene Raumzeilen (`legacy_key` = alter Schlüssel).
2. Aufgaben und Geräte mit einem solchen Raum verweisen danach auf die Raumzeile; „alle“ (ganze Wohnung) und leer
   bleiben ohne Verweis. Die Textspalte `room` bleibt unverändert.
3. Freitext-Kategorien von Verträgen und Geräten werden je Haushalt und Art zu Kategorien (gleiche Schreibweise
   ohne Rücksicht auf Groß-/Kleinschreibung = eine Kategorie; die zuerst gefundene Schreibweise gewinnt). Die
   Textspalte `category` bleibt unverändert.

Die Raumliste ist hier bewusst kopiert (nicht aus haushalt.stammdaten importiert): eine Migration muss auch dann
noch dasselbe tun, wenn sich der App-Code später ändert."""

from django.db import migrations

SEED_ROOMS = [
    ('kueche', 'Küche', 'utensils'),
    ('bad', 'Badezimmer', 'bath'),
    ('wohnzimmer', 'Wohnzimmer', 'sofa'),
    ('schlafzimmer', 'Schlafzimmer', 'bed'),
    ('kinderzimmer', 'Kinderzimmer', 'blocks'),
    ('waschkueche', 'Waschküche', 'washer'),
    ('flur', 'Flur', 'door'),
    ('arbeitszimmer', 'Arbeitszimmer', 'desk'),
    ('aussen', 'Außenbereich', 'tree'),
]


def forwards(apps, schema_editor):
    Household = apps.get_model('core', 'Household')
    HouseholdRoom = apps.get_model('haushalt', 'HouseholdRoom')
    HouseholdSettings = apps.get_model('haushalt', 'HouseholdSettings')
    HomeCategory = apps.get_model('haushalt', 'HomeCategory')
    Task = apps.get_model('haushalt', 'Task')
    FolderEntry = apps.get_model('haushalt', 'FolderEntry')

    for household_id in Household.objects.values_list('id', flat=True).iterator():
        rooms = {}
        for index, (key, name, icon) in enumerate(SEED_ROOMS):
            rooms[key] = HouseholdRoom.objects.create(
                household_id=household_id, name=name, icon=icon, legacy_key=key, sort_order=index
            )
        HouseholdSettings.objects.update_or_create(household_id=household_id, defaults={'rooms_seeded': True})
        for key, room in rooms.items():
            Task.objects.filter(household_id=household_id, room=key).update(room_ref=room)
            FolderEntry.objects.filter(household_id=household_id, kind='geraet', room=key).update(room_ref=room)

        categories = {}
        entries = FolderEntry.objects.filter(household_id=household_id).exclude(category='').order_by('id')
        for entry in entries.only('id', 'kind', 'category').iterator():
            name = entry.category.strip()[:60]
            if not name:
                continue
            key = (entry.kind, name.lower())
            if key not in categories:
                categories[key] = HomeCategory.objects.create(
                    household_id=household_id, scope=entry.kind, name=name, sort_order=len(categories)
                )
            FolderEntry.objects.filter(pk=entry.pk).update(category_ref=categories[key])


def backwards(apps, schema_editor):
    # Verweise lösen und die angelegten Zeilen entfernen; die Textspalten waren nie verändert.
    apps.get_model('haushalt', 'Task').objects.update(room_ref=None)
    apps.get_model('haushalt', 'FolderEntry').objects.update(room_ref=None, category_ref=None)
    apps.get_model('haushalt', 'StorageLocation').objects.all().delete()
    apps.get_model('haushalt', 'HouseholdRoom').objects.all().delete()
    apps.get_model('haushalt', 'HomeCategory').objects.all().delete()
    apps.get_model('haushalt', 'HouseholdSettings').objects.all().delete()


class Migration(migrations.Migration):
    dependencies = [
        ('haushalt', '0012_stammdaten'),
    ]

    operations = [migrations.RunPython(forwards, backwards)]
