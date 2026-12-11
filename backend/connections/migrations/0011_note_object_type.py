# Planner Phase 07 (docs/planner/07-notes.md § 6): Notiz als verknüpfbare Art (nur Auswahl und Prüfregel, keine Daten).

from django.conf import settings
from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('connections', '0010_object_type_project'),
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
    ]

    operations = [
        migrations.RemoveConstraint(
            model_name='connection',
            name='connection_source_type_valid',
        ),
        migrations.RemoveConstraint(
            model_name='connection',
            name='connection_target_type_valid',
        ),
        migrations.AlterField(
            model_name='connection',
            name='source_type',
            field=models.CharField(choices=[('TASK', 'Aufgabe'), ('CALENDAR_EVENT', 'Termin'), ('SAVINGS_GOAL', 'Sparziel'), ('HOUSEHOLD_TASK', 'Haushaltsaufgabe'), ('TRIP', 'Reise'), ('DEVICE', 'Gerät'), ('CONTRACT', 'Vertrag'), ('TRANSACTION', 'Transaktion'), ('PAYMENT_RULE', 'Wiederkehrende Zahlung'), ('BUDGET', 'Budget'), ('PROJECT', 'Projekt'), ('NOTE', 'Notiz')], max_length=20),
        ),
        migrations.AlterField(
            model_name='connection',
            name='target_type',
            field=models.CharField(choices=[('TASK', 'Aufgabe'), ('CALENDAR_EVENT', 'Termin'), ('SAVINGS_GOAL', 'Sparziel'), ('HOUSEHOLD_TASK', 'Haushaltsaufgabe'), ('TRIP', 'Reise'), ('DEVICE', 'Gerät'), ('CONTRACT', 'Vertrag'), ('TRANSACTION', 'Transaktion'), ('PAYMENT_RULE', 'Wiederkehrende Zahlung'), ('BUDGET', 'Budget'), ('PROJECT', 'Projekt'), ('NOTE', 'Notiz')], max_length=20),
        ),
        migrations.AddConstraint(
            model_name='connection',
            constraint=models.CheckConstraint(condition=models.Q(('source_type__in', ['TASK', 'CALENDAR_EVENT', 'SAVINGS_GOAL', 'HOUSEHOLD_TASK', 'TRIP', 'DEVICE', 'CONTRACT', 'TRANSACTION', 'PAYMENT_RULE', 'BUDGET', 'PROJECT', 'NOTE'])), name='connection_source_type_valid'),
        ),
        migrations.AddConstraint(
            model_name='connection',
            constraint=models.CheckConstraint(condition=models.Q(('target_type__in', ['TASK', 'CALENDAR_EVENT', 'SAVINGS_GOAL', 'HOUSEHOLD_TASK', 'TRIP', 'DEVICE', 'CONTRACT', 'TRANSACTION', 'PAYMENT_RULE', 'BUDGET', 'PROJECT', 'NOTE'])), name='connection_target_type_valid'),
        ),
    ]
