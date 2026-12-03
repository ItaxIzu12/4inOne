"""Reisen V2 Stufe 2 (30.11.2026): Buchungen, Ortszeit und Zeitzonen (docs/reisen/REISEN_PRODUCT_SPECIFICATION.md § 4.3, § 5)."""

import json
import zipfile
from datetime import date, datetime, time, timedelta, timezone as dt_timezone
from zoneinfo import ZoneInfo

import pytest
from django.contrib.auth import get_user_model
from rest_framework.test import APIClient

from reisen.models import Trip, TripBooking, TripEvent, TripParticipant

BASE = '/api/v1/reisen/'
pytestmark = pytest.mark.django_db


def user(name):
    return get_user_model().objects.create_user(username=name, email=f'{name}@example.com', password='test-secret-234')


@pytest.fixture
def people():
    return {name: user(name) for name in ('sophie', 'max', 'lena', 'eve')}


def api(u):
    client = APIClient(raise_request_exception=False)
    client.force_authenticate(u)
    return client


def trip_for(owner, **kwargs):
    start = date.today() + timedelta(days=20)
    trip = Trip.objects.create(owner=owner, title='Japan', destination='Tokio, Japan', start_date=start,
                               end_date=start + timedelta(days=9), **kwargs)
    TripParticipant.objects.create(trip=trip, user=owner, role=TripParticipant.Role.OWNER)
    return trip


def share(trip, u, role='EDITOR'):
    TripParticipant.objects.create(trip=trip, user=u, role=role)


def flight(trip, **extra):
    return {'trip': trip.pk, 'kind': 'FLIGHT', 'title': 'Hinflug', 'from_place': 'FRA', 'to_place': 'HND',
            'start_date': str(trip.start_date), 'start_time': '13:25', 'start_tz': 'Europe/Berlin',
            'end_date': str(trip.start_date + timedelta(days=1)), 'end_time': '08:10', 'end_tz': 'Asia/Tokyo', **extra}


# ------------------------------------------------------------------ Zeitzonen
def test_trip_timezone_is_validated(people):
    trip = trip_for(people['sophie'])
    client = api(people['sophie'])
    assert client.patch(f'{BASE}trips/{trip.pk}/', {'timezone': 'Asia/Tokyo'}, format='json').status_code == 200
    assert Trip.objects.get(pk=trip.pk).timezone == 'Asia/Tokyo'
    response = client.patch(f'{BASE}trips/{trip.pk}/', {'timezone': 'Mars/Olympus'}, format='json')
    assert response.status_code == 400 and 'timezone' in response.json()


def test_event_local_time_is_interpreted_in_its_zone(people):
    trip = trip_for(people['sophie'], timezone='Asia/Tokyo')
    day = trip.start_date + timedelta(days=1)
    response = api(people['sophie']).post(f'{BASE}events/', {
        'trip': trip.pk, 'title': 'Teamlab', 'starts_local': f'{day}T10:00', 'ends_local': f'{day}T12:30', 'timezone': 'Asia/Tokyo',
    }, format='json')
    assert response.status_code == 201, response.json()
    event = TripEvent.objects.get()
    # 10:00 in Tokio (UTC+9) = 01:00 UTC – unabhängig von der Zeitzone des Servers oder Geräts
    assert event.starts_at.astimezone(dt_timezone.utc).hour == 1
    assert response.json()['local'] == {'start_date': str(day), 'start_time': '10:00', 'end_date': str(day), 'end_time': '12:30'}


def test_event_local_time_needs_a_zone_and_old_events_stay_untouched(people):
    trip = trip_for(people['sophie'])
    client = api(people['sophie'])
    response = client.post(f'{BASE}events/', {'trip': trip.pk, 'title': 'X', 'starts_local': '2030-01-01T10:00'}, format='json')
    assert response.status_code == 400 and 'timezone' in response.json()
    instant = datetime(2030, 1, 1, 9, 0, tzinfo=dt_timezone.utc)
    response = client.post(f'{BASE}events/', {'trip': trip.pk, 'title': 'Alt', 'starts_at': instant.isoformat()}, format='json')
    assert response.status_code == 201
    assert response.json()['local'] is None and response.json()['timezone'] == ''
    assert client.post(f'{BASE}events/', {'trip': trip.pk, 'title': 'Ohne'}, format='json').status_code == 400


