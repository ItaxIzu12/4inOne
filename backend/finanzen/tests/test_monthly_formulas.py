"""Rechenlogik zwischen Übersicht und Analysen (finanzen/services.py,
FinanzenTab.md §3.4/§4). Beispielwerte stehen so auch in ARCHITEKTUR.md §2.3.

Ausgangslage (ein Haushalt, zwei Mitglieder):
  Einkommen        3000,00 (ich) + 2200,00 (andere Person) = 5200,00
  Feste Abzüge     Miete 900,00 + Versicherung 65,00 (beide Fixkosten, aktiv)
                   + Pausiertes Abo 50,00 (inaktiv, zählt nirgends)
  Transaktionen    Wocheneinkauf 186,00 + Drogerie 74,00 (Haushalt)
                   + Restaurant 68,50 (Sonstiges)            = 328,50
                   (nicht mitgezählt: Vormonat 999,00, gelöscht 500,00,
                   fremder Haushalt 4000,00)
  Puffer           300,00
"""

import re
from datetime import date, timedelta
from decimal import Decimal

import pytest
from django.contrib.auth import get_user_model
from django.utils import timezone
from rest_framework.test import APIClient

from core.models import Household, HouseholdMembership
from finanzen.models import Account, Category, RecurringDeduction, Transaction
from finanzen.services import month_bounds

pytestmark = pytest.mark.django_db

ME_INCOME = Decimal('3000.00')
OTHER_INCOME = Decimal('2200.00')


@pytest.fixture
def setup():
    User = get_user_model()
    me = User.objects.create_user(username='me@example.com', password='irrelevant-for-test')
    other = User.objects.create_user(username='other@example.com', password='irrelevant-for-test')
    household = Household.objects.create(name='Testhaushalt', monthly_buffer=Decimal('300.00'))
    HouseholdMembership.objects.create(user=me, household=household, monthly_income=ME_INCOME)
    HouseholdMembership.objects.create(user=other, household=household, monthly_income=OTHER_INCOME)
    account = Account.objects.create(household=household, name='Haushaltskasse')

    fixkosten = Category.objects.get(household=household, name='Fixkosten')
    haushalt = Category.objects.get(household=household, name='Haushalt')
    sonstiges = Category.objects.get(household=household, name='Sonstiges')
    Category.objects.filter(pk=fixkosten.pk).update(monthly_goal='1000.00')
    Category.objects.filter(pk=haushalt.pk).update(monthly_goal='300.00')

    RecurringDeduction.objects.create(household=household, name='Miete', amount='900.00', category=fixkosten)
    RecurringDeduction.objects.create(household=household, name='Versicherung', amount='65.00', category=fixkosten)
    RecurringDeduction.objects.create(
        household=household, name='Pausiertes Abo', amount='50.00', category=fixkosten, active=False
    )

    heute = timezone.localdate()
    for amount, category, description in [
        ('186.00', haushalt, 'Wocheneinkauf'),
        ('74.00', haushalt, 'Drogerie'),
        ('68.50', sonstiges, 'Restaurant'),
    ]:
        Transaction.objects.create(
            account=account, category=category, amount=amount, description=description, datum=heute, created_by=me
        )

    start, _ = month_bounds()
    Transaction.objects.create(
        account=account, category=fixkosten, amount='999.00', datum=start - timedelta(days=1), description='Vormonat'
    )
    deleted = Transaction.objects.create(
        account=account, category=haushalt, amount='500.00', datum=heute, description='Gelöscht'
    )
    deleted.soft_delete()

    other_household = Household.objects.create(name='Fremder Haushalt')
    other_account = Account.objects.create(household=other_household, name='Fremdkonto')
    Transaction.objects.create(
        account=other_account,
        category=Category.objects.get(household=other_household, name='Haushalt'),
        amount='4000.00',
        datum=heute,
        description='Fremd',
    )

    client_me = APIClient()
    client_me.force_authenticate(user=me)
    client_other = APIClient()
    client_other.force_authenticate(user=other)
    return {
        'household': household,
        'account': account,
        'categories': {'Fixkosten': fixkosten, 'Haushalt': haushalt, 'Sonstiges': sonstiges},
        'me': client_me,
        'other': client_other,
    }


def _categories(response):
    return {c['name']: Decimal(c['amount']) for c in response.data['categories']}


# Kategorie "ausgegeben" (Übersicht) -------------------------------------------


def test_category_spent_is_transactions_plus_assigned_active_deductions(setup):
    response = setup['me'].get('/api/v1/finanzen/uebersicht/')

    assert response.status_code == 200
    spent = _categories(response)
    assert spent['Fixkosten'] == Decimal('965.00')  # 0 Transaktionen + Miete 900 + Versicherung 65 (Pausiertes zählt nicht)
    assert spent['Haushalt'] == Decimal('260.00')  # 186 + 74 (gelöschte 500 und fremde 4000 zählen nicht)
    assert spent['Sonstiges'] == Decimal('68.50')


