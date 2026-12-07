import { TripBooking, TripEvent, TripExpense } from '../data/travel-api.service';
import { expenseSource, forecast, openCosts, perDay } from './budget-logic';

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
