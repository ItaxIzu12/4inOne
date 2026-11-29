"""Finance V1 ↔ Reisen, Haushalt, Organisation über die Connection Engine (29.11.2026).

Bereichsübergreifende Integrationstests zu docs/CONNECTION_ENGINE.md § „Finance V1“: jede Verbindung ist freiwillig,
jeder Datensatz hat genau eine Quelle (Transaktionen und Regeln in Finanzen, Reisen in Reisen, Geräte/Verträge im
Haushaltsordner), abgeleitete Einträge erzeugen nie selbst Datensätze (keine Zyklen), Löschen hinterlässt keine Waisen,
nichts zählt doppelt — und alles gilt nur für das eigene Konto."""

from datetime import timedelta
from decimal import Decimal

import pytest
from django.contrib.auth import get_user_model
from django.utils import timezone
from rest_framework.test import APIClient

from connections.models import AutoKind, AutoLink, Connection
from connections.services import find_orphans
from core.models import Household, HouseholdMembership
from finanzen.models import PaymentRule, Transaction
from haushalt.models import FolderEntry
from reisen.models import Trip, TripParticipant

pytestmark = pytest.mark.django_db

CONNECTIONS = '/api/v1/connections/'
AUTO = '/api/v1/connections/auto/'
SUMMARY = '/api/v1/finanzen/private/summary/'
TX = '/api/v1/finanzen/private/transactions/'
RULES = '/api/v1/finanzen/private/rules/'


def _user(name):
    return get_user_model().objects.create_user(username=f'{name}@example.com', email=f'{name}@example.com',
                                                password='irrelevant-1A', first_name=name.capitalize())


def _client(user):
    client = APIClient()
    client.force_authenticate(user)
    return client


@pytest.fixture
def w():
    anna, ben, dora = _user('anna'), _user('ben'), _user('dora')
    home = Household.objects.create(name='Zuhause')
    HouseholdMembership.objects.create(user=anna, household=home, role=HouseholdMembership.Role.ADMIN)
    HouseholdMembership.objects.create(user=ben, household=home)
    return {'anna': anna, 'ben': ben, 'dora': dora, 'home': home}


def _link(user, type_a, id_a, type_b, id_b):
    return _client(user).post(CONNECTIONS, {'source_type': type_a, 'source_id': id_a, 'target_type': type_b, 'target_id': id_b},
                              format='json')


def _tx(owner, amount, kind='EXPENSE', day=None, text='Reisekosten'):
    return Transaction.objects.create(owner=owner, created_by=owner, type=kind, amount=Decimal(amount),
                                      datum=day or timezone.localdate(), description=text)


def _trip_planned(user, day):
    data = _client(user).get(SUMMARY, {'month': day.strftime('%Y-%m')}).data
    return [i for i in data['planned_items'] if i['kind'] == 'TRIP']


def _calendar(user, start, end):
    r = _client(user).get(f'{AUTO}calendar/', {'start': start.isoformat(), 'end': end.isoformat()})
    assert r.status_code == 200, r.data
    return r.data


def _next_month(day):
    return (day.replace(day=28) + timedelta(days=4)).replace(day=1)


# --------------------------------------------------------------------------- Finance ↔ Reisen


@pytest.fixture
def trip(w):
    start = _next_month(timezone.localdate()) + timedelta(days=9)
    trip = Trip.objects.create(owner=w['anna'], title='Lissabon', start_date=start, end_date=start + timedelta(days=4),
                               budget_amount=Decimal('900'))
    assert _client(w['anna']).post(AUTO, {'kind': 'TRIP_FINANCE', 'source_id': trip.pk}, format='json').status_code in (200, 201)
    return trip


def test_linked_trip_costs_reduce_the_planned_budget_and_refunds_give_it_back(w, trip):
    anna = w['anna']
    assert [p['amount'] for p in _trip_planned(anna, trip.start_date)] == ['900.00']
    flight = _tx(anna, '300', text='Flug TAP')
    r = _link(anna, 'TRIP', trip.pk, 'TRANSACTION', flight.pk)
    assert r.status_code == 201, r.data
    assert r.data['relation_type'] == 'FUNDED_BY'
    # Ausgabe ist Wirklichkeit — geplant bleibt nur der Rest (nie doppelt: 300 € gebucht + 600 € geplant = Budget)
    assert [p['amount'] for p in _trip_planned(anna, trip.start_date)] == ['600.00']
    refund = _tx(anna, '120', kind='REFUND', text='Erstattung Hotel')
    assert _link(anna, 'TRANSACTION', refund.pk, 'TRIP', trip.pk).status_code == 201  # Richtung egal, gespeichert kanonisch
    assert Connection.objects.filter(source_type='TRIP', target_type='TRANSACTION').count() == 2
    assert [p['amount'] for p in _trip_planned(anna, trip.start_date)] == ['720.00']
    # Budget aufgebraucht → nichts mehr geplant, nie negativ
    _link(anna, 'TRIP', trip.pk, 'TRANSACTION', _tx(anna, '900', text='Hotel').pk)
    assert _trip_planned(anna, trip.start_date) == []


