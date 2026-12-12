import { TripBooking, TripEvent, TripExpense } from '../data/travel-api.service';
import { expenseSource, forecast, openCosts, perDay, rateLabel, refundTotal, refundable, refundedOf } from './budget-logic';
import { budgetRows, expenseValue } from './travel-logic';
import { parseRate } from '../budget/trip-expense-editor';

function booking(extra: Partial<TripBooking>): TripBooking {
  return {
    id: 1, trip: 1, kind: 'STAY', title: 'Hotel Alfama', status: 'BOOKED', start_date: '2027-05-10', starts_at: '2027-05-10T12:00:00Z',
    from_place: '', to_place: '', cost_amount: '480.00', cost_currency: 'EUR', visibility: 'TRIP', ...extra,
  } as TripBooking;
}
function event(extra: Partial<TripEvent>): TripEvent {
  return {
    id: 7, trip: 1, title: 'Fado-Abend', kind: 'FOOD', starts_at: '2027-05-11T19:00:00Z', ends_at: null, location: '', note: '',
    cost_amount: '60.00', cost_currency: 'EUR', ...extra,
  } as TripEvent;
}
function expense(extra: Partial<TripExpense>): TripExpense {
  return { id: 1, trip: 1, title: 'x', amount: '1.00', currency: 'EUR', date: '2027-05-01', category: 'SONSTIGES', ...extra } as TripExpense;
}

describe('openCosts', () => {
  it('lists bookings and events with a cost, sorted by date, with their budget category', () => {
    const items = openCosts([booking({ id: 2, kind: 'FERRY', title: '', from_place: 'Malcesine', to_place: 'Limone', start_date: '2027-05-12' }), booking({})], [event({})], []);
    expect(items.map((i) => [i.source, i.title, i.category])).toEqual([
      ['booking', 'Hotel Alfama', 'UNTERKUNFT'],
      ['event', 'Fado-Abend', 'ESSEN'],
      ['booking', 'Malcesine → Limone', 'TRANSPORT'],
    ]);
  });

  it('skips cancelled, cost-free and already adopted sources', () => {
    const items = openCosts(
      [booking({ id: 1 }), booking({ id: 2, status: 'CANCELLED' }), booking({ id: 3, cost_amount: null }), booking({ id: 4, cost_amount: '0.00' })],
      [event({ id: 7 }), event({ id: 8, cost_amount: '20.00', cost_currency: '' })],
      [expense({ booking: 1 }), expense({ id: 2, event: 7 })],
    );
    expect(items).toEqual([]);
  });

  it('marks planned bookings as not booked yet and uses the local day of an event', () => {
    const [stay, dinner] = openCosts([booking({ status: 'PLANNED' })], [event({ local: { start_date: '2027-05-12', start_time: '01:00', end_date: null, end_time: null } })], []);
    expect(stay.planned).toBe(true);
    expect(dinner.date).toBe('2027-05-12');
  });
});

describe('forecast', () => {
  it('adds open costs in trip currency and counts those without a rate', () => {
    const open = openCosts([booking({}), booking({ id: 2, cost_amount: '100.00', cost_currency: 'CHF' })], [event({ cost_currency: 'USD' })], []);
    const result = forecast(200, open, (amount, currency) => (currency === 'EUR' ? amount : currency === 'USD' ? amount * 0.9 : null));
    expect(result).toEqual({ open: 534, total: 734, missing: 1 });
  });
});

describe('perDay and expenseSource', () => {
  it('divides by trip days and names the origin', () => {
    expect(perDay(1500, 5)).toBe(300);
    expect(perDay(1500, 0)).toBe(1500);
    expect(expenseSource({ booking: 3, event: null })).toBe('aus Buchung');
    expect(expenseSource({ booking: null, event: 4 })).toBe('aus dem Programm');
    expect(expenseSource({})).toBe('');
  });
});

