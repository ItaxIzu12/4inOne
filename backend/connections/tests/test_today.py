"""„Heute“ aus allen Bereichen: jede Person sieht nur, was sie in der
jeweiligen Domain auch sehen darf (ADR-001)."""

from datetime import datetime, time, timedelta
from decimal import Decimal
from zoneinfo import ZoneInfo

import pytest
from django.contrib.auth import get_user_model
from django.db import connection
from django.utils import timezone
from rest_framework.test import APIClient

from connections import maintenance_planner, today as today_module
from core.models import Household, HouseholdMembership
from finanzen.models import MonthlyBudget, Transaction
from haushalt.models import FolderEntry, MaintenancePlan, ShoppingItem, ShoppingList, Task as HouseholdTask
from organisation.models import CalendarSubscription, PersonalEvent, PersonalTask, SubscribedEvent
from organisation.public import move_all_day_event
from reisen.models import Trip, TripBooking, TripEvent, TripParticipant, TripTask

pytestmark = pytest.mark.django_db

URL = '/api/v1/today/'


def _user(name):
    return get_user_model().objects.create_user(username=f'{name}@example.com', email=f'{name}@example.com', password='x')


def _get(user, **params):
    client = APIClient()
    client.force_authenticate(user)
    response = client.get(URL, params)
    assert response.status_code == 200, response.data
    return response.data


@pytest.fixture
def world():
    anna, ben, kid, clara = (_user(n) for n in ('anna', 'ben', 'kid', 'clara'))
    home = Household.objects.create(name='Zuhause')
    HouseholdMembership.objects.create(user=anna, household=home)
    HouseholdMembership.objects.create(user=ben, household=home)
    HouseholdMembership.objects.create(user=kid, household=home, role=HouseholdMembership.Role.CHILD_ACCOUNT)
    return {'anna': anna, 'ben': ben, 'kid': kid, 'clara': clara, 'home': home}


def test_today_combines_every_area_for_its_owner(world):
    anna, home = world['anna'], world['home']
    today = timezone.localdate()
    PersonalTask.objects.create(owner=anna, title='Arzt anrufen', due_date=today)
    HouseholdTask.objects.create(household=home, title='Müll', due_date=today, assigned_to=anna)
    HouseholdTask.objects.create(household=home, title='Spülmaschine', due_date=today - timedelta(days=1))
    FolderEntry.objects.create(household=home, kind='geraet', name='Heizung', maintenance_due_date=today + timedelta(days=5))
    shopping = ShoppingList.objects.create(household=home)
    ShoppingItem.objects.create(shopping_list=shopping, name='Milch')
    MonthlyBudget.objects.create(owner=anna, month=today.replace(day=1), amount=Decimal('1000.00'))
    Transaction.objects.create(owner=anna, type='EXPENSE', amount=Decimal('25.00'), datum=today)
    trip = Trip.objects.create(owner=anna, title='Rom', destination='Rom', start_date=today + timedelta(days=3), end_date=today + timedelta(days=6))

    data = _get(anna)

    assert [i['title'] for i in data['organisation']['items']] == ['Arzt anrufen']
    assert {t['title'] for t in data['haushalt']['tasks']} == {'Müll', 'Spülmaschine'}
    assert next(t for t in data['haushalt']['tasks'] if t['title'] == 'Spülmaschine')['overdue'] is True
    assert data['haushalt']['deadlines'][0]['title'] == 'Wartung: Heizung'
    assert data['haushalt']['shopping_open'] == 1
    assert data['reisen']['upcoming']['id'] == trip.pk
    assert data['reisen']['upcoming']['days_until'] == 3
    assert data['finanzen'] == {
        'month': today.strftime('%Y-%m'), 'budget': '1000.00', 'expenses': '25.00',
        'available': '975.00', 'spent_today': '25.00',
    }
    # Leere Packliste drei Tage vor Abreise → der wichtigste Vorschlag.
    assert data['suggestions'][0]['key'] == f'trip:{trip.pk}:packing'


