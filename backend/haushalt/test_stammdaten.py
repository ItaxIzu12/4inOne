"""Haushalt V2 – Stammdaten (docs/home/HOME_API_CONTRACT.md): Räume, Lagerorte, Kategorien, Einheiten,
Einstellungen. CRUD, Datenisolation, Kind-Konten, Archivieren/Umbenennen/Löschen referenzierter Einträge,
ungültige Eingaben, Mengenregeln und die Bestandsmigration."""

from decimal import Decimal

import pytest

from haushalt import services, stammdaten, units
from haushalt.models import FolderEntry, HomeCategory, HomeUnit, HouseholdRoom, ShoppingList, StorageLocation, Task

pytestmark = pytest.mark.django_db

BASE = '/api/v1/haushalt/stammdaten/'
ROOMS, STORAGE, CATEGORIES, UNITS, SETTINGS = (
    f'{BASE}raeume/', f'{BASE}lagerorte/', f'{BASE}kategorien/', f'{BASE}einheiten/', f'{BASE}einstellungen/'
)
TASKS, FOLDER = '/api/v1/haushalt/aufgaben/', '/api/v1/haushalt/ordner/'


# ---------------------------------------------------------------------------
# Räume: Vorbelegung und CRUD
# ---------------------------------------------------------------------------


def test_rooms_are_seeded_once_with_the_former_fixed_rooms(anna, household, client_for):
    client = client_for(anna)
    rooms = client.get(ROOMS).data
    assert [r['name'] for r in rooms] == [name for _, name, _ in stammdaten.SEED_ROOMS]
    # Home Phase 06: Kühlschrank, Gefrierfach und Vorratsschrank liegen von Anfang an in der Küche
    assert rooms[0]['legacy_key'] == 'kueche' and rooms[0]['usage'] == {'tasks': 0, 'devices': 0, 'storage_locations': 3}
    # Ein gelöschter Standardraum kommt nicht wieder
    flur = next(r for r in rooms if r['legacy_key'] == 'flur')
    assert client.delete(f'{ROOMS}{flur["id"]}/').status_code == 204
    assert 'Flur' not in [r['name'] for r in client.get(ROOMS).data]


def test_room_crud_rename_archive_restore(anna, household, client_for):
    client = client_for(anna)
    created = client.post(ROOMS, {'name': '  Hobbykeller ', 'icon': 'household'}, format='json')
    assert created.status_code == 201, created.data
    room = created.data
    assert room['name'] == 'Hobbykeller' and room['is_archived'] is False and room['created_at'] and room['updated_at']
    renamed = client.patch(f'{ROOMS}{room["id"]}/', {'name': 'Werkstatt'}, format='json')
    assert renamed.data['name'] == 'Werkstatt'
    archived = client.patch(f'{ROOMS}{room["id"]}/', {'archived': True}, format='json')
    assert archived.data['is_archived'] is True and archived.data['archived_at']
    assert 'Werkstatt' not in [r['name'] for r in client.get(ROOMS).data]
    assert [r['name'] for r in client.get(f'{ROOMS}?archiviert=1').data] == ['Werkstatt']
    assert 'Werkstatt' in [r['name'] for r in client.get(f'{ROOMS}?archiviert=alle').data]
    restored = client.patch(f'{ROOMS}{room["id"]}/', {'archived': False}, format='json')
    assert restored.data['is_archived'] is False and restored.data['archived_at'] is None


@pytest.mark.parametrize(
    'payload,field',
    [({'name': '   '}, 'name'), ({'name': 'Küche'}, 'name'), ({'name': 'küche'}, 'name'), ({'name': 'X', 'icon': 'rakete'}, 'icon'),
     ({'name': 'x' * 61}, 'name')],
)
def test_invalid_room_input_is_rejected(anna, household, client_for, payload, field):
    response = client_for(anna).post(ROOMS, payload, format='json')
    assert response.status_code == 400 and field in response.data


def test_room_limit(anna, household, client_for, monkeypatch):
    monkeypatch.setattr(stammdaten, 'MAX_ROOMS', 10)
    client = client_for(anna)
    client.get(ROOMS)  # 9 vorbelegte
    assert client.post(ROOMS, {'name': 'Zehn'}, format='json').status_code == 201
    response = client.post(ROOMS, {'name': 'Elf'}, format='json')
    assert response.status_code == 400 and 'Maximal' in str(response.data)


# ---------------------------------------------------------------------------
# Referenzierte Stammdaten
# ---------------------------------------------------------------------------


