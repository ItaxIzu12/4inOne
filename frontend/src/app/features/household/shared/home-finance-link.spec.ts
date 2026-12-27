import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { FinanceLinkState } from '../../../shared/features/connections/home-links-api.service';
import { HomeFinanceLink } from './home-finance-link';

const BASE = 'http://localhost:8000/api/v1/connections/home';

@Component({
  imports: [HomeFinanceLink],
  template: `<app-home-finance-link [kind]="kind()" [sourceId]="id()" />`,
})
class Host {
  readonly kind = signal<'purchase' | 'asset'>('purchase');
  readonly id = signal(7);
}

const state = (over: Partial<FinanceLinkState> = {}): FinanceLinkState => ({
  can_book: true,
  booking: null,
  defaults: { amount: '23.45', date: '2026-12-12', description: 'Einkauf: Milch, Brot', category_name: 'Lebensmittel' },
  categories: [{ id: 3, name: 'Lebensmittel' }],
  suggestions: [],
  history: [],
  ...over,
});
const booked = (over: Partial<FinanceLinkState> = {}) =>
  state({
    booking: { transaction: { id: 99, amount: '23.45', date: '2026-12-12', description: 'Einkauf', category: 'Lebensmittel' }, created_here: true, linked_at: '2026-12-12T10:00:00Z' },
    defaults: null,
    categories: [],
    history: [{ action: 'CREATE', label: 'Gebucht', at: '2026-12-12T10:00:00Z' }],
    ...over,
  });

