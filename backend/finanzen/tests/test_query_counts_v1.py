"""Abschlussprüfung 29.11.2026: keine Abfrage je Eintrag (N+1) in Monatsübersicht, Zeitraum, Liste und abgeleitetem
Kalender — die Zahl der Datenbankabfragen bleibt gleich, ob eine oder acht verknüpfte Reisen, Regeln und Ziele."""

from datetime import timedelta
from decimal import Decimal

import pytest
from django.contrib.auth import get_user_model
from django.db import connection
from django.test.utils import CaptureQueriesContext
from django.utils import timezone
from rest_framework.test import APIClient

from connections.models import AutoKind, AutoLink, Connection
from finanzen.models import PaymentRule, SavingsGoal, Transaction
from reisen.models import Trip

pytestmark = pytest.mark.django_db


def _world(n: int):
    user = get_user_model().objects.create_user(username=f'q{n}@example.com', email=f'q{n}@example.com', password='irrelevant-1A')
    today = timezone.localdate()
    for i in range(n):
        trip = Trip.objects.create(owner=user, title=f'Reise {i}', start_date=today + timedelta(days=3), end_date=today + timedelta(days=5),
                                   budget_amount=Decimal('500'))
        AutoLink.objects.create(owner=user, kind=AutoKind.TRIP_FINANCE, source_id=trip.pk)
        tx = Transaction.objects.create(owner=user, created_by=user, type='EXPENSE', amount=Decimal('10'), datum=today, description=f'Kosten {i}')
        Connection.objects.create(source_type='TRIP', source_id=trip.pk, target_type='TRANSACTION', target_id=tx.pk,
                                  relation_type='FUNDED_BY', created_by=user)
        rule = PaymentRule.objects.create(owner=user, title=f'Regel {i}', amount=Decimal('5'), anchor_date=today)
        AutoLink.objects.create(owner=user, kind=AutoKind.PAYMENT_CALENDAR, source_id=rule.pk)
        SavingsGoal.objects.create(owner=user, title=f'Ziel {i}', target_amount=Decimal('100'))
    client = APIClient()
    client.force_authenticate(user)
    return client, today


def _counts(n: int) -> dict[str, int]:
    client, today = _world(n)
    urls = {
        'summary': ('/api/v1/finanzen/private/summary/', {'month': today.strftime('%Y-%m')}),
        'range': ('/api/v1/finanzen/private/summary/range/', {'from': today.isoformat(), 'to': (today + timedelta(days=6)).isoformat()}),
        'list': ('/api/v1/finanzen/private/transactions/', {}),
        'calendar': ('/api/v1/connections/auto/calendar/', {'start': today.isoformat(), 'end': (today + timedelta(days=30)).isoformat()}),
    }
    out = {}
    for name, (url, params) in urls.items():
        with CaptureQueriesContext(connection) as queries:
            assert client.get(url, params).status_code == 200
        out[name] = len(queries)
    return out


def test_query_counts_do_not_grow_with_the_number_of_linked_entries():
    one, eight = _counts(1), _counts(8)
    assert one == eight, (one, eight)
    assert eight['summary'] <= 80  # Obergrenze, damit Mehrarbeit auffällt (heute 74, v. a. Vorausschau 12 Monate)
