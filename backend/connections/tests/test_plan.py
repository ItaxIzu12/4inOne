"""„Plan“ (D42, Stufe 3): Termine, Aufgaben und Reisen aus allen Bereichen. Niemand sieht hier mehr als im Bereich
selbst, und `can_complete` verspricht nichts, was der Bereich danach ablehnt."""

from datetime import datetime, time, timedelta
from zoneinfo import ZoneInfo

import pytest
from django.contrib.auth import get_user_model
from django.db import connection
from django.test.utils import CaptureQueriesContext
from django.utils import timezone
from rest_framework.test import APIClient

from connections import plan as plan_module
from core.models import Household, HouseholdMembership
from finanzen.models import SavingsGoal
from haushalt.models import FolderEntry, MaintenancePlan, Task as HouseholdTask
from organisation.models import (
    CalendarMember, CalendarShare, CalendarSubscription, EventException, EventShare, PersonalEvent, PersonalTask, SharedCalendar,
    SubscribedEvent,
)
from reisen.models import Trip, TripBooking, TripEvent, TripParticipant, TripReminder, TripTask

pytestmark = pytest.mark.django_db

URL = '/api/v1/plan/'
BERLIN = ZoneInfo('Europe/Berlin')


def _user(name):
    return get_user_model().objects.create_user(username=f'{name}@example.com', email=f'{name}@example.com', password='x')


def _client(user):
    client = APIClient()
    client.force_authenticate(user)
    return client


def _today():
    return timezone.now().astimezone(BERLIN).date()


def _get(user, days=6, **params):
    today = _today()
    query = {'start': today.isoformat(), 'end': (today + timedelta(days=days)).isoformat(), 'timezone': 'Europe/Berlin', **params}
    response = _client(user).get(URL, query)
    assert response.status_code == 200, response.data
    return response.data


def _at(day, hour, minute=0, tz=BERLIN):
    return datetime.combine(day, time(hour, minute), tzinfo=tz)


def _titles(rows):
    return [r['title'] for r in rows]


@pytest.fixture
def world():
    anna, ben, kid, clara = (_user(n) for n in ('anna', 'ben', 'kid', 'clara'))
    home, other = Household.objects.create(name='Zuhause'), Household.objects.create(name='Nebenan')
    HouseholdMembership.objects.create(user=anna, household=home)
    HouseholdMembership.objects.create(user=ben, household=home)
    HouseholdMembership.objects.create(user=kid, household=home, role=HouseholdMembership.Role.CHILD_ACCOUNT)
    HouseholdMembership.objects.create(user=clara, household=other)
    return {'anna': anna, 'ben': ben, 'kid': kid, 'clara': clara, 'home': home, 'other': other}


def test_week_and_tasks_from_every_area(world):
    anna, home, today = world['anna'], world['home'], _today()
    PersonalEvent.objects.create(owner=anna, title='Zahnarzt', starts_at=_at(today, 14), location='Praxis')
    PersonalEvent.objects.create(owner=anna, title='Zu spät', starts_at=_at(today + timedelta(days=9), 14))
    PersonalTask.objects.create(owner=anna, title='Steuer', due_date=today - timedelta(days=3))
    PersonalTask.objects.create(owner=anna, title='Irgendwann')
    PersonalTask.objects.create(owner=anna, title='Fertig', status='DONE')
    # Ohne eingeschaltete Verbindung (E3)
    HouseholdTask.objects.create(household=home, title='Müll', due_date=today, assigned_to=anna)
    HouseholdTask.objects.create(household=home, title='Bad', due_date=today + timedelta(days=1))
    trip = Trip.objects.create(owner=anna, title='Rom', destination='Rom', start_date=today + timedelta(days=2), end_date=today + timedelta(days=12))
    TripEvent.objects.create(trip=trip, title='Kolosseum', starts_at=_at(today + timedelta(days=3), 10))
    TripTask.objects.create(trip=trip, title='Koffer', due_date=today + timedelta(days=1), due_time=time(8))

    data = _get(anna)

    assert _titles(data['items']) == ['Zahnarzt', 'Kolosseum']
    assert data['items'][0] == {'domain': 'organisation', 'kind': 'event', 'id': data['items'][0]['id'], 'title': 'Zahnarzt', 'context': 'Praxis',
                                'date': today.isoformat(), 'end_date': None, 'time': '14:00', 'shared': False, 'shared_label': ''}
    assert _titles(data['tasks']) == ['Steuer', 'Müll', 'Koffer', 'Bad', 'Irgendwann']
    assert data['trips'] == [{'id': trip.pk, 'title': 'Rom', 'destination': 'Rom', 'start_date': trip.start_date.isoformat(), 'end_date': trip.end_date.isoformat(),
                              'shared': False, 'shared_label': ''}]
    assert (data['failed'], data['truncated'], data['today']) == ([], False, today.isoformat())


