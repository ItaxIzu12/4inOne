"""0022: `updated_at` übernimmt den Anlagezeitpunkt; neue Regeln brechen bei alten Verstößen ab, ohne Daten zu ändern."""

from decimal import Decimal

import pytest
from django.db import connection
from django.db.migrations.executor import MigrationExecutor

BEFORE = [('reisen', '0021_idea_household_sharing')]
AFTER = [('reisen', '0022_data_model_hardening')]


def _legacy(apps):
    User = apps.get_model('auth', 'User')
    Trip = apps.get_model('reisen', 'Trip')
    owner = User.objects.create(username='alt')
    trip = Trip._base_manager.create(owner=owner, title='Rom', destination='Rom', start_date='2027-05-01', end_date='2027-05-05', currency='EUR')
    return owner, trip


def _leaf():
    executor = MigrationExecutor(connection)
    executor.migrate(executor.loader.graph.leaf_nodes())


@pytest.mark.django_db(transaction=True)
def test_existing_rows_keep_their_data_and_get_updated_at_from_created_at():
    executor = MigrationExecutor(connection)
    executor.migrate(BEFORE)
    old = executor.loader.project_state(BEFORE).apps
    owner, trip = _legacy(old)
    TripBooking = old.get_model('reisen', 'TripBooking')
    TripExpense = old.get_model('reisen', 'TripExpense')
    TripParticipant = old.get_model('reisen', 'TripParticipant')
    booking = TripBooking.objects.create(trip=trip, kind='STAY', title='Hotel', start_date='2027-05-01',
                                         starts_at='2027-05-01T12:00:00Z', cost_amount=Decimal('280.00'), cost_currency='EUR')
    expense = TripExpense.objects.create(trip=trip, title='Zug', amount=Decimal('140.00'), currency='EUR', date='2027-05-01',
                                         category='TRANSPORT', amount_trip=Decimal('140.00'), rate_to_trip=1)
    participant = TripParticipant.objects.create(trip=trip, user=owner, role='OWNER')

    executor = MigrationExecutor(connection)
    executor.migrate(AFTER)
    new = executor.loader.project_state(AFTER).apps
    b = new.get_model('reisen', 'TripBooking').objects.get(pk=booking.pk)
    e = new.get_model('reisen', 'TripExpense').objects.get(pk=expense.pk)
    p = new.get_model('reisen', 'TripParticipant').objects.get(pk=participant.pk)
    assert (b.title, b.cost_amount, b.cost_currency) == ('Hotel', Decimal('280.00'), 'EUR')
    assert (e.amount, e.currency, e.amount_trip) == (Decimal('140.00'), 'EUR', Decimal('140.00'))
    assert b.updated_at == b.created_at and e.updated_at == e.created_at and p.updated_at == p.added_at
    _leaf()


@pytest.mark.django_db(transaction=True)
def test_a_violating_old_row_stops_the_migration_without_changing_anything():
    executor = MigrationExecutor(connection)
    executor.migrate(BEFORE)
    old = executor.loader.project_state(BEFORE).apps
    _, trip = _legacy(old)
    TripBooking = old.get_model('reisen', 'TripBooking')
    bad = TripBooking.objects.create(trip=trip, kind='STAY', title='Ohne Währung', start_date='2027-05-01',
                                     starts_at='2027-05-01T12:00:00Z', cost_amount=Decimal('99.00'), cost_currency='')

    with pytest.raises(RuntimeError, match='Buchung mit Betrag ohne Währung: 1'):
        MigrationExecutor(connection).migrate(AFTER)

    executor = MigrationExecutor(connection)
    assert ('reisen', '0022_data_model_hardening') not in executor.loader.applied_migrations
    row = executor.loader.project_state(BEFORE).apps.get_model('reisen', 'TripBooking').objects.get(pk=bad.pk)
    assert (row.cost_amount, row.cost_currency) == (Decimal('99.00'), '')
    row.delete()
    _leaf()
