import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { ConnectionsApi, TripExpenseFinance } from '../../../shared/features/connections/connections-api.service';
import { Trip, TripExpense } from '../data/travel-api.service';
import { TripExpenseFinanceCard } from './trip-expense-finance';

// Travel TC1 (18.12.2026): eine erhaltene Erstattung lässt sich als Erstattung in die eigenen Finanzen übernehmen.

const trip = { id: 1, title: 'Lissabon', currency: 'EUR' } as Trip;
const expense = (id: number, title: string, kind: 'EXPENSE' | 'REFUND' = 'EXPENSE', refund_of: number | null = null): TripExpense =>
  ({ id, trip: 1, title, amount: '100.00', currency: 'EUR', date: '2026-12-01', category: 'UNTERKUNFT', paid_by: 1, kind, refund_of }) as TripExpense;
const hotel = expense(1, 'Hotel');
const refund = expense(2, 'Hotel: eine Nacht zurück', 'REFUND', 1);

function detail(over: Partial<TripExpenseFinance>): TripExpenseFinance {
  return { expense: 2, kind: 'REFUND', refund_of: null, can_book: true, booking: null, amount_eur: '100.00', amount_source: 'EUR',
    date: '2026-12-01', description: 'Lissabon: Hotel: eine Nacht zurück', suggestions: [], ...over };
}

describe('TripExpenseFinanceCard – Erstattungen (TC1)', () => {
  let api: { tripFinanceStates: ReturnType<typeof vi.fn>; tripExpenseFinance: ReturnType<typeof vi.fn>; bookTripExpense: ReturnType<typeof vi.fn>; unbookTripExpense: ReturnType<typeof vi.fn> };

  function create() {
    const fixture = TestBed.createComponent(TripExpenseFinanceCard);
    fixture.componentRef.setInput('trip', trip);
    fixture.componentRef.setInput('expenses', [hotel, refund]);
    fixture.detectChanges();
    return fixture;
  }

  beforeEach(() => {
    api = {
      tripFinanceStates: vi.fn(() => of({ expenses: { '1': { can_book: true, booking: null }, '2': { can_book: true, booking: null } } })),
      tripExpenseFinance: vi.fn(() => of(detail({}))),
      bookTripExpense: vi.fn(() => of({ can_book: true, booking: { transaction: { id: 7, amount: '100.00', date: '2026-12-01', description: '', category: 'Reisen', type: 'REFUND' }, created_here: true } })),
      unbookTripExpense: vi.fn(() => of(undefined)),
    };
    TestBed.configureTestingModule({
      imports: [TripExpenseFinanceCard],
      providers: [provideHttpClient(), provideHttpClientTesting(), { provide: ConnectionsApi, useValue: api }],
    });
  });

  it('zeigt Erstattungen neben Ausgaben und kennzeichnet sie', () => {
    const fixture = create();
    const card = fixture.componentInstance;
    expect(card.mine().map((e) => e.id)).toEqual([2, 1]);
    const rows = (fixture.nativeElement as HTMLElement).querySelectorAll('.tef__row');
    expect(rows[0].textContent).toContain('Erstattung ·');
    expect(rows[1].textContent).not.toContain('Erstattung');
  });

  it('erklärt, wohin die Erstattung gebucht wird – mit und ohne gebuchte Ausgabe', () => {
    const card = create().componentInstance;
    card.start(refund);
    expect(card.bookingNote()).toContain('Als Erstattung in der Kategorie „Reisen“');

    api.tripExpenseFinance.mockReturnValue(of(detail({ refund_of: { id: 5, amount: '300.00', date: '2026-11-20', description: '', category: 'Urlaub' } })));
    card.start(refund);
    expect(card.bookingNote()).toContain('Als Erstattung zu deiner Buchung über');
    expect(card.bookingNote()).toContain('Kategorie „Urlaub“');

    card.start(hotel);
    expect(card.bookingNote()).toBe('Kategorie „Reisen“, Herkunft „Aus einer Reise“. Nur du siehst die Buchung.');
  });

  it('bucht die Erstattung über denselben Endpunkt und zeigt sie als übernommen', () => {
    const fixture = create();
    const card = fixture.componentInstance;
    card.start(refund);
    card.confirm();
    expect(api.bookTripExpense).toHaveBeenCalledWith(2, { amount: '100.00', date: '2026-12-01', description: 'Lissabon: Hotel: eine Nacht zurück' });
    expect(card.booking(refund)?.transaction.type).toBe('REFUND');
    expect(card.open()).toBeNull();
    fixture.detectChanges();
    const row = (fixture.nativeElement as HTMLElement).querySelector('.tef__row .tef__done');
    expect(row?.textContent).toContain('Erstattung · 100,00');
  });
});