def test_today_shows_nothing_of_other_people(world):
    anna, ben, clara, home = world['anna'], world['ben'], world['clara'], world['home']
    today = timezone.localdate()
    PersonalTask.objects.create(owner=anna, title='Annas Privates', due_date=today)
    HouseholdTask.objects.create(household=home, title='Bens Aufgabe', due_date=today, assigned_to=ben)
    Transaction.objects.create(owner=anna, type='EXPENSE', amount=Decimal('99.00'), datum=today)
    Trip.objects.create(owner=anna, title='Annas Reise', start_date=today, end_date=today + timedelta(days=2))

    for_ben = _get(ben)
    assert for_ben['organisation']['items'] == []
    assert [t['title'] for t in for_ben['haushalt']['tasks']] == ['Bens Aufgabe']
    assert for_ben['finanzen']['expenses'] == '0.00'
    assert for_ben['reisen'] == {'documents': [], 'current': None, 'upcoming': None, 'events': [], 'tasks': []}
    assert for_ben['suggestions'] == []

    # Ohne Haushalt kein Haushaltsabschnitt, statt einer leeren Karte.
    for_clara = _get(clara)
    assert for_clara['haushalt'] is None
    assert [t['title'] for t in _get(anna)['haushalt']['tasks']] == []


def test_shared_trip_appears_for_the_participant_but_not_my_household(world):
    anna, clara, home = world['anna'], world['clara'], world['home']
    today = timezone.localdate()
    trip = Trip.objects.create(owner=anna, title='Wandern', start_date=today, end_date=today + timedelta(days=2))
    TripParticipant.objects.create(trip=trip, user=clara, role=TripParticipant.Role.VIEWER)
    TripEvent.objects.create(trip=trip, title='Hütte einchecken', starts_at=timezone.now())
    HouseholdTask.objects.create(household=home, title='Annas Haushalt', due_date=today)

    data = _get(clara)

    assert data['reisen']['current']['id'] == trip.pk
    assert [e['title'] for e in data['reisen']['events']] == ['Hütte einchecken']
    assert data['haushalt'] is None


def test_child_accounts_see_tasks_but_no_folder_deadlines(world):
    kid, home = world['kid'], world['home']
    today = timezone.localdate()
    HouseholdTask.objects.create(household=home, title='Zimmer aufräumen', due_date=today, assigned_to=kid)
    FolderEntry.objects.create(household=home, kind='vertrag', name='Strom', end_date=today + timedelta(days=3))

    data = _get(kid)

    assert [t['title'] for t in data['haushalt']['tasks']] == ['Zimmer aufräumen']
    assert data['haushalt']['deadlines'] == []


def test_unknown_timezone_and_anonymous_are_rejected(world):
    client = APIClient()
    assert client.get(URL).status_code == 401
    client.force_authenticate(world['anna'])
    assert client.get(URL, {'timezone': 'Mars/Olympus'}).status_code == 400


def test_due_trip_tasks_for_me_or_nobody_are_in_today(world):
    anna, clara = world['anna'], world['clara']
    today = timezone.localdate()
    trip = Trip.objects.create(owner=anna, title='Lissabon', start_date=today + timedelta(days=5), end_date=today + timedelta(days=8))
    TripParticipant.objects.create(trip=trip, user=clara, role=TripParticipant.Role.EDITOR)
    TripTask.objects.create(trip=trip, title='Online Check-in', due_date=today, assignee=anna)
    TripTask.objects.create(trip=trip, title='Reisepass prüfen', due_date=today - timedelta(days=1))
    TripTask.objects.create(trip=trip, title='Claras Aufgabe', due_date=today, assignee=clara)
    TripTask.objects.create(trip=trip, title='Später', due_date=today + timedelta(days=2))
    TripTask.objects.create(trip=trip, title='Erledigt', due_date=today, status=TripTask.Status.DONE)

    tasks = _get(anna)['reisen']['tasks']

    assert [(t['title'], t['overdue'], t['trip_title']) for t in tasks] == [
        ('Reisepass prüfen', True, 'Lissabon'),
        ('Online Check-in', False, 'Lissabon'),
    ]


def _titles(data):
    return [row['title'] for row in data['tomorrow']['items']]


