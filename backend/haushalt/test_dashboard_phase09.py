"""Home Phase 09 – Haushaltsübersicht als Dashboard (docs/home/HOME_DASHBOARD.md § Tests).

Über die echte API mit persistierten Daten: leerer und vollständig eingerichteter Haushalt, überfällige Aufgaben,
Tagesfortschritt, niedrige/leere Bestände, Haltbarkeitswarnungen, Wartungs- und Garantiefristen, Aktualisierung nach
Aktionen, teilweise fehlgeschlagene Abschnitte, Kind-Konten, Datenisolation, feste Zahl an Abfragen und die
Reisevorbereitungen aus der Connection Engine."""

from datetime import timedelta
from unittest import mock

import pytest
from django.contrib.auth import get_user_model
from django.db import connection
from django.test.utils import CaptureQueriesContext
from django.utils import timezone
from rest_framework.test import APIClient

from core.models import Household, HouseholdMembership
from haushalt import stammdaten
from haushalt.models import AssetCoverage, FolderEntry, MaintenancePlan, ShoppingList, Task
from reisen.models import Trip

pytestmark = pytest.mark.django_db

HH = '/api/v1/haushalt/'
DASH = f'{HH}dashboard/'
PREP = '/api/v1/connections/home/vorbereitung/'


def today():
    return timezone.localdate()


def day(offset: int):
    return today() + timedelta(days=offset)


def _user(name):
    return get_user_model().objects.create_user(username=f'{name}@example.com', email=f'{name}@example.com',
                                                password='irrelevant-1A', first_name=name.capitalize())


def _client(user):
    client = APIClient()
    client.force_authenticate(user)
    return client


@pytest.fixture
def w():
    anna, ben, kim, fremd, solo = _user('anna'), _user('ben'), _user('kim'), _user('fremd'), _user('solo')
    home = Household.objects.create(name='Zuhause')
    HouseholdMembership.objects.create(user=anna, household=home, role=HouseholdMembership.Role.ADMIN)
    HouseholdMembership.objects.create(user=ben, household=home)
    HouseholdMembership.objects.create(user=kim, household=home, role=HouseholdMembership.Role.CHILD_ACCOUNT)
    other = Household.objects.create(name='Anderswo')
    HouseholdMembership.objects.create(user=fremd, household=other, role=HouseholdMembership.Role.ADMIN)
    stammdaten.ensure_pantry_defaults(home)
    stammdaten.ensure_pantry_defaults(other)
    return {'anna': anna, 'ben': ben, 'kim': kim, 'fremd': fremd, 'solo': solo, 'home': home, 'other': other}


def dash(user):
    r = _client(user).get(DASH)
    assert r.status_code == 200, r.data
    return r.data


def task(home, title, due=0, **extra):
    return Task.objects.create(household=home, title=title, due_date=day(due) if due is not None else None, **extra)


def product(user, name, unit='stueck', min_stock=None):
    body = {'name': name, 'unit': unit}
    if min_stock is not None:
        body['min_stock'] = min_stock
    r = _client(user).post(f'{HH}vorraete/produkte/', body, format='json')
    assert r.status_code == 201, r.data
    return r.data


def stock(user, product_id, amount, unit='stueck', expiry_kind='keine', expiry_date=None):
    body = {'amount': amount, 'unit': unit, 'expiry_kind': expiry_kind}
    if expiry_date:
        body['expiry_date'] = expiry_date.isoformat()
    r = _client(user).post(f'{HH}vorraete/produkte/{product_id}/zugang/', body, format='json')
    assert r.status_code == 201, r.data


def device(user, name='Waschmaschine'):
    r = _client(user).post(f'{HH}ordner/', {'kind': 'geraet', 'name': name}, format='json')
    assert r.status_code == 201, r.data
    return r.data


