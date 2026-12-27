"""Travel TC7 (27.12.2026, docs/travel/TRAVEL_CONNECTION_ENGINE.md § 4): „Was hängt an dieser Reise?“ nach einer Absage –
berechnete Liste, je Folge ein Knopf, nichts passiert still, jede Person sieht nur, was sie auslösen darf."""

from datetime import timedelta
from decimal import Decimal

import pytest
from django.contrib.auth import get_user_model
from django.utils import timezone
from rest_framework.test import APIClient

from connections import services, trip_home, trip_shopping
from connections.models import Connection, HomeLinkEvent, TripShoppingItem
from core.models import Household, HouseholdMembership
from finanzen.models import SavingsGoal, Transaction
from haushalt.models import ShoppingItem, Task
from organisation.models import PersonalTask
from reisen.models import PackingItem, Trip, TripParticipant

pytestmark = pytest.mark.django_db


def _user(name):
    return get_user_model().objects.create_user(username=f'{name}@example.com', email=f'{name}@example.com',
                                                password='x', first_name=name.capitalize())


def _client(user):
    client = APIClient()
    client.force_authenticate(user)
    return client


def _url(trip):
    return f'/api/v1/connections/reisen/{trip.pk}/folgen/'


def _keys(user, trip):
    return [i['key'] for i in _client(user).get(_url(trip)).data['items']]


def _do(user, trip, key):
    return _client(user).post(_url(trip), {'key': key}, format='json')


@pytest.fixture
def w():
    sophie, max_, lena, eve, jonas = (_user(n) for n in ('sophie', 'max', 'lena', 'eve', 'jonas'))
    home = Household.objects.create(name='Zuhause')
    HouseholdMembership.objects.create(user=sophie, household=home, role=HouseholdMembership.Role.ADMIN)
    HouseholdMembership.objects.create(user=max_, household=home)
    HouseholdMembership.objects.create(user=eve, household=home)
    start = timezone.localdate() + timedelta(days=10)
    trip = Trip.objects.create(owner=sophie, title='Lissabon', start_date=start, end_date=start + timedelta(days=3), currency='EUR')
    TripParticipant.objects.create(trip=trip, user=sophie, role=TripParticipant.Role.OWNER)
    TripParticipant.objects.create(trip=trip, user=max_, role=TripParticipant.Role.EDITOR)
    TripParticipant.objects.create(trip=trip, user=lena, role=TripParticipant.Role.EDITOR)
    TripParticipant.objects.create(trip=trip, user=eve, role=TripParticipant.Role.VIEWER)
    trip_home.create(sophie, trip.pk, [{'key': 'muell'}, {'key': 'pflanzen'}])
    PackingItem.objects.create(trip=trip, title='Sonnencreme', category='HYGIENE', to_buy=True)
    PackingItem.objects.create(trip=trip, title='Adapter', category='TECHNIK', to_buy=True)
    trip_shopping.add(sophie, trip.pk, None)
    task = PersonalTask.objects.create(owner=sophie, title='Reiseführer besorgen')
    child = PersonalTask.objects.create(owner=sophie, title='Buchladen anrufen', parent=task)
    goal = SavingsGoal.objects.create(owner=sophie, title='Urlaubskasse', target_amount=Decimal('1200'), current_amount=Decimal('300'))
    tx = Transaction.objects.create(owner=sophie, type='EXPENSE', amount=Decimal('420.00'), description='Hotel Alfama',
                                    datum=timezone.localdate())
    for kind, obj in (('TASK', task), ('SAVINGS_GOAL', goal), ('TRANSACTION', tx)):
        services.create_connection(sophie, 'TRIP', trip.pk, kind, obj.pk)
    return {'sophie': sophie, 'max': max_, 'lena': lena, 'eve': eve, 'jonas': jonas, 'trip': trip, 'home': home,
            'task': task, 'child': child, 'goal': goal, 'tx': tx}


@pytest.fixture
def cancelled(w):
    w['trip'].status = 'CANCELLED'
    w['trip'].save()
    return w


def test_a_planned_trip_has_no_consequences_and_nothing_can_be_triggered(w):
    data = _client(w['sophie']).get(_url(w['trip'])).data
    assert (data['cancelled'], data['items']) == (False, [])
    assert _do(w['sophie'], w['trip'], 'shopping').status_code == 409
    assert ShoppingItem.objects.count() == 2


def test_cancelling_alone_changes_nothing_anywhere(cancelled):
    w = cancelled
    items = {i['key']: i for i in _client(w['sophie']).get(_url(w['trip'])).data['items']}
    assert list(items) == ['home', 'shopping', f'task:{w["task"].pk}', f'goal:{w["goal"].pk}', 'finance']
    assert items['home']['title'] == '2 offene Vorbereitungsaufgaben'
    assert sorted(items['shopping']['entries']) == ['Adapter', 'Sonnencreme']
    assert 'endgültig' in items['shopping']['action']['confirm']
    assert '420,00 €' in items['finance']['reason']
    assert items['finance']['action']['open_tab'] == 'budget'
    # gelesen, nicht geändert
    assert Task.objects.filter(archived_at__isnull=True).count() == 2
    assert ShoppingItem.objects.count() == 2
    assert PersonalTask.objects.filter(status='OPEN').count() == 2
    w['goal'].refresh_from_db()
    assert w['goal'].status == 'ACTIVE'


