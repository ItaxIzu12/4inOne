"""Reisen › Budget & Finanzen (07.12.2026, docs/travel/TRAVEL_BUDGET_SYSTEM.md, TRAVEL_CURRENCY_RULES.md):
neue Kategorien, Erstattungen, Stornokosten, nachvollziehbare und eigene Kurse, keine Doppelzählung."""

from datetime import date, datetime, timedelta, timezone as dt_timezone
from decimal import Decimal

import pytest
from django.contrib.auth import get_user_model
from django.db import connection
from django.db.migrations.executor import MigrationExecutor
from django.utils import timezone
from rest_framework.test import APIClient

from core.models import ExchangeRate
from reisen.models import Trip, TripBooking, TripExpense, TripParticipant

BASE = '/api/v1/reisen/'


def user(name):
    return get_user_model().objects.create_user(username=name, email=f'{name}@example.com', password='test-secret-234')


def api(u):
    client = APIClient(raise_request_exception=False)
    client.force_authenticate(u)
    return client


def trip_for(owner, title='Lissabon', currency='EUR', *others):
    start = date.today() + timedelta(days=20)
    trip = Trip.objects.create(owner=owner, title=title, destination=title, start_date=start, end_date=start + timedelta(days=4),
                               currency=currency)
    TripParticipant.objects.create(trip=trip, user=owner, role=TripParticipant.Role.OWNER)
    for other in others:
        TripParticipant.objects.create(trip=trip, user=other, role=TripParticipant.Role.EDITOR)
    return trip


def rates(**values):
    for code, value in (values or {'JPY': '160', 'USD': '1.10'}).items():
        ExchangeRate.objects.create(currency=code, rate=Decimal(value), rate_date=timezone.localdate())


def expense(trip, u, **extra):
    return {'trip': trip.pk, 'title': 'Hotel Alfama', 'amount': '480', 'currency': trip.currency, 'date': str(trip.start_date),
            'paid_by': u.pk, **extra}


def post(client, data):
    return client.post(f'{BASE}expenses/', data, format='json')


def booking(trip, by, **extra):
    when = datetime.combine(trip.start_date, datetime.min.time(), tzinfo=dt_timezone.utc)
    values = {'kind': 'FLIGHT', 'title': 'TP 1234', 'start_date': trip.start_date, 'start_time': '08:00', 'starts_at': when, 'cost_amount': Decimal('320'),
              'cost_currency': 'EUR', 'created_by': by, 'status': 'BOOKED', 'from_place': 'DUS', 'to_place': 'LIS', **extra}
    return TripBooking.objects.create(trip=trip, **values)


def spent(client, trip) -> str:
    return client.get(f'{BASE}trips/{trip.pk}/').json()['budget_spent']


# ---------- Kategorien ----------


@pytest.mark.django_db
def test_flights_and_insurance_are_categories_for_plans_and_expenses():
    sophie = user('sophie')
    trip = trip_for(sophie)
    client = api(sophie)
    plan = client.post(f'{BASE}budget-categories/', {'trip': trip.pk, 'category': 'FLUEGE', 'planned_amount': '400'}, format='json')
    assert plan.status_code == 201, plan.json()
    ins = post(client, expense(trip, sophie, title='Reiseversicherung', amount='39.90', category='VERSICHERUNG'))
    assert ins.status_code == 201 and ins.json()['category'] == 'VERSICHERUNG'


# ---------- Erstattungen ----------


@pytest.mark.django_db
def test_refund_takes_currency_category_payer_and_people_of_its_expense_and_counts_negative():
    sophie, max_ = user('sophie'), user('max')
    trip = trip_for(sophie, 'Lissabon', 'EUR', max_)
    client = api(sophie)
    hotel = post(client, expense(trip, sophie, category='UNTERKUNFT', shared_with=[sophie.pk, max_.pk])).json()
    refund = post(client, {'trip': trip.pk, 'title': 'Hotel: Teilerstattung', 'amount': '80', 'date': str(trip.start_date),
                           'kind': 'REFUND', 'refund_of': hotel['id'], 'category': 'ESSEN'})
    assert refund.status_code == 201, refund.json()
    data = refund.json()
    assert (data['currency'], data['category'], data['paid_by']) == ('EUR', 'UNTERKUNFT', sophie.pk)
    assert sorted(data['shared_with']) == sorted([sophie.pk, max_.pk])
    assert data['refunded'] is None
    assert client.get(f'{BASE}expenses/{hotel["id"]}/').json()['refunded'] == '80.00'
    assert spent(client, trip) == '400.00'  # 480 − 80, nie 560
    summary = client.get(f'{BASE}trips/{trip.pk}/summary/').json()
    assert summary['budget_spent'] == '400.00'


