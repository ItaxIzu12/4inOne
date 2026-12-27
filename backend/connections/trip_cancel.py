"""Folgen einer abgesagten Reise (Travel TC7, docs/travel/TRAVEL_CONNECTION_ENGINE.md § 4).

„Was hängt an dieser Reise?“ – die Liste wird bei jedem Aufruf neu berechnet (Muster B2), nichts wird gespeichert.
Jede Folge hat einen eigenen Knopf; ohne Klick ändert sich in keinem anderen Bereich etwas:

* Vorbereitungsaufgaben im Haushalt → offene archivieren (`trip_home.remove`, wiederherstellbar).
* Offene Einkaufseinträge aus der Packliste → von der Einkaufsliste löschen (endgültig, daher mit Rückfrage).
* Eigene, verknüpfte Planner-Aufgaben → archivieren (samt Unteraufgaben, wiederherstellbar).
* Eigenes, verknüpftes Sparziel → pausieren (Gespartes und Verlauf bleiben, die Rate ist wieder frei).
* Eigene Buchungen in Finanzen → nur ansehen: bezahlt ist bezahlt, eine Erstattung trägt die Person selbst ein.

Rechte: Haushaltsfolgen sieht nur, wer die Reise bearbeiten darf, und nur für den eigenen Haushalt; Planner und
Finanzen zeigen ausschließlich eigene Daten. Was die Person nicht auslösen dürfte, steht nicht in der Liste.
Verknüpfungen bleiben bestehen, bis die Person sie trennt. Wird die Reise wieder aufgenommen, ist die Liste leer.
"""

from __future__ import annotations

from decimal import Decimal

from django.db import transaction

from connections import services, trip_home
from connections.models import HomeLinkAction, HomeLinkEvent, HomeLinkKind, ObjectType, TripExpenseBooking, TripHomeTask, TripShoppingItem
from connections.registry import KINDS, _euro
from connections.suggestions import _connected_ids, _visible_trip
from core.models import HouseholdMembership
from finanzen.models import SavingsGoal, Transaction
from haushalt import services as home_services
from haushalt.models import ShoppingItem, Task
from organisation.models import PersonalTask
from organisation.services import archive_task

MAX_ENTRIES = 5
NOT_CANCELLED = 'Die Reise ist nicht abgesagt – es gibt nichts aufzuräumen.'
GONE = 'Das ist schon erledigt oder gibt es nicht mehr.'


class TripCancelError(services.ConnectionRuleError):
    status = 409


def _count(n: int, one: str, many: str) -> str:
    return one if n == 1 else f'{n} {many}'


def _item(key: str, kind: str, area: str, title: str, reason: str, label: str, *, entries=(), confirm='', open_tab=None) -> dict:
    """`open_tab`: der Knopf öffnet nur einen Reiter der Reise. `confirm`: Rückfrage vor dem Ausführen."""
    return {'key': key, 'kind': kind, 'area': area, 'title': title, 'reason': reason, 'entries': list(entries)[:MAX_ENTRIES],
            'action': {'label': label, 'confirm': confirm, 'open_tab': open_tab}}


def _household_id(user, trip) -> int | None:
    """Der eigene Haushalt, wenn die Person die Reise bearbeiten darf und dort kein Kinderkonto ist."""
    membership = home_services.membership_for(user)
    if membership is None or membership.role == HouseholdMembership.Role.CHILD_ACCOUNT:
        return None
    return membership.household_id if KINDS[ObjectType.TRIP].editable(user).filter(pk=trip.pk).exists() else None


def _home_tasks(trip, household_id: int):
    ids = TripHomeTask.objects.filter(trip_id=trip.pk, household_id=household_id).values('task_id')
    return Task.objects.filter(pk__in=ids, household_id=household_id, is_done=False, archived_at__isnull=True).order_by('due_date', 'id')


def _shopping_items(trip, household_id: int):
    ids = TripShoppingItem.objects.filter(trip_id=trip.pk, household_id=household_id, bought_at__isnull=True).values('shopping_item_id')
    return ShoppingItem.objects.filter(pk__in=ids, shopping_list__household_id=household_id, is_checked=False).order_by('id')


def _planner_tasks(user, trip):
    return PersonalTask.objects.filter(owner=user, pk__in=_connected_ids(trip, ObjectType.TASK),
                                       status__in=PersonalTask.ACTIVE_STATUSES, archived_at__isnull=True).order_by('due_date', 'id')


def _goals(user, trip):
    return SavingsGoal.objects.filter(owner=user, pk__in=_connected_ids(trip, ObjectType.SAVINGS_GOAL), status='ACTIVE').order_by('id')


def _finance_item(user, trip) -> dict | None:
    ids = _connected_ids(trip, ObjectType.TRANSACTION) | set(
        TripExpenseBooking.objects.filter(owner=user, trip_id=trip.pk).values_list('transaction_id', flat=True))
    rows = list(Transaction.objects.filter(owner=user, pk__in=ids, currency='EUR', type__in=('EXPENSE', 'REFUND')).order_by('datum', 'id'))
    spent = [t for t in rows if t.type == 'EXPENSE']
    open_sum = sum((t.amount if t.type == 'EXPENSE' else -t.amount for t in rows), Decimal('0'))
    if open_sum <= 0:  # nichts gebucht oder alles erstattet
        return None
    return _item('finance', 'FINANCE', 'finanzen',
                 _count(len(spent), 'Eine Buchung in deinen Finanzen', 'Buchungen in deinen Finanzen'),
                 f'Noch nicht erstattet: {_euro(open_sum)}. Die Buchungen bleiben. Bekommst du Geld zurück, trag es bei den '
                 'Reisekosten als Erstattung ein.',
                 'Reisekosten öffnen', entries=[t.description for t in spent if t.description], open_tab='budget')


