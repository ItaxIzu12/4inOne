"""Planung, Unterkünfte, Transport (05.12.2026, docs/travel/TRAVEL_PLANNING_SYSTEM.md, TRAVEL_ACCOMMODATION_SYSTEM.md,
TRAVEL_TRANSPORT_SYSTEM.md): Aktivitäten ohne Uhrzeit, Reihenfolge, Kosten und Reservierung; Unterkunftsart und
Kontakt; Bus und Fähre mit Zeitzonen; Dokumente an Buchungen; widersprüchliche Zeiten werden abgelehnt."""

from datetime import date, datetime, timedelta, timezone as dt_timezone
from zoneinfo import ZoneInfo

import pytest
from django.contrib.auth import get_user_model
from rest_framework.test import APIClient

from reisen.models import TravelDocument, Trip, TripBooking, TripEvent, TripParticipant

BASE = '/api/v1/reisen/'
pytestmark = pytest.mark.django_db


def user(name):
    return get_user_model().objects.create_user(username=name, email=f'{name}@example.com', password='test-secret-234')


def api(u):
    client = APIClient(raise_request_exception=False)
    client.force_authenticate(u)
    return client


def trip_for(owner, **kwargs):
    start = date.today() + timedelta(days=20)
    trip = Trip.objects.create(owner=owner, title='Japan', destination='Kyoto', start_date=start, end_date=start + timedelta(days=9),
                               timezone='Asia/Tokyo', **kwargs)
    TripParticipant.objects.create(trip=trip, user=owner, role=TripParticipant.Role.OWNER)
    return trip


@pytest.fixture
def sophie():
    return user('sophie')


# ------------------------------------------------------------------ Aktivitäten
def test_untimed_activity_keeps_only_the_day(sophie):
    trip = trip_for(sophie)
    day = trip.start_date + timedelta(days=2)
    response = api(sophie).post(f'{BASE}events/', {
        'trip': trip.pk, 'title': 'Fushimi Inari', 'kind': 'ACTIVITY', 'untimed': True, 'timezone': 'Asia/Tokyo',
        'starts_local': f'{day}T18:45', 'ends_local': f'{day}T20:00', 'address': '68 Fukakusa Yabunouchicho',
        'reservation': 'NEEDED', 'cost_amount': '12.50', 'cost_currency': 'EUR', 'position': 2,
    }, format='json')
    assert response.status_code == 201, response.json()
    data = response.json()
    assert data['untimed'] is True and data['ends_at'] is None
    assert data['local'] == {'start_date': str(day), 'start_time': None, 'end_date': None, 'end_time': None}
    event = TripEvent.objects.get(pk=data['id'])
    assert event.starts_at == datetime(day.year, day.month, day.day, 12, 0, tzinfo=ZoneInfo('Asia/Tokyo'))
    assert (event.address, event.reservation, str(event.cost_amount), event.position) == ('68 Fukakusa Yabunouchicho', 'NEEDED', '12.50', 2)

    # Später mit Uhrzeit: untimed aus, Start und Ende gesetzt
    patched = api(sophie).patch(f'{BASE}events/{event.pk}/', {
        'untimed': False, 'starts_local': f'{day}T09:00', 'ends_local': f'{day}T11:30',
    }, format='json')
    assert patched.status_code == 200, patched.json()
    assert patched.json()['local']['start_time'] == '09:00' and patched.json()['local']['end_time'] == '11:30'


def test_activity_cost_needs_currency_and_is_not_negative(sophie):
    trip = trip_for(sophie)
    base = {'trip': trip.pk, 'title': 'Teezeremonie', 'starts_at': f'{trip.start_date}T05:00:00Z'}
    assert api(sophie).post(f'{BASE}events/', {**base, 'cost_amount': '30.00'}, format='json').json() == {'cost_currency': ['Bitte gib die Währung an.']}
    response = api(sophie).post(f'{BASE}events/', {**base, 'cost_amount': '-1', 'cost_currency': 'JPY'}, format='json')
    assert response.status_code == 400 and 'cost_amount' in response.json()
    response = api(sophie).post(f'{BASE}events/', {**base, 'reservation': 'MAYBE'}, format='json')
    assert response.status_code == 400 and 'reservation' in response.json()


