"""Planner Phase 06 (10.12.2026): Aufgabenverwaltung – Statusmodell mit Übergängen und Abschlusszeitpunkten,
wiederkehrende Aufgaben mit einzelnen Erledigungen und Rückgängig, Unteraufgaben, Schätzung und Kategorie, Archiv,
Time Blocking (mehrere Blöcke je Aufgabe, Block löschen ≠ Aufgabe löschen), Ansichten, Mehrfachauswahl,
Aufgaben-Erinnerungen per Push und Isolation zwischen Personen (docs/planner/06-tasks.md)."""

from datetime import date, datetime, timedelta
from unittest import mock
from zoneinfo import ZoneInfo

import pytest
from django.contrib.auth import get_user_model
from django.utils import timezone
from rest_framework.test import APIClient

from core import webpush
from core.models import PushDelivery, PushSubscription, UserPreference
from organisation import reminder_push
from organisation.models import DailyFocus, PersonalProject, PersonalTask, Reminder, TaskCompletion, TaskList, TaskTimeBlock

pytestmark = pytest.mark.django_db

BERLIN = ZoneInfo('Europe/Berlin')
TASKS = '/api/v1/organisation/tasks/'
BLOCKS = '/api/v1/organisation/task-blocks/'
PRIVATE, _ = webpush.generate_vapid_keys()
FCM = 'https://fcm.googleapis.com/fcm/send/task'
UA_PUBLIC = 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4'
AUTH = 'BTBZMqHH6r4Tts7J_aSIgg'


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


@pytest.fixture
def api(anna):
    return _client(anna)


def _today():
    return timezone.now().astimezone(BERLIN).date()


def _task(api, **data):
    data.setdefault('title', 'Steuererklärung')
    response = api.post(TASKS + '?timezone=Europe/Berlin', data, format='json')
    assert response.status_code == 201, response.data
    return response.data


def _patch(api, task_id, **data):
    return api.patch(f'{TASKS}{task_id}/', data, format='json')


# ---------------------------------------------------------------------------- Statusmodell


def test_status_transitions_and_completion_time(api):
    task = _task(api)
    assert task['status'] == 'OPEN' and task['completed_at'] is None
    assert _patch(api, task['id'], status='IN_PROGRESS').data['status'] == 'IN_PROGRESS'
    done = _patch(api, task['id'], status='DONE').data
    assert done['status'] == 'DONE' and done['completed_at'] is not None
    # Erledigt → In Bearbeitung geht nicht direkt; erst wieder öffnen
    refused = _patch(api, task['id'], status='IN_PROGRESS')
    assert refused.status_code == 400 and 'Erledigt' in str(refused.data['status'])
    reopened = _patch(api, task['id'], status='REOPENED').data
    assert reopened['status'] == 'REOPENED' and reopened['completed_at'] is None
    assert _patch(api, task['id'], status='IN_PROGRESS').data['status'] == 'IN_PROGRESS'
    again = _patch(api, task['id'], status='DONE').data
    assert again['status'] == 'DONE' and again['completed_at'] >= done['completed_at']


def test_new_tasks_start_open_and_unknown_status_is_refused(api):
    for status in ('DONE', 'REOPENED', 'ARCHIVED'):
        assert api.post(TASKS, {'title': 'x', 'status': status}, format='json').status_code == 400
    assert _task(api, status='IN_PROGRESS')['status'] == 'IN_PROGRESS'