def test_used_room_cannot_be_deleted_but_archived_and_stays_on_the_task(anna, household, client_for):
    client = client_for(anna)
    keller = client.post(ROOMS, {'name': 'Keller'}, format='json').data
    task = client.post(TASKS, {'title': 'Entrümpeln', 'room_id': keller['id']}, format='json').data
    assert (task['room_id'], task['room_name'], task['room'], task['room_archived']) == (keller['id'], 'Keller', '', False)

    blocked = client.delete(f'{ROOMS}{keller["id"]}/')
    assert blocked.status_code == 409
    assert blocked.data['code'] == 'in_use' and blocked.data['usage'] == {'tasks': 1, 'devices': 0, 'storage_locations': 0}
    assert HouseholdRoom.objects.filter(pk=keller['id']).exists()

    client.patch(f'{ROOMS}{keller["id"]}/', {'archived': True}, format='json')
    kept = client.patch(f'{TASKS}{task["id"]}/', {'title': 'Keller entrümpeln'}, format='json')
    assert kept.status_code == 200 and kept.data['room_id'] == keller['id'] and kept.data['room_archived'] is True
    # neu zuordnen geht nicht
    other = client.post(TASKS, {'title': 'Neu', 'room_id': keller['id']}, format='json')
    assert other.status_code == 400 and 'archiviert' in str(other.data['room_id'])
    # Zuordnung entfernen → dann löschbar
    client.patch(f'{TASKS}{task["id"]}/', {'room_id': None}, format='json')
    assert client.delete(f'{ROOMS}{keller["id"]}/').status_code == 204


def test_renaming_a_room_shows_everywhere_and_seeded_keys_stay_mirrored(anna, household, client_for):
    client = client_for(anna)
    # alter Client schreibt den Textschlüssel
    task = client.post(TASKS, {'title': 'Spülen', 'room': 'kueche'}, format='json').data
    kitchen = HouseholdRoom.objects.get(household=household, legacy_key='kueche')
    assert (task['room'], task['room_id'], task['room_name']) == ('kueche', kitchen.pk, 'Küche')
    client.patch(f'{ROOMS}{kitchen.pk}/', {'name': 'Wohnküche'}, format='json')
    again = client.get(f'{TASKS}{task["id"]}/').data
    assert (again['room'], again['room_name']) == ('kueche', 'Wohnküche')
    everywhere = client.patch(f'{TASKS}{task["id"]}/', {'room': 'alle'}, format='json').data
    assert (everywhere['room'], everywhere['room_id']) == ('alle', None)


def test_device_room_and_category_references(anna, household, client_for):
    client = client_for(anna)
    bad = HouseholdRoom.objects.get(household=household, legacy_key='bad') if client.get(ROOMS) else None
    device = client.post(FOLDER, {'kind': 'geraet', 'name': 'Föhn', 'room_id': bad.pk, 'category': 'Kleingeräte'}, format='json')
    assert device.status_code == 201, device.data
    category = HomeCategory.objects.get(household=household, scope='geraet')
    assert (device.data['room'], device.data['room_name'], device.data['category'], device.data['category_id']) == (
        'bad', 'Badezimmer', 'Kleingeräte', category.pk,
    )
    assert device.data['room_icon'] == 'bath'
    # gleiche Schreibweise ohne Groß-/Kleinschreibung → dieselbe Kategorie
    second = client.post(FOLDER, {'kind': 'geraet', 'name': 'Rasierer', 'category': 'kleingeräte'}, format='json').data
    assert second['category_id'] == category.pk and second['category'] == 'Kleingeräte'
    # Verträge kennen keinen Raum; Kategorie eines anderen Bereichs wird abgelehnt
    contract = client.post(FOLDER, {'kind': 'vertrag', 'name': 'Strom', 'room_id': bad.pk}, format='json').data
    assert contract['room_id'] is None and contract['room'] == ''
    wrong = client.post(FOLDER, {'kind': 'vertrag', 'name': 'Gas', 'category_id': category.pk}, format='json')
    assert wrong.status_code == 400 and 'anderen Bereich' in str(wrong.data['category_id'])


def test_renaming_a_category_updates_the_text_mirror_atomically(anna, household, client_for):
    client = client_for(anna)
    entry = client.post(FOLDER, {'kind': 'vertrag', 'name': 'Strom', 'category': 'Energie'}, format='json').data
    category_id = entry['category_id']
    used = client.get(f'{CATEGORIES}{category_id}/').data
    assert used['usage'] == {'contracts': 1} and used['in_use'] is True
    client.patch(f'{CATEGORIES}{category_id}/', {'name': 'Strom & Gas'}, format='json')
    assert FolderEntry.objects.get(pk=entry['id']).category == 'Strom & Gas'
    assert client.patch(f'{CATEGORIES}{category_id}/', {'scope': 'geraet'}, format='json').status_code == 400
    assert client.delete(f'{CATEGORIES}{category_id}/').status_code == 409


