import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { of, throwError } from 'rxjs';
import { ConnectionsApi } from '../../../shared/features/connections/connections-api.service';
import { DemoReisenApi } from '../data/demo-travel-api';
import { ReisenApi, Trip, TripDraft } from '../data/travel-api.service';
import { TravelHome } from './travel-home';

// Reisen › Übersicht als Travel Hub (08.12.2026, docs/travel/TRAVEL_DASHBOARD.md): Zustände, fehlende Daten, mehrere
// Reisen, API-Fehler und wie oft geladen wird. Die Reisen kommen als Eingabe (wie von der Seite), alles andere aus einer
// Demo-API, deren Antworten der Test je Fall festlegt.

function day(offset: number): string {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
function trip(extra: Partial<Trip>): Trip {
  return {
    id: 1, title: 'Reise', destination: '', departure: '', start_date: day(30), end_date: day(34), notes: '', status: 'PLANNED',
    travel_type: '', transport_type: '', baggage: [], climate: '', budget_amount: null, currency: 'EUR', accommodation: '',
    accommodation_area: '', transport_note: '', created_at: '', updated_at: '2027-01-01', packing_total: 0, packing_packed: 0,
    tasks_open: 0, tasks_total: 0, events_count: 0, budget_spent: '0.00', participants: [], my_role: 'OWNER', ...extra,
  } as Trip;
}
const draft = (extra: Partial<TripDraft>): TripDraft => ({
  id: 1, title: 'Island', destination: '', departure: '', notes: '', travel_type: '', transport_type: '', budget_amount: null, currency: 'EUR',
  idea_count: 0, ...extra,
});
const text = (el: Element | null | undefined) => (el?.textContent ?? '').replace(/\s+/g, ' ').trim();
const offline = () => throwError(() => ({ status: 0 }));

describe('Travel Hub (travel-home)', () => {
  let api: ReisenApi;
  let connections: { tripSavings: ReturnType<typeof vi.fn> };

  beforeEach(async () => {
    connections = { tripSavings: vi.fn(() => of([])) };
    await TestBed.configureTestingModule({
      imports: [TravelHome],
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: ReisenApi, useClass: DemoReisenApi },
        { provide: ConnectionsApi, useValue: connections },
      ],
    }).compileComponents();
    api = TestBed.inject(ReisenApi);
    // Ausgangslage: keine Zusatzdaten – jeder Fall setzt nur, was er braucht
    vi.spyOn(api, 'flights').mockReturnValue(of([]));
    vi.spyOn(api, 'documents').mockReturnValue(of([]));
    vi.spyOn(api, 'ideas').mockReturnValue(of([]));
    vi.spyOn(api, 'drafts').mockReturnValue(of([]));
    vi.spyOn(api, 'bookings').mockReturnValue(of([]));
    vi.spyOn(api, 'events').mockReturnValue(of([]));
    vi.spyOn(api, 'boardingPasses').mockReturnValue(of([]));
  });

  async function render(trips: Trip[]): Promise<{ fixture: ComponentFixture<TravelHome>; root: HTMLElement }> {
    const fixture = TestBed.createComponent(TravelHome);
    fixture.componentRef.setInput('trips', trips);
    for (let i = 0; i < 3; i++) {
      fixture.detectChanges();
      await fixture.whenStable();
    }
    return { fixture, root: fixture.nativeElement as HTMLElement };
  }
  const headings = (root: HTMLElement) => [...root.querySelectorAll('h2')].map((h) => text(h));

  it('keine Reise, keine Entwürfe: verständlicher Leerzustand mit „Reise erstellen“ und „Idee merken“', async () => {
    const { root } = await render([]);
    expect(headings(root)[0]).toBe('Gerade ist keine Reise geplant');
    expect(text(root.querySelector('.th-none'))).toContain('Lege die erste Reise an');
    expect(text(root.querySelector('.th-none__actions'))).toContain('Reise erstellen');
    expect(text(root.querySelector('.th-none__actions'))).toContain('Idee merken');
    expect(root.querySelector('.th-failed')).toBeNull();
    expect(api.bookings).not.toHaveBeenCalled();
  });

  it('Entwurf: „Entwürfe planen“ mit offenen Entscheidungen und Budget vor Ideen und Rückblick', async () => {
    vi.mocked(api.drafts).mockReturnValue(of([draft({ id: 1, title: 'Kreta', destination: 'Kreta', budget_amount: '1500.00', idea_count: 2 })]));
    const done = trip({ id: 9, title: 'Berlin', start_date: day(-20), end_date: day(-17) });
    const { root } = await render([done]);
    const list = headings(root);
    expect(list.indexOf('Entwürfe planen')).toBeGreaterThan(-1);
    expect(list.indexOf('Entwürfe planen')).toBeLessThan(list.indexOf('Rückblick'));
    const row = text(root.querySelector('.th-row'));
    expect(row).toContain('Kreta');
    expect(row).toContain('Budget 1.500,00 €');
    expect(row).toContain('2 Ideen gesammelt');
    expect(row).toContain('Noch zu entscheiden: Zeitraum');
  });

  it('abgeschlossen: Rückblick mit tatsächlichen Kosten, eigener Notiz und Historie', async () => {
    vi.spyOn(api, 'myNote').mockReturnValue(of({ text: 'Bestes Currywurst-Wochenende', updated_at: null }));
    const last = trip({ id: 9, title: 'Berlin', start_date: day(-20), end_date: day(-17), budget_amount: '500.00', budget_spent: '540.00' });
    const older = trip({ id: 8, title: 'Hamburg', start_date: day(-90), end_date: day(-88), status: 'DONE', budget_spent: '210.00' });
    const { root } = await render([older, last]);
    const review = text(root.querySelector('.th-review'));
    expect(review).toContain('Berlin');
    expect(review).toContain('540,00 € von 500,00 € geplant');
    expect(review).toContain('40,00 € über dem Budget');
    expect(review).toContain('Bestes Currywurst-Wochenende');
    expect(review).toContain('Hamburg');
    expect(api.myNote).toHaveBeenCalledTimes(1);
    expect(api.myNote).toHaveBeenCalledWith(9);
  });

  it('geplant: Bordkarte der Reise, Buchungen und Sparziele je einmal, kein Ablauf (nur unterwegs)', async () => {
    const { root } = await render([trip({ id: 3, title: 'Rom', start_date: day(5), end_date: day(8) })]);
    expect(root.querySelector('app-trip-pass')).not.toBeNull();
    expect(headings(root)).toContain('Vorbereitung');
    expect(api.bookings).toHaveBeenCalledTimes(1);
    expect(connections.tripSavings).toHaveBeenCalledTimes(1);
    expect(api.events).not.toHaveBeenCalled();
    expect(root.querySelector('.th-choose')).toBeNull(); // eine Reise: nichts zu wählen
  });

  it('unterwegs: „Heute unterwegs“ mit Unterkunft heute Nacht, Bordkarten nur bei Flugreisen', async () => {
    const now = trip({ id: 4, title: 'Lissabon', start_date: day(-1), end_date: day(3), accommodation: 'Casa Alfama', transport_type: 'FLIGHT' });
    const { root } = await render([now]);
    expect(headings(root)).toContain('Heute unterwegs');
    expect(text(root.querySelector('.th-today'))).toContain('Für heute steht nichts im Ablauf.');
    expect(text(root.querySelector('.th-today__stay'))).toContain('Casa Alfama');
    expect(root.querySelector('app-boarding-passes')).not.toBeNull();
    expect(api.events).toHaveBeenCalledTimes(1);
  });

  it('mehrere Reisen: Auswahl mit Regel; die Wahl steht in der Adresse und wechselt die Bordkarte', async () => {
    const router = TestBed.inject(Router);
    const a = trip({ id: 5, title: 'Porto', start_date: day(-1), end_date: day(2) });
    const b = trip({ id: 6, title: 'Wien', start_date: day(20), end_date: day(22) });
    const { fixture, root } = await render([b, a]);
    const chips = [...root.querySelectorAll<HTMLButtonElement>('.th-choose__item')];
    expect(chips.map((c) => text(c))).toEqual(['Porto, unterwegs', 'Wien, in 20 Tagen']);
    expect(chips[0].getAttribute('aria-pressed')).toBe('true');
    expect(text(root.querySelector('.th-choose__rule'))).toContain('laufende Reise vorn');
    chips[1].click();
    await fixture.whenStable();
    expect(router.url).toContain('fokus=6');
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(fixture.componentInstance.focus()?.id).toBe(6);
    expect(api.bookings).toHaveBeenLastCalledWith(6);
    chips[0].click();
    await fixture.whenStable();
    expect(router.url).not.toContain('fokus=');
  });

  it('API-Fehler: nennt, was fehlt, der Rest bleibt; „Erneut versuchen“ lädt nur das Fehlende', async () => {
    vi.mocked(api.flights).mockReturnValue(offline());
    vi.mocked(api.documents).mockReturnValue(offline());
    connections.tripSavings.mockReturnValue(offline());
    const { fixture, root } = await render([trip({ id: 7, title: 'Rom', start_date: day(5), end_date: day(8) })]);
    expect(text(root.querySelector('.th-failed'))).toContain('Nicht alles ließ sich laden (Flüge, Dokumente, Sparziele)');
    expect(root.querySelector('app-trip-pass')).not.toBeNull();
    expect(headings(root)).toContain('Vorbereitung');

    vi.mocked(api.flights).mockReturnValue(of([]));
    vi.mocked(api.documents).mockReturnValue(of([]));
    connections.tripSavings.mockReturnValue(of([]));
    const ideasBefore = vi.mocked(api.ideas).mock.calls.length;
    (root.querySelector('.th-failed button') as HTMLButtonElement).click();
    for (let i = 0; i < 2; i++) {
      fixture.detectChanges();
      await fixture.whenStable();
    }
    fixture.detectChanges();
    expect(root.querySelector('.th-failed')).toBeNull();
    expect(vi.mocked(api.ideas).mock.calls.length).toBe(ideasBefore + 1); // Basisdaten gemeinsam, aber nur einmal
    expect(connections.tripSavings).toHaveBeenCalledTimes(2);
  });

  it('fehlende Daten: Reise ohne Budget, Sparziel, Buchungen und Ideen bleibt ruhig ohne leere Karten', async () => {
    const { root } = await render([trip({ id: 8, start_date: day(40), end_date: day(42) })]);
    expect(text(root)).toContain('Noch kein Budget.');
    expect(text(root)).toContain('Kein Sparziel verknüpft.');
    expect(headings(root)).not.toContain('Anstehende Buchungen');
    expect(headings(root)).not.toContain('Gemerkte Ideen');
    expect(headings(root)).not.toContain('Braucht deine Aufmerksamkeit');
  });
});