def test_private_things_stay_private(world):
    anna, ben, home, today = world['anna'], world['ben'], world['home'], _today()
    PersonalEvent.objects.create(owner=anna, title='Annas Termin', starts_at=_at(today, 9))
    PersonalTask.objects.create(owner=anna, title='Annas Aufgabe', due_date=today)
    HouseholdTask.objects.create(household=home, title='Annas Dienst', due_date=today, assigned_to=anna)
    subscription = CalendarSubscription.objects.create(owner=anna, name='Schule', url='https://example.com/a.ics')
    SubscribedEvent.objects.create(subscription=subscription, title='Elternabend', starts_at=_at(today, 19))
    Trip.objects.create(owner=anna, title='Annas Reise', start_date=today, end_date=today)

    data = _get(ben)

    assert (data['items'], data['tasks'], data['trips']) == ([], [], [])
    assert _titles(_get(anna)['items']) == ['Annas Termin', 'Elternabend']


def test_shared_calendar_shows_for_members_only(world):
    anna, ben, clara, today = world['anna'], world['ben'], world['clara'], _today()
    family = SharedCalendar.objects.create(name='Familie', owner=anna)
    CalendarMember.objects.create(calendar=family, user=ben, role=CalendarMember.Role.VIEWER)
    PersonalEvent.objects.create(owner=anna, calendar=family, title='Grillen', starts_at=_at(today, 18))

    assert _titles(_get(ben)['items']) == ['Grillen']
    assert _get(clara)['items'] == []


def test_foreign_household_never_appears(world):
    clara, home, other, today = world['clara'], world['home'], world['other'], _today()
    HouseholdTask.objects.create(household=home, title='Fremd', due_date=today)
    HouseholdTask.objects.create(household=other, title='Eigen', due_date=today)
    assert _titles(_get(clara)['tasks']) == ['Eigen']

    # Wer auszieht, sieht ab sofort nichts mehr davon
    HouseholdMembership.objects.filter(user=clara).delete()
    assert _get(clara)['tasks'] == []


def test_paused_archived_and_done_household_tasks_are_left_out(world):
    home, today = world['home'], _today()
    HouseholdTask.objects.create(household=home, title='Pause', due_date=today, is_paused=True)
    HouseholdTask.objects.create(household=home, title='Archiv', due_date=today, archived_at=timezone.now())
    HouseholdTask.objects.create(household=home, title='Erledigt', due_date=today, is_done=True)
    assert _get(world['anna'])['tasks'] == []


def test_child_sees_tasks_but_no_contracts(world):
    anna, kid, home, today = world['anna'], world['kid'], world['home'], _today()
    HouseholdTask.objects.create(household=home, title='Zimmer', due_date=today, assigned_to=kid)
    device = FolderEntry.objects.create(household=home, kind='geraet', name='Heizung', maintenance_due_date=today + timedelta(days=2))
    for user in (anna, kid):
        _client(user).post('/api/v1/connections/auto/', {'kind': 'DEVICE_MAINTENANCE', 'source_id': device.pk}, format='json')

    child = _get(kid)
    assert _titles(child['tasks']) == ['Zimmer']
    assert child['items'] == []
    adult = _get(anna)['items']
    assert _titles(adult) == ['Wartung: Heizung']
    assert (adult[0]['kind'], adult[0]['source_type'], adult[0]['source_id']) == ('deadline', 'DEVICE', device.pk)


