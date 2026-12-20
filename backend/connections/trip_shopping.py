"""Packliste → Einkaufsliste (Travel TC5, docs/travel/TRAVEL_CONNECTION_ENGINE.md § 4).

Die Person markiert Packlisten-Punkte als „muss ich kaufen“ (`PackingItem.to_buy`) und wählt „Auf Einkaufsliste“.
Je Punkt entsteht ein `ShoppingItem` auf der Standardliste des eigenen Haushalts – nie doppelt (`TripShoppingItem`,
Datenbank-Constraint, auch bei zwei Klicks gleichzeitig). Keine Automatik: ohne Klick passiert nichts.

Lebenszyklus:
* Eintrag im Haushalt abgehakt → in Reisen „gekauft“; Haken zurückgenommen → wieder „auf der Einkaufsliste“.
* Einkauf abgeschlossen (abgehakte Einträge werden entfernt) → bleibt „gekauft“.
* Offener Eintrag im Haushalt gelöscht → Zuordnung entfällt, der Punkt lässt sich wieder hinzufügen.
* Packlisten-Punkt oder Reise gelöscht → Zuordnung entfällt; der Einkaufseintrag bleibt (Haushaltsdaten werden nie
  still gelöscht).
"""

from __future__ import annotations

import logging

from django.db import IntegrityError, transaction
from django.utils import timezone

from connections import services
from connections.models import HomeLinkAction, HomeLinkEvent, HomeLinkKind, ObjectType, TripShoppingItem
from connections.registry import KINDS
from haushalt import services as home_services
from haushalt.models import ShoppingItem
from reisen.models import PackingItem

logger = logging.getLogger(__name__)
KIND = HomeLinkKind.TRIP_SHOPPING
MAX_BATCH = 100
NO_HOUSEHOLD = 'Du bist in keinem Haushalt – lege erst einen an, dann gibt es eine Einkaufsliste.'
NO_EDIT = 'Nur wer die Reise bearbeiten darf, kann Sachen auf die Einkaufsliste setzen.'


class TripShoppingError(Exception):
    def __init__(self, message: str, status: int = 400):
        super().__init__(message)
        self.message = message
        self.status = status


def _log(user, trip_id: int, action: str, shopping_item_id: int | None) -> None:
    HomeLinkEvent.objects.create(owner=user, kind=KIND, source_id=trip_id, target_id=shopping_item_id, action=action)


def _trip(user, trip_id: int, *, edit: bool):
    queryset = KINDS[ObjectType.TRIP].editable(user) if edit else KINDS[ObjectType.TRIP].visible(user)
    trip = queryset.filter(pk=trip_id).first()
    if trip is None:
        if edit and KINDS[ObjectType.TRIP].visible(user).filter(pk=trip_id).exists():
            raise TripShoppingError(NO_EDIT, 403)
        raise TripShoppingError(services.OBJECT_NOT_FOUND, 404)
    return trip


def _status(record: TripShoppingItem, items: dict[int, ShoppingItem]) -> str:
    if record.bought_at is not None:
        return 'bought'
    item = items.get(record.shopping_item_id or 0)
    return 'bought' if item is not None and item.is_checked else 'on_list'


def state(user, trip_id: int) -> dict:
    """Je verknüpftem Packlisten-Punkt: auf der Einkaufsliste oder gekauft. Drei Abfragen, nie je Punkt."""
    trip = _trip(user, trip_id, edit=False)
    membership = home_services.membership_for(user)
    can_edit = KINDS[ObjectType.TRIP].editable(user).filter(pk=trip.pk).exists()
    records = list(TripShoppingItem.objects.filter(trip_id=trip.pk))
    items = {i.pk: i for i in ShoppingItem.objects.filter(pk__in=[r.shopping_item_id for r in records if r.shopping_item_id])
             .select_related('shopping_list')}
    linked = {r.packing_item_id for r in records}
    to_buy = PackingItem.objects.filter(trip_id=trip.pk, to_buy=True).exclude(pk__in=linked).count()
    problem = '' if can_edit else NO_EDIT
    if not problem and membership is None:
        problem = NO_HOUSEHOLD
    rows = []
    for record in records:
        item = items.get(record.shopping_item_id or 0)
        own = membership is not None and record.household_id == membership.household_id
        rows.append({
            'packing_item': record.packing_item_id,
            'status': _status(record, items),
            # Name der Liste nur für den eigenen Haushalt – fremde Haushalte bleiben unsichtbar
            'list_name': item.shopping_list.name if item is not None and own else '',
        })
    return {
        'trip': trip.pk,
        'available': not problem,
        'problem': problem,
        'to_buy_open': to_buy,
        'items': rows,
    }


