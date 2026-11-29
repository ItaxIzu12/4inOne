"""Finance V1: Migrationen 0025–0027 (finanzen) und 0007 (connections) vor und zurück mit Altdaten.

Abschlussprüfung 29.11.2026 (docs/FINANZEN_V1.md § 11 „Migration … vor/zurück auf Kopie mit Altdaten“): Bestehende
Buchungen, Sparziele und Verbindungen überleben beide Richtungen unverändert; die Rückrichtung ist möglich."""

from datetime import date
from decimal import Decimal

import pytest
from django.db import connection
from django.db.migrations.executor import MigrationExecutor


def _before_target():
    """connections 0006 heißt je nach Stand anders — den Vorgänger von 0007 aus dem Graphen nehmen."""
    graph = MigrationExecutor(connection).loader.graph
    parents = [p for p in graph.node_map[('connections', '0007_finance_v1_object_types')].parents if p.key[0] == 'connections']
    return [('finanzen', '0024_category_colors_veyora'), parents[0].key]


@pytest.mark.django_db(transaction=True)
def test_finance_v1_migrations_keep_old_data_both_ways():
    before = _before_target()
    executor = MigrationExecutor(connection)
    executor.migrate(before)
    old = executor.loader.project_state(before).apps
    User = old.get_model('auth', 'User')
    Transaction = old.get_model('finanzen', 'Transaction')
    SavingsGoal = old.get_model('finanzen', 'SavingsGoal')
    SavingsContribution = old.get_model('finanzen', 'SavingsContribution')
    Connection = old.get_model('connections', 'Connection')
    owner = User.objects.create(username='altkonto')
    tx = Transaction.objects.create(owner=owner, created_by=owner, type='EXPENSE', amount=Decimal('42.50'),
                                    datum=date(2026, 10, 3), description='Altbuchung')
    goal = SavingsGoal.objects.create(owner=owner, title='Rad', target_amount=Decimal('900'), current_amount=Decimal('300'))
    SavingsContribution.objects.create(owner=owner, goal=goal, amount=Decimal('100'), date=date(2026, 10, 1))
    Connection.objects.create(source_type='SAVINGS_GOAL', source_id=goal.pk, target_type='TASK', target_id=1,
                              relation_type='TASK_FOR', created_by=owner)

    # vorwärts auf den aktuellen Stand
    executor = MigrationExecutor(connection)
    leaves = executor.loader.graph.leaf_nodes()
    executor.migrate(leaves)
    new = executor.loader.project_state(leaves).apps
    tx_new = new.get_model('finanzen', 'Transaction').objects.get(pk=tx.pk)
    assert tx_new.amount == Decimal('42.50') and tx_new.description == 'Altbuchung' and tx_new.source == 'MANUAL'
    goal_new = new.get_model('finanzen', 'SavingsGoal').objects.get(pk=goal.pk)
    ledger = new.get_model('finanzen', 'SavingsContribution').objects.filter(goal_id=goal.pk)
    # Sparbuch-Invariante (D25): Stand = Summe der Buchungen
    assert sum((c.amount for c in ledger), Decimal('0')) == goal_new.current_amount == Decimal('300')
    assert new.get_model('connections', 'Connection').objects.filter(source_id=goal.pk).count() == 1

    # zurück: Altdaten bleiben, Rückrichtung läuft durch
    executor = MigrationExecutor(connection)
    executor.migrate(before)
    back = executor.loader.project_state(before).apps
    assert back.get_model('finanzen', 'Transaction').objects.get(pk=tx.pk).amount == Decimal('42.50')
    assert back.get_model('finanzen', 'SavingsGoal').objects.get(pk=goal.pk).current_amount == Decimal('300')
    assert back.get_model('connections', 'Connection').objects.filter(source_id=goal.pk).count() == 1

    MigrationExecutor(connection).migrate(MigrationExecutor(connection).loader.graph.leaf_nodes())