def test_fellow_travellers_get_their_share_and_honest_checkboxes(world):
    anna, ben, clara, today = world['anna'], world['ben'], world['clara'], _today()
    trip = Trip.objects.create(owner=anna, title='Wandern', start_date=today, end_date=today + timedelta(days=2))
    TripParticipant.objects.create(trip=trip, user=clara, role=TripParticipant.Role.VIEWER)
    mine = TripTask.objects.create(trip=trip, title='Clara packt', assignee=clara)
    TripTask.objects.create(trip=trip, title='Offen für alle')
    TripTask.objects.create(trip=trip, title='Anna bucht', assignee=anna)
    TripBooking.objects.create(trip=trip, kind='STAY', title='Hütte', visibility='PRIVATE', created_by=anna, start_date=today, starts_at=_at(today, 15))
    TripReminder.objects.create(trip=trip, owner=anna, title='Annas Wecker', remind_at=_at(today, 7), local_date=today, local_time=time(7))

    data = _get(clara)
    assert _titles(data['trips']) == ['Wandern']
    assert data['items'] == []
    assert [(t['title'], t['can_complete']) for t in data['tasks']] == [('Clara packt', False)]
    # Was Plan sagt, gilt im Bereich: Clara darf dort wirklich nicht abhaken
    assert _client(clara).patch(f'/api/v1/reisen/tasks/{mine.pk}/', {'status': 'DONE'}, format='json').status_code == 403

    owner = _get(anna)
    assert 'Annas Wecker' in _titles(owner['items'])
    assert {(t['title'], t['can_complete']) for t in owner['tasks']} == {('Offen für alle', True), ('Anna bucht', True)}
    assert (_get(ben)['trips'], _get(ben)['tasks']) == ([], [])


def test_cancelled_trips_disappear_and_past_ones_stop_nagging(world):
    anna, today = world['anna'], _today()
    gone = Trip.objects.create(owner=anna, title='Abgesagt', start_date=today, end_date=today, status='CANCELLED')
    TripTask.objects.create(trip=gone, title='Nie mehr')
    past = Trip.objects.create(owner=anna, title='Vorbei', start_date=today - timedelta(days=5), end_date=today - timedelta(days=4))
    TripTask.objects.create(trip=past, title='Zu spät', due_date=today - timedelta(days=6))
    assert (_get(anna)['trips'], _get(anna)['tasks']) == ([], [])
    # Beim Zurückblättern bleibt die Reise sichtbar
    back = _get(anna, start=(today - timedelta(days=6)).isoformat(), end=today.isoformat())
    assert _titles(back['trips']) == ['Vorbei']


def test_days_follow_the_calendar(world):
    anna, today = world['anna'], _today()
    before, tomorrow = today - timedelta(days=1), today + timedelta(days=1)
    PersonalEvent.objects.create(owner=anna, title='Bis Mitternacht', starts_at=_at(before, 22), ends_at=_at(today, 0))
    PersonalEvent.objects.create(owner=anna, title='Über Nacht', starts_at=_at(before, 22), ends_at=_at(today, 6))
    PersonalEvent.objects.create(owner=anna, title='Messe', all_day=True, starts_at=_at(today, 0), start_date=today, end_date=tomorrow)
    trip = Trip.objects.create(owner=anna, title='Tokio', start_date=today, end_date=tomorrow)
    # 00:30 in Tokio ist in Berlin noch der Vortag
    TripEvent.objects.create(trip=trip, title='Ankunft', timezone='Asia/Tokyo', starts_at=_at(tomorrow, 0, 30, ZoneInfo('Asia/Tokyo')))

    TripEvent.objects.create(trip=trip, title='Bummeln', starts_at=_at(today, 0), untimed=True)

    rows = {r['title']: r for r in _get(anna)['items']}
    assert rows['Bummeln']['time'] is None
    assert 'Bis Mitternacht' not in rows
    assert (rows['Über Nacht']['date'], rows['Über Nacht']['end_date']) == (before.isoformat(), today.isoformat())
    assert (rows['Messe']['time'], rows['Messe']['end_date']) == (None, tomorrow.isoformat())
    assert (rows['Ankunft']['date'], rows['Ankunft']['time'], rows['Ankunft']['local']) == (tomorrow.isoformat(), '00:30', True)


