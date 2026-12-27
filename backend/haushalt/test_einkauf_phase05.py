"""Home Phase 05 – Einkaufslisten, Vorlagen, Einkaufsabschluss, Historie, Offline-Sicherheit
(docs/home/HOME_SHOPPING_LISTS.md, HOME_SHOPPING_WORKFLOW.md, HOME_SHOPPING_OFFLINE_BEHAVIOR.md)."""

import uuid
from datetime import timedelta
from decimal import Decimal
from unittest import mock

import pytest
from django.db import connection
from django.test.utils import CaptureQueriesContext
from django.utils import timezone

from finanzen.models import Transaction
from haushalt import shopping
from haushalt.models import (
    HomeUnit, ShoppingItem, ShoppingList, ShoppingTemplate, ShoppingTrip, ShoppingTripItem,
)

pytestmark = pytest.mark.django_db

BASE = '/api/v1/haushalt/einkauf/'
LISTS = f'{BASE}listen/'
ITEMS = f'{BASE}eintraege/'
COMPLETE = f'{ITEMS}abschliessen/'
TEMPLATES = f'{BASE}vorlagen/'
TRIPS = f'{BASE}einkaeufe/'


def _list(client, name='Wocheneinkauf'):
    response = client.post(LISTS, {'name': name}, format='json')
    assert response.status_code == 201, response.data
    return response.data['id']


def _add(client, list_id, name, **extra):
    response = client.post(ITEMS, {'name': name, 'shopping_list': list_id, **extra}, format='json')
    assert response.status_code == 201, response.data
    return response.data


def _check(client, item_id, checked=True):
    response = client.patch(f'{ITEMS}{item_id}/', {'is_checked': checked}, format='json')
    assert response.status_code == 200, response.data
    return response.data


# ---------------------------------------------------------------------------
# Mehrere Listen, CRUD, Duplizieren
# ---------------------------------------------------------------------------


def test_several_lists_keep_their_items_apart(anna, client_for):
    client = client_for(anna)
    week, drug = _list(client, 'Woche'), _list(client, 'Drogerie')
    _add(client, week, 'Milch')
    _add(client, drug, 'Zahnpasta')
    week_items = [i['name'] for i in client.get(BASE, {'liste': week}).data['items']]
    drug_items = [i['name'] for i in client.get(BASE, {'liste': drug}).data['items']]
    assert week_items == ['Milch'] and drug_items == ['Zahnpasta']


def test_item_crud_with_notes_and_section(anna, client_for):
    client = client_for(anna)
    list_id = _list(client)
    item = _add(client, list_id, 'Äpfel', notes='Boskop', section='obst_gemuese')
    updated = client.patch(f'{ITEMS}{item["id"]}/', {'name': 'Birnen', 'notes': 'reif'}, format='json').data
    assert (updated['name'], updated['notes'], updated['section']) == ('Birnen', 'reif', 'obst_gemuese')
    assert client.delete(f'{ITEMS}{item["id"]}/').status_code == 204
    assert not ShoppingItem.objects.filter(pk=item['id']).exists()


def test_duplicate_copies_only_open_items_without_check_state(anna, client_for):
    client = client_for(anna)
    list_id = _list(client, 'Grillabend')
    _add(client, list_id, 'Würstchen', amount='2', unit='kg')
    done = _add(client, list_id, 'Kohle')
    _check(client, done['id'])
    response = client.post(f'{LISTS}{list_id}/duplizieren/')
    assert response.status_code == 201
    assert response.data['name'] == 'Grillabend (Kopie)'
    copy = ShoppingList.objects.get(pk=response.data['id'])
    items = list(copy.items.values('name', 'amount', 'unit', 'quantity', 'is_checked'))
    assert items == [{'name': 'Würstchen', 'amount': Decimal('2.000'), 'unit': 'kg', 'quantity': '2 kg', 'is_checked': False}]


def test_archived_list_can_be_restored(anna, client_for):
    client = client_for(anna)
    _list(client, 'Erste')
    second = _list(client, 'Zweite')
    assert client.patch(f'{LISTS}{second}/', {'archived': True}, format='json').status_code == 200
    assert second not in [entry['id'] for entry in client.get(LISTS).data]
    assert second in [entry['id'] for entry in client.get(LISTS, {'archiviert': '1'}).data]
    client.patch(f'{LISTS}{second}/', {'archived': False}, format='json')
    assert second in [entry['id'] for entry in client.get(LISTS).data]


