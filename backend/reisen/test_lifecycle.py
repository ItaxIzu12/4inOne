"""Lebenszyklus einer Reise (reisen/lifecycle.py, docs/travel/TRAVEL_STATUS_TRANSITIONS.md): Ableitung, alle
zulässigen und unzulässigen Übergänge, Grenzfälle (eintägig, Zeitzonen, geänderter Zeitraum, Wiederaufnahme) und
die Auswirkung auf Erinnerungen, „Heute“ und Meine Reisen."""

from datetime import date, datetime, timedelta, timezone as dt_timezone
from itertools import product

import pytest
from django.contrib.auth import get_user_model
from django.utils import timezone
from rest_framework.test import APIClient

from connections.today import _reisen
from reisen import lifecycle
from reisen.lifecycle import Lifecycle, TripDays, derive, transition_error
from reisen.models import Trip, TripBooking, TripParticipant, TripTask
from reisen.push_reminders import due_reminders

S = Trip.Status
D = date(2027, 6, 10)
TODAY = TripDays(D, D)
BASE = '/api/v1/reisen/'


def d(offset: int) -> date:
    return D + timedelta(days=offset)


# ------------------------------------------------------------------ Ableitung
@pytest.mark.parametrize('status,start,end,expected', [
    (S.DRAFT, None, None, Lifecycle.DRAFT),
    (S.PLANNED, None, None, Lifecycle.DRAFT),            # ohne Zeitraum nie mehr als ein Entwurf
    (S.PLANNED, d(1), d(5), Lifecycle.PLANNED),
    (S.CONFIRMED, d(1), d(5), Lifecycle.PLANNED),        # bestätigt ist eine Spielart von geplant
    (S.PLANNED, d(0), d(5), Lifecycle.ONGOING),          # erster Tag
    (S.PLANNED, d(-5), d(0), Lifecycle.ONGOING),         # letzter Tag
    (S.PLANNED, d(0), d(0), Lifecycle.ONGOING),          # eintägig, heute
    (S.PLANNED, d(-1), d(-1), Lifecycle.COMPLETED),      # eintägig, gestern
    (S.CONFIRMED, d(-9), d(-1), Lifecycle.COMPLETED),    # per Kalender vorbei
    (S.DONE, d(-3), d(3), Lifecycle.COMPLETED),          # vorzeitig beendet: Entscheidung gewinnt
    (S.CANCELLED, d(-3), d(3), Lifecycle.CANCELLED),
    (S.CANCELLED, d(5), d(9), Lifecycle.CANCELLED),
    (S.CANCELLED, d(-9), d(-5), Lifecycle.CANCELLED),    # Storno bleibt Storno, auch wenn die Zeit vorbei ist
])
def test_derive(status, start, end, expected):
    assert derive(status, start, end, TODAY) is expected


def test_timezones_start_early_and_end_late():
    # Am Ziel ist schon morgen (z. B. Tokio), am Wohnort noch heute: Die Reise beginnt mit dem Ziel …
    ahead = TripDays(home=D, destination=d(1))
    assert derive(S.PLANNED, d(1), d(4), ahead) is Lifecycle.ONGOING
    # … und am Wohnort ist schon morgen, am Ziel noch heute (z. B. Hawaii): Sie ist erst vorbei, wenn auch dort
    behind = TripDays(home=d(1), destination=D)
    assert derive(S.PLANNED, d(-3), D, behind) is Lifecycle.ONGOING
    assert derive(S.PLANNED, d(-3), d(-1), behind) is Lifecycle.COMPLETED


def test_trip_days_uses_destination_zone():
    now = datetime(2027, 6, 10, 22, 30, tzinfo=dt_timezone.utc)  # Berlin 00:30 am 11.6., Tokio 07:30 am 11.6., Honolulu 12:30 am 10.6.
    assert lifecycle.trip_days('', now) == TripDays(date(2027, 6, 11), date(2027, 6, 11))
    assert lifecycle.trip_days('Pacific/Honolulu', now) == TripDays(date(2027, 6, 11), date(2027, 6, 10))
    assert lifecycle.trip_days('Kein/Ort', now).destination == date(2027, 6, 11)  # kaputte Zone: Wohnort


