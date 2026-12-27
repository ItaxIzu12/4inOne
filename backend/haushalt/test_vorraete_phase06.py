"""Home Phase 06 – Vorräte: Chargen, Bestand, Einheiten, Bewegungen, Haltbarkeit, Gleichzeitigkeit, Rechte
(docs/home/HOME_PANTRY_MANAGEMENT.md § 7)."""

import threading
import uuid
from datetime import timedelta
from decimal import Decimal

import pytest
from django.db import IntegrityError, connection, transaction
from django.test.utils import CaptureQueriesContext
from django.utils import timezone

from core.models import Household
from haushalt import pantry, stammdaten
from haushalt.models import (
    HomeCategory, HomeUnit, HouseholdSettings, PantryBatch, PantryProduct, StockMovement, StockOperation, StorageLocation,
)

BASE = '/api/v1/haushalt/vorraete/'
PRODUCTS = f'{BASE}produkte/'
BATCHES = f'{BASE}chargen/'
OPS = f'{BASE}vorgaenge/'


def today():
    return timezone.localdate()


def iso(days: int) -> str:
    return (today() + timedelta(days=days)).isoformat()


def loc(household, name):
    stammdaten.ensure_pantry_defaults(household)
    return StorageLocation.objects.get(household=household, name=name)


def product(client, name='Milch', unit='l', **extra):
    response = client.post(PRODUCTS, {'name': name, 'unit': unit, **extra}, format='json')
    assert response.status_code == 201, response.data
    return response.data


def add(client, product_id, amount, unit=None, **extra):
    body = {'amount': amount, **({'unit': unit} if unit else {}), **extra}
    return client.post(f'{PRODUCTS}{product_id}/zugang/', body, format='json')


def take(client, product_id, amount, unit=None, **extra):
    body = {'amount': amount, **({'unit': unit} if unit else {}), **extra}
    return client.post(f'{PRODUCTS}{product_id}/entnehmen/', body, format='json')


def detail(client, product_id):
    return client.get(f'{PRODUCTS}{product_id}/').data


def assert_consistent(product_id):
    """Invariante: jede Charge = Summe ihrer Bewegungen, nie negativ."""
    for batch in PantryBatch.objects.filter(product_id=product_id):
        total = sum((m.delta for m in batch.movements.all()), Decimal('0'))
        assert batch.quantity == total, (batch.pk, batch.quantity, total)
        assert batch.quantity >= 0
        assert (batch.emptied_at is not None) == (batch.quantity == 0)


@pytest.fixture
def anna_client(anna, client_for):
    return client_for(anna)


# --------------------------------------------------------------------------- Chargen und Gesamtbestand


def test_several_batches_of_one_product_add_up(anna_client, household):
    milch = product(anna_client)
    fridge = loc(household, 'Kühlschrank')
    assert add(anna_client, milch['id'], '1', location_id=fridge.pk, expiry_kind='mhd', expiry_date=iso(10)).status_code == 201
    assert add(anna_client, milch['id'], '2', location_id=fridge.pk, expiry_kind='mhd', expiry_date=iso(17)).status_code == 201
    data = detail(anna_client, milch['id'])
    assert data['total'] == '3' and data['total_text'] == '3 l'
    assert [b['amount_text'] for b in data['batches']] == ['1 l', '2 l']
    assert data['batch_count'] == 2
    assert data['locations'] == ['Kühlschrank']
    assert data['next_expiry'] == {'date': iso(10), 'kind': 'mhd'}
    assert_consistent(milch['id'])


def test_same_location_and_expiry_go_into_the_same_batch(anna_client, household):
    milch = product(anna_client)
    fridge = loc(household, 'Kühlschrank')
    add(anna_client, milch['id'], '1', location_id=fridge.pk, expiry_kind='mhd', expiry_date=iso(5))
    add(anna_client, milch['id'], '500', 'ml', location_id=fridge.pk, expiry_kind='mhd', expiry_date=iso(5))
    data = detail(anna_client, milch['id'])
    assert len(data['batches']) == 1
    assert data['batches'][0]['amount_text'] == '1,5 l'
    assert StockOperation.objects.filter(product_id=milch['id']).count() == 2


