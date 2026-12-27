"""Home Phase 04 (12.12.2026): Aufgaben und Routinen – Wiederholungsregeln (Kalender/Erledigung, Monatsende,
Schaltjahr, Sommerzeit, verpasste Termine), Zustandswechsel (erledigen, rückgängig, überspringen, verschieben,
pausieren, archivieren), Idempotenz, Haushaltsgrenze und Erinnerungen über Web Push.
Fachliche Grundlage: docs/home/HOME_RECURRENCE_RULES.md, HOME_TASKS_AND_ROUTINES.md, HOME_REMINDER_BEHAVIOR.md."""

from datetime import date, datetime, time, timedelta
from unittest import mock
from zoneinfo import ZoneInfo

import pytest
from django.utils import timezone

from core import webpush
from core.models import HouseholdMembership, PushDelivery, PushSubscription, UserPreference
from haushalt import recurrence, reminders, services, stammdaten
from haushalt.models import HomeCategory, Task, TaskCompletion

pytestmark = pytest.mark.django_db

URL = '/api/v1/haushalt/aufgaben/'
BERLIN = ZoneInfo('Europe/Berlin')
PRIVATE, _ = webpush.generate_vapid_keys()
FCM = 'https://fcm.googleapis.com/fcm/send/hh'
UA_PUBLIC = 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4'
AUTH = 'BTBZMqHH6r4Tts7J_aSIgg'


def _task(household, **fields):
    return Task.objects.create(household=household, title=fields.pop('title', 'Bad putzen'), **fields)


# ---------------------------------------------------------------------------
# Wiederholungsregeln (reine Funktionen)
# ---------------------------------------------------------------------------


def test_monthly_on_the_31st_clamps_to_month_end_and_returns_to_the_31st():
    start = date(2027, 1, 31)
    dates = recurrence._calendar_dates(start, '', None, 1, start, 4)
    assert dates == [date(2027, 1, 31), date(2027, 2, 28), date(2027, 3, 31), date(2027, 4, 30)]
    leap = recurrence._calendar_dates(date(2028, 1, 31), '', None, 1, date(2028, 1, 31), 2)
    assert leap[1] == date(2028, 2, 29)


def test_yearly_from_leap_day_uses_28th_in_common_years_and_29th_again_in_leap_years():
    start = date(2028, 2, 29)
    dates = recurrence._calendar_dates(start, '', None, 12, start, 5)
    assert dates == [date(2028, 2, 29), date(2029, 2, 28), date(2030, 2, 28), date(2031, 2, 28), date(2032, 2, 29)]


def test_every_second_saturday_keeps_parity_from_the_start():
    start = date(2026, 12, 12)  # Samstag
    rule = recurrence.validate_rule('FREQ=WEEKLY;INTERVAL=2;BYDAY=SA')
    assert recurrence.next_calendar(start, rule, None, None, start) == date(2026, 12, 26)
    # Auch weit später bleibt die Parität (kein „nächster Samstag“)
    assert recurrence.first_on_or_after(start, rule, None, None, date(2027, 1, 3)) == date(2027, 1, 9)


def test_first_of_month_and_every_monday_rules():
    assert recurrence.next_calendar(date(2026, 12, 1), 'FREQ=MONTHLY;BYMONTHDAY=1', None, None, date(2026, 12, 15)) == date(2027, 1, 1)
    assert recurrence.next_calendar(date(2026, 12, 7), 'FREQ=WEEKLY;BYDAY=MO', None, None, date(2026, 12, 9)) == date(2026, 12, 14)
    assert recurrence.next_calendar(date(2026, 12, 7), 'FREQ=MONTHLY;BYDAY=-1FR', None, None, date(2026, 12, 7)) == date(2026, 12, 25)


def test_rules_across_daylight_saving_changes_stay_on_the_same_day():
    # Ende März / Ende Oktober: Termine liegen auf Kalendertagen, kein Versatz um einen Tag
    start = date(2027, 3, 22)
    rule = 'FREQ=WEEKLY;BYDAY=MO'
    assert recurrence._calendar_dates(start, rule, None, None, start, 3) == [date(2027, 3, 22), date(2027, 3, 29), date(2027, 4, 5)]
    assert recurrence.next_calendar(date(2027, 10, 25), rule, None, None, date(2027, 10, 25)) == date(2027, 11, 1)