def test_reminders_and_check_in_come_long_before_the_trip(world):
    anna, today = world['anna'], _today()
    start = today + timedelta(days=30)
    trip = Trip.objects.create(owner=anna, title='Lissabon', start_date=start, end_date=start + timedelta(days=5))
    TripReminder.objects.create(trip=trip, owner=anna, title='Visum', remind_at=_at(today, 9), local_date=today, local_time=time(9))
    TripBooking.objects.create(trip=trip, kind='FLIGHT', title='TP 531', created_by=anna, start_date=start, start_time=time(10),
                               starts_at=_at(start, 10), checkin_opens_at=_at(today + timedelta(days=1), 10))
    data = _get(anna)
    assert data['trips'] == []
    assert [(i['kind'], i['date']) for i in data['items']] == [('reminder', today.isoformat()), ('booking', (today + timedelta(days=1)).isoformat())]


def test_a_broken_area_is_named_and_the_rest_stays(world, monkeypatch):
    anna = world['anna']
    PersonalTask.objects.create(owner=anna, title='Bleibt')

    def broken(*_args):
        with connection.cursor() as cursor:
            cursor.execute('SELECT * FROM gibt_es_nicht')

    monkeypatch.setattr(plan_module, '_haushalt_tasks', broken)
    data = _get(anna)
    assert data['failed'] == ['haushalt']
    assert _titles(data['tasks']) == ['Bleibt']


def test_long_lists_are_cut_openly(world, monkeypatch):
    anna, today = world['anna'], _today()
    monkeypatch.setattr(plan_module, 'TASK_LIMIT', 2)
    for title, due in (('Ohne Datum', None), ('Morgen', today + timedelta(days=1)), ('Heute', today)):
        PersonalTask.objects.create(owner=anna, title=title, due_date=due)
    data = _get(anna)
    assert (_titles(data['tasks']), data['truncated']) == (['Heute', 'Morgen'], True)


def test_more_entries_do_not_mean_more_queries(world):
    anna, home, today = world['anna'], world['home'], _today()

    def add():
        trip = Trip.objects.create(owner=anna, title='Reise', start_date=today, end_date=today)
        TripTask.objects.create(trip=trip, title='A')
        TripEvent.objects.create(trip=trip, title='E', starts_at=_at(today, 10))
        parent = PersonalTask.objects.create(owner=anna, title='P')
        PersonalTask.objects.create(owner=anna, title='U', parent=parent)
        HouseholdTask.objects.create(household=home, title='H')
        PersonalEvent.objects.create(owner=anna, title='T', starts_at=_at(today, 9))

    add()
    with CaptureQueriesContext(connection) as one:
        _get(anna)
    for _ in range(4):
        add()
    with CaptureQueriesContext(connection) as five:
        _get(anna)
    assert len(five) == len(one)


def test_reading_changes_nothing_and_writing_is_impossible(world):
    client = _client(world['anna'])
    assert client.post(URL, {}, format='json').status_code == 405


@pytest.mark.parametrize('params', [
    {'start': 'x'}, {'end': '2020-01-01'}, {'end': '2999-01-01'}, {'start': '0001-01-01', 'end': '0001-01-02'},
    {'start': '9999-12-30', 'end': '9999-12-31'}, {'timezone': 'Mars/Olympus'},
])
def test_bad_requests_are_rejected(world, params):
    today = _today().isoformat()
    query = {'start': today, 'end': today, 'timezone': 'Europe/Berlin', **params}
    assert _client(world['anna']).get(URL, query).status_code == 400


def test_login_is_required():
    assert APIClient().get(URL).status_code == 401


# --------------------------------------------------------------------------- Persönlich und geteilt


def _marks(rows):
    return {r['title']: (r['shared'], r['shared_label']) for r in rows}


