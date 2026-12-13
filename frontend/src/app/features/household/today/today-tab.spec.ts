import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { HouseholdDashboardDto } from '../data/dashboard.models';
import { HAUSHALT_DATA_PROVIDER } from '../data/household-data-provider';
import { HomeMasterDataStore } from '../data/masterdata.store';
import { RealHaushaltDataProvider } from '../data/real-household-data-provider';
import { HouseholdPeople } from '../shared/household-people.service';
import { TaskDto } from '../data/household-api.service';
import { UebersichtTab } from './today-tab';

const API = 'http://localhost:8000/api/v1';
const DASH = `${API}/haushalt/dashboard/`;

const task = (id: number, title: string, due: string, over: Partial<TaskDto> = {}) =>
  ({ id, title, due_date: due, due_time: null, is_overdue: false, is_done: false, is_paused: false, priority: 'mittel', room: '', room_id: null,
     duration_minutes: null, recurrence_mode: '', recurrence_days: null, recurrence_months: null, ...over }) as unknown as TaskDto;

function full(over: Partial<HouseholdDashboardDto> = {}): HouseholdDashboardDto {
  return {
    today: '2026-12-13',
    generated_at: '2026-12-13T09:41:00Z',
    has_household: true,
    is_child: false,
    tasks: {
      status: 'ok',
      due: [task(1, 'Bad putzen', '2026-12-11', { is_overdue: true }), task(2, 'Müll rausbringen', '2026-12-13')],
      due_today: 1, overdue: 1, done_today: 2, progress: { done: 2, total: 4 }, minutes: 40,
      members: [{ user_id: 1, name: 'Sophie', count: 5 }, { user_id: 2, name: 'Max', count: 3 }],
    },
    rooms: { status: 'ok', rooms: [{ room: '', room_id: 4, room_name: 'Bad', room_icon: null, open: 2, overdue: 1, due_today: 0, next_in_days: 5 }] },
    routines: { status: 'ok', upcoming: [task(3, 'Staubsaugen', '2026-12-15', { recurrence_mode: 'kalender', recurrence_days: 7 })], total: 2, days: 14 },
    shopping: {
      status: 'ok',
      lists: [{ id: 10, name: 'Wocheneinkauf', icon: 'wagen', open_items: 3, updated_at: '2026-12-13T08:00:00Z' }, { id: 11, name: 'Drogerie', icon: 'drogerie', open_items: 0, updated_at: null }],
      list_count: 2, open_items: 3, last_used_id: 10, last_used_preview: ['Milch', 'Brot'], default_list_id: 10,
    },
    pantry: {
      status: 'ok',
      counts: { verbrauch_ueberschritten: 1, mhd_ueberschritten: 0, leer: 1, bald: 0, niedrig: 1 },
      items: [
        { id: 21, name: 'Hackfleisch', states: ['verbrauch_ueberschritten'], total_text: '500 g', next_expiry: { date: '2026-12-12', kind: 'verbrauch' }, locations: ['Kühlschrank'], on_list: false },
        { id: 22, name: 'Reis', states: ['leer'], total_text: '0 kg', next_expiry: null, locations: [], on_list: false },
        { id: 23, name: 'Eier', states: ['niedrig'], total_text: '2 Stk.', next_expiry: null, locations: [], on_list: true },
      ],
      flagged: 3, products: 5, warn_days: 3, can_manage: true,
    },
    inventory: {
      status: 'ok',
      maintenance: [{ id: 31, entry_id: 41, entry_name: 'Waschmaschine', title: 'Flusensieb', next_due: '2026-12-10', state: 'ueberfaellig', days: -3 }],
      overdue: 1, upcoming: 0,
      coverages: [{ id: 32, entry_id: 42, entry_name: 'Fernseher', kind: 'garantie', title: '', end_date: '2027-01-02', days_left: 20 }],
      coverage_count: 1, items: 2, maintenance_days: 30, coverage_days: 60,
    },
    contracts: { status: 'ok', running: 2, expiring: 1 },
    ...over,
  };
}