def test_completion_based_counts_from_the_completion_day_with_month_end():
    assert recurrence.after_completion(date(2026, 12, 12), 7, None) == date(2026, 12, 19)
    assert recurrence.after_completion(date(2027, 1, 31), None, 1) == date(2027, 2, 28)
    assert recurrence.after_completion(date(2027, 11, 30), None, 3) == date(2028, 2, 29)


def test_rule_validation_rejects_count_until_and_garbage():
    for bad in ('FREQ=WEEKLY;COUNT=3', 'FREQ=DAILY;UNTIL=20271231T000000Z', 'FREQ=HOURLY', 'nonsense'):
        with pytest.raises(Exception):
            recurrence.validate_rule(bad)
    assert recurrence.interval_mirror('FREQ=WEEKLY;INTERVAL=2;BYDAY=SA') == (14, None)
    assert recurrence.interval_mirror('FREQ=YEARLY') == (None, 12)


def test_preview_is_bounded():
    dates = recurrence.preview(date(2026, 1, 1), '', 1, None, recurrence.CALENDAR, date(2026, 12, 12), date(2026, 12, 1), count=999)
    assert len(dates) == recurrence.MAX_PREVIEW


# ---------------------------------------------------------------------------
# Zustandswechsel (Dienste)
# ---------------------------------------------------------------------------


def test_calendar_late_completion_does_not_shift_the_series_and_skips_missed(household, anna):
    task = _task(household, recurrence_days=7, due_date=date(2026, 12, 1))  # Dienstag
    assert task.recurrence_mode == Task.RecurrenceMode.CALENDAR and task.series_date == date(2026, 12, 1)
    services.complete_task(task, anna, today=date(2026, 12, 3))
    task.refresh_from_db()
    assert task.due_date == date(2026, 12, 8)  # weiter Dienstag, nicht „heute + 7“
    # Zwei Wochen verpasst: nächster regulärer Termin nach heute, kein Nachholen
    services.complete_task(task, anna, today=date(2026, 12, 24))
    task.refresh_from_db()
    assert task.due_date == date(2026, 12, 29)
    assert TaskCompletion.objects.filter(task=task).count() == 2


def test_completion_based_moves_from_the_completion_day(household, anna):
    task = _task(household, recurrence_mode='erledigung', recurrence_days=7, due_date=date(2026, 12, 1))
    services.complete_task(task, anna, today=date(2026, 12, 4))
    task.refresh_from_db()
    assert task.due_date == date(2026, 12, 11) and task.series_date is None


def test_double_completion_of_the_same_occurrence_counts_once(household, anna):
    task = _task(household, recurrence_days=7, due_date=date(2026, 12, 1))
    services.complete_task(task, anna, expected_due=date(2026, 12, 1), today=date(2026, 12, 1))
    services.complete_task(task, anna, expected_due=date(2026, 12, 1), today=date(2026, 12, 1))
    assert TaskCompletion.objects.filter(task=task).count() == 1
    task.refresh_from_db()
    assert task.due_date == date(2026, 12, 8)


def test_undo_restores_due_series_assignee_and_last_done(household, anna, ben):
    task = _task(household, recurrence_days=7, due_date=date(2026, 12, 1), rotate=True, assigned_to=anna)
    task.rotation_members.set([anna, ben])
    services.complete_task(task, ben, today=date(2026, 12, 2))
    task.refresh_from_db()
    assert task.assigned_to == ben and task.due_date == date(2026, 12, 8)
    services.undo_completion(task)
    task.refresh_from_db()
    assert (task.due_date, task.series_date, task.assigned_to, task.last_done_at) == (date(2026, 12, 1), date(2026, 12, 1), anna, None)
    assert not TaskCompletion.objects.filter(task=task).exists()
    with pytest.raises(services.TaskStateError):
        services.undo_completion(task)  # nichts mehr zurückzunehmen


def test_undo_one_time_task_reopens_it(household, anna):
    task = _task(household, due_date=date(2026, 12, 1))
    services.complete_task(task, anna, today=date(2026, 12, 1))
    task.refresh_from_db()
    assert task.is_done
    services.undo_completion(task)
    task.refresh_from_db()
    assert not task.is_done and task.due_date == date(2026, 12, 1)


