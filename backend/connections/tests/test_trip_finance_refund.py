"""Travel TC1 (18.12.2026, docs/travel/TRAVEL_CONNECTION_ENGINE.md § 4): eine Reise-Erstattung wird in Finanzen eine
Erstattung (`REFUND`), nie eine Ausgabe. Behebt O12 (vorher legte der Endpunkt für eine Erstattung eine Ausgabe an)."""

from datetime import timedelta
from decimal import Decimal

import pytest
from django.contrib.auth import get_user_model
from django.utils import timezone
from rest_framework.test import APIClient

from connections.auto_links import linked_trip_spending_map
from connections.models import Connection, ObjectType, TripExpenseBooking
from finanzen.models import Category, Transaction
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
    sophie, max_, eve = _user('sophie'), _user('max'), _user('eve')
    start = timezone.localdate() - timedelta(days=10)
    trip = Trip.objects.create(owner=sophie, title='Lissabon', start_date=start, end_date=start + timedelta(days=4), currency='EUR')
    TripParticipant.objects.create(trip=trip, user=sophie, role=TripParticipant.Role.OWNER)
    TripParticipant.objects.create(trip=trip, user=max_, role=TripParticipant.Role.EDITOR)
    hotel = TripExpense.objects.create(trip=trip, title='Hotel', amount=Decimal('300.00'), currency='EUR', date=start, paid_by=sophie)
    refund = TripExpense.objects.create(trip=trip, title='Hotel: eine Nacht zurück', amount=Decimal('100.00'), currency='EUR',
                                        date=start + timedelta(days=2), paid_by=sophie, kind=TripExpense.Kind.REFUND, refund_of=hotel)
    loose = TripExpense.objects.create(trip=trip, title='Pfand zurück', amount=Decimal('10.00'), currency='EUR',
                                       date=start + timedelta(days=3), paid_by=sophie, kind=TripExpense.Kind.REFUND)
    return {'sophie': sophie, 'max': max_, 'eve': eve, 'trip': trip, 'hotel': hotel, 'refund': refund, 'loose': loose}


def test_refund_is_booked_as_refund_never_as_expense(w):
    client = _client(w['sophie'])
    state = client.get(_url(w['loose'])).json()
    assert state['kind'] == 'REFUND' and state['can_book'] and state['refund_of'] is None

    response = client.post(_url(w['loose']), {'amount': '10.00'}, format='json')
    assert response.status_code == 201, response.content
    tx = Transaction.objects.get(pk=response.json()['booking']['transaction']['id'])
    assert (tx.type, tx.source, tx.category.name, tx.refund_of_id, tx.amount) == ('REFUND', 'TRIP', 'Reisen', None, Decimal('10.00'))
    assert response.json()['booking']['transaction']['type'] == 'REFUND'
    assert not Transaction.objects.filter(owner=w['sophie'], type='EXPENSE').exists()
    assert Connection.objects.filter(source_type=ObjectType.TRIP, source_id=w['trip'].pk, target_id=tx.pk).exists()
    # idempotent: zweites Übernehmen → 409, keine zweite Buchung
    assert client.post(_url(w['loose']), {'amount': '10.00'}, format='json').status_code == 409
    assert Transaction.objects.filter(owner=w['sophie']).count() == 1


def test_refund_refers_to_booked_original_and_reduces_trip_spending(w):
    client = _client(w['sophie'])
    hotel_tx = client.post(_url(w['hotel']), {'amount': '300.00'}, format='json').json()['booking']['transaction']['id']
    Transaction.objects.filter(pk=hotel_tx).update(category=Category.objects.create(owner=w['sophie'], name='Urlaub'))

    state = client.get(_url(w['refund'])).json()
    assert state['refund_of']['id'] == hotel_tx
    response = client.post(_url(w['refund']), {'amount': '100.00'}, format='json')
    assert response.status_code == 201, response.content
    tx = Transaction.objects.get(pk=response.json()['booking']['transaction']['id'])
    assert (tx.type, tx.refund_of_id, tx.category.name) == ('REFUND', hotel_tx, 'Urlaub')  # Kategorie der Ausgabe
    assert linked_trip_spending_map(w['sophie'], [w['trip'].pk])[w['trip'].pk] == Decimal('200.00')


def test_refund_may_not_exceed_booked_original(w):
    client = _client(w['sophie'])
    client.post(_url(w['hotel']), {'amount': '80.00'}, format='json')  # Bank hat weniger abgebucht
    response = client.post(_url(w['refund']), {'amount': '100.00'}, format='json')
    assert response.status_code == 400
    assert 'noch 80,00 € möglich' in response.json()['detail']
    assert not Transaction.objects.filter(type='REFUND').exists()
    assert not TripExpenseBooking.objects.filter(expense_id=w['refund'].pk).exists()


def test_link_only_with_same_kind(w):
    client = _client(w['sophie'])
    day = w['loose'].date
    expense = Transaction.objects.create(owner=w['sophie'], type='EXPENSE', amount=Decimal('10.00'), datum=day, description='x')
    refund = Transaction.objects.create(owner=w['sophie'], type='REFUND', amount=Decimal('10.00'), datum=day, description='Pfand')

    # Vorschläge zeigen nur Erstattungen
    assert [s['id'] for s in client.get(_url(w['loose'])).json()['suggestions']] == [refund.pk]
    wrong = client.post(_url(w['loose']), {'transaction': expense.pk}, format='json')
    assert wrong.status_code == 400 and 'nur mit einer Erstattung' in wrong.json()['detail']
    assert client.post(_url(w['loose']), {'transaction': refund.pk}, format='json').status_code == 200  # verknüpft, nichts neu
    # umgekehrt: eine Ausgabe nicht mit einer Erstattung
    assert client.post(_url(w['hotel']), {'transaction': refund.pk}, format='json').status_code == 400
    other = Transaction.objects.create(owner=w['sophie'], type='REFUND', amount=Decimal('300.00'), datum=day)
    wrong = client.post(_url(w['hotel']), {'transaction': other.pk}, format='json')
    assert wrong.status_code == 400 and 'nur mit einer Ausgabe' in wrong.json()['detail']


def test_only_receiver_and_only_visible(w):
    max_client = _client(w['max'])
    assert max_client.get(_url(w['refund'])).json()['can_book'] is False
    response = max_client.post(_url(w['refund']), {'amount': '100.00'}, format='json')
    assert response.status_code == 403 and 'Erstattung bekommen' in response.json()['detail']
    assert _client(w['eve']).post(_url(w['refund']), {'amount': '100.00'}, format='json').status_code == 404
    assert not Transaction.objects.exists()


def test_undo_refund_soft_deletes_only_created_refund(w):
    client = _client(w['sophie'])
    tx_id = client.post(_url(w['loose']), {'amount': '10.00'}, format='json').json()['booking']['transaction']['id']
    assert client.delete(_url(w['loose'])).status_code == 204
    assert Transaction.all_objects.get(pk=tx_id).deleted_at is not None
    assert client.post(_url(w['loose']), {'amount': '10.00'}, format='json').status_code == 201


def test_trip_states_flag_refunds_bookable_for_receiver(w):
    states = _client(w['sophie']).get(f'/api/v1/connections/reisen/{w["trip"].pk}/finanzen/').json()['expenses']
    assert states[str(w['refund'].pk)]['can_book'] is True
