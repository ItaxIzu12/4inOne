"""Planner Phase 05 (09.12.2026): Termin-Erinnerungen über Web Push (genau einmal, Serien, Ausnahmen, Verschieben,
Löschen, Sommerzeit, ganztägig, Sichtbarkeit), ICS-Export (nur eigene Termine, Serien mit Zone, Ausnahmen,
ganztägig ohne Verschiebung), Wochenbeginn als Einstellung und serverseitige Prüfung von Datum und Uhrzeit."""

from datetime import date, datetime, timedelta, timezone as dt_timezone
from unittest import mock
from zoneinfo import ZoneInfo

import pytest
from django.contrib.auth import get_user_model
from rest_framework.test import APIClient

from core import webpush
from core.models import PushDelivery, PushSubscription, UserPreference
from organisation import ics_export, reminder_push, services
from organisation.models import CalendarMember, EventException, PersonalEvent, Reminder, SharedCalendar

pytestmark = pytest.mark.django_db

BERLIN = ZoneInfo('Europe/Berlin')
UTC = dt_timezone.utc
PRIVATE, _ = webpush.generate_vapid_keys()
FCM = 'https://fcm.googleapis.com/fcm/send/abc123'
UA_PUBLIC = 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4'
AUTH = 'BTBZMqHH6r4Tts7J_aSIgg'
EVENTS = '/api/v1/organisation/events/'


@pytest.fixture
def keys(settings):
    settings.VAPID_PRIVATE_KEY = PRIVATE
    settings.VAPID_SUBJECT = 'mailto:test@example.org'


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


def _device(user, suffix=''):
    return PushSubscription.objects.create(user=user, endpoint=FCM + user.username + suffix, p256dh=UA_PUBLIC, auth=AUTH)


def _event(owner, start, **extra):
    extra.setdefault('title', 'Zahnarzt')
    return PersonalEvent.objects.create(owner=owner, starts_at=start, **extra)


class _Sent:
    def __init__(self):
        self.calls = []

    def __call__(self, url, **kwargs):
        self.calls.append(url)
        return mock.Mock(status_code=201)


def _run(now, sent=None):
    sent = sent if sent is not None else _Sent()
    with mock.patch('core.webpush.requests.post', side_effect=sent):
        stats = reminder_push.send_due(now)
    return stats, sent


# ---------------------------------------------------------------------------- Erinnerungen per Push


def test_reminder_is_sent_once_in_its_window(keys, anna):
    _device(anna)
    start = datetime(2026, 12, 10, 10, 0, tzinfo=BERLIN)
    Reminder.objects.create(owner=anna, event=_event(anna, start, location='Praxis Weber'), minutes_before=30)
    early, _ = _run(start - timedelta(minutes=45))
    assert early['due'] == 0
    stats, sent = _run(start - timedelta(minutes=28))
    assert stats == {'due': 1, 'sent': 1, 'skipped': 0, 'failed': 0} and len(sent.calls) == 1
    again, sent_again = _run(start - timedelta(minutes=23))
    assert again['skipped'] == 1 and again['sent'] == 0 and not sent_again.calls
    assert PushDelivery.objects.filter(user=anna, key__startswith='cal:').count() == 1


def test_reminder_text_and_link(keys, anna):
    _device(anna)
    start = datetime(2026, 12, 10, 10, 0, tzinfo=BERLIN)
    event = _event(anna, start, location='Praxis Weber')
    Reminder.objects.create(owner=anna, event=event, minutes_before=60)
    [due] = reminder_push.due_reminders(start - timedelta(minutes=55))
    assert due.title == 'Zahnarzt'
    assert due.body == 'heute um 10:00 Uhr · Praxis Weber'
    assert due.url == f'/organisation?kind=event&id={event.pk}'


def test_moved_event_reminds_at_new_time_and_deleted_event_never(keys, anna):
    _device(anna)
    start = datetime(2026, 12, 10, 10, 0, tzinfo=BERLIN)
    event = _event(anna, start)
    Reminder.objects.create(owner=anna, event=event, minutes_before=15)
    assert _run(start - timedelta(minutes=10))[0]['sent'] == 1
    event.starts_at = start + timedelta(hours=2)
    event.save()
    assert _run(start + timedelta(hours=2) - timedelta(minutes=10))[0]['sent'] == 1  # neuer Zeitpunkt = neue Mitteilung
    event.delete()
    assert not Reminder.objects.filter(owner=anna).exists()
    assert _run(start + timedelta(hours=2) - timedelta(minutes=5))[0]['due'] == 0


