"""Planner Phase 08, Ausbau (14.12.2026): Ziele und Projekte – Fortschrittsarten, Gewichtung, Messwerte, fehlende
Kriterien, Status „Geplant“ und Übergänge, Zieldatum ohne Selbstabschluss, Wiedereröffnung, Ziel-Zuordnung, Archiv,
Verknüpfungen und Berechtigungen. Doku mit Rechenbeispielen: docs/planner/08-projects.md › Fortschritt."""

from datetime import date, timedelta
from importlib import import_module

import pytest
from django.apps import apps as django_apps
from django.contrib.auth import get_user_model
from django.utils import timezone
from rest_framework.test import APIClient

from organisation.models import Milestone, PersonalEvent, PersonalProject, PersonalTask

pytestmark = pytest.mark.django_db

BASE = '/api/v1/organisation/'
LINKS = '/api/v1/connections/'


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
    return PersonalProject.objects.create(owner=owner, title=extra.pop('title', 'Vorhaben'), **extra)


def _progress(user, project):
    return _client(user).get(f'{BASE}projects/{project.pk}/').json()['progress']


# ---------- Anlegen ----------


def test_goal_is_created_with_motivation_criteria_and_measurable_target(anna):
    response = _client(anna).post(f'{BASE}projects/', {
        'kind': 'GOAL', 'title': 'Halbmarathon laufen', 'motivation': 'Gesünder leben', 'status': 'PLANNED',
        'success_criteria': '21,1 km am Stück unter 2:15 h', 'progress_mode': 'METRIC', 'metric_unit': ' km ',
        'metric_start': 5, 'metric_target': 21.1, 'metric_current': 13.1, 'target_date': '2027-05-02',
    }, format='json')
    assert response.status_code == 201, response.data
    data = response.json()
    assert (data['kind'], data['status'], data['motivation'], data['metric_unit']) == ('GOAL', 'PLANNED', 'Gesünder leben', 'km')
    assert data['progress']['basis'] == 'METRIC' and data['progress']['progress'] == 50  # (13,1 − 5) / (21,1 − 5)


def test_new_projects_start_planned_or_active_only(anna):
    client = _client(anna)
    for status in ('COMPLETED', 'CANCELLED'):
        assert client.post(f'{BASE}projects/', {'title': 'X', 'status': status}, format='json').status_code == 400
    assert client.post(f'{BASE}projects/', {'title': 'Y'}, format='json').json()['status'] == 'ACTIVE'


# ---------- Fortschritt ----------


def test_milestone_mode_counts_milestones_and_ignores_tasks(anna):
    project = _project(anna)
    Milestone.objects.create(project=project, title='A', done_at=timezone.now())
    Milestone.objects.create(project=project, title='B')
    PersonalTask.objects.create(owner=anna, title='Erledigt', project_ref=project, status='DONE')
    PersonalTask.objects.create(owner=anna, title='Auch erledigt', project_ref=project, status='DONE')
    progress = _progress(anna, project)
    # Keine Doppelzählung: die zwei erledigten Aufgaben ändern nichts an 1 von 2 Meilensteinen
    assert (progress['basis'], progress['progress'], progress['tasks_done']) == ('MILESTONES', 50, 2)


def test_weighted_milestones(anna):
    project = _project(anna, progress_mode='WEIGHTED')
    Milestone.objects.create(project=project, title='Angebote', weight=1, done_at=timezone.now())
    Milestone.objects.create(project=project, title='Umbau', weight=6)
    Milestone.objects.create(project=project, title='Abnahme', weight=3, done_at=timezone.now())
    progress = _progress(anna, project)
    assert (progress['weight_done'], progress['weight_total'], progress['progress']) == (4, 10, 40)
    assert progress['milestones_done'] == 2  # ungewichtet wären es 67 %


def test_milestone_weight_is_validated(anna):
    project = _project(anna)
    client = _client(anna)
    for weight in (0, 11):
        response = client.post(f'{BASE}milestones/', {'project_id': project.pk, 'title': 'M', 'weight': weight}, format='json')
        assert response.status_code == 400 and 'weight' in response.json()
    assert client.post(f'{BASE}milestones/', {'project_id': project.pk, 'title': 'M', 'weight': 5}, format='json').json()['weight'] == 5