def test_activity_end_before_start_is_rejected(sophie):
    trip = trip_for(sophie)
    day = trip.start_date
    response = api(sophie).post(f'{BASE}events/', {
        'trip': trip.pk, 'title': 'Kaiserpalast', 'timezone': 'Asia/Tokyo', 'starts_local': f'{day}T14:00', 'ends_local': f'{day}T13:00',
    }, format='json')
    assert response.status_code == 400 and 'ends_at' in response.json()


def test_reorder_positions_needs_write_right(sophie):
    trip = trip_for(sophie)
    viewer = user('lena')
    TripParticipant.objects.create(trip=trip, user=viewer, role=TripParticipant.Role.VIEWER)
    event = TripEvent.objects.create(trip=trip, title='Markt', starts_at=datetime.now(dt_timezone.utc), untimed=True)
    assert api(viewer).patch(f'{BASE}events/{event.pk}/', {'position': 3}, format='json').status_code == 403
    assert api(sophie).patch(f'{BASE}events/{event.pk}/', {'position': 3}, format='json').status_code == 200
    assert TripEvent.objects.get(pk=event.pk).position == 3


# ------------------------------------------------------------------ Unterkünfte
def stay(trip, **extra):
    return {'trip': trip.pk, 'kind': 'STAY', 'title': 'Ryokan Yachiyo', 'stay_type': 'RYOKAN', 'start_date': str(trip.start_date),
            'start_time': '15:00', 'end_date': str(trip.start_date + timedelta(days=3)), 'end_time': '10:00', 'status': 'BOOKED',
            'address': '34 Fukuchi-cho, Kyoto', 'contact_phone': '+81 75-771-4148', 'contact_email': 'info@ryokan.example', **extra}


def test_several_stays_with_type_and_contact(sophie):
    trip = trip_for(sophie)
    client = api(sophie)
    first = client.post(f'{BASE}bookings/', stay(trip), format='json')
    assert first.status_code == 201, first.json()
    assert (first.json()['stay_type'], first.json()['contact_phone'], first.json()['start_tz']) == ('RYOKAN', '+81 75-771-4148', 'Asia/Tokyo')
    second = client.post(f'{BASE}bookings/', stay(trip, title='Hotel Gracery', stay_type='HOTEL',
                                                  start_date=str(trip.start_date + timedelta(days=3)),
                                                  end_date=str(trip.end_date)), format='json')
    assert second.status_code == 201
    assert TripBooking.objects.filter(trip=trip, kind='STAY').count() == 2
    # Check-in 15:00 Ortszeit Tokio
    booking = TripBooking.objects.get(pk=first.json()['id'])
    assert booking.starts_at.astimezone(ZoneInfo('Asia/Tokyo')).hour == 15

    bad = client.post(f'{BASE}bookings/', stay(trip, contact_email='keine-adresse'), format='json')
    assert bad.status_code == 400 and 'contact_email' in bad.json()
    bad = client.post(f'{BASE}bookings/', stay(trip, stay_type='IGLU'), format='json')
    assert bad.status_code == 400 and 'stay_type' in bad.json()


def test_stay_type_only_for_stays_and_checkout_before_checkin_rejected(sophie):
    trip = trip_for(sophie)
    client = api(sophie)
    train = client.post(f'{BASE}bookings/', {'trip': trip.pk, 'kind': 'TRAIN', 'from_place': 'Tokio', 'to_place': 'Kyoto',
                                             'start_date': str(trip.start_date), 'start_time': '08:00', 'stay_type': 'HOTEL'}, format='json')
    assert train.status_code == 201 and train.json()['stay_type'] == ''
    # Abreise am selben Tag vor der Anreise: widersprüchlich
    same_day = client.post(f'{BASE}bookings/', stay(trip, end_date=str(trip.start_date), end_time='10:00'), format='json')
    assert same_day.status_code == 400 and 'end_time' in same_day.json()


