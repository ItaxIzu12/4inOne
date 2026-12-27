"""Home Phase 08 – Lumiknot Home in der Connection Engine (docs/home/HOME_INTEGRATION_TESTS.md).

Echte bereichsübergreifende Integrationstests über die API mit persistenten Daten: jede der sechs Verbindungen,
dazu mehrfach ausgelöste Ereignisse, gleichzeitige Anfragen, fehlgeschlagene Zieloperationen, teilweise fehlgeschlagene
Übernahmen, Änderungen verknüpfter Datensätze, Stornierung/Löschung, fremde Zugriffe, doppelte Finanzbuchungen,
abgeschaltete Automatik und Zyklen."""

import threading
import uuid
from datetime import timedelta
from decimal import Decimal
from unittest import mock

import pytest
from django.contrib.auth import get_user_model
from django.db import connection
from django.utils import timezone
from rest_framework.test import APIClient

from connections.models import (
    AssetPurchaseBooking, Connection, HomeLinkEvent, MaintenanceEventLink, ObjectType, TripHomeTask,
)
from core.models import Household, HouseholdMembership
from finanzen.models import Category, Transaction
from haushalt import pantry, stammdaten
from haushalt.models import (
    FolderEntry, MaintenancePlan, PantryBatch, PantryProduct, ShoppingItem, ShoppingList, ShoppingTrip, StockOperation,
    StorageLocation, Task,
)
from organisation.models import PersonalEvent
from reisen.models import Trip, TripParticipant

pytestmark = pytest.mark.django_db

HH = '/api/v1/haushalt/'
HOME = '/api/v1/connections/home/'
CONNECTIONS = '/api/v1/connections/'


def today():
    return timezone.localdate()


def iso(days: int) -> str:
    return (today() + timedelta(days=days)).isoformat()


def _user(name):
    return get_user_model().objects.create_user(username=f'{name}@example.com', email=f'{name}@example.com',
                                                password='irrelevant-1A', first_name=name.capitalize())


def _client(user):
    client = APIClient()
    client.force_authenticate(user)
    return client


@pytest.fixture
def w():
    anna, ben, kim, fremd = _user('anna'), _user('ben'), _user('kim'), _user('fremd')
    home = Household.objects.create(name='Zuhause')
    HouseholdMembership.objects.create(user=anna, household=home, role=HouseholdMembership.Role.ADMIN)
    HouseholdMembership.objects.create(user=ben, household=home)
    HouseholdMembership.objects.create(user=kim, household=home, role=HouseholdMembership.Role.CHILD_ACCOUNT)
    other = Household.objects.create(name='Anderswo')
    HouseholdMembership.objects.create(user=fremd, household=other, role=HouseholdMembership.Role.ADMIN)
    stammdaten.ensure_pantry_defaults(home)
    return {'anna': anna, 'ben': ben, 'kim': kim, 'fremd': fremd, 'home': home, 'other': other}


# --------------------------------------------------------------------------- Hilfen


def shop(user, names=('Milch', 'Brot'), amount=None, **extra):
    """Artikel auf die Standardliste, abhaken, Einkauf abschließen – wie in der App."""
    client = _client(user)
    ids = []
    for name in names:
        r = client.post(f'{HH}einkauf/eintraege/', {'name': name, **extra}, format='json')
        assert r.status_code == 201, r.data
        ids.append(r.data['id'])
    body = {'lines': [{'item_id': i, 'bought': True} for i in ids], 'request_id': str(uuid.uuid4())}
    if amount is not None:
        body['amount'] = amount
    r = client.post(f'{HH}einkauf/eintraege/abschliessen/', body, format='json')
    assert r.status_code == 201, r.data
    return ShoppingTrip.objects.order_by('-id').first()


def device(user, name='Waschmaschine', **extra):
    r = _client(user).post(f'{HH}ordner/', {'kind': 'geraet', 'name': name, **extra}, format='json')
    assert r.status_code == 201, r.data
    return r.data


def plan(user, entry_id, **extra):
    body = {'entry_id': entry_id, 'title': 'Flusensieb reinigen', 'mode': 'erledigung', 'interval_months': 3,
            'next_due': iso(10), **extra}
    r = _client(user).post(f'{HH}inventar/wartungen/', body, format='json')
    assert r.status_code == 201, r.data
    return r.data


def product(user, name='Milch', unit='l', min_stock='1'):
    r = _client(user).post(f'{HH}vorraete/produkte/', {'name': name, 'unit': unit, 'min_stock': min_stock}, format='json')
    assert r.status_code == 201, r.data
    return r.data


def stock(user, product_id, amount, unit='l'):
    r = _client(user).post(f'{HH}vorraete/produkte/{product_id}/zugang/', {'amount': amount, 'unit': unit}, format='json')
    assert r.status_code == 201, r.data


def consume(user, product_id, amount, unit='l'):
    return _client(user).post(f'{HH}vorraete/produkte/{product_id}/entnehmen/', {'amount': amount, 'unit': unit}, format='json')


def trip(owner, start=10, days=5, **extra):
    return Trip.objects.create(owner=owner, title='Lissabon', destination='Lissabon', start_date=today() + timedelta(days=start),
                               end_date=today() + timedelta(days=start + days - 1), **extra)


def events(kind, source_id):
    return list(HomeLinkEvent.objects.filter(kind=kind, source_id=source_id).order_by('id').values_list('action', flat=True))


# =========================================================================== 1. Einkauf → Finanzen


def test_shopping_without_amount_can_be_booked_later_once(w):
    trip_ = shop(w['anna'], names=('Milch', 'Brot'))
    url = f'{HOME}einkaeufe/{trip_.pk}/finanzen/'
    state = _client(w['anna']).get(url).data
    assert state['can_book'] and state['booking'] is None
    assert state['defaults']['description'].startswith('Einkauf: Milch, Brot')
    created = _client(w['anna']).post(url, {'amount': '23,45', 'date': iso(0), 'category_name': 'Lebensmittel'}, format='json')
    assert created.status_code == 201, created.data
    booking = created.data['booking']
    assert booking['transaction']['amount'] == '23.45' and booking['created_here'] and booking['linked_at']
    tx = Transaction.objects.get(pk=booking['transaction']['id'])
    assert (tx.owner, tx.source, tx.category.name) == (w['anna'], 'SHOPPING', 'Lebensmittel')
    trip_.refresh_from_db()
    assert trip_.transaction_id == tx.pk
    # zweimal ausgelöst → keine zweite Buchung
    again = _client(w['anna']).post(url, {'amount': '23,45'}, format='json')
    assert again.status_code == 409 and again.data['code'] == 'already_booked'
    assert Transaction.objects.filter(owner=w['anna'], source='SHOPPING').count() == 1
    assert events('SHOPPING_FINANCE', trip_.pk) == ['CREATE']


