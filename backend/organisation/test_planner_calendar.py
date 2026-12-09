"""Planner Phase 02 (08.12.2026): Termine – Zeitzonen, ganztägige Daten, eigene Regeln, Ausnahmen, Serien teilen."""

from datetime import date, datetime, timezone as dt_timezone
from zoneinfo import ZoneInfo

import pytest
from django.contrib.auth import get_user_model
from django.db import IntegrityError, transaction
from rest_framework.test import APIClient

from organisation import services
from organisation.models import EventException, PersonalEvent

pytestmark = pytest.mark.django_db

EVENTS = '/api/v1/organisation/events/'
EXC = '/api/v1/organisation/event-exceptions/'
BERLIN = ZoneInfo('Europe/Berlin')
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


def _range(client, start, end, tz='Europe/Berlin'):
    response = client.get(EVENTS, {'start': start, 'end': end, 'tz': tz})
    assert response.status_code == 200, response.content
    return response.json()


# ---- ganztägig = lokale Daten ----

def test_all_day_event_with_dates_keeps_its_local_day_in_every_zone(anna):
    client = _client(anna)
    r = client.post(EVENTS, {'title': 'Geburtstag', 'all_day': True, 'start_date': '2026-12-24'}, format='json')
    assert r.status_code == 201, r.content
    assert r.json()['start_date'] == '2026-12-24'
    for tz in ('Europe/Berlin', 'America/Los_Angeles', 'Pacific/Auckland'):
        rows = _range(client, '2026-12-24', '2026-12-24', tz)
        assert [row['start_date'] for row in rows] == ['2026-12-24'], tz


def test_legacy_all_day_contract_with_starts_at_still_works(anna):
    r = _client(anna).post(EVENTS, {'title': 'Urlaub', 'all_day': True, 'starts_at': '2026-07-01T00:00:00+02:00',
                                    'ends_at': '2026-07-03T00:00:00+02:00'}, format='json')
    assert r.status_code == 201, r.content
    event = PersonalEvent.objects.get()
    assert (event.start_date, event.end_date) == (date(2026, 7, 1), date(2026, 7, 3))
    assert event.starts_at == datetime(2026, 7, 1, tzinfo=BERLIN)


def test_all_day_end_before_start_is_rejected(anna):
    r = _client(anna).post(EVENTS, {'title': 'X', 'all_day': True, 'start_date': '2026-07-03', 'end_date': '2026-07-01'}, format='json')
    assert r.status_code == 400
    assert 'end_date' in r.json()


def test_unknown_timezone_is_rejected(anna):
    r = _client(anna).post(EVENTS, {'title': 'X', 'starts_at': '2026-07-01T10:00:00Z', 'timezone': 'Mars/Olympus'}, format='json')
    assert r.status_code == 400 and 'timezone' in r.json()


# ---- eigene Regeln und Sommerzeit ----

def test_custom_rule_is_validated_and_expanded_with_local_time(anna):
    client = _client(anna)
    r = client.post(EVENTS, {'title': 'Sport', 'starts_at': '2026-03-23T18:00:00+01:00', 'rrule': 'FREQ=WEEKLY;BYDAY=MO,WE;COUNT=4'}, format='json')
    assert r.status_code == 201, r.content
    assert r.json()['recurrence'] == 'custom'
    rows = _range(client, '2026-03-01', '2026-04-30')
    assert [datetime.fromisoformat(row['starts_at']).astimezone(BERLIN).strftime('%d %H:%M') for row in rows] == [
        '23 18:00', '25 18:00', '30 18:00', '01 18:00',
    ]
    bad = client.post(EVENTS, {'title': 'X', 'starts_at': '2026-03-23T18:00:00Z', 'rrule': 'FREQ=SECONDLY'}, format='json')
    assert bad.status_code == 400 and 'rrule' in bad.json()


def test_simple_recurrence_clears_custom_rule(anna):
    client = _client(anna)
    event_id = client.post(EVENTS, {'title': 'S', 'starts_at': '2026-03-23T18:00:00Z', 'rrule': 'FREQ=DAILY'}, format='json').json()['id']
    r = client.patch(f'{EVENTS}{event_id}/', {'recurrence': 'weekly'}, format='json')
    assert r.status_code == 200, r.content
    assert r.json()['rrule'] == ''


def test_rrule_only_with_custom_recurrence_is_enforced_by_the_database(anna):
    with pytest.raises(IntegrityError), transaction.atomic():
        PersonalEvent.objects.create(owner=anna, title='X', starts_at=datetime(2026, 1, 1, tzinfo=UTC), recurrence='weekly', rrule='FREQ=DAILY')


