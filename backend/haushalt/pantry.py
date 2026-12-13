"""Vorräte (Home Phase 06): Bestand, Haltbarkeit und Bestandsbewegungen.

Regeln (docs/home/HOME_STOCK_MOVEMENT_RULES.md, HOME_EXPIRATION_RULES.md, HOME_UNIT_HANDLING.md):

- **Bestand** ist immer die Summe der offenen Chargen, jede Charge die Summe ihrer Bewegungen. Gespeichert wird in
  Basiseinheiten (Stück, g, ml); angezeigt in der Einheit des Produkts bzw. der Charge.
- **Einheiten** werden nur innerhalb einer Größe umgerechnet (g ↔ kg, ml ↔ l, eigene Einheiten über ihren Faktor);
  Stück und Gewicht nie (haushalt/units.py).
- **Jeder Vorgang** sperrt die Zeile des Produkts (`select_for_update`), prüft gegen den aktuellen Stand und
  schreibt unveränderliche Bewegungen. Negative Bestände lehnt er ab (die Datenbank zusätzlich per Check). Dieselbe
  `request_id` ergibt denselben Vorgang (Doppeltipp, Wiederholen nach Verbindungsabbruch).
- **Korrekturen** setzen eine Charge auf die gezählte Menge – nur, wenn sie seit dem Ansehen unverändert ist
  (`expected`), sonst 409. Ein Vorgang lässt sich einmal zurücknehmen (Gegenbuchung), nie löschen.
- **Entnahme** schlägt die Charge mit der frühesten Haltbarkeit vor; Chargen mit überschrittenem Verbrauchsdatum
  verbraucht die App nie von selbst und warnt bei Handauswahl (`UseByPassed`). Eine Garantie gibt sie nicht.

Views bleiben dünn (haushalt/pantry_api.py) und rufen nur diese Funktionen auf."""

import uuid
from dataclasses import dataclass
from datetime import date, timedelta
from decimal import ROUND_HALF_UP, Decimal

from django.db import IntegrityError, transaction
from django.db.models import Q, Sum
from django.utils import timezone

from core.models import Household
from haushalt import units
from haushalt.models import HouseholdSettings, PantryBatch, PantryProduct, StockMovement, StockOperation, StorageLocation
from haushalt.shopping import format_amount, resolve_unit

Kind = StockOperation.Kind
Expiry = PantryBatch.Expiry
ZERO = Decimal('0')
BASE_PLACES = Decimal('0.000001')
SHOW_PLACES = Decimal('0.001')
MAX_PRODUCTS = 1000
MAX_OPEN_BATCHES = 50  # je Produkt
MAX_EXPIRY_YEARS = 30


class PantryError(ValueError):
    """Fachlich abgelehnt (HTTP 400); der Text ist für Menschen gedacht. `field` ordnet ihn einem Formularfeld zu."""

    def __init__(self, message: str, field: str | None = None, code: str = 'invalid'):
        super().__init__(message)
        self.field = field
        self.code = code


class InsufficientStock(PantryError):
    def __init__(self, available_text: str):
        super().__init__(f'So viel ist nicht da – vorhanden: {available_text}.', 'amount', 'insufficient')
        self.available_text = available_text


class UseByPassed(PantryError):
    """Charge mit überschrittenem Verbrauchsdatum soll verbraucht werden – nur nach ausdrücklicher Bestätigung."""

    def __init__(self, batch: PantryBatch):
        super().__init__(
            f'Das Verbrauchsdatum ({batch.expiry_date:%d.%m.%Y}) ist überschritten. Nach Ablauf des Verbrauchsdatums '
            'solltest du das Lebensmittel nicht mehr essen.',
            'batch',
            'use_by_passed',
        )


class Conflict(Exception):
    """Der Stand hat sich inzwischen geändert (HTTP 409); `current` beschreibt den neuen Stand."""

    def __init__(self, message: str, current: dict | None = None):
        super().__init__(message)
        self.current = current or {}


# ---------------------------------------------------------------------------
# Einheiten und Mengen
# ---------------------------------------------------------------------------


def unit_of(household: Household, key: str) -> units.Unit:
    unit = resolve_unit(household, key)
    if unit is None:
        raise PantryError('Diese Einheit gibt es nicht.', 'unit')
    return unit


