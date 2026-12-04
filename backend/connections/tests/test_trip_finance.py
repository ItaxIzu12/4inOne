"""Reiseausgabe in Finanzen übernehmen (Reisen V2 E11, D36): nur wer bezahlt hat, nur in die eigenen Finanzen, nie
doppelt, rückgängig ohne Waisen."""

from datetime import timedelta
from decimal import Decimal

import pytest
from django.contrib.auth import get_user_model
from django.utils import timezone
from rest_framework.test import APIClient

from connections.auto_links import linked_trip_spending_map
from connections.models import Connection, ObjectType, Origin, TripExpenseBooking
from core.models import ExchangeRate
from finanzen.models import Transaction
from reisen.models import Trip, TripExpense, TripParticipant

pytestmark = pytest.mark.django_db


def _user(name):
    return get_user_model().objects.create_user(username=f'{name}@example.com', email=f'{name}@example.com',
                                                password='irrelevant-1A', first_name=name.capitalize())


def _client(user):
    client = APIClient()
    client.force_authenticate(user)
    return client


def _url(expense):
    return f'/api/v1/connections/reisen/ausgaben/{expense.pk}/finanzen/'


@pytest.fixture
def w():
    anna, ben, eve = _user('anna'), _user('ben'), _user('eve')
    start = timezone.localdate() - timedelta(days=10)
    trip = Trip.objects.create(owner=anna, title='Lissabon', start_date=start, end_date=start + timedelta(days=4), currency='EUR')
    TripParticipant.objects.create(trip=trip, user=anna, role=TripParticipant.Role.OWNER)
    TripParticipant.objects.create(trip=trip, user=ben, role=TripParticipant.Role.VIEWER)
    dinner = TripExpense.objects.create(trip=trip, title='Abendessen', amount=Decimal('84.50'), currency='EUR', date=start,
                                        paid_by=anna)
    taxi = TripExpense.objects.create(trip=trip, title='Taxi', amount=Decimal('20.00'), currency='EUR', date=start, paid_by=ben)
    return {'anna': anna, 'ben': ben, 'eve': eve, 'trip': trip, 'dinner': dinner, 'taxi': taxi}


def test_payer_books_once_in_own_finances(w):
    client = _client(w['anna'])
    state = client.get(_url(w['dinner'])).json()
    assert state['can_book'] and state['amount_eur'] == '84.50' and state['amount_source'] == 'EUR'
    assert state['description'] == 'Lissabon: Abendessen'

    response = client.post(_url(w['dinner']), {'amount': '84.50', 'date': w['dinner'].date.isoformat()}, format='json')
    assert response.status_code == 201, response.content
    tx = Transaction.objects.get(pk=response.json()['booking']['transaction']['id'])
    assert (tx.owner, tx.amount, tx.source, tx.category.name, tx.currency) == (w['anna'], Decimal('84.50'), 'TRIP', 'Reisen', 'EUR')
    # zählt im Reisebudget in Finanzen – über die automatische Verbindung Reise → Buchung
    assert Connection.objects.filter(source_type=ObjectType.TRIP, source_id=w['trip'].pk, target_id=tx.pk, origin=Origin.AUTOMATED).exists()
    assert linked_trip_spending_map(w['anna'], [w['trip'].pk])[w['trip'].pk] == Decimal('84.50')

    # zweimal geht nicht
    again = client.post(_url(w['dinner']), {'amount': '84.50'}, format='json')
    assert again.status_code == 409
    assert Transaction.objects.filter(owner=w['anna'], source='TRIP').count() == 1


def test_only_the_payer_and_only_visible_expenses(w):
    # Ben darf die Reise sehen, aber Annas Abendessen nicht in seine Finanzen übernehmen
    assert _client(w['ben']).post(_url(w['dinner']), {'amount': '84.50'}, format='json').status_code == 403
    # Eve sieht die Reise nicht: 404 statt 403, nichts verrät, dass es sie gibt
    assert _client(w['eve']).get(_url(w['dinner'])).status_code == 404
    assert _client(w['eve']).get(f'/api/v1/connections/reisen/{w["trip"].pk}/finanzen/').status_code == 404
    # Ben übernimmt sein Taxi – obwohl er die Reise nur lesen darf
    assert _client(w['ben']).post(_url(w['taxi']), {'amount': '20.00'}, format='json').status_code == 201
    assert not Transaction.objects.filter(owner=w['anna']).exists()


def test_states_show_only_my_own_bookings(w):
    _client(w['anna']).post(_url(w['dinner']), {'amount': '84.50'}, format='json')
    mine = _client(w['anna']).get(f'/api/v1/connections/reisen/{w["trip"].pk}/finanzen/').json()['expenses']
    assert mine[str(w['dinner'].pk)]['booking']['transaction']['amount'] == '84.50'
    assert mine[str(w['taxi'].pk)] == {'can_book': False, 'booking': None}
    # Ben erfährt nicht, ob oder wie Anna gebucht hat
    bens = _client(w['ben']).get(f'/api/v1/connections/reisen/{w["trip"].pk}/finanzen/').json()['expenses']
    assert bens[str(w['dinner'].pk)] == {'can_book': False, 'booking': None}
    assert bens[str(w['taxi'].pk)] == {'can_book': True, 'booking': None}


