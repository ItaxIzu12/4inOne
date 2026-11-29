"""Finanzen › Sparziele V1 (D25, FCS): Sparbuch aus Buchungen, Beitrag/Entnahme/Korrektur, benötigte vs. geplante
Rate, Erreicht/Archiv, Sparen ist keine Ausgabe, Rechte. Nur Vermerke — Lumiknot bewegt kein Geld."""

from datetime import date, timedelta
from decimal import Decimal

import pytest
from django.contrib.auth import get_user_model
from django.db.models import Sum
from django.utils import timezone
from rest_framework.test import APIClient

from finanzen.calculation import month_figures, savings_rates
from finanzen.models import MonthlyBudget, SavingsContribution, SavingsGoal
from finanzen.services import month_bounds

pytestmark = pytest.mark.django_db

URL = '/api/v1/finanzen/private/goals/'


def _user(name):
    return get_user_model().objects.create_user(username=f'{name}@example.com', email=f'{name}@example.com', password='irrelevant-1A')


def _client(user):
    c = APIClient()
    c.force_authenticate(user)
    return c


@pytest.fixture
def p():
    anna, ben = _user('anna'), _user('ben')
    return {'anna': anna, 'a': _client(anna), 'b': _client(ben), 'today': timezone.localdate()}


def _goal(p, **extra):
    body = {'title': 'Fahrrad', 'target_amount': '600.00', 'current_amount': '100.00', **extra}
    r = p['a'].post(URL, body, format='json')
    assert r.status_code == 201, r.data
    return r.data


def _book(p, goal, kind, amount, **extra):
    return p['a'].post(f"{URL}{goal['id']}/buchen/", {'kind': kind, 'amount': amount, **extra}, format='json')


def _ledger_matches(goal_id):
    goal = SavingsGoal.objects.get(pk=goal_id)
    return (goal.contributions.aggregate(t=Sum('amount'))['t'] or 0) == goal.current_amount


def test_balance_is_always_the_sum_of_bookings_with_kinds(p):
    goal = _goal(p)
    assert _book(p, goal, 'CONTRIBUTION', '50.00', note='Juli').status_code == 201
    assert _book(p, goal, 'WITHDRAWAL', '30.00').status_code == 201
    corrected = _book(p, goal, 'CORRECTION', '-5.50')
    assert corrected.status_code == 201 and corrected.data['current_amount'] == '114.50'
    assert p['a'].patch(f"{URL}{goal['id']}/", {'current_amount': '120.00'}, format='json').status_code == 200
    assert _ledger_matches(goal['id'])
    history = p['a'].get(f"{URL}{goal['id']}/buchungen/").data
    assert [(h['kind'], h['amount'], h['balance']) for h in history] == [
        ('CORRECTION', '5.50', '120.00'), ('CORRECTION', '-5.50', '114.50'), ('WITHDRAWAL', '-30.00', '120.00'),
        ('CONTRIBUTION', '50.00', '150.00'), ('OPENING', '100.00', '100.00')]
    assert history[3]['note'] == 'Juli'


def test_absolute_correction_books_only_the_difference_from_the_latest_balance(p):
    goal = _goal(p)
    url = f"{URL}{goal['id']}/buchen/"
    assert _book(p, goal, 'CONTRIBUTION', '25.00').status_code == 201

    result = p['a'].post(url, {'kind': 'CORRECTION', 'new_balance': '80.01', 'note': 'Stand geprüft'}, format='json')
    assert result.status_code == 201 and result.data['current_amount'] == '80.01'
    latest = SavingsContribution.objects.filter(goal_id=goal['id']).latest('id')
    assert (latest.amount, latest.kind, latest.note) == (Decimal('-44.99'), 'CORRECTION', 'Stand geprüft')

    count = SavingsContribution.objects.filter(goal_id=goal['id']).count()
    for body in (
        {'kind': 'CORRECTION', 'new_balance': '80.01'},
        {'kind': 'CORRECTION', 'new_balance': '600.01'},
        {'kind': 'CORRECTION', 'new_balance': 'NaN'},
        {'kind': 'CORRECTION', 'new_balance': '-1'},
        {'kind': 'CORRECTION', 'new_balance': '80.011'},
        {'kind': 'CORRECTION', 'new_balance': '80.00', 'amount': '-0.01'},
        {'kind': 'WITHDRAWAL', 'new_balance': '80.00'},
    ):
        assert p['a'].post(url, body, format='json').status_code == 400
    assert SavingsContribution.objects.filter(goal_id=goal['id']).count() == count
    assert p['b'].post(url, {'kind': 'CORRECTION', 'new_balance': '0'}, format='json').status_code == 404

    result = p['a'].post(url, {'kind': 'CORRECTION', 'new_balance': '0'}, format='json')
    assert result.status_code == 201 and result.data['current_amount'] == '0.00'
    amounts = SavingsContribution.objects.filter(goal_id=goal['id']).values_list('amount', flat=True)
    assert sum(amounts, Decimal('0.00')) == Decimal('0.00')


