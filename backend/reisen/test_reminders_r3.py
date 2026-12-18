"""Travel R3: neue Erinnerungsarten aus vorhandenen Daten (docs/travel/TRAVEL_NOTIFICATION_RULES.md § 2 und § 5).

Hotel-Check-in/-out, Mietwagen, Programmpunkte (auch „Reservierung nötig“), Vorbereitungsaufgaben, Dokumente und
Abfahrt für Bus, Fähre und Transfer. Geprüft: Fälligkeit in Ortszeit und über die Sommerzeit, Gültigkeit beim
Nachholen, geänderte Termine, Lebenszyklus, Empfänger und Rechte, und dass die neuen Arten standardmäßig nicht per Push
gehen (seit R4 schaltbar, reisen/test_reminder_settings.py).
"""

from __future__ import annotations

from datetime import date, datetime, time, timedelta
from datetime import timezone as dt_timezone
from unittest import mock
from zoneinfo import ZoneInfo

import pytest
from django.contrib.auth import get_user_model
from rest_framework.test import APIClient

from core.models import Notification, PushSubscription
from reisen import reminders
from reisen.models import Trip, TripBooking, TripEvent, TripParticipant, TripTask, TravelDocument
from reisen.push_reminders import send_due

UTC = dt_timezone.utc
NOW = datetime(2027, 5, 10, 8, 0, tzinfo=UTC)

pytestmark = pytest.mark.django_db


def _user(name):
    return get_user_model().objects.create_user(username=f'{name}@example.com', email=f'{name}@example.com', password='irrelevant-1A')


def _trip(owner, viewers=(), editors=(), start=date(2027, 5, 11), days=5, **extra):
    trip = Trip.objects.create(owner=owner, title='Lissabon', start_date=start, end_date=start + timedelta(days=days), **extra)
    TripParticipant.objects.create(trip=trip, user=owner, role=TripParticipant.Role.OWNER)
    for user in viewers:
        TripParticipant.objects.create(trip=trip, user=user, role=TripParticipant.Role.VIEWER)
    for user in editors:
        TripParticipant.objects.create(trip=trip, user=user, role=TripParticipant.Role.EDITOR)
    return trip


def _local(day, clock, tz):
    return datetime.combine(day, clock or time(0), tzinfo=ZoneInfo(tz))


def _booking(trip, kind, day, clock=None, tz='Europe/Lisbon', end_day=None, end_clock=None, **extra):
    fields = dict(trip=trip, kind=kind, title=extra.pop('title', 'Casa Lisboa'), start_date=day, start_time=clock, start_tz=tz,
                  starts_at=_local(day, clock, tz), status=TripBooking.Status.CONFIRMED, created_by=trip.owner)
    if end_day:
        fields.update(end_date=end_day, end_time=end_clock, end_tz=tz, ends_at=_local(end_day, end_clock, tz))
    fields.update(extra)
    return TripBooking.objects.create(**fields)


def _event(trip, starts, tz='Europe/Lisbon', **extra):
    return TripEvent.objects.create(trip=trip, title=extra.pop('title', 'Fado im Alfama'), starts_at=starts, timezone=tz,
                                    location=extra.pop('location', 'Alfama'), **extra)


def _keys():
    return {(n.user.username.split('@')[0], n.topic) for n in Notification.objects.select_related('user')}


def _bell(user) -> dict[str, dict]:
    client = APIClient()
    client.force_authenticate(user)
    items = client.get('/api/v1/notifications/').json()['items']
    return {item['reminder']['topic']: item['reminder'] for item in items if item['kind'] == 'REMINDER'}


@pytest.fixture(autouse=True)
def _no_push_keys(settings):
    settings.VAPID_PRIVATE_KEY = ''


# --------------------------------------------------------------------------- Unterkunft


def test_hotel_checkin_with_time_three_hours_before_in_local_time_only_if_booked():
    anna, ben = _user('anna'), _user('ben')
    trip = _trip(anna, viewers=[ben])
    # Check-in 15:00 Tokio (06:00 UTC) → fällig 12:00 Tokio = 03:00 UTC
    stay = _booking(trip, TripBooking.Kind.STAY, date(2027, 5, 10), time(15, 0), tz='Asia/Tokyo', to_place='Tokio')
    _booking(trip, TripBooking.Kind.STAY, date(2027, 5, 10), time(15, 0), tz='Asia/Tokyo', status=TripBooking.Status.PLANNED)
    _booking(trip, TripBooking.Kind.STAY, date(2027, 5, 10), time(15, 0), tz='Asia/Tokyo', status=TripBooking.Status.CANCELLED)

    assert reminders.deliver_inapp(datetime(2027, 5, 10, 2, 55, tzinfo=UTC))['created'] == 0
    reminders.deliver_inapp(datetime(2027, 5, 10, 3, 0, tzinfo=UTC))

    assert _keys() == {('anna', 'STAY_IN'), ('ben', 'STAY_IN')}
    notice = _bell(ben)['STAY_IN']
    assert notice['title'] == 'Check-in in der Unterkunft' and notice['icon'] == 'bed'
    assert notice['text'] == 'Casa Lisboa am 10.05. um 15:00 Uhr.'
    assert notice['due_label'] == 'fällig 10.05., 12:00 Ortszeit Tokio'
    assert notice['query'] == {'trip': trip.pk, 'tab': 'buchungen'}
    assert Notification.objects.filter(source_id=stay.pk).count() == 2


