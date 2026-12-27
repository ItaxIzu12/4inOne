import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TripPrepState, TripPrepTemplate } from '../../../shared/features/connections/home-links-api.service';
import { Trip } from '../data/travel-api.service';
import { TripHomePrep } from './trip-home-prep';

const URL = 'http://localhost:8000/api/v1/connections/home/reisen/3/vorbereitung/';

@Component({ imports: [TripHomePrep], template: `<app-trip-home-prep [trip]="trip()" />` })
class Host {
  readonly trip = signal({ id: 3, start_date: '2026-12-25', end_date: '2026-12-27', status: 'PLANNED', my_role: 'OWNER' } as unknown as Trip);
}

const tpl = (key: string, over: Partial<TripPrepTemplate> = {}): TripPrepTemplate => ({
  key, title: key === 'muell' ? 'Müll entsorgen' : 'Pflanzen versorgen', description: '', days_before: 1, recommended: key === 'muell', due: '2026-12-24', task: null, ...over,
});
const state = (over: Partial<TripPrepState> = {}): TripPrepState => ({
  trip: 3, available: true, problem: '', cancelled: false, templates: [tpl('muell'), tpl('pflanzen')], open_tasks: 0, history: [], ...over,
});
const task = (over = {}) => ({ id: 50, title: 'Müll entsorgen', due_date: '2026-12-24', is_done: false, archived: false, moved_by_hand: false, created_at: '2026-12-13T10:00:00Z', ...over });

describe('TripHomePrep (Home Phase 08)', () => {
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

  it('pre-selects recommended templates and creates only the chosen ones', () => {
    const { fixture, el } = setup();
    http.expectOne(URL).flush(state());
    fixture.detectChanges();
    button(el, 'Aufgaben auswählen').click();
    fixture.detectChanges();
    expect(button(el, '1 Aufgabe anlegen')).toBeTruthy();
    (el.querySelector('form') as HTMLFormElement).dispatchEvent(new Event('submit'));
    const req = http.expectOne((r) => r.method === 'POST');
    expect(req.request.body).toEqual({ templates: [{ key: 'muell', due_date: '2026-12-24' }] });
    req.flush(state({ templates: [tpl('muell', { task: task() }), tpl('pflanzen')], open_tasks: 1, results: [{ key: 'muell', status: 'created', task: 50 }] }));
    fixture.detectChanges();
    expect(el.textContent).toContain('1 Aufgaben im Haushalt angelegt.');
    expect(el.textContent).toContain('Fällig Do., 24.12.');
  });

  it('keeps tasks of a cancelled trip until they are removed explicitly', () => {
    const { fixture, el } = setup();
    http.expectOne(URL).flush(state({ available: false, cancelled: true, problem: 'Die Reise ist abgesagt.', templates: [tpl('muell', { task: task({ moved_by_hand: true }) }), tpl('pflanzen')], open_tasks: 1 }));
    fixture.detectChanges();
    expect(el.textContent).toContain('Die Reise ist abgesagt.');
    expect(el.textContent).toContain('von Hand geändert');
    expect(button(el, 'Aufgaben auswählen')).toBeUndefined();
    button(el, 'Alle offenen Aufgaben entfernen').click();
    fixture.detectChanges();
    http.expectNone((r) => r.method === 'DELETE');
    button(el, 'Ja, archivieren').click();
    http.expectOne((r) => r.method === 'DELETE' && !r.params.has('vorlage')).flush(state({ available: false, cancelled: true, templates: [tpl('muell'), tpl('pflanzen')] }));
    fixture.detectChanges();
    expect(el.querySelector('.thp')).toBeNull();
  });

  it('shows nothing for trips the person may not see', () => {
    const { fixture, el } = setup();
    http.expectOne(URL).flush({ detail: 'Nicht gefunden.' }, { status: 404, statusText: 'Not Found' });
    fixture.detectChanges();
    expect(el.textContent!.trim()).toBe('');
  });
});
