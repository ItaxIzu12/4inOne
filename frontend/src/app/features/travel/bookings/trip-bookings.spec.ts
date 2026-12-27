import { ComponentFixture, TestBed } from '@angular/core/testing';
import { DemoReisenApi } from '../data/demo-travel-api';
import { ReisenApi, Trip, TripBooking } from '../data/travel-api.service';
import { TripBookings } from './trip-bookings';

// Reise › Buchungen: „Adresse kopieren“ auf der Buchungskarte (Usability-Audit U1, 19.12.2026,
// docs/travel/TRAVEL_USABILITY_AUDIT.md). Adresse in eigener Zeile, Kopieren mit Ansage, Fehler mit Hinweis.

const trip = { id: 1, title: 'Berlin', start_date: '2027-03-01', end_date: '2027-03-03', my_role: 'OWNER', accommodation: '' } as Trip;
function booking(extra: Partial<TripBooking>): TripBooking {
  return {
    id: 7, trip: 1, kind: 'STAY', title: 'Hotel Central', status: 'BOOKED', provider: 'Beispiel-Hotels', start_date: '2027-03-01',
    start_time: null, start_tz: '', end_date: '2027-03-03', end_time: null, end_tz: '', starts_at: '', ends_at: null, from_place: '',
    to_place: '', address: 'Mühlenstraße 1, 10243 Berlin', reference_hint: '', has_reference: false, free_cancellation_until: null,
    cost_amount: null, cost_currency: '', note: '', visibility: 'TRIP', mine: true, ...extra,
  } as TripBooking;
}
const text = (el: Element | null | undefined) => (el?.textContent ?? '').replace(/\s+/g, ' ').trim();

describe('Buchungskarte: Adresse kopieren', () => {
  let fixture: ComponentFixture<TripBookings>;
  let writeText: ReturnType<typeof vi.fn>;

  async function render(bookings: TripBooking[]) {
    await TestBed.configureTestingModule({ imports: [TripBookings], providers: [{ provide: ReisenApi, useClass: DemoReisenApi }] }).compileComponents();
    fixture = TestBed.createComponent(TripBookings);
    fixture.componentRef.setInput('trip', trip);
    fixture.componentRef.setInput('bookings', bookings);
    fixture.detectChanges();
  }
  const el = () => fixture.nativeElement as HTMLElement;
  const button = () => el().querySelector<HTMLButtonElement>('.bk__address button')!;

  beforeEach(() => {
    writeText = vi.fn(() => Promise.resolve());
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
  });
  afterEach(() => vi.useRealTimers());

  it('zeigt die Adresse in eigener Zeile mit beschriftetem Knopf, nicht mehr in der Detailzeile', async () => {
    await render([booking({})]);
    expect(text(el().querySelector('.bk__address-text'))).toBe('Mühlenstraße 1, 10243 Berlin');
    expect(button().hasAttribute('aria-label')).toBe(false);
    expect(text(button())).toBe('Adresse kopieren (Hotel Central)');
    expect(text(el().querySelector('.bk__meta'))).toBe('Beispiel-Hotels');
  });

  it('kopiert die Adresse, zeigt kurz „Kopiert“ und sagt es an', async () => {
    vi.useFakeTimers();
    await render([booking({ address: '  Mühlenstraße 1  ' })]);
    button().click();
    await Promise.resolve();
    await Promise.resolve();
    fixture.detectChanges();
    expect(writeText).toHaveBeenCalledWith('Mühlenstraße 1');
    expect(text(button())).toBe('Kopiert (Hotel Central)');
    expect(text(el().querySelector('[role=status]'))).toBe('Adresse von Hotel Central kopiert.');
    vi.advanceTimersByTime(2600);
    fixture.detectChanges();
    expect(text(button())).toBe('Adresse kopieren (Hotel Central)');
    expect(text(el().querySelector('[role=status]'))).toBe('');
  });

  it('meldet, wenn Kopieren nicht klappt', async () => {
    writeText.mockReturnValue(Promise.reject(new Error('denied')));
    await render([booking({})]);
    button().click();
    await new Promise((r) => setTimeout(r));
    fixture.detectChanges();
    expect(text(el().querySelector('[role=alert]'))).toContain('Kopieren hat nicht geklappt');
    expect(text(button())).toBe('Adresse kopieren (Hotel Central)');
  });

  it('ohne Adresse kein Knopf', async () => {
    await render([booking({ address: ' ' }), booking({ id: 8, kind: 'FLIGHT', title: 'Hinflug', address: '' })]);
    expect(el().querySelector('.bk__address')).toBeNull();
  });
});