def test_unlinking_or_deleting_a_transaction_gives_the_plan_back_without_touching_the_trip(w, trip):
    anna = w['anna']
    flight = _tx(anna, '300', text='Flug')
    link_id = _link(anna, 'TRIP', trip.pk, 'TRANSACTION', flight.pk).data['id']
    assert _client(anna).delete(f'{CONNECTIONS}{link_id}/').status_code == 204
    assert Transaction.objects.filter(pk=flight.pk).exists() and Trip.objects.filter(pk=trip.pk).exists()
    assert [p['amount'] for p in _trip_planned(anna, trip.start_date)] == ['900.00']

    _link(anna, 'TRIP', trip.pk, 'TRANSACTION', flight.pk)
    # Weich löschen: zählt nicht mehr, die Verbindung bleibt für „Wiederherstellen“ erhalten und ist keine Waise
    assert _client(anna).delete(f'{TX}{flight.pk}/').status_code == 204
    assert [p['amount'] for p in _trip_planned(anna, trip.start_date)] == ['900.00']
    assert _client(anna).get(CONNECTIONS, {'object_type': 'TRIP', 'object_id': trip.pk}).data == []
    assert find_orphans() == []
    assert _client(anna).post(f'{TX}{flight.pk}/wiederherstellen/').status_code == 200
    assert [p['amount'] for p in _trip_planned(anna, trip.start_date)] == ['600.00']
    # Endgültig gelöscht → Verbindung fällt mit (Signal), keine Waise
    Transaction.all_objects.filter(pk=flight.pk).delete()
    assert not Connection.objects.exists() and find_orphans() == []


def test_deleting_the_trip_removes_links_and_derived_plan_but_keeps_the_transaction(w, trip):
    anna = w['anna']
    flight = _tx(anna, '300')
    _link(anna, 'TRIP', trip.pk, 'TRANSACTION', flight.pk)
    trip.delete()
    assert not Connection.objects.exists()
    assert not AutoLink.objects.filter(kind=AutoKind.TRIP_FINANCE).exists()
    assert Transaction.objects.get(pk=flight.pk).amount == Decimal('300')


def test_linking_never_creates_or_copies_a_transaction(w, trip):
    anna = w['anna']
    flight = _tx(anna, '300')
    before = Transaction.all_objects.count()
    _link(anna, 'TRIP', trip.pk, 'TRANSACTION', flight.pk)
    _trip_planned(anna, trip.start_date)
    _calendar(anna, timezone.localdate(), timezone.localdate() + timedelta(days=90))
    assert Transaction.all_objects.count() == before


def test_a_trip_participant_cannot_link_someone_elses_transaction_and_viewers_cannot_link_at_all(w, trip):
    anna, ben, dora = w['anna'], w['ben'], w['dora']
    TripParticipant.objects.create(trip=trip, user=ben, role=TripParticipant.Role.EDITOR)
    TripParticipant.objects.create(trip=trip, user=dora, role=TripParticipant.Role.VIEWER)
    annas = _tx(anna, '50')
    assert _link(ben, 'TRIP', trip.pk, 'TRANSACTION', annas.pk).status_code == 404  # fremde Transaktion: unsichtbar
    bens = _tx(ben, '80', text='Bens Zug')
    assert _link(ben, 'TRIP', trip.pk, 'TRANSACTION', bens.pk).status_code == 201
    assert _link(dora, 'TRIP', trip.pk, 'TRANSACTION', _tx(dora, '10').pk).status_code in (403, 404)
    # Bens Ausgabe ist Bens Geld — Annas Reiseplanung in Finanzen bleibt unverändert (nur eigene Transaktionen zählen)
    assert [p['amount'] for p in _trip_planned(anna, trip.start_date)] == ['900.00']
    # Anna sieht Bens Transaktion nicht in der Verknüpfungsliste der Reise
    listed = _client(anna).get(CONNECTIONS, {'object_type': 'TRIP', 'object_id': trip.pk}).data
    assert all(row['other']['type'] != 'TRANSACTION' for row in listed)


def test_the_same_pair_cannot_be_linked_twice(w, trip):
    anna = w['anna']
    flight = _tx(anna, '300')
    assert _link(anna, 'TRIP', trip.pk, 'TRANSACTION', flight.pk).status_code == 201
    assert _link(anna, 'TRANSACTION', flight.pk, 'TRIP', trip.pk).status_code in (400, 409)
    assert [p['amount'] for p in _trip_planned(anna, trip.start_date)] == ['600.00']


# --------------------------------------------------------------------------- Finance ↔ Haushalt


