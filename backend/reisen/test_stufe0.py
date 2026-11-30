"""Reisen V2 Stufe 0 (30.11.2026): Korrekturen aus der Bestandsanalyse (docs/reisen/REISEN_CURRENT_STATE_AUDIT.md § 6)."""

from datetime import date, timedelta
from decimal import Decimal
from unittest import mock

import pytest
from django.contrib.auth import get_user_model
from django.core.cache import caches
from rest_framework.test import APIClient
from rest_framework.throttling import SimpleRateThrottle

from reisen import views
from reisen.models import PackingItem, Trip, TripExpense, TripParticipant

BASE = '/api/v1/reisen/'
pytestmark = pytest.mark.django_db


@pytest.fixture
def anna():
    return get_user_model().objects.create_user(username='anna', email='anna@example.com', password='test-secret-234')


@pytest.fixture
def ben():
    return get_user_model().objects.create_user(username='ben', email='ben@example.com', password='test-secret-234')


def api(user):
    client = APIClient(raise_request_exception=False)
    client.force_authenticate(user)
    return client


def trip_for(owner, **kwargs):
    today = date.today()
    trip = Trip.objects.create(owner=owner, title='Berlin', destination='Berlin', start_date=today + timedelta(days=5),
                               end_date=today + timedelta(days=7), **kwargs)
    TripParticipant.objects.create(trip=trip, user=owner, role=TripParticipant.Role.OWNER)
    return trip


# ------------------------------------------------------------------ R3: ungültiges ?trip= → wie unbekannte Reise
@pytest.mark.parametrize('path', ['tasks/', 'events/', 'packing-items/', 'expenses/', 'budget-categories/',
                                  'settlements/', 'participants/'])
@pytest.mark.parametrize('raw', ['abc', '-1', '1.5', '99999999999999', ''])
def test_invalid_trip_param_gives_empty_list_not_500(anna, path, raw):
    trip_for(anna)
    response = api(anna).get(f'{BASE}{path}?trip={raw}')
    assert response.status_code == 200
    assert response.json() == []


def test_valid_trip_param_still_filters(anna):
    trip = trip_for(anna)
    other = trip_for(anna)
    PackingItem.objects.create(trip=trip, title='Pass')
    PackingItem.objects.create(trip=other, title='Ladekabel')
    response = api(anna).get(f'{BASE}packing-items/?trip={trip.pk}')
    assert [item['title'] for item in response.json()] == ['Pass']


def test_reset_with_invalid_trip_param_is_404_not_500(anna):
    response = api(anna).post(f'{BASE}packing-items/zuruecksetzen/?trip=abc')
    assert response.status_code == 404


def test_trip_detail_with_invalid_pk_is_404(anna):
    assert api(anna).get(f'{BASE}trips/abc/').status_code == 404
    assert api(anna).get(f'{BASE}trips/abc/summary/').status_code == 404


# ------------------------------------------------------------------ R4: Nachrechnen nur dort, wo Summen gezeigt werden
def test_backfill_runs_only_for_listing_and_sum_views(anna):
    trip = trip_for(anna)
    client = api(anna)
    with mock.patch.object(views, 'backfill_pending', return_value=0) as backfill:
        client.get(f'{BASE}trips/overlaps/?start_date=2030-01-01&end_date=2030-01-02')
        client.patch(f'{BASE}trips/{trip.pk}/', {'notes': 'x'}, format='json')
        assert backfill.call_count == 0
        client.get(f'{BASE}trips/')
        client.get(f'{BASE}trips/{trip.pk}/summary/')
        assert backfill.call_count == 2


def test_backfill_for_one_trip_touches_only_that_trip(anna):
    trip = trip_for(anna)
    other = trip_for(anna)
    for t in (trip, other):
        # Kursausfall simulieren: kein Wert in Reisewährung
        TripExpense.objects.create(trip=t, title='Hotel', amount=Decimal('100'), currency='USD', date=date.today())
        TripExpense.objects.filter(trip=t).update(amount_trip=None)
    seen = []

    def spy(queryset):
        seen.append(set(queryset.values_list('trip_id', flat=True)))
        return 0

    with mock.patch.object(views, 'backfill_pending', side_effect=spy):
        api(anna).get(f'{BASE}trips/{trip.pk}/summary/')
    assert seen == [{trip.pk}]


def test_backfill_still_fills_pending_expense_in_summary(anna):
    trip = trip_for(anna, currency='EUR')
    TripExpense.objects.create(trip=trip, title='Bahn', amount=Decimal('50'), currency='EUR', date=date.today())
    TripExpense.objects.filter(trip=trip).update(amount_trip=None, rate_to_trip=None)
    response = api(anna).get(f'{BASE}trips/{trip.pk}/summary/')
    assert response.status_code == 200
    assert response.json()['budget_spent'] == '50.00'


# ------------------------------------------------------------------ R5: Schreib-Throttle und Obergrenzen
def test_write_throttle_limits_writes_but_not_reads(anna):
    caches['throttle'].clear()
    rates = {**SimpleRateThrottle.THROTTLE_RATES, 'reisen_write': '3/min'}
    with mock.patch.object(SimpleRateThrottle, 'THROTTLE_RATES', rates):
        trip = trip_for(anna)
        client = api(anna)
        codes = [client.post(f'{BASE}packing-items/', {'trip': trip.pk, 'title': f'Teil {i}'}, format='json').status_code
                 for i in range(4)]
        assert codes == [201, 201, 201, 429]
        assert client.get(f'{BASE}packing-items/?trip={trip.pk}').status_code == 200


def test_item_limit_per_trip(anna):
    trip = trip_for(anna)
    PackingItem.objects.bulk_create([PackingItem(trip=trip, title=f'Teil {i}') for i in range(3)])
    with mock.patch.dict(views.MAX_ITEMS_PER_TRIP, {'PackingItem': 3}):
        response = api(anna).post(f'{BASE}packing-items/', {'trip': trip.pk, 'title': 'Noch eins'}, format='json')
    assert response.status_code == 400
    assert 'Höchstens 3' in str(response.json())
    assert PackingItem.objects.filter(trip=trip).count() == 3


def test_trip_limit_per_owner(anna):
    trip_for(anna)
    payload = {'title': 'Rom', 'destination': 'Rom', 'start_date': str(date.today() + timedelta(days=3)),
               'end_date': str(date.today() + timedelta(days=4))}
    with mock.patch.object(views, 'MAX_TRIPS_PER_OWNER', 1):
        response = api(anna).post(f'{BASE}trips/', payload, format='json')
    assert response.status_code == 400
    assert Trip.objects.filter(owner=anna).count() == 1


def test_settlement_still_records_creator(anna, ben):
    trip = trip_for(anna)
    TripParticipant.objects.create(trip=trip, user=ben, role=TripParticipant.Role.EDITOR)
    response = api(anna).post(f'{BASE}settlements/', {'trip': trip.pk, 'from_user': ben.pk, 'to_user': anna.pk,
                                                      'amount': '10.00'}, format='json')
    assert response.status_code == 201, response.json()
    from reisen.models import TripSettlement
    assert TripSettlement.objects.get().created_by == anna