def assignable_unit(household: Household, key: str, current: str | None = None) -> units.Unit:
    """Einheit für ein Produkt oder eine neue Charge: muss es geben und darf (neu gewählt) nicht archiviert sein."""
    unit = unit_of(household, key)
    if not unit.is_system and key != current:
        from haushalt.models import HomeUnit

        if HomeUnit.objects.filter(household=household, pk=int(key[1:]), archived_at__isnull=False).exists():
            raise PantryError('Diese Einheit ist archiviert.', 'unit')
    return unit


def compatible(household: Household, product: PantryProduct, key: str) -> units.Unit:
    """Eine Charge oder Entnahme in `key` muss zur Größe der Produkteinheit passen (g ↔ kg ja, Stück ↔ g nein)."""
    unit = unit_of(household, key)
    product_unit = unit_of(household, product.unit)
    if unit.dimension != product_unit.dimension:
        raise PantryError(
            f'{unit.name} passt nicht zu {product.name} ({product_unit.name}) – Stück, Gewicht und Volumen lassen sich '
            'nicht ineinander umrechnen.',
            'unit',
            'incompatible_unit',
        )
    return unit


def to_base(amount, unit: units.Unit) -> Decimal:
    try:
        return units.to_base(amount, unit).quantize(BASE_PLACES)
    except units.QuantityError as error:
        raise PantryError(str(error), 'amount') from None


def from_base(base: Decimal, unit: units.Unit) -> Decimal:
    return (base / unit.factor).quantize(SHOW_PLACES, rounding=ROUND_HALF_UP).normalize()


def plain(value: Decimal) -> str:
    """Zahl ohne Exponent und ohne überflüssige Nullen („1000“, „1.5“) – für die API."""
    return format(value.normalize(), 'f')


def text(base: Decimal, unit: units.Unit) -> str:
    value = from_base(base, unit)
    return f'{format_amount(value)} {unit.symbol}'


# ---------------------------------------------------------------------------
# Haltbarkeit und Hinweise
# ---------------------------------------------------------------------------


def warning_days(household: Household) -> int:
    settings = HouseholdSettings.objects.filter(household=household).only('expiry_warning_days').first()
    return settings.expiry_warning_days if settings else 3


def expiry_state(batch: PantryBatch, today: date, warn_days: int) -> str:
    """'verbrauch_ueberschritten' (nicht mehr essen) · 'mhd_ueberschritten' (prüfen, oft noch gut) · 'bald' · 'ok' ·
    'keine'. Der Tag des Datums selbst zählt noch als gültig („bis einschließlich“)."""
    if batch.expiry_kind == Expiry.NONE or batch.expiry_date is None:
        return 'keine'
    if batch.expiry_date < today:
        return 'verbrauch_ueberschritten' if batch.expiry_kind == Expiry.USE_BY else 'mhd_ueberschritten'
    if batch.expiry_date <= today + timedelta(days=warn_days):
        return 'bald'
    return 'ok'


def stock_state(total: Decimal, min_stock_base: Decimal | None) -> str:
    """'leer' (nichts da) · 'niedrig' (Mindestbestand erreicht oder unterschritten) · 'ok'."""
    if total <= 0:
        return 'leer'
    if min_stock_base is not None and min_stock_base > 0 and total <= min_stock_base:
        return 'niedrig'
    return 'ok'


def open_batches(product: PantryProduct):
    return product.batches.filter(emptied_at__isnull=True).select_related('location')


def suggestion_order(batches, today: date) -> list[PantryBatch]:
    """Früheste Haltbarkeit zuerst (ohne Datum zuletzt, dann die ältere Charge); Chargen mit überschrittenem
    Verbrauchsdatum nie – die gehören entsorgt, nicht gegessen."""
    usable = [b for b in batches if b.quantity > 0 and not (b.expiry_kind == Expiry.USE_BY and b.expiry_date and b.expiry_date < today)]
    return sorted(usable, key=lambda b: (b.expiry_date is None, b.expiry_date or date.max, b.created_at, b.pk))


def with_totals(queryset):
    return queryset.annotate(stock=Sum('batches__quantity', filter=Q(batches__emptied_at__isnull=True)))


# ---------------------------------------------------------------------------
# Vorgänge
# ---------------------------------------------------------------------------


@dataclass
class Result:
    operation: StockOperation
    created: bool


