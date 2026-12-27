"""Planner Phase 11 (18.12.2026): unabhängige Abschlussprüfung.

Ergänzt die Phasentests dort, wo der Auftrag ausdrücklich prüfen lässt und bisher kein durchgehender Test stand:
- IDOR-Durchlauf mit drei Testbenutzern über **alle** Planner-Ressourcen (Liste, Detail, Ändern, Löschen, Aktionen);
- Kalenderlogik: Jahreswechsel, mehrtägige und überlappende Termine, abgesagtes Vorkommen, Schaltjahr über die API;
- Volltextsuche in Aufgaben und Notizen (eigene Treffer, keine fremden);
- Notiz mit HTML/Script bleibt Text, Archiv und Export nur für die Besitzerin.
Nur Testdatenbank, nur erzeugte Testbenutzer.
"""

from datetime import date

import pytest
from django.contrib.auth import get_user_model
from rest_framework.test import APIClient

pytestmark = pytest.mark.django_db
BASE = '/api/v1/organisation/'


def _user(name):
    return get_user_model().objects.create_user(username=name, password='test-secret-234')


def _api(user):
    api = APIClient()
    api.force_authenticate(user)
    return api


@pytest.fixture
def anna():
    return _user('anna-p11')


@pytest.fixture
def ben():
    return _user('ben-p11')


@pytest.fixture
def cleo():
    return _user('cleo-p11')


def _ok(response, code=201):
    assert response.status_code == code, response.data
    return response.data


def _seed(api):
    """Von jeder Planner-Ressource ein Objekt über die echte API anlegen."""
    today = date.today().isoformat()
    task = _ok(api.post(BASE + 'tasks/', {'title': 'Steuer vorbereiten', 'due_date': today}, format='json'))
    event = _ok(api.post(BASE + 'events/', {
        'title': 'Yoga', 'starts_at': '2027-01-04T18:00:00+01:00', 'ends_at': '2027-01-04T19:00:00+01:00',
        'timezone': 'Europe/Berlin', 'recurrence': 'weekly'}, format='json'))
    note = _ok(api.post(BASE + 'notes/', {'title': 'Ideen', 'body': 'Geheimer Plan'}, format='json'))
    project = _ok(api.post(BASE + 'projects/', {'title': 'Umzug'}, format='json'))
    return {
        'tasks': task['id'], 'events': event['id'], 'notes': note['id'], 'projects': project['id'],
        'task-lists': _ok(api.post(BASE + 'task-lists/', {'name': 'Privat'}, format='json'))['id'],
        'tags': _ok(api.post(BASE + 'tags/', {'name': 'wichtig'}, format='json'))['id'],
        'note-folders': _ok(api.post(BASE + 'note-folders/', {'name': 'Ordner'}, format='json'))['id'],
        'milestones': _ok(api.post(BASE + 'milestones/', {'project_id': project['id'], 'title': 'Kartons'},
                                   format='json'))['id'],
        'reminders': _ok(api.post(BASE + 'reminders/', {'task_id': task['id'], 'minutes_before': 30},
                                  format='json'))['id'],
        'event-exceptions': _ok(api.post(BASE + 'event-exceptions/', {
            'event_id': event['id'], 'original_start': '2027-01-11T17:00:00Z', 'cancelled': True}, format='json'))['id'],
        'task-blocks': _ok(api.post(BASE + 'task-blocks/', {
            'task_id': task['id'], 'starts_at': '2027-01-05T08:00:00Z', 'ends_at': '2027-01-05T09:00:00Z',
            'timezone': 'Europe/Berlin'}, format='json'))['id'],
        'focus': _ok(api.post(BASE + 'focus/', {'day': today, 'task_id': task['id']}, format='json'))['id'],
    }


ACTIONS = {
    'tasks': ['archive', 'restore', 'uncomplete', 'completions'],
    'events': ['split'],
    'notes': ['archive', 'restore', 'export'],
    'projects': ['archive', 'restore'],
    'task-lists': ['archive', 'restore'],
    'note-folders': ['archive', 'restore'],
}


def _items(data):
    return data['results'] if isinstance(data, dict) and 'results' in data else data


