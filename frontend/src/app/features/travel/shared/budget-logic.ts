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
}

export const BOOKING_BUDGET: Record<BookingKind, BudgetCategory> = {
  STAY: 'UNTERKUNFT',
  FLIGHT: 'TRANSPORT',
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

/** Kosten > 0 mit Währung, nicht storniert, noch keiner Ausgabe zugeordnet; nach Datum, dann Titel. */
export function openCosts(bookings: TripBooking[], events: TripEvent[], expenses: TripExpense[]): OpenCost[] {
  const linkedBookings = new Set(expenses.map((e) => e.booking).filter((id): id is number => id != null));
  const linkedEvents = new Set(expenses.map((e) => e.event).filter((id): id is number => id != null));
  const items: OpenCost[] = [];
  for (const b of bookings) {
    const amount = cost(b.cost_amount);
    if (!amount || !b.cost_currency || b.status === 'CANCELLED' || linkedBookings.has(b.id)) continue;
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
