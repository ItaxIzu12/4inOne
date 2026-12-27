"""Funktions- und Regressionstest Reisen (27.12.2026, docs/travel/TRAVEL_TEST_STRATEGY.md § 3): Lücken, die beim Abgleich
der Anforderungen mit den vorhandenen Tests offen waren. Nur synthetische Daten.

Datumsgrenze und Jahreswechsel bei Flügen, Reisezeiträume am Schalttag, Fortschritt der Packliste, eine Summe über
Übersicht, Liste und Ausgleich, Statuswechsel als Matrix über die API und keine Nebenwirkung auf Finanzen, Haushalt
und Planner."""

from datetime import date, datetime, timedelta, timezone as dt_timezone
from decimal import Decimal

import pytest

from connections.models import Connection
from finanzen.models import Transaction
from haushalt.models import ShoppingItem, Task as HouseholdTask
from organisation.models import PersonalTask
from reisen.models import Trip, TripExpense
from reisen.test_flights import BASE, _bcbp, api, flight, people, trip_for, user  # noqa: F401 – Fixture people

pytestmark = pytest.mark.django_db
UTC = dt_timezone.utc


def utc(value):
    return datetime.fromisoformat(value).astimezone(UTC).strftime('%Y-%m-%dT%H:%M')


# ------------------------------------------------------------------ Flüge: Datumsgrenze, Jahreswechsel
@pytest.mark.parametrize('start,start_time,start_tz,end,end_time,end_tz,minutes', [
    # Auckland → Honolulu über die Datumsgrenze: Ankunft am Vortag
    (date(2027, 7, 10), '23:55', 'Pacific/Auckland', date(2027, 7, 10), '10:40', 'Pacific/Honolulu', 525),
    # Honolulu → Auckland: zwei Kalendertage weiter
    (date(2027, 7, 10), '23:30', 'Pacific/Honolulu', date(2027, 7, 12), '06:30', 'Pacific/Auckland', 540),
    # Silvester: Frankfurt → Tokio landet im neuen Jahr
    (date(2027, 12, 31), '20:00', 'Europe/Berlin', date(2028, 1, 1), '16:00', 'Asia/Tokyo', 720),
    # Halbstündige Zone: Dubai → Delhi
    (date(2027, 3, 1), '10:00', 'Asia/Dubai', date(2027, 3, 1), '14:45', 'Asia/Kolkata', 195),
])
def test_flights_across_the_date_line_new_year_and_half_hour_zones(people, start, start_time, start_tz, end, end_time, end_tz, minutes):
    trip = trip_for(people['sophie'], start=start - timedelta(days=1))
    res = api(people['sophie']).post(f'{BASE}bookings/', flight(
        trip, from_place='Start', to_place='Ziel', start_date=str(start), start_time=start_time, start_tz=start_tz,
        end_date=str(end), end_time=end_time, end_tz=end_tz), format='json')
    assert res.status_code == 201, res.json()
    f = res.json()
    assert f['duration_minutes'] == minutes
    assert (f['start_date'], f['start_time'][:5], f['end_date'], f['end_time'][:5]) == (str(start), start_time, str(end), end_time)


def test_arrival_on_the_previous_calendar_day_is_possible_only_across_the_date_line(people):
    trip = trip_for(people['sophie'], start=date(2027, 7, 8))
    client = api(people['sophie'])
    across = client.post(f'{BASE}bookings/', flight(trip, from_place='A', to_place='B', start_date='2027-07-10', start_time='08:00',
                         start_tz='Pacific/Auckland', end_date='2027-07-09', end_time='18:45', end_tz='Pacific/Honolulu'), format='json')
    assert across.status_code == 201, across.json()
    assert across.json()['duration_minutes'] == 525
    same_zone = client.post(f'{BASE}bookings/', flight(trip, from_place='A', to_place='B', start_date='2027-07-10', start_time='08:00',
                            start_tz='Europe/Berlin', end_date='2027-07-09', end_time='18:45', end_tz='Europe/Berlin'), format='json')
    assert same_zone.status_code == 400
    # ohne Uhrzeiten lässt sich die Datumsgrenze nicht belegen; andere Buchungsarten bleiben streng
    untimed = client.post(f'{BASE}bookings/', flight(trip, start_date='2027-07-10', end_date='2027-07-09', end_time=None), format='json')
    assert untimed.status_code == 400 and 'Datumsgrenze' in untimed.json()['end_date'][0]
    stay = client.post(f'{BASE}bookings/', {'trip': trip.pk, 'kind': 'STAY', 'title': 'Hotel', 'start_date': '2027-07-10',
                                            'end_date': '2027-07-09'}, format='json')
    assert stay.status_code == 400 and 'end_date' in stay.json()


# ------------------------------------------------------------------ Reisezeiträume
def test_trip_over_leap_day_and_new_year_keeps_every_day(people):
    client = api(people['sophie'])
    for start, end in (('2028-02-28', '2028-03-01'), ('2027-12-30', '2028-01-02'), ('2028-02-29', '2028-02-29')):
        trip = client.post(f'{BASE}trips/', {'title': 'Zeitraum', 'destination': 'Rom', 'start_date': start, 'end_date': end}, format='json')
        assert trip.status_code == 201, trip.json()
        assert (trip.json()['start_date'], trip.json()['end_date']) == (start, end)
    assert client.post(f'{BASE}trips/', {'title': 'Kein Schaltjahr', 'destination': 'Rom', 'start_date': '2027-02-29',
                                         'end_date': '2027-03-02'}, format='json').status_code == 400


