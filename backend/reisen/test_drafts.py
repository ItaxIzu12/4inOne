"""Reisen V2 E5 (03.12.2026, docs/DECISIONS.md D36): Reise-Entwürfe ohne Zeitraum."""

from datetime import date, timedelta

import pytest
from django.contrib.auth import get_user_model
from django.db import IntegrityError, transaction
from django.utils import timezone
from rest_framework.test import APIClient

from reisen.models import Trip, TripIdea, TripParticipant

BASE = '/api/v1/reisen/'
pytestmark = pytest.mark.django_db


def user(name):
    return get_user_model().objects.create_user(username=name, email=f'{name}@example.com', password='test-secret-234')


def api(u):
    client = APIClient(raise_request_exception=False)
    client.force_authenticate(u)
    return client


@pytest.fixture
def sophie():
    return user('sophie')


def _draft(client, **extra):
    response = client.post(f'{BASE}drafts/', {'title': 'Japan', 'destination': 'Tokio', 'budget_amount': '4000.00', **extra}, format='json')
    assert response.status_code == 201, response.content
    return response.json()


def test_draft_has_no_dates_and_stays_out_of_every_dated_view(sophie):
    client = api(sophie)
    draft = _draft(client, notes='Kirschblüte')
    assert draft['currency'] == 'EUR' and draft['idea_count'] == 0
    stored = Trip.with_drafts.get(pk=draft['id'])
    assert stored.status == Trip.Status.DRAFT and stored.start_date is None and stored.end_date is None
    # Kein Teil der App, der mit Daten rechnet, sieht den Entwurf
    assert not Trip.objects.filter(pk=draft['id']).exists()
    assert client.get(f'{BASE}trips/').json() == []
    assert client.get(f'{BASE}trips/{draft["id"]}/').status_code == 404
    assert client.get(f'{BASE}flights/').status_code == 200
    assert not TripParticipant.objects.filter(trip_id=draft['id']).exists()
    assert [d['title'] for d in client.get(f'{BASE}drafts/').json()] == ['Japan']


def test_draft_cannot_get_content_before_it_has_dates(sophie):
    client = api(sophie)
    draft = _draft(client)
    for path, body in (('packing-items/', {'title': 'Pass'}), ('tasks/', {'title': 'Visum'}),
                       ('expenses/', {'title': 'Flug', 'amount': '10.00', 'currency': 'EUR', 'date': timezone.localdate().isoformat()})):
        response = client.post(f'{BASE}{path}', {'trip': draft['id'], **body}, format='json')
        assert response.status_code in (400, 403, 404), (path, response.status_code)


def test_plan_turns_the_draft_into_a_trip_and_keeps_its_ideas(sophie):
    client = api(sophie)
    draft = _draft(client)
    idea = client.post(f'{BASE}ideas/', {'title': 'Fushimi Inari', 'kind': 'SIGHT', 'trip': draft['id']}, format='json').json()
    assert idea['trip'] == draft['id'] and idea['trip_is_draft'] is True and idea['trip_title'] == 'Japan'
    assert client.get(f'{BASE}drafts/{draft["id"]}/').json()['idea_count'] == 1

    start = timezone.localdate() + timedelta(days=60)
    response = client.post(f'{BASE}drafts/{draft["id"]}/plan/', {'start_date': start.isoformat(), 'end_date': (start + timedelta(days=13)).isoformat(),
                                                                 'timezone': 'Asia/Tokyo'}, format='json')
    assert response.status_code == 200, response.content
    trip = response.json()
    assert (trip['id'], trip['status'], trip['start_date'], trip['timezone'], trip['budget_amount']) == (draft['id'], 'PLANNED', start.isoformat(), 'Asia/Tokyo', '4000.00')
    assert trip['my_role'] == 'OWNER'
    assert client.get(f'{BASE}drafts/').json() == []
    assert [t['id'] for t in client.get(f'{BASE}trips/').json()] == [draft['id']]
    assert TripIdea.objects.get(pk=idea['id']).trip_id == draft['id']
    assert client.get(f'{BASE}ideas/{idea["id"]}/').json()['trip_is_draft'] is False


def test_plan_checks_dates_and_destination(sophie):
    client = api(sophie)
    draft = _draft(client, destination='')
    today = timezone.localdate()
    url = f'{BASE}drafts/{draft["id"]}/plan/'
    assert 'destination' in client.post(url, {'start_date': today.isoformat(), 'end_date': today.isoformat()}, format='json').json()
    client.patch(f'{BASE}drafts/{draft["id"]}/', {'destination': 'Kyoto'}, format='json')
    assert 'start_date' in client.post(url, {'start_date': (today - timedelta(days=1)).isoformat(), 'end_date': today.isoformat()}, format='json').json()
    assert 'end_date' in client.post(url, {'start_date': today.isoformat(), 'end_date': (today - timedelta(days=1)).isoformat()}, format='json').json()
    assert 'timezone' in client.post(url, {'start_date': today.isoformat(), 'end_date': today.isoformat(), 'timezone': 'Mars/Olympus'}, format='json').json()
    assert Trip.with_drafts.get(pk=draft['id']).status == Trip.Status.DRAFT


def test_drafts_are_private(sophie):
    max_ = user('max')
    draft = _draft(api(sophie))
    other = api(max_)
    assert other.get(f'{BASE}drafts/').json() == []
    for method in ('get', 'patch', 'delete'):
        assert getattr(other, method)(f'{BASE}drafts/{draft["id"]}/', {}, format='json').status_code == 404
    assert other.post(f'{BASE}drafts/{draft["id"]}/plan/', {'start_date': '2030-01-01', 'end_date': '2030-01-02'}, format='json').status_code == 404
    # Auch eine fremde Idee kann nicht an Sophies Entwurf gehängt werden
    assert other.post(f'{BASE}ideas/', {'title': 'X', 'trip': draft['id']}, format='json').status_code == 400


def test_a_trip_never_becomes_a_draft_and_needs_its_dates(sophie):
    client = api(sophie)
    start = timezone.localdate() + timedelta(days=5)
    trip = client.post(f'{BASE}trips/', {'title': 'Rom', 'destination': 'Rom', 'start_date': start.isoformat(),
                                         'end_date': start.isoformat()}, format='json').json()
    assert 'status' in client.patch(f'{BASE}trips/{trip["id"]}/', {'status': 'DRAFT'}, format='json').json()
    assert 'start_date' in client.patch(f'{BASE}trips/{trip["id"]}/', {'start_date': None}, format='json').json()
    assert 'start_date' in client.post(f'{BASE}trips/', {'title': 'Ohne', 'destination': 'Rom'}, format='json').json()


def test_database_guards_the_rule(sophie):
    with transaction.atomic(), pytest.raises(IntegrityError):
        Trip.with_drafts.create(owner=sophie, title='Kaputt', status=Trip.Status.PLANNED)
    with transaction.atomic(), pytest.raises(IntegrityError):
        Trip.with_drafts.create(owner=sophie, title='Kaputt', status=Trip.Status.DRAFT, start_date=date(2030, 1, 1), end_date=date(2030, 1, 2))


def test_deleting_a_draft_keeps_its_ideas(sophie):
    client = api(sophie)
    draft = _draft(client)
    idea = client.post(f'{BASE}ideas/', {'title': 'Onsen', 'trip': draft['id']}, format='json').json()
    assert client.delete(f'{BASE}drafts/{draft["id"]}/').status_code == 204
    assert TripIdea.objects.get(pk=idea['id']).trip_id is None