# --------------------------------------------------------------------------- Einheiten


def test_grams_and_kilograms_are_converted(anna_client):
    mehl = product(anna_client, 'Mehl', 'kg')
    assert add(anna_client, mehl['id'], '500', 'g').status_code == 201
    assert add(anna_client, mehl['id'], '1').status_code == 201
    assert detail(anna_client, mehl['id'])['total_text'] == '1,5 kg'
    assert take(anna_client, mehl['id'], '250', 'g').status_code == 201
    assert detail(anna_client, mehl['id'])['total_text'] == '1,25 kg'


def test_own_unit_converts_through_its_factor(anna_client, household):
    packung = HomeUnit.objects.create(household=household, name='Packung', symbol='Pkg', dimension='MASS', factor=Decimal('500'))
    nudeln = product(anna_client, 'Nudeln', 'g')
    assert add(anna_client, nudeln['id'], '2', f'u{packung.pk}').status_code == 201
    data = detail(anna_client, nudeln['id'])
    assert data['total_text'] == '1000 g'
    assert data['batches'][0]['amount_text'] == '2 Pkg'


@pytest.mark.parametrize('unit', ['stueck', 'ml', 'l'])
def test_incompatible_units_are_rejected(anna_client, unit):
    mehl = product(anna_client, 'Mehl', 'kg')
    response = add(anna_client, mehl['id'], '1', unit)
    assert response.status_code == 400
    assert response.data['code'] == 'incompatible_unit'
    assert not PantryBatch.objects.filter(product_id=mehl['id']).exists()


def test_count_units_need_whole_pieces(anna_client):
    eier = product(anna_client, 'Eier', 'stueck')
    response = add(anna_client, eier['id'], '1,5')
    assert response.status_code == 400 and 'ganze Stück' in str(response.data)


def test_unit_change_keeps_dimension_once_stock_exists(anna_client):
    mehl = product(anna_client, 'Mehl', 'kg', min_stock='1')
    add(anna_client, mehl['id'], '2')
    response = anna_client.patch(f'{PRODUCTS}{mehl["id"]}/', {'unit': 'stueck', 'version': 1}, format='json')
    assert response.status_code == 400 and response.data['code'] == 'incompatible_unit'
    response = anna_client.patch(f'{PRODUCTS}{mehl["id"]}/', {'unit': 'g', 'version': 1}, format='json')
    assert response.status_code == 200
    assert response.data['total_text'] == '2000 g'
    assert response.data['min_stock'] == '1000'  # Mindestbestand mit umgerechnet


@pytest.mark.parametrize('amount', ['0', '-1', 'abc', '1,2345', '2000000'])
def test_invalid_amounts_are_rejected(anna_client, amount):
    milch = product(anna_client)
    assert add(anna_client, milch['id'], amount).status_code == 400


# --------------------------------------------------------------------------- Zugang und Verbrauch


def test_consumption_takes_the_earliest_expiry_first_across_batches(anna_client, household):
    milch = product(anna_client)
    add(anna_client, milch['id'], '2', expiry_kind='mhd', expiry_date=iso(17))
    add(anna_client, milch['id'], '1', expiry_kind='mhd', expiry_date=iso(10))
    data = detail(anna_client, milch['id'])
    early = next(b for b in data['batches'] if b['expiry_date'] == iso(10))
    assert data['suggested_batch_id'] == early['id']
    response = take(anna_client, milch['id'], '1,5')
    assert response.status_code == 201
    op = response.data['operation']
    assert op['kind'] == 'verbrauch' and op['manual_choice'] is False
    assert [m['delta_text'] for m in op['movements']] == ['−1 l', '−0,5 l']
    assert response.data['product']['total_text'] == '1,5 l'
    assert PantryBatch.objects.get(pk=early['id']).emptied_at is not None
    assert_consistent(milch['id'])