def test_hotel_without_times_evening_before_and_checkout_at_eight_valid_until_end_of_day():
    anna = _user('anna')
    trip = _trip(anna)
    _booking(trip, TripBooking.Kind.STAY, date(2027, 5, 11), end_day=date(2027, 5, 14), title='Ryokan')
    # Vortag 18:00 Lissabon (WEST, UTC+1) = 17:00 UTC
    reminders.deliver_inapp(datetime(2027, 5, 10, 17, 0, tzinfo=UTC))
    assert ('anna', 'STAY_IN') in _keys()  # dazu „Morgen geht’s los“ zur selben Zeit
    assert _bell(anna)['STAY_IN']['text'] == 'Ryokan am 11.05.'
    assert _bell(anna)['STAY_IN']['due_label'] == 'fällig 10.05., 18:00 Ortszeit Lisbon'

    # Check-out 08:00 Lissabon = 07:00 UTC; nach 6 Stunden Ausfall noch gültig (bis Ende des Tages), verspätet markiert
    stats = reminders.deliver_inapp(datetime(2027, 5, 14, 13, 0, tzinfo=UTC))
    assert stats['created'] == 1
    Notification.objects.filter(topic='STAY_OUT').update(created_at=datetime(2027, 5, 14, 13, 0, tzinfo=UTC))  # Zeit des Laufs
    out = _bell(anna)['STAY_OUT']
    assert out['due_label'] == 'fällig 14.05., 08:00 Ortszeit Lisbon' and out['late'] is True
    # am nächsten Tag verfallen
    Notification.objects.all().delete()
    assert reminders.deliver_inapp(datetime(2027, 5, 15, 0, 30, tzinfo=UTC))['created'] == 0


def test_private_stay_only_for_its_creator():
    anna, ben = _user('anna'), _user('ben')
    trip = _trip(anna, viewers=[ben])
    _booking(trip, TripBooking.Kind.STAY, date(2027, 5, 10), time(15, 0), visibility=TripBooking.Visibility.PRIVATE, created_by=ben)
    reminders.deliver_inapp(datetime(2027, 5, 10, 11, 0, tzinfo=UTC))
    assert _keys() == {('ben', 'STAY_IN')}


# --------------------------------------------------------------------------- Mietwagen und Abfahrt


def test_car_rental_pickup_and_dropoff_one_hour_before():
    anna = _user('anna')
    trip = _trip(anna)
    _booking(trip, TripBooking.Kind.CAR_RENTAL, date(2027, 5, 10), time(10, 0), end_day=date(2027, 5, 12), end_clock=time(18, 0),
             title='Fiat 500', from_place='Flughafen LIS', to_place='Porto')
    reminders.deliver_inapp(datetime(2027, 5, 10, 8, 0, tzinfo=UTC))  # 09:00 Lissabon
    assert _bell(anna)['CAR_PICKUP']['text'] == 'Fiat 500 um 10:00 Uhr in Flughafen LIS.'
    reminders.deliver_inapp(datetime(2027, 5, 12, 16, 0, tzinfo=UTC))  # 17:00 Lissabon
    drop = _bell(anna)['CAR_DROPOFF']
    assert drop['title'] == 'Mietwagen zurückgeben' and drop['text'] == 'Fiat 500 um 18:00 Uhr in Porto.'


def test_bus_ferry_and_transfer_depart_reminder_one_hour_before():
    anna = _user('anna')
    trip = _trip(anna)
    ferry = _booking(trip, TripBooking.Kind.FERRY, date(2027, 5, 10), time(10, 0), title='Fähre', from_place='Cais do Sodré',
                     to_place='Cacilhas')
    reminders.deliver_inapp(datetime(2027, 5, 10, 7, 55, tzinfo=UTC))  # 08:55 Lissabon: noch nicht
    assert _keys() == set()
    reminders.deliver_inapp(datetime(2027, 5, 10, 8, 0, tzinfo=UTC))
    notice = _bell(anna)['DEPARTURE']
    assert notice['title'] == 'Abfahrt in 1 Stunde' and notice['icon'] == 'ship'
    assert notice['text'] == 'Fähre Cais do Sodré → Cacilhas um 10:00 Uhr Ortszeit Cais do Sodré.'
    assert Notification.objects.get().source_id == ferry.pk


