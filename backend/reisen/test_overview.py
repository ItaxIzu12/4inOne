"""Reisen › Übersicht (05.12.2026, docs/travel/TRAVEL_OVERVIEW.md): früheste offene Fälligkeit je Reise."""

from datetime import date, timedelta

import pytest
from django.contrib.auth import get_user_model
from django.db import connection
from django.test.utils import CaptureQueriesContext
from rest_framework.test import APIClient

from reisen.models import Trip, TripParticipant, TripTask

BASE = '/api/v1/reisen/'
pytestmark = pytest.mark.django_db


def user(name):
    return get_user_model().objects.create_user(username=name, email=f'{name}@example.com', password='test-secret-234')


def api(u):
    client = APIClient(raise_request_exception=False)
    client.force_authenticate(u)
    return client


def trip_for(owner, title='Lissabon', days=30):
    start = date.today() + timedelta(days=days)
    trip = Trip.objects.create(owner=owner, title=title, destination=title, start_date=start, end_date=start + timedelta(days=4))
    TripParticipant.objects.create(trip=trip, user=owner, role=TripParticipant.Role.OWNER)
    return trip


def test_next_due_is_the_earliest_open_task_with_a_date():
    sophie = user('sophie')
    trip = trip_for(sophie)
    today = date.today()
    TripTask.objects.create(trip=trip, title='Erledigt, früh', due_date=today - timedelta(days=9), status=TripTask.Status.DONE)
    TripTask.objects.create(trip=trip, title='Ohne Termin')
    TripTask.objects.create(trip=trip, title='Visum', due_date=today - timedelta(days=2))
    TripTask.objects.create(trip=trip, title='Koffer', due_date=today + timedelta(days=20))
    client = api(sophie)
    expected = (today - timedelta(days=2)).isoformat()
    assert client.get(f'{BASE}trips/').json()[0]['tasks_next_due'] == expected
    assert client.get(f'{BASE}trips/{trip.pk}/').json()['tasks_next_due'] == expected


def test_next_due_is_null_without_open_dated_tasks():
    sophie = user('sophie')
    trip = trip_for(sophie)
    TripTask.objects.create(trip=trip, title='Ohne Termin')
    TripTask.objects.create(trip=trip, title='Fertig', due_date=date.today(), status=TripTask.Status.DONE)
    assert api(sophie).get(f'{BASE}trips/').json()[0]['tasks_next_due'] is None
    # Ohne Annotation (z. B. direkt nach dem Anlegen) zählt der Serializer selbst – gleiches Ergebnis
    from reisen.serializers import TripSerializer

    request = type('R', (), {'user': sophie})()
    assert TripSerializer(trip, context={'request': request}).data['tasks_next_due'] is None
    TripTask.objects.create(trip=trip, title='Pass', due_date=date(2030, 1, 5))
    assert TripSerializer(trip, context={'request': request}).data['tasks_next_due'] == '2030-01-05'


def test_next_due_adds_no_query_per_trip():
    sophie = user('sophie')
    client = api(sophie)
    trip_for(sophie, 'A')
    with CaptureQueriesContext(connection) as one:
        client.get(f'{BASE}trips/')
    for i in range(4):
        trip = trip_for(sophie, f'B{i}', days=40 + i)
        TripTask.objects.create(trip=trip, title='x', due_date=date.today())
    with CaptureQueriesContext(connection) as five:
        assert len(client.get(f'{BASE}trips/').json()) == 5
    assert len(five) == len(one)


def test_next_due_only_for_visible_trips():
    sophie, eve = user('sophie'), user('eve')
    trip = trip_for(sophie)
    TripTask.objects.create(trip=trip, title='Visum', due_date=date.today())
    assert api(eve).get(f'{BASE}trips/').json() == []
    assert api(eve).get(f'{BASE}trips/{trip.pk}/').status_code == 404
