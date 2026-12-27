"""Einkauf → Vorräte (Home Phase 08, docs/home/HOME_CONNECTION_ENGINE.md § 2).

Eine INTERNE Haushaltsverbindung: gekaufte Artikel eines abgeschlossenen Einkaufs lassen sich freiwillig in die
Vorräte übernehmen – mit Produkt, Menge, Einheit, Lagerort und Haltbarkeit. Gebucht wird über den Vorrats-Dienst
(`pantry.add_stock`) als ganz normaler Zugang mit Ursprung „Einkauf“; keine Ereignis-Infrastruktur.

Nie doppelt:
* Ursprungsreferenz = UID des gekauften Artikels (`StockOperation.origin_ref`). Die Datenbank erlaubt je Haushalt
  und Referenz genau einen Vorgang – auch bei zwei gleichzeitigen Anfragen.
* Ein übernommener Artikel gilt als erledigt, solange sein Zugang nicht zurückgenommen ist. Wird er zurückgenommen
  (Vorräte › Verlauf oder hier), lässt er sich neu übernehmen; die neue Referenz zählt mit („<uid>:2“), der alte
  Vorgang bleibt in der Historie.

Teilweise: jede Zeile läuft in einer eigenen Transaktion. Eine fehlerhafte Zeile (archiviertes Produkt, unpassende
Einheit …) hält die anderen nicht auf; die Antwort sagt je Zeile, was geschah.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date

from django.db import IntegrityError, transaction

from core.models import Household
from haushalt import pantry
from haushalt.models import PantryProduct, ShoppingTrip, ShoppingTripItem, StockOperation, StorageLocation

MAX_LINES = 100
Origin = StockOperation.Origin


class TakeOverError(ValueError):
    def __init__(self, message: str, field: str | None = None, status: int = 400):
        super().__init__(message)
        self.message = message
        self.field = field
        self.status = status


@dataclass
class Line:
    item_id: int
    product_id: int | None
    new_product_name: str
    amount: object
    unit: str
    location_id: int | None
    expiry_kind: str
    expiry_date: date | None
    request_id: object = None


def _ref(item: ShoppingTripItem, n: int) -> str:
    return str(item.uid) if n == 1 else f'{item.uid}:{n}'


def _operations(household: Household, items) -> dict[str, list[StockOperation]]:
    """UID → Übernahmen dieses Artikels (älteste zuerst), mit Rücknahme-Info."""
    uids = [str(i.uid) for i in items]
    ops = (
        StockOperation.objects.filter(household=household, origin_type=Origin.SHOPPING, kind=StockOperation.Kind.ADD)
        .select_related('product', 'reversed_by')
        .order_by('occurred_at', 'id')
    )
    if len(uids) <= 200:
        from django.db.models import Q

        query = Q()
        for uid in uids:
            query |= Q(origin_ref__startswith=uid)
        ops = ops.filter(query) if uids else ops.none()
    found: dict[str, list[StockOperation]] = {}
    for op in ops:
        found.setdefault(op.origin_ref[:36], []).append(op)
    return found


def _is_reversed(op: StockOperation) -> bool:
    try:
        return op.reversed_by is not None
    except StockOperation.DoesNotExist:
        return False


def _guess_product(household: Household, item: ShoppingTripItem) -> PantryProduct | None:
    if item.pantry_product_id:
        product = PantryProduct.objects.filter(pk=item.pantry_product_id, household=household, archived_at__isnull=True).first()
        if product:
            return product
    return PantryProduct.objects.filter(household=household, name__iexact=item.name, archived_at__isnull=True).first()


def trip_state(household: Household, trip: ShoppingTrip) -> dict:
    """Je gekauftem Artikel: schon übernommen (womit, wann, von wem) oder ein Vorschlag für die Übernahme."""
    items = list(trip.items.all())
    found = _operations(household, items)
    rows = []
    for item in items:
        ops = found.get(str(item.uid), [])
        active = next((op for op in reversed(ops) if not _is_reversed(op)), None)
        guess = None if active else _guess_product(household, item)
        unit_ok = False
        if guess is not None and item.unit:
            try:
                pantry.compatible(household, guess, item.unit)
                unit_ok = True
            except pantry.PantryError:
                unit_ok = False
        rows.append({
            'item': item.pk,
            'name': item.name,
            'quantity': item.quantity,
            'taken': {
                'operation': active.pk,
                'product': {'id': active.product_id, 'name': active.product.name},
                'at': active.occurred_at.isoformat(),
                'by': active.created_by_name,
                'text': _movement_text(active),
            } if active else None,
            'reversed_count': sum(1 for op in ops if _is_reversed(op)),
            'suggestion': {
                'product': guess.pk if guess else None,
                'product_name': guess.name if guess else item.name,
                'amount': pantry.plain(item.amount) if item.amount is not None and (unit_ok or guess is None) else None,
                'unit': item.unit if (unit_ok or guess is None) and item.unit else (guess.unit if guess else (item.unit or 'stueck')),
                'location': guess.preferred_location_id if guess else None,
            } if not active else None,
        })
    return {'trip': trip.pk, 'items': rows, 'open': sum(1 for r in rows if r['taken'] is None)}


def _movement_text(op: StockOperation) -> str:
    movement = op.movements.first()
    if movement is None:
        return ''
    unit = pantry.unit_of(op.household, movement.unit)
    return f'{pantry.format_amount(movement.amount)} {unit.symbol}' + (f' · {movement.location_name}' if movement.location_name else '')


def _product_for(household: Household, user, line: Line, adult: bool) -> PantryProduct:
    if line.product_id is not None:
        product = PantryProduct.objects.filter(pk=line.product_id, household=household).first()
        if product is None:
            raise TakeOverError('Dieses Produkt gibt es nicht (mehr).', 'product', 404)
        if product.archived_at is not None:
            raise TakeOverError('Das Produkt ist archiviert. Hol es erst aus dem Archiv.', 'product')
        return product
    name = (line.new_product_name or '').strip()
    if not name:
        raise TakeOverError('Bitte wähle ein Produkt.', 'product')
    if len(name) > 80:
        raise TakeOverError('Der Produktname ist zu lang (höchstens 80 Zeichen).', 'product')
    existing = PantryProduct.objects.filter(household=household, name__iexact=name).first()
    if existing is not None:
        if existing.archived_at is not None:
            raise TakeOverError('Ein Produkt mit diesem Namen liegt im Archiv. Hol es erst aus dem Archiv.', 'product')
        return existing
    if not adult:
        raise TakeOverError('Neue Produkte legen Erwachsene an. Wähle ein vorhandenes Produkt.', 'product', 403)
    if PantryProduct.objects.filter(household=household).count() >= pantry.MAX_PRODUCTS:
        raise TakeOverError(f'Maximal {pantry.MAX_PRODUCTS} Produkte je Haushalt.', 'product')
    unit = pantry.assignable_unit(household, line.unit or 'stueck')
    try:
        with transaction.atomic():
            return PantryProduct.objects.create(household=household, name=name, unit=unit.key, created_by=user)
    except IntegrityError:
        return PantryProduct.objects.get(household=household, name__iexact=name)


def take_over(household: Household, user, trip: ShoppingTrip, lines: list[Line], *, adult: bool) -> list[dict]:
    """Zeilen übernehmen. Ergebnis je Zeile: added (neu gebucht) · already (schon übernommen, nichts geändert) ·
    failed (mit Meldung und Feld). Es wird nie etwas zusammengezählt, das schon übernommen ist."""
    if trip.household_id != household.pk:
        raise TakeOverError('Diesen Einkauf gibt es nicht.', status=404)
    if not lines:
        raise TakeOverError('Bitte wähle mindestens einen Artikel.')
    if len(lines) > MAX_LINES:
        raise TakeOverError(f'Höchstens {MAX_LINES} Artikel auf einmal.')
    seen: set[int] = set()
    for line in lines:
        if line.item_id in seen:
            raise TakeOverError('Ein Artikel ist doppelt in der Übernahme.')
        seen.add(line.item_id)
    items = {i.pk: i for i in trip.items.all()}
    results = []
    for line in lines:
        item = items.get(line.item_id)
        if item is None:
            results.append({'item': line.item_id, 'status': 'failed', 'error': 'Dieser Artikel gehört nicht zu diesem Einkauf.', 'field': 'item'})
            continue
        results.append({'item': item.pk, **_take_one(household, user, item, line, adult)})
    return results


def _take_one(household: Household, user, item: ShoppingTripItem, line: Line, adult: bool) -> dict:
    try:
        with transaction.atomic():
            # Sperre auf den gekauften Artikel: zwei gleichzeitige Übernahmen desselben Artikels laufen nacheinander.
            ShoppingTripItem.objects.select_for_update().get(pk=item.pk)
            ops = _operations(household, [item]).get(str(item.uid), [])
            if line.request_id is not None:
                replay = StockOperation.objects.filter(household=household, request_id=line.request_id).first()
                if replay is not None:
                    return {'status': 'already', 'operation': replay.pk}
            active = next((op for op in reversed(ops) if not _is_reversed(op)), None)
            if active is not None:
                return {'status': 'already', 'operation': active.pk}
            product = _product_for(household, user, line, adult)
            location = None
            if line.location_id is not None:
                location = StorageLocation.objects.filter(pk=line.location_id, household=household).first()
                if location is None:
                    raise TakeOverError('Diesen Lagerort gibt es nicht (mehr).', 'location', 404)
            if line.amount in (None, ''):
                raise TakeOverError('Bitte gib eine Menge an.', 'amount')
            result = pantry.add_stock(
                product, user, amount=line.amount, unit=line.unit or product.unit, location=location,
                expiry_kind=line.expiry_kind or 'keine', expiry_date=line.expiry_date,
                note='', request_id=line.request_id, origin_type=Origin.SHOPPING, origin_ref=_ref(item, len(ops) + 1),
            )
            return {'status': 'added' if result.created else 'already', 'operation': result.operation.pk,
                    'product': {'id': product.pk, 'name': product.name}}
    except TakeOverError as error:
        return {'status': 'failed', 'error': error.message, 'field': error.field}
    except pantry.PantryError as error:
        return {'status': 'failed', 'error': str(error), 'field': getattr(error, 'field', None)}
    except IntegrityError:
        # gleichzeitige Übernahme desselben Artikels: die andere war schneller
        return {'status': 'already'}


def undo(household: Household, user, trip: ShoppingTrip, item_id: int) -> StockOperation:
    """Übernahme eines Artikels zurücknehmen (Gegenbuchung im Vorrat); danach lässt er sich neu übernehmen."""
    item = trip.items.filter(pk=item_id).first()
    if item is None or trip.household_id != household.pk:
        raise TakeOverError('Diesen Artikel gibt es nicht.', status=404)
    ops = _operations(household, [item]).get(str(item.uid), [])
    active = next((op for op in reversed(ops) if not _is_reversed(op)), None)
    if active is None:
        raise TakeOverError('Dieser Artikel ist nicht in den Vorräten.', status=404)
    try:
        return pantry.reverse(active, user).operation
    except pantry.Conflict as error:
        raise TakeOverError(str(error), status=409) from None