@pytest.mark.django_db
def test_refunds_never_exceed_what_was_paid_and_the_expense_never_drops_below_them():
    sophie = user('sophie')
    trip = trip_for(sophie)
    client = api(sophie)
    hotel = post(client, expense(trip, sophie)).json()
    first = post(client, {'trip': trip.pk, 'title': 'Erstattung 1', 'amount': '300', 'date': str(trip.start_date), 'kind': 'REFUND',
                          'refund_of': hotel['id']})
    assert first.status_code == 201
    too_much = post(client, {'trip': trip.pk, 'title': 'Erstattung 2', 'amount': '200', 'date': str(trip.start_date),
                             'kind': 'REFUND', 'refund_of': hotel['id']})
    assert too_much.status_code == 400 and 'höchstens noch 180,00 EUR' in too_much.json()['amount'][0]
    # Die eigene Erstattung darf geändert werden, ohne sich selbst mitzuzählen
    assert client.patch(f'{BASE}expenses/{first.json()["id"]}/', {'amount': '480'}, format='json').status_code == 200
    lower = client.patch(f'{BASE}expenses/{hotel["id"]}/', {'amount': '400'}, format='json')
    assert lower.status_code == 400 and 'Erstattungen über 480,00 EUR' in lower.json()['amount'][0]
    turn = client.patch(f'{BASE}expenses/{hotel["id"]}/', {'kind': 'REFUND'}, format='json')
    assert turn.status_code == 400 and 'bleibt eine Ausgabe' in turn.json()['kind'][0]


@pytest.mark.django_db
def test_refund_rules_currency_other_trip_source_and_refund_of_refund():
    sophie = user('sophie')
    trip, other = trip_for(sophie), trip_for(sophie, 'Porto')
    client = api(sophie)
    hotel = post(client, expense(trip, sophie)).json()
    elsewhere = post(client, expense(other, sophie)).json()
    base = {'trip': trip.pk, 'title': 'Erstattung', 'amount': '10', 'date': str(trip.start_date), 'kind': 'REFUND'}
    assert 'Währung der Ausgabe' in post(client, {**base, 'refund_of': hotel['id'], 'currency': 'USD'}).json()['currency'][0]
    assert post(client, {**base, 'refund_of': elsewhere['id']}).json()['refund_of'] == ['Ausgabe nicht gefunden.']
    refund = post(client, {**base, 'refund_of': hotel['id']}).json()
    assert 'refund_of' in post(client, {**base, 'refund_of': refund['id']}).json()
    assert 'refund_of' in post(client, {**base, 'kind': 'EXPENSE', 'refund_of': hotel['id']}).json()
    flight = booking(trip, sophie)
    assert 'kind' in post(client, {**base, 'booking': flight.pk}).json()
    # Erstattung ohne Bezug (z. B. Kaution zurück) bleibt möglich
    assert post(client, {**base, 'title': 'Kaution zurück'}).status_code == 201


@pytest.mark.django_db
def test_refund_lowers_what_the_receiver_paid_and_everyones_share():
    sophie, max_ = user('sophie'), user('max')
    trip = trip_for(sophie, 'Lissabon', 'EUR', max_)
    client = api(sophie)
    hotel = post(client, expense(trip, sophie, amount='400', shared_with=[sophie.pk, max_.pk])).json()
    post(client, {'trip': trip.pk, 'title': 'Erstattung', 'amount': '100', 'date': str(trip.start_date), 'kind': 'REFUND',
                  'refund_of': hotel['id']})
    data = client.get(f'{BASE}trips/{trip.pk}/balances/').json()
    rows = {row['user']: row for row in data['people']}
    assert (rows[sophie.pk]['paid'], rows[sophie.pk]['share'], rows[max_.pk]['share']) == ('300.00', '150.00', '150.00')
    assert data['transfers'] == [{'from_user': max_.pk, 'from_name': 'max', 'to_user': sophie.pk, 'to_name': 'sophie', 'amount': '150.00'}]