def test_manual_batch_choice_is_recorded(anna_client):
    milch = product(anna_client)
    add(anna_client, milch['id'], '1', expiry_kind='mhd', expiry_date=iso(3))
    add(anna_client, milch['id'], '1', expiry_kind='mhd', expiry_date=iso(9))
    later = next(b for b in detail(anna_client, milch['id'])['batches'] if b['expiry_date'] == iso(9))
    response = take(anna_client, milch['id'], '1', batch_id=later['id'])
    assert response.status_code == 201
    assert response.data['operation']['manual_choice'] is True
    assert [b['expiry_date'] for b in response.data['product']['batches']] == [iso(3)]


def test_negative_stock_is_impossible(anna_client):
    milch = product(anna_client)
    add(anna_client, milch['id'], '1')
    response = take(anna_client, milch['id'], '2')
    assert response.status_code == 400
    assert response.data['code'] == 'insufficient' and '1 l' in str(response.data)
    batch = PantryBatch.objects.get(product_id=milch['id'])
    assert batch.quantity == Decimal('1000')
    # auch die Datenbank lehnt ab
    with pytest.raises(IntegrityError), transaction.atomic():
        PantryBatch.objects.filter(pk=batch.pk).update(quantity=Decimal('-1'))


def test_taking_from_an_empty_product_is_rejected(anna_client):
    milch = product(anna_client)
    response = take(anna_client, milch['id'], '1')
    assert response.status_code == 400 and response.data['code'] == 'insufficient'


def test_discard_is_its_own_movement_type(anna_client):
    milch = product(anna_client)
    add(anna_client, milch['id'], '1', expiry_kind='verbrauch', expiry_date=iso(-1))
    response = take(anna_client, milch['id'], '1', kind='entsorgung', note='sauer')
    assert response.status_code == 201
    assert response.data['operation']['kind'] == 'entsorgung'
    assert response.data['product']['stock_state'] == 'leer'


# --------------------------------------------------------------------------- Korrektur, Umlagerung, Rücknahme


def test_correction_sets_the_counted_amount_only_if_unchanged(anna_client):
    milch = product(anna_client)
    add(anna_client, milch['id'], '2')
    batch = detail(anna_client, milch['id'])['batches'][0]
    url = f'{BATCHES}{batch["id"]}/korrigieren/'
    ok = anna_client.post(url, {'amount': '1,5', 'expected': batch['quantity']}, format='json')
    assert ok.status_code == 201
    assert ok.data['operation']['kind'] == 'korrektur'
    assert ok.data['operation']['net_text'] == '−0,5 l'
    # jemand anderes hat inzwischen geändert: der alte Stand darf nichts überschreiben
    stale = anna_client.post(url, {'amount': '3', 'expected': batch['quantity']}, format='json')
    assert stale.status_code == 409
    assert stale.data['current']['quantity_text'] == '1,5 l'
    assert detail(anna_client, milch['id'])['total_text'] == '1,5 l'
    same = anna_client.post(url, {'amount': '1,5', 'expected': '1500'}, format='json')
    assert same.status_code == 400 and same.data['code'] == 'unchanged'
    to_zero = anna_client.post(url, {'amount': '0', 'expected': '1500'}, format='json')
    assert to_zero.status_code == 201 and to_zero.data['product']['stock_state'] == 'leer'
    assert_consistent(milch['id'])