def test_tomorrow_only_on_request_timed_first(world):
    anna, home = world['anna'], world['home']
    day = timezone.localdate() + timedelta(days=1)
    PersonalTask.objects.create(owner=anna, title='Ohne Uhrzeit', due_date=day)
    PersonalTask.objects.create(owner=anna, title='Heute', due_date=day - timedelta(days=1))
    PersonalTask.objects.create(owner=anna, title='Übermorgen', due_date=day + timedelta(days=1))
    HouseholdTask.objects.create(household=home, title='Müll', due_date=day, due_time=time(7, 30), assigned_to=anna)
    trip = Trip.objects.create(owner=anna, title='Rom', start_date=day, end_date=day + timedelta(days=3))
    TripEvent.objects.create(trip=trip, title='Zug', starts_at=datetime.combine(day, time(6, 15), tzinfo=ZoneInfo('Europe/Berlin')))
    FolderEntry.objects.create(household=home, kind='geraet', name='Heizung', maintenance_due_date=day)

    assert 'tomorrow' not in _get(anna)
    data = _get(anna, tomorrow='1')

    assert data['tomorrow']['date'] == day.isoformat()
    assert [(r['title'], r['time']) for r in data['tomorrow']['items']] == [
        ('Zug', '06:15'), ('Müll', '07:30'), ('Ohne Uhrzeit', None), ('Wartung: Heizung', None),
    ]
    assert data['failed'] == []


def test_tomorrow_follows_the_rules_of_each_area(world):
    """Wie heute: fremde Aufgaben, fremder Haushalt und Fristen (Kind-Konto) bleiben verborgen."""
    anna, ben, kid, clara, home = (world[k] for k in ('anna', 'ben', 'kid', 'clara', 'home'))
    day = timezone.localdate() + timedelta(days=1)
    PersonalTask.objects.create(owner=anna, title='Annas private Aufgabe', due_date=day)
    HouseholdTask.objects.create(household=home, title='Annas Dienst', due_date=day, assigned_to=anna)
    HouseholdTask.objects.create(household=home, title='Für alle', due_date=day)
    FolderEntry.objects.create(household=home, kind='geraet', name='Heizung', maintenance_due_date=day)
    trip = Trip.objects.create(owner=anna, title='Rom', start_date=day, end_date=day + timedelta(days=3))
    TripParticipant.objects.create(trip=trip, user=clara, role=TripParticipant.Role.VIEWER)
    TripTask.objects.create(trip=trip, title='Annas Reiseaufgabe', due_date=day, assignee=anna)
    TripTask.objects.create(trip=trip, title='Niemandem zugeteilt', due_date=day)
    TripEvent.objects.create(trip=trip, title='Zug', starts_at=datetime.combine(day, time(9), tzinfo=ZoneInfo('Europe/Berlin')))

    assert _titles(_get(ben, tomorrow='1')) == ['Für alle', 'Wartung: Heizung']
    assert _titles(_get(kid, tomorrow='1')) == ['Für alle']
    # Clara liest nur mit: der Programmpunkt ja, Aufgaben der Reise und der fremde Haushalt nein
    assert _titles(_get(clara, tomorrow='1')) == ['Zug']


@pytest.mark.parametrize('area, reader', [('organisation', 'today_data'), ('haushalt', '_haushalt'), ('reisen', '_reisen'), ('finanzen', '_finanzen')])
def test_one_broken_area_leaves_the_rest_usable(world, monkeypatch, area, reader):
    anna, home = world['anna'], world['home']
    today = timezone.localdate()
    PersonalTask.objects.create(owner=anna, title='Arzt anrufen', due_date=today)
    HouseholdTask.objects.create(household=home, title='Müll', due_date=today)

    def broken(*args):
        # Ein echter Datenbankfehler: ohne Sicherungspunkt wären danach alle weiteren Abfragen gesperrt
        with connection.cursor() as cursor:
            cursor.execute('SELECT gibt_es_nicht')

    monkeypatch.setattr(today_module, reader, broken)
    data = _get(anna, tomorrow='1')

    assert data['failed'] == [area]
    if area == 'organisation':  # leer statt null: Die App liest `items` immer
        assert data[area]['items'] == [] and data[area]['date'] == today.isoformat()
    else:
        assert data[area] is None
        assert [i['title'] for i in data['organisation']['items']] == ['Arzt anrufen']
    if area != 'haushalt':
        assert [t['title'] for t in data['haushalt']['tasks']] == ['Müll']


BERLIN, TOKYO = ZoneInfo('Europe/Berlin'), ZoneInfo('Asia/Tokyo')


