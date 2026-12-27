"""Lumiknot Home → Finanzen (Home Phase 08, docs/home/HOME_CONNECTION_ENGINE.md §§ 1 und 4).

Zwei freiwillige Verbindungen, beide nach dem Muster der Reiseausgaben (connections/trip_finance.py):

1. **Einkauf → Finanzen.** Ein abgeschlossener Einkauf, der beim Abschluss ohne Betrag blieb (oder dessen Buchung
   gelöscht wurde), lässt sich nachträglich buchen – neu (Betrag, Datum, Kategorie, Beschreibung) oder mit einer
   vorhandenen Ausgabe verknüpfen. Die Zuordnung ist das Feld `ShoppingTrip.transaction` (eine Quelle, kein zweiter
   Datensatz). Nur die Person, die eingekauft hat: Finanzen gehören einer Person (ADR-001), andere Mitglieder sehen
   weder ob noch wie gebucht wurde. Doppelt geht nicht: Einkauf gesperrt, je Einkauf eine Buchung, je Buchung ein
   Einkauf (Datenbank-Constraint `haushalt_trip_unique_transaction`).

2. **Anschaffung → Finanzen.** Ein Inventargegenstand lässt sich mit einer vorhandenen Ausgabe verknüpfen (auch mit
   der Buchung eines Einkaufs, in dem er gekauft wurde) oder als neue Ausgabe buchen. Bevor eine NEUE Ausgabe
   entsteht, sucht der Dienst nach einer Buchung, die dieselbe Anschaffung sein könnte (Einkauf, der den Gegenstand
   nennt; gleicher Betrag ±3 %, ±3 Tage). Gibt es eine, antwortet er mit 409 und den Kandidaten – die Person
   verknüpft dann, oder bestätigt ausdrücklich, dass es eine andere Zahlung war. So wird eine schon als Einkauf
   erfasste Anschaffung nicht unbemerkt ein zweites Mal Ausgabe.

Beide legen zusätzlich eine automatische Verbindung an, wo die Engine eine Art kennt (Gerät → Transaktion,
„Finanziert durch“), und schreiben die Änderungshistorie `HomeLinkEvent` (ohne Inhalte). Trennen löscht nur eine
hier entstandene Buchung (weich, wie Löschen in Finanzen); eine nur verknüpfte bleibt unverändert.

Konten: Die privaten Finanzen kennen keine Konten (die Konten der früheren Haushaltsfinanzen sind eingefroren). Eine
Kontoauswahl gibt es deshalb nicht – Blocker und Schnittstelle in HOME_CONNECTION_ENGINE.md § 8.
"""

from __future__ import annotations

import re
from datetime import date, timedelta
from decimal import Decimal, InvalidOperation

from django.db import IntegrityError, transaction
from django.utils import timezone

from connections import services
from connections.models import (
    AssetPurchaseBooking, Connection, HomeLinkAction, HomeLinkEvent, HomeLinkKind, ObjectType, Origin, RelationType,
    TripExpenseBooking,
)
from connections.registry import KINDS
from core.models import HouseholdMembership
from finanzen.public import BookingRejected, Transaction, book_household_expense, own_expense_categories
from haushalt import services as home_services
from haushalt.models import FolderEntry, ShoppingTrip

SUGGEST_DAYS = 3
SHOPPING_MATCH_DAYS = 14
SUGGEST_TOLERANCE = Decimal('0.03')
SUGGEST_LIMIT = 5
ONLY_BUYER = 'Nur wer eingekauft hat, kann den Einkauf in die eigenen Finanzen übernehmen.'
SOURCE_SHOPPING = 'SHOPPING'
SOURCE_ASSET = 'ASSET'


class HomeFinanceError(Exception):
    def __init__(self, message: str, status: int = 400, code: str = 'invalid', extra: dict | None = None):
        super().__init__(message)
        self.message = message
        self.status = status
        self.code = code
        self.extra = extra or {}


def log(user, kind: str, source_id: int, action: str, target_id: int | None = None) -> None:
    HomeLinkEvent.objects.create(owner=user, kind=kind, source_id=source_id, target_id=target_id, action=action)


def history(user, kind: str, source_id: int, limit: int = 10) -> list[dict]:
    events = HomeLinkEvent.objects.filter(owner=user, kind=kind, source_id=source_id)[:limit]
    return [{'action': e.action, 'label': HomeLinkAction(e.action).label, 'at': e.at.isoformat()} for e in events]


