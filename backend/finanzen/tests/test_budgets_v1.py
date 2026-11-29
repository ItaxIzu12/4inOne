"""Finanzen › Budgets V1 (D28, FCS § 6): Budgets mit eigenem Zeitraum neben dem Monatsbudget.

Verbrauch nur aus bestätigten Transaktionen (bis heute), Erstattungen mindern, gelöschte und andere Kategorien zählen
nicht, geplant getrennt; überschneidende Budgets zählen jede Transaktion je Budget einmal und nie zum Monatsbudget."""

from datetime import timedelta
from decimal import Decimal

import pytest
from django.contrib.auth import get_user_model
from django.utils import timezone
from rest_framework.test import APIClient

from finanzen.calculation import month_figures, period_budget_figures
from finanzen.models import Category, MonthlyBudget, PaymentRule, PeriodBudget, Transaction
from finanzen.services import month_bounds
from reisen.models import Trip

pytestmark = pytest.mark.django_db

URL = '/api/v1/finanzen/private/period-budgets/'


def _user(name):
    return get_user_model().objects.create_user(username=f'{name}@example.com', email=f'{name}@example.com', password='irrelevant-1A')


def _client(user):
    c = APIClient()
    c.force_authenticate(user)
    return c


@pytest.fixture
def p():
    anna, ben = _user('anna'), _user('ben')
    today = timezone.localdate()
    return {'anna': anna, 'ben': ben, 'a': _client(anna), 'b': _client(ben), 'today': today,
            'food': Category.objects.create(owner=anna, name='Lebensmittel'), 'fun': Category.objects.create(owner=anna, name='Freizeit'),
            'ben_cat': Category.objects.create(owner=ben, name='Ben')}


def _tx(user, amount, day, category, kind='EXPENSE'):
    return Transaction.objects.create(owner=user, type=kind, amount=Decimal(amount), datum=day, category=category)


def _budget(p, **extra):
    t = p['today']
    body = {'title': 'Urlaub', 'start_date': (t - timedelta(days=5)).isoformat(), 'end_date': (t + timedelta(days=5)).isoformat(),
            'amount': '500.00', **extra}
    r = p['a'].post(URL, body, format='json')
    assert r.status_code == 201, r.data
    return r.data


def test_only_confirmed_transactions_count_refunds_reduce_and_planned_stays_separate(p):
    t = p['today']
    _tx(p['anna'], '120.00', t - timedelta(days=1), p['food'])
    _tx(p['anna'], '30.00', t, p['food'], kind='REFUND')
    _tx(p['anna'], '80.00', t + timedelta(days=2), p['food'])  # späteres Datum = geplant
    _tx(p['anna'], '999.00', t - timedelta(days=30), p['food'])  # außerhalb des Zeitraums
    _tx(p['anna'], '50.00', t, p['food'], kind='INCOME')  # Einnahmen zählen nie
    data = _budget(p)['figures']
    assert (data['spent'], data['refunds'], data['planned'], data['remaining']) == ('90.00', '30.00', '80.00', '330.00')
    assert data['used_percent'] == 18 and data['bound_percent'] == 34 and data['state'] == 'ok'


def test_deleted_transactions_and_category_changes_are_reflected_immediately(p):
    t = p['today']
    budget = _budget(p, categories=[p['food'].pk])
    row = _tx(p['anna'], '100.00', t, p['food'])
    obj = PeriodBudget.objects.get(pk=budget['id'])
    assert period_budget_figures(obj)['spent'] == Decimal('100.00')
    Transaction.objects.filter(pk=row.pk).update(category=p['fun'])
    assert period_budget_figures(obj)['spent'] == Decimal('0')
    Transaction.objects.filter(pk=row.pk).update(category=p['food'])
    row.refresh_from_db()
    row.soft_delete()
    assert period_budget_figures(obj)['spent'] == Decimal('0')


def test_states_warning_at_risk_over_and_upcoming(p):
    t = p['today']
    obj = PeriodBudget.objects.create(owner=p['anna'], title='X', amount=Decimal('100'), start_date=t - timedelta(days=3), end_date=t + timedelta(days=3))
    _tx(p['anna'], '80.00', t, p['food'])
    assert period_budget_figures(obj)['state'] == 'warning'  # 80 % (Standardschwelle)
    _tx(p['anna'], '30.00', t + timedelta(days=1), p['food'])
    assert period_budget_figures(obj)['state'] == 'at_risk'  # mit Geplantem darüber
    _tx(p['anna'], '25.00', t, p['food'])
    figures = period_budget_figures(obj)
    assert figures['state'] == 'over' and figures['used_percent'] == 105 and figures['remaining'] == Decimal('-35.00')
    later = PeriodBudget.objects.create(owner=p['anna'], title='Y', amount=Decimal('100'), start_date=t + timedelta(days=10), end_date=t + timedelta(days=20))
    assert period_budget_figures(later)['state'] == 'upcoming'