# ------------------------------------------------------------------ Buchungen
def test_flight_across_zones_gets_correct_instants(people):
    trip = trip_for(people['sophie'])
    response = api(people['sophie']).post(f'{BASE}bookings/', flight(trip), format='json')
    assert response.status_code == 201, response.json()
    data = response.json()
    starts = datetime.fromisoformat(data['starts_at'])
    ends = datetime.fromisoformat(data['ends_at'])
    expected_start = datetime.combine(trip.start_date, time(13, 25), tzinfo=ZoneInfo('Europe/Berlin'))
    expected_end = datetime.combine(trip.start_date + timedelta(days=1), time(8, 10), tzinfo=ZoneInfo('Asia/Tokyo'))
    assert starts == expected_start and ends == expected_end  # Ortszeiten, nicht die Zeit des Servers
    assert starts.astimezone(ZoneInfo('Asia/Tokyo')).hour in (20, 21)  # Abflug FRA ist abends in Tokio (MEZ/MESZ)
    assert data['status'] == 'PLANNED' and data['mine'] is True and data['has_reference'] is False


@pytest.mark.parametrize('kind,missing', [
    ('STAY', {'title', 'end_date'}), ('FLIGHT', {'from_place', 'to_place', 'start_time'}),
    ('TRAIN', {'from_place', 'to_place', 'start_time'}), ('CAR_RENTAL', {'from_place', 'start_time', 'end_date', 'end_time'}),
    ('TRANSFER', {'from_place', 'to_place', 'start_time'}), ('ACTIVITY', {'title'}), ('OTHER', {'title'}),
])
def test_required_fields_per_kind(people, kind, missing):
    trip = trip_for(people['sophie'])
    response = api(people['sophie']).post(f'{BASE}bookings/', {'trip': trip.pk, 'kind': kind, 'start_date': str(trip.start_date)}, format='json')
    assert response.status_code == 400
    assert set(response.json()) == missing


def test_end_before_start_and_bad_zone_are_rejected(people):
    trip = trip_for(people['sophie'])
    client = api(people['sophie'])
    bad = client.post(f'{BASE}bookings/', {'trip': trip.pk, 'kind': 'STAY', 'title': 'Hotel', 'start_date': str(trip.end_date),
                                           'end_date': str(trip.start_date)}, format='json')
    assert bad.status_code == 400 and 'end_date' in bad.json()
    zone = client.post(f'{BASE}bookings/', flight(trip, start_tz='Europe/Nowhere'), format='json')
    assert zone.status_code == 400 and 'start_tz' in zone.json()
    cost = client.post(f'{BASE}bookings/', {'trip': trip.pk, 'kind': 'ACTIVITY', 'title': 'Museum', 'start_date': str(trip.start_date),
                                            'cost_amount': '12.00'}, format='json')
    assert cost.status_code == 400 and 'cost_currency' in cost.json()


def test_stay_without_time_uses_trip_zone(people):
    trip = trip_for(people['sophie'], timezone='Asia/Tokyo')
    response = api(people['sophie']).post(f'{BASE}bookings/', {'trip': trip.pk, 'kind': 'STAY', 'title': 'Hotel Gracery',
                                                                'start_date': str(trip.start_date), 'end_date': str(trip.end_date)}, format='json')
    assert response.status_code == 201
    assert response.json()['start_tz'] == 'Asia/Tokyo' and response.json()['end_tz'] == 'Asia/Tokyo'


def test_reference_is_encrypted_masked_and_only_for_its_author(people):
    trip = trip_for(people['sophie'])
    share(trip, people['max'])
    created = api(people['sophie']).post(f'{BASE}bookings/', flight(trip, reference='K7X2PQ'), format='json').json()
    booking = TripBooking.objects.get(pk=created['id'])
    assert 'K7X2PQ' not in booking.reference_ciphertext and booking.reference_hint == 'K7••••'
    assert created['reference_hint'] == 'K7••••' and 'reference' not in created
    assert api(people['sophie']).get(f"{BASE}bookings/{booking.pk}/reference/").json() == {'reference': 'K7X2PQ'}
    assert api(people['max']).get(f"{BASE}bookings/{booking.pk}/reference/").status_code == 404
    assert api(people['eve']).get(f"{BASE}bookings/{booking.pk}/reference/").status_code == 404