# ---------- Stornokosten ----------


@pytest.mark.django_db
def test_cancelled_booking_becomes_a_source_only_with_a_cancellation_fee():
    sophie = user('sophie')
    trip = trip_for(sophie)
    client = api(sophie)
    flight = booking(trip, sophie, status='CANCELLED')
    refused = post(client, expense(trip, sophie, title='Storno TP 1234', amount='50', booking=flight.pk))
    assert refused.status_code == 400 and refused.json()['booking'] == ['Die Buchung ist storniert.']
    fee = client.patch(f'{BASE}bookings/{flight.pk}/', {'cancellation_fee': '50'}, format='json')
    assert fee.status_code == 200, fee.json()
    assert fee.json()['cancellation_fee'] == '50.00'
    ok = post(client, expense(trip, sophie, title='Storno TP 1234', amount='50', category='FLUEGE', booking=flight.pk))
    assert ok.status_code == 201, ok.json()
    again = post(client, expense(trip, sophie, title='Storno', amount='50', booking=flight.pk))
    assert again.status_code == 400 and 'schon als Ausgabe' in again.json()['booking'][0]


@pytest.mark.django_db
def test_cancellation_fee_must_be_positive_and_falls_back_to_the_trip_currency():
    sophie = user('sophie')
    trip = trip_for(sophie, 'Tokio', 'JPY')
    client = api(sophie)
    flight = booking(trip, sophie, cost_amount=None, cost_currency='', status='CANCELLED')
    zero = client.patch(f'{BASE}bookings/{flight.pk}/', {'cancellation_fee': '0'}, format='json')
    assert zero.status_code == 400 and 'cancellation_fee' in zero.json()
    ok = client.patch(f'{BASE}bookings/{flight.pk}/', {'cancellation_fee': '5000'}, format='json')
    assert ok.status_code == 200 and (ok.json()['cancellation_fee'], ok.json()['cost_currency']) == ('5000.00', 'JPY')


# ---------- Kurse: nachvollziehbar, eigener Kurs ----------


@pytest.mark.django_db
def test_rate_source_and_date_are_recorded_same_currency_and_ecb():
    sophie = user('sophie')
    rates()
    trip = trip_for(sophie)
    client = api(sophie)
    same = post(client, expense(trip, sophie)).json()
    assert (same['trip_rate_source'], same['trip_rate_date'], same['amount_trip']) == ('SAME', None, '480.00')
    yen = post(client, expense(trip, sophie, title='Ramen', amount='1600', currency='JPY')).json()
    assert (yen['trip_rate_source'], yen['trip_rate_date'], yen['amount_trip']) == ('ECB', timezone.localdate().isoformat(), '10.00')


@pytest.mark.django_db
def test_manual_rate_without_any_external_source_and_its_lifecycle():
    sophie = user('sophie')
    trip = trip_for(sophie)  # EUR, keine EZB-Kurse in der Datenbank
    client = api(sophie)
    unknown = post(client, expense(trip, sophie, title='Ramen', amount='1600', currency='JPY')).json()
    assert (unknown['amount_trip'], unknown['trip_rate_source']) == (None, '')
    assert spent(client, trip) == '0.00'  # nie 1600 Yen als Euro addiert
    manual = client.patch(f'{BASE}expenses/{unknown["id"]}/', {'manual_rate': '0.0062'}, format='json').json()
    assert (manual['amount_trip'], manual['rate_to_trip'], manual['trip_rate_source']) == ('9.92', '0.0062000000', 'MANUAL')
    assert manual['trip_rate_date'] == timezone.localdate().isoformat()
    # Heimatwährung = Reisewährung (EUR): derselbe Wert als Vergleichswert, nicht ein zweiter zum Referenzkurs
    assert (manual['home_currency'], manual['amount_home']) == ('EUR', '9.92')
    assert 'manual_rate' not in manual
    # Nur der Betrag ändert sich: gleicher eigener Kurs
    assert client.patch(f'{BASE}expenses/{unknown["id"]}/', {'amount': '3200'}, format='json').json()['amount_trip'] == '19.84'
    # Eigener Kurs zurückgenommen, EZB verfügbar: wieder Referenzkurs
    rates()
    back = client.patch(f'{BASE}expenses/{unknown["id"]}/', {'manual_rate': None}, format='json').json()
    assert (back['amount_trip'], back['trip_rate_source']) == ('20.00', 'ECB')


