"""Planner Phase 02 (08.12.2026): Listen, Schlagwörter, Ordner, Projekte/Ziele, Meilensteine, Erinnerungen und die
neuen Felder an Aufgaben/Notizen – CRUD, Filter, Suche, Pagination, Status, Archiv, Versionen und Isolation."""

from datetime import date, datetime, timedelta, timezone as dt_timezone

import pytest
from django.contrib.auth import get_user_model
from django.db import IntegrityError, transaction
from rest_framework.test import APIClient

from organisation import services
from organisation.models import (
    Milestone, NoteFolder, PersonalEvent, PersonalNote, PersonalProject, PersonalTask, Reminder, Tag, TaskList,
)

pytestmark = pytest.mark.django_db

BASE = '/api/v1/organisation/'
UTC = dt_timezone.utc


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


# ---- Projekte & Ziele ----

def test_project_crud_progress_and_status_transitions(anna):
    client = _client(anna)
    r = client.post(BASE + 'projects/', {'title': 'Hausbau', 'kind': 'GOAL', 'start_date': '2026-01-01', 'target_date': '2026-12-31'}, format='json')
    assert r.status_code == 201, r.content
    project = r.json()
    assert project['status'] == 'ACTIVE' and project['progress']['progress'] is None

    for title, done in (('Plan', True), ('Bau', False)):
        m = client.post(BASE + 'milestones/', {'project_id': project['id'], 'title': title, 'done': done}, format='json')
        assert m.status_code == 201, m.content
    progress = client.get(f"{BASE}projects/{project['id']}/").json()['progress']
    assert (progress['milestones_done'], progress['milestone_count'], progress['progress']) == (1, 2, 50)

    done = client.patch(f"{BASE}projects/{project['id']}/", {'status': 'COMPLETED'}, format='json')
    assert done.status_code == 200 and done.json()['completed_at']
    reopened = client.patch(f"{BASE}projects/{project['id']}/", {'status': 'ACTIVE'}, format='json')
    assert reopened.status_code == 200 and reopened.json()['completed_at'] is None

    bad = client.patch(f"{BASE}projects/{project['id']}/", {'target_date': '2025-01-01'}, format='json')
    assert bad.status_code == 400 and 'target_date' in bad.json()


def test_project_filters_kind_status_search_and_archive(anna):
    client = _client(anna)
    for title, kind in (('Garten', 'PROJECT'), ('Marathon', 'GOAL'), ('Keller', 'PROJECT')):
        client.post(BASE + 'projects/', {'title': title, 'kind': kind}, format='json')
    assert [p['title'] for p in client.get(BASE + 'projects/', {'kind': 'GOAL'}).json()] == ['Marathon']
    assert [p['title'] for p in client.get(BASE + 'projects/', {'search': 'gart'}).json()] == ['Garten']
    keller = PersonalProject.objects.get(title='Keller')
    assert client.post(f'{BASE}projects/{keller.pk}/archive/').status_code == 200
    assert 'Keller' not in [p['title'] for p in client.get(BASE + 'projects/').json()]
    assert [p['title'] for p in client.get(BASE + 'projects/', {'archived': '1'}).json()] == ['Keller']
    assert client.post(f'{BASE}projects/{keller.pk}/restore/').status_code == 200
    assert len(client.get(BASE + 'projects/').json()) == 3


def test_project_completed_at_matches_status_in_the_database(anna):
    with pytest.raises(IntegrityError), transaction.atomic():
        PersonalProject.objects.create(owner=anna, title='X', status='COMPLETED')


def test_deleting_a_project_keeps_tasks_and_notes(anna):
    project = PersonalProject.objects.create(owner=anna, title='P')
    task = PersonalTask.objects.create(owner=anna, title='T', project_ref=project)
    note = PersonalNote.objects.create(owner=anna, title='N', project_ref=project)
    Milestone.objects.create(project=project, title='M')
    assert _client(anna).delete(f'{BASE}projects/{project.pk}/').status_code == 204
    task.refresh_from_db(), note.refresh_from_db()
    assert task.project_ref is None and note.project_ref is None
    assert not Milestone.objects.exists()


# ---- Aufgaben: Projekt, Liste, Tags, Unteraufgaben ----

