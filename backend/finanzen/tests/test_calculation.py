"""Financial Calculation Standard (docs/FINANZEN_V1.md § 6, D22): eine Rechenstelle für Übersicht und Warnungen.

Kern: Die Sparplan-Warnung (available_for_month / plan_alert) rechnet exakt wie „Noch verfügbar“ (month_figures) —
auch mit verbundenen Verträgen und späteren Buchungen. Bis 28.11.2026 fehlten Verträge und Reisen in der Warnung."""

from datetime import date, timedelta
from decimal import Decimal

import pytest
from django.contrib.auth import get_user_model
from django.utils import timezone
from rest_framework.test import APIClient

from core.models import Household, HouseholdMembership
from finanzen import calculation
from finanzen.calculation import available_for_month, month_figures, plan_alert
from finanzen.models import MonthlyBudget, SavingsGoal, Transaction
from finanzen.savings import SavingsPlanner
from finanzen.services import month_bounds

pytestmark = pytest.mark.django_db

SUMMARY = '/api/v1/finanzen/private/summary/'


def _next_month(day: date) -> date:
    return (day.replace(day=28) + timedelta(days=4)).replace(day=1)


@pytest.fixture
def anna():
    user = get_user_model().objects.create_user(username='anna@example.com', email='anna@example.com',
                                                password='irrelevant-1A')
    home = Household.objects.create(name='Zuhause')
    HouseholdMembership.objects.create(user=user, household=home, role=HouseholdMembership.Role.ADMIN)
    return user


def _client(user):
    client = APIClient()
    client.force_authenticate(user)
    return client


def _linked_contract(user, cost='300.00'):
    """Vertrag im Haushaltsordner + Verbindung „Finanzen › Geplant“ (CON-01), wie in der App."""
    today = timezone.localdate()
    body = {'kind': 'vertrag', 'name': 'Miete', 'cost': cost, 'billing_cycle': 'MONTHLY',
            'start_date': today.replace(day=1).isoformat(), 'end_date': (today + timedelta(days=400)).isoformat()}
    created = _client(user).post('/api/v1/haushalt/ordner/', body, format='json')
    assert created.status_code == 201, created.data
    linked = _client(user).post('/api/v1/connections/auto/', {'kind': 'CONTRACT_FINANCE', 'source_id': created.data['id']},
                                format='json')
    assert linked.status_code in (200, 201), linked.data
    return created.data['id']


def test_warning_counts_a_linked_contract_like_the_overview(anna):
    """Regression (Ist-Soll-Analyse S20): Budget 1.000 €, verbundener Vertrag 300 €/Monat. Die Übersicht zeigt im
    Folgemonat 700 € verfügbar — die Warn-Rechnung zeigte bisher 1.000 €, weil sie Verträge nicht kannte."""
    this_month = timezone.localdate().replace(day=1)
    MonthlyBudget.objects.create(owner=anna, month=this_month, open_ended=True, amount=Decimal('1000'))
    _linked_contract(anna)
    nxt = _next_month(this_month)

    summary = _client(anna).get(SUMMARY, {'month': nxt.strftime('%Y-%m')}).data
    assert [i['kind'] for i in summary['planned_items']] == ['CONTRACT']
    assert summary['available'] == '700.00'
    assert available_for_month(anna, nxt)[0] == Decimal('700.00')


def test_plan_alert_sees_that_a_contract_leaves_no_room_for_the_savings_rate(anna):
    """Sparrate 800 € + Vertrag 300 € > Budget 1.000 € → die Warnung muss anschlagen (vorher: still, weil 1.000 − 800 ≥ 0)."""
    this_month = timezone.localdate().replace(day=1)
    nxt = _next_month(this_month)
    MonthlyBudget.objects.create(owner=anna, month=this_month, open_ended=True, amount=Decimal('1000'))
    SavingsGoal.objects.create(owner=anna, title='Auto', target_amount=Decimal('9000'), monthly_amount=Decimal('800'),
                               plan_month=nxt, plan_open_ended=True)
    assert plan_alert(anna, nxt) is None
    _linked_contract(anna)
    alert = plan_alert(anna, nxt)
    assert alert == {'month': nxt.strftime('%Y-%m'), 'over': '100.00', 'planned': '800.00'}


def test_goal_preview_warns_when_a_new_rate_collides_with_a_contract(anna):
    """Die Vorschau vor dem Speichern eines Sparziels nutzt dieselbe Rechnung."""
    this_month = timezone.localdate().replace(day=1)
    nxt = _next_month(this_month)
    MonthlyBudget.objects.create(owner=anna, month=this_month, open_ended=True, amount=Decimal('1000'))
    _linked_contract(anna)
    body = {'title': 'Urlaub', 'target_amount': '5000.00', 'monthly_amount': '800.00',
            'plan_month': nxt.isoformat(), 'plan_open_ended': True}
    preview = _client(anna).post('/api/v1/finanzen/private/goals/preview/', body, format='json')
    assert preview.status_code == 200, preview.data
    assert preview.data['plan_alert'] == {'month': nxt.strftime('%Y-%m'), 'over': '100.00', 'planned': '800.00'}
    assert not SavingsGoal.objects.filter(owner=anna).exists()  # Vorschau speichert nichts


