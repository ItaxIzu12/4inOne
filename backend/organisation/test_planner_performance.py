"""Planner Phase 10 (11.12.2026): Die Listen des Planners brauchen gleich viele Datenbankabfragen, egal wie viele
Einträge es gibt (kein N+1). Je Endpunkt werden einmal zwei und einmal acht Einträge mit allen Beziehungen angelegt
(Schlagwörter, Liste, Projekt, Unteraufgaben, Meilensteine, Ordner, Zeitblöcke, Fokus) und die Abfragen gezählt.
Doku: docs/planner/10-quality.md."""

from datetime import date, datetime, timedelta, timezone as dt_timezone

import pytest
from django.contrib.auth import get_user_model
from django.db import connection
from django.test.utils import CaptureQueriesContext
from rest_framework.test import APIClient

from organisation.models import (
    DailyFocus, Milestone, NoteFolder, PersonalEvent, PersonalNote, PersonalProject, PersonalTask, Tag, TaskList, TaskTimeBlock,
)

pytestmark = pytest.mark.django_db

BASE = '/api/v1/organisation/'
DAY = date(2027, 1, 12)


def _client(user):
    client = APIClient()
    client.force_authenticate(user)
    return client


def _seed(user, n: int, offset: int) -> None:
    """n vollständige Einträge je Art; `offset` hält Titel und Tage eindeutig."""
    tag = Tag.objects.create(owner=user, name=f'tag-{offset}')
    tlist = TaskList.objects.create(owner=user, name=f'Liste {offset}')
    folder = NoteFolder.objects.create(owner=user, name=f'Ordner {offset}')
    for i in range(offset, offset + n):
        project = PersonalProject.objects.create(owner=user, title=f'Projekt {i}', target_date=DAY + timedelta(days=i % 5))
        Milestone.objects.create(project=project, title=f'Schritt {i}', due_date=DAY, position=0)
        Milestone.objects.create(project=project, title=f'Schritt {i}b', position=1)
        task = PersonalTask.objects.create(owner=user, title=f'Aufgabe {i}', due_date=DAY, project_ref=project, task_list=tlist)
        task.tags.add(tag)
        PersonalTask.objects.create(owner=user, title=f'Unteraufgabe {i}', parent=task)
        start = datetime(2027, 1, 12, 8, 0, tzinfo=dt_timezone.utc) + timedelta(minutes=30 * i)
        TaskTimeBlock.objects.create(owner=user, task=task, starts_at=start, ends_at=start + timedelta(minutes=30))
        note = PersonalNote.objects.create(owner=user, title=f'Notiz {i}', body='Text', folder=folder, project_ref=project)
        note.tags.add(tag)
        PersonalEvent.objects.create(owner=user, title=f'Termin {i}', starts_at=start, ends_at=start + timedelta(hours=1))
        if i < offset + 3:
            DailyFocus.objects.create(owner=user, day=DAY, task=task, position=i)


ENDPOINTS = [
    ('tasks/', {}),
    ('notes/', {}),
    ('projects/', {}),
    ('milestones/', {}),
    ('deadlines/', {'start': '2027-01-01', 'end': '2027-01-31'}),
    ('task-blocks/', {'start': '2027-01-12', 'end': '2027-01-12'}),
    ('focus/', {'day': DAY.isoformat()}),
    ('tags/', {}),
    ('task-lists/', {}),
    ('note-folders/', {}),
    ('events/', {'start': '2027-01-12', 'end': '2027-01-12'}),
    ('today/', {}),
]


def _count(client, path, params) -> tuple[int, int]:
    with CaptureQueriesContext(connection) as queries:
        response = client.get(BASE + path, params)
    assert response.status_code == 200, (path, response.content[:200])
    data = response.json()
    rows = data['results'] if isinstance(data, dict) and 'results' in data else data
    return len(queries.captured_queries), len(rows) if isinstance(rows, list) else 0


@pytest.mark.parametrize(('path', 'params'), ENDPOINTS, ids=[p for p, _ in ENDPOINTS])
def test_planner_lists_do_not_grow_queries_with_more_rows(path, params):
    user = get_user_model().objects.create_user(username='mira@example.com', email='mira@example.com', password='irrelevant-1A')
    client = _client(user)
    _seed(user, 2, 0)
    few, few_rows = _count(client, path, params)
    _seed(user, 6, 100)
    many, many_rows = _count(client, path, params)
    assert many_rows >= few_rows
    assert many == few, f'{path}: {few} Abfragen bei {few_rows} Zeilen, {many} bei {many_rows}'