def test_trip_booked_at_completion_is_never_booked_again(w):
    trip_ = shop(w['anna'], amount='12.00')
    state = _client(w['anna']).get(f'{HOME}einkaeufe/{trip_.pk}/finanzen/').data
    assert state['booking']['transaction']['amount'] == '12.00' and state['booking']['linked_at']
    r = _client(w['anna']).post(f'{HOME}einkaeufe/{trip_.pk}/finanzen/', {'amount': '12.00'}, format='json')
    assert r.status_code == 409
    assert Transaction.objects.filter(owner=w['anna']).count() == 1


def test_only_the_buyer_books_and_other_members_learn_nothing(w):
    trip_ = shop(w['anna'], amount='9.99')
    ben = _client(w['ben']).get(f'{HOME}einkaeufe/{trip_.pk}/finanzen/').data
    assert ben['can_book'] is False and ben['booking'] is None and ben['history'] == []
    assert _client(w['ben']).post(f'{HOME}einkaeufe/{trip_.pk}/finanzen/', {'amount': '1'}, format='json').status_code == 403
    assert _client(w['kim']).post(f'{HOME}einkaeufe/{trip_.pk}/finanzen/', {'amount': '1'}, format='json').status_code == 403
    assert _client(w['fremd']).get(f'{HOME}einkaeufe/{trip_.pk}/finanzen/').status_code == 404
    assert _client(w['fremd']).post(f'{HOME}einkaeufe/{trip_.pk}/finanzen/', {'amount': '1'}, format='json').status_code == 404


def test_link_existing_expense_and_a_transaction_belongs_to_one_shopping_only(w):
    first, second = shop(w['anna'], names=('Äpfel',)), shop(w['anna'], names=('Birnen',))
    tx = Transaction.objects.create(owner=w['anna'], created_by=w['anna'], type='EXPENSE', amount=Decimal('7.50'),
                                    datum=today(), description='Markt')
    linked = _client(w['anna']).post(f'{HOME}einkaeufe/{first.pk}/finanzen/', {'transaction': tx.pk}, format='json')
    assert linked.status_code == 200 and linked.data['booking']['created_here'] is False
    taken = _client(w['anna']).post(f'{HOME}einkaeufe/{second.pk}/finanzen/', {'transaction': tx.pk}, format='json')
    assert taken.status_code == 409 and taken.data['code'] == 'transaction_taken'
    foreign = Transaction.objects.create(owner=w['ben'], created_by=w['ben'], type='EXPENSE', amount=Decimal('1'), datum=today())
    assert _client(w['anna']).post(f'{HOME}einkaeufe/{second.pk}/finanzen/', {'transaction': foreign.pk}, format='json').status_code == 404
    # Trennen einer nur verknüpften Buchung lässt sie stehen
    _client(w['anna']).delete(f'{HOME}einkaeufe/{first.pk}/finanzen/')
    assert Transaction.objects.filter(pk=tx.pk).exists()
    assert events('SHOPPING_FINANCE', first.pk) == ['LINK', 'UNLINK']


def test_unbook_soft_deletes_only_what_was_created_here_and_deleted_booking_can_be_redone(w):
    trip_ = shop(w['anna'])
    url = f'{HOME}einkaeufe/{trip_.pk}/finanzen/'
    tx_id = _client(w['anna']).post(url, {'amount': '5'}, format='json').data['booking']['transaction']['id']
    assert _client(w['anna']).delete(url).status_code == 200
    assert not Transaction.objects.filter(pk=tx_id).exists() and Transaction.all_objects.filter(pk=tx_id).exists()
    again = _client(w['anna']).post(url, {'amount': '6'}, format='json')
    assert again.status_code == 201
    # in Finanzen gelöscht → gilt als nicht gebucht, neu buchen geht
    Transaction.objects.get(pk=again.data['booking']['transaction']['id']).soft_delete()
    assert _client(w['anna']).get(url).data['booking'] is None
    assert _client(w['anna']).post(url, {'amount': '6'}, format='json').status_code == 201


def test_failed_finance_booking_leaves_nothing_behind(w):
    trip_ = shop(w['anna'])
    url = f'{HOME}einkaeufe/{trip_.pk}/finanzen/'
    assert _client(w['anna']).post(url, {'amount': '-3'}, format='json').status_code == 400
    assert _client(w['anna']).post(url, {'amount': '5', 'date': iso(800)}, format='json').status_code == 400
    client = _client(w['anna'])
    client.raise_request_exception = False
    with mock.patch('connections.home_finance.log', side_effect=RuntimeError('Ziel kaputt')):
        assert client.post(url, {'amount': '5'}, format='json').status_code == 500
    trip_.refresh_from_db()
    assert trip_.transaction_id is None and not Transaction.all_objects.filter(owner=w['anna']).exists()


def test_foreign_category_is_not_usable(w):
    trip_ = shop(w['anna'])
    bens = Category.objects.create(owner=w['ben'], name='Geheim')
    r = _client(w['anna']).post(f'{HOME}einkaeufe/{trip_.pk}/finanzen/', {'amount': '5', 'category': bens.pk}, format='json')
    assert r.status_code == 404