def test_limits_withdrawal_above_balance_and_contribution_above_target_are_refused(p):
    goal = _goal(p)
    too_much = _book(p, goal, 'WITHDRAWAL', '100.01')
    assert too_much.status_code == 400 and 'nur 100,00 €' in str(too_much.data)
    assert _book(p, goal, 'CONTRIBUTION', '500.01').status_code == 400
    for bad in ({'kind': 'CONTRIBUTION', 'amount': '-5'}, {'kind': 'CONTRIBUTION', 'amount': '0'}, {'kind': 'GIFT', 'amount': '5'},
                {'kind': 'CONTRIBUTION', 'amount': '1.005'}, {'kind': 'CONTRIBUTION', 'amount': 'abc'},
                {'kind': 'CONTRIBUTION', 'amount': '5', 'date': (p['today'] + timedelta(days=1)).isoformat()}):
        assert p['a'].post(f"{URL}{goal['id']}/buchen/", bad, format='json').status_code == 400, bad
    assert _ledger_matches(goal['id'])


def test_reaching_the_target_completes_and_a_withdrawal_reopens(p):
    goal = _goal(p)
    done = _book(p, goal, 'CONTRIBUTION', '500.00')
    assert done.data['status'] == 'COMPLETED' and done.data['rates']['percent'] == 100
    reopened = _book(p, goal, 'WITHDRAWAL', '50.00')
    assert reopened.data['status'] == 'ACTIVE' and reopened.data['current_amount'] == '550.00'


def test_required_rate_rounds_up_and_compares_with_the_planned_rate(p):
    today = p['today']
    target = date(today.year + (today.month + 2 > 12), (today.month + 2 - 1) % 12 + 1, 1)  # Zielmonat in 2 Monaten
    goal = _goal(p, target_date=target.isoformat(), monthly_amount='100.00', plan_month=today.replace(day=1).isoformat(), plan_open_ended=True)
    rates = goal['rates']
    assert rates['months_left'] == 3 and rates['missing'] == '500.00'
    assert rates['required_monthly'] == '166.67'  # 500 / 3 aufgerundet
    assert rates['on_track'] is False
    obj = SavingsGoal.objects.get(pk=goal['id'])
    obj.target_date = today - timedelta(days=40)
    assert savings_rates(obj)['required_monthly'] == Decimal('500.00')  # Termin vorbei: der ganze Rest
    obj.target_date = None
    assert savings_rates(obj)['required_monthly'] is None


def test_saving_is_not_an_expense_and_archived_goals_bind_nothing(p):
    today = p['today']
    start, end = month_bounds(today)
    MonthlyBudget.objects.create(owner=p['anna'], month=today.replace(day=1), open_ended=True, amount=Decimal('1000'))
    goal = _goal(p, current_amount='0', plan_month=today.replace(day=1).isoformat(), plan_open_ended=True)
    _book(p, goal, 'CONTRIBUTION', '200.00')
    figures = month_figures(p['anna'], start, end)
    assert figures['spent'] == Decimal('0') and figures['saved'] == Decimal('200.00') and figures['available'] == Decimal('800.00')
    assert p['a'].patch(f"{URL}{goal['id']}/", {'status': 'ARCHIVED'}, format='json').status_code == 200
    assert month_figures(p['anna'], start, end)['available'] == Decimal('1000.00')
    assert [g['id'] for g in p['a'].get(URL).data] == []
    assert [g['id'] for g in p['a'].get(URL, {'archiv': '1'}).data] == [goal['id']]
    assert _book(p, goal, 'CONTRIBUTION', '1.00').status_code == 400  # archiviert: erst zurückholen
    assert p['a'].patch(f"{URL}{goal['id']}/", {'status': 'ACTIVE'}, format='json').status_code == 200
    assert _book(p, goal, 'CONTRIBUTION', '1.00').status_code == 201


def test_bookings_are_idempotent_and_private(p):
    goal = _goal(p)
    url = f"{URL}{goal['id']}/buchen/"
    body = {'kind': 'CONTRIBUTION', 'amount': '25.00'}
    first = p['a'].post(url, body, format='json', HTTP_IDEMPOTENCY_KEY='goal-book-123456')
    second = p['a'].post(url, body, format='json', HTTP_IDEMPOTENCY_KEY='goal-book-123456')
    assert first.status_code == second.status_code == 201
    assert SavingsContribution.objects.filter(goal_id=goal['id'], kind='CONTRIBUTION').count() == 1
    assert p['b'].post(url, body, format='json').status_code == 404
    assert p['b'].get(f"{URL}{goal['id']}/buchungen/").status_code == 404
    assert APIClient().post(url, body, format='json').status_code in (401, 403)


def test_ledger_migration_balances_legacy_goals(p):
    """0027: Altdaten mit abweichender Summe bekommen genau eine Ausgleichs-Korrektur (geprüft über die Funktion)."""
    from importlib import import_module

    from django.apps import apps

    migration = import_module('finanzen.migrations.0027_savings_ledger')
    legacy = SavingsGoal.objects.create(owner=p['anna'], title='Alt', target_amount=Decimal('500'), current_amount=Decimal('300'))
    SavingsContribution.objects.create(owner=p['anna'], goal=legacy, amount=Decimal('120'), date=p['today'])
    migration.classify_and_balance(apps, None)
    correction = SavingsContribution.objects.get(goal=legacy, kind='CORRECTION')
    assert correction.amount == Decimal('180') and _ledger_matches(legacy.pk)
    migration.classify_and_balance(apps, None)  # zweimal ausgeführt: nichts mehr auszugleichen
    assert SavingsContribution.objects.filter(goal=legacy, kind='CORRECTION').count() == 1
