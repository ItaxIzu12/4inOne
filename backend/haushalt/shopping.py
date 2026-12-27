"""Einkauf, Home Phase 05 (docs/home/HOME_SHOPPING_LISTS.md, HOME_SHOPPING_WORKFLOW.md).

Drei fachlich getrennte Dinge:

* **Einkaufsliste** (`ShoppingList` + `ShoppingItem`) – was gebraucht wird; gemeinsam bearbeitbar.
* **Abgehakt** (`ShoppingItem.is_checked`) – „liegt im Wagen“. Reines Abhaken ändert nichts außerhalb der Liste:
  kein Vorratszugang, keine Buchung.
* **Abgeschlossener Einkauf** (`ShoppingTrip` + `ShoppingTripItem`) – erst der ausdrückliche Abschluss hält fest,
  was wirklich gekauft wurde (Momentaufnahme mit Menge, Datum, Geschäft, optional Betrag). Nur hier entsteht – mit
  Betrag – die Ausgabe in den privaten Finanzen (wie bisher, ADR-001). Vorratsübernahme folgt in Prompt 08; dafür
  tragen Einkauf und Zeilen stabile `uid`s.
"""

import re
import statistics
from dataclasses import dataclass
from datetime import date, timedelta
from decimal import Decimal

from django.db import IntegrityError
from django.db import transaction as db_transaction
from django.utils import timezone

from core.models import Household
from finanzen import public as finanzen
from haushalt import units
from haushalt.models import (
    HomeUnit,
    ShoppingItem,
    ShoppingList,
    ShoppingTemplate,
    ShoppingTemplateItem,
    ShoppingTrip,
    ShoppingTripItem,
)

MAX_TEMPLATES = 30
MAX_TEMPLATE_ITEMS = 100
MAX_STORE_LENGTH = 80
# Wie weit ein Einkaufsdatum zurückliegen darf (nachgetragene Einkäufe); in der Zukunft nie.
MAX_BACKDATE_DAYS = 365
# Für Vorschläge aus der eigenen Historie: so viele zuletzt gekaufte Zeilen werden betrachtet.
HISTORY_WINDOW = 600
INSIGHT_LIMIT = 8
# „Wieder fällig“: mindestens so oft (an verschiedenen Tagen) gekauft, damit ein Rhythmus erkennbar ist.
DUE_MIN_PURCHASES = 3


class ShoppingError(ValueError):
    """Fachlicher Fehler mit einem Text für Menschen."""


# ---------------------------------------------------------------------------
# Mengen
# ---------------------------------------------------------------------------


def resolve_unit(household: Household, key: str) -> units.Unit | None:
    """Einheit `key` (Standardeinheit oder eigene „u<id>“ dieses Haushalts); None, wenn es sie nicht gibt."""
    key = (key or '').strip()
    unit = units.system_unit(key)
    if unit is not None:
        return unit
    if re.fullmatch(r'u\d+', key):
        home_unit = HomeUnit.objects.filter(household=household, pk=int(key[1:])).first()
        return units.from_model(home_unit) if home_unit else None
    return None


def _unit_by_text(household: Household, text: str) -> units.Unit | None:
    lowered = text.strip().lower().rstrip('.')
    for unit in units.SYSTEM_UNITS:
        if lowered in {unit.symbol.lower().rstrip('.'), unit.name.lower(), unit.key}:
            return unit
    for home_unit in HomeUnit.objects.filter(household=household, archived_at__isnull=True):
        if lowered in {home_unit.symbol.lower().rstrip('.'), home_unit.name.lower()}:
            return units.from_model(home_unit)
    return None


def format_amount(amount: Decimal) -> str:
    """1.500 → „1,5“, 2.000 → „2“ (deutsche Schreibweise, ohne überflüssige Nullen)."""
    text = format(amount.normalize(), 'f')
    return text.replace('.', ',')


def quantity_text(amount: Decimal | None, unit: units.Unit | None) -> str:
    if amount is None:
        return ''
    return f'{format_amount(amount)} {unit.symbol}' if unit else format_amount(amount)


@dataclass(frozen=True)
class Quantity:
    amount: Decimal | None
    unit: str
    text: str


_QUANTITY_RE = re.compile(r'^\s*(\d+(?:[.,]\d+)?)\s*([^\d\s].{0,20})?\s*$')


