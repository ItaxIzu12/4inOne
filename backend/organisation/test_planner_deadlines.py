"""Planner Phase 09 (11.12.2026): Fristen aus Projekten & Zielen für Kalender und Übersicht
(GET /organisation/deadlines/). Doku: docs/planner/09-time-coordination.md."""

from datetime import date

import pytest
from django.contrib.auth import get_user_model
from django.utils import timezone
from rest_framework.test import APIClient

from connections.models import Connection, ObjectType
from finanzen.models import SavingsGoal
from organisation.models import Milestone, PersonalProject

pytestmark = pytest.mark.django_db

URL = '/api/v1/organisation/deadlines/'
RANGE = {'start': '2027-01-01', 'end': '2027-01-31'}


def _user(name):
    return get_user_model().objects.create_user(username=f'{name}@example.com', email=f'{name}@example.com', password='irrelevant-1A')


def _client(user):
    client = APIClient()
    client.force_authenticate(user)
    return client


@pytest.fixture
def anna():
    return _user('anna')


@pytest.fixture
def dora():
    return _user('dora')


def _project(owner, title='Umzug', **extra):
    return PersonalProject.objects.create(owner=owner, title=title, **extra)


def test_target_dates_and_open_milestones_in_range_sorted(anna):
    umzug = _project(anna, target_date=date(2027, 1, 20), color='green')
    lauf = _project(anna, title='Halbmarathon', kind=PersonalProject.Kind.GOAL, target_date=date(2027, 3, 1))
    Milestone.objects.create(project=umzug, title='Kartons packen', due_date=date(2027, 1, 20), position=1)
    Milestone.objects.create(project=umzug, title='Wohnung kündigen', due_date=date(2027, 1, 5), position=0)
    Milestone.objects.create(project=umzug, title='Erledigt', due_date=date(2027, 1, 6), done_at=timezone.now())
    Milestone.objects.create(project=umzug, title='Ohne Datum')
    Milestone.objects.create(project=lauf, title='15 km', due_date=date(2027, 1, 12))
    Milestone.objects.create(project=lauf, title='Zu spät', due_date=date(2027, 2, 2))

    response = _client(anna).get(URL, RANGE)

    assert response.status_code == 200
    assert response['Cache-Control'] == 'no-store'
    rows = response.json()
    assert [(r['date'], r['kind'], r['title']) for r in rows] == [
        ('2027-01-05', 'MILESTONE', 'Wohnung kündigen'),
        ('2027-01-12', 'MILESTONE', '15 km'),
        ('2027-01-20', 'PROJECT_TARGET', 'Umzug'),
        ('2027-01-20', 'MILESTONE', 'Kartons packen'),
    ]
    assert rows[2] == {
        'key': f'p{umzug.pk}', 'kind': 'PROJECT_TARGET', 'date': '2027-01-20', 'title': 'Umzug', 'milestone_id': None,
        'project_id': umzug.pk, 'project_title': 'Umzug', 'project_kind': 'PROJECT', 'project_color': 'green',
    }
    assert rows[1]['project_kind'] == 'GOAL' and rows[1]['project_title'] == 'Halbmarathon'


@pytest.mark.parametrize('change', [
    {'status': PersonalProject.Status.PAUSED},
    {'status': PersonalProject.Status.COMPLETED, 'completed_at': '2026-12-01T10:00:00Z'},
    {'status': PersonalProject.Status.CANCELLED},
    {'archived_at': '2026-12-01T10:00:00Z'},
])
def test_only_running_projects_bring_deadlines(anna, change):
    project = _project(anna, target_date=date(2027, 1, 20), **change)
    Milestone.objects.create(project=project, title='Kartons packen', due_date=date(2027, 1, 10))
    assert _client(anna).get(URL, RANGE).json() == []


def test_deadlines_are_private(anna, dora):
    project = _project(dora, target_date=date(2027, 1, 20))
    Milestone.objects.create(project=project, title='Geheim', due_date=date(2027, 1, 10))
    assert _client(anna).get(URL, RANGE).json() == []
    assert APIClient().get(URL, RANGE).status_code in (401, 403)


@pytest.mark.parametrize('params', [
    {},
    {'start': '2027-01-01'},
    {'start': 'morgen', 'end': '2027-01-31'},
    {'start': '2027-01-31', 'end': '2027-01-01'},
    {'start': '2027-01-01', 'end': '2028-03-01'},
])
def test_range_is_required_and_bounded(anna, params):
    assert _client(anna).get(URL, params).status_code == 400


def test_deadlines_are_computed_not_stored_and_follow_the_project(anna):
    project = _project(anna, target_date=date(2027, 1, 20))
    client = _client(anna)
    assert [r['date'] for r in client.get(URL, RANGE).json()] == ['2027-01-20']
    project.target_date = date(2027, 1, 25)
    project.save()
    assert [r['date'] for r in client.get(URL, RANGE).json()] == ['2027-01-25']  # verschoben, nicht verdoppelt
    from organisation.models import PersonalEvent
    assert PersonalEvent.objects.filter(owner=anna).count() == 0


def test_project_candidates_put_fitting_trip_goals_first(anna):
    """Verknüpfen über die Connection Engine (Phase 02-Paare): passende Sparziele stehen in der Auswahl oben."""
    from decimal import Decimal

    project = _project(anna, title='Umzug', target_date=date(2027, 1, 31))
    near = SavingsGoal.objects.create(owner=anna, title='Kaution', target_amount=Decimal('1500'), target_date=date(2027, 1, 15))
    SavingsGoal.objects.create(owner=anna, title='Badmintonschuhe', target_amount=Decimal('150'))
    rows = _client(anna).get('/api/v1/connections/candidates/', {
        'object_type': ObjectType.PROJECT, 'object_id': project.pk, 'target_type': ObjectType.SAVINGS_GOAL,
    }).json()
    assert [(r['title'], r['fits']) for r in rows] == [('Kaution', True), ('Badmintonschuhe', False)]
    created = _client(anna).post('/api/v1/connections/', {
        'source_type': ObjectType.PROJECT, 'source_id': project.pk, 'target_type': ObjectType.SAVINGS_GOAL, 'target_id': near.pk,
    }, format='json')
    assert created.status_code == 201, created.content
    assert Connection.objects.count() == 1