# ---------------------------------------------------------------------------
# Mengen
# ---------------------------------------------------------------------------


def test_structured_quantity_builds_the_readable_text(anna, client_for):
    client = client_for(anna)
    list_id = _list(client)
    item = _add(client, list_id, 'Milch', amount='1.5', unit='l')
    assert (item['amount'], item['unit'], item['quantity']) == ('1.500', 'l', '1,5 l')
    # ohne Einheit: Stück
    item = _add(client, list_id, 'Eier', amount='10')
    assert (item['unit'], item['quantity']) == ('stueck', '10 Stk.')


def test_free_text_quantity_is_recognised_or_kept(anna, client_for):
    client = client_for(anna)
    list_id = _list(client)
    item = _add(client, list_id, 'Mehl', quantity='500 g')
    assert (item['amount'], item['unit'], item['quantity']) == ('500.000', 'g', '500 g')
    item = _add(client, list_id, 'Basilikum', quantity='eine Handvoll')
    assert (item['amount'], item['unit'], item['quantity']) == (None, '', 'eine Handvoll')


@pytest.mark.parametrize(
    ('payload', 'message'),
    [
        ({'amount': '0'}, 'größer als 0'),
        ({'amount': '-1', 'unit': 'kg'}, 'größer als 0'),
        ({'amount': '1.2345', 'unit': 'kg'}, 'drei Nachkommastellen'),
        ({'amount': '2000000', 'unit': 'g'}, 'zu groß'),
        ({'amount': '1.5', 'unit': 'stueck'}, 'ganze Stück'),
        ({'amount': '2', 'unit': 'fass'}, 'Einheit gibt es nicht'),
        ({'unit': 'kg'}, 'auch eine Menge'),
    ],
)
def test_quantity_validation(anna, client_for, payload, message):
    client = client_for(anna)
    list_id = _list(client)
    response = client.post(ITEMS, {'name': 'Test', 'shopping_list': list_id, **payload}, format='json')
    assert response.status_code == 400
    assert message in str(response.data)


def test_own_unit_of_the_household_is_accepted_but_not_a_foreign_one(anna, fremd, household, client_for):
    own = HomeUnit.objects.create(household=household, name='Kiste', symbol='Kiste', dimension='COUNT', factor=6)
    from core.models import HouseholdMembership

    foreign = HomeUnit.objects.create(household=HouseholdMembership.objects.get(user=fremd).household, name='Sack',
                                      symbol='Sack', dimension='COUNT', factor=1)
    client = client_for(anna)
    list_id = _list(client)
    assert _add(client, list_id, 'Wasser', amount='2', unit=f'u{own.pk}')['quantity'] == '2 Kiste'
    response = client.post(ITEMS, {'name': 'Kartoffeln', 'shopping_list': list_id, 'amount': '1',
                                   'unit': f'u{foreign.pk}'}, format='json')
    assert response.status_code == 400


# ---------------------------------------------------------------------------
# Abhaken, Undo – ohne Nebenwirkungen
# ---------------------------------------------------------------------------


def test_checking_and_undo_never_book_or_record_anything(anna, client_for):
    client = client_for(anna)
    list_id = _list(client)
    item = _add(client, list_id, 'Kaffee')
    assert _check(client, item['id'])['is_checked'] is True
    assert _check(client, item['id'], False)['is_checked'] is False
    _check(client, item['id'])
    assert ShoppingTrip.objects.count() == 0
    assert Transaction.objects.count() == 0
    assert ShoppingItem.objects.filter(pk=item['id'], is_checked=True).exists()


# ---------------------------------------------------------------------------
# Vorlagen
# ---------------------------------------------------------------------------


def test_template_from_list_and_apply_skips_items_already_open(anna, client_for):
    client = client_for(anna)
    source = _list(client, 'Woche')
    _add(client, source, 'Milch', amount='2', unit='l')
    _add(client, source, 'Brot')
    response = client.post(f'{TEMPLATES}aus-liste/', {'shopping_list': source, 'name': 'Basis'}, format='json')
    assert response.status_code == 201, response.data
    template_id = response.data['id']
    assert response.data['item_count'] == 2
    target = _list(client, 'Neu')
    _add(client, target, 'brot')  # schon offen – wird übersprungen
    applied = client.post(f'{TEMPLATES}{template_id}/anwenden/', {'shopping_list': target}, format='json').data
    assert (applied['added'], applied['skipped']) == (1, 1)
    names = sorted(ShoppingList.objects.get(pk=target).items.values_list('name', 'quantity'))
    assert names == [('Milch', '2 l'), ('brot', '')]
    # zweites Anwenden: nichts doppelt
    again = client.post(f'{TEMPLATES}{template_id}/anwenden/', {'shopping_list': target}, format='json').data
    assert (again['added'], again['skipped']) == (0, 2)


