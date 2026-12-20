"""Reisen › Reisebudget (05.12.2026, docs/travel/TRAVEL_BUDGET.md): Ausgaben aus Buchungen und Programmpunkten,
Umrechnungsfelder nur vom Server."""

from datetime import date, datetime, timedelta, timezone as dt_timezone
from decimal import Decimal

import pytest
from django.contrib.auth import get_user_model
from rest_framework.test import APIClient

from reisen.models import Trip, TripBooking, TripEvent, TripExpense, TripParticipant

BASE = '/api/v1/reisen/'
pytestmark = pytest.mark.django_db


def user(name):
    return get_user_model().objects.create_user(username=name, email=f'{name}@example.com', password='test-secret-234')


def api(u):
    client = APIClient(raise_request_exception=False)
    client.force_authenticate(u)
    return client


def trip_for(owner, title='Lissabon'):
    start = date.today() + timedelta(days=20)
    trip = Trip.objects.create(owner=owner, title=title, destination=title, start_date=start, end_date=start + timedelta(days=4))
    TripParticipant.objects.create(trip=trip, user=owner, role=TripParticipant.Role.OWNER)
    return trip


def booking(trip, by, **extra):
    when = datetime.combine(trip.start_date, datetime.min.time(), tzinfo=dt_timezone.utc)
    return TripBooking.objects.create(trip=trip, kind='STAY', title='Hotel Alfama', start_date=trip.start_date, starts_at=when,
                                      cost_amount=Decimal('480'), cost_currency='EUR', created_by=by, **{'status': 'BOOKED', **extra})


def event(trip, **extra):
    when = datetime.combine(trip.start_date, datetime.min.time(), tzinfo=dt_timezone.utc)
    return TripEvent.objects.create(trip=trip, title='Fado-Abend', starts_at=when, cost_amount=Decimal('60'), cost_currency='EUR', **extra)


def expense(trip, u, **extra):
    return {'trip': trip.pk, 'title': 'Hotel Alfama', 'amount': '480', 'currency': 'EUR', 'date': str(trip.start_date),
            'paid_by': u.pk, **extra}


def test_expense_can_come_from_a_booking_once():
    sophie = user('sophie')
    trip = trip_for(sophie)
    stay = booking(trip, sophie)
    client = api(sophie)
    first = client.post(f'{BASE}expenses/', expense(trip, sophie, booking=stay.pk), format='json')
    assert first.status_code == 201, first.json()
    assert first.json()['booking'] == stay.pk and first.json()['event'] is None
    again = client.post(f'{BASE}expenses/', expense(trip, sophie, booking=stay.pk), format='json')
    assert again.status_code == 400 and 'schon als Ausgabe' in again.json()['booking'][0]
    # Die eigene Ausgabe darf ihre Quelle behalten, wenn sie geändert wird
    assert client.patch(f'{BASE}expenses/{first.json()["id"]}/', {'booking': stay.pk, 'amount': '470'}, format='json').status_code == 200


def test_expense_can_come_from_an_event_once_but_not_from_both():
    sophie = user('sophie')
    trip = trip_for(sophie)
    fado, stay = event(trip), booking(trip, sophie)
    client = api(sophie)
    both = client.post(f'{BASE}expenses/', expense(trip, sophie, booking=stay.pk, event=fado.pk), format='json')
    assert both.status_code == 400 and 'booking' in both.json()
    ok = client.post(f'{BASE}expenses/', expense(trip, sophie, title='Fado-Abend', amount='60', event=fado.pk), format='json')
    assert ok.status_code == 201 and ok.json()['event'] == fado.pk
    again = client.post(f'{BASE}expenses/', expense(trip, sophie, event=fado.pk), format='json')
    assert again.status_code == 400 and 'event' in again.json()


