"""Finanzen › Übersicht (FCS § 6.2): definierte Szenarien über die API `summary/` → `overview`.

Tatsächliches (gebucht bis heute) und Geplantes (spätere Buchungen, wiederkehrende Zahlungen) bleiben getrennt; es gibt
keine Kontostände. Nach Änderungen (Löschen, Erstattung) stimmen alle Kennzahlen sofort."""

from datetime import timedelta
from decimal import Decimal

import pytest
from django.contrib.auth import get_user_model
from django.utils import timezone
from rest_framework.test import APIClient

from finanzen.models import Category, MonthlyBudget, PaymentRule, PeriodBudget, SavingsContribution, SavingsGoal, Transaction
from finanzen.recurrence import add_months

pytestmark = pytest.mark.django_db

URL = '/api/v1/finanzen/private/summary/'


@pytest.fixture
def s():
    anna = get_user_model().objects.create_user(username='anna@example.com', email='anna@example.com', password='irrelevant-1A')
    client = APIClient()
    client.force_authenticate(anna)
    today = timezone.localdate()
    return {'anna': anna, 'c': client, 'today': today, 'first': today.replace(day=1),
            'food': Category.objects.create(owner=anna, name='Lebensmittel'), 'job': Category.objects.create(owner=anna, name='Gehalt')}


def _tx(s, amount, kind='EXPENSE', day=None, category=None):
    return Transaction.objects.create(owner=s['anna'], type=kind, amount=Decimal(amount), datum=day or s['first'],
                                      category=category or s['food'])


def _overview(s, month=None):
    r = s['c'].get(URL, {'month': (month or s['today']).strftime('%Y-%m')})
    assert r.status_code == 200, r.data
    return r.data, r.data['overview']


def test_s1_empty_month_shows_zeros_and_no_rate(s):
    data, o = _overview(s)
    assert (o['actual_expenses'], o['surplus'], o['saved_actual'], o['reserved'], o['unallocated']) == ('0.00',) * 5
    assert o['savings_rate'] is None and o['warnings'] == [] and o['upcoming'] == []
    assert len(o['trend']) == 6 and o['trend'][-1]['month'] == s['today'].strftime('%Y-%m')
    assert 'balance' not in str(o) and 'vermoegen' not in str(o).lower()  # keine Kontostände


def test_s2_actual_planned_and_savings_are_kept_apart(s):
    first, today = s['first'], s['today']
    MonthlyBudget.objects.create(owner=s['anna'], month=first, open_ended=True, amount=Decimal('2500'))
    _tx(s, '3000.00', 'INCOME', category=s['job'])
    _tx(s, '1200.00')
    _tx(s, '100.00', 'REFUND')
    _tx(s, '200.00', day=today + timedelta(days=3)) if (today + timedelta(days=3)).month == today.month else None
    goal = SavingsGoal.objects.create(owner=s['anna'], title='Rücklage', target_amount=Decimal('5000'), plan_month=first, plan_open_ended=True)
    SavingsContribution.objects.create(owner=s['anna'], goal=goal, amount=Decimal('300'), date=first, kind='CONTRIBUTION')
    SavingsContribution.objects.create(owner=s['anna'], goal=goal, amount=Decimal('-50'), date=first, kind='WITHDRAWAL')
    data, o = _overview(s)
    planned = Decimal(data['planned'])
    assert o['actual_expenses'] == '1100.00'  # 1.200 − 100 Erstattung, die geplante zählt nicht
    assert o['surplus'] == '1900.00'
    assert o['saved_actual'] == '250.00' and o['savings_rate'] == 8  # 250 / 3.000 = 8,33 → 8 (abgerundet)
    reserved = Decimal(o['reserved'])
    assert reserved == Decimal('250.00')
    assert Decimal(o['unallocated']) == Decimal('3000') - Decimal('1100') - planned - reserved
    assert Decimal(data['available']) == Decimal('2500') - Decimal('1100') - planned - reserved  # gleiche Rechnung wie „Noch verfügbar“


