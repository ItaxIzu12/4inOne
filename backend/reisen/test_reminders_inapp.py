"""Travel R1: Reise-Erinnerungen in der Glocke (reisen/reminders.py, docs/travel/TRAVEL_NOTIFICATION_RULES.md § 5).

Zeitzonen und Sommerzeit, wiederholte Läufe, geänderte Termine, Stornierung und Lebenszyklus, Rechte, Nachholen,
Datenschutz im Push. Die Glocke braucht weder Gerät noch Push-Schlüssel.
"""

from __future__ import annotations

from datetime import datetime, timedelta
from datetime import timezone as dt_timezone
from unittest import mock
from zoneinfo import ZoneInfo

import pytest
from django.contrib.auth import get_user_model
from django.utils import timezone
from rest_framework.test import APIClient

from core.models import Notification, UserPreference
from reisen import reminders
from reisen.models import Trip, TripBooking, TripParticipant
from reisen.push_reminders import due_reminders

UTC = dt_timezone.utc
NOW = datetime(2027, 5, 10, 8, 0, tzinfo=UTC)


def _user(name):
    return get_user_model().objects.create_user(username=f'{name}@example.com', email=f'{name}@example.com', password='irrelevant-1A')


def _trip(owner, *others, start=None, title='Lissabon', **extra):
    start = start or NOW.date()
    trip = Trip.objects.create(owner=owner, title=title, start_date=start, end_date=start + timedelta(days=4), **extra)
    TripParticipant.objects.create(trip=trip, user=owner, role=TripParticipant.Role.OWNER)
    for user in others:
        TripParticipant.objects.create(trip=trip, user=user, role=TripParticipant.Role.VIEWER)
    return trip


def _flight(trip, departs: datetime, tz='Europe/Lisbon', **extra):
    local = departs.astimezone(ZoneInfo(tz))
    fields = dict(trip=trip, kind=TripBooking.Kind.FLIGHT, title='TP 571', from_place='LIS', to_place='FRA',
                  flight_number='TP571', start_date=local.date(), start_time=local.time(), start_tz=tz, starts_at=departs,
                  created_by=trip.owner)
    fields.update(extra)
    return TripBooking.objects.create(**fields)


def _bell(user) -> list[dict]:
    client = APIClient()
    client.force_authenticate(user)
    res = client.get('/api/v1/notifications/')
    assert res.status_code == 200
    return [item for item in res.json()['items'] if item['kind'] == 'REMINDER']


@pytest.fixture(autouse=True)
def _no_push_keys(settings):
    settings.VAPID_PRIVATE_KEY = ''  # Glocke funktioniert ohne Push


# --------------------------------------------------------------------------- Zustellung und Rechte


@pytest.mark.django_db
def test_bell_reaches_all_travellers_without_devices_and_only_them():
    anna, ben, eve = _user('anna'), _user('ben'), _user('eve')
    trip = _trip(anna, ben)
    flight = _flight(trip, NOW + timedelta(hours=2, minutes=50), checkin_opens_at=NOW - timedelta(minutes=10))
    private = TripBooking.objects.create(
        trip=trip, kind=TripBooking.Kind.TRAIN, title='ICE', from_place='Porto', to_place='Lissabon', start_date=NOW.date(),
        start_time=(NOW + timedelta(hours=3)).time(), start_tz='UTC', starts_at=NOW + timedelta(hours=3),
        visibility=TripBooking.Visibility.PRIVATE, created_by=ben,
    )

    stats = reminders.deliver_inapp(NOW)

    keys = {(n.user.username.split('@')[0], n.key.split(':')[0], n.source_id) for n in Notification.objects.select_related('user')}
    assert keys == {
        ('anna', 'checkin', flight.pk), ('ben', 'checkin', flight.pk),
        ('anna', 'departure', flight.pk), ('ben', 'departure', flight.pk),
        ('ben', 'departure', private.pk),  # „Nur ich“: nur Ben
    }
    # Reisebeginn heute: „Morgen geht’s los“ (gestern 18:00) galt bis Mitternacht und ist verfallen
    assert stats == {'due': 3, 'created': 5, 'skipped': 0, 'expired': 1, 'removed': 0}
    assert _bell(eve) == []


