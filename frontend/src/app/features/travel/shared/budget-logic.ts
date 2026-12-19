import { BookingKind, BudgetCategory, TripBooking, TripEvent, TripEventKind, TripExpense } from '../data/travel-api.service';
import { CurrencyCode } from '../../../shared/ui/currency/currencies';
import { bookingTitle } from './booking-logic';

/** Reisebudget (05.12.2026, docs/travel/TRAVEL_BUDGET.md): Kosten aus Buchungen und Programmpunkten, die noch nicht
 * als Ausgabe erfasst sind. Feste Regeln, nichts wird geschätzt. */
export interface OpenCost {
  source: 'booking' | 'event';
  id: number;
  title: string;
  /** Tag der Buchung bzw. des Programmpunkts (Ortszeit, sonst Datum des Zeitpunkts) */
  date: string;
  amount: number;
  currency: CurrencyCode;
  category: BudgetCategory;
  /** „noch nicht gebucht“: Buchung im Status Geplant – Kosten stehen fest, aber noch nicht verbindlich */
  planned: boolean;
  /** Stornokosten einer stornierten Buchung (07.12.2026, docs/travel/TRAVEL_BUDGET_SYSTEM.md § 4) */
  cancellation?: boolean;
}

export const BOOKING_BUDGET: Record<BookingKind, BudgetCategory> = {
  STAY: 'UNTERKUNFT',
  FLIGHT: 'FLUEGE', // seit 07.12.2026 eigene Kategorie
  TRAIN: 'TRANSPORT',
  CAR_RENTAL: 'TRANSPORT',
  BUS: 'TRANSPORT',
  FERRY: 'TRANSPORT',
  TRANSFER: 'TRANSPORT',
  ACTIVITY: 'AKTIVITAETEN',
  OTHER: 'SONSTIGES',
};
export const EVENT_BUDGET: Record<TripEventKind, BudgetCategory> = {
  TRANSPORT: 'TRANSPORT',
  STAY: 'UNTERKUNFT',
  ACTIVITY: 'AKTIVITAETEN',
  FOOD: 'ESSEN',
  OTHER: 'SONSTIGES',
};

function cost(amount: string | null | undefined): number {
  const value = amount == null || amount === '' ? NaN : Number(amount);
  return Number.isFinite(value) && value > 0 ? value : 0;
}

/** Kosten > 0 mit Währung, nicht storniert (storniert: nur Stornokosten), noch keiner Ausgabe zugeordnet; nach Datum,
 * dann Titel. Je Buchung höchstens ein Eintrag – Kosten oder Stornokosten, nie beides. */
export function openCosts(bookings: TripBooking[], events: TripEvent[], expenses: TripExpense[]): OpenCost[] {
  const linkedBookings = new Set(expenses.map((e) => e.booking).filter((id): id is number => id != null));
  const linkedEvents = new Set(expenses.map((e) => e.event).filter((id): id is number => id != null));
  const items: OpenCost[] = [];
  for (const b of bookings) {
    if (linkedBookings.has(b.id) || !b.cost_currency) continue;
    if (b.status === 'CANCELLED') {
      // Storniert zählt nur, was die Stornierung trotzdem kostet
      const fee = cost(b.cancellation_fee);
      if (fee) {
        items.push({
          source: 'booking', id: b.id, title: `Stornokosten: ${bookingTitle(b)}`, date: b.start_date, amount: fee, currency: b.cost_currency,
          category: BOOKING_BUDGET[b.kind], planned: false, cancellation: true,
        });
      }
      continue;
    }
    const amount = cost(b.cost_amount);
    if (!amount) continue;
    items.push({
      source: 'booking', id: b.id, title: bookingTitle(b), date: b.start_date, amount, currency: b.cost_currency,
      category: BOOKING_BUDGET[b.kind], planned: b.status === 'PLANNED',
    });
  }
  for (const e of events) {
    const amount = cost(e.cost_amount);
    if (!amount || !e.cost_currency || linkedEvents.has(e.id)) continue;
    items.push({
      source: 'event', id: e.id, title: e.title, date: e.local?.start_date ?? e.starts_at.slice(0, 10), amount,
      currency: e.cost_currency, category: EVENT_BUDGET[e.kind], planned: false,
    });
  }
  return items.sort((a, b) => a.date.localeCompare(b.date) || a.title.localeCompare(b.title, 'de'));
}

/** Prognose: Ausgegeben + offene Kosten (in Reisewährung; ohne Kurs nicht eingerechnet, `missing` zählt sie). */
export function forecast(
  spent: number,
  open: OpenCost[],
  toTrip: (amount: number, currency: CurrencyCode) => number | null,
): { open: number; total: number; missing: number } {
  let sum = 0;
  let missing = 0;
  for (const item of open) {
    const value = toTrip(item.amount, item.currency);
    if (value == null) missing++;
    else sum += value;
  }
  return { open: sum, total: spent + sum, missing };
}

/** Pro Reisetag: Budget bzw. Prognose geteilt durch die Reisetage (mindestens 1). */
export function perDay(value: number, days: number): number {
  return days > 0 ? value / days : value;
}

/** Herkunft einer Ausgabe in Worten; leer ohne Quelle. */
export function expenseSource(e: Pick<TripExpense, 'booking' | 'event'>): string {
  if (e.booking != null) return 'aus Buchung';
  if (e.event != null) return 'aus dem Programm';
  return '';
}

/** Erstattungen in Reisewährung (positiv) – für „inkl. … erstattet“ unter „Ausgegeben“. */
export function refundTotal(expenses: Pick<TripExpense, 'amount' | 'amount_trip' | 'currency' | 'kind'>[], tripCurrency: string): number {
  return expenses.filter((e) => e.kind === 'REFUND').reduce((sum, e) => sum + (e.amount_trip != null ? Number(e.amount_trip) : e.currency === tripCurrency ? Number(e.amount) : 0), 0);
}

/**
 * Bereits erstatteter Betrag einer Ausgabe (in ihrer Währung) aus der aktuellen Liste – nicht aus dem Feld `refunded`
 * der API, das nach dem Speichern einer Erstattung an der Original-Ausgabe veraltet wäre.
 */
export function refundedOf(id: number, expenses: Pick<TripExpense, 'amount' | 'kind' | 'refund_of'>[]): number {
  const sum = expenses.filter((e) => e.kind === 'REFUND' && e.refund_of === id).reduce((s, e) => s + Number(e.amount), 0);
  return Math.round(sum * 100) / 100;
}

/** Wie viel zu einer Ausgabe noch erstattet werden kann (in ihrer Währung); nie unter 0. */
export function refundable(expense: Pick<TripExpense, 'id' | 'amount'>, expenses: Pick<TripExpense, 'amount' | 'kind' | 'refund_of'>[]): number {
  return Math.max(0, Math.round((Number(expense.amount) - refundedOf(expense.id, expenses)) * 100) / 100);
}

/** Kursquelle in Worten (docs/travel/TRAVEL_CURRENCY_RULES.md); leer bei gleicher Währung. */
export function rateLabel(e: Pick<TripExpense, 'trip_rate_source' | 'trip_rate_date'>, shortDate: (iso: string) => string): string {
  const day = e.trip_rate_date ? ` vom ${shortDate(e.trip_rate_date)}` : '';
  if (e.trip_rate_source === 'MANUAL') return `eigener Kurs${day}`;
  if (e.trip_rate_source === 'ECB') return `EZB-Kurs${day}`;
  return '';
}