def test_source_from_another_trip_or_invisible_or_cancelled_is_rejected():
    sophie, max_ = user('sophie'), user('max')
    trip, other = trip_for(sophie), trip_for(sophie, 'Porto')
    TripParticipant.objects.create(trip=trip, user=max_, role=TripParticipant.Role.EDITOR)
    client = api(sophie)
    foreign = client.post(f'{BASE}expenses/', expense(trip, sophie, booking=booking(other, sophie).pk), format='json')
    assert foreign.status_code == 400 and foreign.json()['booking'] == ['Buchung nicht gefunden.']
    foreign_event = client.post(f'{BASE}expenses/', expense(trip, sophie, event=event(other).pk), format='json')
    assert foreign_event.status_code == 400 and 'event' in foreign_event.json()
    private_of_max = booking(trip, max_, visibility='PRIVATE')
    hidden = client.post(f'{BASE}expenses/', expense(trip, sophie, booking=private_of_max.pk), format='json')
    assert hidden.status_code == 400 and hidden.json()['booking'] == ['Buchung nicht gefunden.']
    cancelled = client.post(f'{BASE}expenses/', expense(trip, sophie, booking=booking(trip, sophie, status='CANCELLED').pk), format='json')
    assert cancelled.status_code == 400 and 'storniert' in cancelled.json()['booking'][0]
    assert not TripExpense.objects.exists()


def test_private_booking_id_is_hidden_from_fellow_travellers():
    sophie, max_ = user('sophie'), user('max')
    trip = trip_for(sophie)
    TripParticipant.objects.create(trip=trip, user=max_, role=TripParticipant.Role.EDITOR)
    mine = booking(trip, max_, visibility='PRIVATE')
    created = api(max_).post(f'{BASE}expenses/', expense(trip, max_, booking=mine.pk), format='json')
    assert created.status_code == 201 and created.json()['booking'] == mine.pk
    seen_by_sophie = api(sophie).get(f'{BASE}expenses/', {'trip': trip.pk}).json()
    rows = seen_by_sophie['results'] if isinstance(seen_by_sophie, dict) else seen_by_sophie
    assert [row['booking'] for row in rows] == [None]
    # Sophie kann die Ausgabe ändern, ohne die fremde Quelle zu verlieren oder zu sehen
    assert api(sophie).patch(f'{BASE}expenses/{created.json()["id"]}/', {'note': 'bar bezahlt'}, format='json').status_code == 200
    assert TripExpense.objects.get().booking_id == mine.pk


def test_deleting_the_source_keeps_the_expense():
    sophie = user('sophie')
    trip = trip_for(sophie)
    stay, fado = booking(trip, sophie), event(trip)
    client = api(sophie)
    client.post(f'{BASE}expenses/', expense(trip, sophie, booking=stay.pk), format='json')
    client.post(f'{BASE}expenses/', expense(trip, sophie, title='Fado', amount='60', event=fado.pk), format='json')
    stay.delete()
    fado.delete()
    assert TripExpense.objects.count() == 2
    assert set(TripExpense.objects.values_list('booking', 'event')) == {(None, None)}


def test_conversion_fields_are_read_only():
    """Vorher galten read_only_fields nicht (standen hinter `return` in validate()): ein PATCH konnte Beträge fälschen."""
    sophie = user('sophie')
    trip = trip_for(sophie)
    client = api(sophie)
    created = client.post(f'{BASE}expenses/', expense(trip, sophie, amount='50'), format='json').json()
    assert created['amount_trip'] == '50.00'
    forged = {'amount_trip': '1.00', 'rate_to_trip': '9', 'amount_home': '1.00', 'home_currency': 'USD', 'rate_date': '2000-01-01'}
    assert client.patch(f'{BASE}expenses/{created["id"]}/', forged, format='json').status_code == 200
    stored = TripExpense.objects.get()
    assert stored.amount_trip == Decimal('50.00') and stored.rate_date != date(2000, 1, 1)
    assert stored.home_currency != 'USD' or created['home_currency'] == 'USD'


def test_viewer_cannot_adopt_a_booking_as_expense():
    """Gesamtprüfung 07.12.2026: Leserecht darf keine Ausgabe anlegen, auch nicht aus einer Buchung."""
    sophie, lena = user('sophie'), user('lena')
    trip = trip_for(sophie)
    TripParticipant.objects.create(trip=trip, user=lena, role=TripParticipant.Role.VIEWER)
    stay = booking(trip, sophie)
    response = api(lena).post(f'{BASE}expenses/', expense(trip, lena, booking=stay.pk), format='json')
    assert response.status_code in (400, 403, 404)
    assert not TripExpense.objects.exists()