def test_template_crud_and_validation(anna, client_for):
    client = client_for(anna)
    created = client.post(TEMPLATES, {'name': 'Grillen', 'items': [
        {'name': 'Würstchen', 'amount': '1', 'unit': 'kg'}, {'name': 'Senf'},
    ]}, format='json')
    assert created.status_code == 201, created.data
    template_id = created.data['id']
    assert [i['quantity'] for i in created.data['items']] == ['1 kg', '']
    assert client.post(TEMPLATES, {'name': 'grillen'}, format='json').status_code == 400  # Name doppelt
    bad = client.post(TEMPLATES, {'name': 'X', 'items': [{'name': 'A', 'amount': '0'}]}, format='json')
    assert bad.status_code == 400
    renamed = client.patch(f'{TEMPLATES}{template_id}/', {'name': 'Grillabend', 'items': [{'name': 'Kohle'}]},
                           format='json')
    assert renamed.data['name'] == 'Grillabend' and [i['name'] for i in renamed.data['items']] == ['Kohle']
    assert client.delete(f'{TEMPLATES}{template_id}/').status_code == 204
    assert not ShoppingTemplate.objects.exists()


def test_template_from_empty_list_is_refused(anna, client_for):
    client = client_for(anna)
    list_id = _list(client)
    response = client.post(f'{TEMPLATES}aus-liste/', {'shopping_list': list_id, 'name': 'Leer'}, format='json')
    assert response.status_code == 400


# ---------------------------------------------------------------------------
# Einkaufsabschluss
# ---------------------------------------------------------------------------


def test_partial_checkout_keeps_not_bought_items_and_corrects_quantities(anna, client_for):
    client = client_for(anna)
    list_id = _list(client)
    milk = _add(client, list_id, 'Milch', amount='2', unit='l')
    bread = _add(client, list_id, 'Brot')
    cheese = _add(client, list_id, 'Käse')
    forgotten = _add(client, list_id, 'Butter')  # nicht abgehakt, aber doch gekauft
    for item in (milk, bread, cheese):
        _check(client, item['id'])
    yesterday = timezone.localdate() - timedelta(days=1)
    response = client.post(COMPLETE, {
        'shopping_list': list_id,
        'lines': [
            {'item_id': milk['id'], 'bought': True, 'amount': '3', 'unit': 'l'},
            {'item_id': bread['id'], 'bought': True},
            {'item_id': cheese['id'], 'bought': False},
            {'item_id': forgotten['id'], 'bought': True},
        ],
        'purchased_on': yesterday.isoformat(),
        'store': '  Markt am Eck ',
    }, format='json')
    assert response.status_code == 201, response.data
    trip = ShoppingTrip.objects.get()
    assert (trip.item_count, trip.store, trip.purchased_on, trip.list_name) == (3, 'Markt am Eck', yesterday, 'Wocheneinkauf')
    rows = list(trip.items.values_list('name', 'quantity', 'planned_quantity'))
    assert rows == [('Milch', '3 l', '2 l'), ('Brot', '', ''), ('Butter', '', '')]
    remaining = list(ShoppingList.objects.get(pk=list_id).items.values_list('name', 'is_checked'))
    assert remaining == [('Käse', False)]  # bleibt auf der Liste, wieder offen
    assert trip.amount is None and trip.transaction is None


def test_checkout_without_lines_takes_all_checked_items(anna, client_for):
    client = client_for(anna)
    list_id = _list(client)
    item = _add(client, list_id, 'Milch')
    _add(client, list_id, 'Brot')
    _check(client, item['id'])
    response = client.post(COMPLETE, {'shopping_list': list_id}, format='json')
    assert response.status_code == 201
    assert response.data['item_count'] == 1
    assert list(ShoppingList.objects.get(pk=list_id).items.values_list('name', flat=True)) == ['Brot']


def test_checkout_with_amount_books_one_expense_on_the_purchase_date(anna, client_for):
    client = client_for(anna)
    list_id = _list(client)
    _check(client, _add(client, list_id, 'Milch')['id'])
    day = timezone.localdate() - timedelta(days=3)
    response = client.post(COMPLETE, {'shopping_list': list_id, 'amount': '12.40', 'purchased_on': day.isoformat()},
                           format='json')
    assert response.status_code == 201
    transaction = Transaction.objects.get()
    assert (transaction.amount, transaction.datum, transaction.owner) == (Decimal('12.40'), day, anna)
    assert response.data['trip']['booked'] is True