# --------------------------------------------------------------------------- Programmpunkte


def test_event_one_hour_before_and_reservation_needed_evening_before_across_us_dst():
    anna, ben = _user('anna'), _user('ben')
    trip = _trip(anna, viewers=[ben], start=date(2027, 3, 13))
    ny = ZoneInfo('America/New_York')
    # Sommerzeit beginnt am 14.03.2027; Abendessen am 14.03. 19:00 EDT (UTC−4) = 23:00 UTC
    dinner = _event(trip, datetime(2027, 3, 14, 19, 0, tzinfo=ny), tz='America/New_York', title='Dinner', location='Brooklyn',
                    reservation=TripEvent.Reservation.NEEDED)
    _event(trip, datetime(2027, 3, 14, 12, 0, tzinfo=ny), tz='America/New_York', title='Ohne Uhrzeit', untimed=True)
    # Vortag 18:00 EST (UTC−5) = 23:00 UTC am 13.03.
    reminders.deliver_inapp(datetime(2027, 3, 13, 23, 0, tzinfo=UTC))
    res = _bell(ben)['EVENT_RESERVATION']
    assert res['title'] == 'Reservierung noch offen'
    assert res['due_label'] == 'fällig 13.03., 18:00 Ortszeit Brooklyn'
    # 1 Stunde vorher: 18:00 EDT = 22:00 UTC am 14.03.
    reminders.deliver_inapp(datetime(2027, 3, 14, 22, 0, tzinfo=UTC))
    event = _bell(ben)['EVENT']
    assert event['text'] == 'Dinner um 19:00 Uhr · Brooklyn.' and event['query']['tab'] == 'ablauf'
    assert Notification.objects.filter(topic='EVENT').count() == 2  # Anna und Ben, der Eintrag ohne Uhrzeit nicht
    assert dinner.pk in set(Notification.objects.values_list('source_id', flat=True))


def test_moved_event_gives_one_new_reminder_and_hides_the_old_one():
    anna = _user('anna')
    trip = _trip(anna)
    event = _event(trip, datetime(2027, 5, 10, 9, 0, tzinfo=UTC))
    reminders.deliver_inapp(datetime(2027, 5, 10, 8, 0, tzinfo=UTC))
    assert 'EVENT' in _bell(anna)
    event.starts_at = datetime(2027, 5, 10, 11, 0, tzinfo=UTC)
    event.save()
    assert _bell(anna) == {}  # alte Zeit passt nicht mehr
    reminders.deliver_inapp(datetime(2027, 5, 10, 10, 0, tzinfo=UTC))
    reminders.deliver_inapp(datetime(2027, 5, 10, 10, 5, tzinfo=UTC))  # zweiter Lauf: nichts doppelt
    assert Notification.objects.filter(topic='EVENT').count() == 2
    assert _bell(anna)['EVENT']['text'] == 'Fado im Alfama um 12:00 Uhr · Alfama.'


# --------------------------------------------------------------------------- Vorbereitung


def test_prep_task_goes_to_assignee_or_to_editors_and_stops_when_done():
    anna, ben, cleo = _user('anna'), _user('ben'), _user('cleo')
    trip = _trip(anna, viewers=[ben], editors=[cleo], timezone='Europe/Lisbon')
    assigned = TripTask.objects.create(trip=trip, title='Adapter kaufen', due_date=date(2027, 5, 10), assignee=ben)
    open_task = TripTask.objects.create(trip=trip, title='Pässe prüfen', due_date=date(2027, 5, 10))
    TripTask.objects.create(trip=trip, title='Erledigt', due_date=date(2027, 5, 10), status=TripTask.Status.DONE)
    # 09:00 Lissabon = 08:00 UTC
    reminders.deliver_inapp(datetime(2027, 5, 10, 8, 0, tzinfo=UTC))
    got = {(n.user.username.split('@')[0], n.source_id) for n in Notification.objects.select_related('user')}
    assert got == {('ben', assigned.pk), ('anna', open_task.pk), ('cleo', open_task.pk)}
    notice = _bell(ben)['PREP_TASK']
    assert notice['text'] == 'Adapter kaufen – fällig am 10.05.' and notice['query']['tab'] == 'planung'
    assigned.status = TripTask.Status.DONE
    assigned.save()
    assert _bell(ben) == {}