def test_moving_keeps_the_total_and_merges_at_the_target(anna_client, household):
    milch = product(anna_client)
    fridge, freezer = loc(household, 'Kühlschrank'), loc(household, 'Gefrierfach')
    add(anna_client, milch['id'], '3', location_id=fridge.pk, expiry_kind='mhd', expiry_date=iso(8))
    batch = detail(anna_client, milch['id'])['batches'][0]
    url = f'{BATCHES}{batch["id"]}/umlagern/'
    partial = anna_client.post(url, {'amount': '1', 'location_id': freezer.pk}, format='json')
    assert partial.status_code == 201
    assert partial.data['operation']['kind'] == 'umlagerung'
    assert partial.data['operation']['net_text'] == '±0'
    after = partial.data['product']
    assert after['total_text'] == '3 l'
    assert sorted((b['location_name'], b['amount_text'], b['expiry_date']) for b in after['batches']) == [
        ('Gefrierfach', '1 l', iso(8)), ('Kühlschrank', '2 l', iso(8))]
    # Rest hinterher: landet in derselben Charge im Gefrierfach
    rest = anna_client.post(url, {'amount': '2', 'location_id': freezer.pk}, format='json')
    assert rest.status_code == 201
    assert [(b['location_name'], b['amount_text']) for b in rest.data['product']['batches']] == [('Gefrierfach', '3 l')]
    same = anna_client.post(f'{BATCHES}{rest.data["product"]["batches"][0]["id"]}/umlagern/',
                            {'amount': '1', 'location_id': freezer.pk}, format='json')
    assert same.status_code == 400 and same.data['code'] == 'same_location'
    too_much = anna_client.post(f'{BATCHES}{rest.data["product"]["batches"][0]["id"]}/umlagern/',
                                {'amount': '5', 'location_id': fridge.pk}, format='json')
    assert too_much.status_code == 400
    assert_consistent(milch['id'])


def test_reversal_once_and_never_below_zero(anna_client):
    milch = product(anna_client)
    added = add(anna_client, milch['id'], '1').data['operation']
    used = take(anna_client, milch['id'], '0,5').data['operation']
    # Zugang zurücknehmen geht nicht mehr: es wurde schon davon verbraucht
    blocked = anna_client.post(f'{OPS}{added["id"]}/zuruecknehmen/', {}, format='json')
    assert blocked.status_code == 409
    undo = anna_client.post(f'{OPS}{used["id"]}/zuruecknehmen/', {}, format='json')
    assert undo.status_code == 201
    assert undo.data['operation']['kind'] == 'storno'
    assert undo.data['product']['total_text'] == '1 l'
    assert anna_client.post(f'{OPS}{used["id"]}/zuruecknehmen/', {}, format='json').status_code == 409
    assert anna_client.post(f'{OPS}{undo.data["operation"]["id"]}/zuruecknehmen/', {}, format='json').status_code == 400
    history = anna_client.get(f'{PRODUCTS}{milch["id"]}/verlauf/').data
    assert [h['kind'] for h in history] == ['storno', 'verbrauch', 'zugang']
    assert history[1]['reversed'] is True and history[1]['can_reverse'] is False
    assert_consistent(milch['id'])


def test_movements_are_never_changed_through_the_api(anna_client):
    milch = product(anna_client)
    op = add(anna_client, milch['id'], '1').data['operation']
    assert anna_client.patch(f'{OPS}{op["id"]}/', {'note': 'x'}, format='json').status_code == 405
    assert anna_client.delete(f'{OPS}{op["id"]}/').status_code == 405


# --------------------------------------------------------------------------- Mindestbestand und Haltbarkeit


def test_minimum_stock_low_and_empty(anna_client):
    milch = product(anna_client, min_stock='1')
    assert detail(anna_client, milch['id'])['stock_state'] == 'leer'
    add(anna_client, milch['id'], '2')
    assert detail(anna_client, milch['id'])['stock_state'] == 'ok'
    take(anna_client, milch['id'], '1')
    assert detail(anna_client, milch['id'])['stock_state'] == 'niedrig'  # Grenze erreicht
    take(anna_client, milch['id'], '1')
    assert detail(anna_client, milch['id'])['stock_state'] == 'leer'
    overview = anna_client.get(BASE).data
    assert milch['id'] in overview['hints']['leer']


