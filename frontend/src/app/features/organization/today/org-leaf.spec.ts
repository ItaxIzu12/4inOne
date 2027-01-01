import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of, throwError } from 'rxjs';
import { AutoLinksApi, DerivedCalendarItem } from '../../../shared/features/connections/auto-links-api.service';
import { DailyFocusEntry, OrganisationApi, PersonalEvent, PersonalNote, PersonalTask, PlannerDeadline, PlannerProject } from '../data/organization-api.service';
import { lateSince, nextDays, upcoming } from '../shared/org-overview-logic';
import { OrgLeaf } from './org-leaf';

const TODAY = '2026-12-09';

function task(id: number, over: Partial<PersonalTask> = {}): PersonalTask {
  return { id, title: `Aufgabe ${id}`, description: '', due_date: null, due_time: null, priority: 'MEDIUM', status: 'OPEN', project: '', ...over };
}
function entry(id: number, t: PersonalTask, day = TODAY): DailyFocusEntry {
  return { id, day, position: id, created_at: '', task: { id: t.id, title: t.title, status: t.status, priority: t.priority, due_date: t.due_date, due_time: t.due_time, project: t.project } };
}
function project(id: number, over: Partial<PlannerProject> = {}): PlannerProject {
  return {
    id, kind: 'PROJECT', title: `Projekt ${id}`, description: '', status: 'ACTIVE', start_date: null, target_date: null, completed_at: null,
    color: 'violet', position: id, archived_at: null, version: 1, created_at: '', updated_at: '',
    progress: { milestone_count: 0, milestones_done: 0, task_count: 0, tasks_done: 0, progress: null }, ...over,
  };
}
function deadline(key: string, date: string, over: Partial<PlannerDeadline> = {}): PlannerDeadline {
  return { key, kind: 'PROJECT_TARGET', date, title: 'Umzug', milestone_id: null, project_id: 1, project_title: 'Umzug', project_kind: 'PROJECT', project_color: 'violet', ...over };
}
function derived(key: string, date: string, over: Partial<DerivedCalendarItem> = {}): DerivedCalendarItem {
  return { key, kind: 'TRIP_CALENDAR', title: `Eintrag ${key}`, date, end_date: null, all_day: true, source_type: 'TRIP', source_id: 1, domain: 'reisen', ...over };
}
function note(id: number, updated: string, over: Partial<PersonalNote> = {}): PersonalNote {
  return { id, title: `Notiz ${id}`, body: '', pinned: false, created_at: updated, updated_at: updated, ...over };
}
function event(id: number, start: string, end: string | null, over: Partial<PersonalEvent> = {}): PersonalEvent {
  return { id, title: `Termin ${id}`, starts_at: new Date(start).toISOString(), ends_at: end ? new Date(end).toISOString() : null, all_day: false, recurrence: '', location: '', description: '', category: 'sonstiges', ...over };
}

describe('Nächste Tage (V3)', () => {
  it('mixes events and due dates by day, each series once, without today and planned blocks', () => {
    const events = [
      event(1, '2026-12-11T09:00', null), event(1, '2026-12-10T09:00', null), event(2, '2026-12-10T08:00', null), event(3, '2026-12-09T18:00', null),
      event(4, '2026-12-10T12:00', null, { block: { task_id: 9 } as PersonalEvent['block'] }), event(5, '2026-12-20T12:00', null),
    ];
    const soon = upcoming([task(7, { due_date: '2026-12-10' })], [], [], TODAY);
    expect(nextDays(events, soon, TODAY).map((i) => i.key)).toEqual(['t7', 'e2', 'e1']);
    expect(nextDays(events, soon, TODAY, 1)).toHaveLength(1);
  });
  it('says since when a task is late', () => {
    expect(lateSince('2026-12-08', TODAY)).toBe('Seit gestern überfällig');
    expect(lateSince('2026-11-29', TODAY)).toBe('Seit 10 Tagen überfällig');
  });
});