# --------------------------------------------------------------------------- gemeinsame Bausteine


def _tx_dict(tx: Transaction) -> dict:
    return {
        'id': tx.pk,
        'amount': str(tx.amount),
        'date': tx.datum.isoformat(),
        'description': tx.description,
        'category': tx.category.name if tx.category_id else '',
        'source': tx.source,
    }


def parse_amount(raw) -> Decimal:
    try:
        value = Decimal(str(raw).replace(',', '.'))
    except (InvalidOperation, TypeError, ValueError):
        raise HomeFinanceError('Bitte gib einen gültigen Betrag an.') from None
    if not value.is_finite():
        raise HomeFinanceError('Bitte gib einen gültigen Betrag an.')
    if abs(value) >= Decimal('100000000'):  # mehr fasst Finanzen nicht (10 Stellen); quantize() scheitert sonst
        raise HomeFinanceError('Der Betrag ist zu groß.')
    if value != value.quantize(Decimal('0.01')):
        raise HomeFinanceError('Bitte höchstens zwei Nachkommastellen.')
    return value


def parse_date(raw) -> date:
    try:
        return date.fromisoformat(str(raw))
    except (TypeError, ValueError):
        raise HomeFinanceError('Bitte gib ein gültiges Datum an.') from None


def _category(user, data: dict):
    """Eigene Kategorie per ID (fremde → 404, nie ein Hinweis auf ihre Existenz) oder per Name."""
    raw = data.get('category')
    if raw in (None, ''):
        name = str(data.get('category_name') or '').strip()
        if len(name) > 120:
            raise HomeFinanceError('Der Name der Kategorie ist zu lang.')
        return None, name or None
    try:
        category_id = int(str(raw))
    except ValueError:
        raise HomeFinanceError('Ungültige Kategorie.') from None
    category = own_expense_categories(user).filter(pk=category_id).first()
    if category is None:
        raise HomeFinanceError('Diese Kategorie gibt es nicht.', 404)
    return category, None


def categories(user) -> list[dict]:
    return [{'id': c.pk, 'name': c.name} for c in own_expense_categories(user)[:200]]


def _own_expense(user, raw) -> Transaction:
    try:
        tx_id = int(str(raw))
    except ValueError:
        raise HomeFinanceError('Ungültige Buchung.') from None
    tx = Transaction.objects.filter(owner=user, pk=tx_id, type='EXPENSE').select_related('category').first()
    if tx is None:
        raise HomeFinanceError(services.OBJECT_NOT_FOUND, 404)
    return tx


def _near(user, amount: Decimal | None, day: date, exclude_ids) -> list[Transaction]:
    if amount is None or amount <= 0:
        return []
    low, high = amount * (1 - SUGGEST_TOLERANCE), amount * (1 + SUGGEST_TOLERANCE)
    candidates = (
        Transaction.objects.filter(
            owner=user, type='EXPENSE', currency='EUR', amount__gte=low, amount__lte=high,
            datum__gte=day - timedelta(days=SUGGEST_DAYS), datum__lte=day + timedelta(days=SUGGEST_DAYS),
        )
        .exclude(pk__in=exclude_ids)
        .select_related('category')
    )
    return sorted(candidates, key=lambda tx: (abs(tx.amount - amount), abs((tx.datum - day).days), tx.pk))[:SUGGEST_LIMIT]


# --------------------------------------------------------------------------- 1. Einkauf → Finanzen


def _visible_trip(user, trip_id: int) -> ShoppingTrip:
    membership = home_services.membership_for(user)
    trip = None
    if membership is not None:
        trip = ShoppingTrip.objects.filter(pk=trip_id, household_id=membership.household_id).first()
    if trip is None:
        raise HomeFinanceError(services.OBJECT_NOT_FOUND, 404)
    return trip


def can_book_trip(user, trip: ShoppingTrip) -> bool:
    if trip.completed_by_id != user.pk:
        return False
    membership = home_services.membership_for(user)
    return membership is not None and membership.role != HouseholdMembership.Role.CHILD_ACCOUNT


def _live_trip_tx(user, trip: ShoppingTrip) -> Transaction | None:
    if trip.transaction_id is None:
        return None
    return Transaction.objects.filter(owner=user, pk=trip.transaction_id).select_related('category').first()


