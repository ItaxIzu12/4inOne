"""Finanzen › Verträge & Abos (D24, D27): eine Quelle (Haushaltsordner), zwei Ansichten.

Anna (Admin) und Ben (Mitglied) teilen einen Haushalt, Kim ist ein Kind-Konto, Dora gehört zu einem anderen Haushalt.
Geprüft: Liste und normalisierte Kosten, private Beträge, Zahlung planen (idempotent, eine Regel je Vertrag), keine
Doppelplanung mit CON-01, Vertragsänderungen wirken nur auf offene Zahlungen, Kündigung → „storniert“, Rechte."""

from datetime import date, timedelta
from decimal import Decimal

import pytest
from django.contrib.auth import get_user_model
from django.utils import timezone
from rest_framework.test import APIClient

from core.models import Household, HouseholdMembership
from finanzen.models import PaymentRule, Transaction
from finanzen.recurrence import add_months

pytestmark = pytest.mark.django_db

ORDNER = '/api/v1/haushalt/ordner/'
BASE = '/api/v1/finanzen/private/'


def _user(name):
    return get_user_model().objects.create_user(username=f'{name}@example.com', email=f'{name}@example.com', password='irrelevant-1A')


def _client(user):
    c = APIClient()
    c.force_authenticate(user)
    return c


@pytest.fixture
def w():
    anna, ben, kim, dora = _user('anna'), _user('ben'), _user('kim'), _user('dora')
    home = Household.objects.create(name='Zuhause')
    HouseholdMembership.objects.create(user=anna, household=home, role=HouseholdMembership.Role.ADMIN)
    HouseholdMembership.objects.create(user=ben, household=home)
    HouseholdMembership.objects.create(user=kim, household=home, role=HouseholdMembership.Role.CHILD_ACCOUNT)
    other = Household.objects.create(name='Fremd')
    HouseholdMembership.objects.create(user=dora, household=other, role=HouseholdMembership.Role.ADMIN)
    return {n: u for n, u in (('anna', anna), ('ben', ben), ('kim', kim), ('dora', dora))}


def _contract(user, **extra):
    today = timezone.localdate()
    body = {'kind': 'vertrag', 'name': 'Internet', 'provider': 'Netz AG', 'cost': '39.99', 'billing_cycle': 'MONTHLY',
            'start_date': today.replace(day=1).isoformat(), **extra}
    r = _client(user).post(ORDNER, body, format='json')
    assert r.status_code == 201, r.data
    return r.data['id']


def _list(user):
    r = _client(user).get(BASE + 'contracts/')
    assert r.status_code == 200, r.data
    return r.data


def test_list_normalises_costs_and_keeps_others_amounts_private(w):
    _contract(w['anna'])
    _contract(w['anna'], name='Versicherung', cost='240.00', billing_cycle='YEARLY')
    _contract(w['anna'], name='Einrichtung', cost='99.00', billing_cycle='ONE_TIME')
    _contract(w['ben'], name='Handy', cost='20.00')
    data = _list(w['anna'])
    rows = {r['name']: r for r in data['contracts']}
    assert rows['Internet']['monthly'] == '39.99' and rows['Internet']['yearly'] == '479.88'
    assert rows['Versicherung']['monthly'] == '20.00' and rows['Versicherung']['yearly'] == '240.00'
    assert rows['Einrichtung']['monthly'] is None and rows['Einrichtung']['cost'] == '99.00'
    assert rows['Handy']['cost'] is None and rows['Handy']['cost_visible'] is False and rows['Handy']['plannable'] is False
    assert data['totals'] == {'monthly': '59.99', 'yearly': '719.88', 'one_time': '99.00', 'active': 4, 'hidden_costs': 1}


def test_children_and_other_households_see_no_contracts(w):
    contract = _contract(w['anna'])
    assert _list(w['kim'])['contracts'] == []
    assert _list(w['dora'])['contracts'] == []
    assert _client(w['dora']).post(f'{BASE}contracts/{contract}/zahlung/').status_code == 404
    assert _client(w['ben']).post(f'{BASE}contracts/{contract}/zahlung/').status_code == 400  # sieht den Betrag nicht
    assert APIClient().get(BASE + 'contracts/').status_code in (401, 403)


def test_planning_is_idempotent_and_replaces_con01_never_both(w):
    anna, today = w['anna'], timezone.localdate()
    contract = _contract(anna)
    linked = _client(anna).post('/api/v1/connections/auto/', {'kind': 'CONTRACT_FINANCE', 'source_id': contract}, format='json')
    assert linked.status_code in (200, 201)
    nxt = add_months(today.replace(day=1), 1)
    planned = _client(anna).get(BASE + 'summary/', {'month': nxt.strftime('%Y-%m')}).data['planned_items']
    assert [i['kind'] for i in planned] == ['CONTRACT']
    first = _client(anna).post(f'{BASE}contracts/{contract}/zahlung/')
    second = _client(anna).post(f'{BASE}contracts/{contract}/zahlung/')
    assert first.status_code == 201 and second.status_code == 200 and second.data == {'rule': first.data['rule'], 'created': False}
    assert PaymentRule.objects.filter(owner=anna, source_type='CONTRACT', source_id=contract).count() == 1
    planned = _client(anna).get(BASE + 'summary/', {'month': nxt.strftime('%Y-%m')}).data['planned_items']
    assert [(i['kind'], i['amount']) for i in planned] == [('RULE', '39.99')]