@pytest.mark.parametrize('kind,days,state', [
    ('mhd', 10, 'ok'), ('mhd', 3, 'bald'), ('mhd', 0, 'bald'), ('mhd', -1, 'mhd_ueberschritten'),
    ('verbrauch', 2, 'bald'), ('verbrauch', -1, 'verbrauch_ueberschritten'), ('keine', None, 'keine'),
])
def test_expiry_states(anna_client, kind, days, state):
    joghurt = product(anna_client, 'Joghurt', 'stueck')
    extra = {'expiry_kind': kind, **({'expiry_date': iso(days)} if days is not None else {})}
    assert add(anna_client, joghurt['id'], '2', **extra).status_code == 201
    data = detail(anna_client, joghurt['id'])
    assert data['batches'][0]['expiry_state'] == state
    assert data['expiry_state'] == state


def test_warning_window_follows_the_household_setting(anna_client, household):
    joghurt = product(anna_client, 'Joghurt', 'stueck')
    add(anna_client, joghurt['id'], '1', expiry_kind='mhd', expiry_date=iso(5))
    assert detail(anna_client, joghurt['id'])['expiry_state'] == 'ok'
    HouseholdSettings.objects.filter(household=household).update(expiry_warning_days=7)
    assert detail(anna_client, joghurt['id'])['expiry_state'] == 'bald'
    assert joghurt['id'] in anna_client.get(BASE).data['hints']['bald']


def test_expiry_needs_a_date_unless_unknown(anna_client):
    joghurt = product(anna_client, 'Joghurt', 'stueck')
    assert add(anna_client, joghurt['id'], '1', expiry_kind='mhd').status_code == 400
    assert add(anna_client, joghurt['id'], '1', expiry_kind='keine', expiry_date=iso(3)).status_code == 201
    assert PantryBatch.objects.get(product_id=joghurt['id']).expiry_date is None


def test_use_by_passed_is_never_suggested_and_needs_confirmation(anna_client):
    hack = product(anna_client, 'Hackfleisch', 'g')
    add(anna_client, hack['id'], '500', expiry_kind='verbrauch', expiry_date=iso(-1))
    data = detail(anna_client, hack['id'])
    assert data['suggested_batch_id'] is None
    # automatische Entnahme nimmt Überschrittenes nicht
    assert take(anna_client, hack['id'], '100').data['code'] == 'insufficient'
    batch_id = data['batches'][0]['id']
    warned = take(anna_client, hack['id'], '100', batch_id=batch_id)
    assert warned.status_code == 400 and warned.data['code'] == 'use_by_passed'
    assert 'nicht mehr essen' in str(warned.data)
    confirmed = take(anna_client, hack['id'], '100', batch_id=batch_id, confirm_use_by=True)
    assert confirmed.status_code == 201
    # MHD überschritten ist kein Verzehrverbot: wird normal vorgeschlagen
    kaese = product(anna_client, 'Käse', 'g')
    add(anna_client, kaese['id'], '200', expiry_kind='mhd', expiry_date=iso(-2))
    assert detail(anna_client, kaese['id'])['suggested_batch_id'] is not None
    assert take(anna_client, kaese['id'], '50').status_code == 201


# --------------------------------------------------------------------------- Gleichzeitigkeit und doppelte Anfragen


def test_same_request_id_is_applied_once(anna_client):
    milch = product(anna_client)
    request_id = str(uuid.uuid4())
    first = add(anna_client, milch['id'], '2', request_id=request_id)
    again = add(anna_client, milch['id'], '2', request_id=request_id)
    assert first.status_code == 201 and again.status_code == 200
    assert again.data['replayed'] is True and again.data['operation']['id'] == first.data['operation']['id']
    take_id = str(uuid.uuid4())
    assert take(anna_client, milch['id'], '1', request_id=take_id).status_code == 201
    assert take(anna_client, milch['id'], '1', request_id=take_id).status_code == 200
    assert detail(anna_client, milch['id'])['total_text'] == '1 l'
    assert StockMovement.objects.filter(operation__product_id=milch['id']).count() == 2