@pytest.mark.django_db
def test_bell_item_shows_local_time_link_and_counts_as_unread():
    anna = _user('anna')
    trip = _trip(anna)
    # Abflug 10:50 UTC = 11:50 Lissabon (Sommerzeit WEST, UTC+1); Check-in öffnete 07:50 UTC = 08:50 Lissabon
    flight = _flight(trip, NOW + timedelta(hours=2, minutes=50), checkin_opens_at=NOW - timedelta(minutes=10))
    reminders.deliver_inapp(NOW)

    items = {item['reminder']['topic']: item for item in _bell(anna)}
    checkin = items['CHECKIN']['reminder']
    assert checkin['title'] == 'Online-Check-in ist offen'
    assert checkin['text'] == 'Flug LIS → FRA · TP571 am 10.05. um 11:50 Uhr Ortszeit LIS.'  # Glocke darf die Nummer zeigen
    assert checkin['due_label'] == 'fällig 10.05., 08:50 Ortszeit LIS'
    assert checkin['link'] == '/reisen/meine-reisen' and checkin['query'] == {'trip': trip.pk, 'tab': 'buchungen'}
    assert checkin['late'] is False
    assert items['DEPARTURE']['reminder']['title'] == 'Abflug in 3 Stunden'
    client = APIClient()
    client.force_authenticate(anna)
    assert client.get('/api/v1/notifications/').json()['unread'] == 2
    assert client.post('/api/v1/notifications/read/').status_code == 204
    assert all(item['read'] for item in _bell(anna))
    assert flight.pk


@pytest.mark.django_db
def test_push_topic_off_does_not_silence_the_bell():
    anna = _user('anna')
    UserPreference.objects.create(user=anna, push_checkin=False, push_departure=False)
    _flight(_trip(anna), NOW + timedelta(hours=2, minutes=50), checkin_opens_at=NOW - timedelta(minutes=10))
    assert reminders.deliver_inapp(NOW)['created'] == 2


# --------------------------------------------------------------------------- Zeitzonen und Sommerzeit


@pytest.mark.django_db
def test_tokyo_departure_due_and_label_in_departure_zone():
    anna = _user('anna')
    departs = datetime(2027, 5, 10, 21, 30, tzinfo=ZoneInfo('Asia/Tokyo'))  # 12:30 UTC
    _flight(_trip(anna), departs, tz='Asia/Tokyo', from_place='HND', to_place='FRA')
    assert reminders.deliver_inapp(departs - timedelta(hours=3, minutes=1))['created'] == 0  # noch nicht fällig
    assert reminders.deliver_inapp(departs - timedelta(hours=3))['created'] == 1
    row = Notification.objects.get()
    assert row.due_at == departs - timedelta(hours=3)
    assert _bell(anna)[0]['reminder']['due_label'] == 'fällig 10.05., 18:30 Ortszeit HND'


@pytest.mark.django_db
@pytest.mark.parametrize('start, due_utc', [
    ('2027-03-29', datetime(2027, 3, 28, 16, 0, tzinfo=UTC)),  # Vortag ist der Tag der Umstellung auf Sommerzeit
    ('2027-11-01', datetime(2027, 10, 31, 17, 0, tzinfo=UTC)),  # Vortag ist der Tag der Umstellung auf Winterzeit
])
def test_trip_start_is_18_local_across_dst(start, due_utc):
    anna = _user('anna')
    trip = _trip(anna, start=datetime.fromisoformat(start).date())
    assert reminders.deliver_inapp(due_utc - timedelta(seconds=1))['created'] == 0
    assert reminders.deliver_inapp(due_utc)['created'] == 1
    row = Notification.objects.get()
    assert row.key == f'tripstart:{trip.pk}:{start}' and row.due_at == due_utc
    assert _bell(anna)[0]['reminder']['due_label'].endswith('18:00 Uhr')


# --------------------------------------------------------------------------- Wiederholung, Änderung, Lebenszyklus


@pytest.mark.django_db
def test_repeated_and_overlapping_runs_deliver_once():
    anna, ben = _user('anna'), _user('ben')
    _flight(_trip(anna, ben), NOW + timedelta(hours=2, minutes=50), checkin_opens_at=NOW - timedelta(minutes=10))
    first = reminders.deliver_inapp(NOW)
    second = reminders.deliver_inapp(NOW + timedelta(minutes=5))
    third = reminders.deliver_inapp(NOW)  # zweiter Lauf zur selben Zeit (gleichzeitiger Lauf)
    assert first['created'] == 4 and second['created'] == 0 and third['created'] == 0
    assert second['skipped'] == 4 and third['skipped'] == 4
    assert Notification.objects.count() == 4


@pytest.mark.django_db
def test_moved_departure_hides_old_and_reminds_once_at_new_time():
    anna = _user('anna')
    flight = _flight(_trip(anna), NOW + timedelta(hours=3))
    reminders.deliver_inapp(NOW)
    assert len(_bell(anna)) == 1

    later = NOW + timedelta(hours=5)
    TripBooking.objects.filter(pk=flight.pk).update(starts_at=later, start_time=later.astimezone(ZoneInfo('Europe/Lisbon')).time())
    assert _bell(anna) == []  # alte Zeit gilt nicht mehr
    assert reminders.deliver_inapp(NOW + timedelta(hours=1))['created'] == 0  # alter Zeitpunkt kommt nicht wieder
    assert reminders.deliver_inapp(later - timedelta(hours=3))['created'] == 1
    shown = _bell(anna)
    assert len(shown) == 1 and shown[0]['reminder']['due_at'] == (later - timedelta(hours=3)).isoformat()