@pytest.mark.django_db(transaction=True)
def test_simultaneous_shopping_bookings_create_exactly_one_transaction(w):
    trip_ = shop(w['anna'])
    barrier, codes = threading.Barrier(2), []

    def worker():
        try:
            barrier.wait()
            codes.append(_client(w['anna']).post(f'{HOME}einkaeufe/{trip_.pk}/finanzen/', {'amount': '5'}, format='json').status_code)
        finally:
            connection.close()

    threads = [threading.Thread(target=worker) for _ in range(2)]
    for t in threads:
        t.start()
    for t in threads:
        t.join()
    assert sorted(codes) == [201, 409]
    assert Transaction.objects.filter(owner=w['anna'], source='SHOPPING').count() == 1


# =========================================================================== 2. Einkauf → Vorräte


def test_take_over_purchase_into_pantry_once_with_location_and_expiry(w):
    milch = product(w['anna'])
    trip_ = shop(w['anna'], names=('Milch',))
    url = f'{HH}einkauf/einkaeufe/{trip_.pk}/vorraete/'
    state = _client(w['anna']).get(url).data
    row = state['items'][0]
    assert row['taken'] is None and row['suggestion']['product'] == milch['id']
    location = StorageLocation.objects.filter(household=w['home']).first()
    body = {'lines': [{'item': row['item'], 'product': milch['id'], 'amount': '2', 'unit': 'l', 'location': location.pk,
                       'expiry_kind': 'mhd', 'expiry_date': iso(9)}]}
    r = _client(w['anna']).post(url, body, format='json')
    assert r.status_code == 201 and r.data['results'][0]['status'] == 'added', r.data
    batch = PantryBatch.objects.get(product_id=milch['id'])
    assert (batch.quantity, batch.location_id, batch.expiry_date) == (Decimal('2000'), location.pk, today() + timedelta(days=9))
    op = StockOperation.objects.get(product_id=milch['id'], kind='zugang')
    assert op.origin_type == 'einkauf' and op.origin_ref.startswith(str(trip_.items.get().uid))
    # mehrfach ausgelöst → nichts wird ein zweites Mal hinzugefügt
    again = _client(w['anna']).post(url, body, format='json')
    assert again.status_code == 200 and again.data['results'][0]['status'] == 'already'
    assert PantryBatch.objects.get(product_id=milch['id']).quantity == Decimal('2000')
    assert _client(w['anna']).get(url).data['items'][0]['taken']['product']['name'] == 'Milch'


def test_partial_take_over_reports_each_line(w):
    milch = product(w['anna'])
    archived = product(w['anna'], name='Brot', unit='stueck', min_stock='')
    PantryProduct.objects.filter(pk=archived['id']).update(archived_at=timezone.now())
    trip_ = shop(w['anna'], names=('Milch', 'Brot', 'Käse'))
    items = {i.name: i.pk for i in trip_.items.all()}
    body = {'lines': [
        {'item': items['Milch'], 'product': milch['id'], 'amount': '1', 'unit': 'l'},
        {'item': items['Brot'], 'product': archived['id'], 'amount': '1', 'unit': 'stueck'},
        {'item': items['Käse'], 'product': milch['id'], 'amount': '200', 'unit': 'g'},
    ]}
    r = _client(w['anna']).post(f'{HH}einkauf/einkaeufe/{trip_.pk}/vorraete/', body, format='json')
    assert r.status_code == 201
    status = {x['item']: x['status'] for x in r.data['results']}
    assert status == {items['Milch']: 'added', items['Brot']: 'failed', items['Käse']: 'failed'}
    errors = [x['error'] for x in r.data['results'] if x['status'] == 'failed']
    assert any('archiviert' in e for e in errors) and len(errors) == 2
    assert r.data['open'] == 2 and PantryBatch.objects.filter(product_id=milch['id']).count() == 1


def test_undo_take_over_allows_a_new_one_without_double_counting(w):
    milch = product(w['anna'])
    trip_ = shop(w['anna'], names=('Milch',))
    item = trip_.items.get()
    url = f'{HH}einkauf/einkaeufe/{trip_.pk}/vorraete/'
    line = {'lines': [{'item': item.pk, 'product': milch['id'], 'amount': '1', 'unit': 'l'}]}
    _client(w['anna']).post(url, line, format='json')
    assert _client(w['anna']).delete(f'{url}{item.pk}/').status_code == 200
    assert (pantry.with_totals(PantryProduct.objects.filter(pk=milch['id'])).get().stock or 0) == 0
    retake = _client(w['anna']).post(url, line, format='json')
    assert retake.data['results'][0]['status'] == 'added'
    assert pantry.with_totals(PantryProduct.objects.filter(pk=milch['id'])).get().stock == Decimal('1000')
    refs = list(StockOperation.objects.filter(kind='zugang', product_id=milch['id']).values_list('origin_ref', flat=True))
    assert sorted(refs) == sorted([str(item.uid), f'{item.uid}:2'])


def test_child_takes_over_into_existing_products_only(w):
    milch = product(w['anna'])
    trip_ = shop(w['anna'], names=('Milch', 'Saft'))
    items = {i.name: i.pk for i in trip_.items.all()}
    body = {'lines': [{'item': items['Milch'], 'product': milch['id'], 'amount': '1', 'unit': 'l'},
                      {'item': items['Saft'], 'new_product': 'Saft', 'amount': '1', 'unit': 'l'}]}
    r = _client(w['kim']).post(f'{HH}einkauf/einkaeufe/{trip_.pk}/vorraete/', body, format='json')
    assert [x['status'] for x in r.data['results']] == ['added', 'failed']
    assert not PantryProduct.objects.filter(name='Saft').exists()
    adult = _client(w['anna']).post(f'{HH}einkauf/einkaeufe/{trip_.pk}/vorraete/', {'lines': [body['lines'][1]]}, format='json')
    assert adult.data['results'][0]['status'] == 'added' and PantryProduct.objects.filter(name='Saft').exists()


def test_take_over_of_a_foreign_purchase_is_not_found(w):
    trip_ = shop(w['anna'], names=('Milch',))
    assert _client(w['fremd']).get(f'{HH}einkauf/einkaeufe/{trip_.pk}/vorraete/').status_code in (403, 404)
    r = _client(w['fremd']).post(f'{HH}einkauf/einkaeufe/{trip_.pk}/vorraete/', {'lines': []}, format='json')
    assert r.status_code in (403, 404)