@pytest.mark.parametrize(('start', 'target', 'current', 'expected'), [
    (0, 5000, 1250, 25),        # Sparen ohne Start: 1 250 von 5 000
    (80, 72, 76, 50),           # abwärts: 80 → 72 kg, jetzt 76
    (0, 10, 12, 100),           # übertroffen: höchstens 100
    (10, 20, 5, 0),             # zurückgefallen: mindestens 0
    (None, 12, 3, 25),          # Start fehlt = 0
    (0, None, 3, None),         # kein Zielwert: nicht messbar
    (0, 12, None, None),        # noch kein aktueller Wert: nicht messbar
])
def test_metric_progress(anna, start, target, current, expected):
    project = _project(anna, progress_mode='METRIC', metric_start=start, metric_target=target, metric_current=current)
    assert _progress(anna, project)['progress'] == expected


def test_metric_target_equal_to_start_is_rejected(anna):
    project = _project(anna, kind='GOAL', progress_mode='METRIC')
    response = _client(anna).patch(f'{BASE}projects/{project.pk}/', {'metric_start': 3, 'metric_target': 3, 'version': 1}, format='json')
    assert response.status_code == 400 and 'metric_target' in response.json()


@pytest.mark.parametrize('mode', ['MILESTONES', 'WEIGHTED', 'METRIC', 'TASKS', 'MANUAL'])
def test_missing_criteria_mean_undefined_progress_not_zero(anna, mode):
    project = _project(anna, kind='GOAL', progress_mode=mode)
    assert _progress(anna, project)['progress'] is None


def test_task_progress_only_when_chosen_and_reopening_lowers_it(anna):
    project = _project(anna)
    first = PersonalTask.objects.create(owner=anna, title='Kisten', project_ref=project, status='DONE')
    PersonalTask.objects.create(owner=anna, title='Ummelden', project_ref=project)
    assert _progress(anna, project)['progress'] is None  # Aufgaben zählen nicht von selbst
    project.progress_mode = 'TASKS'
    project.save()
    assert _progress(anna, project)['progress'] == 50
    response = _client(anna).patch(f'{BASE}tasks/{first.pk}/', {'status': 'REOPENED', 'version': first.version}, format='json')
    assert response.status_code == 200, response.data
    assert _progress(anna, project)['progress'] == 0


def test_manual_progress_is_marked_and_bounded(anna):
    project = _project(anna, kind='GOAL', progress_mode='MANUAL')
    client = _client(anna)
    assert client.patch(f'{BASE}projects/{project.pk}/', {'manual_progress': 101, 'version': 1}, format='json').status_code == 400
    data = client.patch(f'{BASE}projects/{project.pk}/', {'manual_progress': 30, 'version': 1}, format='json').json()
    assert (data['progress']['basis'], data['progress']['progress']) == ('MANUAL', 30)
    assert data['manual_progress_at'] and data['progress']['manual_at']
    cleared = client.patch(f'{BASE}projects/{project.pk}/', {'manual_progress': None, 'version': data['version']}, format='json').json()
    assert cleared['manual_progress_at'] is None and cleared['progress']['progress'] is None


def test_existing_projects_with_only_tasks_keep_task_progress_after_migration(anna):
    with_tasks = _project(anna, title='Nur Aufgaben')
    PersonalTask.objects.create(owner=anna, title='T', project_ref=with_tasks)
    with_milestones = _project(anna, title='Mit Meilensteinen')
    Milestone.objects.create(project=with_milestones, title='M')
    PersonalTask.objects.create(owner=anna, title='T2', project_ref=with_milestones)
    empty = _project(anna, title='Leer')
    import_module('organisation.migrations.0016_project_goals_progress').keep_task_progress(django_apps, None)
    modes = dict(PersonalProject.objects.values_list('title', 'progress_mode'))
    assert modes == {'Nur Aufgaben': 'TASKS', 'Mit Meilensteinen': 'MILESTONES', 'Leer': 'MILESTONES'}
    assert empty.pk


# ---------- Status ----------


@pytest.mark.parametrize(('start', 'target', 'allowed'), [
    ('PLANNED', 'ACTIVE', True), ('PLANNED', 'CANCELLED', True), ('PLANNED', 'COMPLETED', False), ('PLANNED', 'PAUSED', False),
    ('ACTIVE', 'PLANNED', True), ('ACTIVE', 'COMPLETED', True), ('PAUSED', 'PLANNED', False),
    ('COMPLETED', 'ACTIVE', True), ('COMPLETED', 'PLANNED', False), ('CANCELLED', 'PLANNED', True),
])
def test_status_transitions(anna, start, target, allowed):
    project = _project(anna, status=start, completed_at=timezone.now() if start == 'COMPLETED' else None)
    response = _client(anna).patch(f'{BASE}projects/{project.pk}/', {'status': target, 'version': 1}, format='json')
    assert (response.status_code == 200) is allowed, response.data
    if allowed:
        assert (response.json()['completed_at'] is not None) is (target == 'COMPLETED')