def test_undo_refuses_after_the_task_was_changed(household, anna):
    task = _task(household, recurrence_days=7, due_date=date(2026, 12, 1))
    services.complete_task(task, anna, today=date(2026, 12, 1))
    Task.objects.filter(pk=task.pk).update(due_date=date(2026, 12, 20))
    with pytest.raises(services.TaskStateError) as error:
        services.undo_completion(task)
    assert error.value.conflict


def test_skip_moves_to_next_regular_date_and_does_not_count_as_done(household, anna):
    task = _task(household, recurrence_days=7, due_date=date(2026, 12, 8))
    services.skip_task(task, anna, today=date(2026, 12, 7))
    task.refresh_from_db()
    assert task.due_date == date(2026, 12, 15) and task.last_done_at is None
    entry = TaskCompletion.objects.get(task=task)
    assert entry.kind == TaskCompletion.Kind.SKIPPED and entry.occurrence_date == date(2026, 12, 8)
    assert services.week_stats(household, anna)['done_this_week'] == 0
    with pytest.raises(services.TaskStateError):
        services.skip_task(_task(household, due_date=date(2026, 12, 8)), anna)  # einmalig: nicht möglich


def test_postpone_keeps_the_calendar_rhythm(household, anna):
    task = _task(household, recurrence_days=7, due_date=date(2026, 12, 8))
    services.postpone_task(task, date(2026, 12, 10), today=date(2026, 12, 7))
    task.refresh_from_db()
    assert task.due_date == date(2026, 12, 10) and task.series_date == date(2026, 12, 8)
    services.complete_task(task, anna, today=date(2026, 12, 10))
    task.refresh_from_db()
    assert task.due_date == date(2026, 12, 15)  # Rhythmus bleibt Dienstag
    with pytest.raises(services.TaskStateError):
        services.postpone_task(task, date(2026, 12, 1), today=date(2026, 12, 7))


def test_paused_and_archived_tasks_cannot_be_completed(household, anna):
    paused = _task(household, recurrence_days=7, due_date=date(2026, 12, 8), is_paused=True)
    with pytest.raises(services.TaskStateError):
        services.complete_task(paused, anna)
    archived = _task(household, due_date=date(2026, 12, 8), archived_at=timezone.now())
    with pytest.raises(services.TaskStateError):
        services.complete_task(archived, anna)


def test_resume_date_does_not_catch_up(household):
    task = _task(household, recurrence_days=7, due_date=date(2026, 11, 3), is_paused=True)  # Dienstage
    assert services.resume_date(task, today=date(2026, 12, 10)) == date(2026, 12, 15)
    done_based = _task(household, recurrence_mode='erledigung', recurrence_days=7, due_date=date(2026, 11, 3))
    assert services.resume_date(done_based, today=date(2026, 12, 10)) == date(2026, 12, 10)


# ---------------------------------------------------------------------------
# API
# ---------------------------------------------------------------------------


def test_create_calendar_routine_with_rule_and_category(anna, household, client_for):
    client = client_for(anna)
    categories = client.get('/api/v1/haushalt/stammdaten/kategorien/?bereich=aufgabe').data
    cleaning = next(c for c in categories if c['name'] == 'Reinigung')
    r = client.post(URL, {
        'title': 'Treppenhaus', 'recurrence_mode': 'kalender', 'rrule': 'FREQ=WEEKLY;INTERVAL=2;BYDAY=SA',
        'due_date': '2026-12-10', 'category_id': cleaning['id'], 'reminder_offset_minutes': 60,
    }, format='json')
    assert r.status_code == 201, r.data
    assert r.data['due_date'] == '2026-12-12'  # erster Samstag ab dem Datum
    assert r.data['recurrence_days'] == 14 and r.data['category_name'] == 'Reinigung'
    assert r.data['next_dates'][:2] == ['2026-12-12', '2026-12-26']
    task = Task.objects.get(pk=r.data['id'])
    assert task.reminder_set_by == anna and task.recurrence_start == date(2026, 12, 12)