def test_range_query_of_old_series_is_bounded(anna):
    PersonalEvent.objects.create(owner=anna, title='Täglich seit 2000', starts_at=datetime(2000, 1, 1, 8, tzinfo=UTC), recurrence='daily')
    rows = _range(_client(anna), '2026-06-01', '2026-06-07')
    assert len(rows) == 7


# ---- Ausnahmen ----

def _weekly(owner):
    return PersonalEvent.objects.create(owner=owner, title='Team', starts_at=datetime(2026, 6, 1, 8, tzinfo=UTC),
                                        ends_at=datetime(2026, 6, 1, 9, tzinfo=UTC), recurrence='weekly')


def test_cancelled_exception_removes_one_occurrence(anna):
    event = _weekly(anna)
    client = _client(anna)
    r = client.post(EXC, {'event_id': event.pk, 'original_start': '2026-06-08T08:00:00Z', 'cancelled': True}, format='json')
    assert r.status_code == 201, r.content
    starts = [row['starts_at'][:10] for row in _range(client, '2026-06-01', '2026-06-21')]
    assert starts == ['2026-06-01', '2026-06-15']
    # Löschen der Ausnahme stellt das Vorkommen wieder her
    assert client.delete(f"{EXC}{r.json()['id']}/").status_code == 204
    assert len(_range(client, '2026-06-01', '2026-06-21')) == 3


def test_modified_exception_moves_and_retitles_one_occurrence(anna):
    event = _weekly(anna)
    client = _client(anna)
    r = client.post(EXC, {'event_id': event.pk, 'original_start': '2026-06-08T08:00:00Z', 'title': 'Team (verschoben)',
                          'starts_at': '2026-06-09T12:00:00Z', 'ends_at': '2026-06-09T13:00:00Z'}, format='json')
    assert r.status_code == 201, r.content
    rows = _range(client, '2026-06-08', '2026-06-09')
    assert len(rows) == 1
    assert rows[0]['title'] == 'Team (verschoben)'
    assert datetime.fromisoformat(rows[0]['starts_at']) == datetime(2026, 6, 9, 12, tzinfo=UTC)
    assert rows[0]['original_start'].startswith('2026-06-08T08:00')
    assert rows[0]['exception_id'] == r.json()['id']


def test_exception_needs_an_existing_occurrence_and_is_unique(anna):
    event = _weekly(anna)
    client = _client(anna)
    wrong = client.post(EXC, {'event_id': event.pk, 'original_start': '2026-06-09T08:00:00Z', 'cancelled': True}, format='json')
    assert wrong.status_code == 400 and 'original_start' in wrong.json()
    payload = {'event_id': event.pk, 'original_start': '2026-06-08T08:00:00Z', 'cancelled': True}
    assert client.post(EXC, payload, format='json').status_code == 201
    assert client.post(EXC, payload, format='json').status_code == 400
    single = PersonalEvent.objects.create(owner=anna, title='Einmal', starts_at=datetime(2026, 6, 1, 8, tzinfo=UTC))
    r = client.post(EXC, {'event_id': single.pk, 'original_start': '2026-06-01T08:00:00Z', 'cancelled': True}, format='json')
    assert r.status_code == 400 and 'event_id' in r.json()


def test_exceptions_of_foreign_series_are_invisible(anna, dora):
    event = _weekly(anna)
    exception = EventException.objects.create(event=event, original_start=datetime(2026, 6, 8, 8, tzinfo=UTC), cancelled=True)
    client = _client(dora)
    r = client.post(EXC, {'event_id': event.pk, 'original_start': '2026-06-15T08:00:00Z', 'cancelled': True}, format='json')
    assert r.status_code == 400 and r.json()['event_id'] == ['Nicht gefunden.']
    assert client.get(EXC).json() == []
    assert client.get(f'{EXC}{exception.pk}/').status_code == 404
    assert client.delete(f'{EXC}{exception.pk}/').status_code == 404
    assert EventException.objects.filter(pk=exception.pk).exists()


# ---- Serie ab einem Vorkommen ändern ----

