"""Planner Phase 09 – Cross-Domain Connection Engine (17.12.2026, docs/planner/09-cross-domain.md).

Prüft die Lücken, die diese Phase in der BESTEHENDEN Connection Engine schließt: Vertragsverlängerung, Garantieende,
Ablauf von Reisedokumenten, Ortszeit von Buchungen und Programmpunkten, Ausblenden ohne Löschen und die
Konsistenzprüfung mit Wiederherstellung. Alles läuft auf der Testdatenbank (pytest-django), nie auf Nutzerdaten."""

from datetime import datetime, time, timedelta
from zoneinfo import ZoneInfo

import pytest
from django.contrib.auth import get_user_model
from django.core.management import call_command
from django.utils import timezone
from rest_framework.test import APIClient

from connections import consistency
from connections.models import (
    AutoAction, AutoKind, AutoLink, AutoLinkEvent, Connection, HiddenDerivedItem, MaintenanceEventLink,
    MaintenanceEventStatus,
)
from core.models import Household, HouseholdMembership
from finanzen.models import SavingsGoal
from haushalt.models import AssetCoverage, FolderEntry
from organisation.models import PersonalEvent
from reisen.models import TravelDocument, Trip, TripBooking, TripEvent, TripParticipant

pytestmark = pytest.mark.django_db

AUTO = '/api/v1/connections/auto/'
HIDDEN = f'{AUTO}hidden/'
ORDNER = '/api/v1/haushalt/ordner/'


def _user(name):
    return get_user_model().objects.create_user(username=f'{name}@example.com', email=f'{name}@example.com',
                                                password='irrelevant-1A', first_name=name.capitalize())


def _client(user):
    client = APIClient()
    client.force_authenticate(user)
    return client


@pytest.fixture
def w():
    sophie, max_, dora = _user('sophie'), _user('max'), _user('dora')
    home = Household.objects.create(name='Zuhause')
    HouseholdMembership.objects.create(user=sophie, household=home, role=HouseholdMembership.Role.ADMIN)
    HouseholdMembership.objects.create(user=max_, household=home)
    other = Household.objects.create(name='Fremd')
    HouseholdMembership.objects.create(user=dora, household=other, role=HouseholdMembership.Role.ADMIN)
    return {'sophie': sophie, 'max': max_, 'dora': dora, 'home': home, 'today': timezone.localdate()}


def _link(user, kind, source_id):
    r = _client(user).post(AUTO, {'kind': kind, 'source_id': source_id}, format='json')
    assert r.status_code in (200, 201), r.data
    return r.data


def _calendar(user, start, end, hidden=False):
    params = {'start': start.isoformat(), 'end': end.isoformat()}
    if hidden:
        params['hidden'] = '1'
    r = _client(user).get(f'{AUTO}calendar/', params)
    assert r.status_code == 200, r.data
    assert r['Cache-Control'] == 'no-store'
    return r.data


def _keys(rows):
    return {row['key'] for row in rows}


def _contract(user, **extra):
    today = timezone.localdate()
    body = {'kind': 'vertrag', 'name': 'Internet', 'cost': '39.99', 'billing_cycle': 'MONTHLY',
            'start_date': today.replace(day=1).isoformat(), 'end_date': (today + timedelta(days=60)).isoformat(),
            'notice_period_days': 30, **extra}
    r = _client(user).post(ORDNER, body, format='json')
    assert r.status_code == 201, r.data
    return FolderEntry.objects.get(pk=r.data['id'])


def _trip(owner, start, **extra):
    return Trip.objects.create(owner=owner, title=extra.pop('title', 'Japan'), destination='Tokio', start_date=start,
                               end_date=start + timedelta(days=7), **extra)


# --------------------------------------------------------------------------- Finanzen / Verträge