def _used_by_home(user):
    """Buchungen, die schon einem Einkauf oder einer Reiseausgabe gehören (nicht noch einmal vorschlagen)."""
    shopping = ShoppingTrip.objects.filter(transaction__owner=user).values_list('transaction_id', flat=True)
    trips = TripExpenseBooking.objects.filter(owner=user).values_list('transaction_id', flat=True)
    return set(shopping) | set(trips)


def _trip_defaults(trip: ShoppingTrip) -> dict:
    items = list(trip.items.all())
    names = [i.name for i in items] or list(trip.item_names or [])
    description = f'Einkauf: {", ".join(names)}' if names else 'Einkauf'
    if trip.store:
        description = f'{description} ({trip.store})'
    return {
        'amount': str(trip.amount) if trip.amount is not None else None,
        'date': (trip.purchased_on or timezone.localdate(trip.completed_at)).isoformat(),
        'description': description[:255],
        'category_name': home_services._dominant_category_name(items) or 'Lebensmittel',
    }


def trip_state(user, trip_id: int) -> dict:
    trip = _visible_trip(user, trip_id)
    allowed = can_book_trip(user, trip)
    tx = _live_trip_tx(user, trip) if allowed else None
    defaults = _trip_defaults(trip) if allowed else None
    booking = None
    if tx is not None:
        booking = {
            'transaction': _tx_dict(tx),
            'created_here': trip.transaction_created_here,
            'linked_at': trip.transaction_linked_at.isoformat() if trip.transaction_linked_at else None,
        }
    suggestions = []
    if allowed and tx is None and defaults and defaults['amount']:
        suggestions = [_tx_dict(t) for t in _near(user, Decimal(defaults['amount']), date.fromisoformat(defaults['date']), _used_by_home(user))]
    return {
        'trip': trip.pk,
        'can_book': allowed,
        'booking': booking,
        'defaults': defaults if allowed and tx is None else None,
        'categories': categories(user) if allowed and tx is None else [],
        'suggestions': suggestions,
        'history': history(user, HomeLinkKind.SHOPPING_FINANCE, trip.pk) if allowed else [],
    }


def book_trip(user, trip_id: int, data: dict) -> tuple[dict, bool]:
    """{amount, date, description?, category | category_name} bucht neu, {transaction: id} verknüpft.
    Schon gebucht → 409; gleichzeitige Anfragen → genau eine Buchung (Sperre auf den Einkauf)."""
    trip = _visible_trip(user, trip_id)
    if not can_book_trip(user, trip):
        raise HomeFinanceError(ONLY_BUYER, 403)
    with transaction.atomic():
        trip = ShoppingTrip.objects.select_for_update().get(pk=trip.pk)
        if trip.transaction_id is not None:
            if Transaction.objects.filter(pk=trip.transaction_id).exists():
                raise HomeFinanceError('Dieser Einkauf steht schon in deinen Finanzen.', 409, 'already_booked')
        link_id = data.get('transaction')
        if link_id not in (None, ''):
            tx = _own_expense(user, link_id)
            if tx.pk in _used_by_home(user) - ({trip.transaction_id} if trip.transaction_id else set()):
                raise HomeFinanceError('Diese Buchung gehört schon zu einem anderen Einkauf oder einer Reiseausgabe.', 409, 'transaction_taken')
            created = False
        else:
            category, category_name = _category(user, data)
            defaults = _trip_defaults(trip)
            amount = parse_amount(data.get('amount'))
            day = parse_date(data.get('date') or defaults['date'])
            description = str(data.get('description') or defaults['description'])
            try:
                tx = book_household_expense(user, amount, day, description, source=SOURCE_SHOPPING, category=category,
                                            category_name=category_name or defaults['category_name'])
            except BookingRejected as exc:
                raise HomeFinanceError(str(exc)) from None
            created = True
        trip.transaction = tx
        trip.transaction_linked_at = timezone.now()
        trip.transaction_created_here = created
        try:
            with transaction.atomic():
                trip.save(update_fields=['transaction', 'transaction_linked_at', 'transaction_created_here'])
        except IntegrityError:
            raise HomeFinanceError('Diese Buchung gehört schon zu einem anderen Einkauf.', 409, 'transaction_taken') from None
        log(user, HomeLinkKind.SHOPPING_FINANCE, trip.pk, HomeLinkAction.CREATE if created else HomeLinkAction.LINK, tx.pk)
    return trip_state(user, trip.pk), created


