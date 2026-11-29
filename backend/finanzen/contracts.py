"""Finanzen › Verträge & Abos (D24, D27): eine Quelle (Haushaltsordner), zwei Ansichten.

Finanzen liest Verträge nur über `core.registry.CONTRACT_SOURCES` (öffentliche Schnittstelle des Haushalts) und
verknüpft sie mit einer Zahlungsregel (`PaymentRule`, source_type='CONTRACT'). Betrag, Rhythmus, Beginn, Ende und
angekündigte Preisänderung werden bei jeder Berechnung **aus dem Vertrag** gelesen: Änderungen am Vertrag wirken auf
künftige, nicht bestätigte Zahlungen; bestätigte Transaktionen behalten ihren Betrag (sie sind eigene Datensätze)."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date
from decimal import ROUND_HALF_UP, Decimal
from typing import Callable

from core import registry

SOURCE = 'CONTRACT'
FREQUENCY = {'MONTHLY': 'MONTHLY', 'QUARTERLY': 'QUARTERLY', 'YEARLY': 'YEARLY', 'ONE_TIME': 'ONCE'}
MONTHS = {'MONTHLY': 1, 'QUARTERLY': 3, 'YEARLY': 12}
CENT = Decimal('0.01')


def contracts_for(user, ids=None) -> list[dict]:
    result: list[dict] = []
    for source in registry.hooks(registry.CONTRACT_SOURCES):
        result.extend(source(user, ids))
    return result


def yearly_cost(contract: dict) -> Decimal | None:
    """Normalisierte Jahreskosten (FCS § 6.3: nur Anzeige, Monatssummen nutzen echte Zahlungstage). Einmalige Kosten
    und private Beträge anderer Personen: None."""
    months = MONTHS.get(contract['billing_cycle'])
    if months is None or contract['cost'] is None:
        return None
    return (contract['cost'] * 12 / months).quantize(CENT, rounding=ROUND_HALF_UP)


def monthly_cost(contract: dict) -> Decimal | None:
    yearly = yearly_cost(contract)
    return None if yearly is None else (yearly / 12).quantize(CENT, rounding=ROUND_HALF_UP)


def runs_out(contract: dict) -> bool:
    """Endet der Vertrag am `end_date`? Ja, wenn gekündigt/beendet oder ohne automatische Verlängerung."""
    return contract['end_date'] is not None and (
        contract['status'] in ('CANCELLED', 'ENDED') or contract['stored_status'] in ('CANCELLED', 'ENDED') or not contract['auto_renewal'])


@dataclass(frozen=True)
class Schedule:
    frequency: str
    anchor: date
    end: date | None
    amount_on: Callable[[date], Decimal]
    plannable: bool


def schedule(contract: dict | None, rule) -> Schedule:
    """Zahlungsplan einer Vertragsregel. Ohne sichtbaren Vertrag oder Betrag: nichts mehr planbar (gebuchte bleiben)."""
    if contract is None or contract['cost'] is None or contract['cost'] <= 0:
        return Schedule(rule.frequency, rule.anchor_date, rule.end_date, lambda day: rule.amount, False)
    cost, next_cost, next_from = contract['cost'], contract['next_cost'], contract['next_cost_from']

    def amount_on(day: date) -> Decimal:
        return next_cost if next_cost is not None and next_from is not None and day >= next_from else cost

    return Schedule(FREQUENCY.get(contract['billing_cycle'], rule.frequency), contract['start_date'] or rule.anchor_date,
                    contract['end_date'] if runs_out(contract) else None, amount_on, True)