@pytest.mark.django_db(transaction=True)
def test_simultaneous_take_over_adds_stock_once(w):
    milch = product(w['anna'])
    trip_ = shop(w['anna'], names=('Milch',))
    item = trip_.items.get()
    barrier, results = threading.Barrier(2), []

    def worker():
        try:
            barrier.wait()
            r = _client(w['anna']).post(f'{HH}einkauf/einkaeufe/{trip_.pk}/vorraete/',
                                        {'lines': [{'item': item.pk, 'product': milch['id'], 'amount': '1', 'unit': 'l'}]}, format='json')
            results.append(r.data['results'][0]['status'])
        finally:
            connection.close()

    threads = [threading.Thread(target=worker) for _ in range(2)]
    for t in threads:
        t.start()
    for t in threads:
        t.join()
    assert sorted(results) == ['added', 'already']
    assert pantry.with_totals(PantryProduct.objects.filter(pk=milch['id'])).get().stock == Decimal('1000')


# =========================================================================== 3. Niedriger Vorrat → Einkaufsliste


def test_low_stock_suggestions_add_once_and_never_raise_quantities(w):
    milch = product(w['anna'], min_stock='2')
    stock(w['anna'], milch['id'], '1')
    lst = ShoppingList.objects.filter(household=w['home']).first() or ShoppingList.objects.create(household=w['home'], name='Woche')
    data = _client(w['anna']).get(f'{HH}vorraete/einkaufsvorschlaege/').data
    row = next(s for s in data['suggestions'] if s['product'] == milch['id'])
    assert row['state'] == 'niedrig' and row['on_list'] is None
    r = _client(w['ben']).post(f'{HH}vorraete/einkaufsvorschlaege/', {'list': lst.pk, 'products': [milch['id'], milch['id']]}, format='json')
    assert r.status_code == 201 and [x['status'] for x in r.data['results']] == ['added']
    item = ShoppingItem.objects.get(pantry_product_id=milch['id'])
    assert (item.source, item.amount, item.unit) == ('vorrat', Decimal('2'), 'l')
    item.amount = Decimal('5')
    item.save()
    again = _client(w['anna']).post(f'{HH}vorraete/einkaufsvorschlaege/', {'list': lst.pk, 'products': [milch['id']]}, format='json')
    assert again.data['results'][0]['status'] == 'on_list'
    assert ShoppingItem.objects.filter(pantry_product_id=milch['id']).count() == 1
    assert ShoppingItem.objects.get(pantry_product_id=milch['id']).amount == Decimal('5')
    # gleicher Name ohne Verknüpfung zählt ebenfalls als offen
    brot = product(w['anna'], name='Brot', unit='stueck', min_stock='1')
    ShoppingItem.objects.create(shopping_list=lst, name='brot')
    assert _client(w['anna']).post(f'{HH}vorraete/einkaufsvorschlaege/', {'list': lst.pk, 'products': [brot['id']]},
                                   format='json').data['results'][0]['status'] == 'on_list'


def test_suggestions_skip_products_with_enough_stock_and_foreign_lists(w):
    milch = product(w['anna'], min_stock='1')
    stock(w['anna'], milch['id'], '3')
    lst = ShoppingList.objects.create(household=w['home'], name='Woche')
    r = _client(w['anna']).post(f'{HH}vorraete/einkaufsvorschlaege/', {'list': lst.pk, 'products': [milch['id']]}, format='json')
    assert r.data['results'][0]['status'] == 'not_low'
    foreign = ShoppingList.objects.create(household=w['other'], name='Fremd')
    assert _client(w['anna']).post(f'{HH}vorraete/einkaufsvorschlaege/', {'list': foreign.pk, 'products': [milch['id']]},
                                   format='json').status_code == 404
    assert _client(w['fremd']).post(f'{HH}vorraete/einkaufsvorschlaege/', {'list': foreign.pk, 'products': [milch['id']]},
                                    format='json').data['results'][0]['status'] == 'not_found'


def test_auto_list_adds_on_the_drop_below_minimum_only_once(w):
    milch = product(w['anna'], min_stock='1')
    stock(w['anna'], milch['id'], '3')
    lst = ShoppingList.objects.create(household=w['home'], name='Woche')
    assert _client(w['kim']).put(f'{HH}vorraete/einkaufsautomatik/', {'list': lst.pk}, format='json').status_code == 403
    assert _client(w['anna']).put(f'{HH}vorraete/einkaufsautomatik/', {'list': lst.pk}, format='json').data['list']['id'] == lst.pk
    assert consume(w['ben'], milch['id'], '1').status_code == 201  # 2 l – noch genug
    assert not ShoppingItem.objects.filter(pantry_product_id=milch['id']).exists()
    assert consume(w['kim'], milch['id'], '1').status_code == 201  # 1 l = Mindestbestand → niedrig
    auto = ShoppingItem.objects.get(pantry_product_id=milch['id'])
    assert (auto.shopping_list_id, auto.source, auto.added_by) == (lst.pk, 'vorrat_auto', w['kim'])
    assert consume(w['anna'], milch['id'], '1').status_code == 201  # leer – schon auf der Liste
    assert ShoppingItem.objects.filter(pantry_product_id=milch['id']).count() == 1
    # von Hand gelöscht, Bestand bleibt niedrig: kein erneutes Anlegen ohne neuen Übergang
    auto.delete()
    stock(w['anna'], milch['id'], '0.5')
    consume(w['anna'], milch['id'], '0.2')
    assert not ShoppingItem.objects.filter(pantry_product_id=milch['id']).exists()


def test_disabled_or_archived_auto_list_adds_nothing(w):
    milch = product(w['anna'], min_stock='1')
    stock(w['anna'], milch['id'], '2')
    consume(w['anna'], milch['id'], '1.5')
    assert not ShoppingItem.objects.exists()  # Standard: aus
    lst = ShoppingList.objects.create(household=w['home'], name='Woche')
    _client(w['anna']).put(f'{HH}vorraete/einkaufsautomatik/', {'list': lst.pk}, format='json')
    lst.archived = True
    lst.save()
    stock(w['anna'], milch['id'], '2')
    consume(w['anna'], milch['id'], '2')
    assert not ShoppingItem.objects.exists()
    assert _client(w['anna']).get(f'{HH}vorraete/einkaufsvorschlaege/').data['auto']['list'] is None