describe('UebersichtTab – Haushaltsübersicht als Dashboard (Home Phase 09)', () => {
  let http: HttpTestingController;

  function setup() {
    TestBed.configureTestingModule({
      imports: [UebersichtTab],
      providers: [
        provideHttpClient(), provideHttpClientTesting(), provideRouter([]), HouseholdPeople, HomeMasterDataStore,
        { provide: HAUSHALT_DATA_PROVIDER, useClass: RealHaushaltDataProvider },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(UebersichtTab);
    fixture.detectChanges();
    return { fixture, el: fixture.nativeElement as HTMLElement };
  }
  /** Antwortet auf die (letzte) Dashboard-Anfrage; Zusatzanfragen (Mitglieder, Hinweise, Reisen) bleiben unbeantwortet. */
  function answer(fixture: ReturnType<typeof setup>['fixture'], body: HouseholdDashboardDto | 'error') {
    const reqs = http.match((r) => r.url === DASH);
    expect(reqs.length).toBeGreaterThan(0);
    const req = reqs[reqs.length - 1];
    if (body === 'error') req.flush({ detail: 'kaputt' }, { status: 500, statusText: 'Server Error' });
    else req.flush(body);
    fixture.detectChanges();
  }
  const text = (el: Element | null) => (el?.textContent ?? '').replace(/\s+/g, ' ').trim();
  const button = (el: HTMLElement, label: string) => [...el.querySelectorAll<HTMLButtonElement>('button')].find((b) => text(b).includes(label))!;

  it('shows a fully set up household: today, progress, routines, lists, pantry, inventory, contracts', () => {
    const { fixture, el } = setup();
    answer(fixture, full());
    expect(text(el.querySelector('#hero-h'))).toBe('2 Aufgaben offen · ca. 40 Min.');
    const bar = el.querySelector('[role="progressbar"]')!;
    expect(text(el.querySelector('#progress-h'))).toBe('2 von 4 erledigt');
    expect([bar.getAttribute('aria-valuenow'), bar.getAttribute('aria-valuemax')]).toEqual(['2', '4']);
    expect(text(el.querySelector('.hero__chip--late'))).toBe('1 überfällig');
    expect([...el.querySelectorAll('.task__name')].map(text)).toEqual(['Bad putzen', 'Müll rausbringen']);
    expect(text(el.querySelector('.room__state'))).toBe('1 überfällig');
    expect(text(el.querySelector('[aria-labelledby="routines-heading"]'))).toContain('Staubsaugen');
    expect(text(el.querySelector('[aria-labelledby="shop-heading"]'))).toContain('Zuletzt verwendet');
    expect(text(el.querySelector('.dash-preview'))).toContain('Milch · Brot');
    const pantry = el.querySelector('[aria-labelledby="pantry-heading"]')!;
    expect(text(pantry)).toContain('Verbrauchsdatum 12.12.2026 überschritten');
    expect(text(pantry)).toContain('Aufgebraucht');
    expect(text(pantry)).toContain('Wenig da – noch 2 Stk.');
    expect([...pantry.querySelectorAll('button.pill')].map((b) => b.getAttribute('aria-label'))).toEqual(['Entsorgen: Hackfleisch', 'Auf die Liste: Reis']);
    expect(text(pantry)).toContain('Auf der Liste');
    const inv = el.querySelector('[aria-labelledby="inv-heading"]')!;
    expect(text(inv)).toContain('Überfällig');
    expect(text(inv)).toContain('Fernseher');
    expect(text(el.querySelector('[aria-labelledby="contracts-heading"]'))).toContain('1 Kündigungsfrist');
  });

  it('an empty household offers the four entry points instead of empty cards', () => {
    const { fixture, el } = setup();
    const empty = full({
      tasks: { status: 'ok', due: [], due_today: 0, overdue: 0, done_today: 0, progress: { done: 0, total: 0 }, minutes: 0, members: [] },
      rooms: { status: 'ok', rooms: [] },
      routines: { status: 'ok', upcoming: [], total: 0, days: 14 },
      shopping: { status: 'ok', lists: [], list_count: 0, open_items: 0, last_used_id: null, last_used_preview: [], default_list_id: null },
      pantry: { status: 'ok', counts: { verbrauch_ueberschritten: 0, mhd_ueberschritten: 0, leer: 0, bald: 0, niedrig: 0 }, items: [], flagged: 0, products: 0, warn_days: 3, can_manage: true },
      inventory: { status: 'ok', maintenance: [], overdue: 0, upcoming: 0, coverages: [], coverage_count: 0, items: 0, maintenance_days: 30, coverage_days: 60 },
      contracts: { status: 'ok', running: 0, expiring: 0 },
    });
    answer(fixture, empty);
    expect(text(el.querySelector('#welcome-heading'))).toBe('Dein Zuhause im Blick');
    expect([...el.querySelectorAll('.welcome__actions button')].map(text)).toEqual([
      'Aufgabe hinzufügen', 'Einkaufsartikel hinzufügen', 'Vorrat erfassen', 'Gegenstand hinzufügen', 'Vertrag hinzufügen',
    ]);
    expect(el.querySelector('.hero')).toBeNull();
  });

  it('without any tasks today there is no progress bar (no invented value)', () => {
    const { fixture, el } = setup();
    const data = full();
    data.tasks = { status: 'ok', due: [], due_today: 0, overdue: 0, done_today: 0, progress: { done: 0, total: 0 }, minutes: 0, members: [] };
    answer(fixture, data);
    expect(text(el.querySelector('#hero-h'))).toBe('Heute ist nichts fällig');
    expect(el.querySelector('[role="progressbar"]')).toBeNull();
    expect(el.querySelector('.hero__fair')).toBeNull();
  });

  it('a failed section shows its own error; the others stay valid', () => {
    const { fixture, el } = setup();
    answer(fixture, full({ pantry: { status: 'error' }, inventory: { status: 'error' } }));
    expect(text(el.querySelector('[aria-labelledby="pantry-heading"] .dash-error'))).toContain('Die Vorräte konnten nicht geladen werden.');
    expect(text(el.querySelector('[aria-labelledby="inv-heading"] .dash-error'))).toContain('Inventar und Wartungen');
    expect([...el.querySelectorAll('.task__name')].length).toBe(2);
    expect(el.querySelector('#welcome-heading')).toBeNull(); // ein Fehler ist nie „leer“
  });

  it('API error without data shows the error state; retry loads again', () => {
    const { fixture, el } = setup();
    answer(fixture, 'error');
    expect(text(el)).toContain('Die Übersicht konnte nicht geladen werden.');
    button(el, 'Erneut').click();
    fixture.detectChanges();
    answer(fixture, full());
    expect(el.querySelector('.hero')).not.toBeNull();
  });

  it('a failed refresh keeps the old state but marks it as not current', () => {
    const { fixture, el } = setup();
    answer(fixture, full());
    (fixture.componentInstance as unknown as { load(): void }).load();
    answer(fixture, 'error');
    const stale = el.querySelector('.dash-stale');
    expect(text(stale)).toContain('Nicht aktuell');
    expect(text(stale)).toMatch(/Stand von \d\d:\d\d Uhr/);
    expect([...el.querySelectorAll('.task__name')].length).toBe(2);
    button(el, 'Neu laden').click();
    fixture.detectChanges();
    answer(fixture, full());
    expect(el.querySelector('.dash-stale')).toBeNull();
  });

  it('“Auf die Liste” adds the product to the default list and reloads the dashboard', () => {
    const { fixture, el } = setup();
    answer(fixture, full());
    button(el, 'Auf die Liste').click();
    const req = http.expectOne(`${API}/haushalt/vorraete/einkaufsvorschlaege/`);
    expect(req.request.body).toEqual({ list: 10, products: [22] });
    req.flush({ results: [{ product: 22, name: 'Reis', status: 'added' }], suggestions: [] });
    fixture.detectChanges();
    const data = full();
    (data.pantry as { items: { on_list: boolean }[] }).items[1].on_list = true;
    answer(fixture, data);
    expect([...el.querySelectorAll('[aria-labelledby="pantry-heading"] button.pill')].map((b) => b.getAttribute('aria-label'))).toEqual(['Entsorgen: Hackfleisch']);
  });

  it('quick action “Einkaufsartikel” saves through the API and reloads; success only after the answer', () => {
    const { fixture, el } = setup();
    answer(fixture, full());
    button(el, 'Einkaufsartikel').click();
    fixture.detectChanges();
    const input = document.querySelector<HTMLInputElement>('#quick-item-name')!;
    input.value = 'Hafer';
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    button(document.body, 'Hinzufügen').click();
    fixture.detectChanges();
    const before = http.match((r) => r.url === DASH).length;
    const req = http.expectOne((r) => r.url === `${API}/haushalt/einkauf/eintraege/` && r.method === 'POST');
    expect(req.request.body).toMatchObject({ name: 'Hafer', shopping_list: 10 });
    expect(before).toBe(0); // noch kein Neuladen vor der Bestätigung
    req.flush({ id: 99, name: 'Hafer' });
    fixture.detectChanges();
    answer(fixture, full());
  });

  it('a child sees no inventory, contracts or “Gegenstand”; navigation emits the linked record', () => {
    const { fixture, el } = setup();
    answer(fixture, full({ is_child: true, inventory: { status: 'hidden' }, contracts: { status: 'hidden' } }));
    expect(el.querySelector('#inv-heading')).toBeNull();
    expect(el.querySelector('#contracts-heading')).toBeNull();
    expect([...el.querySelectorAll('nav.quick button')].map(text)).toEqual(['Aufgabe', 'Einkaufsartikel', 'Vorrat erfassen']);
    expect([...el.querySelectorAll('[aria-labelledby="pantry-heading"] button.pill')].map((b) => b.getAttribute('aria-label'))).not.toContain('Entsorgen: Hackfleisch');

    const shop: unknown[] = [];
    fixture.componentInstance.openShopping.subscribe((v) => shop.push(v));
    button(el, 'Einkaufsmodus starten').click();
    expect(shop).toEqual([{ listId: 10, shopping: true }]);
  });

  it('inventory rows open the item', () => {
    const { fixture, el } = setup();
    answer(fixture, full());
    const opened: unknown[] = [];
    fixture.componentInstance.openItem.subscribe((v) => opened.push(v));
    [...el.querySelectorAll<HTMLButtonElement>('[aria-labelledby="inv-heading"] .dash-row--button')].forEach((b) => b.click());
    expect(opened).toEqual([41, 42]);
  });
});