def test_a_purchase_can_be_linked_to_a_household_device_by_members_only(w):
    anna, ben, dora = w['anna'], w['ben'], w['dora']
    device = FolderEntry.objects.create(household=w['home'], kind=FolderEntry.Kind.DEVICE, name='Waschmaschine')
    purchase = _tx(anna, '649', text='Waschmaschine Kauf')
    r = _link(anna, 'DEVICE', device.pk, 'TRANSACTION', purchase.pk)
    assert r.status_code == 201 and r.data['relation_type'] == 'FUNDED_BY'
    # Ben sieht das Gerät, aber nicht Annas Geld
    rows = _client(ben).get(CONNECTIONS, {'object_type': 'DEVICE', 'object_id': device.pk}).data
    assert all(row['other']['type'] != 'TRANSACTION' for row in rows)
    # Dora gehört nicht zum Haushalt
    assert _link(dora, 'DEVICE', device.pk, 'TRANSACTION', _tx(dora, '5').pk).status_code == 404
    device.delete()
    assert not Connection.objects.exists() and Transaction.objects.filter(pk=purchase.pk).exists()


def test_shopping_bookings_carry_their_origin():
    from finanzen.services import book_shopping_expense

    user = _user('eva')
    tx = book_shopping_expense(user, Decimal('23.40'), ['Milch', 'Brot'])
    assert tx.source == Transaction.Source.SHOPPING


# --------------------------------------------------------------------------- Finance ↔ Organisation


def test_payment_dates_appear_in_the_calendar_only_while_linked_and_never_book(w):
    anna, today = w['anna'], timezone.localdate()
    rule = PaymentRule.objects.create(owner=anna, title='Miete', amount=Decimal('800'), anchor_date=today + timedelta(days=5))
    window = (today, today + timedelta(days=40))
    assert not [i for i in _calendar(anna, *window) if i['kind'] == 'PAYMENT_CALENDAR']

    state = _client(anna).post(AUTO, {'kind': 'PAYMENT_CALENDAR', 'source_id': rule.pk}, format='json').data
    assert 'Zahlung: Miete' in state['preview'] and state['problem'] == ''
    items = [i for i in _calendar(anna, *window) if i['kind'] == 'PAYMENT_CALENDAR']
    assert items and items[0]['title'] == 'Zahlung: Miete' and items[0]['date'] == (today + timedelta(days=5)).isoformat()
    assert items[0]['source_type'] == 'PAYMENT_RULE' and items[0]['domain'] == 'finanzen'
    assert not Transaction.objects.filter(owner=anna).exists()  # Anzeige ist keine Buchung

    # Bestätigen geschieht in Finanzen — der Kalender zeigt danach „Bezahlt“, nichts doppelt
    day = (today + timedelta(days=5)).isoformat()
    assert _client(anna).post(f'{RULES}{rule.pk}/bestaetigen/', {'occurrence_date': day}, format='json').status_code in (200, 201)
    same_day = [i for i in _calendar(anna, *window) if i['kind'] == 'PAYMENT_CALENDAR' and i['date'] == day]
    assert [i['title'] for i in same_day] == ['Bezahlt: Miete']

    # Andere sehen nichts davon
    assert not [i for i in _calendar(w['ben'], *window) if i['kind'] == 'PAYMENT_CALENDAR']
    assert _client(w['ben']).post(AUTO, {'kind': 'PAYMENT_CALENDAR', 'source_id': rule.pk}, format='json').status_code == 404

    # Pausierte Regel: kein Hinweis mehr; gelöschte Regel: Verbindung fällt mit, Buchung bleibt
    rule.active = False
    rule.save()
    states = {s['kind']: s for s in _client(anna).get(AUTO, {'source_type': 'PAYMENT_RULE', 'source_id': rule.pk}).data}
    assert states['PAYMENT_CALENDAR']['problem'] == 'Die wiederkehrende Zahlung ist pausiert.'
    assert _client(anna).delete(f'{RULES}{rule.pk}/').status_code == 204
    assert not AutoLink.objects.filter(kind=AutoKind.PAYMENT_CALENDAR).exists()
    assert Transaction.objects.filter(owner=anna).count() == 1


def test_contract_end_appears_with_the_cancellation_reminder(w):
    anna, today = w['anna'], timezone.localdate()
    ends = today + timedelta(days=60)
    contract = FolderEntry.objects.create(household=w['home'], kind=FolderEntry.Kind.CONTRACT, name='Fitnessstudio',
                                          cost=Decimal('29'), billing_cycle='MONTHLY', start_date=today - timedelta(days=300),
                                          end_date=ends, auto_renewal=False, notice_period_days=30)
    assert _client(anna).post(AUTO, {'kind': 'CONTRACT_REMINDER', 'source_id': contract.pk}, format='json').status_code in (200, 201)
    titles = {i['key']: i['title'] for i in _calendar(anna, today, today + timedelta(days=90))}
    assert titles[f'contract-end:{contract.pk}'] == 'Vertragsende: Fitnessstudio'
    # Verlängert sich automatisch → kein Ende im Kalender
    contract.auto_renewal = True
    contract.save()
    assert f'contract-end:{contract.pk}' not in {i['key'] for i in _calendar(anna, today, today + timedelta(days=90))}
