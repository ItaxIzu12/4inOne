"""Datenmodell und API-Verträge Reisen (04.12.2026, docs/travel/TRAVEL_API_REFERENCE.md): Zeitstempel, Datenbank-Regeln,
optionale Pagination, Sortierung, Filter, Dublettenprüfung, Idempotenz und Datenisolation."""

from datetime import date, timedelta
from decimal import Decimal

import pytest
from django.contrib.auth import get_user_model
from django.db import IntegrityError, transaction
from rest_framework.test import APIClient

from reisen.models import PackingItem, Trip, TripBooking, TripExpense, TripParticipant, TripTask

BASE = '/api/v1/reisen/'
pytestmark = pytest.mark.django_db


def user(name):
    return get_user_model().objects.create_user(username=name, email=f'{name}@example.com', password='test-secret-234')


def api(u):
    client = APIClient(raise_request_exception=False)
    client.force_authenticate(u)
    return client


def trip_for(owner, title='Rom', days=20, length=4, **extra):
    start = date.today() + timedelta(days=days)
    trip = Trip.objects.create(owner=owner, title=title, destination=title, start_date=start,
                               end_date=start + timedelta(days=length), **extra)
    TripParticipant.objects.create(trip=trip, user=owner, role=TripParticipant.Role.OWNER)
    return trip


def booking(trip, by, **extra):
    data = {'kind': 'STAY', 'title': 'Hotel', 'start_date': trip.start_date, 'starts_at': f'{trip.start_date}T12:00:00Z',
            'created_by': by, **extra}
    return TripBooking.objects.create(trip=trip, **data)


@pytest.fixture
def sophie():
    return user('sophie')


@pytest.fixture
def eve():
    return user('eve')


# ------------------------------------------------------------------ Zeitstempel
def test_updated_at_follows_changes_and_created_at_stays(sophie):
    trip = trip_for(sophie)
    client = api(sophie)
    created = client.post(f'{BASE}packing-items/', {'trip': trip.pk, 'title': 'Pass'}, format='json').json()
    assert created['created_at'] and created['updated_at']
    item = PackingItem.objects.get(pk=created['id'])
    PackingItem.objects.filter(pk=item.pk).update(updated_at=item.created_at - timedelta(hours=1))
    changed = client.patch(f'{BASE}packing-items/{item.pk}/', {'is_packed': True}, format='json').json()
    assert changed['created_at'] == created['created_at'] and changed['updated_at'] > changed['created_at']
    # nur lesbar
    client.patch(f'{BASE}packing-items/{item.pk}/', {'updated_at': '2000-01-01T00:00:00Z'}, format='json')
    assert PackingItem.objects.get(pk=item.pk).updated_at.year != 2000


# ------------------------------------------------------------------ Datenbank-Regeln
@pytest.mark.parametrize('create', [
    lambda t, u: Trip.objects.filter(pk=t.pk).update(currency='eur'),
    lambda t, u: booking(t, u, cost_amount=Decimal('10.00'), cost_currency=''),
    lambda t, u: booking(t, u, cost_amount=Decimal('10.00'), cost_currency='EURO'[:3].lower()),
    lambda t, u: booking(t, u, checkin_opens_at='2027-05-01T10:00:00Z', checkin_closes_at='2027-05-01T09:00:00Z'),
    lambda t, u: TripExpense.objects.create(trip=t, title='x', amount=Decimal('5'), currency='EUR', date=t.start_date,
                                            category='ESSEN', amount_trip=Decimal('5'), rate_to_trip=0),
    lambda t, u: TripExpense.objects.create(trip=t, title='x', amount=Decimal('5'), currency='EUR', date=t.start_date,
                                            category='ESSEN', home_currency='usd'),
], ids=['trip-currency', 'cost-without-currency', 'booking-currency', 'checkin-order', 'rate-zero', 'home-currency'])
def test_database_rejects_invalid_rows(sophie, create):
    trip = trip_for(sophie)
    with pytest.raises(IntegrityError), transaction.atomic():
        create(trip, sophie)


