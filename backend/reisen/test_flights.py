"""Reisen V2 Stufe 3 (01.12.2026): Flüge, Flughäfen, Check-in-Fristen, Bordkarte ↔ Flug, Kalender und „Heute“."""

from datetime import date, datetime, time, timedelta
from zoneinfo import ZoneInfo

import pytest
from django.contrib.auth import get_user_model
from django.utils import timezone
from rest_framework.test import APIClient

from connections.auto_links import calendar_items
from connections.models import AutoLink
from connections.today import _reisen
from reisen import boarding
from reisen.models import BoardingPass, Trip, TripBooking, TripParticipant

BASE = '/api/v1/reisen/'
pytestmark = pytest.mark.django_db


def user(name):
    return get_user_model().objects.create_user(username=name, email=f'{name}@example.com', password='test-secret-234')


@pytest.fixture
def people():
    return {name: user(name) for name in ('sophie', 'max', 'eve')}


def api(u):
    client = APIClient(raise_request_exception=False)
    client.force_authenticate(u)
    return client


def trip_for(owner, start=None, **kwargs):
    start = start or date.today() + timedelta(days=20)
    trip = Trip.objects.create(owner=owner, title='Japan', destination='Tokio', start_date=start, end_date=start + timedelta(days=9), **kwargs)
    TripParticipant.objects.create(trip=trip, user=owner, role=TripParticipant.Role.OWNER)
    return trip


def flight(trip, **extra):
    return {'trip': trip.pk, 'kind': 'FLIGHT', 'from_place': 'fra', 'to_place': 'HND', 'start_date': str(trip.start_date),
            'start_time': '13:25', 'end_date': str(trip.start_date + timedelta(days=1)), 'end_time': '08:10',
            'airline': 'Lufthansa', 'flight_number': 'LH 716', 'cabin': 'ECONOMY', 'seat': '34K', **extra}


# ------------------------------------------------------------------ Flughäfen
def test_airport_lookup_and_search_are_local(people):
    client = api(people['sophie'])
    assert client.get(f'{BASE}airports/?code=fra').json()['tz'] == 'Europe/Berlin'
    assert client.get(f'{BASE}airports/?code=XXX').status_code == 404
    results = client.get(f'{BASE}airports/?q=HND').json()
    assert results[0]['iata'] == 'HND' and results[0]['tz'] == 'Asia/Tokyo'
    assert client.get(f'{BASE}airports/?q=a').json() == []
    assert APIClient().get(f'{BASE}airports/?q=FRA').status_code == 401


# ------------------------------------------------------------------ Flugbuchung
def test_flight_without_zones_takes_them_from_the_airports_and_upcases_codes(people):
    trip = trip_for(people['sophie'])
    data = api(people['sophie']).post(f'{BASE}bookings/', flight(trip), format='json').json()
    assert (data['from_place'], data['start_tz'], data['end_tz']) == ('FRA', 'Europe/Berlin', 'Asia/Tokyo')
    starts = datetime.fromisoformat(data['starts_at'])
    assert starts == datetime.combine(trip.start_date, time(13, 25), tzinfo=ZoneInfo('Europe/Berlin'))
    assert (data['airline'], data['flight_number'], data['cabin'], data['seat']) == ('Lufthansa', 'LH 716', 'ECONOMY', '34K')


def test_checkin_window_is_local_departure_time(people):
    trip = trip_for(people['sophie'])
    day_before = trip.start_date - timedelta(days=1)
    client = api(people['sophie'])
    data = client.post(f'{BASE}bookings/', flight(trip, checkin_opens_local=f'{day_before}T13:25',
                                                   checkin_closes_local=f'{trip.start_date}T12:25'), format='json').json()
    opens = datetime.fromisoformat(data['checkin_opens_at'])
    assert opens == datetime.combine(day_before, time(13, 25), tzinfo=ZoneInfo('Europe/Berlin'))
    assert data['checkin_opens_local'] == f'{day_before}T13:25'
    bad = client.post(f'{BASE}bookings/', flight(trip, checkin_opens_local=f'{trip.start_date}T12:00',
                                                  checkin_closes_local=f'{day_before}T12:00'), format='json')
    assert bad.status_code == 400 and 'checkin_closes_local' in bad.json()
    garbage = client.post(f'{BASE}bookings/', flight(trip, checkin_opens_local='morgen'), format='json')
    assert garbage.status_code == 400
    # ohne Eintrag: keine Frist (Lumiknot errechnet nichts)
    plain = client.post(f'{BASE}bookings/', flight(trip), format='json').json()
    assert plain['checkin_opens_at'] is None and plain['checkin_opens_local'] is None


# ------------------------------------------------------------------ Meine Flüge
def test_flight_list_shows_upcoming_and_archive_and_respects_privacy(people):
    sophie, max_ = people['sophie'], people['max']
    upcoming = trip_for(sophie)
    past = trip_for(sophie, start=date.today() - timedelta(days=60))
    TripParticipant.objects.create(trip=upcoming, user=max_, role='EDITOR')
    api(sophie).post(f'{BASE}bookings/', flight(upcoming, visibility='PRIVATE'), format='json')
    shared = api(sophie).post(f'{BASE}bookings/', flight(upcoming, from_place='HND', to_place='FRA',
                                                         start_date=str(upcoming.end_date), end_date=str(upcoming.end_date)), format='json').json()
    TripBooking.objects.create(trip=past, kind='FLIGHT', from_place='DUS', to_place='LIS', start_date=past.start_date,
                               starts_at=timezone.now() - timedelta(days=60), created_by=sophie)
    TripBooking.objects.create(trip=upcoming, kind='STAY', title='Hotel', start_date=upcoming.start_date, end_date=upcoming.end_date,
                               starts_at=timezone.now(), created_by=sophie)

    mine = api(sophie).get(f'{BASE}flights/').json()
    assert [f['from_place'] for f in mine] == ['FRA', 'HND']
    assert mine[0]['trip_title'] == 'Japan'
    assert [f['from_place'] for f in api(sophie).get(f'{BASE}flights/?archive=1').json()] == ['DUS']
    assert [f['id'] for f in api(max_).get(f'{BASE}flights/').json()] == [shared['id']]
    assert api(people['eve']).get(f'{BASE}flights/').json() == []