def test_auto_renewing_contract_shows_its_renewal_day_without_amount_and_follows_the_source(w):
    sophie, today = w['sophie'], w['today']
    contract = _contract(sophie, auto_renewal=True)
    _link(sophie, 'CONTRACT_REMINDER', contract.pk)
    rows = _calendar(sophie, today, today + timedelta(days=90))
    renew = next(r for r in rows if r['key'] == f'contract-renew:{contract.pk}')
    assert renew['title'] == 'Verlängert sich: Internet' and renew['date'] == contract.end_date.isoformat()
    assert renew['domain'] == 'haushalt' and renew['source_type'] == 'CONTRACT' and renew['source_id'] == contract.pk
    # Datensparsamkeit: kein Betrag im Kalender
    assert '39' not in renew['title'] and all('€' not in r['title'] for r in rows)

    # Änderung an der Quelle: neues Laufzeitende → neuer Tag; gekündigt → keine Verlängerung mehr
    FolderEntry.objects.filter(pk=contract.pk).update(end_date=today + timedelta(days=75))
    renew = next(r for r in _calendar(sophie, today, today + timedelta(days=90)) if r['key'] == f'contract-renew:{contract.pk}')
    assert renew['date'] == (today + timedelta(days=75)).isoformat()
    FolderEntry.objects.filter(pk=contract.pk).update(status=FolderEntry.Status.CANCELLED)
    assert f'contract-renew:{contract.pk}' not in _keys(_calendar(sophie, today, today + timedelta(days=90)))


def test_contract_without_auto_renewal_has_no_renewal_entry(w):
    sophie, today = w['sophie'], w['today']
    contract = _contract(sophie, auto_renewal=False)
    _link(sophie, 'CONTRACT_REMINDER', contract.pk)
    keys = _keys(_calendar(sophie, today, today + timedelta(days=90)))
    assert f'contract-renew:{contract.pk}' not in keys and f'contract-end:{contract.pk}' in keys


# --------------------------------------------------------------------------- Haushalt / Garantie


def test_warranty_end_appears_for_linked_devices_and_disappears_when_retired(w):
    sophie, today = w['sophie'], w['today']
    device = FolderEntry.objects.create(household=w['home'], created_by=sophie, kind=FolderEntry.Kind.DEVICE, name='Waschmaschine')
    AssetCoverage.objects.create(entry=device, kind=AssetCoverage.Kind.GUARANTEE, end_date=today + timedelta(days=30))
    from haushalt.inventory import sync_mirrors

    sync_mirrors(device)
    _link(sophie, 'DEVICE_MAINTENANCE', device.pk)
    row = next(r for r in _calendar(sophie, today, today + timedelta(days=60)) if r['key'] == f'warranty:{device.pk}')
    assert row['title'] == 'Garantie endet: Waschmaschine' and row['date'] == (today + timedelta(days=30)).isoformat()
    FolderEntry.objects.filter(pk=device.pk).update(status=FolderEntry.Status.RETIRED)
    assert f'warranty:{device.pk}' not in _keys(_calendar(sophie, today, today + timedelta(days=60)))


# --------------------------------------------------------------------------- Reisen / Dokumente, Zeitzonen


def test_travel_document_expiry_and_reminder_are_private_and_follow_the_document(w):
    sophie, max_, today = w['sophie'], w['max'], w['today']
    trip = _trip(sophie, today + timedelta(days=40))
    TripParticipant.objects.create(trip=trip, user=max_, role='EDITOR')
    doc = TravelDocument.objects.create(owner=sophie, trip=trip, category='ID', title='Reisepass',
                                        valid_until=today + timedelta(days=50), remind_days_before=30,
                                        visibility=TravelDocument.Visibility.PRIVATE)
    _link(sophie, 'TRIP_CALENDAR', trip.pk)
    _link(max_, 'TRIP_CALENDAR', trip.pk)
    rows = {r['key']: r for r in _calendar(sophie, today, today + timedelta(days=60))}
    assert rows[f'document:{doc.pk}']['title'] == 'Läuft ab: Reisepass'
    assert rows[f'document-remind:{doc.pk}']['date'] == (today + timedelta(days=20)).isoformat()
    assert rows[f'document:{doc.pk}']['context'] == 'Japan'
    # Mitreisende sehen fremde Dokumente nie
    assert not {k for k in _keys(_calendar(max_, today, today + timedelta(days=60))) if k.startswith('document')}
    # Quelle geändert / gelöscht / Reise abgesagt
    TravelDocument.objects.filter(pk=doc.pk).update(valid_until=today + timedelta(days=55))
    rows = {r['key']: r for r in _calendar(sophie, today, today + timedelta(days=60))}
    assert rows[f'document:{doc.pk}']['date'] == (today + timedelta(days=55)).isoformat()
    Trip.objects.filter(pk=trip.pk).update(status='CANCELLED')
    assert not {k for k in _keys(_calendar(sophie, today, today + timedelta(days=60))) if k.startswith('document')}
    Trip.objects.filter(pk=trip.pk).update(status='PLANNED')
    doc.delete()
    assert not {k for k in _keys(_calendar(sophie, today, today + timedelta(days=60))) if k.startswith('document')}