// ---------- Budget & Finanzen (07.12.2026, docs/travel/TRAVEL_BUDGET_SYSTEM.md) ----------

describe('Stornokosten und Flüge', () => {
  it('a flight booking counts as Flüge, no longer Transport', () => {
    const [item] = openCosts([booking({ kind: 'FLIGHT', title: 'TP 1234' })], [], []);
    expect(item.category).toBe('FLUEGE');
  });

  it('a cancelled booking shows only its cancellation fee – once, and not after it was adopted', () => {
    const cancelled = booking({ id: 5, status: 'CANCELLED', cancellation_fee: '50.00' });
    const [item] = openCosts([cancelled, booking({ id: 6, status: 'CANCELLED' })], [], []);
    expect([item.title, item.amount, item.cancellation, item.currency]).toEqual(['Stornokosten: Hotel Alfama', 50, true, 'EUR']);
    expect(openCosts([cancelled], [], [expense({ booking: 5 })])).toEqual([]);
  });
});

describe('Erstattungen', () => {
  const hotel = expense({ id: 1, amount: '480.00', amount_trip: '480.00', category: 'UNTERKUNFT', refunded: '80.00' });
  const refund = expense({ id: 2, amount: '80.00', amount_trip: '80.00', category: 'UNTERKUNFT', kind: 'REFUND', refund_of: 1 });

  it('count negative in the budget and per category – never 560', () => {
    expect(expenseValue(hotel, 'EUR') + expenseValue(refund, 'EUR')).toBe(400);
    const [row] = budgetRows([{ id: 1, trip: 1, category: 'UNTERKUNFT', planned_amount: '450.00' }], [hotel, refund], 'EUR');
    expect([row.spent, row.remaining, row.over]).toEqual([400, 50, false]);
    expect(refundTotal([hotel, refund], 'EUR')).toBe(80);
  });

  it('a foreign refund without rate is not added raw', () => {
    const yen = expense({ amount: '1600.00', currency: 'JPY', amount_trip: null, kind: 'REFUND' });
    expect(expenseValue(yen, 'EUR')).toBe(-0);
    expect(refundTotal([yen], 'EUR')).toBe(0);
  });

  it('refundable is what is left of the expense, from the current list – never below 0', () => {
    expect(refundedOf(1, [hotel, refund])).toBe(80);
    expect(refundable(hotel, [hotel, refund])).toBe(400);
    // eine gerade gespeicherte Erstattung zählt sofort, auch wenn `refunded` an der Ausgabe noch alt ist
    const second = expense({ id: 3, amount: '400.00', kind: 'REFUND', refund_of: 1 });
    expect(refundable(hotel, [hotel, refund, second])).toBe(0);
    expect(refundable(expense({ id: 9, amount: '50.00' }), [])).toBe(50);
  });
});

describe('Kurse', () => {
  const short = (iso: string) => iso.split('-').reverse().join('.');
  it('names the source and date of the conversion', () => {
    expect(rateLabel({ trip_rate_source: 'MANUAL', trip_rate_date: '2026-12-07' }, short)).toBe('eigener Kurs vom 07.12.2026');
    expect(rateLabel({ trip_rate_source: 'ECB', trip_rate_date: '2026-12-05' }, short)).toBe('EZB-Kurs vom 05.12.2026');
    expect(rateLabel({ trip_rate_source: 'SAME', trip_rate_date: null }, short)).toBe('');
    expect(rateLabel({ trip_rate_source: '', trip_rate_date: null }, short)).toBe('');
  });

  it('reads a manual rate with comma or point, up to ten decimals, no thousands separators', () => {
    expect(parseRate('')).toBeUndefined();
    expect(parseRate('0,0062')).toBe(0.0062);
    expect(parseRate('0.007')).toBe(0.007);
    expect(parseRate('1.000,5')).toBeNull();
    expect(parseRate('0')).toBeNull();
    expect(parseRate('0,12345678901')).toBeNull();
  });
});