def test_double_checkout_with_same_request_id_runs_once(anna, client_for):
    client = client_for(anna)
    list_id = _list(client)
    _check(client, _add(client, list_id, 'Milch')['id'])
    request_id = str(uuid.uuid4())
    payload = {'shopping_list': list_id, 'amount': '5', 'request_id': request_id}
    first = client.post(COMPLETE, payload, format='json')
    second = client.post(COMPLETE, payload, format='json')
    assert (first.status_code, second.status_code) == (201, 200)
    assert second.data['replayed'] is True and second.data['trip']['uid'] == first.data['trip']['uid']
    assert ShoppingTrip.objects.count() == 1 and Transaction.objects.count() == 1


def test_double_checkout_without_request_id_finds_nothing_left_to_complete(anna, client_for):
    client = client_for(anna)
    list_id = _list(client)
    _check(client, _add(client, list_id, 'Milch')['id'])
    assert client.post(COMPLETE, {'shopping_list': list_id}, format='json').status_code == 201
    second = client.post(COMPLETE, {'shopping_list': list_id}, format='json')
    assert second.status_code == 400 and ShoppingTrip.objects.count() == 1


def test_failed_booking_rolls_back_the_whole_checkout(anna, client_for):
    client = client_for(anna)
    list_id = _list(client)
    item = _add(client, list_id, 'Milch')
    _check(client, item['id'])
    with mock.patch('haushalt.shopping.finanzen.book_shopping_expense', side_effect=RuntimeError('kaputt')):
        response = client.post(COMPLETE, {'shopping_list': list_id, 'amount': '3'}, format='json')
    assert response.status_code == 500
    assert ShoppingTrip.objects.count() == 0 and ShoppingTripItem.objects.count() == 0
    assert ShoppingItem.objects.filter(pk=item['id'], is_checked=True).exists()


@pytest.mark.parametrize(
    ('extra', 'message'),
    [
        ({'purchased_on': (timezone.now() + timedelta(days=2)).date().isoformat()}, 'Zukunft'),
        ({'purchased_on': '2020-01-01'}, 'Jahr'),
        ({'store': 'x' * 81}, '80'),
        ({'amount': '0'}, 'größer als 0'),
    ],
)
def test_checkout_validation(anna, client_for, extra, message):
    client = client_for(anna)
    list_id = _list(client)
    _check(client, _add(client, list_id, 'Milch')['id'])
    response = client.post(COMPLETE, {'shopping_list': list_id, **extra}, format='json')
    assert response.status_code == 400 and message in str(response.data)


def test_checkout_rejects_items_of_another_list_and_duplicates(anna, client_for):
    client = client_for(anna)
    first, second = _list(client, 'A'), _list(client, 'B')
    item = _add(client, first, 'Milch')
    other = _add(client, second, 'Brot')
    wrong = client.post(COMPLETE, {'shopping_list': first, 'lines': [{'item_id': other['id']}]}, format='json')
    assert wrong.status_code == 400
    twice = client.post(COMPLETE, {'shopping_list': first, 'lines': [{'item_id': item['id']}, {'item_id': item['id']}]},
                        format='json')
    assert twice.status_code == 400
    nothing = client.post(COMPLETE, {'shopping_list': first, 'lines': [{'item_id': item['id'], 'bought': False}]},
                          format='json')
    assert nothing.status_code == 400 and ShoppingTrip.objects.count() == 0


def test_child_account_may_complete_but_not_book(kind, client_for):
    client = client_for(kind)
    list_id = _list(client)
    _check(client, _add(client, list_id, 'Milch')['id'])
    assert client.post(COMPLETE, {'shopping_list': list_id, 'amount': '3'}, format='json').status_code == 403
    assert client.post(COMPLETE, {'shopping_list': list_id}, format='json').status_code == 201


# ---------------------------------------------------------------------------
# Historie
# ---------------------------------------------------------------------------


