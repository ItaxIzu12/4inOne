"""Reiseausgabe in Finanzen übernehmen (Reisen V2 E11, docs/DECISIONS.md D36).

Wer eine Reiseausgabe bezahlt hat, kann sie als eigene Ausgabe in Euro in die PRIVATEN Finanzen übernehmen – oder
mit einer schon vorhandenen Buchung (von Hand erfasst, importiert) verknüpfen. Nach ADR-001 nur die eigene Person:
Mitreisende sehen weder ob noch wie gebucht wurde.

Doppelt geht nicht:
- je Person und Ausgabe höchstens eine Zuordnung, je Buchung höchstens eine Ausgabe (TripExpenseBooking, Datenbank-
  Constraints, auch bei zwei gleichzeitigen Anfragen);
- vor dem Anlegen schlägt der Dialog passende vorhandene Buchungen vor (gleicher Betrag ±3 %, ±3 Tage).

Die Buchung bekommt zusätzlich eine Verbindung Reise → Transaktion („Finanziert durch“), damit sie im Reisebudget in
Finanzen („ausgegeben“) zählt. Weich gelöschte Buchungen gelten als nicht gebucht; die Ausgabe lässt sich dann neu
übernehmen. Rückgängig machen löscht nur eine hier entstandene Buchung (weich), eine verknüpfte bleibt unverändert.

Erstattungen (Travel TC1, 18.12.2026, docs/travel/TRAVEL_CONNECTION_ENGINE.md § 4): eine Reise-Erstattung wird in
Finanzen eine Erstattung (`REFUND`), nie eine Ausgabe. Steht die erstattete Reiseausgabe schon in meinen Finanzen,
bezieht sich die Erstattung auf diese Buchung (Kategorie und Obergrenze wie in Finanzen). Verknüpfen geht nur mit
einer Buchung derselben Art. Übernehmen darf, wer die Erstattung bekommen hat (Feld „bezahlt von“).
"""

from __future__ import annotations

from datetime import date, timedelta
from decimal import Decimal, InvalidOperation

from django.db import IntegrityError, transaction

from connections import services
from connections.models import Connection, ObjectType, Origin, RelationType, TripExpenseBooking
from connections.registry import KINDS
from core import fx
from finanzen.public import BookingRejected, Transaction, book_trip_expense, book_trip_refund
from reisen.models import TripExpense

SUGGEST_DAYS = 3
SUGGEST_TOLERANCE = Decimal('0.03')
SUGGEST_LIMIT = 5
ONLY_PAYER = 'Nur wer die Ausgabe bezahlt hat, kann sie in die eigenen Finanzen übernehmen.'
ONLY_RECEIVER = 'Nur wer die Erstattung bekommen hat, kann sie in die eigenen Finanzen übernehmen.'
WRONG_KIND = {
    'EXPENSE': 'Eine Reiseausgabe lässt sich nur mit einer Ausgabe in Finanzen verknüpfen.',
    'REFUND': 'Eine Erstattung lässt sich nur mit einer Erstattung in Finanzen verknüpfen.',
}


class TripFinanceError(Exception):
    def __init__(self, message: str, status: int = 400):
        super().__init__(message)
        self.message = message
        self.status = status


# --------------------------------------------------------------------------- Lesen


def _visible_trip_ids(user):
    return KINDS[ObjectType.TRIP].visible(user).values('pk')


def tx_type(expense: TripExpense) -> str:
    """Art der Buchung in Finanzen: eine Reise-Erstattung wird eine Erstattung, alles andere eine Ausgabe."""
    return 'REFUND' if expense.kind == TripExpense.Kind.REFUND else 'EXPENSE'


def can_book(user, expense: TripExpense) -> bool:
    """Wer bezahlt hat (bei einer Erstattung: wer sie bekommen hat); ältere Einträge ohne Zahler nur die Person, der
    die Reise gehört. Die Art entscheidet nicht über das Recht, sondern über die Buchungsart (`tx_type`)."""
    if expense.paid_by_id is not None:
        return expense.paid_by_id == user.pk
    return expense.trip.owner_id == user.pk


def _expense(user, expense_id: int) -> TripExpense:
    expense = TripExpense.objects.select_related('trip').filter(pk=expense_id, trip__in=_visible_trip_ids(user)).first()
    if expense is None:
        raise TripFinanceError(services.OBJECT_NOT_FOUND, 404)
    return expense


def _live_bookings(user, records) -> dict[int, tuple[TripExpenseBooking, Transaction]]:
    """Ausgabe-ID → (Zuordnung, Buchung) – nur, solange die Buchung nicht gelöscht ist."""
    records = list(records)
    transactions = Transaction.objects.filter(owner=user, pk__in=[r.transaction_id for r in records]).select_related('category').in_bulk()
    return {r.expense_id: (r, transactions[r.transaction_id]) for r in records if r.transaction_id in transactions}