def test_create_completion_based_and_validation_errors(anna, client_for):
    client = client_for(anna)
    ok = client.post(URL, {'title': 'Filter', 'recurrence_mode': 'erledigung', 'recurrence_months': 3}, format='json')
    assert ok.status_code == 201 and ok.data['due_date'] == timezone.localdate().isoformat()
    for body in (
        {'title': 'X', 'recurrence_mode': 'erledigung', 'rrule': 'FREQ=WEEKLY'},
        {'title': 'X', 'recurrence_mode': 'erledigung'},
        {'title': 'X', 'recurrence_mode': 'kalender', 'rrule': 'FREQ=WEEKLY;COUNT=2'},
        {'title': 'X', 'reminder_offset_minutes': 60},
        {'title': 'X', 'due_date': '2026-12-12', 'reminder_offset_minutes': 61},
    ):
        assert client.post(URL, body, format='json').status_code == 400, body


def test_category_from_another_scope_or_household_is_rejected(anna, fremd, household, client_for):
    contract = HomeCategory.objects.create(household=household, scope='vertrag', name='Energie')
    assert client_for(anna).post(URL, {'title': 'X', 'category_id': contract.id}, format='json').status_code == 400
    stammdaten.ensure_task_categories(HouseholdMembership.objects.get(user=fremd).household)
    foreign = HomeCategory.objects.filter(scope='aufgabe').exclude(household=household).first()
    assert client_for(anna).post(URL, {'title': 'X', 'category_id': foreign.id}, format='json').status_code == 400


def test_switching_from_rule_to_completion_clears_the_rule(anna, client_for):
    client = client_for(anna)
    r = client.post(URL, {'title': 'Müll', 'recurrence_mode': 'kalender', 'rrule': 'FREQ=WEEKLY;BYDAY=MO', 'due_date': '2026-12-14'}, format='json')
    p = client.patch(f'{URL}{r.data["id"]}/', {'recurrence_mode': 'erledigung', 'recurrence_days': 10}, format='json')
    assert p.status_code == 200, p.data
    assert p.data['rrule'] == '' and p.data['recurrence_days'] == 10 and p.data['series_date'] is None
    one = client.patch(f'{URL}{r.data["id"]}/', {'recurrence_mode': ''}, format='json')
    assert one.data['recurrence_mode'] == '' and one.data['recurrence_days'] is None


def test_api_complete_undo_skip_postpone_history(anna, household, client_for):
    client = client_for(anna)
    today = timezone.localdate()
    task = _task(household, recurrence_days=7, due_date=today)
    done = client.post(f'{URL}{task.id}/erledigt/', {'due_date': today.isoformat()}, format='json')
    assert done.status_code == 200 and done.data['due_date'] == (today + timedelta(days=7)).isoformat()
    again = client.post(f'{URL}{task.id}/erledigt/', {'due_date': today.isoformat()}, format='json')
    assert again.status_code == 200 and TaskCompletion.objects.filter(task=task).count() == 1
    entry = done.data['last_entry']
    assert entry['kind'] == 'erledigt'
    undo = client.post(f'{URL}{task.id}/rueckgaengig/', {'completion_id': entry['id']}, format='json')
    assert undo.status_code == 200 and undo.data['due_date'] == today.isoformat()
    assert client.post(f'{URL}{task.id}/rueckgaengig/', {'completion_id': entry['id']}, format='json').status_code == 409
    skip = client.post(f'{URL}{task.id}/ueberspringen/', {'due_date': today.isoformat()}, format='json')
    assert skip.status_code == 200 and skip.data['last_entry']['kind'] == 'uebersprungen'
    later = (today + timedelta(days=9)).isoformat()
    moved = client.post(f'{URL}{task.id}/verschieben/', {'due_date': later}, format='json')
    assert moved.status_code == 200 and moved.data['due_date'] == later and moved.data['is_postponed']
    assert client.post(f'{URL}{task.id}/verschieben/', {'due_date': 'gestern'}, format='json').status_code == 400
    history = client.get(f'{URL}{task.id}/verlauf/')
    assert history.status_code == 200 and [h['kind'] for h in history.data] == ['uebersprungen']


def test_archive_hides_task_and_restore_brings_it_back(anna, household, client_for):
    client = client_for(anna)
    task = _task(household, due_date=timezone.localdate())
    assert client.patch(f'{URL}{task.id}/', {'archived': True}, format='json').data['is_archived']
    assert [t['id'] for t in client.get(URL).data] == []
    assert [t['id'] for t in client.get(f'{URL}?status=archived').data] == [task.id]
    assert client.post(f'{URL}{task.id}/erledigt/').status_code == 400
    client.patch(f'{URL}{task.id}/', {'archived': False}, format='json')
    assert [t['id'] for t in client.get(URL).data] == [task.id]