def test_link_existing_transaction_instead_of_duplicate(w):
    manual = Transaction.objects.create(owner=w['anna'], created_by=w['anna'], type='EXPENSE', amount=Decimal('84.00'),
                                        datum=w['dinner'].date + timedelta(days=1), description='Restaurant')
    far = Transaction.objects.create(owner=w['anna'], created_by=w['anna'], type='EXPENSE', amount=Decimal('84.50'),
                                     datum=w['dinner'].date + timedelta(days=9), description='Anderes')
    foreign = Transaction.objects.create(owner=w['ben'], created_by=w['ben'], type='EXPENSE', amount=Decimal('84.50'),
                                         datum=w['dinner'].date, description='Bens')
    ids = [s['id'] for s in _client(w['anna']).get(_url(w['dinner'])).json()['suggestions']]
    assert ids == [manual.pk]  # nicht zu weit weg, nichts Fremdes
    assert far.pk not in ids and foreign.pk not in ids

    # fremde Buchung verknüpfen geht nicht
    assert _client(w['anna']).post(_url(w['dinner']), {'transaction': foreign.pk}, format='json').status_code == 404
    response = _client(w['anna']).post(_url(w['dinner']), {'transaction': manual.pk}, format='json')
    assert response.status_code == 200 and not response.json()['booking']['created_here']
    assert Transaction.objects.filter(owner=w['anna']).count() == 2  # nichts Neues angelegt
    # dieselbe Buchung gehört jetzt dieser Ausgabe – für eine zweite Ausgabe weder Vorschlag noch Verknüpfung
    second = TripExpense.objects.create(trip=w['trip'], title='Nachtisch', amount=Decimal('84.00'), currency='EUR',
                                        date=w['dinner'].date, paid_by=w['anna'])
    assert _client(w['anna']).get(_url(second)).json()['suggestions'] == []
    assert _client(w['anna']).post(_url(second), {'transaction': manual.pk}, format='json').status_code == 409

    # Rückgängig: die verknüpfte Buchung bleibt unverändert
    assert _client(w['anna']).delete(_url(w['dinner'])).status_code == 204
    manual.refresh_from_db()
    assert manual.deleted_at is None and not TripExpenseBooking.objects.exists()


def test_undo_soft_deletes_only_own_created_booking_and_allows_rebooking(w):
    client = _client(w['anna'])
    tx_id = client.post(_url(w['dinner']), {'amount': '84.50'}, format='json').json()['booking']['transaction']['id']
    assert client.delete(_url(w['dinner'])).status_code == 204
    assert Transaction.all_objects.get(pk=tx_id).deleted_at is not None
    assert not Connection.objects.filter(target_type=ObjectType.TRANSACTION, target_id=tx_id).exists()
    assert client.delete(_url(w['dinner'])).status_code == 404
    # Buchung in Finanzen gelöscht → Ausgabe gilt als nicht gebucht und lässt sich neu übernehmen
    new_id = client.post(_url(w['dinner']), {'amount': '84.50'}, format='json').json()['booking']['transaction']['id']
    Transaction.objects.get(pk=new_id).soft_delete()
    assert client.get(_url(w['dinner'])).json()['booking'] is None
    assert client.post(_url(w['dinner']), {'amount': '80.00'}, format='json').status_code == 201
    assert TripExpenseBooking.objects.filter(owner=w['anna']).count() == 1


def test_validation_and_cleanup(w):
    client = _client(w['anna'])
    for bad in ({'amount': '0'}, {'amount': '-5'}, {'amount': 'abc'}, {'amount': '1.234'}, {'amount': '1000000'},
                {'amount': '5', 'date': 'gestern'}, {'amount': '5', 'date': (timezone.localdate() + timedelta(days=400)).isoformat()}):
        assert client.post(_url(w['dinner']), bad, format='json').status_code == 400, bad
    assert not Transaction.objects.exists()

    client.post(_url(w['dinner']), {'amount': '84.50'}, format='json')
    w['dinner'].delete()  # Ausgabe weg → Zuordnung weg, die Buchung bleibt (das Geld ist ausgegeben)
    assert not TripExpenseBooking.objects.exists()
    assert Transaction.objects.filter(owner=w['anna'], source='TRIP').count() == 1


def test_foreign_currency_uses_snapshot_or_current_rate(w):
    trip = w['trip']
    snap = TripExpense.objects.create(trip=trip, title='Fado', amount=Decimal('100.00'), currency='USD', date=trip.start_date,
                                      paid_by=w['anna'], home_currency='EUR', amount_home=Decimal('92.10'))
    state = _client(w['anna']).get(_url(snap)).json()
    assert (state['amount_eur'], state['amount_source']) == ('92.10', 'SNAPSHOT')

    raw = TripExpense.objects.create(trip=trip, title='Souvenir', amount=Decimal('50.00'), currency='CHF', date=trip.start_date,
                                     paid_by=w['anna'])
    TripExpense.objects.filter(pk=raw.pk).update(amount_trip=None, amount_home=None, home_currency='')
    none = _client(w['anna']).get(_url(raw)).json()
    assert (none['amount_eur'], none['amount_source']) == (None, 'NONE')
    ExchangeRate.objects.create(currency='CHF', rate=Decimal('0.95'), rate_date=timezone.localdate())
    current = _client(w['anna']).get(_url(raw)).json()
    assert current['amount_source'] == 'CURRENT' and Decimal(current['amount_eur']) > 0