def test_version_protects_product_edits(anna_client):
    milch = product(anna_client)
    first = anna_client.patch(f'{PRODUCTS}{milch["id"]}/', {'name': 'Vollmilch', 'version': 1}, format='json')
    assert first.status_code == 200 and first.data['version'] == 2
    stale = anna_client.patch(f'{PRODUCTS}{milch["id"]}/', {'name': 'H-Milch', 'version': 1}, format='json')
    assert stale.status_code == 409 and stale.data['current']['name'] == 'Vollmilch'
    assert anna_client.patch(f'{PRODUCTS}{milch["id"]}/', {'name': 'H-Milch'}, format='json').status_code == 400
    assert PantryProduct.objects.get(pk=milch['id']).name == 'Vollmilch'


@pytest.mark.django_db(transaction=True)
def test_simultaneous_consumption_never_goes_negative(anna, household):
    stammdaten.ensure_pantry_defaults(household)
    milch = PantryProduct.objects.create(household=household, name='Milch', unit='l')
    pantry.add_stock(milch, anna, amount='1', unit='l', location=None, expiry_kind='keine', expiry_date=None)
    results, barrier = [], threading.Barrier(2)

    def worker():
        try:
            barrier.wait()
            pantry.take(milch, anna, kind='verbrauch', amount='0,7', unit='l')
            results.append('ok')
        except pantry.InsufficientStock:
            results.append('zu wenig')
        finally:
            connection.close()

    threads = [threading.Thread(target=worker) for _ in range(2)]
    for t in threads:
        t.start()
    for t in threads:
        t.join()
    assert sorted(results) == ['ok', 'zu wenig']
    assert PantryBatch.objects.get(product=milch).quantity == Decimal('300')
    assert_consistent(milch.pk)


@pytest.mark.django_db(transaction=True)
def test_simultaneous_same_request_creates_one_operation(anna, household):
    milch = PantryProduct.objects.create(household=household, name='Milch', unit='l')
    request_id, barrier, created = uuid.uuid4(), threading.Barrier(2), []

    def worker():
        try:
            barrier.wait()
            result = pantry.add_stock(milch, anna, amount='1', unit='l', location=None, expiry_kind='keine',
                                      expiry_date=None, request_id=request_id)
            created.append(result.created)
        finally:
            connection.close()

    threads = [threading.Thread(target=worker) for _ in range(2)]
    for t in threads:
        t.start()
    for t in threads:
        t.join()
    assert sorted(created) == [False, True]
    assert StockOperation.objects.filter(product=milch).count() == 1
    assert PantryBatch.objects.get(product=milch).quantity == Decimal('1000')


# --------------------------------------------------------------------------- Rechte und Datenisolation


def test_foreign_household_sees_nothing_and_cannot_touch_anything(anna_client, fremd, client_for, household):
    milch = product(anna_client)
    op = add(anna_client, milch['id'], '2').data
    batch_id = op['product']['batches'][0]['id']
    other = client_for(fremd)
    assert other.get(f'{PRODUCTS}{milch["id"]}/').status_code == 404
    assert add(other, milch['id'], '1').status_code == 404
    assert take(other, milch['id'], '1').status_code == 404
    assert other.patch(f'{PRODUCTS}{milch["id"]}/', {'name': 'x', 'version': 1}, format='json').status_code == 404
    assert other.delete(f'{PRODUCTS}{milch["id"]}/').status_code == 404
    assert other.get(f'{BATCHES}{batch_id}/').status_code == 404
    assert other.post(f'{BATCHES}{batch_id}/korrigieren/', {'amount': '0', 'expected': '2000'}, format='json').status_code == 404
    assert other.post(f'{BATCHES}{batch_id}/umlagern/', {'amount': '1', 'location_id': None}, format='json').status_code == 404
    assert other.get(f'{OPS}{op["operation"]["id"]}/').status_code == 404
    assert other.post(f'{OPS}{op["operation"]["id"]}/zuruecknehmen/', {}, format='json').status_code == 404
    assert other.get(OPS).data == []
    assert other.get(BASE).data['products'] == []
    # Lagerort und Kategorie eines anderen Haushalts gibt es aus Sicht der eigenen Produkte nicht
    own = product(other, 'Eigenes', 'stueck')
    fridge = loc(household, 'Kühlschrank')
    assert add(other, own['id'], '1', location_id=fridge.pk).status_code == 400
    category = HomeCategory.objects.filter(household=household, scope='vorrat').first()
    assert other.post(PRODUCTS, {'name': 'X', 'category_id': category.pk}, format='json').status_code == 400
    assert PantryBatch.objects.get(pk=batch_id).quantity == Decimal('2000')


