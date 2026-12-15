"""Planner Phase 08 (11.12.2026): Projekte & Ziele – nächster Meilenstein, Archiv nur lesbar, Reihenfolge der
Meilensteine, Fortschritt aus Aufgaben, Isolation. Grundlagen (CRUD, Status, Filter, Löschen): test_planner_api.py.
Doku: docs/planner/08-projects.md."""

import pytest
from django.contrib.auth import get_user_model
from rest_framework.test import APIClient

from organisation.models import Milestone, PersonalProject, PersonalTask

pytestmark = pytest.mark.django_db

BASE = '/api/v1/organisation/'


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


def _project(owner, **extra):
    return PersonalProject.objects.create(owner=owner, title=extra.pop('title', 'Umzug'), **extra)


def test_next_milestone_is_the_first_open_one_in_order(anna):
    project = _project(anna)
    Milestone.objects.create(project=project, title='Kartons', position=0, done_at='2026-12-01T10:00:00Z')
    Milestone.objects.create(project=project, title='Ummelden', position=2, due_date='2027-01-10')
    Milestone.objects.create(project=project, title='Wohnung kündigen', position=1)
    data = _client(anna).get(f'{BASE}projects/{project.pk}/').json()
    assert data['next_milestone']['title'] == 'Wohnung kündigen'
    assert data['progress']['milestones_done'] == 1 and data['progress']['progress'] == 33
    for m in project.milestones.all():
        m.done_at = '2026-12-01T10:00:00Z'
        m.save()
    assert _client(anna).get(f'{BASE}projects/{project.pk}/').json()['next_milestone'] is None


def test_progress_counts_main_tasks_without_milestones(anna):
    project = _project(anna, progress_mode='TASKS')
    parent = PersonalTask.objects.create(owner=anna, title='Packen', project_ref=project, status='DONE')
    PersonalTask.objects.create(owner=anna, title='Teil', project_ref=project, parent=parent)  # Unteraufgabe zählt nicht
    PersonalTask.objects.create(owner=anna, title='Ummelden', project_ref=project)
    progress = _client(anna).get(f'{BASE}projects/{project.pk}/').json()['progress']
    assert (progress['tasks_done'], progress['task_count'], progress['progress']) == (1, 2, 50)


def test_archived_project_is_read_only_until_restored(anna):
    client = _client(anna)
    project = _project(anna)
    milestone = Milestone.objects.create(project=project, title='Kartons')
    assert client.post(f'{BASE}projects/{project.pk}/archive/').status_code == 200
    r = client.patch(f'{BASE}projects/{project.pk}/', {'title': 'Neu', 'version': 1}, format='json')
    assert r.status_code == 400 and 'wiederherstellen' in str(r.json())
    assert client.post(f'{BASE}milestones/', {'project_id': project.pk, 'title': 'X'}, format='json').status_code == 400
    assert client.patch(f'{BASE}milestones/{milestone.pk}/', {'done': True}, format='json').status_code == 400
    assert client.delete(f'{BASE}milestones/{milestone.pk}/').status_code == 400
    assert client.post(f'{BASE}milestones/reorder/', {'project_id': project.pk, 'ids': [milestone.pk]}, format='json').status_code == 400
    assert client.get(f'{BASE}projects/{project.pk}/').status_code == 200  # lesen geht
    assert client.post(f'{BASE}projects/{project.pk}/restore/').status_code == 200
    assert client.patch(f'{BASE}projects/{project.pk}/', {'title': 'Neu'}, format='json').status_code == 200
    assert client.patch(f'{BASE}milestones/{milestone.pk}/', {'done': True}, format='json').status_code == 200


def test_reorder_milestones_in_one_step(anna):
    client = _client(anna)
    project = _project(anna)
    a, b, c = (Milestone.objects.create(project=project, title=t, position=i) for i, t in enumerate('ABC'))
    r = client.post(f'{BASE}milestones/reorder/', {'project_id': project.pk, 'ids': [c.pk, a.pk, b.pk]}, format='json')
    assert r.status_code == 200, r.content
    assert [m['title'] for m in r.json()] == ['C', 'A', 'B']
    assert [m.title for m in Milestone.objects.filter(project=project).order_by('position')] == ['C', 'A', 'B']
    c.refresh_from_db()
    assert c.version == 2  # geänderte Zeilen bekommen eine neue Version


@pytest.mark.parametrize('ids', [[], 'abc', [1, 2], ['x'], [True]])
def test_reorder_rejects_incomplete_or_foreign_lists(anna, ids):
    project = _project(anna)
    Milestone.objects.create(project=project, title='A')
    r = _client(anna).post(f'{BASE}milestones/reorder/', {'project_id': project.pk, 'ids': ids}, format='json')
    assert r.status_code == 400


def test_reorder_rejects_duplicates(anna):
    project = _project(anna)
    a = Milestone.objects.create(project=project, title='A')
    Milestone.objects.create(project=project, title='B')
    r = _client(anna).post(f'{BASE}milestones/reorder/', {'project_id': project.pk, 'ids': [a.pk, a.pk]}, format='json')
    assert r.status_code == 400


def test_foreign_projects_and_milestones_are_invisible(anna, dora):
    project = _project(dora, title='Doras Ziel', kind='GOAL')
    milestone = Milestone.objects.create(project=project, title='Geheim')
    client = _client(anna)
    assert client.get(f'{BASE}projects/{project.pk}/').status_code == 404
    assert client.patch(f'{BASE}projects/{project.pk}/', {'title': 'X'}, format='json').status_code == 404
    assert client.post(f'{BASE}projects/{project.pk}/archive/').status_code == 404
    assert client.delete(f'{BASE}projects/{project.pk}/').status_code == 404
    assert client.get(f'{BASE}milestones/{milestone.pk}/').status_code == 404
    assert client.get(f'{BASE}milestones/', {'project': project.pk}).json() == []
    assert client.post(f'{BASE}milestones/', {'project_id': project.pk, 'title': 'X'}, format='json').status_code == 400
    assert client.post(f'{BASE}milestones/reorder/', {'project_id': project.pk, 'ids': [milestone.pk]}, format='json').status_code == 404
    # Aufgabe darf nicht auf ein fremdes Projekt zeigen
    assert client.post(f'{BASE}tasks/', {'title': 'T', 'project_id': project.pk}, format='json').status_code == 400
    assert 'Doras Ziel' not in str(client.get(f'{BASE}projects/').json())


def test_project_version_conflict(anna):
    client = _client(anna)
    project = _project(anna)
    assert client.patch(f'{BASE}projects/{project.pk}/', {'title': 'A', 'version': 1}, format='json').status_code == 200
    stale = client.patch(f'{BASE}projects/{project.pk}/', {'title': 'B', 'version': 1}, format='json')
    assert stale.status_code == 409 and stale.json()['current_version'] == 2


def test_status_change_rules(anna):
    client = _client(anna)
    project = _project(anna)
    url = f'{BASE}projects/{project.pk}/'
    assert client.patch(url, {'status': 'PAUSED'}, format='json').status_code == 200
    assert client.patch(url, {'status': 'CANCELLED'}, format='json').status_code == 200
    bad = client.patch(url, {'status': 'COMPLETED'}, format='json')  # Abgebrochen → erst wieder aktiv
    assert bad.status_code == 400 and 'status' in bad.json()
    assert client.patch(url, {'status': 'ACTIVE'}, format='json').status_code == 200