def test_flight_after_midnight_local_time_lands_on_the_local_day_with_its_zone(w):
    sophie, today = w['sophie'], w['today']
    day = today + timedelta(days=20)
    trip = _trip(sophie, day, timezone='Asia/Tokyo')
    tokyo = ZoneInfo('Asia/Tokyo')
    departs = datetime.combine(day, time(0, 30), tzinfo=tokyo)  # 15:30 UTC am Vortag
    checkin = departs - timedelta(hours=24)
    booking = TripBooking.objects.create(trip=trip, kind='FLIGHT', from_place='HND', to_place='FRA', start_date=day,
                                         start_time=time(0, 30), start_tz='Asia/Tokyo', starts_at=departs,
                                         checkin_opens_at=checkin, created_by=sophie)
    _link(sophie, 'TRIP_ITINERARY', trip.pk)
    rows = {r['key']: r for r in _calendar(sophie, today, today + timedelta(days=30))}
    flight = rows[f'booking:{booking.pk}']
    assert flight['date'] == day.isoformat() and flight['timezone'] == 'Asia/Tokyo' and flight['all_day'] is False
    assert datetime.fromisoformat(flight['starts_at']) == departs
    assert rows[f'booking-checkin:{booking.pk}']['date'] == (day - timedelta(days=1)).isoformat()

    # Zeitänderung an der Buchung: der Kalender folgt (keine Kopie)
    TripBooking.objects.filter(pk=booking.pk).update(starts_at=departs + timedelta(hours=2), start_time=time(2, 30))
    flight = {r['key']: r for r in _calendar(sophie, today, today + timedelta(days=30))}[f'booking:{booking.pk}']
    assert datetime.fromisoformat(flight['starts_at']) == departs + timedelta(hours=2)
    # Storniert: verschwindet
    TripBooking.objects.filter(pk=booking.pk).update(status=TripBooking.Status.CANCELLED)
    assert f'booking:{booking.pk}' not in _keys(_calendar(sophie, today, today + timedelta(days=30)))


def test_program_point_uses_its_own_zone_and_old_points_without_zone_are_not_converted(w):
    sophie, today = w['sophie'], w['today']
    day = today + timedelta(days=12)
    trip = _trip(sophie, day)
    tokyo = ZoneInfo('Asia/Tokyo')
    zoned = TripEvent.objects.create(trip=trip, title='Frühstück am Markt', starts_at=datetime.combine(day, time(6, 0), tzinfo=tokyo),
                                     timezone='Asia/Tokyo')
    plain = TripEvent.objects.create(trip=trip, title='Museum', starts_at=timezone.make_aware(datetime.combine(day, time(14, 0))))
    _link(sophie, 'TRIP_ITINERARY', trip.pk)
    rows = {r['key']: r for r in _calendar(sophie, today, today + timedelta(days=30))}
    assert rows[f'trip-event:{zoned.pk}']['date'] == day.isoformat() and rows[f'trip-event:{zoned.pk}']['timezone'] == 'Asia/Tokyo'
    assert rows[f'trip-event:{plain.pk}']['date'] == day.isoformat() and rows[f'trip-event:{plain.pk}']['timezone'] == ''


# --------------------------------------------------------------------------- Ausblenden (Nutzerkontrolle)


def _savings(user, day):
    goal = SavingsGoal.objects.create(owner=user, title='Notgroschen', target_amount=1000, target_date=day)
    _link(user, 'SAVINGS_REMINDER', goal.pk)
    return goal