# ------------------------------------------------------------------ Pagination
def test_lists_stay_plain_without_limit_and_page_with_limit(sophie, eve):
    for i in range(3):
        trip_for(sophie, title=f'Reise {i}', days=10 + i)
    trip_for(eve, title='Fremd')
    client = api(sophie)
    plain = client.get(f'{BASE}trips/').json()
    assert isinstance(plain, list) and len(plain) == 3
    page = client.get(f'{BASE}trips/?limit=2').json()
    assert page['count'] == 3 and len(page['results']) == 2 and page['next'] and page['previous'] is None
    rest = client.get(f'{BASE}trips/?limit=2&offset=2').json()
    assert [t['title'] for t in rest['results']] == ['Reise 2']


@pytest.mark.parametrize('query', ['limit=0', 'limit=201', 'limit=abc', 'limit=5&offset=-1', 'limit=5&offset=x'])
def test_invalid_paging_is_a_clear_400(sophie, query):
    response = api(sophie).get(f'{BASE}trips/?{query}')
    assert response.status_code == 400
    assert set(response.json()) <= {'limit', 'offset'}


# ------------------------------------------------------------------ Sortierung
def test_ordering_whitelist_and_default(sophie):
    trip_for(sophie, title='B', days=30)
    trip_for(sophie, title='A', days=10)
    client = api(sophie)
    assert [t['title'] for t in client.get(f'{BASE}trips/').json()] == ['A', 'B']  # wie bisher: nach Beginn
    assert [t['title'] for t in client.get(f'{BASE}trips/?ordering=-start_date').json()] == ['B', 'A']
    assert [t['title'] for t in client.get(f'{BASE}trips/?ordering=title').json()] == ['A', 'B']
    bad = client.get(f'{BASE}trips/?ordering=owner__password')
    assert bad.status_code == 400 and 'ordering' in bad.json()


# ------------------------------------------------------------------ Filter
def test_trip_filters_status_and_year(sophie):
    trip_for(sophie, title='Plan', status=Trip.Status.PLANNED)
    trip_for(sophie, title='Fest', status=Trip.Status.CONFIRMED, days=40)
    client = api(sophie)
    assert [t['title'] for t in client.get(f'{BASE}trips/?status=CONFIRMED').json()] == ['Fest']
    year = (date.today() + timedelta(days=20)).year
    assert len(client.get(f'{BASE}trips/?year={year}').json()) >= 1
    assert client.get(f'{BASE}trips/?year=1500').status_code == 400
    assert client.get(f'{BASE}trips/?status=DRAFT').status_code == 400
    assert client.get(f'{BASE}trips/?status=unbekannt').status_code == 400


def test_content_filters(sophie):
    trip = trip_for(sophie)
    client = api(sophie)
    booking(trip, sophie, kind='STAY')
    booking(trip, sophie, kind='TRAIN', title='ICE')
    TripTask.objects.create(trip=trip, title='Offen')
    TripTask.objects.create(trip=trip, title='Erledigt', status=TripTask.Status.DONE)
    PackingItem.objects.create(trip=trip, title='Pass', is_packed=True)
    PackingItem.objects.create(trip=trip, title='Jacke')
    for day, title in ((0, 'Früh'), (3, 'Spät')):
        TripExpense.objects.create(trip=trip, title=title, amount=Decimal('5'), currency=trip.currency,
                                   date=trip.start_date + timedelta(days=day), category='ESSEN')
    q = f'trip={trip.pk}'
    assert [b['title'] for b in client.get(f'{BASE}bookings/?{q}&kind=TRAIN').json()] == ['ICE']
    assert [t['title'] for t in client.get(f'{BASE}tasks/?{q}&status=DONE').json()] == ['Erledigt']
    assert [p['title'] for p in client.get(f'{BASE}packing-items/?{q}&is_packed=false').json()] == ['Jacke']
    since = trip.start_date + timedelta(days=1)
    assert [e['title'] for e in client.get(f'{BASE}expenses/?{q}&date_from={since}').json()] == ['Spät']
    assert client.get(f'{BASE}expenses/?{q}&date_from={since}&date_to={trip.start_date}').status_code == 400
    assert client.get(f'{BASE}expenses/?{q}&date_from=2027-02-30').status_code == 400
    assert client.get(f'{BASE}packing-items/?{q}&is_packed=ja').status_code == 400
    assert client.get(f'{BASE}bookings/?{q}&kind=SHIP').status_code == 400


