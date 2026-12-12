"""Planner-Verfeinerungen (09.12.2026): Ausnahmen wandern mit der Serie, Aufgaben rechnen in ihrer Zone,
Rate-Limits für Organisation (Audit R2), ICS-Import mit ganztägigen Daten und einer Dubletten-Abfrage."""

from datetime import date, datetime, timedelta, timezone as dt_timezone
from unittest import mock
from zoneinfo import ZoneInfo

import pytest
from django.contrib.auth import get_user_model
from django.db import connection
from django.test.utils import CaptureQueriesContext
from rest_framework.test import APIClient

from organisation import services
from organisation.models import EventException, PersonalEvent, PersonalTask, Reminder

pytestmark = pytest.mark.django_db

BASE = '/api/v1/organisation/'
UTC = dt_timezone.utc
BERLIN = ZoneInfo('Europe/Berlin')


def _user(name):
    return get_user_model().objects.create_user(username=f'{name}@example.com', email=f'{name}@example.com', password='irrelevant-1A')


def _client(user):
    client = APIClient()
    client.force_authenticate(user)
    return client


@pytest.fixture
def anna():
    return _user('anna')


def _weekly(owner, **extra):
    return PersonalEvent.objects.create(owner=owner, title='Team', starts_at=datetime(2026, 6, 1, 8, tzinfo=UTC),
                                        ends_at=datetime(2026, 6, 1, 9, tzinfo=UTC), recurrence='weekly', **extra)


def _exc(event, when, **fields):
    return EventException.objects.create(event=event, original_start=when, **fields)


# ---- Ausnahmen wandern mit der Serie ----

def test_moving_the_series_time_moves_its_exceptions(anna):
    event = _weekly(anna)
    cancelled = _exc(event, datetime(2026, 6, 8, 8, tzinfo=UTC), cancelled=True)
    renamed = _exc(event, datetime(2026, 6, 15, 8, tzinfo=UTC), title='Team (Gast)')
    r = _client(anna).patch(f'{BASE}events/{event.pk}/', {'starts_at': '2026-06-01T09:30:00Z', 'ends_at': '2026-06-01T10:30:00Z'}, format='json')
    assert r.status_code == 200, r.content
    assert 'dropped_exceptions' not in r.json()
    cancelled.refresh_from_db(), renamed.refresh_from_db()
    assert cancelled.original_start == datetime(2026, 6, 8, 9, 30, tzinfo=UTC)
    assert renamed.original_start == datetime(2026, 6, 15, 9, 30, tzinfo=UTC)  # dieselbe ID
    rows = _client(anna).get(BASE + 'events/', {'start': '2026-06-01', 'end': '2026-06-21'}).json()
    assert [(datetime.fromisoformat(row['starts_at']), row['title']) for row in rows] == [
        (datetime(2026, 6, 1, 9, 30, tzinfo=UTC), 'Team'), (datetime(2026, 6, 15, 9, 30, tzinfo=UTC), 'Team (Gast)'),
    ]


def test_moving_the_start_date_shifts_exceptions_by_the_same_days(anna):
    event = _weekly(anna)  # montags
    exception = _exc(event, datetime(2026, 6, 8, 8, tzinfo=UTC), cancelled=True)
    _client(anna).patch(f'{BASE}events/{event.pk}/', {'starts_at': '2026-06-03T08:00:00Z', 'ends_at': '2026-06-03T09:00:00Z'}, format='json')
    exception.refresh_from_db()
    assert exception.original_start == datetime(2026, 6, 10, 8, tzinfo=UTC)  # mittwochs


def test_changing_the_timezone_keeps_exceptions_at_the_same_local_time(anna):
    event = _weekly(anna)  # 10:00 Berlin (Sommerzeit)
    exception = _exc(event, datetime(2026, 6, 8, 8, tzinfo=UTC), cancelled=True)
    r = _client(anna).patch(f'{BASE}events/{event.pk}/', {'timezone': 'Europe/London', 'starts_at': '2026-06-01T09:00:00Z',
                                                           'ends_at': '2026-06-01T10:00:00Z'}, format='json')
    assert r.status_code == 200, r.content
    exception.refresh_from_db()
    assert exception.original_start == datetime(2026, 6, 8, 9, tzinfo=UTC)  # 10:00 London


