import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { PurchasePantryState } from '../../../shared/features/connections/home-links-api.service';
import { PurchasePantry } from './purchase-pantry';

const HH = 'http://localhost:8000/api/v1/haushalt';

@Component({ imports: [PurchasePantry], template: `<app-purchase-pantry [tripId]="4" />` })
class Host {}

const state = (over: Partial<PurchasePantryState> = {}): PurchasePantryState => ({
  trip: 4,
  items: [
    { item: 1, name: 'Milch', quantity: '2 l', taken: null, reversed_count: 0, suggestion: { product: 10, product_name: 'Milch', amount: '2.000', unit: 'l', location: null } },
    { item: 2, name: 'Saft', quantity: '', taken: null, reversed_count: 0, suggestion: { product: null, product_name: 'Saft', amount: null, unit: 'stueck', location: null } },
  ],
  open: 2,
  ...over,
});
const overview = (canManage: boolean) => ({
  products: [{ id: 10, name: 'Milch', unit: 'l' }],
  hints: {},
  warn_days: 3,
  can_manage: canManage,
  today: '2026-12-13',
});

describe('PurchasePantry (Home Phase 08)', () => {
  let http: HttpTestingController;

  function setup() {
    TestBed.configureTestingModule({ imports: [Host], providers: [provideHttpClient(), provideHttpClientTesting()] });
    http = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    // Stammdaten (Einheiten, Lagerorte) lädt der Store selbst – hier nicht Thema
    for (const r of http.match((req) => req.url.includes('/haushalt/stammdaten') || req.url.includes('/haushalt/einstellungen'))) r.flush([]);
    return { fixture, el: fixture.nativeElement as HTMLElement };
  }
  const button = (el: HTMLElement, text: string) =>
    [...el.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent!.includes(text))!;
  const flushMasterData = () => {
    for (const r of http.match((req) => !req.url.includes('/einkaeufe/') && !req.url.endsWith('/vorraete/'))) r.flush([]);
  };

  afterEach(() => {
    flushMasterData();
    http.verify();
  });

  it('takes over each line on its own and shows the reason next to a failed one', () => {
    const { fixture, el } = setup();
    http.expectOne(`${HH}/einkauf/einkaeufe/4/vorraete/`).flush(state());
    fixture.detectChanges();
    expect(el.textContent).toContain('2 Artikel sind noch nicht im Vorrat. Nichts wird automatisch übernommen.');
    button(el, 'In Vorräte übernehmen').click();
    http.expectOne(`${HH}/vorraete/`).flush(overview(true));
    fixture.detectChanges();
    expect((el.querySelector('#pp-amount-1') as HTMLInputElement).value).toBe('2');
    (el.querySelector('form') as HTMLFormElement).dispatchEvent(new Event('submit'));
    const req = http.expectOne((r) => r.method === 'POST');
    expect(req.request.body.lines.map((l: { item: number; product?: string; new_product?: string; amount: string }) => [l.item, l.product ?? l.new_product, l.amount])).toEqual([
      [1, '10', '2'],
      [2, 'Saft', '1'],
    ]);
    req.flush({
      ...state({ items: [{ ...state().items[0], taken: { operation: 5, product: { id: 10, name: 'Milch' }, at: '2026-12-13T10:00:00Z', by: 'Anna', text: '2 l' } }, state().items[1]], open: 1 }),
      results: [{ item: 1, status: 'added' }, { item: 2, status: 'failed', error: 'Neue Produkte legen Erwachsene an.' }],
    }, { status: 201, statusText: 'Created' });
    fixture.detectChanges();
    expect(el.textContent).toContain('1 übernommen · 1 nicht übernommen.');
    expect(el.textContent).toContain('Nicht übernommen: Neue Produkte legen Erwachsene an.');
    expect(el.textContent).toContain('Milch → Milch');
  });

  it('asks for a date when a best-before kind is chosen, before sending anything', () => {
    const { fixture, el } = setup();
    http.expectOne(`${HH}/einkauf/einkaeufe/4/vorraete/`).flush(state({ items: [state().items[0]], open: 1 }));
    fixture.detectChanges();
    button(el, 'In Vorräte übernehmen').click();
    http.expectOne(`${HH}/vorraete/`).flush(overview(false));
    fixture.detectChanges();
    const cmp = fixture.debugElement.children[0].componentInstance as PurchasePantry;
    (cmp as unknown as { patch: (i: number, c: object) => void }).patch(0, { expiryKind: 'mhd' });
    fixture.detectChanges();
    (el.querySelector('form') as HTMLFormElement).dispatchEvent(new Event('submit'));
    fixture.detectChanges();
    http.expectNone((r) => r.method === 'POST');
    expect(el.textContent).toContain('Bitte das Datum angeben');
    expect(el.textContent).toContain('Neue Produkte legen Erwachsene an.');
  });

  it('undoes a take-over only through the server', () => {
    const { fixture, el } = setup();
    const taken = { ...state().items[0], taken: { operation: 5, product: { id: 10, name: 'Milch' }, at: '2026-12-13T10:00:00Z', by: 'Anna', text: '2 l' } };
    http.expectOne(`${HH}/einkauf/einkaeufe/4/vorraete/`).flush(state({ items: [taken], open: 0 }));
    fixture.detectChanges();
    expect(el.textContent).toContain('Alles aus diesem Einkauf steht im Vorrat.');
    button(el, 'Zurücknehmen').click();
    fixture.detectChanges();
    expect(el.textContent).toContain('Wird zurückgenommen');
    http.expectOne((r) => r.method === 'DELETE' && r.url === `${HH}/einkauf/einkaeufe/4/vorraete/1/`).flush(state({ items: [state().items[0]], open: 1 }));
    fixture.detectChanges();
    expect(el.textContent).toContain('Milch: Übernahme zurückgenommen.');
  });
});
