"""Flight Management (05.12.2026, docs/travel/TRAVEL_FLIGHT_SYSTEM.md): Segmente und Abschnitte, Zeitzonen mit
Sommerzeit und Datumswechsel, Check-in-Status und -Quelle, Bearbeiten, Dubletten, Bordkarten-Zuordnung, Reisezuordnung."""

from datetime import date, datetime, time, timedelta, timezone as dt_timezone

import pytest

from reisen import timezones
from reisen.models import BoardingPass, TripBooking, TripParticipant
from reisen.test_flights import BASE, _bcbp, api, flight, people, trip_for, user  # noqa: F401 – Fixture people

pytestmark = pytest.mark.django_db
UTC = dt_timezone.utc


def utc(value: str) -> str:
    """API-Zeitpunkt → „YYYY-MM-DDTHH:MM“ in UTC (die API liefert ihn mit Versatz der Serverzone)."""
    return datetime.fromisoformat(value).astimezone(UTC).strftime('%Y-%m-%dT%H:%M')


def post(client, data, status=201):
    res = client.post(f'{BASE}bookings/', data, format='json')
    assert res.status_code == status, res.json()
    return res.json()


# ------------------------------------------------------------------ Zeitzonen (Hilfsfunktionen)
def test_classify_detects_gap_and_double_local_times():
    assert timezones.classify(date(2026, 3, 29), time(2, 30), 'Europe/Berlin') == 'gap'
    assert timezones.classify(date(2026, 10, 25), time(2, 30), 'Europe/Berlin') == 'ambiguous'
    assert timezones.classify(date(2026, 10, 25), time(3, 30), 'Europe/Berlin') == 'ok'
    assert timezones.classify(date(2026, 3, 8), time(2, 30), 'America/New_York') == 'gap'
    assert timezones.classify(date(2026, 8, 10), time(2, 30), 'Asia/Tokyo') == 'ok'  # Japan ohne Sommerzeit
    assert timezones.classify(date(2026, 10, 25), None, 'Europe/Berlin') == 'ok'
    first = timezones.to_instant(date(2026, 10, 25), time(2, 30), 'Europe/Berlin', 0)
    second = timezones.to_instant(date(2026, 10, 25), time(2, 30), 'Europe/Berlin', 1)
    assert second.astimezone(UTC) - first.astimezone(UTC) == timedelta(hours=1)
    assert timezones.offset_label(first) == 'UTC+02:00' and timezones.offset_label(second) == 'UTC+01:00'


# ------------------------------------------------------------------ Zeitzonen, Datumswechsel, Dauer
def test_long_haul_with_date_change_keeps_local_times_and_exact_duration(people):
    sophie = people['sophie']
    trip = trip_for(sophie, start=date(2027, 8, 10))
    f = post(api(sophie), flight(trip, start_time='13:25', end_date='2027-08-11', end_time='08:50'))
    assert (f['start_tz'], f['end_tz']) == ('Europe/Berlin', 'Asia/Tokyo')
    assert (f['start_time'][:5], f['end_time'][:5], f['end_date']) == ('13:25', '08:50', '2027-08-11')
    assert utc(f['starts_at']) == '2027-08-10T11:25' and utc(f['ends_at']) == '2027-08-10T23:50'
    assert f['duration_minutes'] == 745  # 12 h 25 min, nicht 19 h 25 min


def test_westbound_arrival_on_earlier_local_clock_is_valid(people):
    sophie = people['sophie']
    trip = trip_for(sophie, start=date(2027, 8, 10))
    # Ankunft (Ortszeit) früher als Abflug (Ortszeit) – aber später als Zeitpunkt
    f = post(api(sophie), flight(trip, from_place='FRA', to_place='JFK', start_time='10:30', end_date='2027-08-10', end_time='13:05'))
    assert f['duration_minutes'] == 515


def test_overnight_flight_across_dst_end_counts_real_minutes(people):
    sophie = people['sophie']
    trip = trip_for(sophie, start=date(2026, 10, 24))
    f = post(api(sophie), flight(trip, from_place='JFK', to_place='FRA', start_date='2026-10-24', start_time='22:00',
                                 end_date='2026-10-25', end_time='11:00'))
    # 22:00 EDT = 02:00 UTC, 11:00 MEZ (Winterzeit seit 03:00) = 10:00 UTC
    assert f['duration_minutes'] == 480