def test_rule_change_keeps_still_valid_exceptions_and_reports_dropped_ones(anna):
    event = PersonalEvent.objects.create(owner=anna, title='Kurs', starts_at=datetime(2026, 6, 1, 8, tzinfo=UTC),
                                         recurrence='custom', rrule='FREQ=WEEKLY;BYDAY=MO,WE')
    monday = _exc(event, datetime(2026, 6, 8, 8, tzinfo=UTC), cancelled=True)
    wednesday = _exc(event, datetime(2026, 6, 10, 8, tzinfo=UTC), cancelled=True)
    r = _client(anna).patch(f'{BASE}events/{event.pk}/', {'rrule': 'FREQ=WEEKLY;BYDAY=MO'}, format='json')
    assert r.status_code == 200, r.content
    assert r.json()['dropped_exceptions'] == 1
    assert EventException.objects.filter(pk=monday.pk).exists()
    assert not EventException.objects.filter(pk=wednesday.pk).exists()


def test_ending_the_repetition_removes_all_exceptions(anna):
    event = _weekly(anna)
    _exc(event, datetime(2026, 6, 8, 8, tzinfo=UTC), cancelled=True)
    r = _client(anna).patch(f'{BASE}events/{event.pk}/', {'recurrence': ''}, format='json')
    assert r.status_code == 200, r.content
    assert r.json()['dropped_exceptions'] == 1
    assert not EventException.objects.exists()


def test_unrelated_changes_leave_exceptions_untouched(anna):
    event = _weekly(anna)
    exception = _exc(event, datetime(2026, 6, 8, 8, tzinfo=UTC), cancelled=True)
    with mock.patch('organisation.services.EventException.objects.bulk_create') as created:
        _client(anna).patch(f'{BASE}events/{event.pk}/', {'title': 'Team-Runde', 'location': 'Raum 2'}, format='json')
    created.assert_not_called()
    exception.refresh_from_db()
    assert exception.original_start == datetime(2026, 6, 8, 8, tzinfo=UTC)


def test_swapping_keys_does_not_hit_the_unique_constraint(anna):
    event = PersonalEvent.objects.create(owner=anna, title='Täglich', starts_at=datetime(2026, 6, 1, 8, tzinfo=UTC), recurrence='daily')
    first = _exc(event, datetime(2026, 6, 2, 8, tzinfo=UTC), title='A')
    second = _exc(event, datetime(2026, 6, 3, 8, tzinfo=UTC), title='B')
    before = services.series_snapshot(event)
    event.starts_at = datetime(2026, 6, 2, 8, tzinfo=UTC)  # einen Tag später: A → 3., B → 4.
    event.save()
    assert services.realign_exceptions(event, before) == 0
    first.refresh_from_db(), second.refresh_from_db()
    assert (first.original_start.day, second.original_start.day) == (3, 4)


# ---- Aufgaben rechnen in ihrer Zone ----

def test_task_takes_the_zone_of_the_request_or_the_body(anna):
    client = _client(anna)
    implicit = client.post(BASE + 'tasks/?timezone=America/New_York', {'title': 'A'}, format='json')
    assert implicit.status_code == 201 and implicit.json()['timezone'] == 'America/New_York'
    explicit = client.post(BASE + 'tasks/?timezone=America/New_York', {'title': 'B', 'timezone': 'Asia/Tokyo'}, format='json')
    assert explicit.json()['timezone'] == 'Asia/Tokyo'
    default = client.post(BASE + 'tasks/', {'title': 'C'}, format='json')
    assert default.json()['timezone'] == 'Europe/Berlin'
    assert client.post(BASE + 'tasks/', {'title': 'D', 'timezone': 'Mond/Basis'}, format='json').status_code == 400
    assert client.post(BASE + 'tasks/?timezone=Mond/Basis', {'title': 'E'}, format='json').status_code == 400


def test_overdue_uses_the_persons_today(anna):
    PersonalTask.objects.create(owner=anna, title='Fällig 9.12.', due_date=date(2026, 12, 9))
    # 10.12. 03:00 in Berlin = 9.12. 21:00 in New York
    with mock.patch('organisation.views.timezone.now', return_value=datetime(2026, 12, 10, 2, 0, tzinfo=UTC)):
        berlin = _client(anna).get(BASE + 'tasks/', {'overdue': '1', 'timezone': 'Europe/Berlin'}).json()
        new_york = _client(anna).get(BASE + 'tasks/', {'overdue': '1', 'timezone': 'America/New_York'}).json()
    assert [t['title'] for t in berlin] == ['Fällig 9.12.']
    assert new_york == []