def test_contract_changes_reach_open_payments_but_never_confirmed_ones(w):
    anna, today = w['anna'], timezone.localdate()
    contract = _contract(anna)
    rule = _client(anna).post(f'{BASE}contracts/{contract}/zahlung/').data['rule']
    first_day = today.replace(day=1)
    booked = _client(anna).post(f'{BASE}rules/{rule}/bestaetigen/', {'occurrence_date': first_day.isoformat()}, format='json')
    assert booked.status_code == 201 and booked.data['transaction']['amount'] == '39.99'
    again = _client(anna).post(f'{BASE}rules/{rule}/bestaetigen/', {'occurrence_date': first_day.isoformat()}, format='json')
    assert again.status_code == 409
    nxt = add_months(first_day, 1)
    _client(anna).patch(f'{ORDNER}{contract}/', {'cost': '44.99', 'next_cost': '49.99', 'next_cost_from': add_months(first_day, 2).isoformat()}, format='json')
    occ = _client(anna).get(f'{BASE}rules/vorkommen/', {'from': first_day.isoformat(), 'to': (add_months(first_day, 3) - timedelta(days=1)).isoformat()}).data
    assert [(o['status'], o['amount']) for o in occ] == [('booked', '39.99'), ('planned', '44.99'), ('planned', '49.99')]
    assert Transaction.objects.get(pk=booked.data['transaction']['id']).amount == Decimal('39.99')
    assert occ[1]['date'] == nxt.isoformat()


def test_cancelled_contract_marks_later_payments_as_cancelled(w):
    anna, today = w['anna'], timezone.localdate()
    end = add_months(today.replace(day=1), 1)
    contract = _contract(anna, end_date=end.isoformat(), notice_period_days=30)
    rule = _client(anna).post(f'{BASE}contracts/{contract}/zahlung/').data['rule']
    _client(anna).patch(f'{ORDNER}{contract}/', {'status': 'CANCELLED'}, format='json')
    occ = _client(anna).get(f'{BASE}rules/vorkommen/', {'from': end.isoformat(), 'to': (add_months(end, 2) - timedelta(days=1)).isoformat()}).data
    assert [o['status'] for o in occ] == ['planned', 'cancelled']
    after = add_months(end, 1)
    assert _client(anna).post(f'{BASE}rules/{rule}/bestaetigen/', {'occurrence_date': after.isoformat()}, format='json').status_code == 400
    planned = _client(anna).get(BASE + 'summary/', {'month': after.strftime('%Y-%m')}).data['planned_items']
    assert planned == []


def test_contract_rule_amount_is_locked_but_category_can_change_and_unlink_keeps_bookings(w):
    from finanzen.models import Category

    anna = w['anna']
    cat = Category.objects.create(owner=anna, name='Fixkosten privat')
    contract = _contract(anna)
    rule = _client(anna).post(f'{BASE}contracts/{contract}/zahlung/').data['rule']
    locked = _client(anna).patch(f'{BASE}rules/{rule}/', {'amount': '1.00'}, format='json')
    assert locked.status_code == 400 and 'Vertrag' in str(locked.data)
    assert _client(anna).patch(f'{BASE}rules/{rule}/', {'category': cat.pk}, format='json').status_code == 200
    day = timezone.localdate().replace(day=1).isoformat()
    tx = _client(anna).post(f'{BASE}rules/{rule}/bestaetigen/', {'occurrence_date': day}, format='json').data['transaction']
    assert tx['category'] == cat.pk
    assert _client(anna).delete(f'{BASE}contracts/{contract}/zahlung/').status_code == 204
    kept = Transaction.objects.get(pk=tx['id'])
    assert kept.rule_id is None and kept.occurrence_date is None and kept.amount == Decimal('39.99')
    assert _client(anna).delete(f'{BASE}contracts/{contract}/zahlung/').status_code == 404


def test_list_shows_upcoming_payments_status_and_notice_deadline(w):
    anna, today = w['anna'], timezone.localdate()
    end = date(today.year + 1, 12, 31)
    contract = _contract(anna, end_date=end.isoformat(), notice_period_months=1, auto_renewal=True)
    _client(anna).post(f'{BASE}contracts/{contract}/zahlung/')
    row = _list(anna)['contracts'][0]
    assert row['notice_deadline'] == date(today.year + 1, 11, 30).isoformat()
    assert row['rule'] is not None and row['status'] == 'ACTIVE'
    assert row['payments'] and row['payments'][0]['status'] in ('due', 'planned')
