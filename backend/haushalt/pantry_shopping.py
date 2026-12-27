"""Niedriger Vorrat → Einkaufsliste (Home Phase 08, docs/home/HOME_CONNECTION_ENGINE.md § 3).

Eine INTERNE Haushaltsverbindung: Vorräte und Einkaufslisten liegen beide im Bereich Haushalt, deshalb ruft der Vorrats-
Dienst diese Funktionen direkt auf – keine Ereignis-Infrastruktur, keine Verbindung der Connection Engine.

* Vorschläge: Produkte mit niedrigem oder leerem Bestand, die noch auf keiner offenen Liste des Haushalts stehen.
  Die Person wählt eine Liste und übernimmt einzeln oder mehrere auf einmal.
* Automatik (freiwillig, Standard aus): Erwachsene wählen in den Einstellungen eine Liste. Fällt der Bestand eines
  Produkts durch einen Verbrauch, eine Entsorgung, eine Korrektur oder eine Rücknahme von „ausreichend“ auf „niedrig“
  oder „leer“, kommt es einmal auf diese Liste.

Nie doppelt, nie mehr: Steht das Produkt schon auf irgendeiner nicht archivierten Liste des Haushalts (verknüpft oder
gleicher Name), entsteht kein zweiter Eintrag, und eine vorhandene Menge wird nie erhöht. Das Produkt wird beim Prüfen
gesperrt, so dass zwei gleichzeitige Anfragen höchstens einen Eintrag anlegen.

Keine Zyklen: Die Automatik reagiert nur auf Bestandsabnahmen, die eine Person auslöst. Ein Listeneintrag ändert nie
den Bestand, ein abgeschlossener Einkauf bucht nie von selbst in die Vorräte (das ist die freiwillige Übernahme,
haushalt/shopping_pantry.py), und eine Übernahme aus dem Einkauf ist ein Zugang, der die Automatik nie auslöst.
"""

from __future__ import annotations

import logging
from dataclasses import dataclass
from decimal import Decimal

from django.db import transaction
from django.db.models import Q
from django.db.models.functions import Lower

from core.models import Household
from haushalt.models import HouseholdSettings, PantryProduct, ShoppingItem, ShoppingList, StockOperation

logger = logging.getLogger(__name__)

MAX_BATCH = 50
LOW_STATES = ('niedrig', 'leer')
DECREASING = (
    StockOperation.Kind.CONSUME, StockOperation.Kind.DISCARD, StockOperation.Kind.CORRECT, StockOperation.Kind.REVERSAL,
)


class PantryShoppingError(ValueError):
    def __init__(self, message: str, status: int = 400):
        super().__init__(message)
        self.message = message
        self.status = status


@dataclass
class Low:
    product: PantryProduct
    total: Decimal
    state: str


def _min_base(product: PantryProduct) -> Decimal | None:
    from haushalt import pantry

    if product.min_stock is None:
        return None
    return product.min_stock * pantry.unit_of(product.household, product.unit).factor


def state_of(product: PantryProduct, total: Decimal) -> str:
    from haushalt import pantry

    return pantry.stock_state(total, _min_base(product))


def _is_low(product: PantryProduct, total: Decimal) -> str | None:
    """'niedrig'/'leer' – leer zählt nur, wenn das Produkt einen Mindestbestand hat oder schon einmal Bestand hatte
    (ein nie befülltes Produkt ist eine Vorlage, kein Mangel)."""
    state = state_of(product, total)
    if state == 'niedrig':
        return state
    if state == 'leer' and (product.min_stock or product.batches.exists()):
        return state
    return None


def open_entry(household: Household, product: PantryProduct) -> ShoppingItem | None:
    """Ein offener Eintrag für dieses Produkt auf einer nicht archivierten Liste – verknüpft oder gleichnamig."""
    return (
        ShoppingItem.objects.filter(shopping_list__household=household, shopping_list__archived=False)
        .filter(Q(pantry_product=product) | Q(name__iexact=product.name))
        .select_related('shopping_list')
        .order_by('id')
        .first()
    )


def low_products(household: Household) -> list[Low]:
    from haushalt import pantry

    products = pantry.with_totals(
        PantryProduct.objects.filter(household=household, archived_at__isnull=True)
    ).select_related('household').order_by(Lower('name'), 'id')
    result = []
    for product in products:
        total = product.stock or Decimal('0')
        state = _is_low(product, total)
        if state:
            result.append(Low(product, total, state))
    return result


def suggestions(household: Household) -> list[dict]:
    """Was knapp ist – mit der Liste, auf der es schon steht (dann nicht noch einmal anbieten)."""
    from haushalt import pantry

    lows = low_products(household)
    names = {low.product.name.lower() for low in lows}
    ids = [low.product.pk for low in lows]
    entries = (
        ShoppingItem.objects.filter(shopping_list__household=household, shopping_list__archived=False)
        .filter(Q(pantry_product_id__in=ids) | Q(name__in=[low.product.name for low in lows]))
        .select_related('shopping_list')
        .order_by('id')
    )
    by_product: dict[int, ShoppingItem] = {}
    by_name: dict[str, ShoppingItem] = {}
    for entry in entries:
        if entry.pantry_product_id and entry.pantry_product_id not in by_product:
            by_product[entry.pantry_product_id] = entry
        if entry.name.lower() in names and entry.name.lower() not in by_name:
            by_name[entry.name.lower()] = entry
    rows = []
    for low in lows:
        unit = pantry.unit_of(household, low.product.unit)
        entry = by_product.get(low.product.pk) or by_name.get(low.product.name.lower())
        rows.append({
            'product': low.product.pk,
            'name': low.product.name,
            'state': low.state,
            'stock_text': pantry.text(low.total, unit),
            'min_stock_text': f'{pantry.plain(low.product.min_stock)} {unit.symbol}' if low.product.min_stock else '',
            'suggested_amount': pantry.plain(low.product.min_stock) if low.product.min_stock else None,
            'unit': low.product.unit,
            'on_list': {'id': entry.shopping_list_id, 'name': entry.shopping_list.name} if entry else None,
        })
    return rows