def test_editor_may_edit_shared_booking_but_not_reference_or_visibility(people):
    trip = trip_for(people['sophie'])
    share(trip, people['max'])
    booking_id = api(people['sophie']).post(f'{BASE}bookings/', flight(trip, reference='K7X2PQ'), format='json').json()['id']
    max_ = api(people['max'])
    assert max_.patch(f'{BASE}bookings/{booking_id}/', {'status': 'BOOKED'}, format='json').status_code == 200
    assert max_.patch(f'{BASE}bookings/{booking_id}/', {'reference': 'ABCDEF'}, format='json').status_code == 400
    assert max_.patch(f'{BASE}bookings/{booking_id}/', {'visibility': 'PRIVATE'}, format='json').status_code == 400
    assert TripBooking.objects.get(pk=booking_id).reference_hint == 'K7••••'


def test_private_booking_is_invisible_to_fellow_travellers(people):
    trip = trip_for(people['sophie'])
    share(trip, people['max'])
    private = api(people['sophie']).post(f'{BASE}bookings/', flight(trip, visibility='PRIVATE'), format='json').json()
    shared = api(people['sophie']).post(f'{BASE}bookings/', {'trip': trip.pk, 'kind': 'STAY', 'title': 'Hotel',
                                                              'start_date': str(trip.start_date), 'end_date': str(trip.end_date)}, format='json').json()
    listing = api(people['max']).get(f'{BASE}bookings/?trip={trip.pk}').json()
    assert [b['id'] for b in listing] == [shared['id']]
    for method in ('get', 'patch', 'delete'):
        assert getattr(api(people['max']), method)(f"{BASE}bookings/{private['id']}/").status_code == 404
    # nach Beginn sortiert: Hotel ab 00:00 des ersten Tages, Flug um 13:25
    assert [b['id'] for b in api(people['sophie']).get(f'{BASE}bookings/?trip={trip.pk}').json()] == [shared['id'], private['id']]


def test_viewer_and_strangers_cannot_create_bookings(people):
    trip = trip_for(people['sophie'])
    share(trip, people['lena'], role='VIEWER')
    assert api(people['lena']).post(f'{BASE}bookings/', flight(trip), format='json').status_code == 400
    assert api(people['eve']).post(f'{BASE}bookings/', flight(trip), format='json').status_code == 400
    assert api(people['eve']).get(f'{BASE}bookings/?trip={trip.pk}').json() == []
    assert TripBooking.objects.count() == 0


def test_convert_accommodation_moves_the_old_fields_into_one_booking(people):
    trip = trip_for(people['sophie'], timezone='Asia/Tokyo', accommodation='Hotel Gracery', accommodation_area='Shinjuku',
                    free_cancellation_until=date.today() + timedelta(days=5))
    share(trip, people['max'])
    assert api(people['max']).post(f'{BASE}trips/{trip.pk}/unterkunft-umwandeln/').status_code == 403
    response = api(people['sophie']).post(f'{BASE}trips/{trip.pk}/unterkunft-umwandeln/')
    assert response.status_code == 201
    booking = TripBooking.objects.get()
    assert (booking.kind, booking.title, booking.address, booking.start_date, booking.end_date) == (
        'STAY', 'Hotel Gracery', 'Shinjuku', trip.start_date, trip.end_date)
    assert booking.free_cancellation_until == date.today() + timedelta(days=5) and booking.start_tz == 'Asia/Tokyo'
    trip.refresh_from_db()
    assert (trip.accommodation, trip.accommodation_area, trip.free_cancellation_until) == ('', '', None)
    assert api(people['sophie']).post(f'{BASE}trips/{trip.pk}/unterkunft-umwandeln/').status_code == 400


def test_export_contains_bookings_without_cipher_and_without_others_private(people):
    from datenexport.export import build_export

    trip = trip_for(people['sophie'])
    share(trip, people['max'])
    api(people['sophie']).post(f'{BASE}bookings/', flight(trip, visibility='PRIVATE', reference='K7X2PQ'), format='json')
    api(people['max']).post(f'{BASE}bookings/', {'trip': trip.pk, 'kind': 'ACTIVITY', 'title': 'Sumo', 'start_date': str(trip.start_date)}, format='json')

    def rows(u):
        handle, _, _ = build_export(u)
        handle.seek(0)
        return json.loads(zipfile.ZipFile(handle).read('reisen.json'))['buchungen']

    sophie_rows, max_rows = rows(people['sophie']), rows(people['max'])
    assert sorted(r['title'] for r in sophie_rows) == ['Hinflug', 'Sumo']
    assert [r['title'] for r in max_rows] == ['Sumo']
    assert all('reference_ciphertext' not in r for r in sophie_rows)