def test_failing_automation_never_undoes_the_consumption(w):
    milch = product(w['anna'], min_stock='1')
    stock(w['anna'], milch['id'], '2')
    lst = ShoppingList.objects.create(household=w['home'], name='Woche')
    _client(w['anna']).put(f'{HH}vorraete/einkaufsautomatik/', {'list': lst.pk}, format='json')
    with mock.patch('haushalt.pantry_shopping._create_entry', side_effect=RuntimeError('Liste kaputt')):
        assert consume(w['anna'], milch['id'], '1.5').status_code == 201
    assert pantry.with_totals(PantryProduct.objects.filter(pk=milch['id'])).get().stock == Decimal('500')
    assert not ShoppingItem.objects.exists()


def test_no_cycle_between_shopping_and_pantry(w):
    """Automatik → Liste → Einkauf → Übernahme → Bestand steigt: nichts davon löst den nächsten Schritt von selbst aus."""
    milch = product(w['anna'], min_stock='1')
    stock(w['anna'], milch['id'], '2')
    lst = ShoppingList.objects.create(household=w['home'], name='Woche')
    _client(w['anna']).put(f'{HH}vorraete/einkaufsautomatik/', {'list': lst.pk}, format='json')
    consume(w['anna'], milch['id'], '1.5')
    entry = ShoppingItem.objects.get(pantry_product_id=milch['id'])
    client = _client(w['anna'])
    r = client.post(f'{HH}einkauf/eintraege/abschliessen/', {'shopping_list': lst.pk, 'lines': [{'item_id': entry.pk, 'bought': True}]}, format='json')
    assert r.status_code == 201
    trip_ = ShoppingTrip.objects.latest('id')
    assert trip_.items.get().pantry_product_id == milch['id']
    assert StockOperation.objects.filter(product_id=milch['id'], kind='zugang').count() == 1  # nichts automatisch übernommen
    client.post(f'{HH}einkauf/einkaeufe/{trip_.pk}/vorraete/', {'lines': [{'item': trip_.items.get().pk, 'product': milch['id'], 'amount': '2', 'unit': 'l'}]}, format='json')
    assert not ShoppingItem.objects.filter(pantry_product_id=milch['id']).exists()  # Zugang legt nichts auf die Liste
    assert Transaction.objects.count() == 0  # und bucht nichts


# =========================================================================== 4. Anschaffung → Finanzen


def test_asset_booked_as_new_expense_with_connection_and_once(w):
    entry = device(w['anna'], purchase_price='649.00', purchase_currency='EUR', purchase_date=iso(-5))
    url = f'{HOME}inventar/{entry["id"]}/finanzen/'
    state = _client(w['anna']).get(url).data
    assert state['defaults']['amount'] == '649.00' and state['suggestions'] == []
    r = _client(w['anna']).post(url, {'amount': '649', 'date': iso(-5)}, format='json')
    assert r.status_code == 201, r.data
    tx = Transaction.objects.get(pk=r.data['booking']['transaction']['id'])
    assert (tx.source, tx.category.name) == ('ASSET', 'Haushalt')
    assert Connection.objects.filter(source_type='DEVICE', source_id=entry['id'], target_type='TRANSACTION', target_id=tx.pk).exists()
    assert _client(w['anna']).post(url, {'amount': '649', 'confirm_new': True}, format='json').status_code == 409
    assert Transaction.objects.filter(source='ASSET').count() == 1


def test_asset_already_paid_in_a_shopping_trip_is_not_booked_twice(w):
    shopping = shop(w['anna'], names=('Toaster', 'Milch'), amount='45.80')
    entry = device(w['anna'], name='Toaster', purchase_date=iso(0))
    url = f'{HOME}inventar/{entry["id"]}/finanzen/'
    state = _client(w['anna']).get(url).data
    assert [c['id'] for c in state['suggestions']] == [shopping.transaction_id]
    blocked = _client(w['anna']).post(url, {'amount': '39.99', 'date': iso(0)}, format='json')
    assert blocked.status_code == 409 and blocked.data['code'] == 'possible_duplicate'
    assert blocked.data['candidates'][0]['id'] == shopping.transaction_id
    assert Transaction.objects.count() == 1
    linked = _client(w['anna']).post(url, {'transaction': shopping.transaction_id}, format='json')
    assert linked.status_code == 200 and linked.data['booking']['created_here'] is False
    # ausdrücklich bestätigt wäre eine zweite Zahlung möglich – aber nicht, solange die Verknüpfung besteht
    assert _client(w['anna']).post(url, {'amount': '39.99', 'confirm_new': True}, format='json').status_code == 409
    assert Transaction.objects.count() == 1


def test_asset_confirmed_new_payment_and_unbook_keeps_linked_booking(w):
    other = Transaction.objects.create(owner=w['anna'], created_by=w['anna'], type='EXPENSE', amount=Decimal('100'), datum=today())
    entry = device(w['anna'], purchase_date=iso(0))
    url = f'{HOME}inventar/{entry["id"]}/finanzen/'
    assert _client(w['anna']).post(url, {'amount': '100'}, format='json').status_code == 409
    created = _client(w['anna']).post(url, {'amount': '100', 'confirm_new': True}, format='json')
    assert created.status_code == 201
    assert _client(w['anna']).delete(url).status_code == 200
    assert Transaction.objects.filter(pk=other.pk).exists()
    assert not Transaction.objects.filter(pk=created.data['booking']['transaction']['id']).exists()
    assert not Connection.objects.filter(source_type='DEVICE', source_id=entry['id']).exists()


def test_one_purchase_can_cover_two_items_and_unbooking_one_keeps_it(w):
    tx = Transaction.objects.create(owner=w['anna'], created_by=w['anna'], type='EXPENSE', amount=Decimal('80'), datum=today())
    tv, cable = device(w['anna'], name='Fernseher'), device(w['anna'], name='Kabel')
    for entry in (tv, cable):
        assert _client(w['anna']).post(f'{HOME}inventar/{entry["id"]}/finanzen/', {'transaction': tx.pk}, format='json').status_code == 200
    _client(w['anna']).delete(f'{HOME}inventar/{tv["id"]}/finanzen/')
    assert Transaction.objects.filter(pk=tx.pk).exists()