def test_passing_the_target_date_never_completes_a_goal(anna):
    goal = _project(anna, kind='GOAL', target_date=date.today() - timedelta(days=3), progress_mode='MANUAL', manual_progress=100)
    data = _client(anna).get(f'{BASE}projects/{goal.pk}/').json()
    assert data['status'] == 'ACTIVE' and data['completed_at'] is None


def test_reopening_a_completed_project_keeps_milestones(anna):
    project = _project(anna, status='COMPLETED', completed_at=timezone.now())
    Milestone.objects.create(project=project, title='A', done_at=timezone.now())
    data = _client(anna).patch(f'{BASE}projects/{project.pk}/', {'status': 'ACTIVE', 'version': 1}, format='json').json()
    assert data['completed_at'] is None and data['progress']['progress'] == 100


# ---------- Ziel-Zuordnung ----------


def test_project_serves_a_goal_and_rules_for_the_assignment(anna, dora):
    goal = _project(anna, kind='GOAL', title='Fit werden')
    project = _project(anna, title='Laufplan')
    other_project = _project(anna, title='Kein Ziel')
    foreign_goal = _project(dora, kind='GOAL', title='Fremd')
    archived_goal = _project(anna, kind='GOAL', title='Alt', archived_at=timezone.now())
    client = _client(anna)
    data = client.patch(f'{BASE}projects/{project.pk}/', {'goal_id': goal.pk, 'version': 1}, format='json').json()
    assert (data['goal_id'], data['goal_title']) == (goal.pk, 'Fit werden')
    for target in (foreign_goal.pk, archived_goal.pk, other_project.pk, project.pk):
        response = client.patch(f'{BASE}projects/{project.pk}/', {'goal_id': target, 'version': data['version']}, format='json')
        assert response.status_code == 400 and 'goal_id' in response.json()
    # Ein Ziel dient keinem Ziel; ein Ziel mit Projekten wird nicht zum Projekt
    assert client.patch(f'{BASE}projects/{goal.pk}/', {'goal_id': goal.pk, 'version': 1}, format='json').status_code == 400
    assert client.patch(f'{BASE}projects/{goal.pk}/', {'kind': 'PROJECT', 'version': 1}, format='json').status_code == 400
    # Ein Ziel existiert auch ohne Projekt; Löschen des Ziels löst die Zuordnung, das Projekt bleibt
    client.delete(f'{BASE}projects/{goal.pk}/')
    assert PersonalProject.objects.get(pk=project.pk).goal_id is None


def test_goal_progress_does_not_count_its_projects(anna):
    goal = _project(anna, kind='GOAL')
    project = _project(anna, goal=goal)
    Milestone.objects.create(project=project, title='Fertig', done_at=timezone.now())
    assert _progress(anna, goal)['progress'] is None  # Ziel misst eigene Kriterien, nicht doppelt über Projekte


# ---------- Archiv, Verknüpfungen, Berechtigungen ----------


def test_archived_goal_is_read_only_and_restorable(anna):
    goal = _project(anna, kind='GOAL', progress_mode='MANUAL')
    client = _client(anna)
    assert client.post(f'{BASE}projects/{goal.pk}/archive/').status_code in (200, 204)
    assert client.patch(f'{BASE}projects/{goal.pk}/', {'manual_progress': 50, 'version': 2}, format='json').status_code == 400
    assert client.post(f'{BASE}projects/{goal.pk}/restore/').status_code in (200, 204)
    goal.refresh_from_db()
    assert goal.archived_at is None


def test_project_links_to_a_relevant_event(anna):
    project = _project(anna, title='Umzug')
    event = PersonalEvent.objects.create(owner=anna, title='Besichtigung', starts_at=timezone.now() + timedelta(days=2))
    response = _client(anna).post(LINKS, {'source_type': 'PROJECT', 'source_id': project.pk, 'target_type': 'CALENDAR_EVENT',
                                          'target_id': event.pk, 'relation_type': 'RELATED_TO'}, format='json')
    assert response.status_code == 201, response.data
    assert PersonalEvent.objects.filter(pk=event.pk).exists()  # Termin bleibt im Kalender, das Projekt verweist nur


def test_foreign_goals_and_projects_stay_invisible(anna, dora):
    goal = _project(anna, kind='GOAL', motivation='privat')
    client = _client(dora)
    assert client.get(f'{BASE}projects/{goal.pk}/').status_code == 404
    assert client.patch(f'{BASE}projects/{goal.pk}/', {'manual_progress': 10, 'version': 1}, format='json').status_code == 404
    assert all(p['id'] != goal.pk for p in client.get(f'{BASE}projects/').json())