def test_archive_by_status_or_action_and_restore_to_previous_state(api):
    open_task = _task(api, title='Offen')
    done_task = _task(api, title='Fertig')
    _patch(api, done_task['id'], status='DONE')
    sub = _task(api, title='Teil', parent_id=open_task['id'])

    archived = _patch(api, open_task['id'], status='ARCHIVED').data
    assert archived['status'] == 'ARCHIVED' and archived['archived_at'] is not None
    assert PersonalTask.objects.get(pk=sub['id']).status == 'ARCHIVED'  # Unteraufgaben gehen mit
    assert api.post(f"{TASKS}{done_task['id']}/archive/").data['status'] == 'ARCHIVED'
    # Aus dem Archiv nur über restore – nie per Status
    assert _patch(api, open_task['id'], status='OPEN').status_code == 400
    # Unteraufgabe allein zurückholen, solange die Hauptaufgabe archiviert ist: nein
    assert api.post(f"{TASKS}{sub['id']}/restore/").status_code == 400

    assert api.post(f"{TASKS}{open_task['id']}/restore/").data['status'] == 'OPEN'
    assert PersonalTask.objects.get(pk=sub['id']).status == 'OPEN'
    restored = api.post(f"{TASKS}{done_task['id']}/restore/").data
    assert restored['status'] == 'DONE' and restored['archived_at'] is None


def test_estimate_category_and_project_or_goal(api, anna):
    goal = PersonalProject.objects.create(owner=anna, kind='GOAL', title='Marathon')
    task = _task(api, estimated_minutes=90, category='sport', project_id=goal.pk)
    assert (task['estimated_minutes'], task['category'], task['project_id'], task['project']) == (90, 'sport', goal.pk, 'Marathon')
    for wrong in (0, 60 * 24 * 7 + 1):
        assert _patch(api, task['id'], estimated_minutes=wrong).status_code == 400
    assert _patch(api, task['id'], category='quatsch').status_code == 400
    assert _patch(api, task['id'], estimated_minutes=None, category='').data['estimated_minutes'] is None


# ---------------------------------------------------------------------------- Wiederholung


def test_recurring_completion_is_recorded_moves_on_and_reopens_subtasks(api):
    today = _today()
    weekly = _task(api, title='Wochenplanung', due_date=today.isoformat(), recurrence='weekly')
    sub = _task(api, title='Kalender prüfen', parent_id=weekly['id'])
    _patch(api, sub['id'], status='DONE')

    moved = _patch(api, weekly['id'], status='DONE').data
    assert moved['status'] == 'OPEN' and moved['completed_at'] is None
    assert moved['due_date'] == (today + timedelta(days=7)).isoformat()
    assert PersonalTask.objects.get(pk=sub['id']).status == 'OPEN'  # Checkliste gilt fürs nächste Vorkommen
    _patch(api, weekly['id'], status='DONE')
    history = api.get(f"{TASKS}{weekly['id']}/completions/").data
    assert [h['occurrence_date'] for h in history] == [(today + timedelta(days=7)).isoformat(), today.isoformat()]
    assert PersonalTask.objects.filter(title='Wochenplanung').count() == 1  # nie kopiert


def test_uncomplete_restores_exactly_the_state_before(api):
    today = _today()
    monthly = _task(api, title='Miete prüfen', due_date=today.isoformat(), recurrence='monthly', status='IN_PROGRESS')
    _patch(api, monthly['id'], status='DONE')
    undone = api.post(f"{TASKS}{monthly['id']}/uncomplete/").data
    assert (undone['status'], undone['due_date'], undone['last_done_at']) == ('IN_PROGRESS', today.isoformat(), None)
    assert not TaskCompletion.objects.filter(task_id=monthly['id']).exists()

    single = _task(api, title='Einmal')
    assert api.post(f"{TASKS}{single['id']}/uncomplete/").status_code == 400  # nicht erledigt
    _patch(api, single['id'], status='DONE')
    back = api.post(f"{TASKS}{single['id']}/uncomplete/").data
    assert back['status'] == 'OPEN' and back['completed_at'] is None


# ---------------------------------------------------------------------------- Unteraufgaben