def test_hiding_only_hides_the_display_never_the_source_and_can_be_undone(w):
    sophie, today = w['sophie'], w['today']
    day = today + timedelta(days=10)
    goal = _savings(sophie, day)
    key = f'goal:{goal.pk}'
    assert key in _keys(_calendar(sophie, today, day))

    r = _client(sophie).post(HIDDEN, {'key': key, 'date': day.isoformat()}, format='json')
    assert r.status_code == 201 and r.data == {'key': key, 'hidden': True}
    assert key not in _keys(_calendar(sophie, today, day))
    shown = {row['key']: row for row in _calendar(sophie, today, day, hidden=True)}
    assert shown[key]['hidden'] is True
    # Quelle und Verbindung unverändert
    assert SavingsGoal.objects.filter(pk=goal.pk, title='Notgroschen').exists()
    assert AutoLink.objects.get(owner=sophie, kind=AutoKind.SAVINGS_REMINDER).status == 'ACTIVE'

    # wiederholt: idempotent, eine Zeile
    again = _client(sophie).post(HIDDEN, {'key': key, 'date': day.isoformat()}, format='json')
    assert again.status_code == 200 and HiddenDerivedItem.objects.filter(owner=sophie).count() == 1

    assert _client(sophie).delete(HIDDEN + f'?key={key}').status_code == 204
    assert key in _keys(_calendar(sophie, today, day))
    assert _client(sophie).delete(HIDDEN + f'?key={key}').status_code == 204  # zweimal ist kein Fehler


def test_hiding_needs_an_item_the_person_really_sees_on_that_day(w):
    sophie, dora, today = w['sophie'], w['dora'], w['today']
    day = today + timedelta(days=10)
    goal = _savings(sophie, day)
    key = f'goal:{goal.pk}'
    # fremde Person, falscher Tag, unbekannter oder überlanger Schlüssel, kaputtes Datum
    assert _client(dora).post(HIDDEN, {'key': key, 'date': day.isoformat()}, format='json').status_code == 404
    assert _client(sophie).post(HIDDEN, {'key': key, 'date': (day + timedelta(days=1)).isoformat()}, format='json').status_code == 404
    assert _client(sophie).post(HIDDEN, {'key': 'goal:999999', 'date': day.isoformat()}, format='json').status_code == 404
    assert _client(sophie).post(HIDDEN, {'key': 'x' * 81, 'date': day.isoformat()}, format='json').status_code == 404
    assert _client(sophie).post(HIDDEN, {'key': key, 'date': 'morgen'}, format='json').status_code == 400
    assert APIClient().post(HIDDEN, {'key': key, 'date': day.isoformat()}, format='json').status_code in (401, 403)
    assert not HiddenDerivedItem.objects.exists()


def test_hiding_is_per_person(w):
    sophie, max_, today = w['sophie'], w['max'], w['today']
    day = today + timedelta(days=5)
    trip = _trip(sophie, day)
    TripParticipant.objects.create(trip=trip, user=max_, role='EDITOR')
    _link(sophie, 'TRIP_CALENDAR', trip.pk)
    _link(max_, 'TRIP_CALENDAR', trip.pk)
    key = f'trip:{trip.pk}'
    assert _client(sophie).post(HIDDEN, {'key': key, 'date': day.isoformat()}, format='json').status_code == 201
    assert key not in _keys(_calendar(sophie, today, day))
    assert key in _keys(_calendar(max_, today, day))


def test_pause_and_resume_keep_the_hidden_choice(w):
    sophie, today = w['sophie'], w['today']
    day = today + timedelta(days=10)
    goal = _savings(sophie, day)
    key = f'goal:{goal.pk}'
    _client(sophie).post(HIDDEN, {'key': key, 'date': day.isoformat()}, format='json')
    link = AutoLink.objects.get(owner=sophie, kind=AutoKind.SAVINGS_REMINDER)
    assert _client(sophie).patch(f'{AUTO}{link.pk}/', {'status': 'PAUSED'}, format='json').status_code == 200
    assert key not in _keys(_calendar(sophie, today, day, hidden=True))
    assert _client(sophie).patch(f'{AUTO}{link.pk}/', {'status': 'ACTIVE'}, format='json').status_code == 200
    assert key not in _keys(_calendar(sophie, today, day))
    assert key in _keys(_calendar(sophie, today, day, hidden=True))