def test_legacy_project_text_creates_or_reuses_a_project(anna):
    client = _client(anna)
    first = client.post(BASE + 'tasks/', {'title': 'A', 'project': 'Familie'}, format='json').json()
    second = client.post(BASE + 'tasks/', {'title': 'B', 'project': 'familie'}, format='json').json()
    assert first['project_id'] == second['project_id']
    assert PersonalProject.objects.filter(owner=anna).count() == 1
    assert second['project'] == 'Familie'
    cleared = client.patch(f"{BASE}tasks/{first['id']}/", {'project': ''}, format='json').json()
    assert cleared['project_id'] is None and cleared['project'] == ''


def test_failed_task_create_leaves_no_orphan_project(anna):
    r = _client(anna).post(BASE + 'tasks/', {'title': '', 'project': 'Neu'}, format='json')
    assert r.status_code == 400
    assert not PersonalProject.objects.exists()


def test_task_list_tag_and_filters(anna):
    client = _client(anna)
    lst = client.post(BASE + 'task-lists/', {'name': 'Einkauf'}, format='json').json()
    tag = client.post(BASE + 'tags/', {'name': '#dringend'}, format='json').json()
    assert tag['name'] == 'dringend'
    client.post(BASE + 'tasks/', {'title': 'Milch', 'list_id': lst['id'], 'tag_ids': [tag['id']]}, format='json')
    client.post(BASE + 'tasks/', {'title': 'Steuer'}, format='json')
    assert [t['title'] for t in client.get(BASE + 'tasks/', {'list': lst['id']}).json()] == ['Milch']
    assert [t['title'] for t in client.get(BASE + 'tasks/', {'tag': tag['id']}).json()] == ['Milch']
    assert [t['title'] for t in client.get(BASE + 'tasks/', {'search': 'steu'}).json()] == ['Steuer']
    assert client.get(BASE + 'task-lists/').json()[0]['open_task_count'] == 1
    dup = client.post(BASE + 'task-lists/', {'name': 'einkauf'}, format='json')
    assert dup.status_code == 400
    assert client.get(BASE + 'tasks/', {'list': 'abc'}).status_code == 400


def test_archived_list_name_can_be_reused_but_restore_detects_the_clash(anna):
    client = _client(anna)
    old = client.post(BASE + 'task-lists/', {'name': 'Beruf'}, format='json').json()
    client.post(f"{BASE}task-lists/{old['id']}/archive/")
    assert client.post(BASE + 'task-lists/', {'name': 'Beruf'}, format='json').status_code == 201
    restore = client.post(f"{BASE}task-lists/{old['id']}/restore/")
    assert restore.status_code == 400
    assert TaskList.objects.get(pk=old['id']).archived_at is not None


def test_subtasks_have_one_level(anna):
    client = _client(anna)
    parent = client.post(BASE + 'tasks/', {'title': 'Umzug'}, format='json').json()
    child = client.post(BASE + 'tasks/', {'title': 'Kartons', 'parent_id': parent['id']}, format='json')
    assert child.status_code == 201, child.content
    grandchild = client.post(BASE + 'tasks/', {'title': 'Klebeband', 'parent_id': child.json()['id']}, format='json')
    assert grandchild.status_code == 400 and 'parent_id' in grandchild.json()
    own = client.patch(f"{BASE}tasks/{parent['id']}/", {'parent_id': parent['id']}, format='json')
    assert own.status_code == 400
    assert client.get(f"{BASE}tasks/{parent['id']}/").json()['subtasks'] == {'total': 1, 'done': 0}
    assert [t['title'] for t in client.get(BASE + 'tasks/', {'parent': 'none'}).json()] == ['Umzug']
    client.delete(f"{BASE}tasks/{parent['id']}/")
    assert not PersonalTask.objects.exists()


def test_task_status_transitions(anna):
    task = PersonalTask.objects.create(owner=anna, title='T')
    client = _client(anna)
    assert client.patch(f'{BASE}tasks/{task.pk}/', {'status': 'IN_PROGRESS'}, format='json').status_code == 200
    assert client.patch(f'{BASE}tasks/{task.pk}/', {'status': 'DONE'}, format='json').status_code == 200
    bad = client.patch(f'{BASE}tasks/{task.pk}/', {'status': 'IN_PROGRESS'}, format='json')
    assert bad.status_code == 400 and 'status' in bad.json()
    assert client.patch(f'{BASE}tasks/{task.pk}/', {'status': 'OPEN'}, format='json').status_code == 200