def test_subtasks_one_level_counts_and_cascade(api):
    parent = _task(api, title='Umzug')
    first = _task(api, title='Kisten', parent_id=parent['id'])
    _task(api, title='Ummelden', parent_id=parent['id'])
    _patch(api, first['id'], status='DONE')
    assert api.get(f"{TASKS}{parent['id']}/").data['subtasks'] == {'total': 2, 'done': 1}
    assert api.post(TASKS, {'title': 'Zu tief', 'parent_id': first['id']}, format='json').status_code == 400
    # Hauptaufgabe erledigen erledigt die Unteraufgaben nicht stillschweigend
    _patch(api, parent['id'], status='DONE')
    assert PersonalTask.objects.filter(parent_id=parent['id'], status='OPEN').count() == 1
    assert api.delete(f"{TASKS}{parent['id']}/").status_code == 204
    assert not PersonalTask.objects.filter(parent_id=parent['id']).exists()


# ---------------------------------------------------------------------------- Time Blocking


def _block(api, task_id, start, minutes=60, **extra):
    end = start + timedelta(minutes=minutes)
    return api.post(BLOCKS, {'task_id': task_id, 'starts_at': start.isoformat(), 'ends_at': end.isoformat(), **extra}, format='json')


def test_a_task_can_have_several_blocks_without_being_copied(api):
    task = _task(api, title='Bericht schreiben', due_date='2027-01-15', estimated_minutes=240)
    monday = datetime(2027, 1, 11, 9, 0, tzinfo=BERLIN)
    for day in range(3):
        assert _block(api, task['id'], monday + timedelta(days=day), 90, timezone='Europe/Berlin').status_code == 201
    fresh = api.get(f"{TASKS}{task['id']}/").data
    assert fresh['planned']['count'] == 3 and fresh['planned']['minutes'] == 270
    # Fälligkeit, Schätzung und Status bleiben Eigenschaften der Aufgabe
    assert (fresh['due_date'], fresh['estimated_minutes'], fresh['status']) == ('2027-01-15', 240, 'OPEN')
    assert PersonalTask.objects.filter(title='Bericht schreiben').count() == 1
    rows = api.get(BLOCKS + '?start=2027-01-12&end=2027-01-12&timezone=Europe/Berlin').data
    assert len(rows) == 1 and rows[0]['task']['title'] == 'Bericht schreiben'


def test_deleting_a_block_keeps_the_task_and_deleting_the_task_removes_blocks(api):
    task = _task(api)
    block = _block(api, task['id'], datetime(2027, 1, 11, 9, 0, tzinfo=BERLIN)).data
    assert api.delete(f"{BLOCKS}{block['id']}/").status_code == 204
    assert PersonalTask.objects.filter(pk=task['id']).exists()
    _block(api, task['id'], datetime(2027, 1, 12, 9, 0, tzinfo=BERLIN))
    api.delete(f"{TASKS}{task['id']}/")
    assert not TaskTimeBlock.objects.exists()


def test_block_validation_move_and_archived_tasks(api):
    task = _task(api)
    other = _task(api, title='Andere')
    start = datetime(2027, 1, 11, 9, 0, tzinfo=BERLIN)
    assert _block(api, task['id'], start, 0).status_code == 400
    assert _block(api, task['id'], start, 25 * 60).status_code == 400
    block = _block(api, task['id'], start).data
    moved = api.patch(f"{BLOCKS}{block['id']}/", {'starts_at': (start + timedelta(hours=5)).isoformat(),
                                                  'ends_at': (start + timedelta(hours=6)).isoformat()}, format='json')
    assert moved.status_code == 200 and moved.data['version'] == 2
    assert api.patch(f"{BLOCKS}{block['id']}/", {'task_id': other['id']}, format='json').status_code == 400
    api.post(f"{TASKS}{task['id']}/archive/")
    assert api.get(BLOCKS + '?start=2027-01-11&end=2027-01-11').data == []
    assert _block(api, task['id'], start).status_code == 400  # archivierte Aufgabe nicht mehr einplanen
    assert api.get(BLOCKS + '?start=2027-01-11&end=2028-06-01').status_code == 400  # > 400 Tage


# ---------------------------------------------------------------------------- Ansichten