@pytest.mark.django_db
def test_cancelled_booking_cancelled_trip_and_checked_in_flight():
    anna = _user('anna')
    trip = _trip(anna)
    flight = _flight(trip, NOW + timedelta(hours=2, minutes=50), checkin_opens_at=NOW - timedelta(minutes=10))
    reminders.deliver_inapp(NOW)
    assert {i['reminder']['topic'] for i in _bell(anna)} == {'CHECKIN', 'DEPARTURE'}

    TripBooking.objects.filter(pk=flight.pk).update(checked_in_at=NOW)
    assert {i['reminder']['topic'] for i in _bell(anna)} == {'DEPARTURE'}  # eingecheckt: Check-in-Zeile weg

    TripBooking.objects.filter(pk=flight.pk).update(status=TripBooking.Status.CANCELLED)
    assert _bell(anna) == []

    other = _trip(anna, title='Abgesagt', status=Trip.Status.CANCELLED)
    _flight(other, NOW + timedelta(hours=3))
    assert reminders.deliver_inapp(NOW)['due'] == 0


@pytest.mark.django_db
def test_cancelling_the_trip_hides_existing_entries():
    anna = _user('anna')
    trip = _trip(anna)
    _flight(trip, NOW + timedelta(hours=3))
    reminders.deliver_inapp(NOW)
    Trip.objects.filter(pk=trip.pk).update(status=Trip.Status.CANCELLED)
    assert _bell(anna) == []
    assert Notification.objects.count() == 1  # ausgeblendet, nicht gelöscht


@pytest.mark.django_db
def test_person_who_left_the_trip_no_longer_sees_entries():
    anna, ben = _user('anna'), _user('ben')
    trip = _trip(anna, ben)
    _flight(trip, NOW + timedelta(hours=3))
    reminders.deliver_inapp(NOW)
    TripParticipant.objects.filter(trip=trip, user=ben).delete()
    assert _bell(ben) == [] and len(_bell(anna)) == 1


@pytest.mark.django_db
def test_private_booking_made_visible_to_others_later_is_not_shown_to_creator_only_rows():
    anna, ben = _user('anna'), _user('ben')
    trip = _trip(anna, ben)
    train = _flight(trip, NOW + timedelta(hours=3), kind=TripBooking.Kind.TRAIN, created_by=ben,
                    visibility=TripBooking.Visibility.PRIVATE)
    reminders.deliver_inapp(NOW)
    assert Notification.objects.get().user == ben
    # Eine fremde Zeile zur privaten Buchung (z. B. aus einer früheren Freigabe) zeigt die Glocke nicht.
    Notification.objects.create(user=anna, kind=Notification.Kind.REMINDER, key=f'departure:{train.pk}:{int(train.starts_at.timestamp())}',
                                area='reisen', topic='DEPARTURE', due_at=NOW, ref_id=trip.pk, source_id=train.pk)
    assert _bell(anna) == [] and len(_bell(ben)) == 1


# --------------------------------------------------------------------------- Nachholen und Aufräumen


@pytest.mark.django_db
def test_catch_up_after_outage_delivers_valid_and_counts_expired():
    anna = _user('anna')
    trip = _trip(anna)
    _flight(trip, NOW + timedelta(hours=1))                   # fällig vor 2 Stunden, Abflug noch nicht vorbei: nachholen
    _flight(trip, NOW - timedelta(minutes=30), title='TP 1')  # Abflug vorbei: verfallen
    stats = reminders.deliver_inapp(NOW)
    assert stats['created'] == 1 and stats['expired'] == 2  # Flug TP 1 und „Morgen geht’s los“ von gestern 18:00
    Notification.objects.update(created_at=NOW)
    shown = _bell(anna)
    assert len(shown) == 1 and shown[0]['reminder']['late'] is True  # „verspätet zugestellt“
    assert shown[0]['reminder']['title'] == 'Abflug um 10:00 Uhr'  # nicht mehr „in 3 Stunden“ (R2)


@pytest.mark.django_db
def test_old_entries_are_cleaned_up_after_60_days():
    anna = _user('anna')
    _flight(_trip(anna), NOW + timedelta(hours=3))
    reminders.deliver_inapp(NOW)
    Notification.objects.update(created_at=timezone.now() - timedelta(days=61))
    reminders.deliver_inapp(timezone.now())
    assert not Notification.objects.exists()