@pytest.mark.django_db
def test_manual_rate_rules_same_currency_new_currency_and_trip_currency_change():
    sophie = user('sophie')
    rates()
    trip = trip_for(sophie)
    client = api(sophie)
    same = post(client, expense(trip, sophie, manual_rate='1.5'))
    assert same.status_code == 400 and same.json()['manual_rate'] == ['In der Reisewährung braucht es keinen Kurs.']
    assert post(client, expense(trip, sophie, currency='JPY', manual_rate='0')).status_code == 400
    yen = post(client, expense(trip, sophie, title='Ramen', amount='1600', currency='JPY', manual_rate='0.007')).json()
    assert (yen['amount_trip'], yen['trip_rate_source']) == ('11.20', 'MANUAL')
    # Neue Währung ohne neuen Kurs: der eigene Kurs galt nur für Yen
    usd = client.patch(f'{BASE}expenses/{yen["id"]}/', {'currency': 'USD', 'amount': '11'}, format='json').json()
    assert (usd['amount_trip'], usd['trip_rate_source']) == ('10.00', 'ECB')
    again = client.patch(f'{BASE}expenses/{yen["id"]}/', {'manual_rate': '0.9'}, format='json').json()
    assert again['trip_rate_source'] == 'MANUAL'
    # Reisewährung wechselt: ein eigener Kurs gilt der alten Reisewährung nicht mehr
    assert client.patch(f'{BASE}trips/{trip.pk}/', {'currency': 'JPY'}, format='json').status_code == 200
    after = TripExpense.objects.get(pk=yen['id'])
    assert after.trip_rate_source == 'ECB' and after.amount_trip == Decimal('1600.00')


# ---------- Migration 0031 ----------

BEFORE = [('reisen', '0030_budget_sources')]
AFTER = [('reisen', '0031_budget_finance')]


@pytest.mark.django_db(transaction=True)
def test_migration_fills_rate_source_from_existing_data_without_recomputing():
    executor = MigrationExecutor(connection)
    executor.migrate(BEFORE)
    old = executor.loader.project_state(BEFORE).apps
    owner = old.get_model('auth', 'User').objects.create(username='alt')
    trip = old.get_model('reisen', 'Trip')._base_manager.create(owner=owner, title='Rom', destination='Rom', start_date='2027-05-01',
                                                                end_date='2027-05-05', currency='EUR')
    Expense = old.get_model('reisen', 'TripExpense')
    same = Expense.objects.create(trip=trip, title='Zug', amount=Decimal('140'), currency='EUR', date='2027-05-01', amount_trip=Decimal('140'),
                                  rate_to_trip=1)
    ecb = Expense.objects.create(trip=trip, title='Ramen', amount=Decimal('1600'), currency='JPY', date='2027-05-01',
                                 amount_trip=Decimal('9.50'), rate_to_trip=Decimal('0.0059375'), rate_date='2027-04-28')
    none = Expense.objects.create(trip=trip, title='Taxi', amount=Decimal('20'), currency='USD', date='2027-05-01')
    executor = MigrationExecutor(connection)
    executor.migrate(AFTER)
    new = executor.loader.project_state(AFTER).apps.get_model('reisen', 'TripExpense')
    assert (new.objects.get(pk=same.pk).trip_rate_source, new.objects.get(pk=same.pk).kind) == ('SAME', 'EXPENSE')
    e = new.objects.get(pk=ecb.pk)
    assert (e.trip_rate_source, str(e.trip_rate_date), e.amount_trip) == ('ECB', '2027-04-28', Decimal('9.50'))
    assert new.objects.get(pk=none.pk).trip_rate_source == ''
    executor = MigrationExecutor(connection)
    executor.migrate(executor.loader.graph.leaf_nodes())