def test_history_snapshot_survives_later_list_changes(anna, ben, client_for):
    client = client_for(anna)
    list_id = _list(client, 'Woche')
    item = _add(client, list_id, 'Milch', amount='1', unit='l')
    _check(client, item['id'])
    client.post(COMPLETE, {'shopping_list': list_id, 'store': 'Markt', 'amount': '2.50'}, format='json')
    # Liste umbenennen, gleichen Artikel neu eintragen und ändern, Liste schließlich löschen
    client.patch(f'{LISTS}{list_id}/', {'name': 'Umbenannt'}, format='json')
    again = _add(client, list_id, 'Milch', amount='5', unit='l')
    client.patch(f'{ITEMS}{again["id"]}/', {'name': 'Hafermilch'}, format='json')
    _list(client, 'Andere')
    client.delete(f'{LISTS}{list_id}/')
    trips = client.get(TRIPS).data
    assert len(trips) == 1
    trip = trips[0]
    assert (trip['list_name'], trip['list_id'], trip['store'], trip['amount']) == ('Woche', None, 'Markt', '2.50')
    assert [(i['name'], i['quantity']) for i in trip['items']] == [('Milch', '1 l')]
    assert trip['transaction_id'] is not None
    # Ben sieht den Einkauf, aber nicht die private Buchungs-ID von Anna
    ben_trip = client_for(ben).get(TRIPS).data[0]
    assert ben_trip['transaction_id'] is None and ben_trip['booked'] is True


def test_history_filter_by_list_and_detail(anna, client_for):
    client = client_for(anna)
    first, second = _list(client, 'A'), _list(client, 'B')
    for list_id, name in ((first, 'Milch'), (second, 'Brot')):
        _check(client, _add(client, list_id, name)['id'])
        client.post(COMPLETE, {'shopping_list': list_id}, format='json')
    only_b = client.get(TRIPS, {'liste': second}).data
    assert [t['items'][0]['name'] for t in only_b] == ['Brot']
    assert client.get(f'{TRIPS}{only_b[0]["id"]}/').data['list_name'] == 'B'
    assert client.post(TRIPS, {}, format='json').status_code == 405  # nur lesen


def test_history_list_needs_few_queries(anna, client_for):
    client = client_for(anna)
    list_id = _list(client)
    for round_ in range(5):
        for name in ('Milch', 'Brot', 'Käse'):
            _check(client, _add(client, list_id, f'{name} {round_}')['id'])
        client.post(COMPLETE, {'shopping_list': list_id}, format='json')
    with CaptureQueriesContext(connection) as queries:
        assert len(client.get(TRIPS).data) == 5
    assert len(queries) <= 8


def test_suggestions_from_own_history_recent_frequent_and_due_again(anna, household, client_for):
    client = client_for(anna)
    list_id = _list(client)
    today = timezone.localdate()
    # Milch alle 7 Tage gekauft, zuletzt vor 8 Tagen → wieder fällig; Brot nur einmal
    for days_ago in (29, 22, 15, 8):
        trip = ShoppingTrip.objects.create(household=household, item_count=1, purchased_on=today - timedelta(days=days_ago))
        ShoppingTripItem.objects.create(trip=trip, name='Milch', section='kuehlregal')
    trip = ShoppingTrip.objects.create(household=household, item_count=1, purchased_on=today - timedelta(days=1))
    ShoppingTripItem.objects.create(trip=trip, name='Brot', section='backwaren')
    data = client.get(BASE, {'liste': list_id}).data
    assert [r['name'] for r in data['recent']] == ['Brot', 'Milch']
    assert [f['name'] for f in data['frequent']] == ['Milch']
    due = data['due_again']
    assert [(d['name'], d['interval_days'], d['days_since']) for d in due] == [('Milch', 7, 8)]
    # steht Milch offen auf der Liste, wird sie nicht vorgeschlagen
    _add(client, list_id, 'milch')
    data = client.get(BASE, {'liste': list_id}).data
    assert 'Milch' not in [d['name'] for d in data['due_again'] + data['recent'] + data['frequent']]


def test_known_stores_are_offered_most_recent_first(anna, household):
    for store in ('Markt', 'Drogerie', 'markt', ''):
        ShoppingTrip.objects.create(household=household, item_count=1, store=store)
    assert shopping.known_stores(household) == ['markt', 'Drogerie']


# ---------------------------------------------------------------------------
# Offline: Geräte-ID gegen doppeltes Anlegen
# ---------------------------------------------------------------------------


def test_item_with_same_client_id_is_created_only_once(anna, client_for):
    client = client_for(anna)
    list_id = _list(client)
    client_id = str(uuid.uuid4())
    first = _add(client, list_id, 'Milch', client_id=client_id)
    _check(client, first['id'])  # inzwischen abgehakt – erneutes Senden darf es nicht verdoppeln
    second = _add(client, list_id, 'Milch', client_id=client_id)
    assert first['id'] == second['id']
    assert ShoppingItem.objects.filter(shopping_list_id=list_id).count() == 1