# ------------------------------------------------------------------ Übergänge (vollständige Matrix)
STORED = [S.DRAFT, S.PLANNED, S.CONFIRMED, S.DONE, S.CANCELLED]
WHEN = {'vorher': (d(3), d(6)), 'laufend': (d(-1), d(2)), 'vorbei': (d(-6), d(-2))}
# Erwartung: (von, nach, Zeitpunkt) → erlaubt? Alles, was hier nicht steht, ist verboten.
ALLOWED = {
    # bestätigen und zurücknehmen: jederzeit
    *[(S.PLANNED, S.CONFIRMED, w) for w in WHEN], *[(S.CONFIRMED, S.PLANNED, w) for w in WHEN],
    # abschließen: ab dem ersten Tag (auch vorzeitig), nie vor der Reise
    *[(a, S.DONE, w) for a in (S.PLANNED, S.CONFIRMED) for w in ('laufend', 'vorbei')],
    # stornieren: vorher, am Reisetag und auch nachträglich (Reise fand nicht statt)
    *[(a, S.CANCELLED, w) for a in (S.PLANNED, S.CONFIRMED) for w in WHEN],
    # Abschluss zurücknehmen: immer (der Kalender entscheidet dann wieder)
    *[(S.DONE, b, w) for b in (S.PLANNED, S.CONFIRMED) for w in WHEN],
    # Wiederaufnahme nach Storno: solange die Reise nicht vorbei ist
    *[(S.CANCELLED, b, w) for b in (S.PLANNED, S.CONFIRMED) for w in ('vorher', 'laufend')],
    # Entwurf → geplant (nur über drafts/<id>/plan/, die Regel selbst lässt es zu)
    *[(S.DRAFT, S.PLANNED, w) for w in WHEN],
}


@pytest.mark.parametrize('old,new,when', [(a, b, w) for a, b, w in product(STORED, STORED, WHEN) if a != b])
def test_transition_matrix(old, new, when):
    start, end = WHEN[when]
    allowed = transition_error(old, new, start, end, TODAY) is None
    assert allowed == ((old, new, when) in ALLOWED), (old, new, when)


@pytest.mark.parametrize('status', [S.PLANNED, S.CONFIRMED, S.DONE, S.CANCELLED])
def test_unchanged_status_is_fine_unless_dates_contradict(status):
    assert transition_error(status, status, d(-2), d(2), TODAY) is None
    expected = lifecycle.MESSAGES['done_before_start'] if status == S.DONE else None
    assert transition_error(status, status, d(2), d(4), TODAY) == expected


@pytest.mark.parametrize('status,ok', [(S.PLANNED, True), (S.CONFIRMED, True), (S.DONE, False), (S.CANCELLED, False), (S.DRAFT, False)])
def test_create_only_planned_or_confirmed(status, ok):
    assert (transition_error(None, status, d(1), d(3), TODAY) is None) is ok


# ------------------------------------------------------------------ API
def user(name):
    return get_user_model().objects.create_user(username=name, email=f'{name}@example.com', password='test-secret-234')


def api(u):
    client = APIClient(raise_request_exception=False)
    client.force_authenticate(u)
    return client


def trip_for(owner, start: int, end: int, status=S.PLANNED, **extra):
    today = timezone.localdate()
    trip = Trip.objects.create(owner=owner, title='Rom', destination='Rom', start_date=today + timedelta(days=start),
                               end_date=today + timedelta(days=end), status=status, **extra)
    TripParticipant.objects.create(trip=trip, user=owner, role=TripParticipant.Role.OWNER)
    return trip


@pytest.fixture
def sophie(db):
    return user('sophie')


def test_api_exposes_lifecycle_and_allowed_statuses(sophie):
    trip = trip_for(sophie, 5, 8)
    body = api(sophie).get(f'{BASE}trips/{trip.pk}/').json()
    assert body['lifecycle'] == 'planned' and body['lifecycle_manual'] is False
    assert body['allowed_statuses'] == ['PLANNED', 'CONFIRMED', 'CANCELLED']  # abschließen geht noch nicht
    running = api(sophie).get(f'{BASE}trips/{trip_for(sophie, -1, 2).pk}/').json()
    assert running['lifecycle'] == 'ongoing' and 'DONE' in running['allowed_statuses']


def test_api_complete_early_and_reopen(sophie):
    trip = trip_for(sophie, -2, 3)
    client = api(sophie)
    done = client.patch(f'{BASE}trips/{trip.pk}/', {'status': 'DONE'}, format='json')
    assert done.status_code == 200 and done.json()['lifecycle'] == 'completed' and done.json()['lifecycle_manual'] is True
    assert done.json()['end_date'] == str(trip.end_date)  # Zeitraum bleibt, wie geplant
    reopened = client.patch(f'{BASE}trips/{trip.pk}/', {'status': 'PLANNED'}, format='json').json()
    assert reopened['lifecycle'] == 'ongoing'


def test_api_rejects_contradictions(sophie):
    client = api(sophie)
    future = trip_for(sophie, 5, 8)
    early = client.patch(f'{BASE}trips/{future.pk}/', {'status': 'DONE'}, format='json')
    assert early.status_code == 400 and early.json()['status'] == [lifecycle.MESSAGES['done_before_start']]
    finished = trip_for(sophie, -3, -1, status=S.DONE)
    moved = client.patch(f'{BASE}trips/{finished.pk}/', {'start_date': str(timezone.localdate() + timedelta(days=4)),
                                                         'end_date': str(timezone.localdate() + timedelta(days=6))}, format='json')
    assert moved.status_code == 400 and 'status' in moved.json()
    cancelled = trip_for(sophie, 2, 4, status=S.CANCELLED)
    assert client.patch(f'{BASE}trips/{cancelled.pk}/', {'status': 'DONE'}, format='json').status_code == 400
    assert client.patch(f'{BASE}trips/{future.pk}/', {'status': 'DRAFT'}, format='json').status_code == 400
    start = timezone.localdate() + timedelta(days=3)
    created = client.post(f'{BASE}trips/', {'title': 'X', 'destination': 'X', 'start_date': str(start),
                                            'end_date': str(start), 'status': 'CANCELLED'}, format='json')
    assert created.status_code == 400 and created.json()['status'] == [lifecycle.MESSAGES['create']]