def test_storage_location_lives_in_a_room_and_blocks_deleting_it(anna, household, client_for):
    client = client_for(anna)
    client.get(ROOMS)
    kitchen = HouseholdRoom.objects.get(household=household, legacy_key='kueche')
    # Home Phase 06: drei Start-Lagerorte liegen schon in der Küche
    shelf = client.post(STORAGE, {'name': 'Kellerregal', 'room_id': kitchen.pk}, format='json')
    assert shelf.status_code == 201 and shelf.data['room_name'] == 'Küche'
    assert client.delete(f'{ROOMS}{kitchen.pk}/').data['usage']['storage_locations'] == 4
    client.patch(f'{ROOMS}{kitchen.pk}/', {'archived': True}, format='json')
    assert client.post(STORAGE, {'name': 'Weinregal', 'room_id': kitchen.pk}, format='json').status_code == 400
    assert client.delete(f'{STORAGE}{shelf.data["id"]}/').status_code == 204


# ---------------------------------------------------------------------------
# Datenisolation und Rollen
# ---------------------------------------------------------------------------


def test_foreign_household_sees_and_uses_nothing(anna, fremd, household, client_for):
    mine = client_for(anna)
    room = mine.post(ROOMS, {'name': 'Geheimkeller'}, format='json').data
    category = mine.post(CATEGORIES, {'name': 'Geheim', 'scope': 'vorrat'}, format='json').data
    unit = mine.post(UNITS, {'name': 'Kiste', 'symbol': 'Ki', 'dimension': 'COUNT', 'factor': '6'}, format='json').data
    storage = mine.post(STORAGE, {'name': 'Regal', 'room_id': room['id']}, format='json').data

    other = client_for(fremd)
    for url, item in ((ROOMS, room), (CATEGORIES, category), (UNITS, unit), (STORAGE, storage)):
        assert 'Geheim' not in str(other.get(url).data)
        for method in ('get', 'patch', 'delete'):
            assert getattr(other, method)(f'{url}{item["id"]}/', {'name': 'x'}, format='json').status_code == 404
    # manipulierte IDs in verschachtelten Feldern
    task = other.post(TASKS, {'title': 'X', 'room_id': room['id']}, format='json')
    assert task.status_code == 400 and 'room_id' in task.data
    assert other.post(STORAGE, {'name': 'Y', 'room_id': room['id']}, format='json').status_code == 400
    device = other.post(FOLDER, {'kind': 'geraet', 'name': 'Z', 'category_id': category['id']}, format='json')
    assert device.status_code == 400
    assert HouseholdRoom.objects.get(pk=room['id']).name == 'Geheimkeller'


def test_child_account_reads_but_never_writes_and_sees_no_folder_categories(anna, kind, household, client_for):
    client_for(anna).post(CATEGORIES, {'name': 'Energie', 'scope': 'vertrag'}, format='json')
    client_for(anna).post(CATEGORIES, {'name': 'Konserven', 'scope': 'vorrat'}, format='json')
    child = client_for(kind)
    rooms = child.get(ROOMS)
    assert rooms.status_code == 200 and len(rooms.data) == 9
    # Home Phase 04: die Startkategorien für Aufgaben sind sichtbar, Vertrags-/Gerätekategorien nicht
    names = [c['name'] for c in child.get(CATEGORIES).data]
    # Home Phase 06: dazu die Vorratskategorien („Konserven“ gibt es dort schon und wird nicht doppelt angelegt)
    assert sorted(names) == sorted({'Konserven', *stammdaten.SEED_TASK_CATEGORIES, *stammdaten.SEED_SUPPLY_CATEGORIES})
    assert child.post(ROOMS, {'name': 'Spielzimmer'}, format='json').status_code == 403
    assert child.patch(f'{ROOMS}{rooms.data[0]["id"]}/', {'name': 'X'}, format='json').status_code == 403
    assert child.delete(f'{ROOMS}{rooms.data[0]["id"]}/').status_code == 403
    assert child.patch(SETTINGS, {'default_reminder_lead_days': 7}, format='json').status_code == 403
    # Zuordnen in einer eigenen Aufgabe bleibt erlaubt
    assert child.post(TASKS, {'title': 'Zimmer aufräumen', 'room_id': rooms.data[4]['id']}, format='json').status_code == 201