def test_pause_and_resume_via_api_does_not_catch_up(anna, household, client_for):
    client = client_for(anna)
    old = timezone.localdate() - timedelta(days=30)
    task = _task(household, recurrence_days=7, due_date=old)
    client.patch(f'{URL}{task.id}/', {'is_paused': True}, format='json')
    assert client.post(f'{URL}{task.id}/erledigt/').status_code == 400
    resumed = client.patch(f'{URL}{task.id}/', {'is_paused': False}, format='json').data
    due = date.fromisoformat(resumed['due_date'])
    assert timezone.localdate() <= due < timezone.localdate() + timedelta(days=7)
    assert (due - old).days % 7 == 0  # Rhythmus bleibt


def test_other_household_cannot_touch_tasks(anna, fremd, household, client_for):
    task = _task(household, recurrence_days=7, due_date=timezone.localdate())
    other = client_for(fremd)
    for path in ('erledigt/', 'ueberspringen/', 'rueckgaengig/', 'verschieben/'):
        assert other.post(f'{URL}{task.id}/{path}', {'due_date': timezone.localdate().isoformat()}, format='json').status_code == 404
    assert other.get(f'{URL}{task.id}/verlauf/').status_code == 404
    assert other.patch(f'{URL}{task.id}/', {'archived': True}, format='json').status_code == 404


def test_child_account_can_tick_off_and_skip_like_before(kind, household, client_for):
    # Bestehende Regel: Kind-Konten dürfen Aufgaben abhaken (Haushaltsdienste); Phase 04 ändert das nicht.
    task = _task(household, recurrence_days=7, due_date=timezone.localdate())
    child = client_for(kind)
    assert child.post(f'{URL}{task.id}/ueberspringen/').status_code == 200


def test_existing_routines_are_migrated_to_calendar_mode(household):
    # Simuliert eine Zeile von vor Phase 04 (Intervall, kein Modus) – save() und Migration 0015 setzen dasselbe
    task = _task(household, recurrence_months=1, due_date=date(2026, 12, 31))
    Task.objects.filter(pk=task.pk).update(recurrence_mode='', recurrence_start=None, series_date=None)
    from importlib import import_module

    from django.apps import apps as global_apps
    import_module('haushalt.migrations.0015_aufgaben_routinen_bestand').forwards(global_apps, None)
    task.refresh_from_db()
    assert (task.recurrence_mode, task.recurrence_start, task.series_date) == ('kalender', date(2026, 12, 31), date(2026, 12, 31))


# ---------------------------------------------------------------------------
# Erinnerungen (Web Push)
# ---------------------------------------------------------------------------


@pytest.fixture
def keys(settings):
    settings.VAPID_PRIVATE_KEY = PRIVATE
    settings.VAPID_SUBJECT = 'mailto:test@example.org'


def _device(user):
    return PushSubscription.objects.create(user=user, endpoint=FCM + user.username, p256dh=UA_PUBLIC, auth=AUTH)


def _send(now):
    sent = []
    with mock.patch('core.webpush.requests.post', side_effect=lambda url, **kw: sent.append(url) or mock.Mock(status_code=201)):
        stats = reminders.send_due(now)
    return stats, sent


def _at(day, hour, minute=0):
    return datetime.combine(day, time(hour, minute)).replace(tzinfo=BERLIN)


def test_reminder_goes_to_assignee_exactly_once(keys, household, anna, ben):
    _device(anna)
    _device(ben)
    day = date(2027, 3, 10)
    task = _task(household, due_date=day, reminder_offset_minutes=60, assigned_to=ben, reminder_set_by=anna)
    assert reminders.moment(task) == _at(day, 8)  # ohne Uhrzeit: 09:00 minus Vorlauf
    assert _send(_at(day, 7, 50))[0]['due'] == 0  # noch nicht fällig
    stats, sent = _send(_at(day, 8, 5))
    assert stats['sent'] == 1 and sent == [FCM + ben.username]
    assert _send(_at(day, 8, 10))[0]['skipped'] == 1  # zweiter Lauf: nicht noch einmal
    assert PushDelivery.objects.filter(user=ben).count() == 1


