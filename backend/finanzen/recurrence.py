"""Vorkommen wiederkehrender Zahlungen (docs/FINANZEN_V1.md § 3.7, D21) — reine Datumsrechnung, keine Datenbankzugriffe
außer dem gebündelten Laden in `occurrences_for`.

Monatsende-Regel: Ein Ankertag, den der Monat nicht hat, fällt auf dessen letzten Tag (31. → 30.4., 28./29.2.);
der nächste Monat kehrt zum Ankertag zurück. Gerechnet wird immer vom Anker aus (n-tes Vorkommen), nie vom vorigen
Vorkommen — sonst „wanderte“ der 31. nach einem Februar dauerhaft auf den 28."""

from __future__ import annotations

import calendar
from dataclasses import dataclass
from datetime import date, timedelta
from decimal import Decimal
from typing import Iterator

MONTHS = {'MONTHLY': 1, 'QUARTERLY': 3, 'HALF_YEARLY': 6, 'YEARLY': 12}
MAX_OCCURRENCES = 5000  # Schutz vor endlosen Schleifen bei kaputten Daten


def add_months(anchor: date, months: int) -> date:
    total = anchor.month - 1 + months
    year, month = anchor.year + total // 12, total % 12 + 1
    return date(year, month, min(anchor.day, calendar.monthrange(year, month)[1]))


def nth(frequency: str, anchor: date, n: int) -> date:
    if frequency == 'WEEKLY':
        return anchor + timedelta(weeks=n)
    return add_months(anchor, MONTHS[frequency] * n)


def dates_between(frequency: str, anchor: date, end_date: date | None, start: date, end: date) -> Iterator[date]:
    """Fälligkeiten im halboffenen Zeitraum [start, end), höchstens bis `end_date` (einschließlich)."""
    if frequency == 'ONCE':
        if start <= anchor < end and (end_date is None or anchor <= end_date):
            yield anchor
        return
    n = 0
    if frequency == 'WEEKLY' and start > anchor:
        n = max(0, (start - anchor).days // 7)
    elif start > anchor:
        step = MONTHS[frequency]
        n = max(0, ((start.year - anchor.year) * 12 + start.month - anchor.month) // step - 1)
    for _ in range(MAX_OCCURRENCES):
        day = nth(frequency, anchor, n)
        if day >= end or (end_date is not None and day > end_date):
            return
        if day >= start:
            yield day
        n += 1


@dataclass(frozen=True)
class Occurrence:
    rule_id: int
    title: str
    type: str
    category_id: int | None
    date: date
    amount: Decimal
    status: str  # planned · due · booked · skipped · cancelled (Vertrag gekündigt/beendet: entfällt)
    transaction_id: int | None
    source_type: str
    source_id: int | None


def occurrences_for(owner, start: date, end: date, *, rules=None, today: date | None = None) -> list[Occurrence]:
    """Alle Vorkommen der (aktiven) Regeln einer Person im Zeitraum, mit Status:

    - booked: eine nicht gelöschte Transaktion zeigt auf (Regel, Tag) — Betrag der Buchung,
    - skipped: ausgesetzt (RuleException SKIP),
    - due: fällig (Tag ≤ heute), noch nicht gebucht,
    - planned: künftig, noch nicht gebucht (ggf. mit geändertem Betrag aus RuleException AMOUNT).
    Inaktive Regeln liefern nur ihre gebuchten Vorkommen (Historie bleibt sichtbar)."""
    from django.utils import timezone

    from .models import PaymentRule, RuleException, Transaction

    today = today or timezone.localdate()
    rules = list(rules if rules is not None else PaymentRule.objects.filter(owner=owner, currency='EUR'))
    if not rules:
        return []
    ids = [r.pk for r in rules]
    booked = {
        (t.rule_id, t.occurrence_date): t
        for t in Transaction.objects.filter(owner=owner, rule_id__in=ids, occurrence_date__gte=start, occurrence_date__lt=end)
    }
    exceptions = {(e.rule_id, e.occurrence_date): e for e in RuleException.objects.filter(rule_id__in=ids, occurrence_date__gte=start, occurrence_date__lt=end)}
    # Vertragsregeln (D27): Rhythmus, Beginn, Ende und Betrag live aus dem Haushaltsordner.
    from .contracts import SOURCE, contracts_for, schedule

    contract_ids = {r.source_id for r in rules if r.source_type == SOURCE and r.source_id}
    contracts = {c['id']: c for c in contracts_for(owner, contract_ids)} if contract_ids else {}
    result: list[Occurrence] = []
    for rule in rules:
        frequency, anchor, end_date, amount_on, plannable = rule.frequency, rule.anchor_date, rule.end_date, (lambda day, r=rule: r.amount), True
        if rule.source_type == SOURCE:
            plan = schedule(contracts.get(rule.source_id), rule)
            frequency, anchor, end_date, amount_on, plannable = plan.frequency, plan.anchor, plan.end, plan.amount_on, plan.plannable
        days = set(dates_between(frequency, anchor, end_date, start, end)) if rule.active and plannable else set()
        cancelled = set()
        if rule.source_type == SOURCE and end_date is not None and rule.active and plannable:
            cancelled = {d for d in dates_between(frequency, anchor, None, start, end) if d > end_date}
        days |= {d for (rid, d) in booked if rid == rule.pk} | cancelled
        for day in sorted(days):
            booking = booked.get((rule.pk, day))
            exception = exceptions.get((rule.pk, day))
            if booking is not None:
                status, amount = 'booked', booking.amount
            elif day in cancelled:
                status, amount = 'cancelled', amount_on(day)
            elif exception is not None and exception.action == RuleException.Action.SKIP:
                status, amount = 'skipped', amount_on(day)
            else:
                amount = exception.amount if exception is not None else amount_on(day)
                status = 'due' if day <= today else 'planned'
            result.append(Occurrence(rule.pk, rule.title, rule.type, rule.category_id, day, amount, status,
                                     booking.pk if booking else None, rule.source_type, rule.source_id))
    result.sort(key=lambda o: (o.date, o.title.lower(), o.rule_id))
    return result