def test_child_accounts_add_and_consume_but_do_not_manage(anna_client, kind, client_for, household):
    milch = product(anna_client)
    add(anna_client, milch['id'], '2')
    batch_id = detail(anna_client, milch['id'])['batches'][0]['id']
    kid = client_for(kind)
    added = add(kid, milch['id'], '1')
    assert added.status_code == 201
    used = take(kid, milch['id'], '1')
    assert used.status_code == 201
    assert kid.post(f'{OPS}{used.data["operation"]["id"]}/zuruecknehmen/', {}, format='json').status_code == 201
    anna_op = take(anna_client, milch['id'], '0,5').data['operation']
    assert kid.post(f'{OPS}{anna_op["id"]}/zuruecknehmen/', {}, format='json').status_code == 403
    assert take(kid, milch['id'], '1', kind='entsorgung').status_code == 403
    assert kid.post(PRODUCTS, {'name': 'Kekse'}, format='json').status_code == 403
    assert kid.patch(f'{PRODUCTS}{milch["id"]}/', {'name': 'x', 'version': 1}, format='json').status_code == 403
    assert kid.delete(f'{PRODUCTS}{milch["id"]}/').status_code == 403
    assert kid.post(f'{BATCHES}{batch_id}/korrigieren/', {'amount': '0', 'expected': '1'}, format='json').status_code == 403
    assert kid.post(f'{BATCHES}{batch_id}/umlagern/', {'amount': '1', 'location_id': None}, format='json').status_code == 403
    assert kid.patch(f'{BATCHES}{batch_id}/', {'expiry_kind': 'keine'}, format='json').status_code == 403
    assert kid.get(BASE).data['can_manage'] is False


def test_anonymous_gets_401(client):
    for url in (BASE, PRODUCTS, OPS):
        assert client.get(url).status_code == 401


# --------------------------------------------------------------------------- Produkte, Stammdaten, Vorbelegung


def test_product_with_history_can_only_be_archived(anna_client):
    milch = product(anna_client)
    add(anna_client, milch['id'], '1')
    response = anna_client.delete(f'{PRODUCTS}{milch["id"]}/')
    assert response.status_code == 409 and response.data['code'] == 'in_use'
    archived = anna_client.patch(f'{PRODUCTS}{milch["id"]}/', {'archived': True, 'version': 1}, format='json')
    assert archived.status_code == 200 and archived.data['is_archived'] is True
    assert anna_client.get(BASE).data['products'] == []
    assert [p['name'] for p in anna_client.get(f'{BASE}?archiviert=1').data['products']] == ['Milch']
    assert add(anna_client, milch['id'], '1').status_code == 400
    fresh = product(anna_client, 'Butter', 'g')
    assert anna_client.delete(f'{PRODUCTS}{fresh["id"]}/').status_code == 204


def test_product_names_are_unique_per_household(anna_client):
    product(anna_client)
    assert anna_client.post(PRODUCTS, {'name': 'MILCH'}, format='json').status_code == 400