def fill(w):
    """Ein vollständig eingerichteter Haushalt."""
    home, anna = w['home'], w['anna']
    task(home, 'Bad putzen', due=-2, duration_minutes=30)
    task(home, 'Müll rausbringen', due=0, duration_minutes=10)
    done = task(home, 'Pflanzen gießen', due=0)
    task(home, 'Fenster putzen', due=5)
    task(home, 'Staubsaugen', due=3, recurrence_mode='kalender', recurrence_days=7)
    task(home, 'Ofen reinigen', due=40, recurrence_mode='kalender', recurrence_days=60)
    assert _client(anna).post(f'{HH}aufgaben/{done.pk}/erledigt/', {}, format='json').status_code in (200, 201)
    shopping = _client(anna)
    weekly = shopping.post(f'{HH}einkauf/listen/', {'name': 'Wocheneinkauf'}, format='json').data
    drug = shopping.post(f'{HH}einkauf/listen/', {'name': 'Drogerie'}, format='json').data
    for name in ('Milch', 'Brot'):
        assert shopping.post(f'{HH}einkauf/eintraege/', {'name': name, 'shopping_list': weekly['id']}, format='json').status_code == 201
    assert shopping.post(f'{HH}einkauf/eintraege/', {'name': 'Zahnpasta', 'shopping_list': drug['id']}, format='json').status_code == 201
    eggs = product(anna, 'Eier', min_stock='6')
    stock(anna, eggs['id'], '2')
    rice = product(anna, 'Reis', min_stock='1')
    stock(anna, rice['id'], '1')
    _client(anna).post(f'{HH}vorraete/produkte/{rice["id"]}/entnehmen/', {'amount': '1', 'unit': 'stueck'}, format='json')
    milk = product(anna, 'Milch')
    stock(anna, milk['id'], '1', expiry_kind='mhd', expiry_date=day(1))
    meat = product(anna, 'Hackfleisch')
    stock(anna, meat['id'], '1', expiry_kind='verbrauch', expiry_date=day(-1))
    product(anna, 'Nudeln')
    item = device(anna)
    MaintenancePlan.objects.create(entry_id=item['id'], title='Flusensieb', mode='erledigung', interval_months=3, next_due=day(-3))
    MaintenancePlan.objects.create(entry_id=item['id'], title='Entkalken', mode='erledigung', interval_months=6, next_due=day(12))
    AssetCoverage.objects.create(entry_id=item['id'], kind='garantie', end_date=day(20))
    return {'weekly': weekly, 'drug': drug, 'eggs': eggs, 'rice': rice, 'milk': milk, 'meat': meat, 'item': item}


# --------------------------------------------------------------------------- leer


def test_without_household_everything_is_empty_and_nothing_is_created(w):
    data = dash(w['solo'])
    assert data['has_household'] is False and 'tasks' not in data
    assert data['today'] == today().isoformat()


def test_empty_household_shows_zeroes_and_creates_nothing(w):
    data = dash(w['anna'])
    assert data['has_household'] and not data['is_child']
    assert {k: data[k]['status'] for k in ('tasks', 'rooms', 'routines', 'shopping', 'pantry', 'inventory', 'contracts')} == dict.fromkeys(
        ('tasks', 'rooms', 'routines', 'shopping', 'pantry', 'inventory', 'contracts'), 'ok')
    assert data['tasks']['due'] == [] and data['tasks']['progress'] == {'done': 0, 'total': 0}
    assert data['shopping']['lists'] == [] and data['shopping']['default_list_id'] is None
    assert data['pantry']['items'] == [] and data['pantry']['products'] == 0
    assert data['inventory']['maintenance'] == [] and data['inventory']['items'] == 0
    assert not ShoppingList.objects.filter(household=w['home']).exists()  # Lesen legt keine Standardliste an


# --------------------------------------------------------------------------- vollständig


def test_full_household_today_overdue_and_progress(w):
    fill(w)
    t = dash(w['anna'])['tasks']
    assert [x['title'] for x in t['due']] == ['Bad putzen', 'Müll rausbringen']
    assert (t['overdue'], t['due_today'], t['done_today']) == (1, 1, 1)
    assert t['progress'] == {'done': 1, 'total': 3}
    assert t['minutes'] == 40
    assert [m['name'] for m in t['members']] == ['Anna', 'Ben', 'Kim'] and all(m['user_id'] for m in t['members']) and sum(m['count'] for m in t['members']) == 1


def test_progress_follows_completion_and_undo(w):
    home = w['home']
    a, b = task(home, 'Spülen'), task(home, 'Wischen', due=-1)
    assert dash(w['anna'])['tasks']['progress'] == {'done': 0, 'total': 2}
    _client(w['ben']).post(f'{HH}aufgaben/{a.pk}/erledigt/', {}, format='json')
    after = dash(w['anna'])['tasks']
    assert after['progress'] == {'done': 1, 'total': 2} and [x['title'] for x in after['due']] == ['Wischen']
    _client(w['ben']).post(f'{HH}aufgaben/{b.pk}/erledigt/', {}, format='json')
    assert dash(w['anna'])['tasks']['progress'] == {'done': 2, 'total': 2}
    _client(w['ben']).post(f'{HH}aufgaben/{a.pk}/wieder-oeffnen/', {}, format='json')
    assert dash(w['anna'])['tasks']['progress'] == {'done': 1, 'total': 2}


def test_paused_and_archived_tasks_do_not_count(w):
    task(w['home'], 'Pausiert', due=-1, is_paused=True)
    task(w['home'], 'Archiviert', due=0, archived_at=timezone.now())
    t = dash(w['anna'])['tasks']
    assert t['due'] == [] and t['progress'] == {'done': 0, 'total': 0}


