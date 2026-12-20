"""Travel TC2 (18.12.2026, docs/travel/TRAVEL_CONNECTION_ENGINE.md § 4): gebuchter Flug oder gebuchte Unterkunft mit
Preis, aber ohne Reiseausgabe → Vorschlag „als Ausgabe erfassen“. Erkennen → Erklären → Vorschlagen → die Person
entscheidet; nie doppelt, nur mit Schreibrecht, nie aus fremden „Nur ich“-Buchungen."""

from datetime import timedelta
from decimal import Decimal

import pytest
from django.contrib.auth import get_user_model
from django.utils import timezone
from rest_framework.test import APIClient

from connections import suggestions
from reisen.models import Trip, TripBooking, TripExpense, TripParticipant

pytestmark = pytest.mark.django_db

URL = '/api/v1/connections/suggestions/'


def _user(name):
    return get_user_model().objects.create_user(username=f'{name}@example.com', email=f'{name}@example.com',
                                                password='x', first_name=name.capitalize())


def _client(user):
    client = APIClient()
    client.force_authenticate(user)
    return client


@pytest.fixture
def w():
    sophie, max_, lena, eve = (_user(n) for n in ('sophie', 'max', 'lena', 'eve'))
    start = timezone.localdate() + timedelta(days=30)
    trip = Trip.objects.create(owner=sophie, title='Lissabon', destination='Lissabon', start_date=start,
                               end_date=start + timedelta(days=5), currency='EUR')
    TripParticipant.objects.create(trip=trip, user=sophie, role=TripParticipant.Role.OWNER)
    TripParticipant.objects.create(trip=trip, user=max_, role=TripParticipant.Role.EDITOR)
    TripParticipant.objects.create(trip=trip, user=lena, role=TripParticipant.Role.VIEWER)

    def booking(**extra):
        data = {'trip': trip, 'kind': TripBooking.Kind.FLIGHT, 'status': TripBooking.Status.BOOKED, 'title': '',
                'from_place': 'DUS', 'to_place': 'LIS', 'start_date': start,
                'starts_at': timezone.now() + timedelta(days=30), 'cost_amount': Decimal('240.00'),
                'cost_currency': 'EUR', 'created_by': sophie}
        data.update(extra)
        return TripBooking.objects.create(**data)

    flight = booking()
    hotel = booking(kind=TripBooking.Kind.STAY, title='Hotel Alfama', from_place='', to_place='',
                    end_date=start + timedelta(days=5), cost_amount=Decimal('1200.50'), status=TripBooking.Status.CONFIRMED)
    return {'sophie': sophie, 'max': max_, 'lena': lena, 'eve': eve, 'trip': trip, 'flight': flight, 'hotel': hotel,
            'booking': booking}


def _costs(client, trip):
    response = client.get(URL, {'trip': trip.pk})
    assert response.status_code == 200, response.data
    return {s['key']: s for s in response.data if s['kind'] == 'TRIP_BOOKING_COST'}


def test_detects_and_explains_booked_flight_and_stay(w):
    found = _costs(_client(w['sophie']), w['trip'])
    flight = found[f'trip:{w["trip"].pk}:bookingcost:{w["flight"].pk}']
    assert flight['title'] == '„DUS → LIS“ als Ausgabe erfassen'  # wie bookingTitle im Frontend
    assert 'kostet 240,00 EUR' in flight['reason'] and 'noch nicht in den Reiseausgaben' in flight['reason']
    assert [a['action'] for a in flight['actions']] == ['create_expense', 'open_budget']
    hotel = found[f'trip:{w["trip"].pk}:bookingcost:{w["hotel"].pk}']
    assert 'Die Unterkunft' in hotel['reason'] and '1.200,50 EUR' in hotel['reason']


def test_ignores_planned_cancelled_free_other_kinds_and_captured(w):
    b = w['booking']
    b(status=TripBooking.Status.PLANNED)
    b(status=TripBooking.Status.CANCELLED, cancellation_fee=Decimal('20.00'))
    b(cost_amount=None, cost_currency='')
    b(kind=TripBooking.Kind.TRAIN)
    TripExpense.objects.create(trip=w['trip'], title='Flug', amount=Decimal('240.00'), currency='EUR',
                               date=timezone.localdate(), booking=w['flight'], paid_by=w['sophie'])
    keys = set(_costs(_client(w['sophie']), w['trip']))
    assert keys == {f'trip:{w["trip"].pk}:bookingcost:{w["hotel"].pk}'}