describe('HomeFinanceLink (Home Phase 08)', () => {
  let http: HttpTestingController;

  function setup(kind: 'purchase' | 'asset' = 'purchase') {
    TestBed.configureTestingModule({ imports: [Host], providers: [provideHttpClient(), provideHttpClientTesting()] });
    http = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(Host);
    fixture.componentInstance.kind.set(kind);
    fixture.detectChanges();
    return { fixture, el: fixture.nativeElement as HTMLElement };
  }
  const button = (el: HTMLElement, text: string) =>
    [...el.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent!.includes(text))!;

  afterEach(() => http.verify());

  it('books a purchase with the defaults and shows success only after the server answered', () => {
    const { fixture, el } = setup();
    http.expectOne(`${BASE}/einkaeufe/7/finanzen/`).flush(state());
    fixture.detectChanges();
    expect(el.textContent).toContain('Noch nicht in deinen Finanzen');
    button(el, 'Als Ausgabe buchen').click();
    fixture.detectChanges();
    (el.querySelector('form') as HTMLFormElement).dispatchEvent(new Event('submit'));
    fixture.detectChanges();
    const req = http.expectOne((r) => r.method === 'POST' && r.url === `${BASE}/einkaeufe/7/finanzen/`);
    expect(req.request.body).toEqual({ amount: '23.45', date: '2026-12-12', description: 'Einkauf: Milch, Brot', category: 3 });
    expect(el.textContent).toContain('Wird gebucht');
    expect(el.textContent).not.toContain('Hier gebucht');
    req.flush(booked());
    fixture.detectChanges();
    expect(el.textContent).toContain('23,45 €');
    expect(el.textContent).toContain('Hier gebucht');
    expect(el.textContent).toContain('Buchung zurücknehmen');
  });

  it('refuses an empty amount without asking the server', () => {
    const { fixture, el } = setup();
    http.expectOne(`${BASE}/einkaeufe/7/finanzen/`).flush(state({ defaults: { amount: null, date: '2026-12-12', description: '', category_name: 'Lebensmittel' } }));
    fixture.detectChanges();
    button(el, 'Als Ausgabe buchen').click();
    fixture.detectChanges();
    (el.querySelector('form') as HTMLFormElement).dispatchEvent(new Event('submit'));
    fixture.detectChanges();
    http.expectNone(() => true);
    expect(el.textContent).toContain('Bitte gib den Betrag in Euro an.');
  });

  it('offers to link a possible duplicate before booking an acquisition a second time', () => {
    const { fixture, el } = setup('asset');
    http.expectOne(`${BASE}/inventar/7/finanzen/`).flush(state({ defaults: { amount: '39.99', date: '2026-12-12', description: 'Anschaffung: Toaster', category_name: 'Haushalt' } }));
    fixture.detectChanges();
    button(el, 'Als Ausgabe buchen').click();
    fixture.detectChanges();
    (el.querySelector('form') as HTMLFormElement).dispatchEvent(new Event('submit'));
    const candidate = { id: 5, amount: '45.80', date: '2026-12-12', description: 'Einkauf: Toaster, Milch', category: 'Lebensmittel', reason: 'Einkauf nennt den Gegenstand' };
    http.expectOne((r) => r.method === 'POST').flush(
      { detail: 'Es gibt schon eine Ausgabe.', code: 'possible_duplicate', candidates: [candidate] },
      { status: 409, statusText: 'Conflict' },
    );
    fixture.detectChanges();
    expect(el.textContent).toContain('Das könnte schon gebucht sein');
    expect(el.textContent).toContain('Einkauf nennt den Gegenstand');
    button(el, 'Damit verknüpfen').click();
    http.expectOne((r) => r.method === 'POST' && r.body.transaction === 5).flush(booked({ booking: { transaction: candidate, created_here: false, linked_at: '2026-12-12T10:00:00Z' } }));
    fixture.detectChanges();
    expect(el.textContent).toContain('Mit vorhandener Buchung verknüpft');
    expect(el.textContent).toContain('Verknüpfung lösen');
  });

  it('confirms a different payment explicitly with confirm_new', () => {
    const { fixture, el } = setup('asset');
    http.expectOne(`${BASE}/inventar/7/finanzen/`).flush(state());
    fixture.detectChanges();
    button(el, 'Als Ausgabe buchen').click();
    fixture.detectChanges();
    (el.querySelector('form') as HTMLFormElement).dispatchEvent(new Event('submit'));
    http.expectOne((r) => r.method === 'POST').flush({ code: 'possible_duplicate', candidates: [{ id: 5, amount: '1.00', date: '2026-12-12', description: '', category: '' }] }, { status: 409, statusText: 'Conflict' });
    fixture.detectChanges();
    button(el, 'trotzdem buchen').click();
    const req = http.expectOne((r) => r.method === 'POST');
    expect(req.request.body.confirm_new).toBe(true);
    req.flush(booked());
  });

  it('shows the server message and the real state when someone else booked in the meantime', () => {
    const { fixture, el } = setup();
    http.expectOne(`${BASE}/einkaeufe/7/finanzen/`).flush(state());
    fixture.detectChanges();
    button(el, 'Als Ausgabe buchen').click();
    fixture.detectChanges();
    (el.querySelector('form') as HTMLFormElement).dispatchEvent(new Event('submit'));
    http.expectOne((r) => r.method === 'POST').flush({ detail: 'Dieser Einkauf ist schon in deinen Finanzen.', code: 'already_booked' }, { status: 409, statusText: 'Conflict' });
    http.expectOne((r) => r.method === 'GET').flush(booked());
    fixture.detectChanges();
    expect(el.textContent).toContain('Dieser Einkauf ist schon in deinen Finanzen.');
    expect(el.textContent).toContain('Hier gebucht');
  });

  it('stays hidden for people without access and for members who did not buy', () => {
    const { fixture, el } = setup('asset');
    http.expectOne(`${BASE}/inventar/7/finanzen/`).flush({ detail: 'Nicht gefunden.' }, { status: 404, statusText: 'Not Found' });
    fixture.detectChanges();
    expect(el.textContent!.trim()).toBe('');
    fixture.componentInstance.kind.set('purchase');
    fixture.detectChanges();
    http.expectOne(`${BASE}/einkaeufe/7/finanzen/`).flush(state({ can_book: false, defaults: null }));
    fixture.detectChanges();
    expect(el.querySelector('.hl')).toBeNull();
  });

  it('unbooks and keeps the history visible on request', () => {
    const { fixture, el } = setup();
    http.expectOne(`${BASE}/einkaeufe/7/finanzen/`).flush(booked());
    fixture.detectChanges();
    button(el, 'Verlauf (1)').click();
    fixture.detectChanges();
    expect(el.textContent).toContain('Gebucht');
    button(el, 'Buchung zurücknehmen').click();
    http.expectOne((r) => r.method === 'DELETE').flush(state({ history: [{ action: 'UNLINK', label: 'Getrennt', at: '2026-12-12T11:00:00Z' }] }));
    fixture.detectChanges();
    expect(el.textContent).toContain('Noch nicht in deinen Finanzen');
  });
});