def test_prep_task_with_time_due_then_in_trip_zone():
    anna = _user('anna')
    trip = _trip(anna, timezone='Asia/Tokyo')
    TripTask.objects.create(trip=trip, title='Check-in', due_date=date(2027, 5, 10), due_time=time(18, 0))
    reminders.deliver_inapp(datetime(2027, 5, 10, 8, 55, tzinfo=UTC))  # 17:55 Tokio
    assert _keys() == set()
    reminders.deliver_inapp(datetime(2027, 5, 10, 9, 0, tzinfo=UTC))
    assert _bell(anna)['PREP_TASK']['text'] == 'Check-in – fällig heute um 18:00 Uhr.'


# --------------------------------------------------------------------------- Dokumente


def test_document_expiring_during_trip_reminds_owner_only_thirty_days_before(settings):
    settings.TIME_ZONE = 'Europe/Berlin'
    anna, ben = _user('anna'), _user('ben')
    trip = _trip(anna, viewers=[ben], start=date(2027, 6, 9), days=10)
    TravelDocument.objects.create(owner=ben, trip=trip, title='Reisepass Ben', category='ID', valid_until=date(2027, 6, 12))
    TravelDocument.objects.create(owner=anna, trip=trip, title='Reisepass Anna', category='ID', valid_until=date(2030, 1, 1))
    # 30 Tage vor dem 09.06. = 10.05., 09:00 Berlin (CEST) = 07:00 UTC
    reminders.deliver_inapp(datetime(2027, 5, 10, 7, 0, tzinfo=UTC))
    assert _keys() == {('ben', 'DOCUMENT')}
    notice = _bell(ben)['DOCUMENT']
    assert notice['text'] == 'Reisepass Ben läuft vor dem Ende der Reise ab (gültig bis 12.06.2027).'
    assert notice['icon'] == 'file-text' and notice['query']['tab'] == 'dokumente'
    assert _bell(anna) == {}


def test_document_with_own_lead_time_and_none_after_trip_end(settings):
    settings.TIME_ZONE = 'Europe/Berlin'
    anna = _user('anna')
    trip = _trip(anna, start=date(2027, 5, 20), days=10)
    TravelDocument.objects.create(owner=anna, trip=trip, title='Versicherung', valid_until=date(2027, 5, 24), remind_days_before=14)
    TravelDocument.objects.create(owner=anna, trip=trip, title='Visum', valid_until=date(2027, 7, 1), remind_days_before=14)
    reminders.deliver_inapp(datetime(2027, 5, 10, 7, 0, tzinfo=UTC))  # 24.05. − 14 = 10.05.
    assert _bell(anna)['DOCUMENT']['text'] == 'Versicherung läuft vor dem Ende der Reise ab (gültig bis 24.05.2027).'
    # Visum: fällig wäre der 17.06., nach Reiseende (30.05.) – nichts zugestellt
    Notification.objects.all().delete()
    assert reminders.deliver_inapp(datetime(2027, 6, 17, 7, 0, tzinfo=UTC))['created'] == 0


# --------------------------------------------------------------------------- Lebenszyklus und Push


def test_cancelled_trip_gives_nothing_and_hides_existing():
    anna = _user('anna')
    trip = _trip(anna)
    _event(trip, datetime(2027, 5, 10, 9, 0, tzinfo=UTC))
    reminders.deliver_inapp(datetime(2027, 5, 10, 8, 0, tzinfo=UTC))
    trip.status = Trip.Status.CANCELLED
    trip.save()
    assert _bell(anna) == {}
    Notification.objects.all().delete()
    assert reminders.deliver_inapp(datetime(2027, 5, 10, 8, 0, tzinfo=UTC))['created'] == 0


def test_new_kinds_stay_in_the_bell_only_departure_by_bus_also_as_push(settings):
    anna = _user('anna')
    PushSubscription.objects.create(user=anna, endpoint='https://push.example/1', p256dh='k', auth='a')
    trip = _trip(anna)
    _event(trip, datetime(2027, 5, 10, 9, 0, tzinfo=UTC))
    _booking(trip, TripBooking.Kind.STAY, date(2027, 5, 10), time(11, 0), tz='UTC')
    _booking(trip, TripBooking.Kind.BUS, date(2027, 5, 10), time(9, 0), tz='UTC', title='Bus', from_place='Lissabon', to_place='Sintra')
    bodies = []
    with mock.patch('reisen.push_reminders.webpush.enabled', return_value=True), \
            mock.patch('reisen.push_reminders.deliver', side_effect=lambda sub, payload, urgency: bodies.append(payload) or True):
        stats = send_due(datetime(2027, 5, 10, 8, 0, tzinfo=UTC))
    # R4: alle drei sind fällig, aber Programmpunkt und Unterkunft stehen standardmäßig auf „Push aus“
    assert stats == {'due': 3, 'sent': 1, 'skipped': 0, 'failed': 0, 'expired': 0}
    text = bodies[0].decode()
    assert 'Abfahrt in 1 Stunde' in text and 'Lissabon → Sintra' in text