def test_task_version_conflict_and_archive(anna):
    task = PersonalTask.objects.create(owner=anna, title='T')
    client = _client(anna)
    assert client.patch(f'{BASE}tasks/{task.pk}/', {'title': 'U', 'version': 1}, format='json').json()['version'] == 2
    conflict = client.patch(f'{BASE}tasks/{task.pk}/', {'title': 'V', 'version': 1}, format='json')
    assert conflict.status_code == 409 and conflict.json()['current_version'] == 2
    assert client.post(f'{BASE}tasks/{task.pk}/archive/').status_code == 200
    assert client.get(BASE + 'tasks/').json() == []
    assert len(client.get(BASE + 'tasks/', {'archived': 'all'}).json()) == 1


def test_task_list_contract_stays_a_plain_list_unless_paginated(anna):
    for i in range(5):
        PersonalTask.objects.create(owner=anna, title=f'T{i}')
    client = _client(anna)
    assert isinstance(client.get(BASE + 'tasks/').json(), list)
    page = client.get(BASE + 'tasks/', {'page_size': 2, 'ordering': 'title'}).json()
    assert page['count'] == 5 and [t['title'] for t in page['results']] == ['T0', 'T1'] and page['next']
    assert client.get(BASE + 'tasks/', {'page_size': 500}).json()['count'] == 5  # höchstens 200 je Seite


# ---- Notizen: Ordner, Tags ----

def test_notes_folder_tag_project_and_filters(anna):
    client = _client(anna)
    folder = client.post(BASE + 'note-folders/', {'name': 'Rezepte'}, format='json').json()
    tag = client.post(BASE + 'tags/', {'name': 'lecker'}, format='json').json()
    project = PersonalProject.objects.create(owner=anna, title='Party')
    r = client.post(BASE + 'notes/', {'title': 'Pizza', 'body': 'Teig', 'folder_id': folder['id'], 'tag_ids': [tag['id']],
                                      'project_id': project.pk}, format='json')
    assert r.status_code == 201, r.content
    client.post(BASE + 'notes/', {'title': 'Lose'}, format='json')
    assert [n['title'] for n in client.get(BASE + 'notes/', {'folder': folder['id']}).json()] == ['Pizza']
    assert [n['title'] for n in client.get(BASE + 'notes/', {'folder': 'none'}).json()] == ['Lose']
    assert [n['title'] for n in client.get(BASE + 'notes/', {'tag': tag['id']}).json()] == ['Pizza']
    assert [n['title'] for n in client.get(BASE + 'notes/', {'project': project.pk}).json()] == ['Pizza']
    assert [n['title'] for n in client.get(BASE + 'notes/', {'search': 'teig'}).json()] == ['Pizza']
    assert client.get(BASE + 'note-folders/').json()[0]['note_count'] == 1
    client.delete(f"{BASE}note-folders/{folder['id']}/")
    assert PersonalNote.objects.get(title='Pizza').folder is None


# ---- Erinnerungen ----

def test_reminder_for_task_and_event_with_due_at(anna):
    client = _client(anna)
    task = PersonalTask.objects.create(owner=anna, title='T', due_date=date(2030, 1, 10))
    event = PersonalEvent.objects.create(owner=anna, title='E', starts_at=datetime(2030, 1, 10, 12, tzinfo=UTC))
    r = client.post(BASE + 'reminders/', {'task_id': task.pk, 'minutes_before': 60}, format='json')
    assert r.status_code == 201, r.content
    assert datetime.fromisoformat(r.json()['due_at']) == datetime(2030, 1, 10, 7, tzinfo=UTC)  # 09:00 Berlin − 1 h
    r = client.post(BASE + 'reminders/', {'event_id': event.pk, 'minutes_before': 15}, format='json')
    assert datetime.fromisoformat(r.json()['due_at']) == datetime(2030, 1, 10, 11, 45, tzinfo=UTC)
    assert client.post(BASE + 'reminders/', {'event_id': event.pk, 'minutes_before': 15}, format='json').status_code == 400
    both = client.post(BASE + 'reminders/', {'event_id': event.pk, 'task_id': task.pk}, format='json')
    assert both.status_code == 400
    too_far = client.post(BASE + 'reminders/', {'event_id': event.pk, 'minutes_before': 60 * 24 * 29}, format='json')
    assert too_far.status_code == 400
    undated = PersonalTask.objects.create(owner=anna, title='Ohne Datum')
    assert client.post(BASE + 'reminders/', {'task_id': undated.pk}, format='json').status_code == 400