def add(user, trip_id: int, packing_ids: list | None) -> tuple[dict, list[dict]]:
    """„Auf Einkaufsliste“: ohne Auswahl alle markierten Punkte ohne Eintrag, sonst die genannten (sie gelten dann als
    „muss ich kaufen“). Ergebnis je Punkt: created · exists (stand schon auf einer Liste, nichts geändert)."""
    trip = _trip(user, trip_id, edit=True)
    membership = home_services.membership_for(user)
    if membership is None:
        raise TripShoppingError(NO_HOUSEHOLD)
    points = PackingItem.objects.filter(trip_id=trip.pk)
    if packing_ids is None:
        points = points.filter(to_buy=True).exclude(pk__in=TripShoppingItem.objects.filter(trip_id=trip.pk).values('packing_item_id'))
    else:
        if not isinstance(packing_ids, list) or not all(isinstance(i, int) and not isinstance(i, bool) for i in packing_ids):
            raise TripShoppingError('Ungültige Auswahl.')
        unique = list(dict.fromkeys(packing_ids))
        if len(unique) > MAX_BATCH:
            raise TripShoppingError(f'Höchstens {MAX_BATCH} Sachen auf einmal.')
        points = points.filter(pk__in=unique)
        if points.count() != len(unique):
            raise TripShoppingError('Diesen Punkt gibt es auf der Packliste nicht (mehr).', 404)
    points = list(points.order_by('id')[:MAX_BATCH])
    if not points:
        raise TripShoppingError('Markiere erst, was du noch kaufen musst.')
    household = membership.household
    shopping_list = home_services.active_shopping_list(household)
    results = [{'packing_item': p.pk, **_add_one(user, trip, household, shopping_list, p)} for p in points]
    if any(r['status'] == 'created' for r in results):
        home_services.touch_list(shopping_list)
    return state(user, trip.pk), results


def _add_one(user, trip, household, shopping_list, point: PackingItem) -> dict:
    try:
        with transaction.atomic():
            if TripShoppingItem.objects.select_for_update().filter(packing_item_id=point.pk).exists():
                return {'status': 'exists'}
            item = ShoppingItem.objects.create(
                shopping_list=shopping_list, name=point.title[:120],
                amount=point.quantity if point.quantity > 1 else None, quantity=str(point.quantity) if point.quantity > 1 else '',
                section=home_services.guess_section(household, point.title), added_by=user,
                notes=f'Für die Reise „{trip.title}“'[:200],
            )
            TripShoppingItem.objects.create(trip_id=trip.pk, packing_item_id=point.pk, household_id=household.pk,
                                            shopping_item_id=item.pk, created_by=user)
            if not point.to_buy:
                PackingItem.objects.filter(pk=point.pk).update(to_buy=True)
            _log(user, trip.pk, HomeLinkAction.CREATE, item.pk)
            return {'status': 'created'}
    except IntegrityError:  # gleichzeitig derselbe Punkt
        return {'status': 'exists'}


# --------------------------------------------------------------------------- Nachziehen (Signale)


def shopping_item_saved(item: ShoppingItem) -> None:
    """Häkchen im Haushalt = gekauft; zurückgenommen = wieder offen."""
    for record in TripShoppingItem.objects.filter(shopping_item_id=item.pk):
        if item.is_checked and record.bought_at is None:
            record.bought_at = item.checked_at or timezone.now()
            record.save(update_fields=['bought_at', 'updated_at'])
            _log(record.created_by, record.trip_id, HomeLinkAction.DONE, item.pk)
        elif not item.is_checked and record.bought_at is not None:
            record.bought_at = None
            record.save(update_fields=['bought_at', 'updated_at'])
            _log(record.created_by, record.trip_id, HomeLinkAction.UPDATE, item.pk)


def shopping_item_deleted(item: ShoppingItem) -> None:
    """Abgehakt entfernt (Einkauf abgeschlossen) → bleibt gekauft; offen gelöscht → Zuordnung entfällt."""
    for record in TripShoppingItem.objects.filter(shopping_item_id=item.pk):
        if item.is_checked or record.bought_at is not None:
            record.bought_at = record.bought_at or item.checked_at or timezone.now()
            record.shopping_item_id = None
            record.save(update_fields=['bought_at', 'shopping_item_id', 'updated_at'])
            continue
        _log(record.created_by, record.trip_id, HomeLinkAction.TARGET_GONE, item.pk)
        record.delete()


def packing_item_deleted(packing_item_id: int) -> None:
    for record in TripShoppingItem.objects.filter(packing_item_id=packing_item_id):
        _log(record.created_by, record.trip_id, HomeLinkAction.SOURCE_GONE, record.shopping_item_id)
        record.delete()