def test_deleting_the_source_removes_its_hidden_rows(w):
    sophie, today = w['sophie'], w['today']
    day = today + timedelta(days=10)
    goal = _savings(sophie, day)
    _client(sophie).post(HIDDEN, {'key': f'goal:{goal.pk}', 'date': day.isoformat()}, format='json')
    goal.delete()
    assert not HiddenDerivedItem.objects.exists()
    assert not AutoLink.objects.filter(owner=sophie).exists()


# --------------------------------------------------------------------------- Wiederholung, Duplikate


def test_repeated_reads_give_the_same_unique_keys(w):
    sophie, today = w['sophie'], w['today']
    day = today + timedelta(days=15)
    trip = _trip(sophie, day)
    contract = _contract(sophie, auto_renewal=True)
    _savings(sophie, day)
    for kind, source in (('TRIP_CALENDAR', trip.pk), ('TRIP_ITINERARY', trip.pk), ('CONTRACT_REMINDER', contract.pk)):
        _link(sophie, kind, source)
        _link(sophie, kind, source)  # zweimal verbinden = eine Verbindung
    assert AutoLink.objects.filter(owner=sophie).count() == 4
    first = _calendar(sophie, today, today + timedelta(days=90))
    second = _calendar(sophie, today, today + timedelta(days=90))
    assert first == second
    assert len(_keys(first)) == len(first)


# --------------------------------------------------------------------------- Konsistenzprüfung und Wiederherstellung


def test_consistency_check_finds_and_repairs_leftovers_without_touching_domain_data(w, capsys):
    sophie, today = w['sophie'], w['today']
    goal = _savings(sophie, today + timedelta(days=10))
    event = PersonalEvent.objects.create(owner=sophie, title='Zahnarzt', all_day=True, start_date=today)
    # Reste, die an den Signalen vorbei entstanden sind (Import, Raw-SQL)
    AutoLink.objects.create(owner=sophie, kind=AutoKind.SAVINGS_REMINDER, source_id=987654)
    HiddenDerivedItem.objects.create(owner=sophie, key='goal:987654', source_type='SAVINGS_GOAL', source_id=987654)
    Connection.objects.create(created_by=sophie, source_type='CALENDAR_EVENT', source_id=event.pk, target_type='SAVINGS_GOAL',
                              target_id=987654, relation_type='RELATED_TO')
    MaintenanceEventLink.objects.create(owner=sophie, plan_id=1, entry_id=1, event_id=876543,
                                        status=MaintenanceEventStatus.ACTIVE)

    report = consistency.check()
    assert report.as_dict() == {'orphan_connections': 1, 'orphan_auto_links': 1, 'orphan_hidden_items': 1,
                                'stale_maintenance_links': 1, 'problems': 4, 'fixed': False}
    assert AutoLink.objects.filter(owner=sophie).count() == 2  # nur gezählt

    call_command('check_connections', '--fix')
    assert '4 Rest(e) repariert.' in capsys.readouterr().out
    assert consistency.check().problems == 0
    assert MaintenanceEventLink.objects.get(event_id=876543).status == MaintenanceEventStatus.EVENT_DELETED
    assert AutoLinkEvent.objects.filter(owner=sophie, source_id=987654, action=AutoAction.SOURCE_GONE).exists()
    # Quelldaten und gültige Verbindungen bleiben
    assert SavingsGoal.objects.filter(pk=goal.pk).exists() and PersonalEvent.objects.filter(pk=event.pk).exists()
    assert AutoLink.objects.filter(owner=sophie, source_id=goal.pk).exists()

    # wiederholt: nichts mehr zu tun
    call_command('check_connections', '--fix')
    assert 'Alles konsistent.' in capsys.readouterr().out


def test_consistency_check_on_a_clean_database_reports_nothing(capsys):
    call_command('check_connections')
    assert 'Alles konsistent.' in capsys.readouterr().out
