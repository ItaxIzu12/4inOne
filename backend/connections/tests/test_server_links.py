"""Jeder Link, den der Server erzeugt (Suche, Push, Glocke), steht in frontend/e2e/server-links.json – und jeder dort
aufgeführte entsteht wirklich. frontend/e2e/server-links.spec.ts öffnet dieselbe Liste im Browser und prüft, dass der
Eintrag aufgeht (V3-Audit § 7: L1 und L2 öffneten nur den Reiter, weil Server und Seite verschiedene Namen benutzten).

Ein neuer Link gehört in die Liste und bekommt dort sein Ziel."""

import json
import re
from datetime import datetime, timedelta
from datetime import timezone as dt_timezone
from decimal import Decimal
from pathlib import Path

import pytest
from django.contrib.auth import get_user_model
from rest_framework.test import APIClient

from core.models import Household, HouseholdMembership, Notification, PushSubscription
from finanzen.models import Category, SavingsGoal, Transaction
from haushalt import reminders as home_push
from haushalt.models import FolderEntry, MaintenancePlan
from haushalt.models import Task as HouseholdTask
from organisation import reminder_push as planner_push
from organisation.models import PersonalEvent, PersonalNote, PersonalTask, Reminder
from reisen import push_reminders as travel_push
from reisen import reminders as travel_bell
from reisen.models import TravelDocument, Trip, TripBooking, TripEvent, TripParticipant, TripTask

pytestmark = pytest.mark.django_db
LINKS = Path(__file__).resolve().parents[3] / 'frontend' / 'e2e' / 'server-links.json'
NOW = datetime(2027, 5, 10, 8, 0, tzinfo=dt_timezone.utc)
DAY = timedelta(days=1)


def shape(url: str) -> str:
    """„/reisen?trip=17“ → „/reisen?trip={id}“"""
    return re.sub(r'=\d+(?=&|$)', '={id}', url)


def listed(source: str) -> set[str]:
    return {row['url'] for row in json.loads(LINKS.read_text(encoding='utf-8')) if source in row['from'].split(':')[0]}


@pytest.fixture
def anna():
    user = get_user_model().objects.create_user(username='anna@example.com', email='anna@example.com', password='x')
    PushSubscription.objects.create(user=user, endpoint='https://push.example/anna', p256dh='k', auth='a')
    return user


@pytest.fixture
def home(anna):
    home = Household.objects.create(name='Zuhause')
    HouseholdMembership.objects.create(user=anna, household=home, role=HouseholdMembership.Role.ADMIN)
    return home


def test_every_search_link_is_listed(anna, home):
    today = NOW.date()
    PersonalTask.objects.create(owner=anna, title='Probe')
    PersonalEvent.objects.create(owner=anna, title='Probe', starts_at=NOW)
    PersonalNote.objects.create(owner=anna, title='Probe')
    HouseholdTask.objects.create(household=home, title='Probe')
    FolderEntry.objects.create(household=home, kind='geraet', name='Probe')
    FolderEntry.objects.create(household=home, kind='vertrag', name='Probe')
    Trip.objects.create(owner=anna, title='Probe', start_date=today, end_date=today)
    SavingsGoal.objects.create(owner=anna, title='Probe', target_amount=Decimal('5'), current_amount=Decimal('0'))
    Transaction.objects.create(owner=anna, type='EXPENSE', amount=Decimal('5'), datum=today, description='Probe',
                               category=Category.objects.create(owner=anna, name='X'))
    client = APIClient()
    client.force_authenticate(anna)
    links = [item['link'] for group in client.get('/api/v1/search/', {'q': 'probe'}).data['groups'] for item in group['items']]
    assert {shape(link['path'] + '?' + '&'.join(f'{k}={v}' for k, v in link['query'].items())) for link in links} == listed('Suche')


def _trip_with_every_reminder(anna):
    """Eine Reise, zu der jede Art Erinnerung innerhalb von zwei Tagen vor NOW + 1 Tag fällig wird."""
    start = NOW.date() + DAY
    trip = Trip.objects.create(owner=anna, title='Lissabon', start_date=start, end_date=start + 4 * DAY)
    TripParticipant.objects.create(trip=trip, user=anna, role=TripParticipant.Role.OWNER)
    departs = NOW + timedelta(hours=26)
    TripBooking.objects.create(trip=trip, kind=TripBooking.Kind.FLIGHT, title='Flug', from_place='FRA', to_place='LIS', start_tz='UTC',
                               start_date=departs.date(), start_time=departs.time(), starts_at=departs, created_by=anna,
                               checkin_opens_at=NOW - timedelta(minutes=10))
    TripEvent.objects.create(trip=trip, title='Fado', starts_at=NOW + timedelta(hours=30), timezone='UTC',
                             reservation=TripEvent.Reservation.NEEDED)
    TripTask.objects.create(trip=trip, title='Adapter kaufen', due_date=NOW.date())
    TravelDocument.objects.create(owner=anna, trip=trip, title='Reisepass', category='ID', valid_until=start + 60 * DAY,
                                  remind_days_before=60)
    return trip


def test_every_push_and_bell_link_is_listed(anna, home):
    task = PersonalTask.objects.create(owner=anna, title='Steuer', due_date=NOW.date())
    event = PersonalEvent.objects.create(owner=anna, title='Zahnarzt', starts_at=NOW + timedelta(hours=1), ends_at=NOW + timedelta(hours=2))
    Reminder.objects.create(owner=anna, task=task, minutes_before=0)
    Reminder.objects.create(owner=anna, event=event, minutes_before=60)
    HouseholdTask.objects.create(household=home, title='Müll', due_date=NOW.date(), reminder_offset_minutes=0, assigned_to=anna)
    device = FolderEntry.objects.create(household=home, kind='geraet', name='Heizung')
    MaintenancePlan.objects.create(entry=device, title='Wartung', mode=MaintenancePlan.Mode.ONCE, next_due=NOW.date(), reminder_days=0)
    _trip_with_every_reminder(anna)

    pushed, belled = set(), set()
    # Zwei Tage im Takt des 5-Minuten-Laufs wären 576 Läufe; das Fenster ist 30 Minuten breit, also reicht jede halbe Stunde
    for step in range(-48, 49):
        now = NOW + timedelta(minutes=30 * step)
        for due in (*planner_push.due_reminders(now), *home_push.due_reminders(now), *home_push.maintenance_reminders(now),
                    *travel_push.due_reminders(now)):
            pushed.add(shape(due.url))
        travel_bell.deliver_inapp(now)
        for notice in travel_bell.notices(anna, list(Notification.objects.filter(user=anna))).values():
            belled.add(shape(notice['link'] + '?' + '&'.join(f'{k}={v}' for k, v in notice['query'].items())))
    assert pushed == listed('Push')
    # Die Glocke nennt nur Reisen; ihre Adressen sind dieselben wie im Push
    assert belled == {url for url in listed('Push') if url.startswith('/reisen/')}