@pytest.mark.parametrize('scenario', ['empty', 'recurring', 'future_booking', 'contract', 'savings_rate', 'all'])
def test_warning_and_overview_agree_in_every_scenario(anna, scenario):
    """FCS § 6.5 Nr. 6: für jede Kombination dieselbe Zahl im laufenden und im nächsten Monat."""
    today = timezone.localdate()
    this_month = today.replace(day=1)
    nxt = _next_month(this_month)
    MonthlyBudget.objects.create(owner=anna, month=this_month, open_ended=True, amount=Decimal('2500'))
    Transaction.objects.create(owner=anna, type='EXPENSE', amount=Decimal('120.50'), datum=this_month)
    Transaction.objects.create(owner=anna, type='INCOME', amount=Decimal('3000'), datum=this_month)  # zählt nie
    if scenario in ('recurring', 'all'):
        Transaction.objects.create(owner=anna, type='EXPENSE', amount=Decimal('49.99'), description='Strom',
                                   datum=this_month - timedelta(days=20), recurring=True)
    if scenario in ('future_booking', 'all'):
        Transaction.objects.create(owner=anna, type='EXPENSE', amount=Decimal('75.00'), datum=nxt + timedelta(days=2))
    if scenario in ('contract', 'all'):
        _linked_contract(anna, cost='410.00')
    if scenario in ('savings_rate', 'all'):
        SavingsGoal.objects.create(owner=anna, title='Puffer', target_amount=Decimal('6000'),
                                   monthly_amount=Decimal('250'), plan_month=this_month, plan_open_ended=True)
    for month in (this_month, nxt):
        start, end = month_bounds(month)
        overview = month_figures(anna, start, end)['available']
        assert available_for_month(anna, month)[0] == overview, (scenario, month)


def test_available_is_budget_minus_spent_planned_and_saved_and_ignores_income(anna):
    """FCS-01 (BUDGETS_V1): 3.000 − 1.272,71 − 1.025 = 702,29; Einnahmen ändern daran nichts."""
    month = date(timezone.localdate().year - 1, 3, 1)
    start, end = month_bounds(month)
    MonthlyBudget.objects.create(owner=anna, month=month, amount=Decimal('3000'))
    Transaction.objects.create(owner=anna, type='EXPENSE', amount=Decimal('1272.71'), datum=month)
    Transaction.objects.create(owner=anna, type='INCOME', amount=Decimal('4100'), datum=month)
    goal = SavingsGoal.objects.create(owner=anna, title='Rücklage', target_amount=Decimal('5000'), plan_month=month)
    goal.contributions.create(owner=anna, amount=Decimal('1025'), date=month)
    figures = month_figures(anna, start, end)
    assert figures['spent'] == Decimal('1272.71')
    assert figures['saved'] == Decimal('1025')
    assert figures['available'] == Decimal('702.29')
    assert figures['spent'] + figures['planned'] + figures['saved'] == Decimal('2297.71')  # „Budget gebunden“


def test_without_budget_available_is_empty_but_figures_remain(anna):
    """FCS-08: kein Monatsbudget → „Noch verfügbar“ leer, Ausgaben und Einnahmen trotzdem berechnet."""
    month = timezone.localdate().replace(day=1)
    start, end = month_bounds(month)
    Transaction.objects.create(owner=anna, type='EXPENSE', amount=Decimal('10.00'), datum=month)
    figures = month_figures(anna, start, end)
    assert figures['budget'] is None and figures['available'] is None
    assert figures['expense'] == Decimal('10.00')
    assert available_for_month(anna, month) == (None, Decimal('0.00'))


def test_other_peoples_bookings_never_count(anna):
    """Datenisolation: Buchungen einer anderen Person zählen in keiner Summe."""
    month = timezone.localdate().replace(day=1)
    start, end = month_bounds(month)
    other = get_user_model().objects.create_user(username='ben@example.com', email='ben@example.com', password='x-1A-long')
    MonthlyBudget.objects.create(owner=anna, month=month, open_ended=True, amount=Decimal('500'))
    Transaction.objects.create(owner=other, type='EXPENSE', amount=Decimal('400'), datum=month)
    assert month_figures(anna, start, end)['available'] == Decimal('500')
    assert available_for_month(anna, month)[0] == Decimal('500')


def test_spending_is_computed_once_per_month_for_many_warnings(anna, django_assert_max_num_queries):
    """Der Ausgaben-Teil hängt nicht an Sparzielen: zwölf Warnmonate mit demselben Planner rechnen ihn je Monat einmal."""
    this_month = timezone.localdate().replace(day=1)
    MonthlyBudget.objects.create(owner=anna, month=this_month, open_ended=True, amount=Decimal('1000'))
    planner = SavingsPlanner(anna)
    plan_alert(anna, this_month, planner)
    assert len(planner.committed) == 12
    with django_assert_max_num_queries(13):  # nur noch die Budgets je Monat (+ Puffer)
        plan_alert(anna, this_month, planner)


def test_only_the_calculation_module_defines_the_formulas():
    """D22: Die Formeln gibt es genau einmal. private_api und savings stellen sie nicht mehr selbst bereit."""
    from finanzen import private_api, savings

    for name in ('month_figures', 'planned_expenses', 'recurring_planned', 'available_for_month', 'plan_alert',
                 'goal_change_warning', 'budget_categories'):
        assert callable(getattr(calculation, name))
        assert not hasattr(savings, name), name
        if hasattr(private_api, name):
            assert getattr(private_api, name) is getattr(calculation, name), name  # nur importiert, nie neu definiert