# ------------------------------------------------------------------ Bordkarte ↔ Flug
CODE = 'M1MUSTER/SOPHIE       EK7X2PQ FRAHNDLH 0716 {julian}Y034K0067 100'


def _bcbp(day: date) -> str:
    return CODE.format(julian=f'{day.timetuple().tm_yday:03d}')


def test_boarding_pass_links_to_matching_flight_or_suggests_one(people):
    sophie = people['sophie']
    trip = trip_for(sophie)
    client = api(sophie)
    created = client.post(f'{BASE}boarding-passes/', {'trip': trip.pk, 'format': 'QR', 'message': _bcbp(trip.start_date)}, format='json').json()
    assert created['booking'] is None
    assert created['suggestion']['from_place'] == 'FRA' and created['suggestion']['to_place'] == 'HND'
    assert created['suggestion']['start_date'] == str(trip.start_date)
    booking = client.post(f'{BASE}bookings/', flight(trip), format='json').json()
    passes = client.get(f'{BASE}boarding-passes/').json()
    assert [(p['id'], p['booking'], p['trip_title']) for p in passes] == [(created['id'], booking['id'], 'Japan')]
    flights = client.get(f'{BASE}flights/').json()
    assert flights[0]['boarding_passes'] == [created['id']]
    second = client.post(f'{BASE}boarding-passes/', {'trip': trip.pk, 'format': 'QR', 'message': _bcbp(trip.start_date)}, format='json').json()
    assert second['booking'] == booking['id'] and 'suggestion' not in second


def test_all_passes_list_only_own_and_only_visible_trips(people):
    sophie, max_ = people['sophie'], people['max']
    trip = trip_for(sophie)
    TripParticipant.objects.create(trip=trip, user=max_, role='EDITOR')
    BoardingPass.objects.create(owner=sophie, trip=trip, barcode_format='QR', barcode_ciphertext=boarding.encrypt('x'))
    assert len(api(sophie).get(f'{BASE}boarding-passes/').json()) == 1
    assert api(max_).get(f'{BASE}boarding-passes/').json() == []
    TripParticipant.objects.filter(trip=trip, user=max_).delete()
    BoardingPass.objects.create(owner=max_, trip=trip, barcode_format='QR', barcode_ciphertext=boarding.encrypt('y'))
    assert api(max_).get(f'{BASE}boarding-passes/').json() == []  # Reise nicht mehr sichtbar


# ------------------------------------------------------------------ Kalender, Heute
def test_calendar_shows_bookings_and_checkin_only_for_who_may_see_them(people):
    sophie, max_ = people['sophie'], people['max']
    trip = trip_for(sophie, start=date.today() + timedelta(days=5))
    TripParticipant.objects.create(trip=trip, user=max_, role='EDITOR')
    day_before = trip.start_date - timedelta(days=1)
    api(sophie).post(f'{BASE}bookings/', flight(trip, visibility='PRIVATE', checkin_opens_local=f'{day_before}T13:25'), format='json')
    api(sophie).post(f'{BASE}bookings/', {'trip': trip.pk, 'kind': 'STAY', 'title': 'Hotel Gracery', 'start_date': str(trip.start_date),
                                          'end_date': str(trip.end_date), 'free_cancellation_until': str(date.today() + timedelta(days=2))}, format='json')
    for u in (sophie, max_):
        AutoLink.objects.create(owner=u, kind='TRIP_ITINERARY', source_id=trip.pk)
        AutoLink.objects.create(owner=u, kind='TRIP_CALENDAR', source_id=trip.pk)
    window = (date.today(), date.today() + timedelta(days=30))
    titles = lambda u: sorted(i['title'] for i in calendar_items(u, *window) if i['key'].startswith('booking'))  # noqa: E731
    assert titles(sophie) == ['Check-in Hotel Gracery', 'Check-in öffnet: FRA → HND', 'Check-out Hotel Gracery',
                              'Flug FRA → HND · LH 716', 'Letzter Tag: Hotel Gracery kostenlos stornieren']
    assert titles(max_) == ['Check-in Hotel Gracery', 'Check-out Hotel Gracery', 'Letzter Tag: Hotel Gracery kostenlos stornieren']
    assert titles(people['eve']) == []


def test_today_lists_departures_and_checkin_openings(people):
    sophie = people['sophie']
    tz = ZoneInfo('Europe/Berlin')
    today = timezone.localdate()
    trip = trip_for(sophie, start=today, timezone='Europe/Berlin')
    api(sophie).post(f'{BASE}bookings/', flight(trip, start_date=str(today), start_time='23:30', end_date=str(today + timedelta(days=1)),
                                                 checkin_opens_local=f'{today}T00:05'), format='json')
    titles = [e['title'] for e in _reisen(sophie, today, tz)['events']]
    assert 'Check-in öffnet: FRA → HND' in titles and 'Flug FRA → HND · LH 716' in titles
    assert all(isinstance(e['id'], int) for e in _reisen(sophie, today, tz)['events'])