def test_rule_occurrences_in_the_period_are_planned_for_matching_categories(p):
    t = p['today']
    PaymentRule.objects.create(owner=p['anna'], title='Kino-Abo', amount=Decimal('12.00'), category=p['fun'], anchor_date=t + timedelta(days=1), frequency='ONCE')
    PaymentRule.objects.create(owner=p['anna'], title='Gemüsekiste', amount=Decimal('25.00'), category=p['food'], anchor_date=t + timedelta(days=1), frequency='ONCE')
    fun_only = _budget(p, categories=[p['fun'].pk])['figures']
    everything = _budget(p, title='Alles')['figures']
    assert fun_only['planned'] == '12.00' and everything['planned'] == '37.00'


def test_overlapping_budgets_count_each_transaction_once_and_never_change_the_monthly_budget(p):
    t = p['today']
    MonthlyBudget.objects.create(owner=p['anna'], month=t.replace(day=1), open_ended=True, amount=Decimal('1000'))
    _tx(p['anna'], '60.00', t, p['food'])
    start, end = month_bounds(t)
    before = month_figures(p['anna'], start, end)['available']
    a = _budget(p)['figures']
    b = _budget(p, title='Woche', categories=[p['food'].pk])['figures']
    assert a['spent'] == b['spent'] == '60.00'
    assert month_figures(p['anna'], start, end)['available'] == before == Decimal('940.00')


def test_history_is_a_daily_cumulative_series_on_request(p):
    t = p['today']
    budget = _budget(p)
    _tx(p['anna'], '10.00', t - timedelta(days=5), p['food'])
    _tx(p['anna'], '15.00', t - timedelta(days=2), p['food'])
    _tx(p['anna'], '5.00', t - timedelta(days=1), p['food'], kind='REFUND')
    detail = p['a'].get(f"{URL}{budget['id']}/", {'verlauf': '1'}).data['figures']
    assert [h['spent'] for h in detail['history']] == ['10.00', '10.00', '10.00', '25.00', '20.00', '20.00']
    assert 'history' not in p['a'].get(URL).data[0]['figures']


def test_validation_and_trip_assignment(p):
    t = p['today']
    bad = [({'end_date': (t - timedelta(days=10)).isoformat()}, 'end_date'), ({'end_date': (t + timedelta(days=800)).isoformat()}, 'end_date'),
           ({'categories': [p['ben_cat'].pk]}, 'categories'), ({'amount': '0'}, 'amount'), ({'warn_percent': 0}, 'warn_percent'),
           ({'source_type': 'TRIP', 'source_id': 999999}, 'source_id'), ({'title': '  '}, 'title')]
    for extra, field in bad:
        body = {'title': 'X', 'start_date': t.isoformat(), 'end_date': t.isoformat(), 'amount': '10.00', **extra}
        r = p['a'].post(URL, body, format='json')
        assert r.status_code == 400 and field in r.data, (extra, r.data)
    trip = Trip.objects.create(owner=p['anna'], title='Berlin', destination='Berlin', start_date=t, end_date=t + timedelta(days=3))
    foreign = Trip.objects.create(owner=p['ben'], title='Bens Reise', destination='X', start_date=t, end_date=t)
    ok = _budget(p, source_type='TRIP', source_id=trip.pk)
    assert ok['source_label'] == 'Reise „Berlin“'
    assert p['a'].post(URL, {'title': 'X', 'start_date': t.isoformat(), 'end_date': t.isoformat(), 'amount': '10.00',
                             'source_type': 'TRIP', 'source_id': foreign.pk}, format='json').status_code == 400
    assert [x['title'] for x in p['a'].get(URL + 'reisen/').data] == ['Berlin']
    household = _budget(p, title='Haushalt', source_type='HOUSEHOLD', source_id=123)
    assert household['source_id'] is None and household['source_label'] == 'Haushalt'


def test_period_budgets_are_private_and_editable(p):
    budget = _budget(p)
    one = f"{URL}{budget['id']}/"
    assert p['b'].get(one).status_code == 404
    assert p['b'].patch(one, {'amount': '1.00'}, format='json').status_code == 404
    assert p['b'].delete(one).status_code == 404
    assert p['b'].get(URL).data == []
    assert p['a'].patch(one, {'amount': '750.00', 'categories': [p['food'].pk]}, format='json').data['amount'] == '750.00'
    assert p['a'].delete(one).status_code == 204
    assert APIClient().get(URL).status_code in (401, 403)


def test_category_budgets_subtract_refunds(p):
    t = p['today']
    p['food'].monthly_goal = Decimal('200')
    p['food'].save()
    _tx(p['anna'], '120.00', t, p['food'])
    _tx(p['anna'], '20.00', t, p['food'], kind='REFUND')
    row = next(c for c in p['a'].get('/api/v1/finanzen/private/summary/').data['budget_categories'] if c['id'] == p['food'].pk)
    assert (row['spent'], row['available']) == ('100.00', '100.00')