def test_each_button_settles_exactly_its_own_consequence_once(cancelled):
    w = cancelled
    sophie, trip = w['sophie'], w['trip']
    links = Connection.objects.count()

    r = _do(sophie, trip, 'home')
    assert r.status_code == 200 and 'home' not in [i['key'] for i in r.data['items']] and r.data['detail']
    assert Task.objects.count() == 2 and Task.objects.filter(archived_at__isnull=True).count() == 0
    assert ShoppingItem.objects.count() == 2

    assert _do(sophie, trip, 'shopping').status_code == 200
    assert ShoppingItem.objects.count() == 0 and TripShoppingItem.objects.count() == 0
    log = HomeLinkEvent.objects.filter(kind='TRIP_SHOPPING').exclude(action='CREATE')
    assert [e.action for e in log] == ['UNLINK', 'UNLINK']

    version = w['task'].version
    assert _do(sophie, trip, f'task:{w["task"].pk}').status_code == 200
    w['task'].refresh_from_db()
    w['child'].refresh_from_db()
    assert (w['task'].status, w['child'].status, w['task'].version) == ('ARCHIVED', 'ARCHIVED', version + 1)

    assert _do(sophie, trip, f'goal:{w["goal"].pk}').status_code == 200
    w['goal'].refresh_from_db()
    assert (w['goal'].status, w['goal'].current_amount) == ('PAUSED', Decimal('300'))

    for key in ('home', 'shopping', f'task:{w["task"].pk}', f'goal:{w["goal"].pk}'):
        assert _do(sophie, trip, key).status_code == 409
    assert _keys(sophie, trip) == ['finance']
    assert Connection.objects.count() == links


def test_bookings_are_shown_but_never_touched_and_a_full_refund_settles_them(cancelled):
    w = cancelled
    assert _do(w['sophie'], w['trip'], 'finance').status_code == 409
    assert Transaction.objects.filter(pk=w['tx'].pk).exists()
    for amount, expected in (('400.00', '20,00 €'), ('20.00', None)):
        refund = Transaction.objects.create(owner=w['sophie'], type='REFUND', amount=Decimal(amount), datum=timezone.localdate())
        services.create_connection(w['sophie'], 'TRIP', w['trip'].pk, 'TRANSACTION', refund.pk)
        items = {i['key']: i for i in _client(w['sophie']).get(_url(w['trip'])).data['items']}
        assert ('finance' in items) == (expected is not None)
        if expected:
            assert expected in items['finance']['reason']


def test_bought_items_and_done_tasks_are_no_consequences(cancelled):
    w = cancelled
    done = Task.objects.order_by('pk').first()
    done.is_done = True
    done.save()
    bought = ShoppingItem.objects.get(name='Adapter')
    bought.is_checked = True
    bought.checked_at = timezone.now()
    bought.save()
    items = {i['key']: i for i in _client(w['sophie']).get(_url(w['trip'])).data['items']}
    assert items['home']['title'] == 'Eine offene Vorbereitungsaufgabe'
    assert items['shopping']['entries'] == ['Sonnencreme']
    _do(w['sophie'], w['trip'], 'home')
    _do(w['sophie'], w['trip'], 'shopping')
    done.refresh_from_db()
    assert done.archived_at is None
    assert list(ShoppingItem.objects.values_list('name', flat=True)) == ['Adapter']


def test_everyone_sees_only_what_they_may_trigger(cancelled):
    w = cancelled
    trip = w['trip']
    assert _keys(w['max'], trip) == ['home', 'shopping']  # selber Haushalt, bearbeitet mit; nichts Privates von Sophie
    assert _keys(w['lena'], trip) == []  # bearbeitet mit, aber anderer Haushalt
    assert _keys(w['eve'], trip) == []  # selber Haushalt, liest nur
    for user in ('lena', 'eve'):
        for key in ('home', 'shopping', f'task:{w["task"].pk}', f'goal:{w["goal"].pk}'):
            assert _do(w[user], trip, key).status_code == 409
    assert _do(w['max'], trip, f'goal:{w["goal"].pk}').status_code == 409
    assert _client(w['jonas']).get(_url(trip)).status_code == 404
    assert _do(w['jonas'], trip, 'home').status_code == 404
    assert APIClient().get(_url(trip)).status_code in (401, 403)
    w['goal'].refresh_from_db()
    assert w['goal'].status == 'ACTIVE' and ShoppingItem.objects.count() == 2


@pytest.mark.parametrize('key', [None, '', 'task:', 'task:abc', 'goal:999999', ['home'], {'a': 1}])
def test_unknown_keys_change_nothing(cancelled, key):
    assert _do(cancelled['sophie'], cancelled['trip'], key).status_code == 409


def test_resuming_the_trip_empties_the_list(cancelled):
    trip = cancelled['trip']
    trip.status = 'PLANNED'
    trip.save()
    assert _keys(cancelled['sophie'], trip) == []


def test_the_number_of_queries_does_not_grow_with_the_consequences(cancelled, django_assert_max_num_queries):
    w = cancelled
    for n in range(8):
        task = PersonalTask.objects.create(owner=w['sophie'], title=f'Aufgabe {n}')
        services.create_connection(w['sophie'], 'TRIP', w['trip'].pk, 'TASK', task.pk)
    with django_assert_max_num_queries(14):
        assert len(_keys(w['sophie'], w['trip'])) == 13
