import { TestBed } from '@angular/core/testing';
import { of, throwError } from 'rxjs';
import { ConnectionsApi, TripConsequence, TripConsequences } from '../../../shared/features/connections/connections-api.service';
import { Trip } from '../data/travel-api.service';
import { TripConsequencesCard } from './trip-consequences';

// Travel TC7: „Was hängt an dieser Reise?“ – je Folge ein Knopf, ohne Klick passiert nichts.
const trip = { id: 3, title: 'Lissabon', status: 'CANCELLED' } as Trip;
const item = (key: string, kind: TripConsequence['kind'], title: string, action: Partial<TripConsequence['action']> = {}): TripConsequence => ({
  key, kind, area: 'haushalt', title, reason: 'Grund', entries: [], action: { label: 'Archivieren', confirm: '', open_tab: null, ...action },
});
const shopping = item('shopping', 'SHOPPING', '2 offene Einträge auf der Einkaufsliste', { label: 'Von der Liste löschen', confirm: '2 Einträge endgültig löschen?' });
const task = item('task:5', 'PLANNER_TASK', 'Aufgabe „Reiseführer“');
const finance = item('finance', 'FINANCE', 'Eine Buchung in deinen Finanzen', { label: 'Reisekosten öffnen', open_tab: 'budget' });
const state = (...items: TripConsequence[]): TripConsequences => ({ trip: 3, cancelled: true, items });

describe('TripConsequencesCard (TC7)', () => {
  let api: { tripConsequences: ReturnType<typeof vi.fn>; resolveTripConsequence: ReturnType<typeof vi.fn> };
  function create() {
    const fixture = TestBed.createComponent(TripConsequencesCard);
    fixture.componentRef.setInput('trip', trip);
    fixture.detectChanges();
    return { fixture, el: fixture.nativeElement as HTMLElement };
  }
  const button = (el: HTMLElement, text: string) => [...el.querySelectorAll('button')].find((b) => b.textContent!.trim() === text)!;

  beforeEach(() => {
    api = { tripConsequences: vi.fn(() => of(state(shopping, task, finance))), resolveTripConsequence: vi.fn(() => of({ ...state(finance), detail: 'Erledigt!' })) };
    TestBed.configureTestingModule({ imports: [TripConsequencesCard], providers: [{ provide: ConnectionsApi, useValue: api }] });
  });

  it('lists every consequence with its own named button and changes nothing by itself', () => {
    const { el } = create();
    expect([...el.querySelectorAll('li b')].map((b) => b.textContent)).toEqual([shopping.title, task.title, finance.title]);
    expect(button(el, 'Archivieren').getAttribute('aria-label')).toBe('Archivieren: Aufgabe „Reiseführer“');
    expect(api.resolveTripConsequence).not.toHaveBeenCalled();
  });

  it('asks before deleting for good; cancelling keeps everything', () => {
    const { fixture, el } = create();
    button(el, 'Von der Liste löschen').click();
    fixture.detectChanges();
    expect(el.textContent).toContain('2 Einträge endgültig löschen?');
    button(el, 'Abbrechen').click();
    fixture.detectChanges();
    expect(api.resolveTripConsequence).not.toHaveBeenCalled();
    button(el, 'Von der Liste löschen').click();
    fixture.detectChanges();
    button(el, 'Ja, löschen').click();
    expect(api.resolveTripConsequence).toHaveBeenCalledExactlyOnceWith(3, 'shopping');
  });

  it('archives a task with one click, reports it and keeps the rest', () => {
    const { fixture, el } = create();
    button(el, 'Archivieren').click();
    fixture.detectChanges();
    expect(api.resolveTripConsequence).toHaveBeenCalledWith(3, 'task:5');
    expect(el.querySelector('[role=status]')!.textContent).toBe('Erledigt!');
    expect(el.querySelectorAll('li').length).toBe(1);
  });

  it('bookings only open the budget tab', () => {
    const { fixture, el } = create();
    const opened: string[] = [];
    fixture.componentInstance.openTab.subscribe((t) => opened.push(t));
    button(el, 'Reisekosten öffnen').click();
    expect(opened).toEqual(['budget']);
    expect(api.resolveTripConsequence).not.toHaveBeenCalled();
  });

  it('a stale entry shows the message and refreshes the list', () => {
    api.resolveTripConsequence.mockReturnValue(throwError(() => ({ status: 409, error: { detail: 'Das ist schon erledigt oder gibt es nicht mehr.' } })));
    const { fixture, el } = create();
    api.tripConsequences.mockReturnValue(of(state()));
    button(el, 'Archivieren').click();
    fixture.detectChanges();
    expect(el.querySelector('[role=alert]')!.textContent).toContain('schon erledigt');
    expect(el.querySelectorAll('li').length).toBe(0);
  });

  it('shows no card without consequences or access, and a retry after a failure', () => {
    api.tripConsequences.mockReturnValue(of(state()));
    expect(create().el.textContent!.trim()).toBe('');
    api.tripConsequences.mockReturnValue(throwError(() => ({ status: 404 })));
    expect(create().el.textContent!.trim()).toBe('');
    api.tripConsequences.mockReturnValue(throwError(() => ({ status: 500 })));
    const { fixture, el } = create();
    api.tripConsequences.mockReturnValue(of(state(task)));
    button(el, 'Erneut versuchen').click();
    fixture.detectChanges();
    expect(el.textContent).toContain(task.title);
  });
});