@pytest.mark.parametrize('url', [ROOMS, STORAGE, CATEGORIES, UNITS, SETTINGS])
def test_authentication_required(url):
    from rest_framework.test import APIClient

    assert APIClient().get(url).status_code in (401, 403)


def test_deleting_the_household_removes_master_data_despite_restrict(anna, household, client_for):
    client = client_for(anna)
    room = client.post(ROOMS, {'name': 'Dachboden'}, format='json').data
    client.post(TASKS, {'title': 'Lüften', 'room_id': room['id']}, format='json')
    # ein einzelner Raum mit Verweisen ist auch in der Datenbank geschützt
    from django.db.models import RestrictedError

    with pytest.raises(RestrictedError):
        HouseholdRoom.objects.get(pk=room['id']).delete()
    household.delete()
    assert not HouseholdRoom.objects.filter(pk=room['id']).exists() and not Task.objects.exists()


# ---------------------------------------------------------------------------
# Einheiten und Mengen
# ---------------------------------------------------------------------------


def test_unit_crud_and_fixed_dimension(anna, household, client_for):
    client = client_for(anna)
    created = client.post(UNITS, {'name': 'Packung 500 g', 'symbol': 'Pck', 'dimension': 'MASS', 'factor': '500'}, format='json')
    assert created.status_code == 201, created.data
    assert (created.data['factor'], created.data['base_symbol']) == ('500.000', 'g')
    unit_id = created.data['id']
    assert client.patch(f'{UNITS}{unit_id}/', {'name': 'Packung (500 g)'}, format='json').status_code == 200
    assert client.patch(f'{UNITS}{unit_id}/', {'dimension': 'VOLUME'}, format='json').status_code == 400
    assert client.patch(f'{UNITS}{unit_id}/', {'factor': '250'}, format='json').status_code == 400
    assert client.delete(f'{UNITS}{unit_id}/').status_code == 204


@pytest.mark.parametrize(
    'payload',
    [
        {'name': 'Null', 'symbol': 'N', 'dimension': 'MASS', 'factor': '0'},
        {'name': 'Negativ', 'symbol': 'Ng', 'dimension': 'MASS', 'factor': '-5'},
        {'name': 'Zu genau', 'symbol': 'Zg', 'dimension': 'MASS', 'factor': '0.0001'},
        {'name': 'Riesig', 'symbol': 'R', 'dimension': 'MASS', 'factor': '99999999'},
        {'name': 'Kilo', 'symbol': 'kg', 'dimension': 'MASS', 'factor': '1000'},
        {'name': 'Liter', 'symbol': 'Lt', 'dimension': 'VOLUME', 'factor': '1000'},
        {'name': 'Ohne Größe', 'symbol': 'O', 'factor': '2'},
        {'name': 'Falsche Größe', 'symbol': 'F', 'dimension': 'LENGTH', 'factor': '2'},
    ],
)
def test_invalid_units_are_rejected(anna, household, client_for, payload):
    assert client_for(anna).post(UNITS, payload, format='json').status_code == 400


def test_quantity_rules():
    kg, g, liter = units.system_unit('kg'), units.system_unit('g'), units.system_unit('l')
    piece = units.system_unit('stueck')
    assert units.convert('1,5', kg, g) == Decimal('1500')
    assert units.convert('250', g, kg) == Decimal('0.25')
    with pytest.raises(units.QuantityError, match='nicht ineinander'):
        units.convert('1', kg, liter)
    for bad in ('0', '-1', 'abc', 'NaN', '1.0001', '2000000'):
        with pytest.raises(units.QuantityError):
            units.validate_amount(bad, g)
    with pytest.raises(units.QuantityError, match='ganze Stück'):
        units.validate_amount('0.5', piece)
    box = units.Unit('u1', 'Kiste', 'Ki', units.COUNT, Decimal('6'))
    assert units.to_base('1.5', box) == Decimal('9')  # 1,5 Kisten à 6 = 9 Stück
    with pytest.raises(units.QuantityError):
        units.validate_amount('0.1', box)  # 0,6 Stück


# ---------------------------------------------------------------------------
# Einstellungen
# ---------------------------------------------------------------------------


