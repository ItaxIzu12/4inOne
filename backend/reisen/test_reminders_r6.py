"""Travel R6: „Heute“, E-Mail und Erinnerungen (Glocke/Push) nutzen dieselben Regeln (reisen/due_rules.py).

Geprüft: Vorbereitungsaufgaben erscheinen in „Heute“ genau bei den Personen, die auch die Erinnerung bekommen
(zuständig, sonst nur mit Schreibrecht); eigene Erinnerungen (R5) stehen am Tag ihres Zeitpunkts in „Heute“ und in der
E-Mail – nur bei der Besitzerin, ohne Notiz, nicht für abgesagte Reisen; die Glocke räumt Zeilen gelöschter oder
verlassener Reisen sofort weg, nach 60 Tagen alle.
"""

from __future__ import annotations

from datetime import datetime, time, timedelta
from zoneinfo import ZoneInfo

import pytest
from allauth.account.models import EmailAddress
from django.contrib.auth import get_user_model
from django.core import mail
from django.utils import timezone
from rest_framework.test import APIClient

from connections.reminders import send_due_reminders
from core.models import Notification, UserPreference
from reisen import reminders
from reisen.models import Trip, TripParticipant, TripReminder, TripTask

pytestmark = pytest.mark.django_db
BERLIN = ZoneInfo('Europe/Berlin')


def _user(name):
    return get_user_model().objects.create_user(username=f'{name}@example.com', email=f'{name}@example.com', password='irrelevant-1A')


def _today(user):
    client = APIClient()
    client.force_authenticate(user)
    response = client.get('/api/v1/today/', {'timezone': 'Europe/Berlin'})
    assert response.status_code == 200
    return response.data['reisen']


def _trip(owner, editors=(), viewers=(), start_in=5):
    today = timezone.localdate()
    trip = Trip.objects.create(owner=owner, title='Lissabon', start_date=today + timedelta(days=start_in),
                               end_date=today + timedelta(days=start_in + 3), timezone='Europe/Berlin')
    TripParticipant.objects.create(trip=trip, user=owner, role=TripParticipant.Role.OWNER)
    for user in editors:
        TripParticipant.objects.create(trip=trip, user=user, role=TripParticipant.Role.EDITOR)
    for user in viewers:
        TripParticipant.objects.create(trip=trip, user=user, role=TripParticipant.Role.VIEWER)
    return trip


def test_prep_tasks_in_today_match_who_gets_the_reminder():
    anna, ben, vera = _user('anna'), _user('ben'), _user('vera')
    trip = _trip(anna, editors=[ben], viewers=[vera])
    today = timezone.localdate()
    open_task = TripTask.objects.create(trip=trip, title='Reisepass prüfen', due_date=today, due_time=time(0, 1))
    veras = TripTask.objects.create(trip=trip, title='Veras Aufgabe', due_date=today, due_time=time(0, 1), assignee=vera)

    titles = {name: {t['title'] for t in _today(user)['tasks']} for name, user in (('anna', anna), ('ben', ben), ('vera', vera))}
    assert titles == {'anna': {'Reisepass prüfen'}, 'ben': {'Reisepass prüfen'}, 'vera': {'Veras Aufgabe'}}

    # dieselbe Antwort von der Glocke (zugestellt am Fälligkeitstag kurz nach 00:01)
    reminders.deliver_inapp(datetime.combine(today, time(0, 3), tzinfo=BERLIN))
    bell = {}
    for row in Notification.objects.filter(kind=Notification.Kind.REMINDER, topic='PREP_TASK').select_related('user'):
        bell.setdefault(row.user.username.split('@')[0], set()).add(
            {open_task.pk: 'Reisepass prüfen', veras.pk: 'Veras Aufgabe'}[row.source_id])
    assert bell == titles


def test_own_reminders_of_today_in_today_and_in_the_email_only_for_the_owner():
    anna, ben = _user('anna'), _user('ben')
    EmailAddress.objects.create(user=anna, email=anna.email, verified=True, primary=True)
    UserPreference.objects.create(user=anna, reminder_email='daily')
    trip = _trip(anna, viewers=[ben])
    today = timezone.localdate()
    at = datetime.combine(today, time(21, 30), tzinfo=BERLIN)
    TripReminder.objects.create(trip=trip, owner=anna, title='Tickets aufs Handy', local_date=today, local_time=time(21, 30),
                                timezone='Europe/Berlin', remind_at=at, note='PIN 4711')
    tomorrow = at + timedelta(days=1)
    TripReminder.objects.create(trip=trip, owner=anna, title='Morgen erst', local_date=tomorrow.date(), local_time=time(21, 30),
                                timezone='Europe/Berlin', remind_at=tomorrow)

    events = _today(anna)['events']
    mine = [e for e in events if e.get('reminder')]
    assert [(e['title'], e['trip_title'], e['trip_id']) for e in mine] == [('Tickets aufs Handy', 'Lissabon', trip.pk)]
    assert 'PIN' not in str(events)
    assert not [e for e in _today(ben)['events'] if e.get('reminder')]

    send_due_reminders(today)
    body = mail.outbox[0].body
    assert '21:30  Erinnerung: Tickets aufs Handy (Lissabon)' in body
    assert 'PIN' not in body and 'Morgen erst' not in body

    trip.status = Trip.Status.CANCELLED
    trip.save()
    assert not [e for e in _today(anna)['events'] if e.get('reminder')]


def test_bell_cleanup_removes_rows_of_deleted_or_left_trips_and_old_rows():
    anna, ben = _user('anna'), _user('ben')
    trip, gone = _trip(anna, viewers=[ben]), _trip(anna)

    def row(user, trip_id, key):
        return Notification.objects.create(user=user, kind=Notification.Kind.REMINDER, key=key, area='reisen',
                                           topic='TRIP_START', ref_id=trip_id, due_at=timezone.now())

    keep = row(anna, trip.pk, 'a')
    left = row(ben, trip.pk, 'b')
    deleted = row(anna, gone.pk, 'c')
    old = row(anna, trip.pk, 'd')
    Notification.objects.filter(pk=old.pk).update(created_at=timezone.now() - timedelta(days=61))
    TripParticipant.objects.filter(trip=trip, user=ben).delete()
    gone.delete()

    assert reminders.cleanup() == 3
    assert list(Notification.objects.values_list('pk', flat=True)) == [keep.pk]
    assert {left.pk, deleted.pk, old.pk}.isdisjoint(Notification.objects.values_list('pk', flat=True))
    # der Lauf meldet die Zahl
    assert reminders.deliver_inapp()['removed'] == 0