def _trip_with_events(owner, day):
    trip = Trip.objects.create(owner=owner, title='Tokio', start_date=day - timedelta(days=1), end_date=day + timedelta(days=5))

    def event(title, starts, ends=None, **extra):
        return TripEvent.objects.create(trip=trip, title=title, starts_at=starts, ends_at=ends, **extra)

    event('Bummeln', datetime.combine(day, time(12), tzinfo=TOKYO), timezone='Asia/Tokyo', untimed=True)
    event('Tempel', datetime.combine(day, time(20), tzinfo=TOKYO), timezone='Asia/Tokyo')
    # In Berlin noch derselbe Abend, in Tokio schon der nächste Morgen
    event('Fischmarkt', datetime.combine(day + timedelta(days=1), time(4), tzinfo=TOKYO), timezone='Asia/Tokyo')
    event('Nachtzug', datetime.combine(day - timedelta(days=1), time(22), tzinfo=BERLIN), datetime.combine(day, time(7), tzinfo=BERLIN))
    return trip


def _plan(user, day):
    client = APIClient()
    client.force_authenticate(user)
    items = client.get('/api/v1/plan/', {'start': day, 'end': day, 'timezone': 'Europe/Berlin'}).data['items']
    return {(i['title'], i['time'] if i['date'] == day.isoformat() else None) for i in items}


def test_trip_times_are_local_and_the_same_as_in_plan(world):
    anna = world['anna']
    today = timezone.now().astimezone(BERLIN).date()
    tomorrow = today + timedelta(days=1)
    _trip_with_events(anna, today)

    data = _get(anna, tomorrow='1', timezone='Europe/Berlin')

    events = {e['title']: e for e in data['reisen']['events']}
    assert {title: (e['time'], e['local']) for title, e in events.items()} == {
        'Tempel': ('20:00', True), 'Bummeln': (None, False), 'Nachtzug': (None, False),
    }
    # Der Zeitpunkt selbst bleibt dabei: danach richtet sich „vorbei“
    assert datetime.fromisoformat(events['Tempel']['at']) == datetime.combine(today, time(20), tzinfo=TOKYO)
    assert [(r['title'], r['time'], r['local']) for r in data['tomorrow']['items']] == [('Fischmarkt', '04:00', True)]
    assert {(e['title'], e['time']) for e in events.values()} == _plan(anna, today)
    assert {('Fischmarkt', '04:00')} == _plan(anna, tomorrow)


def test_bookings_without_a_time_show_the_day_only(world):
    anna = world['anna']
    today = timezone.now().astimezone(BERLIN).date()
    trip = Trip.objects.create(owner=anna, title='Rom', start_date=today, end_date=today + timedelta(days=2))
    TripBooking.objects.create(trip=trip, created_by=anna, kind='STAY', title='Hotel Roma', start_date=today, end_date=today + timedelta(days=2),
                               starts_at=datetime.combine(today, time(0), tzinfo=BERLIN), start_tz='Europe/Rome')

    events = _get(anna)['reisen']['events']

    assert [(e['title'], e['time'], e['booking']) for e in events] == [('Check-in Hotel Roma', None, True)]


def test_subscribed_calendars_are_in_today_for_their_owner_only(world):
    anna, ben = world['anna'], world['ben']
    today = timezone.now().astimezone(BERLIN).date()
    calendar = CalendarSubscription.objects.create(owner=anna, name='Schule', url='https://example.com/geheim.ics')

    def event(title, day, at=time(0), **extra):
        SubscribedEvent.objects.create(subscription=calendar, title=title, starts_at=datetime.combine(day, at, tzinfo=BERLIN), **extra)

    event('Ferien', today, all_day=True)
    event('Elternabend', today, time(19, 30))
    event('Schulfest', today + timedelta(days=1), time(10))

    data = _get(anna, tomorrow='1')

    assert [(e['title'], e['time'], e['context']) for e in data['subscribed']] == [('Elternabend', '19:30', 'Schule'), ('Ferien', None, 'Schule')]
    assert [(r['title'], r['kind'], r['time']) for r in data['tomorrow']['items']] == [('Schulfest', 'subscribed', '10:00')]
    assert 'geheim' not in str(data)
    other = _get(ben, tomorrow='1')
    assert other['subscribed'] == [] and other['tomorrow']['items'] == []