# ------------------------------------------------------------------ Transport
@pytest.mark.parametrize('kind', ['BUS', 'FERRY'])
def test_bus_and_ferry_with_timezones(sophie, kind):
    trip = trip_for(sophie)
    client = api(sophie)
    missing = client.post(f'{BASE}bookings/', {'trip': trip.pk, 'kind': kind, 'start_date': str(trip.start_date)}, format='json')
    assert missing.status_code == 400 and {'from_place', 'to_place', 'start_time'} <= set(missing.json())
    # Fähre Fukuoka → Busan: Abfahrt japanische, Ankunft koreanische Zeit (gleiche Verschiebung, aber eigene Zone)
    response = client.post(f'{BASE}bookings/', {
        'trip': trip.pk, 'kind': kind, 'from_place': 'Fukuoka', 'to_place': 'Busan', 'start_date': str(trip.start_date),
        'start_time': '12:30', 'start_tz': 'Asia/Tokyo', 'end_date': str(trip.start_date), 'end_time': '15:35', 'end_tz': 'Asia/Seoul',
        'provider': 'Queen Beetle', 'reference': 'QB1234',
    }, format='json')
    assert response.status_code == 201, response.json()
    data = response.json()
    assert data['kind'] == kind and data['end_tz'] == 'Asia/Seoul' and data['reference_hint'].startswith('QB')
    booking = TripBooking.objects.get(pk=data['id'])
    assert booking.ends_at - booking.starts_at == timedelta(hours=3, minutes=5)


def test_arrival_before_departure_across_zones_is_rejected(sophie):
    trip = trip_for(sophie)
    response = api(sophie).post(f'{BASE}bookings/', {
        'trip': trip.pk, 'kind': 'FERRY', 'from_place': 'Dover', 'to_place': 'Calais', 'start_date': str(trip.start_date),
        'start_time': '10:00', 'start_tz': 'Europe/London', 'end_date': str(trip.start_date), 'end_time': '10:30', 'end_tz': 'Europe/Paris',
    }, format='json')
    # 10:30 Paris = 09:30 London – vor der Abfahrt
    assert response.status_code == 400 and 'end_time' in response.json()


# ------------------------------------------------------------------ Dokumente an Buchungen
def test_document_linked_to_booking_of_same_trip_only(sophie):
    trip = trip_for(sophie)
    other = trip_for(sophie, )
    booking = TripBooking.objects.create(trip=trip, kind='STAY', title='Ryokan', start_date=trip.start_date,
                                         starts_at=datetime.now(dt_timezone.utc), created_by=sophie)
    client = api(sophie)
    ok = client.post(f'{BASE}documents/', {'trip': trip.pk, 'booking': booking.pk, 'title': 'Bestätigung Ryokan', 'category': 'HOTEL'}, format='json')
    assert ok.status_code == 201, ok.json()
    assert ok.json()['booking'] == booking.pk
    wrong = client.post(f'{BASE}documents/', {'trip': other.pk, 'booking': booking.pk, 'title': 'X'}, format='json')
    assert wrong.status_code == 400 and 'booking' in wrong.json()
    # Buchung gelöscht: Dokument bleibt, nur ohne Buchung
    booking.delete()
    assert TravelDocument.objects.get(pk=ok.json()['id']).booking_id is None


def test_document_cannot_point_to_hidden_booking(sophie):
    trip = trip_for(sophie)
    max_ = user('max')
    TripParticipant.objects.create(trip=trip, user=max_, role=TripParticipant.Role.EDITOR)
    private = TripBooking.objects.create(trip=trip, kind='STAY', title='Nur Sophie', start_date=trip.start_date,
                                         starts_at=datetime.now(dt_timezone.utc), created_by=sophie, visibility='PRIVATE')
    response = api(max_).post(f'{BASE}documents/', {'trip': trip.pk, 'booking': private.pk, 'title': 'Meins'}, format='json')
    assert response.status_code == 400 and response.json()['booking'] == ['Buchung nicht gefunden.']
    stranger = user('eve')
    response = api(stranger).post(f'{BASE}documents/', {'booking': private.pk, 'title': 'Fremd'}, format='json')
    assert response.status_code == 400 and 'booking' in response.json()