def _replayed(household: Household, request_id) -> StockOperation | None:
    if request_id is None:
        return None
    return StockOperation.objects.filter(household=household, request_id=request_id).first()


def _lock(product: PantryProduct) -> PantryProduct:
    return PantryProduct.objects.select_for_update().get(pk=product.pk)


def _locked_batches(product: PantryProduct) -> list[PantryBatch]:
    return list(PantryBatch.objects.select_for_update(of=('self',)).filter(product=product, emptied_at__isnull=True).select_related('location'))


def _name(user) -> str:
    return (getattr(user, 'first_name', '') or getattr(user, 'email', '') or '').strip()[:150]


def _operation(product, user, kind, request_id, **extra) -> StockOperation:
    return StockOperation.objects.create(
        household=product.household, product=product, kind=kind, request_id=request_id, created_by=user,
        created_by_name=_name(user), **extra,
    )


def _apply(operation: StockOperation, batch: PantryBatch, delta: Decimal, amount: Decimal, unit_key: str) -> None:
    after = (batch.quantity + delta).quantize(BASE_PLACES)
    if after < 0:  # durch die Prüfungen vorher ausgeschlossen; die Datenbank würde ebenfalls ablehnen
        raise PantryError('Der Bestand darf nicht negativ werden.', 'amount', 'negative')
    batch.quantity = after
    batch.emptied_at = timezone.now() if after == 0 else None
    batch.save(update_fields=['quantity', 'emptied_at', 'updated_at'])
    StockMovement.objects.create(
        operation=operation, batch=batch, delta=delta, amount=abs(amount), unit=unit_key,
        location_name=batch.location.name if batch.location else '', quantity_after=after,
    )


def _run(household: Household, request_id, work) -> Result:
    """Wiederholungsfest ausführen: bekannte request_id → vorhandener Vorgang; gleichzeitig dieselbe ID → der zweite
    findet nach dem Konflikt den ersten."""
    existing = _replayed(household, request_id)
    if existing:
        return Result(existing, False)
    try:
        with transaction.atomic():
            operation = work()
            # Home Phase 08: interne Verbindung „Niedriger Vorrat → Einkaufsliste“ (freiwillige Automatik); direkt im
            # Dienst statt über Ereignisse, ein Fehler dort bucht den Vorgang nie zurück (pantry_shopping.py).
            from haushalt import pantry_shopping

            pantry_shopping.after_stock_change(operation.product, operation.created_by, operation)
            return Result(operation, True)
    except IntegrityError:
        existing = _replayed(household, request_id)
        if existing:
            return Result(existing, False)
        raise


def validate_expiry(kind: str, value: date | None, today: date | None = None) -> tuple[str, date | None]:
    today = today or timezone.localdate()
    if kind not in Expiry.values:
        raise PantryError('Bitte eine Art der Haltbarkeit wählen.', 'expiry_kind')
    if kind == Expiry.NONE:
        return kind, None
    if value is None:
        raise PantryError('Bitte das Datum angeben (oder „unbekannt“ wählen).', 'expiry_date')
    if value > date(today.year + MAX_EXPIRY_YEARS, 12, 31):
        raise PantryError('Das Datum liegt zu weit in der Zukunft.', 'expiry_date')
    if value < date(2000, 1, 1):
        raise PantryError('Bitte ein gültiges Datum angeben.', 'expiry_date')
    return kind, value


def _check_location(household: Household, location: StorageLocation | None) -> None:
    if location is not None and (location.household_id != household.pk or location.archived_at is not None):
        raise PantryError('Dieser Lagerort ist archiviert oder gehört nicht zum Haushalt.', 'location')