def test_simultaneous_retries_of_one_offline_item_return_the_same_entry(anna, client_for):
    """Zwei Übertragungen desselben Offline-Eintrags gleichzeitig: die zweite sah den ersten noch nicht und scheitert am
    eindeutigen Index – sie bekommt den vorhandenen Eintrag statt eines Serverfehlers (gefunden in CI am 14.12.2026)."""
    from django.db.models import QuerySet

    client = client_for(anna)
    list_id = _list(client)
    client_id = str(uuid.uuid4())
    first = _add(client, list_id, 'Milch', client_id=client_id)
    _check(client, first['id'])  # abgehakt: auch die Namensprüfung findet ihn nicht mehr
    real_first = QuerySet.first
    calls = {'n': 0}

    def first_as_if_not_yet_committed(qs):
        if 'client_id' in str(qs.query):
            calls['n'] += 1
            if calls['n'] == 1:
                return None
        return real_first(qs)

    with mock.patch.object(QuerySet, 'first', first_as_if_not_yet_committed):
        r = client.post(ITEMS, {'name': 'Milch', 'shopping_list': list_id, 'client_id': client_id}, format='json')
    assert r.status_code in (200, 201), r.data
    assert r.data['id'] == first['id']
    assert ShoppingItem.objects.filter(shopping_list_id=list_id).count() == 1


def test_client_id_cannot_be_changed_later(anna, client_for):
    client = client_for(anna)
    list_id = _list(client)
    item = _add(client, list_id, 'Milch')
    client.patch(f'{ITEMS}{item["id"]}/', {'client_id': str(uuid.uuid4())}, format='json')
    assert ShoppingItem.objects.get(pk=item['id']).client_id is None


# ---------------------------------------------------------------------------
# Unberechtigte Zugriffe
# ---------------------------------------------------------------------------


def test_foreign_household_cannot_touch_lists_templates_or_history(anna, fremd, client_for):
    client = client_for(anna)
    list_id = _list(client)
    item = _add(client, list_id, 'Milch')
    _check(client, item['id'])
    client.post(COMPLETE, {'shopping_list': list_id}, format='json')
    template = client.post(TEMPLATES, {'name': 'Basis', 'items': [{'name': 'Brot'}]}, format='json').data
    trip_id = ShoppingTrip.objects.get().pk

    other = client_for(fremd)
    assert other.post(f'{LISTS}{list_id}/duplizieren/').status_code == 404
    assert other.get(f'{TEMPLATES}{template["id"]}/').status_code == 404
    assert other.patch(f'{TEMPLATES}{template["id"]}/', {'name': 'gekapert'}, format='json').status_code == 404
    assert other.delete(f'{TEMPLATES}{template["id"]}/').status_code == 404
    assert other.delete(f'{TRIPS}{trip_id}/').status_code in (404, 405)
    assert other.post(f'{TEMPLATES}{template["id"]}/anwenden/', {}, format='json').status_code == 404
    assert other.get(f'{TRIPS}{trip_id}/').status_code == 404
    assert other.get(TRIPS).data == []
    assert other.post(f'{TEMPLATES}aus-liste/', {'shopping_list': list_id, 'name': 'X'}, format='json').status_code == 404
    own_list = other.get(BASE).data['list']['id']
    assert other.post(f'{TEMPLATES}{template["id"]}/anwenden/', {'shopping_list': own_list},
                      format='json').status_code == 404
    assert other.post(COMPLETE, {'shopping_list': list_id}, format='json').status_code == 400


def test_anonymous_gets_401(client):
    for url in (TEMPLATES, TRIPS):
        assert client.get(url).status_code == 401


def test_migration_backfills_existing_trips(household):
    from importlib import import_module

    from django.apps import apps as global_apps

    trip = ShoppingTrip.objects.create(household=household, item_count=2, item_names=['Milch', 'Brot'])
    ShoppingTrip.objects.filter(pk=trip.pk).update(purchased_on=None)
    import_module('haushalt.migrations.0016_einkauf_phase05').backfill_trips(global_apps, None)
    trip.refresh_from_db()
    assert trip.purchased_on == timezone.localdate(trip.completed_at)
    assert list(trip.items.values_list('name', flat=True)) == ['Milch', 'Brot']