def test_asset_cost_stays_private_and_foreign_access_is_404(w):
    entry = device(w['anna'], purchase_price='300', purchase_currency='EUR')
    assert _client(w['ben']).get(f'{HOME}inventar/{entry["id"]}/finanzen/').data['defaults']['amount'] is None
    assert _client(w['kim']).get(f'{HOME}inventar/{entry["id"]}/finanzen/').status_code == 404
    assert _client(w['fremd']).post(f'{HOME}inventar/{entry["id"]}/finanzen/', {'amount': '1'}, format='json').status_code == 404


def test_deleted_item_or_transaction_removes_only_the_assignment(w):
    entry = device(w['anna'])
    r = _client(w['anna']).post(f'{HOME}inventar/{entry["id"]}/finanzen/', {'amount': '20', 'confirm_new': True}, format='json')
    tx_id = r.data['booking']['transaction']['id']
    FolderEntry.objects.filter(pk=entry['id']).delete()
    assert not AssetPurchaseBooking.objects.exists() and Transaction.objects.filter(pk=tx_id).exists()


# =========================================================================== 5. Wartung → Planner


def test_maintenance_event_is_created_once_and_follows_moves_completion_and_undo(w):
    entry = device(w['anna'])
    p = plan(w['anna'], entry['id'], next_due=iso(10))
    url = f'{HOME}wartungen/{p["id"]}/planner/'
    created = _client(w['anna']).post(url)
    assert created.status_code == 201
    event = PersonalEvent.objects.get(owner=w['anna'])
    assert event.all_day and event.start_date == today() + timedelta(days=10) and 'Waschmaschine' in event.title
    assert Connection.objects.filter(source_type='DEVICE', source_id=entry['id'], target_type='CALENDAR_EVENT', target_id=event.pk).exists()
    assert _client(w['anna']).post(url).status_code == 200 and PersonalEvent.objects.count() == 1
    # verschoben
    current = MaintenancePlan.objects.get(pk=p['id'])
    _client(w['anna']).patch(f'{HH}inventar/wartungen/{p["id"]}/', {'next_due': iso(20), 'version': current.version}, format='json')
    event.refresh_from_db()
    assert event.start_date == today() + timedelta(days=20)
    # erledigt → nächster Termin (alle 3 Monate ab heute)
    done = _client(w['anna']).post(f'{HH}inventar/wartungen/{p["id"]}/erledigt/', {'request_id': str(uuid.uuid4())}, format='json')
    assert done.status_code == 201
    event.refresh_from_db()
    assert event.start_date == MaintenancePlan.objects.get(pk=p['id']).next_due
    # Erledigung zurückgenommen → wieder der vorige Termin
    _client(w['anna']).delete(f'{HH}inventar/wartungsnachweise/{done.data["record"]["id"]}/')
    event.refresh_from_db()
    assert event.start_date == today() + timedelta(days=20)
    assert events('MAINTENANCE_PLANNER', p['id']) == ['CREATE', 'UPDATE', 'UPDATE', 'UPDATE']


def test_hand_moved_event_is_respected_and_can_be_aligned(w):
    entry = device(w['anna'])
    p = plan(w['anna'], entry['id'], next_due=iso(10))
    _client(w['anna']).post(f'{HOME}wartungen/{p["id"]}/planner/')
    event = PersonalEvent.objects.get(owner=w['anna'])
    event.start_date = today() + timedelta(days=12)
    event.save()
    state = _client(w['anna']).get(f'{HOME}inventar/{entry["id"]}/planner/').data['plans'][0]['link']
    assert state['status'] == 'DIVERGED' and state['can_align']
    current = MaintenancePlan.objects.get(pk=p['id'])
    _client(w['anna']).patch(f'{HH}inventar/wartungen/{p["id"]}/', {'next_due': iso(30), 'version': current.version}, format='json')
    event.refresh_from_db()
    assert event.start_date == today() + timedelta(days=12)
    assert MaintenanceEventLink.objects.get().status == 'DIVERGED'
    aligned = _client(w['anna']).patch(f'{HOME}wartungen/{p["id"]}/planner/', {'action': 'align'}, format='json')
    assert aligned.status_code == 200 and aligned.data['plans'][0]['link']['status'] == 'ACTIVE'
    event.refresh_from_db()
    assert event.start_date == today() + timedelta(days=30)


def test_once_done_archived_restored_and_deleted_event(w):
    entry = device(w['anna'])
    p = plan(w['anna'], entry['id'], mode='einmalig', interval_months=None, next_due=iso(5))
    _client(w['anna']).post(f'{HOME}wartungen/{p["id"]}/planner/')
    event = PersonalEvent.objects.get(owner=w['anna'])
    _client(w['anna']).post(f'{HH}inventar/wartungen/{p["id"]}/erledigt/', {'request_id': str(uuid.uuid4())}, format='json')
    assert MaintenanceEventLink.objects.get().status == 'DONE' and PersonalEvent.objects.filter(pk=event.pk).exists()
    # zweiter Plan: Gegenstand archiviert → Termin bleibt, Status archiviert; wiederhergestellt → nachgezogen
    p2 = plan(w['anna'], entry['id'], next_due=iso(15))
    _client(w['anna']).post(f'{HOME}wartungen/{p2["id"]}/planner/')
    _client(w['anna']).patch(f'{HH}ordner/{entry["id"]}/', {'archived': True}, format='json')
    link2 = MaintenanceEventLink.objects.get(plan_id=p2['id'])
    assert link2.status == 'SOURCE_ARCHIVED' and PersonalEvent.objects.filter(pk=link2.event_id).exists()
    _client(w['anna']).patch(f'{HH}ordner/{entry["id"]}/', {'archived': False}, format='json')
    assert MaintenanceEventLink.objects.get(plan_id=p2['id']).status == 'ACTIVE'
    # Termin im Planner gelöscht → Zustand, neu eintragen
    PersonalEvent.objects.filter(pk=link2.event_id).delete()
    link_state = _client(w['anna']).get(f'{HOME}inventar/{entry["id"]}/planner/').data['plans']
    row = next(r for r in link_state if r['plan'] == p2['id'])
    assert row['link']['status'] == 'EVENT_DELETED' and row['link']['can_recreate']
    assert _client(w['anna']).post(f'{HOME}wartungen/{p2["id"]}/planner/').status_code == 201
    assert MaintenanceEventLink.objects.get(plan_id=p2['id']).status == 'ACTIVE'