def _create_entry(household: Household, shopping_list: ShoppingList, product: PantryProduct, user, source: str) -> ShoppingItem:
    from haushalt import services
    from haushalt.shopping import normalize_quantity

    amount = product.min_stock if product.min_stock else None
    quantity = normalize_quantity(household, amount, product.unit if amount is not None else '')
    section = services.guess_section(household, product.name)
    item = ShoppingItem.objects.create(
        shopping_list=shopping_list, name=product.name, amount=quantity.amount, unit=quantity.unit,
        quantity=quantity.text, section=section, added_by=user, source=source, pantry_product=product,
    )
    services.touch_list(shopping_list)
    return item


def add_to_list(household: Household, user, shopping_list: ShoppingList, product_ids: list[int]) -> list[dict]:
    """Vorschläge übernehmen. Jedes Produkt für sich (ein Fehler hält die anderen nicht auf); Ergebnis je Produkt:
    added · on_list (stand schon auf einer Liste, nichts geändert) · not_low (inzwischen wieder genug) · not_found."""
    if shopping_list.household_id != household.pk or shopping_list.archived:
        raise PantryShoppingError('Diese Liste gibt es nicht (mehr).', 404)
    unique_ids = list(dict.fromkeys(product_ids))
    if not unique_ids:
        raise PantryShoppingError('Bitte wähle mindestens ein Produkt.')
    if len(unique_ids) > MAX_BATCH:
        raise PantryShoppingError(f'Höchstens {MAX_BATCH} Produkte auf einmal.')
    results = []
    for product_id in unique_ids:
        results.append({'product': product_id, **_add_one(household, user, shopping_list, product_id, ShoppingItem.Source.PANTRY)})
    return results


def _add_one(household, user, shopping_list, product_id, source, require_low: bool = True) -> dict:
    from haushalt import pantry

    try:
        with transaction.atomic():
            product = (
                PantryProduct.objects.select_for_update()
                .filter(pk=product_id, household=household, archived_at__isnull=True)
                .first()
            )
            if product is None:
                return {'status': 'not_found'}
            existing = open_entry(household, product)
            if existing is not None:
                return {'status': 'on_list', 'list': {'id': existing.shopping_list_id, 'name': existing.shopping_list.name}}
            if require_low:
                total = pantry.with_totals(PantryProduct.objects.filter(pk=product.pk)).values_list('stock', flat=True).first() or Decimal('0')
                if _is_low(product, total) is None:
                    return {'status': 'not_low'}
            item = _create_entry(household, shopping_list, product, user, source)
            return {'status': 'added', 'item': item.pk, 'list': {'id': shopping_list.pk, 'name': shopping_list.name}}
    except Exception:  # pragma: no cover - unerwarteter Fehler eines Produkts hält die übrigen nicht auf
        logger.exception('Vorrat → Einkaufsliste fehlgeschlagen (Produkt %s)', product_id)
        return {'status': 'failed'}


# --------------------------------------------------------------------------- Automatik


def auto_list(household: Household) -> ShoppingList | None:
    settings = HouseholdSettings.objects.filter(household=household).select_related('pantry_auto_list').first()
    target = settings.pantry_auto_list if settings else None
    if target is None or target.archived or target.household_id != household.pk:
        return None
    return target


def set_auto_list(household: Household, shopping_list: ShoppingList | None) -> None:
    if shopping_list is not None and (shopping_list.household_id != household.pk or shopping_list.archived):
        raise PantryShoppingError('Diese Liste gibt es nicht (mehr).', 404)
    settings, _ = HouseholdSettings.objects.get_or_create(household=household)
    settings.pantry_auto_list = shopping_list
    settings.save(update_fields=['pantry_auto_list', 'updated_at'])


def after_stock_change(product: PantryProduct, user, operation: StockOperation) -> ShoppingItem | None:
    """Vom Vorrats-Dienst nach einem Vorgang aufgerufen (innerhalb seiner Transaktion, das Produkt ist gesperrt).
    Nur bei Abnahmen und nur beim Übergang „ausreichend → niedrig/leer“. Ein Fehler hier macht den Vorgang nie
    rückgängig: er wird protokolliert, der Bestand bleibt gebucht."""
    if operation.kind not in DECREASING:
        return None
    try:
        with transaction.atomic():
            target = auto_list(product.household)
            if target is None:
                return None
            from haushalt import pantry

            after = pantry.with_totals(PantryProduct.objects.filter(pk=product.pk)).values_list('stock', flat=True).first() or Decimal('0')
            delta = sum((m.delta for m in operation.movements.all()), Decimal('0'))
            if delta >= 0:
                return None
            before = after - delta
            if _is_low(product, after) is None or state_of(product, before) != 'ok':
                return None
            if open_entry(product.household, product) is not None:
                return None
            return _create_entry(product.household, target, product, user, ShoppingItem.Source.PANTRY_AUTO)
    except Exception:
        logger.exception('Automatik Vorrat → Einkaufsliste fehlgeschlagen (Produkt %s)', product.pk)
        return None