def test_filters_do_not_apply_to_single_items(sophie):
    trip = trip_for(sophie)
    task = TripTask.objects.create(trip=trip, title='Offen')
    assert api(sophie).get(f'{BASE}tasks/{task.pk}/?status=DONE').status_code == 200


def test_impossible_dates_never_cause_500(sophie):
    response = api(sophie).get(f'{BASE}trips/overlaps/?start_date=2027-02-30&end_date=2027-03-02')
    assert response.status_code == 200 and response.json() == []


# ------------------------------------------------------------------ Dubletten
def test_booking_duplicates_match_flight_number_title_and_respect_cancelled(sophie):
    trip = trip_for(sophie)
    client = api(sophie)
    flight = booking(trip, sophie, kind='FLIGHT', title='Hinflug', flight_number='LH 714')
    booking(trip, sophie, kind='STAY', title='Hotel Central')
    booking(trip, sophie, kind='STAY', title='Altes Hotel', status=TripBooking.Status.CANCELLED)
    base = f'{BASE}bookings/duplicates/?trip={trip.pk}&start_date={trip.start_date}'
    assert [b['id'] for b in client.get(f'{base}&kind=FLIGHT&flight_number=lh714').json()] == [flight.pk]
    assert client.get(f'{base}&kind=FLIGHT&flight_number=LH715').json() == []
    assert [b['title'] for b in client.get(f'{base}&kind=STAY&title=hotel central').json()] == ['Hotel Central']
    assert client.get(f'{base}&kind=STAY&title=Altes Hotel').json() == []
    assert client.get(f'{base}&kind=FLIGHT&flight_number=LH714&exclude={flight.pk}').json() == []


def test_booking_duplicates_validate_and_never_reveal_hidden_bookings(sophie, eve):
    trip = trip_for(sophie)
    TripParticipant.objects.create(trip=trip, user=eve, role=TripParticipant.Role.EDITOR)
    booking(trip, sophie, kind='STAY', title='Geheim', visibility=TripBooking.Visibility.PRIVATE)
    other = trip_for(user('max'), title='Fremd')
    booking(other, other.owner, kind='STAY', title='Geheim')
    base = f'{BASE}bookings/duplicates/?start_date={trip.start_date}&kind=STAY&title=Geheim'
    assert api(eve).get(f'{base}&trip={trip.pk}').json() == []  # „Nur ich“ von Sophie
    assert api(eve).get(f'{base}&trip={other.pk}').json() == []  # fremde Reise
    assert api(sophie).get(f'{base}&trip={trip.pk}').json()[0]['title'] == 'Geheim'
    missing = api(sophie).get(f'{BASE}bookings/duplicates/')
    assert missing.status_code == 400 and set(missing.json()) == {'trip', 'kind', 'start_date'}


# ------------------------------------------------------------------ Idempotenz und Isolation
def test_trip_creation_is_idempotent_with_a_key(sophie):
    client = api(sophie)
    start = date.today() + timedelta(days=30)
    body = {'title': 'Lissabon', 'destination': 'Lissabon', 'start_date': str(start), 'end_date': str(start + timedelta(days=3))}
    first = client.post(f'{BASE}trips/', body, format='json', HTTP_IDEMPOTENCY_KEY='trip-key-0001')
    again = client.post(f'{BASE}trips/', body, format='json', HTTP_IDEMPOTENCY_KEY='trip-key-0001')
    assert first.status_code == 201 and again.status_code == 201 and again['Idempotent-Replay'] == 'true'
    assert first.json()['id'] == again.json()['id'] and Trip.objects.filter(owner=sophie).count() == 1


def test_paged_counts_only_include_visible_content(sophie, eve):
    mine = trip_for(sophie)
    theirs = trip_for(eve, title='Fremd')
    for trip in (mine, theirs):
        PackingItem.objects.create(trip=trip, title='x')
    page = api(sophie).get(f'{BASE}packing-items/?limit=10').json()
    assert page['count'] == 1 and page['results'][0]['trip'] == mine.pk
    assert api(sophie).get(f'{BASE}packing-items/?trip={theirs.pk}&limit=10').json()['count'] == 0