def test_unlink_keeps_event_unless_explicitly_deleted(w):
    entry = device(w['anna'])
    p = plan(w['anna'], entry['id'])
    _client(w['anna']).post(f'{HOME}wartungen/{p["id"]}/planner/')
    event_id = PersonalEvent.objects.get().pk
    _client(w['anna']).delete(f'{HOME}wartungen/{p["id"]}/planner/')
    assert PersonalEvent.objects.filter(pk=event_id).exists() and not MaintenanceEventLink.objects.exists()
    _client(w['anna']).post(f'{HOME}wartungen/{p["id"]}/planner/')
    _client(w['anna']).delete(f'{HOME}wartungen/{p["id"]}/planner/?termin_loeschen=1')
    assert PersonalEvent.objects.count() == 1  # nur der neue wurde gelöscht


def test_each_adult_has_an_own_event_and_strangers_none(w):
    entry = device(w['anna'])
    p = plan(w['anna'], entry['id'])
    _client(w['anna']).post(f'{HOME}wartungen/{p["id"]}/planner/')
    _client(w['ben']).post(f'{HOME}wartungen/{p["id"]}/planner/')
    assert set(PersonalEvent.objects.values_list('owner__first_name', flat=True)) == {'Anna', 'Ben'}
    assert _client(w['kim']).post(f'{HOME}wartungen/{p["id"]}/planner/').status_code == 404
    assert _client(w['fremd']).post(f'{HOME}wartungen/{p["id"]}/planner/').status_code == 404
    ben_view = _client(w['ben']).get(f'{HOME}inventar/{entry["id"]}/planner/').data['plans'][0]['link']
    assert ben_view['event']['id'] == PersonalEvent.objects.get(owner=w['ben']).pk


def test_failed_sync_is_marked_and_retry_aligns_without_second_event(w):
    entry = device(w['anna'])
    p = plan(w['anna'], entry['id'], next_due=iso(10))
    _client(w['anna']).post(f'{HOME}wartungen/{p["id"]}/planner/')
    current = MaintenancePlan.objects.get(pk=p['id'])
    with mock.patch('organisation.public.move_all_day_event', side_effect=RuntimeError('Planner kaputt')):
        r = _client(w['anna']).patch(f'{HH}inventar/wartungen/{p["id"]}/', {'next_due': iso(20), 'version': current.version}, format='json')
    assert r.status_code == 200 and MaintenancePlan.objects.get(pk=p['id']).next_due == today() + timedelta(days=20)
    assert MaintenanceEventLink.objects.get().status == 'FAILED'
    assert _client(w['anna']).post(f'{HOME}wartungen/{p["id"]}/planner/').status_code == 200
    assert PersonalEvent.objects.count() == 1 and PersonalEvent.objects.get().start_date == today() + timedelta(days=20)


def test_no_cycle_event_change_never_changes_the_maintenance(w):
    entry = device(w['anna'])
    p = plan(w['anna'], entry['id'], next_due=iso(10))
    _client(w['anna']).post(f'{HOME}wartungen/{p["id"]}/planner/')
    event = PersonalEvent.objects.get()
    r = _client(w['anna']).patch(f'/api/v1/organisation/events/{event.pk}/', {'start_date': iso(14), 'version': event.version}, format='json')
    assert r.status_code == 200, r.data
    assert PersonalEvent.objects.get().start_date == today() + timedelta(days=14)
    assert MaintenancePlan.objects.get(pk=p['id']).next_due == today() + timedelta(days=10)
    assert events('MAINTENANCE_PLANNER', p['id']) == ['CREATE']


# =========================================================================== 6. Reise → Haushaltsvorbereitung


def test_trip_preparation_creates_household_tasks_once(w):
    t = trip(w['anna'], start=10, days=5)
    url = f'{HOME}reisen/{t.pk}/vorbereitung/'
    state = _client(w['anna']).get(url).data
    assert state['available'] and [r['key'] for r in state['templates']] == ['muell', 'lebensmittel', 'waesche', 'pflanzen', 'fenster']
    assert next(r for r in state['templates'] if r['key'] == 'muell')['due'] == iso(9)
    r = _client(w['anna']).post(url, {'templates': [{'key': 'muell'}, {'key': 'pflanzen', 'title': 'Nachbarin fragen'}]}, format='json')
    assert r.status_code == 201 and [x['status'] for x in r.data['results']] == ['created', 'created']
    tasks = Task.objects.filter(household=w['home']).order_by('id')
    assert [(x.title, x.due_date) for x in tasks] == [('Müll entsorgen', today() + timedelta(days=9)),
                                                    ('Nachbarin fragen', today() + timedelta(days=6))]
    assert Connection.objects.filter(source_type='TRIP', source_id=t.pk, target_type='HOUSEHOLD_TASK').count() == 2
    again = _client(w['anna']).post(url, {'templates': [{'key': 'muell'}]}, format='json')
    assert again.status_code == 200 and again.data['results'][0]['status'] == 'exists'
    assert Task.objects.filter(household=w['home']).count() == 2
    # Ben sieht die Aufgaben im Haushalt
    assert {x['title'] for x in _client(w['ben']).get(f'{HH}aufgaben/').data} >= {'Müll entsorgen', 'Nachbarin fragen'}