def test_series_reminds_each_occurrence_and_respects_exceptions(keys, anna):
    _device(anna)
    start = datetime(2026, 12, 7, 18, 0, tzinfo=BERLIN)  # Montag
    event = _event(anna, start, recurrence='daily', title='Training')
    Reminder.objects.create(owner=anna, event=event, minutes_before=10)
    # Dienstag abgesagt, Mittwoch auf 19:00 verschoben und umbenannt
    tuesday = (start + timedelta(days=1)).astimezone(UTC)
    wednesday = (start + timedelta(days=2)).astimezone(UTC)
    EventException.objects.create(event=event, original_start=tuesday, cancelled=True)
    EventException.objects.create(event=event, original_start=wednesday, title='Training (Halle B)',
                                  starts_at=wednesday + timedelta(hours=1))
    assert _run(start + timedelta(days=1) - timedelta(minutes=5))[0]['due'] == 0
    assert reminder_push.due_reminders(start + timedelta(days=2) - timedelta(minutes=5)) == []
    [moved] = reminder_push.due_reminders(start + timedelta(days=2, hours=1) - timedelta(minutes=5))
    assert moved.title == 'Training (Halle B)' and '19:00' in moved.body
    assert _run(start + timedelta(days=3) - timedelta(minutes=5))[0]['sent'] == 1


def test_series_keeps_local_time_across_dst(keys, anna):
    _device(anna)
    start = datetime(2027, 3, 26, 8, 0, tzinfo=BERLIN)  # Freitag vor der Umstellung (28.03.)
    event = _event(anna, start, recurrence='daily', title='Medikament')
    Reminder.objects.create(owner=anna, event=event, minutes_before=0)
    after = datetime(2027, 3, 29, 8, 0, tzinfo=BERLIN)
    [due] = reminder_push.due_reminders(after)
    assert '08:00' in due.body
    assert reminder_push.due_reminders(after - timedelta(hours=1) + timedelta(minutes=5)) == []  # nicht um 07:00 MESZ


def test_all_day_event_reminds_at_nine_in_its_zone(keys, anna):
    _device(anna)
    event = PersonalEvent.objects.create(owner=anna, title='Geburtstag Lena', all_day=True, start_date=date(2026, 12, 12),
                                         starts_at=datetime(2026, 12, 12, tzinfo=UTC), timezone='Europe/Berlin')
    Reminder.objects.create(owner=anna, event=event, minutes_before=24 * 60)
    nine = datetime(2026, 12, 11, 9, 0, tzinfo=BERLIN)
    [due] = reminder_push.due_reminders(nine + timedelta(minutes=1))
    assert due.body == 'morgen, ganztägig'
    reminder = Reminder.objects.get(owner=anna)
    assert services.reminder_due_at(reminder, now=nine - timedelta(hours=1)) == nine


def test_topic_off_no_device_or_no_access_means_no_push(keys, anna, dora):
    calendar = SharedCalendar.objects.create(owner=anna, name='Familie')
    CalendarMember.objects.create(calendar=calendar, user=anna, role=CalendarMember.Role.OWNER)
    CalendarMember.objects.create(calendar=calendar, user=dora, role=CalendarMember.Role.VIEWER)
    start = datetime(2026, 12, 10, 10, 0, tzinfo=BERLIN)
    event = _event(anna, start, calendar=calendar, title='Elternabend')
    Reminder.objects.create(owner=dora, event=event, minutes_before=30)
    now = start - timedelta(minutes=25)
    assert reminder_push.due_reminders(now) == []  # kein Gerät
    _device(dora)
    assert len(reminder_push.due_reminders(now)) == 1
    UserPreference.objects.create(user=dora, push_calendar=False)
    assert reminder_push.due_reminders(now) == []  # Thema aus
    UserPreference.objects.filter(user=dora).update(push_calendar=True)
    CalendarMember.objects.filter(user=dora).delete()
    assert reminder_push.due_reminders(now) == []  # Kalender verlassen


