"""Planner Phase 04 (09.12.2026): Tagesfokus – höchstens drei Aufgaben je Tag, nur eigene, jede einmal, Datumswechsel,
Statusänderung über die Aufgabe, Löschen mit der Aufgabe, Isolation zwischen Personen."""

from datetime import date, datetime, timedelta, timezone as dt_timezone
from unittest import mock

import pytest
from django.contrib.auth import get_user_model
from rest_framework.test import APIClient

from organisation.models import DailyFocus, PersonalTask

pytestmark = pytest.mark.django_db

URL = '/api/v1/organisation/focus/'
DAY = date(2026, 12, 9)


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


def _task(owner, title='Steuer', **extra):
    return PersonalTask.objects.create(owner=owner, title=title, **extra)


def test_add_list_and_remove_keeps_the_task(anna):
    client = _client(anna)
    task = _task(anna, priority='HIGH', due_date=DAY)
    created = client.post(URL, {'day': DAY.isoformat(), 'task_id': task.pk}, format='json')
    assert created.status_code == 201
    assert created.data['position'] == 0
    assert created.data['task']['title'] == 'Steuer'
    assert created.data['task']['priority'] == 'HIGH'

    listed = client.get(URL, {'day': DAY.isoformat()})
    assert [e['task']['id'] for e in listed.data] == [task.pk]
    assert listed['Cache-Control'].startswith('private') or 'no-store' in listed['Cache-Control']

    assert client.delete(f'{URL}{created.data["id"]}/').status_code == 204
    assert PersonalTask.objects.filter(pk=task.pk).exists()
    assert client.get(URL, {'day': DAY.isoformat()}).data == []


def test_at_most_three_per_day_and_each_task_once(anna):
    client = _client(anna)
    tasks = [_task(anna, f'T{i}') for i in range(4)]
    for i, task in enumerate(tasks[:3]):
        response = client.post(URL, {'day': DAY.isoformat(), 'task_id': task.pk}, format='json')
        assert response.status_code == 201
        assert response.data['position'] == i
    fourth = client.post(URL, {'day': DAY.isoformat(), 'task_id': tasks[3].pk}, format='json')
    assert fourth.status_code == 400
    assert 'Höchstens 3' in fourth.data['task_id'][0]
    again = client.post(URL, {'day': (DAY + timedelta(days=1)).isoformat(), 'task_id': tasks[0].pk}, format='json')
    assert again.status_code == 201  # anderer Tag: wieder möglich
    duplicate = client.post(URL, {'day': (DAY + timedelta(days=1)).isoformat(), 'task_id': tasks[0].pk}, format='json')
    assert duplicate.status_code == 400
    assert 'schon im Tagesfokus' in duplicate.data['task_id'][0]


def test_freed_slot_takes_the_next_position(anna):
    client = _client(anna)
    ids = [client.post(URL, {'day': DAY.isoformat(), 'task_id': _task(anna, f'T{i}').pk}, format='json').data['id'] for i in range(3)]
    client.delete(f'{URL}{ids[0]}/')
    response = client.post(URL, {'day': DAY.isoformat(), 'task_id': _task(anna, 'Neu').pk}, format='json')
    assert response.status_code == 201
    assert response.data['position'] == 3
    assert [e['task']['title'] for e in client.get(URL, {'day': DAY.isoformat()}).data] == ['T1', 'T2', 'Neu']


def test_done_and_archived_tasks_are_refused(anna):
    from django.utils import timezone

    client = _client(anna)
    done = _task(anna, 'Fertig', status='DONE')
    archived = _task(anna, 'Weg', archived_at=timezone.now())
    assert client.post(URL, {'day': DAY.isoformat(), 'task_id': done.pk}, format='json').status_code == 400
    response = client.post(URL, {'day': DAY.isoformat(), 'task_id': archived.pk}, format='json')
    assert response.status_code == 400
    assert response.data['task_id'] == ['Nicht gefunden.']


def test_status_change_shows_through_and_progress_is_traceable(anna):
    client = _client(anna)
    tasks = [_task(anna, f'T{i}') for i in range(3)]
    for task in tasks:
        client.post(URL, {'day': DAY.isoformat(), 'task_id': task.pk}, format='json')
    patch = client.patch(f'/api/v1/organisation/tasks/{tasks[1].pk}/', {'status': 'DONE'}, format='json')
    assert patch.status_code == 200
    statuses = [e['task']['status'] for e in client.get(URL, {'day': DAY.isoformat()}).data]
    assert statuses == ['OPEN', 'DONE', 'OPEN']  # „1 von 3 erledigt“ rechnet die Oberfläche daraus


def test_deleting_the_task_removes_the_entry(anna):
    client = _client(anna)
    task = _task(anna)
    client.post(URL, {'day': DAY.isoformat(), 'task_id': task.pk}, format='json')
    assert client.delete(f'/api/v1/organisation/tasks/{task.pk}/').status_code == 204
    assert DailyFocus.objects.count() == 0


def test_day_switch_without_parameter_follows_the_timezone(anna):
    client = _client(anna)
    task = _task(anna)
    DailyFocus.objects.create(owner=anna, day=date(2026, 12, 10), task=task)
    # 23:30 UTC am 9. ist in Berlin schon der 10.
    late = datetime(2026, 12, 9, 23, 30, tzinfo=dt_timezone.utc)
    with mock.patch('django.utils.timezone.now', return_value=late):
        assert len(client.get(URL).data) == 1
        assert client.get(URL, {'timezone': 'UTC'}).data == []
    assert client.get(URL, {'day': '2026-12-09'}).data == []
    assert client.get(URL, {'day': '9.12.2026'}).status_code == 400


def test_users_are_isolated(anna, dora):
    anna_client, dora_client = _client(anna), _client(dora)
    anna_task = _task(anna, 'Annas Sache')
    entry = anna_client.post(URL, {'day': DAY.isoformat(), 'task_id': anna_task.pk}, format='json').data
    # Dora sieht Annas Fokus nicht, kann ihn nicht löschen und Annas Aufgabe nicht wählen
    assert dora_client.get(URL, {'day': DAY.isoformat()}).data == []
    assert dora_client.get(f'{URL}{entry["id"]}/').status_code == 404
    assert dora_client.delete(f'{URL}{entry["id"]}/').status_code == 404
    foreign = dora_client.post(URL, {'day': DAY.isoformat(), 'task_id': anna_task.pk}, format='json')
    assert foreign.status_code == 400
    assert foreign.data['task_id'] == ['Nicht gefunden.']
    # Doras drei Plätze sind unabhängig von Annas
    for i in range(3):
        assert dora_client.post(URL, {'day': DAY.isoformat(), 'task_id': _task(dora, f'D{i}').pk}, format='json').status_code == 201
    assert len(anna_client.get(URL, {'day': DAY.isoformat()}).data) == 1


def test_no_update_and_anonymous_refused(anna):
    client = _client(anna)
    entry = client.post(URL, {'day': DAY.isoformat(), 'task_id': _task(anna).pk}, format='json').data
    assert client.patch(f'{URL}{entry["id"]}/', {'day': '2026-12-10'}, format='json').status_code == 405
    assert APIClient().get(URL).status_code in (401, 403)