def test_personal_and_shared_entries_are_told_apart(world):
    anna, ben, clara, home, today = world['anna'], world['ben'], world['clara'], world['home'], _today()
    family = SharedCalendar.objects.create(name='Familie', owner=anna)
    for user, role in ((anna, 'OWNER'), (ben, 'VIEWER')):
        CalendarMember.objects.create(calendar=family, user=user, role=role)
    PersonalEvent.objects.create(owner=anna, calendar=family, title='Grillen', starts_at=_at(today, 18))
    PersonalEvent.objects.create(owner=anna, title='Allein', starts_at=_at(today, 9))
    CalendarShare.objects.create(owner=anna, grantee=ben, role='VIEWER')
    lunch = PersonalEvent.objects.create(owner=anna, title='Mittag', starts_at=_at(today, 12))
    EventShare.objects.create(event=lunch, user=ben)
    PersonalTask.objects.create(owner=anna, title='Steuer')
    HouseholdTask.objects.create(household=home, title='Bad')
    trip = Trip.objects.create(owner=anna, title='Rom', start_date=today, end_date=today)
    solo = Trip.objects.create(owner=anna, title='Solo', start_date=today, end_date=today)
    TripParticipant.objects.create(trip=trip, user=clara, role='VIEWER')
    TripParticipant.objects.create(trip=solo, user=anna, role='OWNER')
    TripTask.objects.create(trip=trip, title='Koffer')
    TripBooking.objects.create(trip=trip, kind='STAY', title='Hotel', visibility='PRIVATE', created_by=anna, start_date=today, starts_at=_at(today, 15))
    TripReminder.objects.create(trip=trip, owner=anna, title='Wecker', remind_at=_at(today, 7), local_date=today, local_time=time(7))

    data = _get(anna)
    items, tasks = _marks(data['items']), _marks(data['tasks'])
    assert items['Grillen'] == (True, 'Familie')
    assert items['Mittag'] == (True, 'Von dir geteilt')
    assert items['Allein'] == items['Wecker'] == (False, '')
    assert [r['shared'] for r in data['items'] if r['kind'] == 'booking'] and not any(r['shared'] for r in data['items'] if r['kind'] == 'booking')
    assert tasks == {'Steuer': (False, ''), 'Bad': (True, 'Zuhause'), 'Koffer': (True, 'Mitreisende')}
    assert _marks(data['trips']) == {'Rom': (True, 'Mitreisende'), 'Solo': (False, '')}
    # Ben sieht, von wem der Termin kommt – nicht, wer ihn sonst noch sieht
    assert _marks(_get(ben)['items']) == {'Grillen': (True, 'Familie'), 'Mittag': (True, 'Von anna')}
    assert _marks(_get(clara)['trips']) == {'Rom': (True, 'Mitreisende')}


def test_a_changed_occurrence_has_the_same_name_in_today(world):
    anna, today = world['anna'], _today()
    series = PersonalEvent.objects.create(owner=anna, title='Yoga', starts_at=_at(today, 18), timezone='Europe/Berlin', recurrence='daily')
    EventException.objects.create(event=series, original_start=_at(today, 18), title='Yoga im Park')
    data = _client(anna).get('/api/v1/today/', {'timezone': 'Europe/Berlin'}).data
    assert _titles(data['organisation']['items']) == ['Yoga im Park']


def test_a_household_of_one_is_personal(world):
    HouseholdTask.objects.create(household=world['other'], title='Bad')
    assert _marks(_get(world['clara'])['tasks']) == {'Bad': (False, '')}


# --------------------------------------------------------------------------- Wiederholungen, Dubletten, Zeitzonen, Finanzen


def test_a_series_shows_each_occurrence_with_its_changes(world):
    anna, today = world['anna'], _today()
    series = PersonalEvent.objects.create(owner=anna, title='Yoga', starts_at=_at(today, 18), timezone='Europe/Berlin', recurrence='daily')
    second, third = (_at(today + timedelta(days=n), 18) for n in (1, 2))
    EventException.objects.create(event=series, original_start=second, cancelled=True)
    EventException.objects.create(event=series, original_start=third, title='Yoga im Park', location='Park')
    rows = [(r['date'], r['title'], r['context']) for r in _get(anna, days=3)['items']]
    day = lambda n: (today + timedelta(days=n)).isoformat()  # noqa: E731
    assert rows == [(day(0), 'Yoga', ''), (day(2), 'Yoga im Park', 'Park'), (day(3), 'Yoga', '')]


def test_a_planned_maintenance_appears_once(world):
    anna, home, due = world['anna'], world['home'], _today() + timedelta(days=2)
    device = FolderEntry.objects.create(household=home, kind='geraet', name='Heizung', maintenance_due_date=due)
    plan = MaintenancePlan.objects.create(entry=device, title='Filter', mode='einmalig', next_due=due)
    client = _client(anna)
    assert client.post('/api/v1/connections/auto/', {'kind': 'DEVICE_MAINTENANCE', 'source_id': device.pk}, format='json').status_code in (200, 201)
    assert [i['kind'] for i in _get(anna)['items']] == ['deadline']

    from connections import maintenance_planner

    maintenance_planner.create(anna, plan.pk)
    assert [i['kind'] for i in _get(anna)['items']] == ['event']
    # Eine zweite Wartung am selben Tag steht noch nirgends: Die Frist bleibt
    MaintenancePlan.objects.create(entry=device, title='Druck', mode='einmalig', next_due=due)
    assert sorted(i['kind'] for i in _get(anna)['items']) == ['deadline', 'event']