# Budget-Kopfzeile (aus den Kategorien darunter berechnet) ----------------------


def test_budget_head_is_computed_from_the_categories_below(setup):
    response = setup['me'].get('/api/v1/finanzen/uebersicht/')
    budget = response.data['budget']

    assert set(budget) == {'ausgegeben', 'ziel', 'uebrig', 'prozent'}  # kein "planned"/"total"/"verplant" mehr
    # ausgegeben = SUMME der Kategorie-Beträge (965 + 260 + 68,50), nicht eine freistehende Zahl
    assert Decimal(budget['ausgegeben']) == sum(_categories(response).values()) == Decimal('1293.50')
    # ziel = SUMME der monthly_goal-Werte, wo gesetzt: 1000 + 300 (Sonstiges hat keins)
    assert Decimal(budget['ziel']) == Decimal('1300.00')
    assert Decimal(budget['uebrig']) == Decimal('6.50')  # 1300 − 1293,50
    assert budget['prozent'] == 100  # 1293,50 / 1300 = 99,5 % -> gerundet 100


def test_budget_head_follows_the_categories_when_a_transaction_is_added(setup):
    before = setup['me'].get('/api/v1/finanzen/uebersicht/').data['budget']

    setup['me'].post(
        '/api/v1/finanzen/transaktionen/',
        {
            'amount': '50.00',
            'description': 'Kopf-Test',
            'category_id': setup['categories']['Haushalt'].id,
            'datum': timezone.localdate().isoformat(),
        },
        format='json',
    )
    after = setup['me'].get('/api/v1/finanzen/uebersicht/')

    assert Decimal(after.data['budget']['ausgegeben']) - Decimal(before['ausgegeben']) == Decimal('50.00')
    assert Decimal(after.data['budget']['uebrig']) == Decimal(before['uebrig']) - Decimal('50.00')
    assert Decimal(after.data['budget']['ausgegeben']) == sum(_categories(after).values())


def test_budget_percent_is_zero_when_no_goal_is_set(setup):
    Category.objects.filter(household=setup['household']).update(monthly_goal=None)

    budget = setup['me'].get('/api/v1/finanzen/uebersicht/').data['budget']

    assert Decimal(budget['ziel']) == Decimal('0.00')
    assert budget['prozent'] == 0  # keine Division durch 0
    assert Decimal(budget['uebrig']) == Decimal('-1293.50')


def test_budget_percent_can_exceed_100_and_uebrig_goes_negative(setup):
    Category.objects.filter(pk=setup['categories']['Fixkosten'].pk).update(monthly_goal='500.00')  # Ziel 800, ausgegeben 1293,50

    budget = setup['me'].get('/api/v1/finanzen/uebersicht/').data['budget']

    assert Decimal(budget['ziel']) == Decimal('800.00')
    assert Decimal(budget['uebrig']) == Decimal('-493.50')
    assert budget['prozent'] == 162  # 161,69 -> gerundet


def test_uncategorised_items_are_in_verfuegbares_einkommen_but_not_in_the_budget_head(setup):
    # Ohne Kategorie taucht ein Betrag in keiner Kategorie auf — der Kopf
    # geht mit der Liste auf, das Verfügbare Einkommen zählt ihn trotzdem.
    RecurringDeduction.objects.create(household=setup['household'], name='Ohne Kategorie', amount='10.00')
    Transaction.objects.create(
        account=setup['account'], category=None, amount='20.00', datum=timezone.localdate(), description='Verwaist'
    )

    overview = setup['me'].get('/api/v1/finanzen/uebersicht/')
    analysen = setup['me'].get('/api/v1/finanzen/analysen/')

    assert Decimal(overview.data['budget']['ausgegeben']) == Decimal('1293.50')  # unverändert
    assert Decimal(analysen.data['verfuegbares_einkommen']) == Decimal('3606.50') - Decimal('10.00') - Decimal('20.00')


def test_overview_reports_has_transaction_independent_of_fixed_deductions(setup):
    assert setup['me'].get('/api/v1/finanzen/uebersicht/').data['has_transaction'] is True

    User = get_user_model()
    fresh = User.objects.create_user(username='fresh@example.com', password='irrelevant-for-test')
    fresh_household = Household.objects.create(name='Neu')
    HouseholdMembership.objects.create(user=fresh, household=fresh_household)
    RecurringDeduction.objects.create(household=fresh_household, name='Miete', amount='900.00')
    client = APIClient()
    client.force_authenticate(user=fresh)

    # Nur ein fester Abzug, keine Transaktion -> Onboarding-Schritt "Erste Ausgabe" bleibt offen.
    assert client.get('/api/v1/finanzen/uebersicht/').data['has_transaction'] is False