def test_tasks_say_whether_they_can_be_ticked_and_it_holds(world):
    """Audit F1/D2: „Heute“ hakt ab wie „Plan“ – die Angabe muss stimmen, sonst scheitert der Haken erst beim Antippen."""
    anna, clara = world['anna'], world['clara']
    today = timezone.now().astimezone(BERLIN).date()
    trip = Trip.objects.create(owner=anna, title='Wandern', start_date=today, end_date=today + timedelta(days=2))
    TripParticipant.objects.create(trip=trip, user=clara, role=TripParticipant.Role.VIEWER)
    hers = TripTask.objects.create(trip=trip, title='Clara packt', assignee=clara, due_date=today)
    TripTask.objects.create(trip=trip, title='Anna bucht', assignee=anna, due_date=today)

    def pick(user):
        return {t['title']: (t['domain'], t['can_complete'], t['trip_id']) for t in _get(user)['reisen']['tasks']}

    assert pick(clara) == {'Clara packt': ('reisen', False, trip.pk)}
    assert pick(anna) == {'Anna bucht': ('reisen', True, trip.pk)}
    client = APIClient()
    client.force_authenticate(clara)
    assert client.patch(f'/api/v1/reisen/tasks/{hers.pk}/', {'status': 'DONE'}, format='json').status_code == 403


def test_today_and_plan_offer_the_same_tasks_for_ticking(world):
    anna, today = world['anna'], timezone.now().astimezone(BERLIN).date()
    trip = Trip.objects.create(owner=anna, title='Wien', start_date=today, end_date=today)
    TripTask.objects.create(trip=trip, title='Ticket', due_date=today)
    HouseholdTask.objects.create(household=world['home'], title='Müll', due_date=today, recurrence_days=7)

    client = APIClient()
    client.force_authenticate(anna)
    plan = {t['title']: t for t in client.get('/api/v1/plan/', {'start': today, 'end': today, 'timezone': 'Europe/Berlin'}).data['tasks']}
    data = _get(anna)
    for task in [*data['haushalt']['tasks'], *data['reisen']['tasks']]:
        # Mit wem etwas geteilt ist, zeigt nur Plan
        same = {k: v for k, v in plan[task['title']].items() if not k.startswith('shared')}
        assert {k: task[k] for k in same} == same
    assert set(plan) == {'Müll', 'Ticket'}


def test_next_household_task_after_tomorrow_follows_the_visibility_rules(world):
    """„Im Blick“ (V3): die nächste Aufgabe nach morgen, für mich oder niemanden – nie die einer anderen Person."""
    anna, ben, clara, home = (world[k] for k in ('anna', 'ben', 'clara', 'home'))
    today = timezone.localdate()
    for title, days, who in [('Morgen', 1, None), ('Bens Bad', 2, ben), ('Fenster', 3, None), ('Keller', 4, anna)]:
        HouseholdTask.objects.create(household=home, title=title, due_date=today + timedelta(days=days), assigned_to=who)

    assert 'next_task' not in _get(anna)['haushalt']
    row = _get(anna, tomorrow='1')['haushalt']['next_task']
    assert (row['title'], row['due_date'], row['mine']) == ('Fenster', (today + timedelta(days=3)).isoformat(), False)
    assert _get(ben, tomorrow='1')['haushalt']['next_task']['title'] == 'Bens Bad'
    assert _get(clara, tomorrow='1')['haushalt'] is None

    HouseholdTask.objects.filter(household=home).update(due_date=today + timedelta(days=15))
    assert _get(anna, tomorrow='1')['haushalt']['next_task'] is None


@pytest.mark.parametrize('days', [0, 1])
def test_maintenance_in_my_calendar_is_not_listed_twice(world, days):
    """Als Termin eingetragen steht sie nur als Termin da – für andere und nach dem Verschieben des Termins als Frist."""
    anna, ben, home = world['anna'], world['ben'], world['home']
    day = timezone.localdate() + timedelta(days=days)
    entry = FolderEntry.objects.create(household=home, kind='geraet', name='Heizung')
    plan = MaintenancePlan.objects.create(entry=entry, title='Filter', mode=MaintenancePlan.Mode.ONCE, next_due=day)
    MaintenancePlan.objects.create(entry=entry, title='Entlüften', mode=MaintenancePlan.Mode.ONCE, next_due=day)
    maintenance_planner.create(anna, plan.pk)

    def rows(user):
        data = _get(user, tomorrow='1')
        if days:
            return sorted(_titles(data))
        return sorted([i['title'] for i in data['organisation']['items']] + [d['title'] for d in data['haushalt']['deadlines']])

    assert rows(anna) == ['Entlüften: Heizung', 'Wartung: Heizung – Filter']
    assert rows(ben) == ['Entlüften: Heizung', 'Filter: Heizung']
    move_all_day_event(PersonalEvent.objects.get(owner=anna), day + timedelta(days=5))
    assert rows(anna) == ['Entlüften: Heizung', 'Filter: Heizung']