def test_days_follow_the_viewers_timezone(world):
    anna, today = world['anna'], _today()
    PersonalEvent.objects.create(owner=anna, title='Spät', starts_at=_at(today, 23, 30))
    PersonalEvent.objects.create(owner=anna, title='Feiertag', all_day=True, starts_at=_at(today, 0), start_date=today, timezone='Europe/Berlin')
    tomorrow = (today + timedelta(days=1)).isoformat()
    rows = {r['title']: r for r in _get(anna, timezone='Asia/Tokyo')['items']}
    assert (rows['Spät']['date'], rows['Spät']['time']) in {(tomorrow, '06:30'), (tomorrow, '07:30')}
    assert (rows['Feiertag']['date'], rows['Feiertag']['time']) == (today.isoformat(), None)


def test_finance_shows_only_to_its_owner_and_without_amounts(world):
    anna, ben, day = world['anna'], world['ben'], _today() + timedelta(days=1)
    goal = SavingsGoal.objects.create(owner=anna, title='Fahrrad', target_amount='1234.00', target_date=day)
    assert _client(anna).post('/api/v1/connections/auto/', {'kind': 'SAVINGS_REMINDER', 'source_id': goal.pk}, format='json').status_code in (200, 201)
    data = _get(anna)
    assert _marks(data['items']) == {'Sparziel: Fahrrad': (False, '')}
    assert '1234' not in str(data) and '1.234' not in str(data)
    assert _get(ben)['items'] == []


# --------------------------------------------------------------------------- Zuletzt erledigt


def test_done_lists_my_own_recent_work_only_when_asked(world):
    anna, ben, home, today = world['anna'], world['ben'], world['home'], _today()
    once = PersonalTask.objects.create(owner=anna, title='Brief', due_date=today)
    old = PersonalTask.objects.create(owner=anna, title='Uralt')
    routine = HouseholdTask.objects.create(household=home, title='Müll', due_date=today, recurrence_days=7)
    bens = HouseholdTask.objects.create(household=home, title='Bens Bad', due_date=today)
    trip = Trip.objects.create(owner=anna, title='Rom', start_date=today, end_date=today)
    ticket = TripTask.objects.create(trip=trip, title='Ticket')
    client = _client(anna)
    tick = lambda task, action: client.post('/api/v1/organisation/tasks/bulk/', {'action': action, 'ids': [task.pk]}, format='json')  # noqa: E731
    for task in (once, old):
        assert tick(task, 'complete').status_code == 200
    old.completions.update(completed_at=timezone.now() - timedelta(days=60))
    assert client.post(f'/api/v1/haushalt/aufgaben/{routine.pk}/erledigt/', {}, format='json').status_code == 200
    assert _client(ben).post(f'/api/v1/haushalt/aufgaben/{bens.pk}/erledigt/', {}, format='json').status_code == 200
    assert client.patch(f'/api/v1/reisen/tasks/{ticket.pk}/', {'status': 'DONE'}, format='json').status_code == 200

    assert 'done' not in _get(anna)
    done = {r['title']: (r['done_on'], r['can_complete']) for r in _get(anna, done='1')['done']}
    assert done == {'Brief': (today.isoformat(), False), 'Müll': (today.isoformat(), False), 'Ticket': (None, False)}
    assert _titles(_get(ben, done='1')['done']) == ['Bens Bad']

    # Wieder geöffnet: nicht mehr erledigt; erneut erledigt: einmal, nicht zweimal
    assert client.patch(f'/api/v1/organisation/tasks/{once.pk}/', {'status': 'REOPENED'}, format='json').status_code == 200
    assert 'Brief' not in _titles(_get(anna, done='1')['done'])
    assert tick(once, 'complete').status_code == 200
    assert _titles(_get(anna, done='1')['done']).count('Brief') == 1