def test_rooms_and_upcoming_routines(w):
    fill(w)
    data = dash(w['anna'])
    routines = data['routines']
    assert [x['title'] for x in routines['upcoming']] == ['Staubsaugen']  # 40 Tage liegt außerhalb der 14
    assert routines['total'] == 2 and routines['days'] == 14
    assert data['rooms']['rooms'] == []  # ohne Raumzuordnung kein Raum
    from haushalt.models import HouseholdRoom

    bad = HouseholdRoom.objects.filter(household=w['home']).first() or HouseholdRoom.objects.create(household=w['home'], name='Bad')
    Task.objects.filter(title__in=['Bad putzen', 'Fenster putzen']).update(room_ref=bad)
    rooms = dash(w['anna'])['rooms']['rooms']
    assert len(rooms) == 1 and rooms[0]['room_id'] == bad.pk
    assert (rooms[0]['open'], rooms[0]['overdue'], rooms[0]['due_today'], rooms[0]['next_in_days']) == (2, 1, 0, 5)


def test_shopping_lists_with_open_counts_and_last_used(w):
    f = fill(w)
    s = dash(w['anna'])['shopping']
    assert s['open_items'] == 3 and s['list_count'] == ShoppingList.objects.filter(household=w['home'], archived=False).count()
    assert s['last_used_id'] == f['drug']['id']  # zuletzt bearbeitet
    counts = {x['id']: x['open_items'] for x in s['lists']}
    assert (counts[f['weekly']['id']], counts[f['drug']['id']]) == (2, 1) and s['lists'][0]['id'] == f['drug']['id']
    assert s['last_used_preview'] == ['Zahnpasta']
    _client(w['ben']).post(f'{HH}einkauf/eintraege/', {'name': 'Butter', 'shopping_list': f['weekly']['id']}, format='json')
    s = dash(w['anna'])['shopping']
    assert s['last_used_id'] == f['weekly']['id'] and s['last_used_preview'][0] == 'Butter' and s['open_items'] == 4


def test_pantry_low_empty_and_expiry_warnings_in_severity_order(w):
    fill(w)
    p = dash(w['anna'])['pantry']
    assert p['counts'] == {'verbrauch_ueberschritten': 1, 'mhd_ueberschritten': 0, 'leer': 2, 'bald': 1, 'niedrig': 1}
    assert [i['name'] for i in p['items']] == ['Hackfleisch', 'Nudeln', 'Reis', 'Milch', 'Eier']
    assert next(i for i in p['items'] if i['name'] == 'Eier')['states'] == ['niedrig']
    assert p['products'] == 5 and p['flagged'] == 5 and p['can_manage'] is True


def test_low_stock_added_to_list_is_marked_and_not_offered_twice(w):
    f = fill(w)
    r = _client(w['anna']).post(f'{HH}vorraete/einkaufsvorschlaege/', {'list': f['weekly']['id'], 'products': [f['eggs']['id']]}, format='json')
    assert r.status_code in (200, 201), r.data
    eggs = next(i for i in dash(w['anna'])['pantry']['items'] if i['name'] == 'Eier')
    assert eggs['on_list'] is True


def test_maintenance_and_warranty_deadlines(w):
    f = fill(w)
    inv = dash(w['anna'])['inventory']
    assert [(m['title'], m['state'], m['days']) for m in inv['maintenance']] == [('Flusensieb', 'ueberfaellig', -3), ('Entkalken', 'bald', 12)]
    assert (inv['overdue'], inv['upcoming'], inv['items']) == (1, 1, 1)
    assert [(c['entry_id'], c['days_left']) for c in inv['coverages']] == [(f['item']['id'], 20)]
    FolderEntry.objects.filter(pk=f['item']['id']).update(archived_at=timezone.now())
    inv = dash(w['anna'])['inventory']
    assert inv['maintenance'] == [] and inv['coverages'] == [] and inv['items'] == 0


# --------------------------------------------------------------------------- Rechte und Isolation


def test_child_sees_tasks_shopping_and_pantry_but_no_inventory_or_contracts(w):
    fill(w)
    data = dash(w['kim'])
    assert data['is_child'] and data['inventory'] == {'status': 'hidden'} and data['contracts'] == {'status': 'hidden'}
    assert data['tasks']['status'] == 'ok' and data['pantry']['can_manage'] is False


def test_other_household_sees_none_of_it(w):
    fill(w)
    data = dash(w['fremd'])
    assert data['tasks']['due'] == [] and data['tasks']['progress'] == {'done': 0, 'total': 0}
    assert data['shopping']['lists'] == [] and data['pantry']['items'] == [] and data['inventory']['maintenance'] == []
    assert data['routines']['upcoming'] == [] and data['contracts'] == {'status': 'ok', 'running': 0, 'expiring': 0}


