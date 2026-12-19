"""Travel R5: eigene Reiseerinnerungen (`TripReminder`, reisen/own_reminder_views.py).

Geprüft: nur für die Person selbst (auch mit Rolle „Ansehen“ anlegbar, fremde Erinnerungen und Reisen 404), Zeitpunkt
in der Zone der Reise bzw. eingetragenen Zone, keine Vergangenheit, Obergrenze; Glocke zum Zeitpunkt nur an die
Besitzerin, Push ohne ihren Text (Regeln § 3), Schalter „Eigene Erinnerungen“, Nachholen bis 24 Stunden, abgesagte
Reise und verlassene Reise lösen nichts aus, Datenexport.
"""

from __future__ import annotations

from datetime import date, datetime, timedelta
from datetime import timezone as dt_timezone
from unittest import mock

import pytest
from django.contrib.auth import get_user_model
from rest_framework.test import APIClient

from core.models import Notification, PushSubscription, UserPreference
from reisen import reminders
from reisen.models import Trip, TripParticipant, TripReminder
from reisen.push_reminders import send_due

UTC = dt_timezone.utc
URL = '/api/v1/reisen/trip-reminders/'
NOW = datetime(2027, 5, 1, 8, 0, tzinfo=UTC)

pytestmark = pytest.mark.django_db


def _user(name):
    return get_user_model().objects.create_user(username=f'{name}@example.com', email=f'{name}@example.com', password='irrelevant-1A')


def _client(user):
    client = APIClient()
    client.force_authenticate(user)
    return client


def _trip(owner, viewers=(), tz='Europe/Lisbon'):
    trip = Trip.objects.create(owner=owner, title='Lissabon', start_date=date(2027, 6, 11), end_date=date(2027, 6, 16), timezone=tz)
    TripParticipant.objects.create(trip=trip, user=owner, role=TripParticipant.Role.OWNER)
    for user in viewers:
        TripParticipant.objects.create(trip=trip, user=user, role=TripParticipant.Role.VIEWER)
    return trip


@pytest.fixture(autouse=True)
def frozen_now():
    with mock.patch('reisen.own_reminder_views.timezone.now', return_value=NOW):
        yield


def _create(client, trip, **extra):
    body = {'trip': trip.pk, 'title': 'Tram-Ticket kaufen', 'date': '2027-05-10', 'time': '19:30', **extra}
    return client.post(URL, body, format='json')


def test_create_in_trip_zone_and_list_only_mine():
    anna, ben = _user('anna'), _user('ben')
    trip = _trip(anna, viewers=[ben])
    response = _create(_client(anna), trip, note='  Automat am Bahnhof  ')
    assert response.status_code == 201, response.json()
    body = response.json()
    assert body['timezone'] == 'Europe/Lisbon' and body['time'] == '19:30' and body['note'] == 'Automat am Bahnhof'
    # 19:30 Lissabon (Sommerzeit, UTC+1) = 18:30 UTC
    assert datetime.fromisoformat(body['remind_at'].replace('Z', '+00:00')) == datetime(2027, 5, 10, 18, 30, tzinfo=UTC)
    assert response['Cache-Control'] == 'no-store'
    # Ben (nur „Ansehen“) darf eigene anlegen und sieht nur seine
    assert _create(_client(ben), trip, title='Sonnencreme').status_code == 201
    titles = lambda user: [r['title'] for r in _client(user).get(URL, {'trip': trip.pk}).json()]  # noqa: E731
    assert titles(anna) == ['Tram-Ticket kaufen']
    assert titles(ben) == ['Sonnencreme']


def test_own_zone_and_server_zone_without_trip_zone():
    anna = _user('anna')
    trip = _trip(anna, tz='')
    body = _create(_client(anna), trip, timezone='Asia/Tokyo', time='09:00').json()
    assert body['timezone'] == 'Asia/Tokyo'
    assert datetime.fromisoformat(body['remind_at'].replace('Z', '+00:00')) == datetime(2027, 5, 10, 0, 0, tzinfo=UTC)
    body = _create(_client(anna), trip, time='09:00').json()
    assert body['timezone'] == 'Europe/Berlin'  # Zone des Servers (settings.TIME_ZONE)


