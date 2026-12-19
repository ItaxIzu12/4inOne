"""Travel R4: Einstellungen je Erinnerungsart, Glocke und Push getrennt (reisen/reminder_prefs.py).

Geprüft: Standards aus den Regeln § 2, Speichern nur von Abweichungen, alte Push-Felder als einzige Quelle für
Check-in/Abfahrt/Abreise (auch über /push/preferences/), Prüfung der Eingaben, nur eigene Einstellungen, Glocke und
Push halten sich an die Schalter, Push-Texte ohne Details (Regeln § 3) und gleiche Empfänger wie die Glocke.
"""

from __future__ import annotations

from datetime import date, datetime, time
from datetime import timezone as dt_timezone
from unittest import mock

import pytest
from django.contrib.auth import get_user_model
from rest_framework.test import APIClient

from core.models import Notification, PushSubscription, UserPreference
from reisen import reminders
from reisen.models import Trip, TripBooking, TripEvent, TripParticipant, TripTask, TravelDocument
from reisen.push_reminders import send_due

UTC = dt_timezone.utc
URL = '/api/v1/reisen/reminder-settings/'

pytestmark = pytest.mark.django_db


def _user(name):
    return get_user_model().objects.create_user(username=f'{name}@example.com', email=f'{name}@example.com', password='irrelevant-1A')


def _client(user):
    client = APIClient()
    client.force_authenticate(user)
    return client


def _trip(owner, editors=(), viewers=(), start=date(2027, 5, 11), end=date(2027, 5, 16)):
    trip = Trip.objects.create(owner=owner, title='Lissabon', start_date=start, end_date=end)
    TripParticipant.objects.create(trip=trip, user=owner, role=TripParticipant.Role.OWNER)
    for user in editors:
        TripParticipant.objects.create(trip=trip, user=user, role=TripParticipant.Role.EDITOR)
    for user in viewers:
        TripParticipant.objects.create(trip=trip, user=user, role=TripParticipant.Role.VIEWER)
    return trip


def _push(now, *users):
    for i, user in enumerate(users):
        PushSubscription.objects.create(user=user, endpoint=f'https://push.example/{user.pk}-{i}', p256dh='k', auth='a')
    sent = []

    def fake(sub, payload, urgency):
        sent.append((sub.user.username.split('@')[0], payload.decode()))
        return True

    with mock.patch('reisen.push_reminders.webpush.enabled', return_value=True), \
            mock.patch('reisen.push_reminders.deliver', side_effect=fake):
        stats = send_due(now)
    return stats, sent


def test_defaults_follow_the_rules_and_need_login():
    anna = _user('anna')
    assert APIClient().get(URL).status_code in (401, 403)
    body = _client(anna).get(URL).json()
    assert [k['key'] for k in body['kinds']] == ['tripstart', 'checkin', 'departure', 'stayin', 'stayout', 'car', 'event', 'preptask', 'document', 'custom']
    assert body['settings']['checkin'] == {'inapp': True, 'push': True}
    assert body['settings']['stayin'] == {'inapp': True, 'push': False}
    assert body['settings']['document'] == {'inapp': True, 'push': False}
    assert not UserPreference.objects.filter(user=anna).exists()  # Lesen legt nichts an


def test_patch_stores_only_differences_and_legacy_push_fields_stay_the_source():
    anna = _user('anna')
    client = _client(anna)
    response = client.patch(URL, {'stayin': {'push': True}, 'event': {'inapp': False}, 'checkin': {'push': False}}, format='json')
    assert response.status_code == 200
    assert response['Cache-Control'] == 'no-store'
    settings = response.json()['settings']
    assert settings['stayin'] == {'inapp': True, 'push': True}
    assert settings['event'] == {'inapp': False, 'push': False}
    assert settings['checkin'] == {'inapp': True, 'push': False}
    pref = UserPreference.objects.get(user=anna)
    assert pref.travel_reminders == {'stayin': {'push': True}, 'event': {'inapp': False}}
    assert pref.push_checkin is False  # alte Quelle, kein zweiter Wert im JSON
    # Zurück auf den Standard räumt den Eintrag weg
    client.patch(URL, {'stayin': {'push': False}, 'event': {'inapp': True}}, format='json')
    pref.refresh_from_db()
    assert pref.travel_reminders == {}
    # Das alte Profil-Endpoint schaltet dasselbe Feld
    assert client.patch('/api/v1/push/preferences/', {'checkin': True}, format='json').status_code == 200
    assert client.get(URL).json()['settings']['checkin']['push'] is True