def test_reminder_without_assignee_goes_to_setter_and_respects_topic(keys, household, anna):
    _device(anna)
    day = date(2027, 3, 10)
    _task(household, due_date=day, due_time=time(18, 0), reminder_offset_minutes=15, reminder_set_by=anna)
    UserPreference.objects.update_or_create(user=anna, defaults={'push_household': False})
    assert _send(_at(day, 17, 50))[0]['due'] == 0
    UserPreference.objects.filter(user=anna).update(push_household=True)
    assert _send(_at(day, 17, 50))[0]['sent'] == 1


def test_no_reminder_for_done_paused_archived_or_former_member(keys, household, anna, ben, fremd):
    for user in (anna, ben, fremd):
        _device(user)
    day = date(2027, 3, 10)
    _task(household, due_date=day, reminder_offset_minutes=0, assigned_to=anna, is_done=True)
    _task(household, due_date=day, reminder_offset_minutes=0, assigned_to=anna, recurrence_days=7, is_paused=True)
    _task(household, due_date=day, reminder_offset_minutes=0, assigned_to=anna, archived_at=timezone.now())
    _task(household, due_date=day, reminder_offset_minutes=0, assigned_to=fremd)  # kein Mitglied (mehr)
    assert _send(_at(day, 9, 1))[0]['due'] == 0


def test_rotation_moves_reminder_to_next_person_and_new_occurrence_reminds_again(keys, household, anna, ben):
    _device(anna)
    _device(ben)
    day = date(2027, 3, 10)
    task = _task(household, due_date=day, reminder_offset_minutes=0, recurrence_days=7, rotate=True, assigned_to=anna)
    task.rotation_members.set([anna, ben])
    assert _send(_at(day, 9, 2))[1] == [FCM + anna.username]
    services.complete_task(task, anna, today=day)
    stats, sent = _send(_at(day + timedelta(days=7), 9, 2))
    assert stats['sent'] == 1 and sent == [FCM + ben.username]


def test_reminder_respects_daylight_saving(keys, household, anna):
    _device(anna)
    day = date(2027, 3, 28)  # Umstellung auf Sommerzeit (02:00 → 03:00)
    task = _task(household, due_date=day, reminder_offset_minutes=0, reminder_set_by=anna)
    assert reminders.moment(task).utcoffset() == timedelta(hours=2)  # 09:00 Sommerzeit
    assert _send(_at(day, 9, 1))[0]['sent'] == 1


def test_disabled_push_sends_nothing(settings, household, anna):
    settings.VAPID_PRIVATE_KEY = ''
    _device(anna)
    _task(household, due_date=date(2027, 3, 10), reminder_offset_minutes=0, reminder_set_by=anna)
    assert reminders.send_due(_at(date(2027, 3, 10), 9, 1)) == {'due': 0, 'sent': 0, 'skipped': 0, 'failed': 0}


def test_push_settings_expose_household_topic(anna, client_for):
    client = client_for(anna)
    assert client.get('/api/v1/push/').data['preferences']['household'] is True
    assert client.patch('/api/v1/push/preferences/', {'household': False}, format='json').data['household'] is False
    assert UserPreference.objects.get(user=anna).push_household is False


def test_new_household_gets_task_categories_without_any_request(db):
    from core.models import Household

    household = Household.objects.create(name='Neu')
    names = set(HomeCategory.objects.filter(household=household, scope='aufgabe').values_list('name', flat=True))
    assert names == set(stammdaten.SEED_TASK_CATEGORIES)
    stammdaten.ensure_task_categories(household)  # zweiter Aufruf legt nichts doppelt an
    assert HomeCategory.objects.filter(household=household, scope='aufgabe').count() == 3


def test_migration_seeds_task_categories_for_existing_households(household):
    from importlib import import_module

    from django.apps import apps as global_apps

    HomeCategory.objects.filter(household=household, scope='aufgabe').delete()
    from haushalt.models import HouseholdSettings

    HouseholdSettings.objects.filter(household=household).update(task_categories_seeded=False)
    import_module('haushalt.migrations.0015_aufgaben_routinen_bestand').seed_categories(global_apps, None)
    assert HomeCategory.objects.filter(household=household, scope='aufgabe').count() == 3