# ------------------------------------------------------------------ Status über die API
@pytest.mark.parametrize('offset,old,new,ok', [
    (10, 'PLANNED', 'CONFIRMED', True), (10, 'CONFIRMED', 'PLANNED', True), (10, 'PLANNED', 'CANCELLED', True),
    (10, 'PLANNED', 'DONE', False), (-1, 'PLANNED', 'DONE', True), (10, 'CANCELLED', 'PLANNED', True),
    (-30, 'CANCELLED', 'PLANNED', False), (-30, 'DONE', 'CANCELLED', False), (10, 'PLANNED', 'DRAFT', False),
])
def test_status_changes_via_api_follow_the_rules_and_refusals_change_nothing(people, offset, old, new, ok):
    trip = trip_for(people['sophie'], start=date.today() + timedelta(days=offset))
    Trip.objects.filter(pk=trip.pk).update(status=old)
    res = api(people['sophie']).patch(f'{BASE}trips/{trip.pk}/', {'status': new}, format='json')
    trip.refresh_from_db()
    assert (res.status_code, trip.status) == ((200, new) if ok else (400, old)), res.json()


# ------------------------------------------------------------------ Packliste: Fortschritt
def test_checklist_progress_follows_every_change(people):
    trip = trip_for(people['sophie'])
    client = api(people['sophie'])

    def progress():
        data = client.get(f'{BASE}trips/{trip.pk}/').json()
        return data['packing_packed'], data['packing_total']

    assert progress() == (0, 0)
    ids = [client.post(f'{BASE}packing-items/', {'trip': trip.pk, 'title': t}, format='json').json()['id'] for t in ('Pass', 'Ladekabel', 'Buch')]
    assert progress() == (0, 3)
    for pk in ids[:2]:
        client.patch(f'{BASE}packing-items/{pk}/', {'is_packed': True}, format='json')
    assert progress() == (2, 3)
    client.patch(f'{BASE}packing-items/{ids[0]}/', {'is_packed': False}, format='json')
    client.delete(f'{BASE}packing-items/{ids[2]}/')
    assert progress() == (1, 2)


# ------------------------------------------------------------------ Budget: überall dieselbe Summe
def test_budget_total_is_the_same_in_overview_list_and_expenses(people):
    """Drittelbeträge, Erstattung und eigener Kurs: Kopfzahl, Reiseliste und Einzelwerte widersprechen sich nie."""
    trip = trip_for(people['sophie'], currency='EUR', budget_amount=Decimal('500.00'))
    client = api(people['sophie'])
    day = str(trip.start_date)
    hotel = client.post(f'{BASE}expenses/', {'trip': trip.pk, 'title': 'Hotel', 'amount': '100.01', 'currency': 'EUR', 'date': day}, format='json')
    assert hotel.status_code == 201, hotel.json()
    assert client.post(f'{BASE}expenses/', {'trip': trip.pk, 'title': 'Nacht zurück', 'amount': '33.34', 'currency': 'EUR', 'date': day,
                                            'kind': 'REFUND', 'refund_of': hotel.json()['id']}, format='json').status_code == 201
    assert client.post(f'{BASE}expenses/', {'trip': trip.pk, 'title': 'Markt', 'amount': '0.05', 'currency': 'EUR', 'date': day}, format='json').status_code == 201
    expected = Decimal('66.72')
    detail = Decimal(client.get(f'{BASE}trips/{trip.pk}/').json()['budget_spent'])
    listed = Decimal(next(t for t in client.get(f'{BASE}trips/').json() if t['id'] == trip.pk)['budget_spent'])
    summary = client.get(f'{BASE}trips/{trip.pk}/summary/').json()
    assert detail == listed == expected
    assert Decimal(summary['budget_spent']) == expected


# ------------------------------------------------------------------ Keine Nebenwirkung auf andere Bereiche
def test_a_full_trip_lifecycle_never_writes_into_other_areas_by_itself(people):
    """Buchen, bezahlen, absagen und löschen: Ohne ausdrücklichen Klick entsteht nichts in Finanzen, Haushalt, Planner."""
    sophie = people['sophie']
    trip = trip_for(sophie)
    client = api(sophie)
    assert client.post(f'{BASE}bookings/', flight(trip, cost_amount='420.00', cost_currency='EUR'), format='json').status_code == 201
    assert client.post(f'{BASE}expenses/', {'trip': trip.pk, 'title': 'Flug', 'amount': '420.00', 'currency': 'EUR',
                                            'date': str(date.today())}, format='json').status_code == 201
    assert client.post(f'{BASE}packing-items/', {'trip': trip.pk, 'title': 'Sonnencreme', 'to_buy': True}, format='json').status_code == 201
    assert client.patch(f'{BASE}trips/{trip.pk}/', {'status': 'CANCELLED'}, format='json').status_code == 200
    assert client.delete(f'{BASE}trips/{trip.pk}/').status_code == 204
    assert not TripExpense.objects.exists()
    for model in (Transaction, HouseholdTask, ShoppingItem, PersonalTask, Connection):
        assert not model.objects.exists(), model.__name__