def _tx_dict(tx: Transaction) -> dict:
    return {
        'id': tx.pk,
        'amount': str(tx.amount),
        'date': tx.datum.isoformat(),
        'description': tx.description,
        'category': tx.category.name if tx.category_id else '',
        'type': tx.type,
    }


def _booking_dict(record: TripExpenseBooking, tx: Transaction) -> dict:
    return {'transaction': _tx_dict(tx), 'created_here': record.created_transaction}


def trip_states(user, trip_id: int) -> dict:
    """GET reisen/<id>/finanzen/: je Ausgabe der Reise, ob ich sie übernehmen kann und ob sie schon gebucht ist."""
    trip = KINDS[ObjectType.TRIP].visible(user).filter(pk=trip_id).first()
    if trip is None:
        raise TripFinanceError(services.OBJECT_NOT_FOUND, 404)
    expenses = list(TripExpense.objects.filter(trip=trip).only('pk', 'paid_by_id', 'trip_id', 'kind'))
    for expense in expenses:
        expense.trip = trip
    live = _live_bookings(user, TripExpenseBooking.objects.filter(owner=user, expense_id__in=[e.pk for e in expenses]))
    return {
        'expenses': {
            str(e.pk): {
                'can_book': can_book(user, e),
                'booking': _booking_dict(*live[e.pk]) if e.pk in live else None,
            }
            for e in expenses
        }
    }


def amount_in_eur(expense: TripExpense) -> tuple[Decimal | None, str]:
    """Vorschlag in Euro und woher er kommt: EUR (schon Euro), SNAPSHOT (Kurs beim Erfassen), CURRENT (heutiger Kurs),
    NONE (kein Kurs – die Person trägt den Betrag selbst ein)."""
    if expense.currency == 'EUR':
        return expense.amount, 'EUR'
    if expense.home_currency == 'EUR' and expense.amount_home is not None:
        return expense.amount_home, 'SNAPSHOT'
    if expense.trip.currency == 'EUR' and expense.amount_trip is not None:
        return expense.amount_trip, 'SNAPSHOT'
    rate = fx.get_rate(expense.currency, 'EUR')
    if rate is not None:
        return fx.convert(expense.amount, rate), 'CURRENT'
    return None, 'NONE'


def _booked_ids(user):
    return TripExpenseBooking.objects.filter(owner=user).values('transaction_id')


def suggestions(user, amount: Decimal | None, day: date, kind: str = 'EXPENSE') -> list[dict]:
    """Vorhandene eigene Buchungen derselben Art, die dieselbe Zahlung sein könnten – und noch keiner Reiseausgabe
    gehören."""
    if amount is None or amount <= 0:
        return []
    low, high = amount * (1 - SUGGEST_TOLERANCE), amount * (1 + SUGGEST_TOLERANCE)
    candidates = (
        Transaction.objects.filter(
            owner=user, type=kind, currency='EUR', amount__gte=low, amount__lte=high,
            datum__gte=day - timedelta(days=SUGGEST_DAYS), datum__lte=day + timedelta(days=SUGGEST_DAYS),
        )
        .exclude(pk__in=_booked_ids(user))
        .select_related('category')
        .order_by('datum', 'id')
    )
    ranked = sorted(candidates, key=lambda tx: (abs(tx.amount - amount), abs((tx.datum - day).days)))
    return [_tx_dict(tx) for tx in ranked[:SUGGEST_LIMIT]]


def _original_tx(user, expense: TripExpense) -> Transaction | None:
    """Bei einer Erstattung: meine noch gültige Buchung der erstatteten Reiseausgabe (sonst None)."""
    if tx_type(expense) != 'REFUND' or expense.refund_of_id is None:
        return None
    record = TripExpenseBooking.objects.filter(owner=user, expense_id=expense.refund_of_id).first()
    if record is None:
        return None
    return Transaction.objects.filter(owner=user, pk=record.transaction_id, type='EXPENSE').select_related('category').first()


def expense_state(user, expense_id: int) -> dict:
    """GET reisen/ausgaben/<id>/finanzen/: alles, was der Dialog braucht."""
    expense = _expense(user, expense_id)
    allowed = can_book(user, expense)
    live = _live_bookings(user, TripExpenseBooking.objects.filter(owner=user, expense_id=expense.pk))
    amount, source = amount_in_eur(expense)
    booking = _booking_dict(*live[expense.pk]) if expense.pk in live else None
    kind = tx_type(expense)
    original = _original_tx(user, expense) if allowed else None
    return {
        'expense': expense.pk,
        'kind': kind,
        'refund_of': _tx_dict(original) if original is not None else None,
        'can_book': allowed,
        'booking': booking,
        'amount_eur': str(amount) if amount is not None else None,
        'amount_source': source,
        'date': expense.date.isoformat(),
        'description': _description(expense),
        'suggestions': suggestions(user, amount, expense.date, kind) if allowed and booking is None else [],
    }


def _description(expense: TripExpense) -> str:
    return f'{expense.trip.title}: {expense.title}'[:255]