def test_s3_trend_covers_six_months_with_only_actual_figures(s):
    prev = add_months(s['first'], -1)
    old = add_months(s['first'], -7)
    _tx(s, '2000.00', 'INCOME', day=prev, category=s['job'])
    _tx(s, '500.00', day=prev)
    _tx(s, '999.00', day=old)  # außerhalb der sechs Monate
    _tx(s, '80.00', day=s['today'] + timedelta(days=40))  # Zukunft: nicht im Verlauf
    data, o = _overview(s)
    by_month = {t['month']: t for t in o['trend']}
    assert by_month[prev.strftime('%Y-%m')] == {'month': prev.strftime('%Y-%m'), 'income': '2000.00', 'expenses': '500.00', 'future': False}
    assert old.strftime('%Y-%m') not in by_month
    assert sum(Decimal(t['expenses']) for t in o['trend']) == Decimal('500.00')


def test_s4_upcoming_payments_are_planned_within_30_days(s):
    today = s['today']
    PaymentRule.objects.create(owner=s['anna'], title='Miete', amount=Decimal('820'), anchor_date=today + timedelta(days=5), frequency='ONCE', category=s['food'])
    PaymentRule.objects.create(owner=s['anna'], title='Versicherung', amount=Decimal('99'), anchor_date=today + timedelta(days=45), frequency='ONCE')
    _tx(s, '60.00', day=today + timedelta(days=10))
    data, o = _overview(s)
    titles = [(u['kind'], u['title'] or '', u['amount']) for u in o['upcoming']]
    assert ('RULE', 'Miete', '820.00') in titles
    assert ('TRANSACTION', '', '60.00') in titles
    assert all(t[1] != 'Versicherung' for t in titles)
    assert o['actual_expenses'] == '0.00'  # Geplantes ist nie ausgegeben


def test_s5_budget_warnings_for_categories_and_periods(s):
    today = s['today']
    s['food'].monthly_goal = Decimal('100')
    s['food'].save()
    _tx(s, '90.00', day=s['first'])
    budget = PeriodBudget.objects.create(owner=s['anna'], title='Woche', amount=Decimal('50'), start_date=s['first'], end_date=today + timedelta(days=1))
    data, o = _overview(s)
    warn = {(w['kind'], w['title']): w for w in o['warnings']}
    assert warn[('CATEGORY', 'Lebensmittel')]['state'] == 'warning' and warn[('CATEGORY', 'Lebensmittel')]['percent'] == 90
    assert warn[('PERIOD', 'Woche')]['state'] == 'over'
    assert o['warnings'][0]['kind'] == 'PERIOD'  # Überschritten zuerst
    budget.amount = Decimal('500')
    budget.save()
    s['food'].monthly_goal = Decimal('1000')
    s['food'].save()
    assert _overview(s)[1]['warnings'] == []


def test_s6_figures_update_after_delete_and_refund(s):
    _tx(s, '3000.00', 'INCOME', category=s['job'])
    row = _tx(s, '400.00')
    assert _overview(s)[1]['surplus'] == '2600.00'
    s['c'].post('/api/v1/finanzen/private/transactions/', {'type': 'REFUND', 'amount': '100.00', 'date': s['first'].isoformat(),
                                                           'refund_of': row.pk}, format='json')
    assert _overview(s)[1]['surplus'] == '2700.00'
    assert s['c'].delete(f'/api/v1/finanzen/private/transactions/{row.pk}/').status_code == 204
    o = _overview(s)[1]
    assert o['actual_expenses'] == '0.00' and o['surplus'] == '3000.00'  # Erstattung > Ausgaben: nie unter 0


def test_s7_other_people_never_count(s):
    ben = get_user_model().objects.create_user(username='ben@example.com', email='ben@example.com', password='irrelevant-1A')
    Transaction.objects.create(owner=ben, type='INCOME', amount=Decimal('9999'), datum=s['first'])
    Transaction.objects.create(owner=ben, type='EXPENSE', amount=Decimal('5555'), datum=s['first'])
    o = _overview(s)[1]
    assert o['surplus'] == '0.00' and all(t['income'] == '0.00' for t in o['trend'])


RANGE = '/api/v1/finanzen/private/summary/range/'


