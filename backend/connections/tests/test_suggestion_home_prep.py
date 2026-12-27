"""Travel TC6 (18.12.2026, docs/travel/TRAVEL_CONNECTION_ENGINE.md § 4): sieben Tage vor der Abreise und noch keine
Vorbereitungsaufgabe im eigenen Haushalt → Vorschlag „Zuhause vorbereiten“. Annehmen legt die empfohlenen Vorlagen
über `trip_home.create` an – dieselben Regeln wie die Karte, nie doppelt, nie für Kinder oder ohne Haushalt."""

from datetime import timedelta

import pytest
from django.contrib.auth import get_user_model
from django.utils import timezone
from rest_framework.test import APIClient

from connections import trip_home
from connections.models import TripHomeTask
from core.models import Household, HouseholdMembership
from haushalt.models import Task
from reisen.models import Trip, TripParticipant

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
    sophie, max_, lena, jonas, eve = (_user(n) for n in ('sophie', 'max', 'lena', 'jonas', 'eve'))
    home = Household.objects.create(name='Zuhause')
    HouseholdMembership.objects.create(user=sophie, household=home, role=HouseholdMembership.Role.ADMIN)
    HouseholdMembership.objects.create(user=max_, household=home)
    HouseholdMembership.objects.create(user=jonas, household=home, role=HouseholdMembership.Role.CHILD_ACCOUNT)
    other = Household.objects.create(name='Anderswo')
    HouseholdMembership.objects.create(user=lena, household=other, role=HouseholdMembership.Role.ADMIN)
    start = timezone.localdate() + timedelta(days=5)
    trip = Trip.objects.create(owner=sophie, title='Lissabon', destination='Lissabon', start_date=start,
                               end_date=start + timedelta(days=1), currency='EUR')  # zwei Tage
    TripParticipant.objects.create(trip=trip, user=sophie, role=TripParticipant.Role.OWNER)
    for user in (max_, lena, jonas):
        TripParticipant.objects.create(trip=trip, user=user, role=TripParticipant.Role.EDITOR)
    TripParticipant.objects.create(trip=trip, user=eve, role=TripParticipant.Role.VIEWER)
    return {'sophie': sophie, 'max': max_, 'lena': lena, 'jonas': jonas, 'eve': eve, 'trip': trip, 'home': home, 'other': other}


def _prep(client, trip):
    response = client.get(URL, {'trip': trip.pk})
    assert response.status_code == 200, response.data
    return {s['key']: s for s in response.data if s['kind'] == 'TRIP_HOME_PREP'}


def _key(w):
    return f'trip:{w["trip"].pk}:homeprep'


def test_detects_and_explains_with_recommended_templates_for_trip_length(w):
    s = _prep(_client(w['sophie']), w['trip'])[_key(w)]
    assert s['title'] == 'Zuhause vor der Abreise vorbereiten'
    # zwei Tage: Lebensmittel (ab 2) ja, Pflanzen (ab 3) nein
    assert s['detail']['templates'] == ['muell', 'lebensmittel', 'waesche', 'fenster']
    assert '„Lissabon“ beginnt in 5 Tagen' in s['reason'] and 'Empfohlen für 2 Tage: Müll entsorgen' in s['reason']
    assert 'Pflanzen' not in s['reason']
    assert [a['action'] for a in s['actions']] == ['create_home_prep', 'open_home_prep']
    assert s['actions'][0]['label'] == '4 empfohlene anlegen'


def test_accept_creates_household_tasks_once_and_the_suggestion_disappears_for_the_household(w):
    client = _client(w['max'])
    response = client.post(URL + 'accept/', {'key': _key(w), 'action': 'create_home_prep'}, format='json')
    assert response.status_code == 200, response.data
    assert response.data['detail'].startswith('4 Aufgaben für deinen Haushalt angelegt')
    tasks = Task.objects.filter(pk__in=response.data['household_task_ids'])
    assert {t.household_id for t in tasks} == {w['home'].pk} and tasks.count() == 4
    assert all(t.due_date <= w['trip'].start_date and t.due_date >= timezone.localdate() for t in tasks)
    assert set(TripHomeTask.objects.values_list('template', flat=True)) == {'muell', 'lebensmittel', 'waesche', 'fenster'}
    # Sophie ist im selben Haushalt: kein Vorschlag mehr; Lena (anderer Haushalt) bekommt ihn weiter
    assert _prep(_client(w['sophie']), w['trip']) == {}
    assert _key(w) in _prep(_client(w['lena']), w['trip'])
    assert client.post(URL + 'accept/', {'key': _key(w), 'action': 'create_home_prep'}, format='json').status_code == 404
    assert Task.objects.filter(household=w['home']).count() == 4


def test_one_template_by_hand_counts_as_prepared(w):
    trip_home.create(w['sophie'], w['trip'].pk, [{'key': 'fenster'}])
    assert _prep(_client(w['max']), w['trip']) == {}


def test_only_within_seven_days_and_not_started_or_cancelled(w):
    trip = w['trip']
    for days, expected in ((8, False), (7, True), (0, True), (-1, False)):
        start = timezone.localdate() + timedelta(days=days)
        Trip.objects.filter(pk=trip.pk).update(start_date=start, end_date=start + timedelta(days=3))
        assert bool(_prep(_client(w['sophie']), trip)) is expected, days
    Trip.objects.filter(pk=trip.pk).update(status=Trip.Status.CANCELLED)
    assert _prep(_client(w['sophie']), trip) == {}


def test_children_viewers_and_people_without_household_get_nothing(w):
    nobody = _user('nobody')
    TripParticipant.objects.create(trip=w['trip'], user=nobody, role=TripParticipant.Role.EDITOR)
    for user in (w['jonas'], w['eve'], nobody):
        assert _prep(_client(user), w['trip']) == {}
        assert _client(user).post(URL + 'accept/', {'key': _key(w), 'action': 'create_home_prep'}, format='json').status_code == 404
    assert Task.objects.count() == 0


def test_navigate_is_not_saved_and_dismiss_is_per_person(w):
    client = _client(w['sophie'])
    assert client.post(URL + 'accept/', {'key': _key(w), 'action': 'open_home_prep'}, format='json').status_code == 400
    assert client.post(URL + 'dismiss/', {'key': _key(w)}, format='json').status_code in (200, 204)
    assert _prep(client, w['trip']) == {}
    assert _key(w) in _prep(_client(w['max']), w['trip'])