def test_moved_trip_moves_untouched_open_tasks_only(w):
    t = trip(w['anna'], start=10)
    url = f'{HOME}reisen/{t.pk}/vorbereitung/'
    _client(w['anna']).post(url, {'templates': [{'key': 'muell'}, {'key': 'waesche'}, {'key': 'fenster'}]}, format='json')
    by_key = {r.template: Task.objects.get(pk=r.task_id) for r in TripHomeTask.objects.all()}
    by_key['waesche'].due_date = today() + timedelta(days=2)  # von Hand geändert
    by_key['waesche'].save()
    by_key['fenster'].is_done = True
    by_key['fenster'].save()
    t.start_date, t.end_date = today() + timedelta(days=20), today() + timedelta(days=24)
    t.save()
    assert Task.objects.get(pk=by_key['muell'].pk).due_date == today() + timedelta(days=19)
    assert Task.objects.get(pk=by_key['waesche'].pk).due_date == today() + timedelta(days=2)
    assert Task.objects.get(pk=by_key['fenster'].pk).due_date == today() + timedelta(days=10)
    # nochmal verschoben (mehrfaches Ereignis): kein Duplikat, nur nachgezogen
    t.start_date = today() + timedelta(days=21)
    t.save()
    t.save()
    assert Task.objects.filter(household=w['home']).count() == 3
    assert Task.objects.get(pk=by_key['muell'].pk).due_date == today() + timedelta(days=20)


def test_cancelled_trip_keeps_tasks_until_removed_explicitly(w):
    t = trip(w['anna'])
    url = f'{HOME}reisen/{t.pk}/vorbereitung/'
    _client(w['anna']).post(url, {'templates': [{'key': 'muell'}, {'key': 'pflanzen'}]}, format='json')
    t.status = Trip.Status.CANCELLED
    t.save()
    state = _client(w['anna']).get(url).data
    assert state['cancelled'] and state['open_tasks'] == 2 and not state['available']
    assert Task.objects.filter(household=w['home'], archived_at__isnull=True).count() == 2
    assert _client(w['anna']).post(url, {'templates': [{'key': 'waesche'}]}, format='json').status_code == 400
    removed = _client(w['anna']).delete(url)
    assert removed.status_code == 200 and removed.data['open_tasks'] == 0
    assert Task.objects.filter(household=w['home'], archived_at__isnull=False).count() == 2
    assert not TripHomeTask.objects.exists()


def test_deleted_trip_or_task_never_deletes_the_other(w):
    t = trip(w['anna'])
    _client(w['anna']).post(f'{HOME}reisen/{t.pk}/vorbereitung/', {'templates': [{'key': 'muell'}, {'key': 'waesche'}]}, format='json')
    first = TripHomeTask.objects.get(template='muell')
    Task.objects.filter(pk=first.task_id).delete()
    assert not TripHomeTask.objects.filter(template='muell').exists()
    again = _client(w['anna']).post(f'{HOME}reisen/{t.pk}/vorbereitung/', {'templates': [{'key': 'muell'}]}, format='json')
    assert again.data['results'][0]['status'] == 'created'
    t.delete()
    assert not TripHomeTask.objects.exists() and Task.objects.filter(household=w['home']).count() == 2


def test_trip_rights_household_and_child(w):
    t = trip(w['anna'])
    TripParticipant.objects.create(trip=t, user=w['ben'], role=TripParticipant.Role.VIEWER)
    assert _client(w['ben']).post(f'{HOME}reisen/{t.pk}/vorbereitung/', {'templates': [{'key': 'muell'}]}, format='json').status_code == 403
    assert _client(w['fremd']).get(f'{HOME}reisen/{t.pk}/vorbereitung/').status_code == 404
    loner = _user('lonely')
    own = trip(loner)
    state = _client(loner).get(f'{HOME}reisen/{own.pk}/vorbereitung/').data
    assert not state['available'] and 'keinem Haushalt' in state['problem']
    kids_trip = trip(w['kim'])
    assert _client(w['kim']).post(f'{HOME}reisen/{kids_trip.pk}/vorbereitung/', {'templates': [{'key': 'muell'}]}, format='json').status_code == 403
    past = trip(w['anna'], start=-1)
    assert _client(w['anna']).post(f'{HOME}reisen/{past.pk}/vorbereitung/', {'templates': [{'key': 'muell'}]}, format='json').status_code == 400
    assert _client(w['anna']).post(f'{HOME}reisen/{t.pk}/vorbereitung/', {'templates': [{'key': 'unbekannt'}]}, format='json').status_code == 400
    assert _client(w['anna']).post(f'{HOME}reisen/{t.pk}/vorbereitung/', {'templates': [{'key': 'muell', 'due_date': iso(-2)}]}, format='json').status_code == 400
    assert not Task.objects.exists()


@pytest.mark.django_db(transaction=True)
def test_simultaneous_preparation_requests_create_each_task_once(w):
    t = trip(w['anna'])
    barrier, codes = threading.Barrier(2), []

    def worker():
        try:
            barrier.wait()
            codes.append(_client(w['anna']).post(f'{HOME}reisen/{t.pk}/vorbereitung/', {'templates': [{'key': 'muell'}]}, format='json').status_code)
        finally:
            connection.close()

    threads = [threading.Thread(target=worker) for _ in range(2)]
    for th in threads:
        th.start()
    for th in threads:
        th.join()
    assert sorted(codes) == [200, 201]
    assert Task.objects.filter(household=w['home']).count() == 1


# =========================================================================== Interne Haushaltsverbindung


def test_consumption_updates_stock_directly_through_the_domain_service(w):
    milch = product(w['anna'], min_stock='')
    stock(w['anna'], milch['id'], '2')
    assert consume(w['anna'], milch['id'], '0.5').status_code == 201
    assert pantry.with_totals(PantryProduct.objects.filter(pk=milch['id'])).get().stock == Decimal('1500')
    assert not HomeLinkEvent.objects.exists()  # keine Ereignis-Infrastruktur für interne Bestandsvorgänge


def test_history_has_no_contents(w):
    trip_ = shop(w['anna'])
    _client(w['anna']).post(f'{HOME}einkaeufe/{trip_.pk}/finanzen/', {'amount': '5'}, format='json')
    event = HomeLinkEvent.objects.get()
    fields = {f.name for f in HomeLinkEvent._meta.get_fields()}
    assert fields == {'id', 'owner', 'kind', 'source_id', 'target_id', 'action', 'at'}
    assert event.kind == 'SHOPPING_FINANCE' and ObjectType.DEVICE  # nur Art, IDs, Aktion