# Verfügbares Einkommen (Analysen) ---------------------------------------------


def test_verfuegbares_einkommen_subtracts_deductions_all_transactions_and_buffer(setup):
    response = setup['me'].get('/api/v1/finanzen/analysen/')

    assert response.status_code == 200
    assert Decimal(response.data['transactions_total']) == Decimal('328.50')
    # 5200 − 965 (aktive Abzüge) − 328,50 (alle Transaktionen des Monats) − 300 (Puffer)
    assert Decimal(response.data['verfuegbares_einkommen']) == Decimal('3606.50')


def test_deductions_are_never_counted_twice(setup):
    # Zusammenhang der beiden Tabs: Einkommen − Budget-Kopf("ausgegeben") − Puffer
    # (gilt, solange jeder Betrag eine Kategorie hat, siehe Test zu kategorielosen Beträgen).
    overview = setup['me'].get('/api/v1/finanzen/uebersicht/')
    analysen = setup['me'].get('/api/v1/finanzen/analysen/')

    assert Decimal(analysen.data['verfuegbares_einkommen']) == (
        Decimal('5200.00') - Decimal(overview.data['budget']['ausgegeben']) - Decimal('300.00')
    )


def test_verfuegbares_einkommen_can_go_negative(setup):
    setup['me'].patch('/api/v1/finanzen/analysen/puffer/', {'monthly_buffer': '9000.00'}, format='json')

    response = setup['me'].get('/api/v1/finanzen/analysen/')

    assert Decimal(response.data['verfuegbares_einkommen']) == Decimal('5200.00') - Decimal('965.00') - Decimal('328.50') - Decimal('9000.00')


# Synchronität: eine Schreiboperation verändert BEIDE Endpunkte ---------------


def test_adding_a_transaction_changes_category_amount_and_verfuegbares_einkommen_together(setup):
    before_overview = setup['me'].get('/api/v1/finanzen/uebersicht/')
    before_analysen = setup['me'].get('/api/v1/finanzen/analysen/')

    created = setup['me'].post(
        '/api/v1/finanzen/transaktionen/',
        {
            'amount': '30.00',
            'description': 'Wochenende',
            'category_id': setup['categories']['Sonstiges'].id,
            'datum': timezone.localdate().isoformat(),
        },
        format='json',
    )
    assert created.status_code == 201

    after_overview = setup['me'].get('/api/v1/finanzen/uebersicht/')
    after_analysen = setup['me'].get('/api/v1/finanzen/analysen/')

    assert _categories(after_overview)['Sonstiges'] - _categories(before_overview)['Sonstiges'] == Decimal('30.00')
    assert Decimal(before_analysen.data['verfuegbares_einkommen']) - Decimal(after_analysen.data['verfuegbares_einkommen']) == Decimal('30.00')


def test_editing_and_deleting_a_transaction_change_both_endpoints(setup):
    transaction = Transaction.objects.get(description='Restaurant')

    setup['me'].patch(f'/api/v1/finanzen/transaktionen/{transaction.id}/', {'amount': '100.00'}, format='json')
    analysen = setup['me'].get('/api/v1/finanzen/analysen/')
    assert Decimal(analysen.data['verfuegbares_einkommen']) == Decimal('3606.50') - Decimal('31.50')  # 68,50 → 100

    setup['me'].delete(f'/api/v1/finanzen/transaktionen/{transaction.id}/')
    overview = setup['me'].get('/api/v1/finanzen/uebersicht/')
    analysen = setup['me'].get('/api/v1/finanzen/analysen/')
    assert _categories(overview)['Sonstiges'] == Decimal('0.00')
    assert Decimal(analysen.data['verfuegbares_einkommen']) == Decimal('3606.50') + Decimal('68.50')


def test_changing_a_deduction_changes_category_amount_and_verfuegbares_einkommen(setup):
    miete = RecurringDeduction.objects.get(name='Miete')

    setup['me'].patch(f'/api/v1/finanzen/abzuege/{miete.id}/', {'active': False}, format='json')

    overview = setup['me'].get('/api/v1/finanzen/uebersicht/')
    analysen = setup['me'].get('/api/v1/finanzen/analysen/')
    assert _categories(overview)['Fixkosten'] == Decimal('65.00')
    assert Decimal(analysen.data['verfuegbares_einkommen']) == Decimal('3606.50') + Decimal('900.00')