def test_idor_sweep_three_users_every_planner_resource(anna, ben, cleo):
    ids = _seed(_api(anna))
    _seed(_api(cleo))  # dritte Person mit eigenen Daten: darf ebenfalls nichts von Anna sehen
    for intruder in (ben, cleo):
        api = _api(intruder)
        for resource, pk in ids.items():
            listed = {row['id'] for row in _items(api.get(BASE + resource + '/').data)}
            assert pk not in listed, resource
            url = f'{BASE}{resource}/{pk}/'
            assert api.get(url).status_code == 404, resource
            assert api.patch(url, {'title': 'x', 'name': 'x'}, format='json').status_code in (404, 405), resource
            assert api.put(url, {'title': 'x', 'name': 'x'}, format='json').status_code in (404, 405), resource
            assert api.delete(url).status_code == 404, resource
            for action in ACTIONS.get(resource, []):
                method = api.get if action in ('completions', 'export') else api.post
                assert method(f'{url}{action}/').status_code in (404, 405), (resource, action)
    # Annas Daten sind nach allen Versuchen unverändert vorhanden
    api = _api(anna)
    for resource, pk in ids.items():
        assert api.get(f'{BASE}{resource}/{pk}/').status_code == 200, resource


def test_foreign_ids_in_request_bodies_are_refused(anna, ben):
    ids = _seed(_api(anna))
    api = _api(ben)
    own_task = _ok(api.post(BASE + 'tasks/', {'title': 'Ben'}, format='json'))
    own_project = _ok(api.post(BASE + 'projects/', {'title': 'Bens Projekt'}, format='json'))
    attempts = [
        ('milestones/', {'project_id': ids['projects'], 'title': 'fremd'}),
        ('reminders/', {'task_id': ids['tasks'], 'minutes_before': 5}),
        ('reminders/', {'event_id': ids['events'], 'minutes_before': 5}),
        ('event-exceptions/', {'event_id': ids['events'], 'original_start': '2027-01-18T17:00:00Z', 'cancelled': True}),
        ('task-blocks/', {'task_id': ids['tasks'], 'starts_at': '2027-01-05T10:00:00Z', 'ends_at': '2027-01-05T11:00:00Z'}),
        ('focus/', {'day': date.today().isoformat(), 'task_id': ids['tasks']}),
        ('tasks/', {'title': 'x', 'project_id': ids['projects']}),
        ('tasks/', {'title': 'x', 'list_id': ids['task-lists']}),
        ('tasks/', {'title': 'x', 'tag_ids': [ids['tags']]}),
        ('tasks/', {'title': 'x', 'parent_id': ids['tasks']}),
        ('notes/', {'title': 'x', 'body': 'y', 'folder_id': ids['note-folders']}),
        ('notes/', {'title': 'x', 'body': 'y', 'project_id': ids['projects']}),
    ]
    for path, payload in attempts:
        response = api.post(BASE + path, payload, format='json')
        assert response.status_code in (400, 404), (path, response.status_code, response.data)
    # Umhängen eigener Objekte auf fremde Ziele
    assert api.patch(f"{BASE}tasks/{own_task['id']}/", {'project_id': ids['projects']}, format='json').status_code == 400
    assert api.patch(f"{BASE}milestones/{_ok(api.post(BASE + 'milestones/', {'project_id': own_project['id'], 'title': 'm'}, format='json'))['id']}/",
                     {'project_id': ids['projects']}, format='json').status_code == 400


def _occurrences(api, start, end):
    # Bereich in Tagen, einschließlich, in der Zone der Person (organisation/services.occurrences_between)
    data = api.get(BASE + 'events/', {'start': start, 'end': end, 'timezone': 'Europe/Berlin'}).data
    return _items(data)


def test_year_change_multi_day_and_overlap(anna):
    api = _api(anna)
    trip = _ok(api.post(BASE + 'events/', {
        'title': 'Silvester an der See', 'starts_at': '2026-12-30T15:00:00+01:00',
        'ends_at': '2027-01-02T11:00:00+01:00', 'timezone': 'Europe/Berlin'}, format='json'))
    _ok(api.post(BASE + 'events/', {
        'title': 'Anruf Oma', 'starts_at': '2026-12-31T18:00:00+01:00', 'ends_at': '2026-12-31T18:30:00+01:00',
        'timezone': 'Europe/Berlin'}, format='json'))
    # Fenster nur im neuen Jahr: der mehrtägige Termin ragt hinein und wird geliefert
    titles = [e['title'] for e in _occurrences(api, '2027-01-01', '2027-01-02')]
    assert titles == ['Silvester an der See']
    # Silvesterabend: beide überlappenden Termine
    titles = sorted(e['title'] for e in _occurrences(api, '2026-12-31', '2026-12-31'))
    assert titles == ['Anruf Oma', 'Silvester an der See']
    assert trip['id']


