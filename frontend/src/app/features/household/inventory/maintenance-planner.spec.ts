import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { MaintenanceEventLink, MaintenancePlannerState } from '../../../shared/features/connections/home-links-api.service';
import { MaintenancePlanDto } from '../data/inventory.models';
import { MaintenancePlanner } from './maintenance-planner';

const BASE = 'http://localhost:8000/api/v1/connections/home';

const plan = { id: 4, title: 'Flusensieb', is_archived: false, next_due: '2026-12-20' } as unknown as MaintenancePlanDto;

@Component({ imports: [MaintenancePlanner], template: `<app-maintenance-planner [entryId]="9" [plans]="plans()" />` })
class Host {
  readonly plans = signal<MaintenancePlanDto[]>([plan]);
}

const link = (over: Partial<MaintenanceEventLink> = {}): MaintenanceEventLink => ({
  status: 'ACTIVE', status_label: 'Im Kalender', event: { id: 70, title: 'Wartung: Waschmaschine – Flusensieb', date: '2026-12-20' },
  synced_due: '2026-12-20', created_at: '2026-12-13T10:00:00Z', updated_at: '2026-12-13T10:00:00Z', can_align: false, can_recreate: false, ...over,
});
const state = (l: MaintenanceEventLink | null, over = {}): MaintenancePlannerState => ({
  entry: 9, plans: [{ plan: 4, next_due: '2026-12-20', archived: false, can_create: !l, link: l, history: [], ...over }],
});

describe('MaintenancePlanner (Home Phase 08)', () => {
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

  it('adds the maintenance to the own calendar and shows the event once the server confirms', () => {
    const { fixture, el } = setup();
    http.expectOne(`${BASE}/inventar/9/planner/`).flush(state(null));
    fixture.detectChanges();
    expect(el.textContent).toContain('Nicht im Kalender');
    button(el, 'In meinen Kalender').click();
    fixture.detectChanges();
    expect(el.textContent).toContain('Wird eingetragen');
    http.expectOne((r) => r.method === 'POST' && r.url === `${BASE}/wartungen/4/planner/`).flush(state(link()));
    fixture.detectChanges();
    expect(el.textContent).toContain('Im Kalender · Termin');
    expect(el.textContent).toContain('„Flusensieb“ steht im Kalender.');
  });

  it('offers to align a hand-moved event and to recreate a deleted one', () => {
    const { fixture, el } = setup();
    http.expectOne(`${BASE}/inventar/9/planner/`).flush(state(link({ status: 'DIVERGED', status_label: 'Im Planner verschoben', event: { id: 70, title: 'x', date: '2026-12-22' }, can_align: true })));
    fixture.detectChanges();
    expect(el.textContent).toContain('Im Planner verschoben');
    expect(el.textContent).toContain('Wartung fällig');
    button(el, 'Angleichen').click();
    http.expectOne((r) => r.method === 'PATCH' && r.body.action === 'align').flush(state(link({ status: 'EVENT_DELETED', status_label: 'Termin gelöscht', event: null, can_recreate: true })));
    fixture.detectChanges();
    expect(button(el, 'Neu eintragen')).toBeTruthy();
  });

  it('asks whether the event should be kept when unlinking', () => {
    const { fixture, el } = setup();
    http.expectOne(`${BASE}/inventar/9/planner/`).flush(state(link()));
    fixture.detectChanges();
    button(el, 'Lösen …').click();
    fixture.detectChanges();
    http.expectNone((r) => r.method === 'DELETE');
    button(el, 'Termin auch löschen').click();
    const req = http.expectOne((r) => r.method === 'DELETE');
    expect(req.request.params.get('termin_loeschen')).toBe('1');
    req.flush(state(null));
  });
});