def test_views_inbox_today_upcoming_overdue_all_done_archive(api, anna):
    today = _today()
    work = TaskList.objects.create(owner=anna, name='Arbeit')
    inbox = _task(api, title='Inbox')
    late = _task(api, title='Spät', due_date=(today - timedelta(days=2)).isoformat(), list_id=work.pk)
    now = _task(api, title='Heute', due_date=today.isoformat(), list_id=work.pk)
    soon = _task(api, title='Bald', due_date=(today + timedelta(days=3)).isoformat())
    _task(api, title='Unteraufgabe', parent_id=inbox['id'], due_date=today.isoformat())
    done = _task(api, title='Erledigt')
    _patch(api, done['id'], status='DONE')
    gone = _task(api, title='Weg')
    api.post(f"{TASKS}{gone['id']}/archive/")
    reopened = _task(api, title='Nochmal', due_date=today.isoformat(), list_id=work.pk)
    _patch(api, reopened['id'], status='DONE')
    _patch(api, reopened['id'], status='REOPENED')

    def titles(view):
        return {t['title'] for t in api.get(f'{TASKS}?view={view}&timezone=Europe/Berlin').data}

    assert titles('inbox') == {'Inbox', 'Bald'}
    assert titles('today') == {'Spät', 'Heute', 'Nochmal'}
    assert titles('upcoming') == {'Bald'}
    assert titles('overdue') == {'Spät'}
    assert titles('all') == {'Inbox', 'Spät', 'Heute', 'Bald', 'Nochmal'}
    assert titles('done') == {'Erledigt'}
    assert titles('archive') == {'Weg'}
    assert {t['title'] for t in api.get(f'{TASKS}?view=all&list={work.pk}').data} == {'Spät', 'Heute', 'Nochmal'}
    assert {t['title'] for t in api.get(f'{TASKS}?view=all&search=bal').data} == {'Bald'}
    assert api.get(f'{TASKS}?view=irgendwas').status_code == 400
    assert late['id'] and now['id'] and soon['id']


# ---------------------------------------------------------------------------- Mehrfachauswahl


def test_bulk_complete_update_undo_archive_delete(api, anna):
    today = _today()
    work = TaskList.objects.create(owner=anna, name='Arbeit')
    ids = [_task(api, title=f'A{i}', priority='LOW')['id'] for i in range(3)]
    weekly = _task(api, title='W', due_date=today.isoformat(), recurrence='weekly')['id']

    done = api.post(TASKS + 'bulk/', {'action': 'complete', 'ids': ids + [weekly]}, format='json').data
    assert [t['status'] for t in done['tasks']] == ['DONE', 'DONE', 'DONE', 'OPEN']
    undone = api.post(TASKS + 'bulk/', {'action': 'uncomplete', 'ids': ids + [weekly]}, format='json').data
    assert [t['status'] for t in undone['tasks']] == ['OPEN'] * 4
    assert undone['tasks'][3]['due_date'] == today.isoformat()

    changed = api.post(TASKS + 'bulk/', {'action': 'update', 'ids': ids, 'changes': {'priority': 'HIGH', 'list_id': work.pk}}, format='json').data
    assert {(t['priority'], t['list_id']) for t in changed['tasks']} == {('HIGH', work.pk)}
    # Rückgängig mit dem Stand je Aufgabe
    items = [{'id': pk, 'changes': {'priority': 'LOW', 'list_id': None}} for pk in ids]
    back = api.post(TASKS + 'bulk/', {'action': 'update', 'items': items}, format='json').data
    assert {(t['priority'], t['list_id']) for t in back['tasks']} == {('LOW', None)}

    api.post(TASKS + 'bulk/', {'action': 'archive', 'ids': ids[:2]}, format='json')
    assert PersonalTask.objects.filter(pk__in=ids[:2], status='ARCHIVED').count() == 2
    api.post(TASKS + 'bulk/', {'action': 'restore', 'ids': ids[:2]}, format='json')
    assert api.post(TASKS + 'bulk/', {'action': 'delete', 'ids': ids}, format='json').data['deleted'] == ids
    assert not PersonalTask.objects.filter(pk__in=ids).exists()