def test_arrival_before_departure_is_rejected(people):
    sophie = people['sophie']
    trip = trip_for(sophie, start=date(2027, 8, 10))
    res = post(api(sophie), flight(trip, start_time='13:25', end_date='2027-08-10', end_time='14:00'), 400)
    assert 'Ankunft liegt vor dem Abflug' in res['end_time'][0]


def test_nonexistent_local_time_is_rejected(people):
    sophie = people['sophie']
    trip = trip_for(sophie, start=date(2026, 3, 29))
    res = post(api(sophie), flight(trip, from_place='MUC', to_place='LIS', start_date='2026-03-29', start_time='02:30',
                                   end_date='2026-03-29', end_time='05:00'), 400)
    assert 'gibt es nicht' in res['start_time'][0]


def test_double_local_time_needs_an_explicit_choice(people):
    sophie = people['sophie']
    trip = trip_for(sophie, start=date(2026, 10, 25))
    client = api(sophie)
    base = flight(trip, from_place='MUC', to_place='LIS', start_date='2026-10-25', start_time='02:30', end_date='2026-10-25', end_time='05:00')
    res = post(client, base, 400)
    assert 'gibt es zweimal' in res['start_time'][0] and 'UTC+02:00' in res['start_time'][0] and res['start_fold'] == ['required']
    first = post(client, {**base, 'start_fold': False})
    assert utc(first['starts_at']) == '2026-10-25T00:30' and first['start_fold'] is False
    second = post(client, {**base, 'start_fold': True, 'flight_number': 'LH 1790'})
    assert utc(second['starts_at']) == '2026-10-25T01:30' and second['start_fold'] is True
    # Bearbeiten ohne Zeitänderung behält die Wahl
    edited = client.patch(f'{BASE}bookings/{second["id"]}/', {'seat': '12A'}, format='json').json()
    assert edited['start_fold'] is True and edited['starts_at'] == second['starts_at']
    # Andere Uhrzeit → eindeutig, Wahl zurückgesetzt
    edited = client.patch(f'{BASE}bookings/{second["id"]}/', {'start_time': '06:00', 'end_time': '08:30'}, format='json').json()
    assert edited['start_fold'] is False


# ------------------------------------------------------------------ Segmente, Abschnitt, Gepäck, Bearbeiten
def test_segments_with_leg_and_baggage_and_editing(people):
    sophie = people['sophie']
    trip = trip_for(sophie, start=date(2027, 8, 10))
    client = api(sophie)
    first = post(client, flight(trip, to_place='DOH', flight_number='QR 68', start_time='10:00', end_date='2027-08-10',
                                end_time='17:30', flight_leg='OUTBOUND', baggage='1 × 23 kg'))
    second = post(client, flight(trip, from_place='DOH', to_place='HND', flight_number='QR 806', start_time='19:45',
                                 end_date='2027-08-11', end_time='11:15', flight_leg='OUTBOUND'))
    back = post(client, flight(trip, from_place='HND', to_place='FRA', flight_number='LH 717', start_date='2027-08-19',
                               start_time='11:30', end_date='2027-08-19', end_time='17:20', flight_leg='RETURN'))
    assert (first['flight_leg'], first['baggage'], second['baggage']) == ('OUTBOUND', '1 × 23 kg', '')
    rows = client.get(f'{BASE}flights/').json()
    assert [(r['from_place'], r['to_place'], r['flight_leg']) for r in rows] == [
        ('FRA', 'DOH', 'OUTBOUND'), ('DOH', 'HND', 'OUTBOUND'), ('HND', 'FRA', 'RETURN')]
    edited = client.patch(f'{BASE}bookings/{back["id"]}/', {'gate': 'B12', 'terminal': '3', 'flight_leg': ''}, format='json')
    assert edited.status_code == 200 and edited.json()['flight_leg'] == '' and edited.json()['gate'] == 'B12'
    assert client.patch(f'{BASE}bookings/{back["id"]}/', {'flight_leg': 'TRANSIT'}, format='json').status_code == 400


