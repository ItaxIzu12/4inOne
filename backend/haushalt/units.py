"""Mengen und Einheiten im Haushalt (Haushalt V2, docs/home/HOME_DATA_MODEL.md § 4).

Eine Menge ist immer `Decimal` plus Einheit. Jede Einheit gehört zu genau einer Größe (Anzahl, Gewicht, Volumen) und
entspricht einem festen Vielfachen der Basiseinheit dieser Größe (Stück, g, ml). Umrechnen geht nur innerhalb einer
Größe; „2 kg in Liter“ ist ein Fehler, keine Schätzung. Standardeinheiten stehen hier im Code, eigene Einheiten des
Haushalts in `HomeUnit`. Genutzt wird das ab der Phase Vorräte/Inventar; heute prüft es die Einheiten-Stammdaten."""

from dataclasses import dataclass
from decimal import Decimal, InvalidOperation

COUNT, MASS, VOLUME = 'COUNT', 'MASS', 'VOLUME'
BASE_SYMBOL = {COUNT: 'Stk.', MASS: 'g', VOLUME: 'ml'}

# Größte erlaubte Menge (in der angegebenen Einheit) und Nachkommastellen — fängt Tippfehler ab.
MAX_AMOUNT = Decimal('1000000')
AMOUNT_PLACES = 3
# Faktor eigener Einheiten in Basiseinheiten: z. B. 0,5 (halbes Stück) bis 1.000.000 (eine Tonne in g).
MIN_FACTOR = Decimal('0.001')
MAX_FACTOR = Decimal('1000000')


class QuantityError(ValueError):
    """Ungültige oder unverträgliche Mengenangabe; der Text ist für Menschen gedacht."""


@dataclass(frozen=True)
class Unit:
    key: str
    name: str
    symbol: str
    dimension: str
    factor: Decimal

    @property
    def is_system(self) -> bool:
        return not self.key.startswith('u')


SYSTEM_UNITS: tuple[Unit, ...] = (
    Unit('stueck', 'Stück', 'Stk.', COUNT, Decimal('1')),
    Unit('g', 'Gramm', 'g', MASS, Decimal('1')),
    Unit('kg', 'Kilogramm', 'kg', MASS, Decimal('1000')),
    Unit('ml', 'Milliliter', 'ml', VOLUME, Decimal('1')),
    Unit('l', 'Liter', 'l', VOLUME, Decimal('1000')),
)
SYSTEM_SYMBOLS = {unit.symbol.lower() for unit in SYSTEM_UNITS} | {unit.name.lower() for unit in SYSTEM_UNITS}


def system_unit(key: str) -> Unit | None:
    return next((unit for unit in SYSTEM_UNITS if unit.key == key), None)


def from_model(home_unit) -> Unit:
    """`HomeUnit` → `Unit` (Schlüssel `u<id>`, damit er sich nie mit einer Standardeinheit überschneidet)."""
    return Unit(f'u{home_unit.pk}', home_unit.name, home_unit.symbol, home_unit.dimension, home_unit.factor)


def parse_amount(value) -> Decimal:
    """Text oder Zahl → Decimal; Komma als Dezimaltrennzeichen erlaubt. Kein float (Rundungsfehler)."""
    if isinstance(value, float):
        value = repr(value)
    try:
        amount = Decimal(str(value).strip().replace(',', '.'))
    except (InvalidOperation, AttributeError):
        raise QuantityError('Bitte eine Zahl als Menge angeben.') from None
    if not amount.is_finite():
        raise QuantityError('Bitte eine Zahl als Menge angeben.')
    return amount


def validate_amount(amount, unit: Unit) -> Decimal:
    """Eine Menge in `unit` prüfen: größer als 0, höchstens MAX_AMOUNT, höchstens drei Nachkommastellen, und bei
    Anzahl-Einheiten ganze Basisstücke (1,5 Packungen à 2 Stück = 3 Stück ist erlaubt, 0,5 Stück nicht)."""
    amount = parse_amount(amount)
    if amount <= 0:
        raise QuantityError('Die Menge muss größer als 0 sein.')
    if amount > MAX_AMOUNT:
        raise QuantityError('Die Menge ist zu groß.')
    if amount != amount.quantize(Decimal(1).scaleb(-AMOUNT_PLACES)):
        raise QuantityError('Bitte höchstens drei Nachkommastellen angeben.')
    if unit.dimension == COUNT and (amount * unit.factor) % 1 != 0:
        raise QuantityError(f'„{unit.name}“ zählt ganze Stück – bitte eine passende Menge angeben.')
    return amount


def to_base(amount, unit: Unit) -> Decimal:
    return validate_amount(amount, unit) * unit.factor


def convert(amount, source: Unit, target: Unit) -> Decimal:
    """`amount` von `source` in `target` umrechnen; verschiedene Größen sind ein Fehler (QuantityError)."""
    if source.dimension != target.dimension:
        raise QuantityError(f'{source.name} und {target.name} lassen sich nicht ineinander umrechnen.')
    return (to_base(amount, source) / target.factor).normalize()


def validate_factor(value) -> Decimal:
    factor = parse_amount(value)
    if not MIN_FACTOR <= factor <= MAX_FACTOR:
        raise QuantityError('Der Umrechnungswert muss zwischen 0,001 und 1.000.000 liegen.')
    if factor != factor.quantize(Decimal('0.001')):
        raise QuantityError('Der Umrechnungswert darf höchstens drei Nachkommastellen haben.')
    return factor