@pytest.mark.parametrize('body', [
    {}, [], {'hotel': {'push': True}}, {'stayin': {'email': True}}, {'stayin': {'push': 'ja'}}, {'stayin': True}, {'stayin': {}},
])
def test_invalid_input_is_rejected(body):
    anna = _user('anna')
    response = _client(anna).patch(URL, body, format='json')
    assert response.status_code == 400
    assert not UserPreference.objects.filter(user=anna).exists()


def test_settings_are_per_person():
    anna, ben = _user('anna'), _user('ben')
    _client(anna).patch(URL, {'tripstart': {'inapp': False}}, format='json')
    assert _client(ben).get(URL).json()['settings']['tripstart']['inapp'] is True


def test_bell_respects_inapp_switch():
    anna, ben = _user('anna'), _user('ben')
    trip = _trip(anna, viewers=[ben])
    TripEvent.objects.create(trip=trip, title='Fado', starts_at=datetime(2027, 5, 10, 9, 0, tzinfo=UTC), timezone='UTC')
    _client(ben).patch(URL, {'event': {'inapp': False}}, format='json')
    reminders.deliver_inapp(datetime(2027, 5, 10, 8, 0, tzinfo=UTC))
    assert set(Notification.objects.filter(topic='EVENT').values_list('user__username', flat=True)) == {'anna@example.com'}


def test_push_respects_switch_with_safe_texts():
    anna, ben = _user('anna'), _user('ben')
    trip = _trip(anna, viewers=[ben])
    TripBooking.objects.create(trip=trip, kind=TripBooking.Kind.STAY, title='Hotel Secreto', start_date=date(2027, 5, 10),
                               start_time=time(11, 0), start_tz='Europe/Lisbon', starts_at=datetime(2027, 5, 10, 10, 0, tzinfo=UTC),
                               address='Rua Escondida 7', status=TripBooking.Status.CONFIRMED, created_by=anna)
    _client(anna).patch(URL, {'stayin': {'push': True}}, format='json')
    stats, sent = _push(datetime(2027, 5, 10, 7, 0, tzinfo=UTC), anna, ben)
    assert stats['sent'] == 1
    assert [who for who, _ in sent] == ['anna']  # Ben: Standard „Push aus“
    text = sent[0][1]
    assert 'Check-in in der Unterkunft' in text and 'Lissabon' in text and '11:00 Uhr Ortszeit' in text
    assert 'Hotel Secreto' not in text and 'Rua Escondida' not in text


def test_document_push_names_no_document_and_reaches_only_the_owner():
    anna, ben = _user('anna'), _user('ben')
    trip = _trip(anna, viewers=[ben])
    for user in (anna, ben):
        _client(user).patch(URL, {'document': {'push': True}}, format='json')
    TravelDocument.objects.create(owner=anna, trip=trip, title='Reisepass C01X00T47', valid_until=date(2027, 5, 14))
    stats, sent = _push(datetime(2027, 4, 11, 7, 0, tzinfo=UTC), anna, ben)  # 30 Tage vor Beginn, 09:00 Berlin
    assert [who for who, _ in sent] == ['anna']
    assert 'Ein Reisedokument läuft bald ab' in sent[0][1]
    assert 'Reisepass' not in sent[0][1] and 'C01X00T47' not in sent[0][1]


def test_task_push_without_assignee_only_for_editors():
    anna, eva, vik = _user('anna'), _user('eva'), _user('vik')
    trip = _trip(anna, editors=[eva], viewers=[vik])
    TripTask.objects.create(trip=trip, title='Adapter kaufen', due_date=date(2027, 5, 10), due_time=time(9, 0))
    for user in (anna, eva, vik):
        _client(user).patch(URL, {'preptask': {'push': True}}, format='json')
    _, sent = _push(datetime(2027, 5, 10, 7, 0, tzinfo=UTC), anna, eva, vik)  # 09:00 Server-/Reisezone Berlin
    assert sorted(who for who, _ in sent) == ['anna', 'eva']
    assert all('Adapter' not in text for _, text in sent)


def test_departure_push_switch_still_works_through_legacy_field():
    anna = _user('anna')
    trip = _trip(anna)
    TripBooking.objects.create(trip=trip, kind=TripBooking.Kind.FERRY, title='Fähre', start_date=date(2027, 5, 10),
                               start_time=time(9, 0), start_tz='UTC', starts_at=datetime(2027, 5, 10, 9, 0, tzinfo=UTC),
                               from_place='Lissabon', to_place='Cacilhas', created_by=anna)
    _client(anna).patch(URL, {'departure': {'push': False}}, format='json')
    assert UserPreference.objects.get(user=anna).push_departure is False
    stats, sent = _push(datetime(2027, 5, 10, 8, 0, tzinfo=UTC), anna)
    assert sent == [] and stats['due'] == 1