def test_changing_own_income_and_buffer_change_verfuegbares_einkommen(setup):
    setup['me'].patch('/api/v1/finanzen/analysen/einkommen/', {'monthly_income': '3500.00'}, format='json')
    setup['me'].patch('/api/v1/finanzen/analysen/puffer/', {'monthly_buffer': '400.00'}, format='json')

    analysen = setup['me'].get('/api/v1/finanzen/analysen/')

    assert Decimal(analysen.data['household_total_income']) == Decimal('5700.00')
    assert Decimal(analysen.data['verfuegbares_einkommen']) == Decimal('3606.50') + Decimal('500.00') - Decimal('100.00')


# Monatsgrenzen -----------------------------------------------------------------


def test_transactions_dated_in_the_future_do_not_count_for_the_current_month(setup):
    _, end = month_bounds()
    Transaction.objects.create(
        account=setup['account'],
        category=setup['categories']['Sonstiges'],
        amount='777.00',
        datum=end,
        description='Nächster Monat',
    )

    analysen = setup['me'].get('/api/v1/finanzen/analysen/')

    assert Decimal(analysen.data['transactions_total']) == Decimal('328.50')


def test_month_bounds_roll_over_december():
    start, end = month_bounds(date(2026, 12, 15))

    assert (start.year, start.month, start.day) == (2026, 12, 1)
    assert (end.year, end.month, end.day) == (2027, 1, 1)


# Privates Einkommen -------------------------------------------------------------


_ISO_TIME = re.compile(r'^\d{4}-\d{2}-\d{2}[T ]')


def _mentions_amount(data, amount: str) -> bool:
    """Kommt der Betrag als Wert vor? IDs und Zeitstempel zählen nicht – „13:18:46.122000“ enthält zufällig „2200“."""
    if isinstance(data, dict):
        return any(not (key == 'id' or key.endswith('_id') or key.endswith('_at') or key.endswith('_by')
                        or key in ('account', 'category', 'household', 'user', 'owner'))
                   and _mentions_amount(value, amount) for key, value in data.items())
    if isinstance(data, list):
        return any(_mentions_amount(item, amount) for item in data)
    if isinstance(data, bool) or data is None:
        return False
    text = str(data)
    if _ISO_TIME.match(text):
        return False
    return re.search(rf'(?<![\d.]){amount}(?:\.\d+)?(?!\d)', text) is not None


def test_individual_income_never_appears_in_any_other_members_responses(setup):
    for path in (
        '/api/v1/finanzen/analysen/',
        '/api/v1/finanzen/uebersicht/',
        '/api/v1/finanzen/transaktionen/',
        '/api/v1/finanzen/kategorien/',
        '/api/v1/finanzen/abzuege/',
    ):
        response_me = setup['me'].get(path)
        response_other = setup['other'].get(path)

        assert not _mentions_amount(response_me.json(), '2200'), path  # Einkommen der anderen Person
        assert not _mentions_amount(response_other.json(), '3000'), path  # mein Einkommen, aus Sicht der anderen Person

    # Positiv-Gegenprobe: jede Person sieht das EIGENE Einkommen und die Summe.
    assert setup['me'].get('/api/v1/finanzen/analysen/').data['monthly_income'] == '3000.00'
    assert setup['other'].get('/api/v1/finanzen/analysen/').data['monthly_income'] == '2200.00'
    assert setup['other'].get('/api/v1/finanzen/analysen/').data['household_total_income'] == '5200.00'


# Solo-Haushalt ------------------------------------------------------------------


def test_solo_household_total_income_equals_own_income_and_overview_has_no_fairness():
    # Bei genau einem Mitglied fallen "mein Einkommen" und "Haushalts-
    # Gesamteinkommen" zusammen, das Verfügbare Einkommen ist direkt
    # nachrechenbar — und die Übersicht liefert KEIN fairness-Feld.
    User = get_user_model()
    user = User.objects.create_user(username='solo@example.com', password='irrelevant-for-test')
    household = Household.objects.create(name='Anna', monthly_buffer=Decimal('300.00'))
    HouseholdMembership.objects.create(user=user, household=household, monthly_income=Decimal('1800.00'))
    account = Account.objects.create(household=household, name='Haushaltskasse')
    fixkosten = Category.objects.get(household=household, name='Fixkosten')
    haushalt = Category.objects.get(household=household, name='Haushalt')
    RecurringDeduction.objects.create(household=household, name='Miete', amount='900.00', category=fixkosten)
    Transaction.objects.create(
        account=account, category=haushalt, amount='100.00', datum=timezone.localdate(), created_by=user
    )
    client = APIClient()
    client.force_authenticate(user=user)

    analysen = client.get('/api/v1/finanzen/analysen/')
    overview = client.get('/api/v1/finanzen/uebersicht/')

    assert analysen.data['monthly_income'] == analysen.data['household_total_income'] == '1800.00'
    assert analysen.data['verfuegbares_einkommen'] == '500.00'  # 1800 − 900 − 100 − 300
    assert overview.data['member_count'] == 1
    assert 'fairness' not in overview.data