def test_bulk_is_all_or_nothing_and_validated(api, anna):
    a = _task(api, title='A')['id']
    b = _task(api, title='B')['id']
    _patch(api, b, status='DONE')
    # B ist erledigt → „In Bearbeitung“ verboten → auch A bleibt unverändert
    response = api.post(TASKS + 'bulk/', {'action': 'start', 'ids': [a, b]}, format='json')
    assert response.status_code == 400
    assert PersonalTask.objects.get(pk=a).status == 'OPEN'
    assert api.post(TASKS + 'bulk/', {'action': 'update', 'ids': [a], 'changes': {'owner': 5}}, format='json').status_code == 400
    assert api.post(TASKS + 'bulk/', {'action': 'complete', 'ids': []}, format='json').status_code == 400
    assert api.post(TASKS + 'bulk/', {'action': 'complete', 'ids': [a, a]}, format='json').status_code == 400
    assert api.post(TASKS + 'bulk/', {'action': 'complete', 'ids': list(range(1, 202))}, format='json').status_code == 400
    assert api.post(TASKS + 'bulk/', {'action': 'fly', 'ids': [a]}, format='json').status_code == 400


# ---------------------------------------------------------------------------- Isolation


def test_isolation_blocks_bulk_and_views(api, anna, dora):
    mine = _task(api, title='Privat', due_date=_today().isoformat())
    block = _block(api, mine['id'], datetime(2027, 1, 11, 9, 0, tzinfo=BERLIN)).data
    other = _client(dora)
    assert other.get(f"{BLOCKS}{block['id']}/").status_code == 404
    assert other.patch(f"{BLOCKS}{block['id']}/", {'ends_at': '2027-01-11T12:00:00+01:00'}, format='json').status_code == 404
    assert other.delete(f"{BLOCKS}{block['id']}/").status_code == 404
    assert other.get(BLOCKS + '?start=2027-01-11&end=2027-01-11').data == []
    assert other.get(f"{BLOCKS}?task={mine['id']}").data == []
    # fremde Aufgabe einplanen: wie nicht vorhanden
    refused = _block(other, mine['id'], datetime(2027, 1, 11, 9, 0, tzinfo=BERLIN))
    assert refused.status_code == 400 and 'Nicht gefunden' in str(refused.data)
    # Mehrfachauswahl mit einer fremden ID: 404, nichts geändert
    own = _task(other, title='Doras')
    assert other.post(TASKS + 'bulk/', {'action': 'complete', 'ids': [own['id'], mine['id']]}, format='json').status_code == 404
    assert PersonalTask.objects.get(pk=own['id']).status == 'OPEN'
    assert PersonalTask.objects.get(pk=mine['id']).status == 'OPEN'
    for path in ('completions/', 'uncomplete/', 'archive/', 'restore/'):
        method = other.get if path == 'completions/' else other.post
        assert method(f"{TASKS}{mine['id']}/{path}").status_code == 404
    for view in ('inbox', 'today', 'all', 'archive'):
        assert [t['title'] for t in other.get(f'{TASKS}?view={view}').data] in ([], ['Doras'])
    assert APIClient().get(BLOCKS).status_code == 401
    assert APIClient().post(TASKS + 'bulk/', {'action': 'complete', 'ids': [mine['id']]}, format='json').status_code == 401


def test_focus_accepts_reopened_but_not_archived_tasks(api):
    today = _today().isoformat()
    task = _task(api)
    _patch(api, task['id'], status='DONE')
    _patch(api, task['id'], status='REOPENED')
    assert api.post('/api/v1/organisation/focus/', {'day': today, 'task_id': task['id']}, format='json').status_code == 201
    gone = _task(api, title='Archiv')
    api.post(f"{TASKS}{gone['id']}/archive/")
    assert api.post('/api/v1/organisation/focus/', {'day': today, 'task_id': gone['id']}, format='json').status_code == 400
    assert DailyFocus.objects.count() == 1