def test_flight_fields_are_cleared_for_other_kinds(people):
    sophie = people['sophie']
    trip = trip_for(sophie)
    train = post(api(sophie), {'trip': trip.pk, 'kind': 'TRAIN', 'from_place': 'Berlin', 'to_place': 'Hamburg',
                               'start_date': str(trip.start_date), 'start_time': '08:00', 'flight_leg': 'OUTBOUND',
                               'baggage': '2 Koffer', 'checked_in': True})
    assert (train['flight_leg'], train['baggage'], train['checked_in_at'], train['checkin_source']) == ('', '', None, '')


# ------------------------------------------------------------------ Check-in
def test_checkin_source_is_explicit_and_never_guessed(people):
    sophie = people['sophie']
    trip = trip_for(sophie, start=date(2027, 8, 10))
    client = api(sophie)
    none = post(client, flight(trip))
    assert none['checkin_source'] == '' and none['checkin_opens_at'] is None
    own = post(client, flight(trip, flight_number='LH 718', checkin_opens_local='2027-08-09T13:25'))
    assert own['checkin_source'] == 'OWN'
    airline = post(client, flight(trip, flight_number='LH 720', checkin_opens_local='2027-08-08T13:25',
                                  checkin_closes_local='2027-08-10T12:25', checkin_source='AIRLINE'))
    assert airline['checkin_source'] == 'AIRLINE' and airline['checkin_closes_local'] == '2027-08-10T12:25'
    cleared = client.patch(f'{BASE}bookings/{airline["id"]}/', {'checkin_opens_local': None, 'checkin_closes_local': None}, format='json').json()
    assert cleared['checkin_source'] == '' and cleared['checkin_opens_at'] is None
    late = post(client, flight(trip, flight_number='LH 722', checkin_closes_local='2027-08-10T14:00'), 400)
    assert 'spätestens beim Abflug' in late['checkin_closes_local'][0]


def test_checked_in_is_set_by_server_and_survives_edits(people):
    sophie = people['sophie']
    trip = trip_for(sophie)
    client = api(sophie)
    f = post(client, flight(trip))
    assert f['checked_in_at'] is None
    done = client.patch(f'{BASE}bookings/{f["id"]}/', {'checked_in': True, 'checked_in_at': '2000-01-01T00:00:00Z'}, format='json').json()
    assert done['checked_in_at'] and not done['checked_in_at'].startswith('2000')
    again = client.patch(f'{BASE}bookings/{f["id"]}/', {'checked_in': True, 'seat': '35A'}, format='json').json()
    assert again['checked_in_at'] == done['checked_in_at']
    assert client.patch(f'{BASE}bookings/{f["id"]}/', {'checked_in': False}, format='json').json()['checked_in_at'] is None


def test_checkin_reminder_skips_flights_already_checked_in(people):
    from reisen import push_reminders

    sophie = people['sophie']
    trip = trip_for(sophie)
    now = datetime.now(UTC)
    opened = TripBooking.objects.create(trip=trip, kind='FLIGHT', from_place='FRA', to_place='HND', start_date=trip.start_date,
                                        starts_at=now + timedelta(days=1), checkin_opens_at=now - timedelta(minutes=5), created_by=sophie)
    done = TripBooking.objects.create(trip=trip, kind='FLIGHT', from_place='FRA', to_place='MUC', start_date=trip.start_date,
                                      starts_at=now + timedelta(days=1), checkin_opens_at=now - timedelta(minutes=5),
                                      checked_in_at=now, created_by=sophie)
    keys = {r.key for r in push_reminders.due_reminders(now)}
    assert any(f'checkin:{opened.pk}:' in k for k in keys) and not any(f'checkin:{done.pk}:' in k for k in keys)


# ------------------------------------------------------------------ Dubletten
def test_duplicate_check_normalises_flight_numbers(people):
    sophie = people['sophie']
    trip = trip_for(sophie)
    client = api(sophie)
    existing = post(client, flight(trip, flight_number='LH716'))
    found = client.get(f'{BASE}bookings/duplicates/', {'trip': trip.pk, 'kind': 'FLIGHT', 'start_date': str(trip.start_date),
                                                        'flight_number': 'lh 0716'}).json()
    assert [b['id'] for b in found] == [existing['id']]
    other = client.get(f'{BASE}bookings/duplicates/', {'trip': trip.pk, 'kind': 'FLIGHT', 'start_date': str(trip.start_date),
                                                        'flight_number': 'LH 717'}).json()
    assert other == []