def test_disabled_push_server_sends_nothing(settings, anna):
    settings.VAPID_PRIVATE_KEY = ''
    _device(anna)
    start = datetime(2026, 12, 10, 10, 0, tzinfo=BERLIN)
    Reminder.objects.create(owner=anna, event=_event(anna, start), minutes_before=0)
    assert reminder_push.send_due(start) == {'due': 0, 'sent': 0, 'skipped': 0, 'failed': 0}


def test_command_runs_calendar_reminders(keys, anna):
    from django.core.management import call_command
    from io import StringIO

    out = StringIO()
    call_command('send_push_notifications', '--dry-run', stdout=out)
    assert 'Kalender:' in out.getvalue()


def test_split_copies_reminders_to_new_series(anna):
    start = datetime(2026, 12, 7, 18, 0, tzinfo=BERLIN)
    event = _event(anna, start, recurrence='weekly', title='Chor')
    Reminder.objects.create(owner=anna, event=event, minutes_before=60)
    response = _client(anna).post(f'{EVENTS}{event.pk}/split/', {'original_start': (start + timedelta(weeks=2)).isoformat(),
                                                                 'title': 'Chor (neu)'}, format='json')
    assert response.status_code == 201
    assert list(Reminder.objects.filter(event_id=response.json()['id']).values_list('minutes_before', flat=True)) == [60]


# ---------------------------------------------------------------------------- ICS-Export


def _ics(user):
    response = _client(user).get(f'{EVENTS}export/')
    assert response.status_code == 200
    assert response['Content-Type'].startswith('text/calendar')
    assert 'attachment' in response['Content-Disposition']
    return response.content.decode()


def test_export_contains_only_own_events(anna, dora):
    calendar = SharedCalendar.objects.create(owner=dora, name='Familie')
    CalendarMember.objects.create(calendar=calendar, user=dora, role=CalendarMember.Role.OWNER)
    CalendarMember.objects.create(calendar=calendar, user=anna, role=CalendarMember.Role.EDITOR)
    _event(anna, datetime(2026, 12, 10, 9, 0, tzinfo=BERLIN), title='Mein Termin; mit, Zeichen')
    _event(dora, datetime(2026, 12, 10, 9, 0, tzinfo=BERLIN), title='Doras Termin', calendar=calendar)
    text = _ics(anna)
    assert text.startswith('BEGIN:VCALENDAR\r\n') and text.endswith('END:VCALENDAR\r\n')
    assert 'SUMMARY:Mein Termin\\; mit\\, Zeichen' in text
    assert 'Doras Termin' not in text
    assert 'DTSTART:20261210T080000Z' in text


def test_export_series_with_zone_exdate_and_override(anna):
    start = datetime(2027, 3, 22, 8, 0, tzinfo=BERLIN)
    event = _event(anna, start, recurrence='weekly', title='Jour fixe')
    EventException.objects.create(event=event, original_start=(start + timedelta(weeks=1)).astimezone(UTC), cancelled=True)
    EventException.objects.create(event=event, original_start=(start + timedelta(weeks=2)).astimezone(UTC), title='Jour fixe (online)')
    text = ics_export.export(anna)
    assert 'DTSTART;TZID=Europe/Berlin:20270322T080000' in text
    assert 'RRULE:FREQ=WEEKLY' in text
    assert 'EXDATE;TZID=Europe/Berlin:20270329T080000' in text
    # nach der Umstellung bleibt es 08:00 Ortszeit
    assert 'RECURRENCE-ID;TZID=Europe/Berlin:20270405T080000' in text
    assert 'SUMMARY:Jour fixe (online)' in text


def test_export_all_day_uses_dates_with_exclusive_end(anna):
    PersonalEvent.objects.create(owner=anna, title='Urlaub', all_day=True, start_date=date(2026, 12, 28), end_date=date(2027, 1, 2),
                                 starts_at=datetime(2026, 12, 28, tzinfo=UTC), timezone='America/New_York')
    text = ics_export.export(anna)
    assert 'DTSTART;VALUE=DATE:20261228' in text
    assert 'DTEND;VALUE=DATE:20270103' in text


def test_export_folds_long_lines(anna):
    _event(anna, datetime(2026, 12, 10, 9, 0, tzinfo=BERLIN), description='Ä' * 200)
    text = ics_export.export(anna)
    assert all(len(line.encode()) <= 75 for line in text.split('\r\n'))