def normalize_quantity(household: Household, amount=None, unit: str = '', text: str = '') -> Quantity:
    """Menge prüfen und vereinheitlichen.

    * Zahl (+ Einheit, ohne Einheit „Stück“): geprüft mit haushalt/units.py, Text wird daraus gebildet („2 l“).
    * Nur Text: erkennt „2 l“, „500 g“, „3“ als Zahl + Einheit (Text bleibt, wie getippt); sonst freier Text ohne
      Zahl („eine Handvoll“) – so bleiben ältere Einträge und Schnelleingaben gültig.
    """
    text = (text or '').strip()
    unit = (unit or '').strip()
    if amount in (None, ''):
        if unit:
            raise ShoppingError('Bitte zur Einheit auch eine Menge angeben.')
        if len(text) > 40:
            raise ShoppingError('Die Mengenangabe ist zu lang (höchstens 40 Zeichen).')
        match = _QUANTITY_RE.match(text) if text else None
        if match:
            found = _unit_by_text(household, match.group(2)) if match.group(2) else units.system_unit('stueck')
            if found is not None:
                try:
                    value = units.validate_amount(match.group(1), found)
                except units.QuantityError:
                    return Quantity(None, '', text)
                return Quantity(value, found.key, text)
        return Quantity(None, '', text)
    resolved = resolve_unit(household, unit or 'stueck')
    if resolved is None:
        raise ShoppingError('Diese Einheit gibt es nicht.')
    try:
        value = units.validate_amount(amount, resolved)
    except units.QuantityError as error:
        raise ShoppingError(str(error)) from None
    return Quantity(value, resolved.key, quantity_text(value, resolved))


# ---------------------------------------------------------------------------
# Listen duplizieren, Vorlagen
# ---------------------------------------------------------------------------


def _copy_fields(source) -> dict:
    return {
        'name': source.name,
        'amount': source.amount,
        'unit': source.unit,
        'quantity': source.quantity,
        'section': source.section,
        'notes': source.notes,
    }


@db_transaction.atomic
def duplicate_list(shopping_list: ShoppingList, user, max_lists: int) -> ShoppingList:
    """Kopie einer Liste mit ihren OFFENEN Einträgen (nicht abgehakt, ohne Abhak-Stand). Abgehakte gehören zum
    laufenden Einkauf der Vorlage und werden nicht mitkopiert."""
    household = shopping_list.household
    if ShoppingList.objects.filter(household=household).count() >= max_lists:
        raise ShoppingError(f'Maximal {max_lists} Einkaufslisten pro Haushalt.')
    suffix = ' (Kopie)'
    copy = ShoppingList.objects.create(
        household=household,
        name=shopping_list.name[: 120 - len(suffix)] + suffix,
        description=shopping_list.description,
        icon=shopping_list.icon,
        created_by=user,
    )
    ShoppingItem.objects.bulk_create(
        [
            ShoppingItem(shopping_list=copy, added_by=user, **_copy_fields(item))
            for item in shopping_list.items.filter(is_checked=False).order_by('created_at', 'id')
        ]
    )
    return copy


@db_transaction.atomic
def template_from_list(shopping_list: ShoppingList, name: str, user) -> ShoppingTemplate:
    """Vorlage aus allen Einträgen einer Liste (offen und abgehakt) – ohne Abhak-Stand."""
    household = shopping_list.household
    if ShoppingTemplate.objects.filter(household=household).count() >= MAX_TEMPLATES:
        raise ShoppingError(f'Maximal {MAX_TEMPLATES} Vorlagen pro Haushalt.')
    if ShoppingTemplate.objects.filter(household=household, name__iexact=name).exists():
        raise ShoppingError('Eine Vorlage mit diesem Namen gibt es schon.')
    items = list(shopping_list.items.order_by('created_at', 'id')[:MAX_TEMPLATE_ITEMS])
    if not items:
        raise ShoppingError('Die Liste ist leer – es gibt nichts für eine Vorlage.')
    template = ShoppingTemplate.objects.create(household=household, name=name, created_by=user)
    ShoppingTemplateItem.objects.bulk_create(
        [ShoppingTemplateItem(template=template, sort_order=index, **_copy_fields(item)) for index, item in enumerate(items)]
    )
    return template


@db_transaction.atomic
def apply_template(template: ShoppingTemplate, shopping_list: ShoppingList, user, max_open: int) -> tuple[int, int]:
    """Artikel der Vorlage auf die Liste setzen. Was schon offen auf der Liste steht, wird übersprungen (keine
    doppelten Zeilen). Gibt (hinzugefügt, übersprungen) zurück."""
    from haushalt import services

    locked = ShoppingList.objects.select_for_update().get(pk=shopping_list.pk)
    open_names = {name.lower() for name in locked.items.filter(is_checked=False).values_list('name', flat=True)}
    room = max_open - len(open_names)
    added = skipped = 0
    for entry in template.items.all():
        if entry.name.lower() in open_names:
            skipped += 1
            continue
        if room <= 0:
            raise ShoppingError(f'Maximal {max_open} offene Einträge pro Liste.')
        ShoppingItem.objects.create(shopping_list=locked, added_by=user, **_copy_fields(entry))
        services.remember_item(template.household, entry.name, entry.section)
        open_names.add(entry.name.lower())
        room -= 1
        added += 1
    template.last_used_at = timezone.now()
    template.save(update_fields=['last_used_at'])
    services.touch_list(locked)
    return added, skipped