def test_accept_creates_one_expense_paid_by_me_and_the_suggestion_disappears(w):
    client = _client(w['max'])
    key = f'trip:{w["trip"].pk}:bookingcost:{w["hotel"].pk}'
    response = client.post(URL + 'accept/', {'key': key, 'action': 'create_expense'}, format='json')
    assert response.status_code == 200, response.data
    expense = TripExpense.objects.get(pk=response.data['expense_id'])
    assert (expense.trip, expense.booking, expense.amount, expense.currency, expense.category, expense.paid_by, expense.kind) == (
        w['trip'], w['hotel'], Decimal('1200.50'), 'EUR', 'UNTERKUNFT', w['max'], 'EXPENSE')
    assert expense.date == timezone.localdate() and expense.title == 'Hotel Alfama'
    assert expense.amount_trip == Decimal('1200.50')  # Kurs-Schnappschuss wie beim Erfassen von Hand
    assert key not in _costs(client, w['trip'])
    # idempotent: zweites Annehmen findet keinen Vorschlag mehr, keine zweite Ausgabe
    assert client.post(URL + 'accept/', {'key': key, 'action': 'create_expense'}, format='json').status_code == 404
    assert TripExpense.objects.filter(booking=w['hotel']).count() == 1


def test_flight_category_is_flights(w):
    client = _client(w['sophie'])
    key = f'trip:{w["trip"].pk}:bookingcost:{w["flight"].pk}'
    expense_id = client.post(URL + 'accept/', {'key': key, 'action': 'create_expense'}, format='json').data['expense_id']
    assert TripExpense.objects.get(pk=expense_id).category == 'FLUEGE'


def test_viewers_and_strangers_get_nothing_and_cannot_accept(w):
    key = f'trip:{w["trip"].pk}:bookingcost:{w["flight"].pk}'
    assert _costs(_client(w['lena']), w['trip']) == {}
    assert _client(w['lena']).post(URL + 'accept/', {'key': key, 'action': 'create_expense'}, format='json').status_code == 404
    assert _client(w['eve']).get(URL, {'trip': w['trip'].pk}).status_code == 404
    assert _client(w['eve']).post(URL + 'accept/', {'key': key, 'action': 'create_expense'}, format='json').status_code == 404
    assert not TripExpense.objects.exists()


def test_private_booking_of_someone_else_stays_hidden(w):
    private = w['booking'](visibility=TripBooking.Visibility.PRIVATE, title='Lounge', kind=TripBooking.Kind.STAY)
    key = f'trip:{w["trip"].pk}:bookingcost:{private.pk}'
    assert key in _costs(_client(w['sophie']), w['trip'])
    assert key not in _costs(_client(w['max']), w['trip'])
    assert _client(w['max']).post(URL + 'accept/', {'key': key, 'action': 'create_expense'}, format='json').status_code == 404


def test_navigate_action_is_not_saved_and_dismiss_is_remembered(w):
    client = _client(w['sophie'])
    key = f'trip:{w["trip"].pk}:bookingcost:{w["flight"].pk}'
    assert client.post(URL + 'accept/', {'key': key, 'action': 'open_budget'}, format='json').status_code == 400
    assert client.post(URL + 'dismiss/', {'key': key}, format='json').status_code == 204
    assert key not in _costs(client, w['trip'])
    assert key in _costs(_client(w['max']), w['trip'])  # Ablehnen gilt nur für mich


def test_cancelled_or_finished_trip_suggests_nothing(w):
    Trip.objects.filter(pk=w['trip'].pk).update(status='CANCELLED')
    assert _costs(_client(w['sophie']), w['trip']) == {}


def test_two_accepts_in_a_row_never_create_two_expenses(w):
    key = f'trip:{w["trip"].pk}:bookingcost:{w["flight"].pk}'
    suggestion = suggestions._current(w['sophie'], key)
    suggestions.accept(w['sophie'], key, 'create_expense')
    with pytest.raises(suggestions.SuggestionError, match='schon als Ausgabe erfasst'):
        suggestions._create_expense(w['max'], suggestion)  # veralteter Vorschlag eines anderen
    assert TripExpense.objects.filter(booking=w['flight']).count() == 1
