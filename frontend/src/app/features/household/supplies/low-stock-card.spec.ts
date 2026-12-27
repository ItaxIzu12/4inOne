import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { LowStockState } from '../../../shared/features/connections/home-links-api.service';
import { LowStockCard } from './low-stock-card';

const URL = 'http://localhost:8000/api/v1/haushalt/vorraete/einkaufsvorschlaege/';
const AUTO = 'http://localhost:8000/api/v1/haushalt/vorraete/einkaufsautomatik/';

@Component({ imports: [LowStockCard], template: `<app-low-stock-card (saved)="last = $event" />` })
class Host {
  last = '';
}

const state = (over: Partial<LowStockState> = {}): LowStockState => ({
  suggestions: [
    { product: 1, name: 'Kaffee', state: 'leer', stock_text: '0 g', min_stock_text: '250 g', suggested_amount: '250', unit: 'g', on_list: null },
    { product: 2, name: 'Nudeln', state: 'niedrig', stock_text: '200 g', min_stock_text: '500 g', suggested_amount: '500', unit: 'g', on_list: { id: 7, name: 'Woche' } },
  ],
  lists: [{ id: 7, name: 'Woche' }, { id: 8, name: 'Drogerie' }],
  auto: { list: null },
  can_configure: true,
  ...over,
});

describe('LowStockCard (Home Phase 08)', () => {
  let http: HttpTestingController;
  function setup() {
    TestBed.configureTestingModule({ imports: [Host], providers: [provideHttpClient(), provideHttpClientTesting()] });
    http = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    return { fixture, el: fixture.nativeElement as HTMLElement };
  }
  const button = (el: HTMLElement, text: string) => [...el.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent!.includes(text))!;
  afterEach(() => http.verify());

  it('suggests only what is not on a list yet and adds it to the chosen list', () => {
    const { fixture, el } = setup();
    http.expectOne(URL).flush(state());
    fixture.detectChanges();
    expect(el.textContent).toContain('Kaffee');
    expect(el.textContent).toContain('Schon auf der Liste: Nudeln (Woche)');
    expect(el.textContent).toContain('Automatik aus: Nichts kommt von selbst auf eine Liste.');
    button(el, '1 Produkt eintragen').click();
    const req = http.expectOne((r) => r.method === 'POST');
    expect(req.request.body).toEqual({ list: '7', products: [1] });
    req.flush({ results: [{ product: 1, status: 'added' }], suggestions: state().suggestions.map((s) => ({ ...s, on_list: { id: 7, name: 'Woche' } })) });
    fixture.detectChanges();
    expect(fixture.componentInstance.last).toBe('1 auf „Woche“ gesetzt.');
    expect(el.textContent).toContain('Alles Knappe steht schon auf einer Einkaufsliste.');
  });

  it('switches the automation only on save and only for adults', () => {
    const { fixture, el } = setup();
    http.expectOne(URL).flush(state());
    fixture.detectChanges();
    button(el, 'Automatik ändern').click();
    fixture.detectChanges();
    http.expectNone(AUTO);
    const cmp = fixture.debugElement.children[0].componentInstance as unknown as { autoList: { set: (v: string) => void } };
    cmp.autoList.set('8');
    button(el, 'Speichern').click();
    http.expectOne((r) => r.method === 'PUT' && r.url === AUTO && r.body.list === '8').flush({ list: { id: 8, name: 'Drogerie' } });
    fixture.detectChanges();
    expect(el.textContent).toContain('Automatik an');
    expect(fixture.componentInstance.last).toContain('Drogerie');
  });

  it('hides the switch for children and the card when nothing is low', () => {
    const { fixture, el } = setup();
    http.expectOne(URL).flush(state({ can_configure: false }));
    fixture.detectChanges();
    expect(button(el, 'Automatik ändern')).toBeUndefined();
    TestBed.resetTestingModule();
    const second = setup();
    http.expectOne(URL).flush(state({ suggestions: [] }));
    second.fixture.detectChanges();
    expect(second.el.querySelector('.lsc')).toBeNull();
  });
});
