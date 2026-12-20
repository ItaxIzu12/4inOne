"""Planner Phase 02 (08.12.2026): Migration 0011 übernimmt bestehende Daten, ohne etwas zu verlieren (nur Testdatenbank)."""

from datetime import date, datetime
from zoneinfo import ZoneInfo

import pytest
from django.db import connection
from django.db.migrations.executor import MigrationExecutor

pytestmark = pytest.mark.django_db(transaction=True)

BEFORE = [('organisation', '0010_planner_foundation')]
AFTER = [('organisation', '0011_planner_data')]
BERLIN = ZoneInfo('Europe/Berlin')


def _migrate(target):
    executor = MigrationExecutor(connection)
    executor.loader.build_graph()
    executor.migrate(target)
    return executor.loader.project_state(target).apps


def test_0011_backfills_all_day_dates_and_projects_and_can_be_reversed(django_user_model):
    apps = _migrate(BEFORE)
    anna_id = django_user_model.objects.create_user(username='anna@example.com', email='anna@example.com', password='irrelevant-1A').pk
    ben_id = django_user_model.objects.create_user(username='ben@example.com', email='ben@example.com', password='irrelevant-1A').pk
    Event = apps.get_model('organisation', 'PersonalEvent')
    Task = apps.get_model('organisation', 'PersonalTask')
    Event.objects.create(owner_id=anna_id, title='Urlaub', all_day=True, starts_at=datetime(2026, 7, 1, tzinfo=BERLIN),
                         ends_at=datetime(2026, 7, 3, tzinfo=BERLIN))
    timed = Event.objects.create(owner_id=anna_id, title='Arzt', starts_at=datetime(2026, 7, 1, 10, tzinfo=BERLIN))
    for owner, text in ((anna_id, 'Familie'), (anna_id, 'familie '), (anna_id, 'Hausbau'), (ben_id, 'Familie'), (anna_id, '')):
        Task.objects.create(owner_id=owner, title='T', project=text)

    apps = _migrate(AFTER)
    Event = apps.get_model('organisation', 'PersonalEvent')
    Task = apps.get_model('organisation', 'PersonalTask')
    Project = apps.get_model('organisation', 'PersonalProject')
    holiday = Event.objects.get(title='Urlaub')
    assert (holiday.start_date, holiday.end_date) == (date(2026, 7, 1), date(2026, 7, 3))
    assert Event.objects.get(pk=timed.pk).start_date is None
    assert Project.objects.filter(owner_id=anna_id).count() == 2
    assert Project.objects.filter(owner_id=ben_id).count() == 1
    family = Project.objects.get(owner_id=anna_id, title='Familie')
    assert Task.objects.filter(project_ref=family).count() == 2
    assert Task.objects.filter(project_ref__isnull=True).count() == 1
    assert sorted(Task.objects.values_list('project', flat=True)) == ['', 'Familie', 'Familie', 'Hausbau', 'familie ']  # Text unverändert

    apps = _migrate(BEFORE)
    Task = apps.get_model('organisation', 'PersonalTask')
    assert Task.objects.count() == 5
    assert Task.objects.filter(project_ref__isnull=False).count() == 0
    _migrate(AFTER)