def test_reminder_for_recurring_event_uses_next_occurrence(anna):
    event = PersonalEvent.objects.create(owner=anna, title='Wöchentlich', starts_at=datetime(2026, 1, 5, 8, tzinfo=UTC), recurrence='weekly')
    reminder = Reminder.objects.create(owner=anna, event=event, minutes_before=0)
    due = services.reminder_due_at(reminder, now=datetime(2026, 1, 13, tzinfo=UTC))
    assert due == datetime(2026, 1, 19, 8, tzinfo=UTC)


def test_reminder_constraint_exactly_one_target(anna):
    with pytest.raises(IntegrityError), transaction.atomic():
        Reminder.objects.create(owner=anna, minutes_before=5)


# ---- Isolation: fremde IDs in Verweisen und Detail-Routen ----

def test_foreign_references_are_not_found_everywhere(anna, dora):
    project = PersonalProject.objects.create(owner=anna, title='Geheim')
    lst = TaskList.objects.create(owner=anna, name='Geheim')
    tag = Tag.objects.create(owner=anna, name='geheim')
    folder = NoteFolder.objects.create(owner=anna, name='Geheim')
    task = PersonalTask.objects.create(owner=anna, title='Geheim', due_date=date(2030, 1, 1))
    event = PersonalEvent.objects.create(owner=anna, title='Geheim', starts_at=datetime(2030, 1, 1, tzinfo=UTC))
    milestone = Milestone.objects.create(project=project, title='Geheim')
    reminder = Reminder.objects.create(owner=anna, task=task, minutes_before=5)
    client = _client(dora)

    for payload, field in (
        ({'title': 'x', 'project_id': project.pk}, 'project_id'),
        ({'title': 'x', 'list_id': lst.pk}, 'list_id'),
        ({'title': 'x', 'parent_id': task.pk}, 'parent_id'),
        ({'title': 'x', 'tag_ids': [tag.pk]}, 'tag_ids'),
    ):
        r = client.post(BASE + 'tasks/', payload, format='json')
        assert r.status_code == 400 and field in r.json(), (field, r.content)
        assert 'Nicht gefunden.' in str(r.json()[field])
    r = client.post(BASE + 'notes/', {'title': 'x', 'folder_id': folder.pk}, format='json')
    assert r.status_code == 400 and 'folder_id' in r.json()
    r = client.post(BASE + 'milestones/', {'project_id': project.pk, 'title': 'x'}, format='json')
    assert r.status_code == 400 and 'project_id' in r.json()
    for payload, field in (({'task_id': task.pk}, 'task_id'), ({'event_id': event.pk}, 'event_id')):
        r = client.post(BASE + 'reminders/', payload, format='json')
        assert r.status_code == 400 and field in r.json()

    for route, obj in (('projects', project), ('task-lists', lst), ('tags', tag), ('note-folders', folder),
                       ('milestones', milestone), ('reminders', reminder)):
        assert client.get(f'{BASE}{route}/').json() == [], route
        assert client.get(f'{BASE}{route}/{obj.pk}/').status_code == 404, route
        assert client.patch(f'{BASE}{route}/{obj.pk}/', {}, format='json').status_code == 404, route
        assert client.delete(f'{BASE}{route}/{obj.pk}/').status_code == 404, route
    for route, obj in (('projects', project), ('task-lists', lst), ('note-folders', folder)):
        assert client.post(f'{BASE}{route}/{obj.pk}/archive/').status_code == 404
    assert client.get(BASE + 'tasks/', {'project': project.pk}).json() == []
    assert PersonalProject.objects.filter(pk=project.pk, archived_at__isnull=True).exists()


def test_moving_milestone_to_another_project_is_rejected(anna):
    a = PersonalProject.objects.create(owner=anna, title='A')
    b = PersonalProject.objects.create(owner=anna, title='B')
    milestone = Milestone.objects.create(project=a, title='M')
    r = _client(anna).patch(f'{BASE}milestones/{milestone.pk}/', {'project_id': b.pk}, format='json')
    assert r.status_code == 400


def test_archived_project_cannot_be_newly_assigned(anna):
    project = PersonalProject.objects.create(owner=anna, title='Alt', archived_at=datetime.now(UTC) - timedelta(days=1))
    r = _client(anna).post(BASE + 'tasks/', {'title': 'x', 'project_id': project.pk}, format='json')
    assert r.status_code == 400 and 'project_id' in r.json()