def unbook_trip(user, trip_id: int) -> dict:
    trip = _visible_trip(user, trip_id)
    if not can_book_trip(user, trip):
        raise HomeFinanceError(ONLY_BUYER, 403)
    with transaction.atomic():
        trip = ShoppingTrip.objects.select_for_update().get(pk=trip.pk)
        tx = _live_trip_tx(user, trip)
        if trip.transaction_id is None:
            raise HomeFinanceError('Dieser Einkauf steht nicht in deinen Finanzen.', 404)
        if tx is not None and trip.transaction_created_here:
            tx.soft_delete()
        old = trip.transaction_id
        trip.transaction = None
        trip.transaction_linked_at = None
        trip.transaction_created_here = True
        trip.save(update_fields=['transaction', 'transaction_linked_at', 'transaction_created_here'])
        log(user, HomeLinkKind.SHOPPING_FINANCE, trip.pk, HomeLinkAction.UNLINK, old)
    return trip_state(user, trip.pk)


# --------------------------------------------------------------------------- 4. Anschaffung → Finanzen


def _visible_entry(user, entry_id: int) -> FolderEntry:
    entry = KINDS[ObjectType.DEVICE].visible(user).filter(pk=entry_id).first()
    if entry is None:
        raise HomeFinanceError(services.OBJECT_NOT_FOUND, 404)
    return entry


def _live_asset(user, entry_id: int) -> tuple[AssetPurchaseBooking, Transaction] | None:
    record = AssetPurchaseBooking.objects.filter(owner=user, entry_id=entry_id).first()
    if record is None:
        return None
    tx = Transaction.objects.filter(owner=user, pk=record.transaction_id).select_related('category').first()
    return (record, tx) if tx is not None else None


def _asset_defaults(user, entry: FolderEntry) -> dict:
    visible_cost = home_services.can_see_cost(entry, user)
    price = entry.purchase_price if visible_cost and entry.purchase_price is not None and (entry.purchase_currency or 'EUR') == 'EUR' else None
    day = entry.purchase_date or timezone.localdate()
    return {
        'amount': str(price) if price is not None else None,
        'date': day.isoformat(),
        'description': f'Anschaffung: {entry.name}'[:255],
        'category_name': 'Haushalt',
    }


def _mentions(text: str, name: str) -> bool:
    words = [w for w in re.split(r'\W+', name.lower()) if len(w) >= 3]
    hay = text.lower()
    return bool(words) and all(re.search(rf'\b{re.escape(w)}', hay) for w in words)


def duplicate_candidates(user, entry: FolderEntry, amount: Decimal | None, day: date) -> list[dict]:
    """Ausgaben, die schon diese Anschaffung sein könnten: ein Einkauf (Herkunft Einkauf), der den Gegenstand nennt,
    oder eine Ausgabe mit gleichem Betrag (±3 %) um das Kaufdatum (±3 Tage)."""
    shopping = Transaction.objects.filter(
        owner=user, type='EXPENSE', source=SOURCE_SHOPPING,
        datum__gte=day - timedelta(days=SHOPPING_MATCH_DAYS), datum__lte=day + timedelta(days=SHOPPING_MATCH_DAYS),
    ).select_related('category')
    found = {tx.pk: tx for tx in shopping if _mentions(tx.description, entry.name)}
    for tx in _near(user, amount, day, set()):
        found.setdefault(tx.pk, tx)
    ranked = sorted(found.values(), key=lambda tx: (abs((tx.datum - day).days), tx.pk))
    return [_tx_dict(tx) | {'reason': 'Einkauf nennt den Gegenstand' if tx.source == SOURCE_SHOPPING and _mentions(tx.description, entry.name) else 'Gleicher Betrag um das Kaufdatum'} for tx in ranked[:SUGGEST_LIMIT]]