def test_api_resume_cancelled_trip_needs_a_future_period(sophie):
    client = api(sophie)
    past = trip_for(sophie, -6, -2, status=S.CANCELLED)
    refused = client.patch(f'{BASE}trips/{past.pk}/', {'status': 'PLANNED'}, format='json')
    assert refused.status_code == 400 and refused.json()['status'] == [lifecycle.MESSAGES['resume_past']]
    later = timezone.localdate() + timedelta(days=30)
    resumed = client.patch(f'{BASE}trips/{past.pk}/', {'status': 'PLANNED', 'start_date': str(later),
                                                       'end_date': str(later + timedelta(days=2))}, format='json')
    assert resumed.status_code == 200 and resumed.json()['lifecycle'] == 'planned'


def test_changed_period_moves_lifecycle_without_writing_status(sophie):
    trip = trip_for(sophie, 5, 8, status=S.CONFIRMED)
    today = timezone.localdate()
    body = api(sophie).patch(f'{BASE}trips/{trip.pk}/', {'start_date': str(today), 'end_date': str(today)}, format='json').json()
    assert body['lifecycle'] == 'ongoing' and body['status'] == 'CONFIRMED'


def test_my_trips_scope_follows_lifecycle(sophie):
    client = api(sophie)
    ids = {
        'planned': trip_for(sophie, 3, 5).pk,
        'ongoing': trip_for(sophie, -1, 1).pk,
        'early_done': trip_for(sophie, -1, 3, status=S.DONE).pk,
        'past': trip_for(sophie, -5, -2).pk,
        'cancelled': trip_for(sophie, 3, 5, status=S.CANCELLED).pk,
    }
    scope = lambda s: {t['id'] for t in client.get(f'{BASE}trips/?scope={s}').json()}  # noqa: E731
    assert scope('upcoming') == {ids['planned'], ids['ongoing']}
    assert scope('past') == {ids['early_done'], ids['past']}
    assert scope('cancelled') == {ids['cancelled']}


# ------------------------------------------------------------------ Erinnerungen
def _flight(trip, opens):
    return TripBooking.objects.create(trip=trip, kind=TripBooking.Kind.FLIGHT, title='Flug', flight_number='LH 1',
                                      start_date=trip.start_date, start_time=(opens + timedelta(hours=24)).time(),
                                      starts_at=opens + timedelta(hours=24), checkin_opens_at=opens, created_by=trip.owner)


@pytest.mark.parametrize('status,expected', [(S.PLANNED, True), (S.CONFIRMED, True), (S.DONE, False), (S.CANCELLED, False)])
def test_push_checkin_only_for_open_trips(sophie, status, expected):
    now = timezone.now()
    trip = trip_for(sophie, -1, 2, status=status)  # läuft gerade (DONE = vorzeitig beendet)
    _flight(trip, now - timedelta(minutes=5))
    assert any(r.topic == 'CHECKIN' for r in due_reminders(now)) is expected


@pytest.mark.parametrize('status,expected', [(S.PLANNED, True), (S.CONFIRMED, True), (S.CANCELLED, False)])
def test_push_trip_start_only_for_open_trips(sophie, status, expected):
    tomorrow = timezone.localdate() + timedelta(days=1)
    trip = Trip.objects.create(owner=sophie, title='Rom', destination='Rom', start_date=tomorrow, end_date=tomorrow, status=status)
    due = timezone.make_aware(datetime.combine(timezone.localdate(), lifecycle_start_hour()))
    found = [r for r in due_reminders(due + timedelta(minutes=1)) if r.topic == 'TRIP_START' and r.trip_id == trip.pk]
    assert bool(found) is expected


def lifecycle_start_hour():
    from reisen.push_reminders import TRIP_START_HOUR
    return TRIP_START_HOUR


@pytest.mark.parametrize('start,end,status,expected', [
    (-1, 2, S.PLANNED, True),     # läuft: offene Aufgabe von gestern bleibt sichtbar
    (-6, -2, S.PLANNED, False),   # per Kalender abgeschlossen: keine Vorbereitungserinnerung mehr
    (-1, 2, S.DONE, False),       # vorzeitig abgeschlossen
    (2, 5, S.CANCELLED, False),   # storniert
])
def test_today_tasks_only_for_open_trips(sophie, start, end, status, expected):
    trip = trip_for(sophie, start, end, status=status)
    TripTask.objects.create(trip=trip, title='Pass prüfen', due_date=timezone.localdate() - timedelta(days=1))
    data = _reisen(sophie, timezone.localdate(), timezone.get_current_timezone())
    assert bool(data['tasks']) is expected
