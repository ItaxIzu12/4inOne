"""Ohne Fremdschlüssel gibt es kein ON DELETE CASCADE — deshalb räumen wir
Verbindungen auf, sobald eines der verbundenen Objekte gelöscht wird (auch bei
kaskadierenden Löschungen, etwa wenn ein Konto entfernt wird)."""

from django.db.models import Q
from django.db.models.signals import post_delete
from django.dispatch import receiver

from connections.models import Connection
from connections.registry import KINDS


def _remove_connections(kind_key: str):
    def handler(sender, instance, **kwargs):
        # Gerät und Vertrag teilen sich ein Modell: nur die eigene Art aufräumen.
        if any(getattr(instance, field) != value for field, value in KINDS[kind_key].base_filter):
            return
        Connection.objects.filter(
            Q(source_type=kind_key, source_id=instance.pk) | Q(target_type=kind_key, target_id=instance.pk)
        ).delete()

    return handler


for _key, _kind in KINDS.items():
    post_delete.connect(_remove_connections(_key), sender=_kind.model, weak=False, dispatch_uid=f'connections-{_key}')


# Connection Engine V2: abgeleitete Verbindungen hängen an ihrer Quelle — wird sie gelöscht, verschwinden sie (mit
# Protokolleintrag „Quelle gelöscht“). Echte Buchungen, Termine und Aufgaben sind davon nie betroffen.
def _remove_auto_links(kinds, only_kind=None):
    def handler(sender, instance, **kwargs):
        if only_kind is not None and getattr(instance, 'kind', None) != only_kind:
            return
        from connections import auto_links

        auto_links.remove_for_source(kinds, instance.pk)

    return handler


def _connect_auto_link_cleanup():
    from core.models import Household
    from finanzen.models import PaymentRule, SavingsGoal
    from haushalt.models import FolderEntry
    from reisen.models import Trip
    from connections.models import AutoKind

    post_delete.connect(_remove_auto_links([AutoKind.CONTRACT_FINANCE, AutoKind.CONTRACT_REMINDER], FolderEntry.Kind.CONTRACT),
                        sender=FolderEntry, weak=False, dispatch_uid='auto-links-contract')
    post_delete.connect(_remove_auto_links([AutoKind.DEVICE_MAINTENANCE], FolderEntry.Kind.DEVICE),
                        sender=FolderEntry, weak=False, dispatch_uid='auto-links-device')
    post_delete.connect(_remove_auto_links([AutoKind.TRIP_CALENDAR, AutoKind.TRIP_ITINERARY, AutoKind.TRIP_FINANCE, AutoKind.TRIP_ABSENCE]), sender=Trip, weak=False, dispatch_uid='auto-links-trip')
    post_delete.connect(_remove_auto_links([AutoKind.SAVINGS_REMINDER]), sender=SavingsGoal, weak=False, dispatch_uid='auto-links-goal')
    post_delete.connect(_remove_auto_links([AutoKind.PAYMENT_CALENDAR]), sender=PaymentRule, weak=False, dispatch_uid='auto-links-payment-rule')
    post_delete.connect(_remove_auto_links([AutoKind.HOUSEHOLD_TASKS]), sender=Household, weak=False, dispatch_uid='auto-links-household')


_connect_auto_link_cleanup()


# Reisen V2 E11: die Zuordnung Reiseausgabe → Buchung hängt an beiden Seiten. Ausgabe gelöscht → Zuordnung weg, die
# Buchung bleibt (das Geld ist trotzdem ausgegeben). Buchung hart gelöscht (nur mit dem Konto) → Zuordnung weg.
def _connect_trip_expense_booking_cleanup():
    from connections.models import TripExpenseBooking
    from finanzen.models import Transaction
    from reisen.models import TripExpense

    def expense_gone(sender, instance, **kwargs):
        TripExpenseBooking.objects.filter(expense_id=instance.pk).delete()

    def transaction_gone(sender, instance, **kwargs):
        TripExpenseBooking.objects.filter(transaction_id=instance.pk).delete()

    post_delete.connect(expense_gone, sender=TripExpense, weak=False, dispatch_uid='trip-expense-booking-expense')
    post_delete.connect(transaction_gone, sender=Transaction, weak=False, dispatch_uid='trip-expense-booking-transaction')


_connect_trip_expense_booking_cleanup()