# --------------------------------------------------------------------------- Schreiben


def _parse_amount(raw) -> Decimal:
    try:
        value = Decimal(str(raw).replace(',', '.'))
    except (InvalidOperation, TypeError, ValueError):
        raise TripFinanceError('Bitte gib einen gültigen Betrag an.') from None
    if not value.is_finite():
        raise TripFinanceError('Bitte gib einen gültigen Betrag an.')
    if abs(value) >= Decimal('100000000'):  # mehr fasst Finanzen nicht (10 Stellen); quantize() scheitert sonst
        raise TripFinanceError('Der Betrag ist zu groß.')
    if value != value.quantize(Decimal('0.01')):
        raise TripFinanceError('Bitte höchstens zwei Nachkommastellen.')
    return value


def _parse_date(raw) -> date:
    try:
        return date.fromisoformat(str(raw))
    except (TypeError, ValueError):
        raise TripFinanceError('Bitte gib ein gültiges Datum an.') from None


def _ensure_connection(user, trip_id: int, tx_id: int) -> None:
    """Reise → Buchung verbinden, damit die Buchung im Reisebudget in Finanzen zählt (services prüft Paar und
    Sichtbarkeit). Gibt keinen Zugriff (ADR-001): eine fremde Buchung zählt nirgends mit."""
    services.ensure_automated_connection(user, ObjectType.TRIP, trip_id, ObjectType.TRANSACTION, tx_id, RelationType.FUNDED_BY)


def book(user, expense_id: int, data: dict) -> tuple[dict, bool]:
    """POST: {amount, date[, description]} legt eine Ausgabe an, {transaction: id} verknüpft eine vorhandene.
    Gibt den Zustand und ob etwas neu entstand zurück; schon gebucht → 409."""
    expense = _expense(user, expense_id)
    kind = tx_type(expense)
    if not can_book(user, expense):
        raise TripFinanceError(ONLY_RECEIVER if kind == 'REFUND' else ONLY_PAYER, 403)
    link_id = data.get('transaction')
    with transaction.atomic():
        stale = TripExpenseBooking.objects.select_for_update().filter(owner=user, expense_id=expense.pk).first()
        if stale is not None:
            if Transaction.objects.filter(owner=user, pk=stale.transaction_id).exists():
                raise TripFinanceError('Diese Ausgabe steht schon in deinen Finanzen.', 409)
            stale.delete()  # Buchung inzwischen gelöscht → neu übernehmen erlaubt
        if link_id not in (None, ''):
            try:
                tx_id = int(str(link_id))
            except ValueError:
                raise TripFinanceError('Ungültige Buchung.') from None
            tx = Transaction.objects.filter(owner=user, pk=tx_id).first()
            if tx is None:
                raise TripFinanceError(services.OBJECT_NOT_FOUND, 404)
            if tx.type != kind:
                raise TripFinanceError(WRONG_KIND[kind])
            created_here = False
        else:
            amount = _parse_amount(data.get('amount'))
            day = _parse_date(data.get('date') or expense.date.isoformat())
            description = str(data.get('description') or _description(expense))
            try:
                if kind == 'REFUND':
                    tx = book_trip_refund(user, amount, day, description, refund_of=_original_tx(user, expense))
                else:
                    tx = book_trip_expense(user, amount, day, description)
            except BookingRejected as exc:
                raise TripFinanceError(str(exc)) from None
            created_here = True
        try:
            with transaction.atomic():
                record = TripExpenseBooking.objects.create(
                    owner=user, trip_id=expense.trip_id, expense_id=expense.pk, transaction_id=tx.pk,
                    created_transaction=created_here,
                )
        except IntegrityError:
            raise TripFinanceError('Diese Buchung gehört schon zu einer anderen Reiseausgabe.', 409) from None
        _ensure_connection(user, expense.trip_id, tx.pk)
    return {'expense': expense.pk, 'can_book': True, 'booking': _booking_dict(record, tx)}, created_here


def unbook(user, expense_id: int) -> None:
    """DELETE: Zuordnung lösen. Eine hier entstandene Buchung wird weich gelöscht (wie Löschen in Finanzen), eine nur
    verknüpfte bleibt. Die automatische Verbindung zur Reise verschwindet mit; eine von Hand angelegte bleibt."""
    expense = _expense(user, expense_id)
    with transaction.atomic():
        record = TripExpenseBooking.objects.select_for_update().filter(owner=user, expense_id=expense.pk).first()
        if record is None:
            raise TripFinanceError('Diese Ausgabe steht nicht in deinen Finanzen.', 404)
        tx = Transaction.objects.filter(owner=user, pk=record.transaction_id).first()
        if tx is not None and record.created_transaction:
            tx.soft_delete()
        Connection.objects.filter(
            source_type=ObjectType.TRIP, source_id=record.trip_id, target_type=ObjectType.TRANSACTION,
            target_id=record.transaction_id, origin=Origin.AUTOMATED,
        ).delete()
        record.delete()