# ---------------------------------------------------------------------------- Erinnerungen per Push


@pytest.fixture
def keys(settings):
    settings.VAPID_PRIVATE_KEY = PRIVATE
    settings.VAPID_SUBJECT = 'mailto:test@example.org'


def _run(now):
    sent = []
    with mock.patch('core.webpush.requests.post', side_effect=lambda url, **kw: sent.append(url) or mock.Mock(status_code=201)):
        stats = reminder_push.send_due(now)
    return stats, sent


def _plain_task(owner, **extra):
    extra.setdefault('title', 'Rechnung zahlen')
    return PersonalTask.objects.create(owner=owner, timezone='Europe/Berlin', **extra)


def test_task_reminders_are_sent_once_at_due_time_or_nine(keys, anna):
    PushSubscription.objects.create(user=anna, endpoint=FCM + 'a', p256dh=UA_PUBLIC, auth=AUTH)
    timed = _plain_task(anna, due_date=date(2027, 1, 11), due_time=datetime(2027, 1, 11, 14, 0).time())
    Reminder.objects.create(owner=anna, task=timed, minutes_before=30)
    untimed = _plain_task(anna, title='Müll raus', due_date=date(2027, 1, 12))
    Reminder.objects.create(owner=anna, task=untimed, minutes_before=0)

    [due] = reminder_push.due_task_reminders(datetime(2027, 1, 11, 13, 35, tzinfo=BERLIN))
    assert (due.title, due.body, due.url, due.kind) == ('Rechnung zahlen', 'Fällig heute um 14:00 Uhr', f'/organisation?kind=task&id={timed.pk}', 'task')
    stats, sent = _run(datetime(2027, 1, 11, 13, 35, tzinfo=BERLIN))
    assert stats['sent'] == 1 and len(sent) == 1
    assert _run(datetime(2027, 1, 11, 13, 40, tzinfo=BERLIN))[0]['skipped'] == 1
    [nine] = reminder_push.due_task_reminders(datetime(2027, 1, 12, 9, 5, tzinfo=BERLIN))
    assert nine.title == 'Müll raus' and nine.body == 'Fällig heute'
    assert PushDelivery.objects.filter(user=anna, key__startswith='task:').count() == 1


def test_no_task_reminder_when_done_archived_topic_off_or_moved(keys, anna):
    PushSubscription.objects.create(user=anna, endpoint=FCM + 'b', p256dh=UA_PUBLIC, auth=AUTH)
    at = datetime(2027, 1, 11, 9, 0, tzinfo=BERLIN)
    done = _plain_task(anna, title='Erledigt', due_date=date(2027, 1, 11), status='DONE')
    archived = _plain_task(anna, title='Archiv', due_date=date(2027, 1, 11), status='ARCHIVED', archived_at=timezone.now())
    weekly = _plain_task(anna, title='Wöchentlich', due_date=date(2027, 1, 11), recurrence_days=7)
    for task in (done, archived, weekly):
        Reminder.objects.create(owner=anna, task=task, minutes_before=0)
    assert [d.title for d in reminder_push.due_task_reminders(at + timedelta(minutes=5))] == ['Wöchentlich']
    # erledigt → rückt eine Woche weiter → Erinnerung erst dann
    from organisation import services
    services.complete_task(weekly, now=at - timedelta(hours=1))
    assert reminder_push.due_task_reminders(at + timedelta(minutes=5)) == []
    assert [d.title for d in reminder_push.due_task_reminders(at + timedelta(days=7, minutes=5))] == ['Wöchentlich']
    UserPreference.objects.update_or_create(user=anna, defaults={'push_tasks': False})
    assert reminder_push.due_task_reminders(at + timedelta(days=7, minutes=5)) == []


def test_push_topic_for_tasks_is_listed(api):
    response = api.get('/api/v1/push/')
    assert response.status_code == 200
    assert response.data['preferences']['tasks'] is True
