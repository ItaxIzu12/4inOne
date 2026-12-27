"""Leistung (Abschlussprüfung Reisen V1, 27.12.2026): Die Zahl der Datenbankabfragen hängt nicht an der Datenmenge.
Jede Liste wird mit wenigen und mit vielen Einträgen gelesen; die Zahl darf dabei nicht wachsen (kein N+1)."""

from datetime import timedelta

import pytest
from django.db import connection
from django.test.utils import CaptureQueriesContext

from reisen.models import PackingItem, TripParticipant
from reisen.test_flights import BASE, _bcbp, api, flight, people, trip_for  # noqa: F401 – Fixture people

pytestmark = pytest.mark.django_db

# Eigene Erinnerungen (trip-reminders/) gibt es nur je Reise, deshalb nicht hier.
LISTS = ['trips/', 'bookings/', 'flights/', 'documents/', 'ideas/', 'drafts/', 'expenses/', 'tasks/', 'events/',
         'packing-items/', 'participants/', 'budget-categories/', 'settlements/', 'checklist-templates/',
         'boarding-passes/']


def _fill(people, trips):
    client = api(people['sophie'])
    for _ in range(trips):
        trip = trip_for(people['sophie'], budget_amount=500)
        TripParticipant.objects.create(trip=trip, user=people['max'], role=TripParticipant.Role.EDITOR)
        day = str(trip.start_date + timedelta(days=1))
        PackingItem.objects.create(trip=trip, title='Pass')
        for path, body in (
            ('bookings/', flight(trip)),
            ('bookings/', {'trip': trip.pk, 'kind': 'STAY', 'title': 'Hotel', 'start_date': day, 'end_date': day}),
            ('tasks/', {'trip': trip.pk, 'title': 'Visum'}),
            ('expenses/', {'trip': trip.pk, 'title': 'Essen', 'amount': '20.00', 'category': 'TRANSPORT', 'date': day}),
            ('documents/', {'trip': trip.pk, 'title': 'Police', 'category': 'INSURANCE'}),
            ('ideas/', {'title': 'Park', 'kind': 'DESTINATION'}),
            ('drafts/', {'title': 'Irgendwann', 'destination': 'Rom'}),
            ('events/', {'trip': trip.pk, 'title': 'Museum', 'starts_local': f'{day}T10:00', 'timezone': 'Europe/Rome'}),
            ('budget-categories/', {'trip': trip.pk, 'category': 'FLUEGE', 'planned_amount': '100'}),
            ('settlements/', {'trip': trip.pk, 'from_user': people['max'].pk, 'to_user': people['sophie'].pk, 'amount': '5.00'}),
            ('checklist-templates/', {'kind': 'TASKS', 'title': f'Vorlage {trip.pk}', 'items': [{'title': 'Tickets'}]}),
            ('boarding-passes/', {'trip': trip.pk, 'format': 'QR', 'message': _bcbp(trip.start_date)}),
        ):
            res = client.post(f'{BASE}{path}', body, format='json')
            assert res.status_code == 201, (path, res.json())


def _queries(client, path):
    with CaptureQueriesContext(connection) as ctx:
        res = client.get(f'{BASE}{path}')
    assert res.status_code == 200, (path, res.status_code)
    assert len(res.json()) > 0, f'{path}: leer, die Messung wäre ohne Aussage'
    return len(ctx)


def test_no_list_needs_more_queries_when_there_is_more_data(people):
    client = api(people['sophie'])
    _fill(people, 2)
    few = {path: _queries(client, path) for path in LISTS}
    _fill(people, 8)
    many = {path: _queries(client, path) for path in LISTS}
    grown = {path: (few[path], many[path]) for path in LISTS if many[path] > few[path]}
    assert not grown, grown