def add_stock(product: PantryProduct, user, *, amount, unit: str, location: StorageLocation | None, expiry_kind: str,
              expiry_date: date | None, note: str = '', request_id=None, origin_type: str = StockOperation.Origin.MANUAL,
              origin_ref: str = '') -> Result:
    """Zugang: in eine passende offene Charge (gleicher Ort, gleiche Haltbarkeit) oder eine neue Charge."""
    household = product.household
    entered = compatible(household, product, unit)
    base = to_base(amount, entered)
    expiry_kind, expiry_date = validate_expiry(expiry_kind, expiry_date)
    _check_location(household, location)

    def work():
        locked = _lock(product)
        if locked.archived_at is not None:
            raise PantryError('Das Produkt ist archiviert. Hol es erst aus dem Archiv.', 'product')
        batches = _locked_batches(locked)
        target = next((b for b in batches if b.location_id == (location.pk if location else None)
                       and b.expiry_kind == expiry_kind and b.expiry_date == expiry_date and not note), None)
        if target is None:
            if len(batches) >= MAX_OPEN_BATCHES:
                raise PantryError(f'Höchstens {MAX_OPEN_BATCHES} offene Chargen je Produkt.', 'amount')
            target = PantryBatch.objects.create(product=locked, location=location, quantity=ZERO, unit=unit,
                                                expiry_kind=expiry_kind, expiry_date=expiry_date, note=note[:200])
        operation = _operation(locked, user, Kind.ADD, request_id, origin_type=origin_type, origin_ref=origin_ref, note=note[:200])
        _apply(operation, target, base, Decimal(str(amount).replace(',', '.')), unit)
        return operation

    return _run(household, request_id, work)


def take(product: PantryProduct, user, *, kind: str, amount, unit: str, batch_id: int | None = None,
         confirm_use_by: bool = False, note: str = '', request_id=None, today: date | None = None) -> Result:
    """Verbrauch oder Entsorgung. Ohne Charge: nach Vorschlag (früheste Haltbarkeit zuerst, über mehrere Chargen).
    Mit Charge: genau diese (Handauswahl, im Vorgang vermerkt)."""
    if kind not in (Kind.CONSUME, Kind.DISCARD):
        raise PantryError('Unbekannte Art der Entnahme.')
    household = product.household
    today = today or timezone.localdate()
    entered = compatible(household, product, unit)
    base = to_base(amount, entered)
    product_unit = unit_of(household, product.unit)

    def work():
        locked = _lock(product)
        batches = _locked_batches(locked)
        if batch_id is not None:
            chosen = next((b for b in batches if b.pk == batch_id), None)
            if chosen is None:
                raise PantryError('Diese Charge ist nicht mehr vorhanden.', 'batch', 'batch_gone')
            if kind == Kind.CONSUME and chosen.expiry_kind == Expiry.USE_BY and chosen.expiry_date and chosen.expiry_date < today and not confirm_use_by:
                raise UseByPassed(chosen)
            if chosen.quantity < base:
                raise InsufficientStock(text(chosen.quantity, unit_of(household, chosen.unit)))
            plan = [(chosen, base)]
        else:
            # Entsorgen nimmt auch Abgelaufenes, früheste Haltbarkeit zuerst; Verbrauch nie Überschrittenes (Verbrauchsdatum)
            order = suggestion_order(batches, today) if kind == Kind.CONSUME else sorted(
                [b for b in batches if b.quantity > 0], key=lambda b: (b.expiry_date is None, b.expiry_date or date.max, b.created_at, b.pk))
            available = sum((b.quantity for b in order), ZERO)
            if available < base:
                raise InsufficientStock(text(available, product_unit))
            plan, rest = [], base
            for b in order:
                if rest <= 0:
                    break
                part = min(b.quantity, rest)
                plan.append((b, part))
                rest -= part
        operation = _operation(locked, user, kind, request_id, manual_choice=batch_id is not None, note=note[:200])
        for b, part in plan:
            _apply(operation, b, -part, from_base(part, entered) if len(plan) > 1 else Decimal(str(amount).replace(',', '.')), unit)
        return operation

    return _run(household, request_id, work)


def correct(batch: PantryBatch, user, *, amount, unit: str, expected: Decimal, note: str = '', request_id=None) -> Result:
    """Charge auf die gezählte Menge setzen. `expected` ist die Menge (Basiseinheiten), die die Person gesehen hat:
    hat sich die Charge inzwischen geändert, wird nichts überschrieben (Conflict)."""
    product = batch.product
    household = product.household
    entered = compatible(household, product, unit)
    try:
        value = units.parse_amount(amount)
    except units.QuantityError as error:
        raise PantryError(str(error), 'amount') from None
    if value < 0:
        raise PantryError('Die Menge darf nicht negativ sein.', 'amount', 'negative')
    new_base = ZERO if value == 0 else to_base(value, entered)

    def work():
        locked = _lock(product)
        current = PantryBatch.objects.select_for_update().filter(pk=batch.pk, product=locked).first()
        if current is None or current.emptied_at is not None and expected != 0:
            raise Conflict('Diese Charge wurde inzwischen aufgebraucht oder entfernt.', {'quantity': '0'})
        if current.quantity != Decimal(expected).quantize(BASE_PLACES):
            batch_unit = unit_of(household, current.unit)
            raise Conflict(
                f'Inzwischen hat jemand den Bestand geändert – jetzt sind es {text(current.quantity, batch_unit)}. '
                'Bitte prüfe die Menge noch einmal.',
                {'quantity': plain(current.quantity), 'quantity_text': text(current.quantity, batch_unit)},
            )
        delta = new_base - current.quantity
        if delta == 0:
            raise PantryError('Die Menge ist unverändert.', 'amount', 'unchanged')
        operation = _operation(locked, user, Kind.CORRECT, request_id, note=note[:200])
        _apply(operation, current, delta, value, unit)
        return operation

    return _run(household, request_id, work)