def test_recurring_task_advances_from_its_own_today(anna):
    task = PersonalTask.objects.create(owner=anna, title='Gießen', due_date=date(2026, 12, 1), recurrence_days=1, timezone='America/New_York')
    # 10.12. 02:00 UTC: in New York noch der 9.12. → nächste Fälligkeit 10.12. (in Berlin wäre es der 11.12.)
    with mock.patch('organisation.services.timezone.now', return_value=datetime(2026, 12, 10, 2, 0, tzinfo=UTC)):
        services.complete_task(task)
    task.refresh_from_db()
    assert task.due_date == date(2026, 12, 10)


def test_task_reminder_uses_nine_oclock_in_the_task_zone(anna):
    task = PersonalTask.objects.create(owner=anna, title='T', due_date=date(2030, 1, 10), timezone='Asia/Tokyo')
    reminder = Reminder.objects.create(owner=anna, task=task, minutes_before=0)
    assert services.reminder_due_at(reminder, now=datetime(2029, 1, 1, tzinfo=UTC)) == datetime(2030, 1, 10, 0, 0, tzinfo=UTC)


# ---- Rate-Limits (Audit R2) ----

def test_import_has_its_own_tight_limit(anna, settings):
    rates = {**settings.REST_FRAMEWORK['DEFAULT_THROTTLE_RATES'], 'organisation_import': '2/hour'}
    with mock.patch('rest_framework.throttling.SimpleRateThrottle.THROTTLE_RATES', rates):
        client = _client(anna)
        payload = {'rows': [{'title': 'X', 'starts_at': '2026-06-01T08:00:00Z'}], 'dry_run': True}
        assert [client.post(BASE + 'events/import/', payload, format='json').status_code for _ in range(3)] == [200, 200, 429]


def test_writes_are_limited_reads_are_not(anna, settings):
    rates = {**settings.REST_FRAMEWORK['DEFAULT_THROTTLE_RATES'], 'organisation_write': '3/min'}
    with mock.patch('rest_framework.throttling.SimpleRateThrottle.THROTTLE_RATES', rates):
        client = _client(anna)
        codes = [client.post(BASE + 'tags/', {'name': f't{i}'}, format='json').status_code for i in range(4)]
        assert codes == [201, 201, 201, 429]
        assert client.get(BASE + 'tags/').status_code == 200
        assert client.get(BASE + 'tasks/').status_code == 200
        other = _client(_user('ben'))  # je Person
        assert other.post(BASE + 'tags/', {'name': 'x'}, format='json').status_code == 201


# ---- ICS-Import ----

def test_import_derives_all_day_dates_and_checks_duplicates_in_one_query(anna):
    PersonalEvent.objects.create(owner=anna, title='Arzt', starts_at=datetime(2026, 6, 1, 8, tzinfo=UTC))
    rows = [{'title': 'Urlaub', 'all_day': True, 'starts_at': '2026-07-01T00:00:00+02:00', 'ends_at': '2026-07-03T00:00:00+02:00'},
            {'title': 'arzt', 'starts_at': '2026-06-01T08:00:00Z'}]
    rows += [{'title': f'Termin {i}', 'starts_at': f'2026-08-{i + 1:02d}T08:00:00Z'} for i in range(20)]
    with CaptureQueriesContext(connection) as queries:
        r = _client(anna).post(BASE + 'events/import/', {'rows': rows}, format='json')
    assert r.status_code == 201, r.content
    assert (r.json()['created'], r.json()['duplicates']) == (21, 1)
    assert r.json()['rows'][1]['status'] == 'duplicate'
    assert all('_key' not in row for row in r.json()['rows'])
    holiday = PersonalEvent.objects.get(title='Urlaub')
    assert (holiday.start_date, holiday.end_date) == (date(2026, 7, 1), date(2026, 7, 3))
    duplicate_checks = [q for q in queries.captured_queries if q['sql'].startswith('SELECT') and '"title"' in q['sql'] and 'organisation_personalevent' in q['sql']]
    assert len(duplicate_checks) <= 1
    assert timedelta(0) <= holiday.ends_at - holiday.starts_at