def test_requires_login():
    assert APIClient().get(DASH).status_code in (401, 403)
    assert APIClient().get(PREP).status_code in (401, 403)


# --------------------------------------------------------------------------- Fehler und Leistung


def test_failing_section_is_reported_and_the_rest_stays_valid(w):
    fill(w)
    with mock.patch('haushalt.dashboard._pantry', side_effect=RuntimeError('kaputt')):
        data = dash(w['anna'])
    assert data['pantry'] == {'status': 'error'}
    assert data['tasks']['status'] == 'ok' and data['shopping']['status'] == 'ok' and data['inventory']['status'] == 'ok'


def test_query_count_does_not_grow_with_the_data(w):
    fill(w)

    def count():
        with CaptureQueriesContext(connection) as ctx:
            dash(w['anna'])
        return len(ctx.captured_queries)

    before = count()
    for i in range(12):
        task(w['home'], f'Aufgabe {i}', due=-i)
        task(w['home'], f'Routine {i}', due=i + 1, recurrence_mode='kalender', recurrence_days=7)
        _client(w['anna']).post(f'{HH}einkauf/eintraege/', {'name': f'Artikel {i}'}, format='json')
        p = product(w['anna'], f'Produkt {i}', min_stock='3')
        stock(w['anna'], p['id'], '1', expiry_kind='mhd', expiry_date=day(i))
        _client(w['anna']).post(f'{HH}einkauf/listen/', {'name': f'Liste {i}'}, format='json')
    assert count() <= before + 2  # höchstens Abfragen, die erst mit Daten anfallen – nie je Eintrag


# --------------------------------------------------------------------------- Reisevorbereitung


def test_preparations_show_upcoming_visible_trips_with_open_tasks(w):
    trip = Trip.objects.create(owner=w['anna'], title='Lissabon', destination='Lissabon', start_date=day(10), end_date=day(14))
    r = _client(w['anna']).post(f'/api/v1/connections/home/reisen/{trip.pk}/vorbereitung/',
                                {'templates': [{'key': 'muell'}, {'key': 'pflanzen'}]}, format='json')
    assert r.status_code == 201
    rows = _client(w['anna']).get(PREP).data['trips']
    assert len(rows) == 1 and rows[0]['trip_id'] == trip.pk and (rows[0]['open'], rows[0]['done']) == (2, 0)
    assert rows[0]['next_due'] == day(6).isoformat()
    # Ben sieht die Reise nicht → keine Zeile; der fremde Haushalt ohnehin nicht
    assert _client(w['ben']).get(PREP).data['trips'] == []
    assert _client(w['fremd']).get(PREP).data['trips'] == []
    first = Task.objects.filter(household=w['home']).order_by('due_date').first()
    _client(w['anna']).post(f'{HH}aufgaben/{first.pk}/erledigt/', {}, format='json')
    assert (lambda row: (row['open'], row['done']))(_client(w['anna']).get(PREP).data['trips'][0]) == (1, 1)
    Trip.objects.filter(pk=trip.pk).update(status='CANCELLED')
    assert _client(w['anna']).get(PREP).data['trips'] == []


def test_low_stock_without_any_list_uses_new_default_list(w):
    """„Auf die Liste“ aus der Übersicht in einem Haushalt ohne Liste: Standardliste entsteht wie beim Artikel-Eintragen."""
    c = _client(w['anna'])
    product = c.post(f'{HH}vorraete/produkte/', {'name': 'Kaffee', 'unit': 'stueck', 'min_stock': '1'}, format='json').data
    assert not ShoppingList.objects.filter(household=w['home']).exists()
    r = c.post(f'{HH}vorraete/einkaufsvorschlaege/', {'products': [product['id']]}, format='json')
    assert r.status_code == 201, r.data
    lists = list(ShoppingList.objects.filter(household=w['home']).values_list('name', flat=True))
    assert lists == ['Wocheneinkauf']
    data = c.get(f'{HH}dashboard/').data
    assert data['pantry']['items'][0]['on_list'] is True
    assert data['shopping']['last_used_preview'] == ['Kaffee']
    # fremder Haushalt bekommt keine Liste und sieht das Produkt nicht
    foreign = _client(w['fremd']).post(f'{HH}vorraete/einkaufsvorschlaege/', {'products': [product['id']]}, format='json')
    assert all(row['status'] != 'added' for row in foreign.data['results'])
    assert not ShoppingList.objects.filter(household=w['other'], items__isnull=False).exists()