def move(batch: PantryBatch, user, *, amount, unit: str, location: StorageLocation | None, request_id=None) -> Result:
    """Umlagern (ganz oder teilweise): aus der Charge ausbuchen, am Ziel in eine gleiche Charge (gleiche Haltbarkeit)
    oder eine neue einbuchen – beides in einem Vorgang, der Gesamtbestand bleibt gleich."""
    product = batch.product
    household = product.household
    entered = compatible(household, product, unit)
    base = to_base(amount, entered)
    _check_location(household, location)

    def work():
        locked = _lock(product)
        batches = _locked_batches(locked)
        source = next((b for b in batches if b.pk == batch.pk), None)
        if source is None:
            raise PantryError('Diese Charge ist nicht mehr vorhanden.', 'batch', 'batch_gone')
        if source.location_id == (location.pk if location else None):
            raise PantryError('Die Charge liegt schon dort.', 'location', 'same_location')
        if source.quantity < base:
            raise InsufficientStock(text(source.quantity, unit_of(household, source.unit)))
        target = next((b for b in batches if b.pk != source.pk and b.location_id == (location.pk if location else None)
                       and b.expiry_kind == source.expiry_kind and b.expiry_date == source.expiry_date and b.note == source.note), None)
        if target is None:
            target = PantryBatch.objects.create(product=locked, location=location, quantity=ZERO, unit=source.unit,
                                                expiry_kind=source.expiry_kind, expiry_date=source.expiry_date, note=source.note)
        operation = _operation(locked, user, Kind.MOVE, request_id)
        shown = Decimal(str(amount).replace(',', '.'))
        _apply(operation, source, -base, shown, unit)
        _apply(operation, target, base, shown, unit)
        return operation

    return _run(household, request_id, work)


def reverse(operation: StockOperation, user, *, request_id=None) -> Result:
    """Einen Vorgang zurücknehmen: Gegenbuchung jeder Bewegung, einmal je Vorgang. Würde eine Charge dadurch negativ
    (z. B. Zugang zurücknehmen, nachdem schon davon verbraucht wurde), wird nichts geändert (Conflict)."""
    household = operation.household
    if operation.kind == Kind.REVERSAL:
        raise PantryError('Eine Rücknahme lässt sich nicht zurücknehmen – erfasse den Vorgang neu.', code='not_reversible')

    def work():
        _lock(operation.product)
        if StockOperation.objects.filter(reverses=operation).exists():
            raise Conflict('Dieser Vorgang wurde schon zurückgenommen.')
        movements = list(operation.movements.select_related('batch'))
        batches = {b.pk: b for b in PantryBatch.objects.select_for_update(of=('self',)).filter(pk__in=[m.batch_id for m in movements]).select_related('location')}
        for m in movements:
            if batches[m.batch_id].quantity - m.delta < 0:
                raise Conflict('Das lässt sich nicht mehr zurücknehmen – von dieser Charge wurde inzwischen etwas verbraucht.')
        reversal = _operation(operation.product, user, Kind.REVERSAL, request_id, reverses=operation)
        for m in movements:
            _apply(reversal, batches[m.batch_id], -m.delta, m.amount, m.unit)
        return reversal

    return _run(household, request_id, work)


def new_request_id(value) -> uuid.UUID | None:
    if value in (None, ''):
        return None
    try:
        return uuid.UUID(str(value))
    except ValueError:
        raise PantryError('Ungültige Anfrage-ID.', 'request_id') from None