def _compute(user, trip) -> list[dict]:
    if trip.status != trip_home.CANCELLED:
        return []
    items = []
    household_id = _household_id(user, trip)
    if household_id is not None:
        if titles := list(_home_tasks(trip, household_id).values_list('title', flat=True)):
            items.append(_item(
                'home', 'HOME_TASKS', 'haushalt',
                _count(len(titles), 'Eine offene Vorbereitungsaufgabe', 'offene Vorbereitungsaufgaben'),
                'Sie stehen im Haushalt bei allen. Archivierte Aufgaben lassen sich dort wiederherstellen.',
                'Archivieren', entries=titles,
                confirm=_count(len(titles), 'Die Aufgabe für alle im Haushalt archivieren?', 'Aufgaben für alle im Haushalt archivieren?')))
        if names := list(_shopping_items(trip, household_id).values_list('name', flat=True)):
            items.append(_item(
                'shopping', 'SHOPPING', 'haushalt',
                _count(len(names), 'Ein offener Eintrag auf der Einkaufsliste', 'offene Einträge auf der Einkaufsliste'),
                'Aus der Packliste dieser Reise. Schon Gekauftes bleibt unverändert.',
                'Von der Liste löschen', entries=names,
                confirm=_count(len(names), 'Den Eintrag endgültig löschen?', 'Einträge endgültig löschen?')))
    for task in _planner_tasks(user, trip):
        items.append(_item(f'task:{task.pk}', 'PLANNER_TASK', 'organisation', f'Aufgabe „{task.title}“',
                           'Sie steht weiter offen in deinem Planner. Archiviert lässt sie sich dort wiederherstellen.', 'Archivieren'))
    for goal in _goals(user, trip):
        items.append(_item(f'goal:{goal.pk}', 'SAVINGS_GOAL', 'finanzen', f'Sparziel „{goal.title}“',
                           f'{_euro(goal.current_amount)} von {_euro(goal.target_amount)} gespart. Pausiert bleibt alles erhalten, '
                           'nur die Sparplanung rechnet nicht mehr damit.', 'Pausieren'))
    if finance := _finance_item(user, trip):
        items.append(finance)
    return items


def state(user, trip_id: int) -> dict:
    trip = _visible_trip(user, trip_id)
    return {'trip': trip.pk, 'cancelled': trip.status == trip_home.CANCELLED, 'items': _compute(user, trip)}


def _run(user, trip, key: str) -> str:
    kind, _, raw = key.partition(':')
    if key == 'home':
        trip_home.remove(user, trip.pk, None)
        return 'Die Vorbereitungsaufgaben sind archiviert.'
    if key == 'shopping':
        items = list(_shopping_items(trip, _household_id(user, trip)).select_for_update(of=('self',)).select_related('shopping_list'))
        for item in items:
            # Die Zuordnung zuerst, damit das Lösch-Signal keinen zweiten Verlaufseintrag („Ziel gelöscht“) schreibt
            TripShoppingItem.objects.filter(shopping_item_id=item.pk).delete()
            HomeLinkEvent.objects.create(owner=user, kind=HomeLinkKind.TRIP_SHOPPING, source_id=trip.pk, target_id=item.pk,
                                         action=HomeLinkAction.UNLINK)
            item.delete()
        for shopping_list in {i.shopping_list_id: i.shopping_list for i in items}.values():
            home_services.touch_list(shopping_list)
        return 'Die offenen Einträge sind von der Einkaufsliste gelöscht.'
    if kind == 'task':
        task = _planner_tasks(user, trip).select_for_update().filter(pk=int(raw)).first()
        if task is None:
            raise TripCancelError(GONE)
        archive_task(task)
        task.version += 1
        task.save()
        return f'„{task.title}“ ist im Planner archiviert.'
    goal = _goals(user, trip).select_for_update().filter(pk=int(raw)).first()
    if goal is None:
        raise TripCancelError(GONE)
    goal.status = 'PAUSED'
    goal.save(update_fields=['status'])
    return f'Das Sparziel „{goal.title}“ ist pausiert.'


def resolve(user, trip_id: int, key) -> dict:
    """Eine Folge ausführen. Die Liste wird vorher neu berechnet: nur was jetzt (noch) darin steht, lässt sich auslösen –
    ein zweiter Klick oder ein veralteter Schlüssel ändert nichts (409)."""
    with transaction.atomic():
        trip = _visible_trip(user, trip_id)
        if trip.status != trip_home.CANCELLED:
            raise TripCancelError(NOT_CANCELLED)
        item = next((i for i in _compute(user, trip) if i['key'] == key), None)
        if item is None or item['action']['open_tab']:
            raise TripCancelError(GONE)
        detail = _run(user, trip, item['key'])
    return {**state(user, trip_id), 'detail': detail}