def test_split_series_ends_old_series_and_starts_new_one_with_changes(anna):
    event = _weekly(anna)
    later = EventException.objects.create(event=event, original_start=datetime(2026, 6, 22, 8, tzinfo=UTC), cancelled=True)
    client = _client(anna)
    r = client.post(f'{EVENTS}{event.pk}/split/', {'original_start': '2026-06-15T08:00:00Z', 'title': 'Team neu'}, format='json')
    assert r.status_code == 201, r.content
    successor = PersonalEvent.objects.get(pk=r.json()['id'])
    assert successor.title == 'Team neu'
    later.refresh_from_db()
    assert later.event_id == successor.pk
    rows = _range(client, '2026-06-01', '2026-07-06')
    assert [(row['starts_at'][:10], row['title']) for row in rows] == [
        ('2026-06-01', 'Team'), ('2026-06-08', 'Team'), ('2026-06-15', 'Team neu'), ('2026-06-29', 'Team neu'), ('2026-07-06', 'Team neu'),
    ]


def test_split_with_count_keeps_the_total_number(anna):
    event = PersonalEvent.objects.create(owner=anna, title='Kurs', starts_at=datetime(2026, 6, 1, 8, tzinfo=UTC),
                                         recurrence='custom', rrule='FREQ=WEEKLY;COUNT=6')
    successor = services.split_series(event, datetime(2026, 6, 15, 8, tzinfo=UTC))
    rows = services.occurrences_between(anna, date(2026, 5, 1), date(2026, 9, 1), BERLIN)
    assert len(rows) == 6
    assert sum(1 for row in rows if row.event.pk == successor.pk) == 4


def test_split_rejects_stale_version_and_foreign_users(anna, dora):
    event = _weekly(anna)
    stale = _client(anna).post(f'{EVENTS}{event.pk}/split/', {'original_start': '2026-06-15T08:00:00Z', 'version': 99}, format='json')
    assert stale.status_code == 409 and stale.json()['current_version'] == 1
    foreign = _client(dora).post(f'{EVENTS}{event.pk}/split/', {'original_start': '2026-06-15T08:00:00Z'}, format='json')
    assert foreign.status_code == 404
    assert PersonalEvent.objects.count() == 1


# ---- Versionen ----

def test_event_update_with_stale_version_returns_409(anna):
    client = _client(anna)
    event_id = client.post(EVENTS, {'title': 'A', 'starts_at': '2026-06-01T08:00:00Z'}, format='json').json()['id']
    first = client.patch(f'{EVENTS}{event_id}/', {'title': 'B', 'version': 1}, format='json')
    assert first.status_code == 200 and first.json()['version'] == 2
    second = client.patch(f'{EVENTS}{event_id}/', {'title': 'C', 'version': 1}, format='json')
    assert second.status_code == 409
    assert PersonalEvent.objects.get(pk=event_id).title == 'B'
    # ohne version bleibt „letzte Änderung gewinnt“ (alter Vertrag)
    assert client.patch(f'{EVENTS}{event_id}/', {'title': 'D'}, format='json').status_code == 200


# ---- gemeinsame Kalender: sehen ja, Ausnahmen nur mit Bearbeitungsrecht ----

def test_viewer_of_shared_calendar_cannot_create_exceptions_but_can_set_reminders(anna, dora):
    from organisation.models import CalendarMember, SharedCalendar

    calendar = SharedCalendar.objects.create(owner=anna, name='Familie')
    CalendarMember.objects.create(calendar=calendar, user=anna, role=CalendarMember.Role.OWNER)
    CalendarMember.objects.create(calendar=calendar, user=dora, role=CalendarMember.Role.VIEWER)
    event = PersonalEvent.objects.create(owner=anna, calendar=calendar, title='Training', starts_at=datetime(2030, 6, 3, 17, tzinfo=UTC),
                                         recurrence='weekly')
    client = _client(dora)
    r = client.post(EXC, {'event_id': event.pk, 'original_start': '2030-06-10T17:00:00Z', 'cancelled': True}, format='json')
    assert r.status_code == 403
    assert not EventException.objects.exists()
    reminder = client.post('/api/v1/organisation/reminders/', {'event_id': event.pk, 'minutes_before': 30}, format='json')
    assert reminder.status_code == 201, reminder.content
    # Erinnerungen sind privat: Anna sieht Doras nicht
    assert _client(anna).get('/api/v1/organisation/reminders/').json() == []
    CalendarMember.objects.filter(user=dora).update(role=CalendarMember.Role.EDITOR)
    r = client.post(EXC, {'event_id': event.pk, 'original_start': '2030-06-10T17:00:00Z', 'cancelled': True}, format='json')
    assert r.status_code == 201, r.content