describe('OrgLeaf – Kalenderblatt (V3)', () => {
  const saved: unknown[] = [];
  function create(inputs: { tasks?: PersonalTask[]; events?: PersonalEvent[]; notes?: PersonalNote[] } = {}, over: Partial<OrganisationApi> = {}, soon: PlannerDeadline[] = [], linked: DerivedCalendarItem[] = []) {
    saved.length = 0;
    const api: Partial<OrganisationApi> = {
      focus: () => of([]), addFocus: (_d, id) => of(entry(99, task(id))), removeFocus: () => of(undefined), projects: () => of([]), deadlines: () => of(soon),
      saveTask: (data) => { saved.push(data); return of(task(500, data as Partial<PersonalTask>)); }, ...over,
    };
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([]), { provide: OrganisationApi, useValue: api }, { provide: AutoLinksApi, useValue: { calendar: () => of(linked) } }],
    });
    const f = TestBed.createComponent(OrgLeaf);
    f.componentInstance.tick(new Date(2026, 11, 9, 10, 0));
    f.componentRef.setInput('tasks', inputs.tasks ?? []);
    f.componentRef.setInput('events', inputs.events ?? []);
    f.componentRef.setInput('notes', inputs.notes ?? []);
    f.detectChanges();
    return f;
  }
  const root = (f: ComponentFixture<OrgLeaf>) => f.nativeElement as HTMLElement;
  const page = (f: ComponentFixture<OrgLeaf>, name: string) => root(f).querySelector(`section[aria-labelledby="leaf-${name}"]`) as HTMLElement;
  const words = (el: Element) => el.textContent!.replace(/\s+/g, ' ').trim();
  const press = (f: ComponentFixture<OrgLeaf>, el: Element, label: string) => {
    const b = [...el.querySelectorAll('button')].find((x) => (x.getAttribute('aria-label') ?? words(x)).startsWith(label));
    if (!b) throw new Error(`Kein Knopf „${label}“`);
    b.click();
    f.detectChanges();
  };

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(`${TODAY}T10:00:00`));
  });
  afterEach(() => {
    vi.useRealTimers();
    TestBed.resetTestingModule();
  });

  it('stays calm and offers a first step when everything is empty', () => {
    const f = create();
    expect(words(page(f, 'day'))).toContain('Heute keine Termine');
    expect(words(page(f, 'todo'))).toContain('Für heute ist nichts offen');
    expect(words(page(f, 'ahead'))).toContain('In den nächsten Tagen steht nichts an');
    const made: unknown[] = [];
    f.componentInstance.compose.subscribe((c) => made.push(c));
    press(f, page(f, 'notes'), 'Notiz schreiben');
    press(f, page(f, 'projects'), 'Projekt anlegen');
    expect(made).toEqual([{ kind: 'note', title: '' }, { kind: 'project', title: '' }]);
  });

  it('turns the page, asks for missing days and adds the event to the shown day', () => {
    const f = create({ events: [event(1, '2026-12-09T14:00', '2026-12-09T15:00'), event(2, '2026-12-10T09:30', null, { location: 'Büro' })], tasks: [task(1, { due_date: TODAY })] });
    const shown: string[] = [];
    const added: (string | undefined)[] = [];
    f.componentInstance.dayShown.subscribe((d) => shown.push(d));
    f.componentInstance.addEvent.subscribe((d) => added.push(d as string));
    press(f, page(f, 'day'), 'Nächster Tag');
    expect(words(page(f, 'day'))).toContain('Termin 2');
    expect(words(page(f, 'day'))).not.toContain('Termin 1');
    press(f, page(f, 'day'), 'Termin hinzufügen');
    // die Aufgaben bleiben die von heute
    expect(words(page(f, 'todo'))).toContain('1 Aufgabe offen');
    f.componentRef.setInput('loaded', { start: '2026-12-02', end: '2026-12-09' });
    f.detectChanges();
    expect(page(f, 'day').querySelector('app-state-block')).not.toBeNull();
    press(f, page(f, 'day'), 'Zurück zu heute');
    expect(words(page(f, 'day'))).toContain('Termin 1');
    expect(shown).toEqual(['2026-12-10', TODAY]);
    expect(added).toEqual(['2026-12-10']);
  });

  it('shows every task once: planned ones on the calendar page, focus first, the rest below', () => {
    const tasks = [task(1, { due_date: TODAY }), task(2), task(3, { due_date: '2026-12-07' })];
    const planned = event(10, '2026-12-09T14:00', '2026-12-09T15:30', { title: 'Aufgabe 1', block: { task_id: 1 } as PersonalEvent['block'] });
    const f = create({ tasks, events: [planned] }, { focus: () => of([entry(1, tasks[0]), entry(2, tasks[1])]) });
    const rows = [...page(f, 'todo').querySelectorAll('app-planner-task-row')].map(words);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toContain('Aufgabe 2');
    expect(rows[1]).toContain('Aufgabe 3');
    expect(rows[1]).toContain('Seit 2 Tagen überfällig');
    expect(words(page(f, 'todo'))).toContain('2 Aufgaben offen, eine ist überfällig');
    expect(words(page(f, 'day'))).toContain('eingeplante Aufgabe');
    let done: PersonalTask | null = null;
    f.componentInstance.toggleTask.subscribe((t) => (done = t));
    (page(f, 'day').querySelector('app-done-toggle button') as HTMLButtonElement).click();
    expect(done!.id).toBe(1);
  });

  it('names whose calendar an event comes from', () => {
    const f = create({ events: [event(1, '2026-12-09T14:00', null, { calendar: 3, calendar_name: 'Familie', created_by: 'Max' }), event(2, '2026-12-09T00:00', null, { all_day: true, shared_by: 4, created_by: 'Lena' } as Partial<PersonalEvent>)] });
    expect(words(page(f, 'day'))).toContain('Kalender Familie, von Max');
    expect(words(page(f, 'day'))).toContain('Ganztägig, Kalender von Lena');
  });

  it('adds a task for today and hands over to the form for details', () => {
    const f = create();
    const made: unknown[] = [];
    f.componentInstance.compose.subscribe((c) => made.push(c));
    const todo = page(f, 'todo');
    const type = (text: string) => {
      const field = todo.querySelector('#leaf-new') as HTMLInputElement;
      field.value = text;
      field.dispatchEvent(new Event('input'));
      f.detectChanges();
    };
    press(f, todo, 'Aufgabe hinzufügen');
    type('Müll rausbringen');
    press(f, todo, 'Hinzufügen');
    expect(saved).toEqual([expect.objectContaining({ title: 'Müll rausbringen', due_date: TODAY })]);
    expect((todo.querySelector('#leaf-new') as HTMLInputElement).value).toBe('');
    type('Steuer');
    press(f, todo, 'Mehr Angaben');
    expect(made).toEqual([{ kind: 'task', title: 'Steuer' }]);
  });

  it('keeps the page usable when parts fail to load', () => {
    const fail = () => throwError(() => ({ status: 500 }));
    const f = create({ tasks: [task(1, { due_date: TODAY })] }, { focus: fail, projects: fail, deadlines: fail });
    expect(words(page(f, 'todo'))).toContain('konnte nicht geladen werden');
    expect(words(page(f, 'todo'))).toContain('Aufgabe 1');
    expect(words(page(f, 'projects'))).toContain('Erneut versuchen');
    expect(words(page(f, 'ahead'))).toContain('Erneut versuchen');
  });
});