@pytest.mark.parametrize('extra, field', [
    ({'title': ''}, 'title'),
    ({'title': 'x' * 121}, 'title'),
    ({'date': '2027-04-30'}, 'time'),  # Vergangenheit
    ({'date': '2031-01-01'}, 'date'),  # mehr als drei Jahre
    ({'time': '25:00'}, 'time'),
    ({'timezone': 'Mars/Olympus'}, 'timezone'),
    ({'note': 'x' * 241}, 'note'),
])
def test_invalid_input(extra, field):
    anna = _user('anna')
    response = _create(_client(anna), _trip(anna), **extra)
    assert response.status_code == 400
    assert field in response.json()


def test_foreign_trips_and_foreign_reminders_are_404():
    anna, eve = _user('anna'), _user('eve')
    trip = _trip(anna)
    assert _create(_client(eve), trip).status_code in (400, 404)
    assert not TripReminder.objects.exists()
    rid = _create(_client(anna), trip).json()['id']
    eve_client = _client(eve)
    assert eve_client.get(f'{URL}{rid}/').status_code == 404
    assert eve_client.patch(f'{URL}{rid}/', {'title': 'gehackt'}, format='json').status_code == 404
    assert eve_client.delete(f'{URL}{rid}/').status_code == 404
    assert eve_client.get(URL, {'trip': trip.pk}).json() == []
    assert _client(anna).get(URL).status_code == 400  # ohne Reise keine Liste
    assert _client(anna).delete(f'{URL}{rid}/').status_code == 204


def test_update_keeps_trip_and_checks_time_only_when_changed():
    anna = _user('anna')
    trip, other = _trip(anna), _trip(anna)
    rid = _create(_client(anna), trip).json()['id']
    client = _client(anna)
    assert client.patch(f'{URL}{rid}/', {'trip': other.pk}, format='json').status_code == 400
    response = client.patch(f'{URL}{rid}/', {'time': '20:00'}, format='json')
    assert response.status_code == 200 and response.json()['time'] == '20:00'
    # Zeitpunkt vorbei, nur der Titel ändert sich: erlaubt
    with mock.patch('reisen.own_reminder_views.timezone.now', return_value=datetime(2027, 5, 12, tzinfo=UTC)):
        assert client.patch(f'{URL}{rid}/', {'title': 'Neu'}, format='json').status_code == 200


def test_limit_per_trip():
    anna = _user('anna')
    trip = _trip(anna)
    with mock.patch('reisen.own_reminder_views.MAX_PER_TRIP', 2):
        client = _client(anna)
        assert _create(client, trip).status_code == 201
        assert _create(client, trip).status_code == 201
        response = _create(client, trip)
    assert response.status_code == 400 and 'Höchstens 2' in response.json()['detail']


def _reminder(trip, owner, at, title='Tram-Ticket kaufen', tz='Europe/Lisbon'):
    local = at.astimezone(__import__('zoneinfo').ZoneInfo(tz))
    return TripReminder.objects.create(trip=trip, owner=owner, title=title, local_date=local.date(), local_time=local.time(),
                                       timezone=tz, remind_at=at, note='geheim')


def _bell(user):
    rows = list(Notification.objects.filter(user=user, kind=Notification.Kind.REMINDER))
    return rows, reminders.notices(user, rows)