@pytest.mark.django_db
def test_dry_run_creates_nothing():
    anna = _user('anna')
    _flight(_trip(anna), NOW + timedelta(hours=3))
    assert reminders.deliver_inapp(NOW, dry_run=True)['created'] == 1
    assert not Notification.objects.exists()


# --------------------------------------------------------------------------- Datenschutz


@pytest.mark.django_db
def test_push_texts_carry_no_flight_number_or_booking_data():
    anna = _user('anna')
    _flight(_trip(anna), NOW + timedelta(hours=2, minutes=50), checkin_opens_at=NOW - timedelta(minutes=10),
            reference_hint='ABC123')
    found = due_reminders(NOW)
    assert {r.topic for r in found} == {'CHECKIN', 'DEPARTURE'}
    for r in found:
        assert 'TP571' not in r.body and 'TP571' not in r.title and 'ABC123' not in r.body
        assert r.url.startswith('/reisen/meine-reisen?trip=')


@pytest.mark.django_db
def test_command_reports_bell_line(capsys):
    from django.core.management import call_command

    anna = _user('anna')
    _flight(_trip(anna), timezone.now() + timedelta(hours=3))
    with mock.patch('reisen.push_reminders.webpush.enabled', return_value=False):
        call_command('send_push_notifications')
    out = capsys.readouterr().out
    assert 'Glocke (Reisen): 1 fällig, 1 zugestellt' in out


# --------------------------------------------------------------------------- Travel R2: Zone der Reise


@pytest.mark.django_db
def test_trip_start_uses_the_trips_own_zone():
    anna = _user('anna')
    _trip(anna, start=datetime(2027, 5, 11).date(), timezone='Asia/Tokyo')
    due = datetime(2027, 5, 10, 18, 0, tzinfo=ZoneInfo('Asia/Tokyo'))  # 09:00 UTC, 11:00 in Berlin
    assert reminders.deliver_inapp(due - timedelta(seconds=1))['created'] == 0
    assert reminders.deliver_inapp(due)['created'] == 1
    assert Notification.objects.get().due_at == due
    assert _bell(anna)[0]['reminder']['due_label'] == 'fällig 10.05., 18:00 Uhr Ortszeit Tokyo'


@pytest.mark.django_db
def test_trip_start_falls_back_to_first_flight_zone_then_server():
    anna = _user('anna')
    trip = _trip(anna, start=datetime(2027, 5, 11).date())
    ny = ZoneInfo('America/New_York')
    _flight(trip, datetime(2027, 5, 11, 9, 0, tzinfo=ny), tz='America/New_York', from_place='JFK')
    _flight(trip, datetime(2027, 5, 12, 9, 0, tzinfo=UTC), tz='UTC', title='später')
    due = datetime(2027, 5, 10, 18, 0, tzinfo=ny)
    assert reminders.deliver_inapp(due - timedelta(minutes=1))['created'] == 0
    assert reminders.deliver_inapp(due)['created'] == 1
    assert Notification.objects.get(topic='TRIP_START').due_at == due

    other = _trip(anna, start=datetime(2027, 6, 2).date(), title='Ohne Flug')
    home = datetime(2027, 6, 1, 18, 0, tzinfo=ZoneInfo('Europe/Berlin'))
    reminders.deliver_inapp(home)
    row = Notification.objects.get(topic='TRIP_START', ref_id=other.pk)
    assert row.due_at == home
    assert _bell(anna)[0]['reminder']['due_label'] == 'fällig 01.06., 18:00 Uhr'  # Serverzone: keine Ortsangabe


@pytest.mark.django_db
def test_trip_start_across_us_dst_in_trip_zone():
    anna = _user('anna')
    _trip(anna, start=datetime(2027, 3, 15).date(), timezone='America/New_York')  # Umstellung USA: 14.03.2027
    due_utc = datetime(2027, 3, 14, 22, 0, tzinfo=UTC)  # 18:00 EDT (UTC-4), nicht 23:00 wie in EST
    assert reminders.deliver_inapp(due_utc - timedelta(seconds=1))['created'] == 0
    assert reminders.deliver_inapp(due_utc)['created'] == 1


@pytest.mark.django_db
def test_trip_start_expires_at_midnight_in_trip_zone():
    anna = _user('anna')
    _trip(anna, start=datetime(2027, 5, 11).date(), timezone='Asia/Tokyo')
    midnight = datetime(2027, 5, 11, 0, 0, tzinfo=ZoneInfo('Asia/Tokyo'))
    stats = reminders.deliver_inapp(midnight)
    assert stats['created'] == 0 and stats['expired'] == 1