def asset_state(user, entry_id: int) -> dict:
    entry = _visible_entry(user, entry_id)
    live = _live_asset(user, entry.pk)
    booking = None
    if live:
        record, tx = live
        booking = {'transaction': _tx_dict(tx), 'created_here': record.created_transaction, 'linked_at': record.created_at.isoformat()}
    defaults = _asset_defaults(user, entry) if live is None else None
    candidates = []
    if defaults is not None:
        amount = Decimal(defaults['amount']) if defaults['amount'] else None
        candidates = duplicate_candidates(user, entry, amount, date.fromisoformat(defaults['date']))
    return {
        'entry': entry.pk,
        'can_book': True,
        'booking': booking,
        'defaults': defaults,
        'categories': categories(user) if live is None else [],
        'suggestions': candidates,
        'history': history(user, HomeLinkKind.ASSET_FINANCE, entry.pk),
    }


def book_asset(user, entry_id: int, data: dict) -> tuple[dict, bool]:
    """{transaction: id} verknüpft (auch mit der Buchung eines Einkaufs); {amount, date, …} bucht neu – mit möglichem
    Duplikat nur nach {confirm_new: true}, sonst 409 `possible_duplicate` mit den Kandidaten."""
    entry = _visible_entry(user, entry_id)
    with transaction.atomic():
        # Sperre auf den Gegenstand: zwei gleichzeitige Anfragen derselben Person ergeben höchstens eine Buchung.
        FolderEntry.objects.select_for_update().filter(pk=entry.pk).first()
        stale = AssetPurchaseBooking.objects.select_for_update().filter(owner=user, entry_id=entry.pk).first()
        if stale is not None:
            if Transaction.objects.filter(owner=user, pk=stale.transaction_id).exists():
                raise HomeFinanceError('Diese Anschaffung steht schon in deinen Finanzen.', 409, 'already_booked')
            stale.delete()
        link_id = data.get('transaction')
        if link_id not in (None, ''):
            tx = _own_expense(user, link_id)
            created = False
        else:
            category, category_name = _category(user, data)
            defaults = _asset_defaults(user, entry)
            amount = parse_amount(data.get('amount'))
            day = parse_date(data.get('date') or defaults['date'])
            if not data.get('confirm_new'):
                candidates = duplicate_candidates(user, entry, amount, day)
                if candidates:
                    raise HomeFinanceError(
                        'Es gibt schon eine Ausgabe, die diese Anschaffung sein könnte. Verknüpfe sie – oder bestätige, '
                        'dass es eine andere Zahlung war.', 409, 'possible_duplicate', {'candidates': candidates},
                    )
            description = str(data.get('description') or defaults['description'])
            try:
                tx = book_household_expense(user, amount, day, description, source=SOURCE_ASSET, category=category,
                                            category_name=category_name or defaults['category_name'])
            except BookingRejected as exc:
                raise HomeFinanceError(str(exc)) from None
            created = True
        try:
            with transaction.atomic():
                AssetPurchaseBooking.objects.create(owner=user, entry_id=entry.pk, transaction_id=tx.pk, created_transaction=created)
        except IntegrityError:
            raise HomeFinanceError('Diese Anschaffung steht schon in deinen Finanzen.', 409, 'already_booked') from None
        services.ensure_automated_connection(user, ObjectType.DEVICE, entry.pk, ObjectType.TRANSACTION, tx.pk, RelationType.FUNDED_BY)
        log(user, HomeLinkKind.ASSET_FINANCE, entry.pk, HomeLinkAction.CREATE if created else HomeLinkAction.LINK, tx.pk)
    return asset_state(user, entry.pk), created


def unbook_asset(user, entry_id: int) -> dict:
    entry = _visible_entry(user, entry_id)
    with transaction.atomic():
        record = AssetPurchaseBooking.objects.select_for_update().filter(owner=user, entry_id=entry.pk).first()
        if record is None:
            raise HomeFinanceError('Diese Anschaffung steht nicht in deinen Finanzen.', 404)
        tx = Transaction.objects.filter(owner=user, pk=record.transaction_id).first()
        shared = AssetPurchaseBooking.objects.filter(owner=user, transaction_id=record.transaction_id).exclude(pk=record.pk).exists()
        if tx is not None and record.created_transaction and not shared:
            tx.soft_delete()
        Connection.objects.filter(
            source_type=ObjectType.DEVICE, source_id=entry.pk, target_type=ObjectType.TRANSACTION,
            target_id=record.transaction_id, origin=Origin.AUTOMATED,
        ).delete()
        log(user, HomeLinkKind.ASSET_FINANCE, entry.pk, HomeLinkAction.UNLINK, record.transaction_id)
        record.delete()
    return asset_state(user, entry.pk)