def test_settings_default_list_and_reminder_lead(anna, household, client_for):
    client = client_for(anna)
    data = client.get(SETTINGS).data
    assert data['default_reminder_lead_days'] == 14 and data['default_shopping_list_id'] is None
    assert [u['key'] for u in data['system_units']] == ['stueck', 'g', 'kg', 'ml', 'l']

    first = services.active_shopping_list(household)
    drugstore = ShoppingList.objects.create(household=household, name='Drogerie')
    assert client.patch(SETTINGS, {'default_shopping_list_id': drugstore.pk, 'default_reminder_lead_days': 30}, format='json').status_code == 200
    assert services.active_shopping_list(household) == drugstore
    contract = client.post(FOLDER, {'kind': 'vertrag', 'name': 'Internet'}, format='json').data
    assert FolderEntry.objects.get(pk=contract['id']).reminder_lead_days == 30
    explicit = client.post(FOLDER, {'kind': 'vertrag', 'name': 'Handy', 'reminder_lead_days': 7}, format='json').data
    assert FolderEntry.objects.get(pk=explicit['id']).reminder_lead_days == 7
    # archivierte Standardliste → wieder die älteste aktive
    drugstore.archived = True
    drugstore.save()
    assert services.active_shopping_list(household) == first
    assert client.patch(SETTINGS, {'default_shopping_list_id': drugstore.pk}, format='json').status_code == 400
    assert client.patch(SETTINGS, {'default_reminder_lead_days': 3}, format='json').status_code == 400


def test_settings_reject_foreign_shopping_list(anna, fremd, household, client_for):
    foreign_list = services.active_shopping_list(fremd.households.first())
    response = client_for(anna).patch(SETTINGS, {'default_shopping_list_id': foreign_list.pk}, format='json')
    assert response.status_code == 400


# ---------------------------------------------------------------------------
# Migration der Bestandsdaten
# ---------------------------------------------------------------------------


@pytest.mark.django_db(transaction=True)
def test_migration_moves_rooms_and_categories_without_losing_text():
    from django.db import connection
    from django.db.migrations.executor import MigrationExecutor

    before = [('haushalt', '0011_contract_price_reminder_serial')]
    executor = MigrationExecutor(connection)
    executor.migrate(before)
    old_apps = executor.loader.project_state(before).apps
    Household = old_apps.get_model('core', 'Household')
    OldTask = old_apps.get_model('haushalt', 'Task')
    OldEntry = old_apps.get_model('haushalt', 'FolderEntry')
    home = Household.objects.create(name='Bestand')
    empty = Household.objects.create(name='Leer')
    OldTask.objects.create(household=home, title='Spülen', room='kueche')
    OldTask.objects.create(household=home, title='Überall saugen', room='alle')
    OldTask.objects.create(household=home, title='Ohne Raum')
    OldEntry.objects.create(household=home, kind='geraet', name='Waschmaschine', room='waschkueche', category='Großgeräte')
    OldEntry.objects.create(household=home, kind='vertrag', name='Strom', category='Energie')
    OldEntry.objects.create(household=home, kind='vertrag', name='Gas', category='energie ')
    OldEntry.objects.create(household=home, kind='vertrag', name='Handy', category='')

    executor = MigrationExecutor(connection)
    executor.loader.build_graph()
    executor.migrate(executor.loader.graph.leaf_nodes())

    assert HouseholdRoom.objects.filter(household_id=home.pk).count() == 9
    assert HouseholdRoom.objects.filter(household_id=empty.pk).count() == 9
    spuelen = Task.objects.get(title='Spülen')
    assert (spuelen.room, spuelen.room_ref.legacy_key) == ('kueche', 'kueche')
    assert Task.objects.get(title='Überall saugen').room_ref is None and Task.objects.get(title='Überall saugen').room == 'alle'
    assert Task.objects.get(title='Ohne Raum').room_ref is None
    machine = FolderEntry.objects.get(name='Waschmaschine')
    assert (machine.room, machine.room_ref.name, machine.category_ref.scope) == ('waschkueche', 'Waschküche', 'geraet')
    strom, gas = FolderEntry.objects.get(name='Strom'), FolderEntry.objects.get(name='Gas')
    assert strom.category_ref_id == gas.category_ref_id and strom.category_ref.name == 'Energie'
    assert gas.category == 'energie '  # Text bleibt unverändert
    assert FolderEntry.objects.get(name='Handy').category_ref is None
    # ohne die Startkategorien für Aufgaben (Home Phase 04, Migration 0015) und Vorräte (Home Phase 06, Migration 0018)
    assert HomeCategory.objects.filter(household_id=home.pk).exclude(scope__in=['aufgabe', 'vorrat']).count() == 2
    # Migration 0018: die vier Start-Lagerorte je Haushalt, keine eigenen Einheiten
    assert StorageLocation.objects.filter(household_id=home.pk).count() == len(stammdaten.SEED_STORAGE)
    assert HomeUnit.objects.count() == 0