# ---------------------------------------------------------------------------
# Einkaufsabschluss
# ---------------------------------------------------------------------------


@dataclass(frozen=True)
class Line:
    """Eine Zeile des Abschlusses: Listeneintrag, gekauft ja/nein und optional die tatsächlich gekaufte Menge."""

    item_id: int
    bought: bool = True
    quantity: Quantity | None = None


def validate_purchase_date(value: date | None, today: date | None = None) -> date:
    today = today or timezone.localdate()
    if value is None:
        return today
    if value > today:
        raise ShoppingError('Das Einkaufsdatum darf nicht in der Zukunft liegen.')
    if value < today - timedelta(days=MAX_BACKDATE_DAYS):
        raise ShoppingError('Das Einkaufsdatum darf höchstens ein Jahr zurückliegen.')
    return value


def complete_purchase(
    household: Household,
    user,
    shopping_list: ShoppingList,
    *,
    lines: list[Line] | None = None,
    purchased_on: date | None = None,
    store: str = '',
    amount: Decimal | None = None,
    category=None,
    category_name: str | None = None,
    request_id=None,
) -> tuple[ShoppingTrip, bool]:
    """Einkauf abschließen – transaktionssicher und gegen doppelte Ausführung geschützt.

    * Ohne `lines`: alle abgehakten Einträge gelten als gekauft (bisheriges Verhalten).
    * Mit `lines`: nur Zeilen mit `bought` werden gekauft (auch ein vergessen abzuhakender Eintrag darf dabei sein);
      `bought=False` bleibt auf der Liste und wird wieder offen. Nicht genannte Einträge bleiben unverändert.
    * Gekaufte Einträge verlassen die Liste und werden als Momentaufnahme (`ShoppingTripItem`) festgehalten.
    * Mit Betrag: Ausgabe in den privaten Finanzen der einkaufenden Person (Datum = Einkaufsdatum).
    * Dieselbe `request_id` ein zweites Mal liefert den ersten Einkauf zurück (zweiter Wert False), ohne etwas zu
      ändern – auch wenn die erste Antwort unterwegs verloren ging.
    """
    store = (store or '').strip()
    if len(store) > MAX_STORE_LENGTH:
        raise ShoppingError(f'Der Name des Geschäfts ist zu lang (höchstens {MAX_STORE_LENGTH} Zeichen).')
    purchased_on = validate_purchase_date(purchased_on)
    try:
        with db_transaction.atomic():
            return _complete(household, user, shopping_list, lines, purchased_on, store, amount, category,
                             category_name, request_id)
    except IntegrityError:
        # Zwei gleiche Anfragen genau gleichzeitig: die zweite verliert am Eindeutigkeits-Index → ersten zurückgeben.
        existing = request_id and ShoppingTrip.objects.filter(household=household, request_id=request_id).first()
        if existing:
            return existing, False
        raise


def _complete(household, user, shopping_list, lines, purchased_on, store, amount, category, category_name, request_id):
    from haushalt import services

    locked = ShoppingList.objects.select_for_update().get(pk=shopping_list.pk)
    if request_id is not None:
        existing = ShoppingTrip.objects.filter(household=household, request_id=request_id).first()
        if existing is not None:
            return existing, False
    items = {item.pk: item for item in locked.items.select_for_update().order_by('pk')}
    bought: list[tuple[ShoppingItem, Quantity | None]] = []
    keep: list[ShoppingItem] = []
    if lines is None:
        bought = [(item, None) for item in items.values() if item.is_checked]
    else:
        seen: set[int] = set()
        for line in lines:
            if line.item_id in seen:
                raise ShoppingError('Ein Artikel ist doppelt im Abschluss.')
            seen.add(line.item_id)
            item = items.get(line.item_id)
            if item is None:
                raise ShoppingError('Ein Artikel steht nicht (mehr) auf dieser Liste. Bitte die Liste neu laden.')
            if line.bought:
                bought.append((item, line.quantity))
            else:
                keep.append(item)
    if not bought:
        raise ShoppingError('Es ist noch nichts als gekauft markiert.')
    names = [item.name for item, _ in bought]

    transaction = None
    if amount is not None:
        if category is None and category_name is None:
            category_name = services._dominant_category_name([item for item, _ in bought])
        transaction = finanzen.book_shopping_expense(user, amount, names, category, category_name, datum=purchased_on)

    trip = ShoppingTrip.objects.create(
        household=household,
        completed_by=user,
        item_count=len(bought),
        item_names=names,
        amount=amount,
        transaction=transaction,
        transaction_linked_at=timezone.now() if transaction is not None else None,
        request_id=request_id,
        shopping_list=locked,
        list_name=locked.name,
        purchased_on=purchased_on,
        store=store,
    )
    rows = []
    for index, (item, corrected) in enumerate(bought):
        final = corrected or Quantity(item.amount, item.unit, item.quantity)
        changed = corrected is not None and (corrected.text != item.quantity or corrected.amount != item.amount)
        rows.append(
            ShoppingTripItem(
                trip=trip,
                name=item.name,
                amount=final.amount,
                unit=final.unit,
                quantity=final.text,
                planned_quantity=item.quantity if changed else '',
                section=item.section,
                notes=item.notes,
                source_item_id=item.pk,
                pantry_product_id=item.pantry_product_id,
                sort_order=index,
            )
        )
    ShoppingTripItem.objects.bulk_create(rows)
    ShoppingItem.objects.filter(pk__in=[item.pk for item, _ in bought]).delete()
    for item in keep:
        if item.is_checked:
            services.set_item_checked(item, False, user)
    services.touch_list(locked)
    return trip, True