def test_bell_at_the_time_only_for_the_owner_with_title_but_without_note():
    anna, ben = _user('anna'), _user('ben')
    trip = _trip(anna, viewers=[ben])
    at = datetime(2027, 5, 10, 18, 30, tzinfo=UTC)
    _reminder(trip, anna, at)
    assert reminders.deliver_inapp(at - timedelta(minutes=5))['created'] == 0  # noch nicht fällig
    assert reminders.deliver_inapp(at + timedelta(minutes=2))['created'] == 1
    assert reminders.deliver_inapp(at + timedelta(minutes=7))['skipped'] == 1  # nie doppelt
    rows, notices = _bell(anna)
    notice = notices[rows[0].pk]
    assert notice['title'] == 'Deine Reiseerinnerung'
    assert notice['text'] == 'Tram-Ticket kaufen – 10.05. um 19:30 Uhr Ortszeit Lisbon.'
    assert notice['query'] == {'trip': trip.pk, 'tab': 'planung'}
    assert 'geheim' not in str(notice)
    assert _bell(ben)[0] == []


def test_push_without_own_text_and_switchable():
    anna = _user('anna')
    trip = _trip(anna)
    at = datetime(2027, 5, 10, 18, 30, tzinfo=UTC)
    _reminder(trip, anna, at, title='PIN 1234 für den Safe')
    PushSubscription.objects.create(user=anna, endpoint='https://push.example/a', p256dh='k', auth='a')
    sent = []
    with mock.patch('reisen.push_reminders.webpush.enabled', return_value=True), \
            mock.patch('reisen.push_reminders.deliver', side_effect=lambda sub, payload, urgency: sent.append(payload.decode()) or True):
        send_due(at + timedelta(minutes=1))
    assert len(sent) == 1
    assert 'Deine Reiseerinnerung' in sent[0] and 'Lissabon' in sent[0] and '19:30' in sent[0]
    assert 'PIN' not in sent[0] and 'geheim' not in sent[0]
    # Schalter „Eigene Erinnerungen“: Glocke aus → keine Zeile
    UserPreference.objects.create(user=anna, travel_reminders={'custom': {'inapp': False}})
    assert reminders.deliver_inapp(at + timedelta(minutes=1))['created'] == 0


def test_catch_up_24_hours_then_expired_and_no_reminder_for_cancelled_or_left_trips():
    anna, ben = _user('anna'), _user('ben')
    trip = _trip(anna, viewers=[ben])
    at = datetime(2027, 5, 10, 18, 30, tzinfo=UTC)
    _reminder(trip, anna, at)
    stats = reminders.deliver_inapp(at + timedelta(hours=25))
    assert stats['created'] == 0  # außerhalb des Rückblicks
    assert reminders.deliver_inapp(at + timedelta(hours=20))['created'] == 1  # nachgeholt
    Notification.objects.filter(user=anna).update(created_at=at + timedelta(hours=20))  # Zeilen tragen die echte Uhrzeit
    rows, notices = _bell(anna)
    assert notices[rows[0].pk]['late'] is True

    cancelled = _trip(anna)
    cancelled.status = Trip.Status.CANCELLED
    cancelled.save()
    _reminder(cancelled, anna, at + timedelta(hours=1))
    assert reminders.deliver_inapp(at + timedelta(hours=1, minutes=1))['created'] == 0

    _reminder(trip, ben, at + timedelta(hours=2), title='Bens Erinnerung')
    TripParticipant.objects.filter(trip=trip, user=ben).delete()  # Ben verlässt die Reise
    assert reminders.deliver_inapp(at + timedelta(hours=2, minutes=1))['created'] == 0


def test_export_contains_only_own_reminders():
    from datenexport.export import build_export  # noqa: PLC0415

    anna, ben = _user('anna'), _user('ben')
    trip = _trip(anna, viewers=[ben])
    _reminder(trip, anna, datetime(2027, 5, 10, 18, 30, tzinfo=UTC), title='Annas')
    _reminder(trip, ben, datetime(2027, 5, 10, 18, 30, tzinfo=UTC), title='Bens')
    import json
    import zipfile

    handle, _, _ = build_export(anna)
    handle.seek(0)
    rows = json.loads(zipfile.ZipFile(handle).read('reisen.json'))['meine_erinnerungen']
    assert [r['title'] for r in rows] == ['Annas']