def test_used_storage_locations_and_units_cannot_be_deleted(anna_client, household):
    packung = HomeUnit.objects.create(household=household, name='Packung', symbol='Pkg', dimension='MASS', factor=Decimal('500'))
    nudeln = product(anna_client, 'Nudeln', 'g')
    shelf = loc(household, 'Vorratsschrank')
    add(anna_client, nudeln['id'], '1', f'u{packung.pk}', location_id=shelf.pk)
    location = anna_client.delete(f'/api/v1/haushalt/stammdaten/lagerorte/{shelf.pk}/')
    assert location.status_code == 409 and location.data['usage']['batches'] == 1
    unit = anna_client.delete(f'/api/v1/haushalt/stammdaten/einheiten/{packung.pk}/')
    assert unit.status_code == 409
    category = HomeCategory.objects.filter(household=household, scope='vorrat').first()
    anna_client.patch(f'{PRODUCTS}{nudeln["id"]}/', {'category_id': category.pk, 'version': 1}, format='json')
    assert anna_client.delete(f'/api/v1/haushalt/stammdaten/kategorien/{category.pk}/').status_code == 409


def test_archived_locations_are_not_assignable(anna_client, household):
    milch = product(anna_client)
    fridge = loc(household, 'Kühlschrank')
    fridge.archived_at = timezone.now()
    fridge.save()
    assert add(anna_client, milch['id'], '1', location_id=fridge.pk).status_code == 400


def test_new_households_get_storage_locations_and_categories_once(db):
    household = Household.objects.create(name='Neu')
    names = list(StorageLocation.objects.filter(household=household).values_list('name', flat=True))
    assert names == ['Kühlschrank', 'Gefrierfach', 'Vorratsschrank', 'Badezimmer']
    assert StorageLocation.objects.get(household=household, name='Kühlschrank').room.name == 'Küche'
    assert HomeCategory.objects.filter(household=household, scope='vorrat').count() == len(stammdaten.SEED_SUPPLY_CATEGORIES)
    StorageLocation.objects.filter(household=household, name='Badezimmer').delete()
    stammdaten.ensure_pantry_defaults(household)
    stammdaten.ensure_rooms(household)
    assert not StorageLocation.objects.filter(household=household, name='Badezimmer').exists()


def test_operation_history_lists_newest_first_and_filters_by_product(anna_client):
    milch = product(anna_client)
    mehl = product(anna_client, 'Mehl', 'kg')
    add(anna_client, milch['id'], '1')
    add(anna_client, mehl['id'], '1')
    take(anna_client, milch['id'], '1')
    all_ops = anna_client.get(OPS).data
    assert [(o['product_name'], o['kind']) for o in all_ops] == [('Milch', 'verbrauch'), ('Mehl', 'zugang'), ('Milch', 'zugang')]
    assert all(o['created_by_name'] == 'Anna' for o in all_ops)
    only = anna_client.get(f'{OPS}?produkt={milch["id"]}').data
    assert {o['product_name'] for o in only} == {'Milch'}
    assert anna_client.get(f'{OPS}?produkt=x').status_code == 400


def test_overview_query_count_does_not_grow_with_products(anna_client, household):
    for index in range(6):
        p = product(anna_client, f'Produkt {index}', 'stueck')
        add(anna_client, p['id'], '2', expiry_kind='mhd', expiry_date=iso(index))
        add(anna_client, p['id'], '1', expiry_kind='mhd', expiry_date=iso(index + 20))
    anna_client.get(BASE)
    with CaptureQueriesContext(connection) as queries:
        response = anna_client.get(BASE)
    assert response.status_code == 200 and len(response.data['products']) == 6
    assert len(queries) <= 9, [q['sql'] for q in queries]


def test_origin_reference_is_unique_for_later_shopping_import(anna, household):
    milch = PantryProduct.objects.create(household=household, name='Milch', unit='l')
    ref = str(uuid.uuid4())
    pantry.add_stock(milch, anna, amount='1', unit='l', location=None, expiry_kind='keine', expiry_date=None,
                     origin_type='einkauf', origin_ref=ref)
    with pytest.raises(IntegrityError):
        pantry.add_stock(milch, anna, amount='1', unit='l', location=None, expiry_kind='keine', expiry_date=None,
                         origin_type='einkauf', origin_ref=ref)