# ---------------------------------------------------------------------------
# Historie und Vorschläge (ohne KI: nur Zählen und Abstände)
# ---------------------------------------------------------------------------


def history(household: Household, list_id: int | None = None):
    trips = ShoppingTrip.objects.filter(household=household).select_related('completed_by').prefetch_related('items')
    if list_id is not None:
        trips = trips.filter(shopping_list_id=list_id)
    return trips.order_by('-purchased_on', '-completed_at', '-id')


def known_stores(household: Household, limit: int = 10) -> list[str]:
    """Zuletzt genutzte Geschäfte (für die Auswahl beim Abschluss)."""
    seen: dict[str, str] = {}
    for store in (
        ShoppingTrip.objects.filter(household=household).exclude(store='').order_by('-completed_at')
        .values_list('store', flat=True)[:100]
    ):
        seen.setdefault(store.lower(), store)
        if len(seen) == limit:
            break
    return list(seen.values())


def purchase_insights(household: Household, open_names: set[str], today: date | None = None) -> dict:
    """Aus den eigenen abgeschlossenen Einkäufen:

    * `recent` – zuletzt gekauft (neueste zuerst),
    * `frequent` – oft gekauft (an mindestens zwei Tagen),
    * `due_again` – wieder fällig: an mindestens DUE_MIN_PURCHASES Tagen gekauft und der übliche Abstand (Median der
      Abstände) ist seit dem letzten Kauf erreicht.

    Was gerade offen auf der Liste steht, wird nicht vorgeschlagen.
    """
    today = today or timezone.localdate()
    rows = (
        ShoppingTripItem.objects.filter(trip__household=household)
        .order_by('-trip__purchased_on', '-trip__completed_at', 'id')
        .values('name', 'section', 'trip__purchased_on', 'trip__completed_at')[:HISTORY_WINDOW]
    )
    stats: dict[str, dict] = {}
    for row in rows:
        key = row['name'].strip().lower()
        day = row['trip__purchased_on'] or timezone.localdate(row['trip__completed_at'])
        entry = stats.setdefault(key, {'name': row['name'], 'section': row['section'], 'days': set(), 'count': 0})
        entry['days'].add(day)
        entry['count'] += 1
    candidates = [entry for key, entry in stats.items() if key not in open_names]

    def last(entry):
        return max(entry['days'])

    def shape(entry, **extra):
        return {'name': entry['name'], 'section': entry['section'], 'last_bought': last(entry).isoformat(),
                'times': len(entry['days']), **extra}

    recent = sorted(candidates, key=last, reverse=True)[:INSIGHT_LIMIT]
    frequent = sorted(
        (e for e in candidates if len(e['days']) >= 2), key=lambda e: (len(e['days']), last(e)), reverse=True
    )[:INSIGHT_LIMIT]
    due = []
    for entry in candidates:
        days = sorted(entry['days'])
        if len(days) < DUE_MIN_PURCHASES:
            continue
        gaps = [(b - a).days for a, b in zip(days, days[1:])]
        interval = round(statistics.median(gaps))
        if interval < 1:
            continue
        since = (today - days[-1]).days
        if since >= interval:
            due.append((since / interval, shape(entry, interval_days=interval, days_since=since)))
    due.sort(key=lambda pair: pair[0], reverse=True)
    return {
        'recent': [shape(e) for e in recent],
        'frequent': [shape(e) for e in frequent],
        'due_again': [item for _, item in due[:INSIGHT_LIMIT]],
    }