# Home Phase 08 (docs/home/HOME_CONNECTION_LIFECYCLE.md): Wartung → Planner und Reise → Haushaltsvorbereitung ziehen
# synchron nach; gelöschte Quellen oder Ziele lösen nur die Zuordnung. Anschaffungsbuchungen hängen an Gegenstand und
# Buchung. Nie wird dabei ein Termin, eine Aufgabe oder eine Buchung gelöscht.
def _connect_home_phase08():
    from django.db.models.signals import post_save

    from connections.models import AssetPurchaseBooking
    from finanzen.models import Transaction
    from haushalt.models import FolderEntry, MaintenancePlan, Task
    from organisation.models import PersonalEvent
    from reisen.models import Trip

    def plan_saved(sender, instance, created, raw=False, **kwargs):
        if raw or created:
            return
        from connections import maintenance_planner

        maintenance_planner.plan_changed(instance)

    def plan_gone(sender, instance, **kwargs):
        from connections import maintenance_planner

        maintenance_planner.plan_deleted(instance.pk)

    def entry_saved(sender, instance, created, raw=False, **kwargs):
        if raw or created or instance.kind != FolderEntry.Kind.DEVICE:
            return
        from connections import maintenance_planner

        maintenance_planner.entry_changed(instance)

    def entry_gone(sender, instance, **kwargs):
        if instance.kind == FolderEntry.Kind.DEVICE:
            AssetPurchaseBooking.objects.filter(entry_id=instance.pk).delete()

    def event_gone(sender, instance, **kwargs):
        from connections import maintenance_planner

        maintenance_planner.event_deleted(instance.pk)

    def transaction_gone(sender, instance, **kwargs):
        AssetPurchaseBooking.objects.filter(transaction_id=instance.pk).delete()

    def trip_saved(sender, instance, created, raw=False, **kwargs):
        if raw or created:
            return
        from connections import trip_home

        trip_home.trip_changed(instance)

    def trip_gone(sender, instance, **kwargs):
        from connections import trip_home

        trip_home.trip_deleted(instance.pk)

    def task_gone(sender, instance, **kwargs):
        from connections import trip_home

        trip_home.task_deleted(instance.pk)

    post_save.connect(plan_saved, sender=MaintenancePlan, weak=False, dispatch_uid='home08-plan-saved')
    post_delete.connect(plan_gone, sender=MaintenancePlan, weak=False, dispatch_uid='home08-plan-gone')
    post_save.connect(entry_saved, sender=FolderEntry, weak=False, dispatch_uid='home08-entry-saved')
    post_delete.connect(entry_gone, sender=FolderEntry, weak=False, dispatch_uid='home08-entry-gone')
    post_delete.connect(event_gone, sender=PersonalEvent, weak=False, dispatch_uid='home08-event-gone')
    post_delete.connect(transaction_gone, sender=Transaction, weak=False, dispatch_uid='home08-transaction-gone')
    post_save.connect(trip_saved, sender=Trip, weak=False, dispatch_uid='home08-trip-saved')
    post_delete.connect(trip_gone, sender=Trip, weak=False, dispatch_uid='home08-trip-gone')
    post_delete.connect(task_gone, sender=Task, weak=False, dispatch_uid='home08-task-gone')


_connect_home_phase08()


def _connect_trip_shopping():
    """Travel TC5: Packliste → Einkaufsliste. Häkchen im Haushalt = gekauft (connections/trip_shopping.py)."""
    from django.db.models.signals import post_save

    from haushalt.models import ShoppingItem
    from reisen.models import PackingItem

    def shopping_saved(sender, instance, created, raw=False, **kwargs):
        if raw or created:
            return
        from connections import trip_shopping

        trip_shopping.shopping_item_saved(instance)

    def shopping_gone(sender, instance, **kwargs):
        from connections import trip_shopping

        trip_shopping.shopping_item_deleted(instance)

    def packing_gone(sender, instance, **kwargs):
        from connections import trip_shopping

        trip_shopping.packing_item_deleted(instance.pk)

    post_save.connect(shopping_saved, sender=ShoppingItem, weak=False, dispatch_uid='tc5-shopping-saved')
    post_delete.connect(shopping_gone, sender=ShoppingItem, weak=False, dispatch_uid='tc5-shopping-gone')
    post_delete.connect(packing_gone, sender=PackingItem, weak=False, dispatch_uid='tc5-packing-gone')


_connect_trip_shopping()