# ------------------------------------------------------------------ Bordkarte nur zum richtigen Flug
def test_pass_with_other_flight_number_never_matches_by_route(people):
    sophie = people['sophie']
    trip = trip_for(sophie)
    client = api(sophie)
    post(client, flight(trip, flight_number='NH 204'))  # gleiche Strecke FRA–HND, anderer Flug
    created = client.post(f'{BASE}boarding-passes/', {'trip': trip.pk, 'format': 'QR', 'message': _bcbp(trip.start_date)}, format='json').json()
    assert created['booking'] is None and 'suggestion' in created
    assert client.get(f'{BASE}flights/').json()[0]['boarding_passes'] == []


def test_pass_matching_several_flights_is_not_assigned(people):
    sophie = people['sophie']
    trip = trip_for(sophie)
    client = api(sophie)
    a = post(client, flight(trip, flight_number=''))
    b = post(client, flight(trip, flight_number='', start_time='18:00', end_time='12:00'))
    created = client.post(f'{BASE}boarding-passes/', {'trip': trip.pk, 'format': 'QR', 'message': _bcbp(trip.start_date)}, format='json').json()
    assert created['booking'] is None and created.get('ambiguous') is True and 'suggestion' not in created
    assert all(r['boarding_passes'] == [] for r in client.get(f'{BASE}flights/').json())
    # Einer bekommt die Flugnummer → eindeutig
    client.patch(f'{BASE}bookings/{a["id"]}/', {'flight_number': 'LH 716'}, format='json')
    rows = {r['id']: r['boarding_passes'] for r in client.get(f'{BASE}flights/').json()}
    assert rows == {a['id']: [created['id']], b['id']: []}


def test_cancelled_flight_does_not_take_the_pass(people):
    sophie = people['sophie']
    trip = trip_for(sophie)
    client = api(sophie)
    old = post(client, flight(trip, status='CANCELLED'))
    new = post(client, flight(trip, flight_number='', start_time='18:00', end_time='12:00'))
    created = client.post(f'{BASE}boarding-passes/', {'trip': trip.pk, 'format': 'QR', 'message': _bcbp(trip.start_date)}, format='json').json()
    assert created['booking'] == new['id'] != old['id']


def test_pass_of_other_trip_never_attaches(people):
    sophie = people['sophie']
    japan, other = trip_for(sophie), trip_for(sophie)
    client = api(sophie)
    post(client, flight(japan))
    created = client.post(f'{BASE}boarding-passes/', {'trip': other.pk, 'format': 'QR', 'message': _bcbp(other.start_date)}, format='json').json()
    assert created['booking'] is None
    assert BoardingPass.objects.get(pk=created['id']).trip_id == other.pk


# ------------------------------------------------------------------ Reisezuordnung und Rechte
def test_flight_only_in_trips_the_person_may_edit(people):
    sophie, max_, eve = people['sophie'], people['max'], people['eve']
    trip = trip_for(sophie)
    TripParticipant.objects.create(trip=trip, user=max_, role=TripParticipant.Role.VIEWER)
    assert api(eve).post(f'{BASE}bookings/', flight(trip), format='json').status_code in (400, 403, 404)
    assert api(max_).post(f'{BASE}bookings/', flight(trip), format='json').status_code in (400, 403)
    f = post(api(sophie), flight(trip, visibility='TRIP'))
    assert api(max_).patch(f'{BASE}bookings/{f["id"]}/', {'checked_in': True}, format='json').status_code in (403, 404)
    mine = trip_for(eve)
    # In eine fremde Reise verschieben geht nie (abgelehnt oder ignoriert – die Reise bleibt)
    moved = api(sophie).patch(f'{BASE}bookings/{f["id"]}/', {'trip': mine.pk}, format='json')
    assert moved.status_code in (200, 400) and TripBooking.objects.get(pk=f['id']).trip_id == trip.pk