def test_monthly_series_across_year_change_and_cancelled_occurrence(anna):
    api = _api(anna)
    series = _ok(api.post(BASE + 'events/', {
        'title': 'Miete prüfen', 'starts_at': '2026-11-30T09:00:00+01:00', 'ends_at': '2026-11-30T09:15:00+01:00',
        'timezone': 'Europe/Berlin', 'recurrence': 'custom', 'rrule': 'FREQ=WEEKLY;INTERVAL=2'}, format='json'))
    window = ('2026-12-01', '2027-01-30')
    starts = [e['starts_at'][:10] for e in _occurrences(api, *window)]
    assert starts == ['2026-12-14', '2026-12-28', '2027-01-11', '2027-01-25']
    _ok(api.post(BASE + 'event-exceptions/', {
        'event_id': series['id'], 'original_start': '2026-12-28T08:00:00Z', 'cancelled': True}, format='json'))
    starts = [e['starts_at'][:10] for e in _occurrences(api, *window)]
    assert starts == ['2026-12-14', '2027-01-11', '2027-01-25']


def test_leap_day_all_day_event_via_api(anna):
    api = _api(anna)
    _ok(api.post(BASE + 'events/', {
        'title': 'Schalttag', 'starts_at': '2028-02-29T00:00:00+01:00', 'ends_at': '2028-02-29T23:59:00+01:00',
        'all_day': True, 'timezone': 'Europe/Berlin'}, format='json'))
    hit = _occurrences(api, '2028-02-29', '2028-02-29')
    assert [e['title'] for e in hit] == ['Schalttag']
    assert _occurrences(api, '2028-03-01', '2028-03-01') == []


def test_full_text_search_tasks_and_notes_only_own(anna, ben):
    a, b = _api(anna), _api(ben)
    _ok(a.post(BASE + 'tasks/', {'title': 'Reisepass verlängern', 'description': 'Termin im Bürgeramt'}, format='json'))
    _ok(a.post(BASE + 'notes/', {'title': 'Packliste', 'body': 'Ladekabel für den Reisepass-Scanner'}, format='json'))
    _ok(b.post(BASE + 'tasks/', {'title': 'Reisepass Ben'}, format='json'))
    _ok(b.post(BASE + 'notes/', {'title': 'Ben', 'body': 'Reisepass liegt im Schrank'}, format='json'))
    tasks = [t['title'] for t in _items(a.get(BASE + 'tasks/', {'search': 'bürgeramt'}).data)]
    assert tasks == ['Reisepass verlängern']
    tasks = [t['title'] for t in _items(a.get(BASE + 'tasks/', {'search': 'Reisepass'}).data)]
    assert tasks == ['Reisepass verlängern']
    notes = [n['title'] for n in _items(a.get(BASE + 'notes/', {'search': 'reisepass'}).data)]
    assert notes == ['Packliste']


def test_note_script_stays_text_and_archive_export_only_for_owner(anna, ben):
    a = _api(anna)
    response = a.post(BASE + 'notes/', {'title': '<img src=x onerror=alert(1)>',
                                       'body': '<script>alert(1)</script> **fett**'}, format='json')
    note = _ok(response)
    assert note['title'] == '<img src=x onerror=alert(1)>'  # gespeichert als Text, Frontend rendert ohne innerHTML
    assert a.post(BASE + 'notes/', {'title': 'x', 'body': '[Link](javascript:alert(1))'},
                  format='json').status_code == 400
    assert _api(ben).get(f"{BASE}notes/{note['id']}/export/").status_code == 404
    _ok(a.post(f"{BASE}notes/{note['id']}/archive/"), 200)
    assert note['id'] not in {n['id'] for n in _items(a.get(BASE + 'notes/').data)}
    assert note['id'] in {n['id'] for n in _items(a.get(BASE + 'notes/', {'archived': '1'}).data)}
    exported = a.get(f"{BASE}notes/{note['id']}/export/")
    assert exported.status_code == 200
    _ok(a.post(f"{BASE}notes/{note['id']}/restore/"), 200)


def test_anonymous_has_no_access_to_any_planner_endpoint(anna):
    ids = _seed(_api(anna))
    anon = APIClient()
    for resource, pk in ids.items():
        assert anon.get(BASE + resource + '/').status_code in (401, 403), resource
        assert anon.get(f'{BASE}{resource}/{pk}/').status_code in (401, 403), resource
    for path in ('today/', 'summary/', 'deadlines/', 'calendars/', 'shares/', 'abos/'):
        assert anon.get(BASE + path).status_code in (401, 403), path


def test_ambient_session_cookie_does_not_open_the_planner_api(anna):
    # CSRF passend zur Architektur: Die API nimmt nur das Access-Token im Authorization-Header an (kein Cookie, das
    # ein fremder Browser-Tab mitschicken könnte). Cookie-Routen unter /auth/ prüfen CSRF (core/test_auth_phase1.py).
    api = APIClient(enforce_csrf_checks=True)
    api.force_login(anna)
    assert api.post(BASE + 'tasks/', {'title': 'ohne Token'}, format='json').status_code == 401
    assert api.get(BASE + 'tasks/').status_code == 401
