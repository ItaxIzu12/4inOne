"""Travel TC3 (18.12.2026, docs/travel/TRAVEL_CONNECTION_ENGINE.md § 4): Flug mit Check-in-Zeit, noch ohne
Check-in-Aufgabe → Vorschlag „Check-in vormerken“. Annehmen legt eine Reiseaufgabe an (fällig am Öffnungstag in der
Ortszeit des Abflugs). Nie doppelt, nur mit Schreibrecht, nie aus „Nur ich“-Buchungen."""

from datetime import datetime, timedelta, time
from zoneinfo import ZoneInfo

import pytest
from django.contrib.auth import get_user_model
from django.utils import timezone
from rest_framework.test import APIClient

from connections.models import TripCheckinTask
from reisen.models import Trip, TripBooking, TripParticipant, TripTask

pytestmark = pytest.mark.django_db

URL = '/api/v1/connections/suggestions/'
LISBON = ZoneInfo('Europe/Lisbon')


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
    # Rückflug ab Lissabon: Check-in öffnet einen Tag vorher um 23:30 Ortszeit Lissabon
    opens_local = datetime.combine(start + timedelta(days=4), time(23, 30), tzinfo=LISBON)

    def booking(**extra):
        data = {'trip': trip, 'kind': TripBooking.Kind.FLIGHT, 'status': TripBooking.Status.BOOKED, 'title': 'Rückflug',
                'from_place': 'LIS', 'to_place': 'DUS', 'start_date': start + timedelta(days=5), 'start_tz': 'Europe/Lisbon',
                'starts_at': opens_local + timedelta(hours=24), 'checkin_opens_at': opens_local, 'airline': 'TAP',
                'created_by': sophie}
        data.update(extra)
        return TripBooking.objects.create(**data)

    flight = booking()
    return {'sophie': sophie, 'max': max_, 'lena': lena, 'eve': eve, 'trip': trip, 'flight': flight,
            'booking': booking, 'opens': opens_local}


def _checkins(client, trip):
    response = client.get(URL, {'trip': trip.pk})
    assert response.status_code == 200, response.data
    return {s['key']: s for s in response.data if s['kind'] == 'TRIP_CHECKIN_TASK'}


def _key(w, booking=None):
    return f'trip:{w["trip"].pk}:checkin:{(booking or w["flight"]).pk}'


def test_detects_and_explains_in_local_time_of_departure(w):
    found = _checkins(_client(w['sophie']), w['trip'])
    s = found[_key(w)]
    assert s['title'] == 'Check-in für „LIS → DUS“ vormerken'  # Strecke wie bookingTitle im Frontend
    day = w['opens'].date().strftime('%d.%m.%Y')
    assert f'öffnet am {day} um 23:30 Uhr (Ortszeit Abflug)' in s['reason']
    assert [a['action'] for a in s['actions']] == ['create_task', 'open_bookings']
    assert s['detail']['due_date'] == w['opens'].date().isoformat() and s['detail']['due_time'] == '23:30'


def test_accept_creates_one_trip_task_for_me_and_never_again(w):
    client = _client(w['max'])
    response = client.post(URL + 'accept/', {'key': _key(w), 'action': 'create_task'}, format='json')
    assert response.status_code == 200, response.data
    task = TripTask.objects.get(pk=response.data['trip_task_id'])
    assert (task.trip, task.title, task.due_date, task.due_time, task.assignee, task.status) == (
        w['trip'], 'Online-Check-in: LIS → DUS', w['opens'].date(), time(23, 30), w['max'], 'OPEN')
    assert task.note == 'Öffnet 23:30 Uhr Ortszeit Abflug · TAP'
    assert 'steht jetzt in der Vorbereitung' in response.data['detail']
    link = TripCheckinTask.objects.get()
    assert (link.trip_id, link.booking_id, link.task_id, link.created_by) == (w['trip'].pk, w['flight'].pk, task.pk, w['max'])
    # für alle weg, auch für Sophie; zweites Annehmen 404, keine zweite Aufgabe
    assert _checkins(_client(w['sophie']), w['trip']) == {}
    assert client.post(URL + 'accept/', {'key': _key(w), 'action': 'create_task'}, format='json').status_code == 404
    # auch nach Umbenennen, Erledigen oder Löschen nicht wieder: die Person hat entschieden
    task.delete()
    assert _checkins(client, w['trip']) == {}
    assert TripTask.objects.count() == 0


def test_ignores_private_cancelled_checked_in_departed_and_without_time(w):
    b = w['booking']
    TripBooking.objects.filter(pk=w['flight'].pk).update(visibility=TripBooking.Visibility.PRIVATE)
    b(status=TripBooking.Status.CANCELLED)
    b(checked_in_at=timezone.now())
    b(checkin_opens_at=timezone.now() - timedelta(days=2), starts_at=timezone.now() - timedelta(hours=1))
    b(checkin_opens_at=None)
    b(kind=TripBooking.Kind.TRAIN)
    assert _checkins(_client(w['sophie']), w['trip']) == {}


def test_already_open_says_so(w):
    flight = w['booking'](checkin_opens_at=timezone.now() - timedelta(hours=2), starts_at=timezone.now() + timedelta(hours=20))
    s = _checkins(_client(w['sophie']), w['trip'])[_key(w, flight)]
    assert 'Der Online-Check-in ist schon offen' in s['reason']


def test_task_created_by_hand_counts(w):
    TripTask.objects.create(trip=w['trip'], title='Online Check-in Rückflug', due_date=w['opens'].date())
    assert _checkins(_client(w['sophie']), w['trip']) == {}
    # erledigt oder an einem anderen Tag zählt nicht
    TripTask.objects.update(status=TripTask.Status.DONE)
    assert _key(w) in _checkins(_client(w['sophie']), w['trip'])


def test_viewers_and_strangers_get_nothing_and_cannot_accept(w):
    assert _checkins(_client(w['lena']), w['trip']) == {}
    for user in (w['lena'], w['eve']):
        assert _client(user).post(URL + 'accept/', {'key': _key(w), 'action': 'create_task'}, format='json').status_code == 404
    assert TripTask.objects.count() == 0


def test_navigate_is_not_saved_and_dismiss_is_per_person(w):
    client = _client(w['sophie'])
    assert client.post(URL + 'accept/', {'key': _key(w), 'action': 'open_bookings'}, format='json').status_code == 400
    assert client.post(URL + 'dismiss/', {'key': _key(w)}, format='json').status_code in (200, 204)
    assert _checkins(client, w['trip']) == {}
    assert _key(w) in _checkins(_client(w['max']), w['trip'])


def test_cancelled_trip_suggests_nothing(w):
    Trip.objects.filter(pk=w['trip'].pk).update(status=Trip.Status.CANCELLED)
    assert _checkins(_client(w['sophie']), w['trip']) == {}