def test_s8_range_figures_for_a_week_keep_actual_and_planned_apart(s):
    today = s['today']
    start, end = today - timedelta(days=3), today + timedelta(days=3)
    _tx(s, '1000.00', 'INCOME', day=today - timedelta(days=1), category=s['job'])
    _tx(s, '200.00', day=today)
    _tx(s, '50.00', 'REFUND', day=today)
    _tx(s, '80.00', day=today + timedelta(days=2))  # geplant
    _tx(s, '999.00', day=today - timedelta(days=10))  # außerhalb
    PaymentRule.objects.create(owner=s['anna'], title='Abo', amount=Decimal('12.00'), anchor_date=today + timedelta(days=1), frequency='ONCE')
    goal = SavingsGoal.objects.create(owner=s['anna'], title='Puffer', target_amount=Decimal('900'))
    SavingsContribution.objects.create(owner=s['anna'], goal=goal, amount=Decimal('100'), date=today, kind='CONTRIBUTION')
    r = s['c'].get(RANGE, {'from': start.isoformat(), 'to': end.isoformat()})
    assert r.status_code == 200, r.data
    d = r.data
    assert (d['income'], d['actual_expenses'], d['refunds'], d['surplus']) == ('1000.00', '150.00', '50.00', '850.00')
    assert d['saved_actual'] == '100.00' and d['savings_rate'] == 10
    assert d['planned'] == '92.00' and [i['kind'] for i in d['planned_items']] == ['RULE', 'TRANSACTION']


def test_s9_range_validation_and_privacy(s):
    today = s['today'].isoformat()
    for bad in ({}, {'from': today}, {'from': today, 'to': (s['today'] - timedelta(days=1)).isoformat()},
                {'from': today, 'to': (s['today'] + timedelta(days=400)).isoformat()}, {'from': '2027-13-01', 'to': today}):
        assert s['c'].get(RANGE, bad).status_code == 400, bad
    ben = get_user_model().objects.create_user(username='ben@example.com', email='ben@example.com', password='irrelevant-1A')
    Transaction.objects.create(owner=ben, type='INCOME', amount=Decimal('5000'), datum=s['today'])
    assert s['c'].get(RANGE, {'from': today, 'to': today}).data['income'] == '0.00'
    assert APIClient().get(RANGE, {'from': today, 'to': today}).status_code in (401, 403)


# --------------------------------------------------------------------------- Spezifikation § 7 (Abschluss-Review)


def test_s10_month_summary_exposes_actual_expenses_refunds_and_unallocated_surplus(s):
    _tx(s, '100.00')
    _tx(s, '30.00', kind='REFUND')
    _tx(s, '2000.00', kind='INCOME', category=s['job'])
    data, ov = _overview(s)
    assert data['actual_expenses'] == '70.00' and data['refunds'] == '30.00'
    assert data['unallocated_surplus'] == ov['unallocated']


def test_s11_planned_income_is_shown_but_never_raises_available(s):
    MonthlyBudget.objects.create(owner=s['anna'], month=s['first'], open_ended=True, amount=Decimal('1000'))
    nxt = add_months(s['first'], 1)
    PaymentRule.objects.create(owner=s['anna'], title='Gehalt', type='INCOME', amount=Decimal('2500'), anchor_date=nxt)
    data, _ = _overview(s, nxt)
    assert data['planned_income'] == '2500.00'
    assert data['available'] == '1000.00'  # Einnahmen erhöhen nie „Noch verfügbar“ (BUDGETS_V1)
    assert data['not_booked'] == []


def test_s12_past_month_lists_unbooked_occurrences_as_hint_and_plans_nothing(s):
    prev = add_months(s['first'], -1)
    rent = PaymentRule.objects.create(owner=s['anna'], title='Miete', amount=Decimal('800'), anchor_date=prev)
    gym = PaymentRule.objects.create(owner=s['anna'], title='Studio', amount=Decimal('30'), anchor_date=prev + timedelta(days=1))
    Transaction.objects.create(owner=s['anna'], type='EXPENSE', amount=Decimal('30'), datum=prev + timedelta(days=1),
                               rule=gym, occurrence_date=prev + timedelta(days=1))
    data, _ = _overview(s, prev)
    assert [(n['rule'], n['title'], n['date'], n['amount']) for n in data['not_booked']] == [
        (rent.pk, 'Miete', prev.isoformat(), '800.00')]
    assert data['planned'] == '0.00' and data['planned_income'] == '0.00'


def test_s13_recent_are_the_five_newest_bookings_newest_first(s):
    """„Letzte Transaktionen“ (Übersicht, Dashboard): die fünf jüngsten nach Datum, dann ID — nicht beliebige fünf."""
    days = [s['first'] + timedelta(days=d) for d in (3, 0, 5, 1, 4, 2, 6)]
    made = [_tx(s, '1.00', day=min(d, s['today'])) for d in days]
    data, _ = _overview(s)
    expected = sorted(made, key=lambda t: (t.datum, t.pk), reverse=True)[:5]
    assert [r['id'] for r in data['recent']] == [t.pk for t in expected]