def test_export_requires_login():
    assert APIClient().get(f'{EVENTS}export/').status_code in (401, 403)


# ---------------------------------------------------------------------------- Wochenbeginn


def test_week_start_preference(anna):
    client = _client(anna)
    assert client.get('/api/v1/auth/me/').json()['week_start'] == 1
    assert client.patch('/api/v1/auth/me/', {'week_start': 7}, format='json').json()['week_start'] == 7
    assert client.patch('/api/v1/auth/me/', {'week_start': 3}, format='json').status_code == 400
    assert UserPreference.objects.get(user=anna).week_start == 7


# ---------------------------------------------------------------------------- Datum und Uhrzeit (Server)


def test_server_rejects_invalid_dates_and_zones(anna):
    client = _client(anna)
    base = {'title': 'Test', 'starts_at': '2026-12-10T10:00:00+01:00'}
    assert client.post(EVENTS, {**base, 'ends_at': '2026-12-10T09:00:00+01:00'}, format='json').json()['ends_at']
    assert client.post(EVENTS, {**base, 'timezone': 'Mars/Olympus'}, format='json').json()['timezone']
    assert client.post(EVENTS, {**base, 'starts_at': '2027-02-29T10:00:00+01:00'}, format='json').status_code == 400
    assert client.post(EVENTS, {'title': 'Ganztägig', 'all_day': True, 'start_date': '2026-12-10', 'end_date': '2026-12-09'},
                       format='json').json()['end_date']
    assert client.post(EVENTS, {**base, 'recurrence': 'custom'}, format='json').json()['rrule']
    assert client.post(EVENTS, {**base, 'rrule': 'FREQ=HOURLY'}, format='json').status_code == 400
    ok = client.post(EVENTS, {**base, 'ends_at': '2026-12-11T01:00:00+01:00'}, format='json')  # über Mitternacht
    assert ok.status_code == 201


def test_leap_day_yearly_series_and_month_end(anna):
    client = _client(anna)
    leap = client.post(EVENTS, {'title': 'Schalttag', 'all_day': True, 'start_date': '2028-02-29', 'recurrence': 'yearly'}, format='json')
    assert leap.status_code == 201
    rows = client.get(EVENTS, {'start': '2028-02-01', 'end': '2029-03-05'}).json()
    # „jährlich“ am 29.02. fällt in Gemeinjahren auf den 28.02. (wie ein Geburtstag, Planner Phase 02)
    assert [r['start_date'] for r in rows if r['title'] == 'Schalttag'] == ['2028-02-29', '2029-02-28']
    strict = client.post(EVENTS, {'title': 'Streng', 'all_day': True, 'start_date': '2028-02-29', 'rrule': 'FREQ=YEARLY'}, format='json')
    assert strict.status_code == 201
    rows = client.get(EVENTS, {'start': '2028-02-01', 'end': '2029-03-05'}).json()
    assert [r['start_date'] for r in rows if r['title'] == 'Streng'] == ['2028-02-29']  # eigene Regel nach RFC 5545
    monthly = client.post(EVENTS, {'title': 'Monatsende', 'starts_at': '2027-01-31T09:00:00+01:00', 'rrule': 'FREQ=MONTHLY;BYMONTHDAY=-1;COUNT=3'},
                          format='json')
    assert monthly.status_code == 201
    rows = client.get(EVENTS, {'start': '2027-01-01', 'end': '2027-04-30', 'timezone': 'Europe/Berlin'}).json()
    days = [r['starts_at'][:10] for r in rows if r['title'] == 'Monatsende']
    assert days == ['2027-01-31', '2027-02-28', '2027-03-31']


def test_all_day_event_same_day_in_every_zone(anna):
    client = _client(anna)
    client.post(EVENTS, {'title': 'Feiertag', 'all_day': True, 'start_date': '2026-12-25'}, format='json')
    for zone in ('Europe/Berlin', 'America/Los_Angeles', 'Pacific/Auckland'):
        [row] = client.get(EVENTS, {'start': '2026-12-24', 'end': '2026-12-26', 'timezone': zone}).json()
        assert row['start_date'] == '2026-12-25'
