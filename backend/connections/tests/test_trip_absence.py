"""Reisen V2 Stufe 6 (02.12.2026): geplante Abwesenheit im Haushalt (TRIP_ABSENCE).

Opt-in pro Person und Reise. Die anderen im Haushalt sehen nur Name und Zeitraum — nie Titel, Ziel oder Mitreisende."""

from datetime import timedelta

import pytest
from django.contrib.auth import get_user_model
from django.utils import timezone
from rest_framework.test import APIClient

from connections.models import AutoKind
from core.models import Household, HouseholdMembership
from reisen.models import Trip, TripParticipant

pytestmark = pytest.mark.django_db

AUTO = '/api/v1/connections/auto/'
ABSENCES = f'{AUTO}household-absences/'


def _user(name):
    return get_user_model().objects.create_user(username=f'{name}@example.com', email=f'{name}@example.com',
                                                password='irrelevant-1A', first_name=name.capitalize())


def _client(user):
    client = APIClient()
    client.force_authenticate(user)
    return client


@pytest.fixture
def w():
    sophie, max_, lena, jonas = _user('sophie'), _user('max'), _user('lena'), _user('jonas')
    home = Household.objects.create(name='Zuhause')
    HouseholdMembership.objects.create(user=sophie, household=home, role=HouseholdMembership.Role.ADMIN)
    HouseholdMembership.objects.create(user=max_, household=home)
    other = Household.objects.create(name='Anderer')
    HouseholdMembership.objects.create(user=jonas, household=other, role=HouseholdMembership.Role.ADMIN)
    return {'sophie': sophie, 'max': max_, 'lena': lena, 'jonas': jonas, 'home': home}


def _trip(owner, start=3, length=4, **extra):
    today = timezone.localdate()
    trip = Trip.objects.create(owner=owner, title='Geheimes Wochenende', destination='Kopenhagen',
                               start_date=today + timedelta(days=start), end_date=today + timedelta(days=start + length), **extra)
    TripParticipant.objects.create(trip=trip, user=owner, role=TripParticipant.Role.OWNER)
    return trip


def _switch_on(user, trip, expect=201):
    r = _client(user).post(AUTO, {'kind': 'TRIP_ABSENCE', 'source_id': trip.pk}, format='json')
    assert r.status_code == expect, r.data
    return r.data


def test_nothing_appears_without_opt_in(w):
    _trip(w['sophie'])
    assert _client(w['max']).get(ABSENCES).json() == []


def test_household_sees_only_name_and_dates(w):
    trip = _trip(w['sophie'])
    state = _switch_on(w['sophie'], trip)
    assert 'Sophie unterwegs' in state['preview'] and 'Kopenhagen' not in state['preview']
    rows = _client(w['max']).get(ABSENCES).json()
    assert rows == [{'key': rows[0]['key'], 'name': 'Sophie', 'mine': False, 'start_date': trip.start_date.isoformat(),
                     'end_date': trip.end_date.isoformat(), 'away_now': False}]
    body = str(_client(w['max']).get(ABSENCES).content)
    assert 'Kopenhagen' not in body and 'Geheimes' not in body
    assert _client(w['sophie']).get(ABSENCES).json()[0]['mine'] is True
    # anderer Haushalt und Person ohne Haushalt sehen nichts
    assert _client(w['jonas']).get(ABSENCES).json() == []
    assert _client(w['lena']).get(ABSENCES).json() == []


def test_window_cancellation_and_leaving_the_household(w):
    soon, later, past = _trip(w['sophie']), _trip(w['sophie'], start=60), _trip(w['sophie'], start=-10, length=2)
    for trip in (soon, later, past):
        _switch_on(w['sophie'], trip)
    assert [r['start_date'] for r in _client(w['max']).get(ABSENCES).json()] == [soon.start_date.isoformat()]
    soon.status = Trip.Status.CANCELLED
    soon.save()
    assert _client(w['max']).get(ABSENCES).json() == []
    soon.status = Trip.Status.PLANNED
    soon.save()
    HouseholdMembership.objects.filter(user=w['sophie']).delete()
    assert _client(w['max']).get(ABSENCES).json() == []


def test_participant_can_share_own_absence_but_loses_it_when_removed(w):
    trip = _trip(w['jonas'])
    TripParticipant.objects.create(trip=trip, user=w['max'], role=TripParticipant.Role.VIEWER)
    _switch_on(w['max'], trip)
    rows = _client(w['sophie']).get(ABSENCES).json()
    assert [r['name'] for r in rows] == ['Max']
    TripParticipant.objects.filter(trip=trip, user=w['max']).delete()
    assert _client(w['sophie']).get(ABSENCES).json() == []


def test_stranger_cannot_switch_on_for_foreign_trip_and_no_household_is_explained(w):
    trip = _trip(w['jonas'])
    _switch_on(w['sophie'], trip, expect=404)
    own = _trip(w['lena'])
    states = _client(w['lena']).get(AUTO, {'source_type': 'TRIP', 'source_id': own.pk}).json()
    absence = next(s for s in states if s['kind'] == AutoKind.TRIP_ABSENCE)
    assert absence['problem'].startswith('Du bist in keinem Haushalt') and absence['available'] is True
