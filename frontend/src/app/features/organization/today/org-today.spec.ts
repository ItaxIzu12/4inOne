import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { Observable, of, throwError } from 'rxjs';
import { AutoLinksApi, DerivedCalendarItem } from '../../../shared/features/connections/auto-links-api.service';
import { DailyFocusEntry, OrganisationApi, PersonalEvent, PersonalNote, PersonalTask, PlannerDeadline, PlannerProject } from '../data/organization-api.service';
import { activeProjects, addDays, focusCandidates, focusProgress, focusRows, overviewTasks, recentNotes, upcoming } from '../shared/org-overview-logic';
import { OrgToday } from './org-today';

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

describe('Übersicht – Auswahl-Regeln (Planner Phase 04)', () => {
  it('splits tasks into overdue, today and important without date, leaving out done and focus tasks', () => {
    const list = [
      task(1, { due_date: '2026-12-07' }),
      task(2, { due_date: TODAY, due_time: '15:00:00' }),
      task(3, { due_date: TODAY, due_time: '09:00:00' }),
      task(4, { priority: 'HIGH' }),
      task(5, { status: 'IN_PROGRESS' }),
      task(6),
      task(7, { due_date: TODAY, status: 'DONE' }),
      task(8, { due_date: '2026-12-01' }),
    ];
    const g = overviewTasks(list, TODAY, new Set([2]));
    expect(g.overdue.map((t) => t.id)).toEqual([8, 1]);
    expect(g.today.map((t) => t.id)).toEqual([3]);
    expect(g.undated.map((t) => t.id)).toEqual([4, 5]);
  });

  it('suggests focus candidates overdue → today → important → dated → rest, without done or chosen ones', () => {
    const list = [task(1), task(2, { due_date: '2026-12-20' }), task(3, { priority: 'HIGH' }), task(4, { due_date: TODAY }), task(5, { due_date: '2026-12-01' }), task(6, { status: 'DONE', due_date: '2026-12-01' })];
    expect(focusCandidates(list, new Set([4]), TODAY).map((t) => t.id)).toEqual([5, 3, 2, 1]);
    expect(focusCandidates(list, new Set(), TODAY, 2).map((t) => t.id)).toEqual([5, 4]);
  });

  it('takes the live task for focus rows and counts done ones', () => {
    const t1 = task(1);
    const rows = focusRows([entry(10, t1), entry(11, task(2))], [{ ...t1, status: 'DONE' }]);
    expect(rows[0].task.status).toBe('DONE');
    expect(rows[1].full).toBeNull();
    expect(focusProgress(rows)).toEqual({ done: 1, total: 2 });
  });

  it('lists upcoming deadlines from tomorrow: tasks 7 days, project targets and milestones 30 days, linked entries 14 days', () => {
    const items = upcoming(
      [task(1, { due_date: TODAY }), task(2, { due_date: addDays(TODAY, 2) }), task(3, { due_date: addDays(TODAY, 9) })],
      [
        deadline('p1', addDays(TODAY, 20), { project_kind: 'GOAL', title: 'Halbmarathon' }),
        deadline('m4', addDays(TODAY, 5), { kind: 'MILESTONE', milestone_id: 4, title: 'Kartons packen' }),
        deadline('p2', addDays(TODAY, 40)),
        deadline('m5', TODAY, { kind: 'MILESTONE', milestone_id: 5 }),
      ],
      [derived('a', addDays(TODAY, 1), { context: 'Berlin Wochenende' }), derived('b', addDays(TODAY, 15)), derived('c', TODAY)],
      TODAY,
    );
    expect(items.map((i) => [i.key, i.origin])).toEqual([['da', 'Reise · Berlin Wochenende'], ['t2', 'Aufgabe'], ['m4', 'Meilenstein · Umzug'], ['p1', 'Ziel']]);
    expect(items[2].deadline?.project_id).toBe(1);
    expect(upcoming([], [], [derived('x', addDays(TODAY, 1))], TODAY, 0)).toEqual([]);
  });

  it('picks the three most recently edited notes and active projects by target date', () => {
    expect(recentNotes([note(1, '2026-12-01T10:00:00Z', { pinned: true }), note(2, '2026-12-08T10:00:00Z'), note(3, '2026-12-05T10:00:00Z'), note(4, '2026-11-01T10:00:00Z')]).map((n) => n.id)).toEqual([2, 3, 1]);
    expect(activeProjects([project(1), project(2, { target_date: '2027-01-01' }), project(3, { status: 'COMPLETED' }), project(4, { target_date: '2026-12-20' })]).map((p) => p.id)).toEqual([4, 2, 1]);
  });
});

describe('OrgToday – Übersicht', () => {
  interface Fakes {
    focus?: (day: string) => Observable<DailyFocusEntry[]>;
    addFocus?: (day: string, id: number) => Observable<DailyFocusEntry>;
    projects?: () => Observable<PlannerProject[]>;
    deadlines?: () => Observable<PlannerDeadline[]>;
    calendar?: (start: string, end: string) => Observable<DerivedCalendarItem[]>;
  }
  const calls: { focus: string[]; calendar: string[]; saveTask: unknown[]; createProject: unknown[] } = { focus: [], calendar: [], saveTask: [], createProject: [] };

  function create(fakes: Fakes = {}, inputs: { tasks?: PersonalTask[]; events?: PersonalEvent[]; notes?: PersonalNote[] } = {}) {
    calls.focus = [];
    calls.calendar = [];
    calls.saveTask = [];
    calls.createProject = [];
    const api: Partial<OrganisationApi> = {
      focus: (day) => {
        calls.focus.push(day);
        return fakes.focus ? fakes.focus(day) : of([]);
      },
      addFocus: (day, id) => (fakes.addFocus ? fakes.addFocus(day, id) : of(entry(99, task(id)))),
      removeFocus: () => of(undefined),
      projects: () => (fakes.projects ? fakes.projects() : of([])),
      deadlines: () => (fakes.deadlines ? fakes.deadlines() : of([])),
      saveTask: (data) => {
        calls.saveTask.push(data);
        return of(task(500, data as Partial<PersonalTask>));
      },
      saveNote: () => of(note(500, new Date().toISOString())),
      createProject: (data) => {
        calls.createProject.push(data);
        return of(project(500, data));
      },
    };
    const autoLinks: Partial<AutoLinksApi> = {
      calendar: (start, end) => {
        calls.calendar.push(`${start}..${end}`);
        return fakes.calendar ? fakes.calendar(start, end) : of([]);
      },
    };
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([]), { provide: OrganisationApi, useValue: api }, { provide: AutoLinksApi, useValue: autoLinks }],
    });
    const fixture = TestBed.createComponent(OrgToday);
    fixture.componentInstance.tick(new Date(2026, 11, 9, 10, 0));
    fixture.componentRef.setInput('tasks', inputs.tasks ?? []);
    fixture.componentRef.setInput('events', inputs.events ?? []);
    fixture.componentRef.setInput('notes', inputs.notes ?? []);
    fixture.detectChanges();
    return fixture;
  }
  const text = (f: ComponentFixture<OrgToday>) => (f.nativeElement as HTMLElement).textContent!.replace(/\s+/g, ' ');
  const section = (f: ComponentFixture<OrgToday>, heading: string) =>
    (f.nativeElement as HTMLElement).querySelector(`section[aria-labelledby="${heading}"]`) as HTMLElement;

  // Die Übersicht liest die echte Uhr – auf den Testtag festhalten, sonst laufen die Tests nur am 09.12.
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(`${TODAY}T10:00:00`));
  });
  afterEach(() => {
    vi.useRealTimers();
    TestBed.resetTestingModule();
  });

  it('shows an empty day calmly: nothing planned, focus invitation, no deadlines', () => {
    const f = create();
    expect(text(f)).toContain('Heute ist nichts geplant');
    expect(text(f)).toContain('ab hier kein Termin');
    expect(text(f)).toContain('Wähle bis zu drei Aufgaben');
    expect(text(f)).toContain('Für heute ist keine Aufgabe fällig.');
    expect(text(f)).toContain('In den nächsten Tagen ist nichts fällig.');
    expect(text(f)).toContain('Noch keine Notizen.');
    expect(calls.focus).toEqual([TODAY]);
    expect(calls.calendar).toEqual(['2026-12-10..2026-12-23']);
  });

  it('keeps a full day readable: events in order, at most seven tasks, the rest behind a link', () => {
    const events = [event(2, '2026-12-09T14:00', '2026-12-09T15:00'), event(1, '2026-12-09T08:00', '2026-12-09T09:00'), event(3, '2026-12-09T00:00', null, { all_day: true, title: 'Feiertag', calendar_name: 'Aus Reisen' })];
    const tasks = Array.from({ length: 12 }, (_, i) => task(i + 1, { due_date: i < 4 ? '2026-12-01' : TODAY }));
    const f = create({}, { tasks, events });
    const agenda = section(f, 'line-h');
    const titles = Array.from(agenda.querySelectorAll('.line__event b')).map((b) => b.textContent!.trim());
    expect(titles).toEqual(['Termin 1', 'Termin 2']);
    expect(agenda.querySelector('.all-day')!.textContent).toContain('Aus Reisen');
    expect(section(f, 'day-tasks-h').querySelectorAll('app-planner-task-row').length).toBe(7);
    expect(text(f)).toContain('5 weitere in Aufgaben');
    expect(text(f)).toContain('4 überfällig');
  });

  it('marks the running event with „jetzt“ and moves on when time passes', () => {
    const f = create({}, { events: [event(1, '2026-12-09T09:30', '2026-12-09T10:30'), event(2, '2026-12-09T11:00', '2026-12-09T12:00')] });
    expect(section(f, 'line-h').querySelector('.is-now b')!.textContent).toContain('Termin 1');
    f.componentInstance.tick(new Date(2026, 11, 9, 11, 15));
    f.detectChanges();
    expect(section(f, 'line-h').querySelector('.is-now b')!.textContent).toContain('Termin 2');
  });

  it('reloads focus and upcoming entries and tells the page when the day changes', () => {
    const f = create({ focus: (day) => of(day === TODAY ? [entry(1, task(1))] : []) }, { tasks: [task(1)] });
    let changed = '';
    f.componentInstance.dayChanged.subscribe((d) => (changed = d));
    expect(section(f, 'focus-h').querySelectorAll('app-planner-task-row').length).toBe(1);
    f.componentInstance.tick(new Date(2026, 11, 10, 0, 1));
    f.detectChanges();
    expect(changed).toBe('2026-12-10');
    expect(calls.focus).toEqual([TODAY, '2026-12-10']);
    expect(calls.calendar.at(-1)).toBe('2026-12-11..2026-12-24');
    expect(section(f, 'focus-h').querySelectorAll('app-planner-task-row').length).toBe(0);
  });

  it('shows focus progress from the live task status and asks the page to toggle', () => {
    const t1 = task(1, { due_date: TODAY });
    const t2 = task(2);
    const f = create({ focus: () => of([entry(1, t1), entry(2, t2)]) }, { tasks: [t1, t2] });
    expect(section(f, 'focus-h').textContent).toContain('0 von 2 erledigt');
    let toggled: PersonalTask | null = null;
    f.componentInstance.toggleTask.subscribe((t) => (toggled = t));
    (section(f, 'focus-h').querySelector('app-planner-task-row button') as HTMLButtonElement).click();
    expect(toggled!.id).toBe(1);
    // die Seite hat gespeichert und gibt die neue Liste herein
    f.componentRef.setInput('tasks', [{ ...t1, status: 'DONE' }, t2]);
    f.detectChanges();
    expect(section(f, 'focus-h').textContent).toContain('1 von 2 erledigt');
    // Fokus-Aufgaben stehen nicht noch einmal unter „Aufgaben“
    expect(section(f, 'day-tasks-h').textContent).not.toContain('Aufgabe 1');
  });

  it('adds up to three focus tasks from the suggestions and then stops offering more', () => {
    const tasks = [task(1, { due_date: '2026-12-01' }), task(2), task(3), task(4)];
    let next = 10;
    const f = create({ addFocus: (_day, id) => of(entry(next++, tasks.find((t) => t.id === id)!)) }, { tasks });
    const focus = () => section(f, 'focus-h');
    (Array.from(focus().querySelectorAll('button')).find((b) => b.textContent!.includes('Aufgabe wählen')) as HTMLButtonElement).click();
    f.detectChanges();
    expect(focus().querySelector('.focus-pick__option')!.textContent).toContain('überfällig');
    for (let i = 0; i < 3; i++) {
      (focus().querySelector('.focus-pick__option') as HTMLButtonElement).click();
      f.detectChanges();
    }
    expect(focus().querySelectorAll('app-planner-task-row').length).toBe(3);
    expect(focus().textContent).toContain('Drei Aufgaben sind genug');
    expect(focus().querySelector('.focus-pick')).toBeNull();
  });

  it('shows API errors: focus with retry, refused focus choice, upcoming with retry', () => {
    let focusCalls = 0;
    const f = create({
      focus: () => (focusCalls++ ? of([]) : throwError(() => ({ status: 500 }))),
      addFocus: () => throwError(() => ({ status: 400, error: { task_id: ['Höchstens 3 Aufgaben im Tagesfokus.'] } })),
      calendar: () => throwError(() => ({ status: 503 })),
    }, { tasks: [task(1)] });
    const focus = () => section(f, 'focus-h');
    expect(focus().querySelector('[role="alert"]')!.textContent).toContain('Tagesfokus nicht geladen');
    (focus().querySelector('[role="alert"] button') as HTMLButtonElement).click();
    f.detectChanges();
    expect(focusCalls).toBe(2);
    (Array.from(focus().querySelectorAll('button')).find((b) => b.textContent!.includes('Aufgabe wählen')) as HTMLButtonElement).click();
    f.detectChanges();
    (focus().querySelector('.focus-pick__option') as HTMLButtonElement).click();
    f.detectChanges();
    expect(focus().querySelector('[role="alert"]')!.textContent).toContain('Höchstens 3 Aufgaben im Tagesfokus.');
    expect(section(f, 'soon-h').querySelector('[role="alert"]')!.textContent).toContain('Nicht alles geladen');
  });

  it('quick create: task due today and goal straight away, event opens the form', () => {
    const f = create();
    const composed: unknown[] = [];
    const changed: string[] = [];
    f.componentInstance.compose.subscribe((q) => composed.push(q));
    f.componentInstance.changed.subscribe((c) => changed.push(c));
    const quick = (f.nativeElement as HTMLElement).querySelector('app-planner-quick-create')!;
    const submit = (kindLabel: string, title: string) => {
      (quick.querySelector(`[role="radio"][aria-label="${kindLabel}"]`) as HTMLButtonElement).click();
      f.detectChanges();
      const field = quick.querySelector('input') as HTMLInputElement;
      field.value = title;
      field.dispatchEvent(new Event('input'));
      f.detectChanges();
      quick.querySelector('form')!.dispatchEvent(new Event('submit'));
      f.detectChanges();
    };
    submit('Aufgabe', 'Müll rausbringen');
    expect(calls.saveTask).toEqual([{ title: 'Müll rausbringen', due_date: TODAY, priority: 'MEDIUM', status: 'OPEN' }]);
    expect(changed).toEqual(['tasks']);
    submit('Ziel', 'Mehr lesen');
    expect(calls.createProject).toEqual([{ kind: 'GOAL', title: 'Mehr lesen' }]);
    expect(section(f, 'proj-h').textContent).toContain('Mehr lesen');
    submit('Termin', 'Friseur');
    expect(composed).toEqual([{ kind: 'event', title: 'Friseur' }]);
  });

  it('lists upcoming deadlines with their origin and recent notes', () => {
    const f = create(
      {
        calendar: () => of([derived('k1', '2026-12-12', { kind: 'SAVINGS_REMINDER', domain: 'finanzen', title: 'Sparrate Urlaub' })]),
        deadlines: () => of([deadline('p1', '2026-12-20'), deadline('m3', '2026-12-14', { kind: 'MILESTONE', milestone_id: 3, title: 'Kartons packen' })]),
      },
      { tasks: [task(1, { due_date: '2026-12-10', title: 'Bahn buchen' })], notes: [note(1, '2026-12-09T08:00:00')] },
    );
    const soon = section(f, 'soon-h').textContent!.replace(/\s+/g, ' ');
    expect(soon).toContain('morgen');
    expect(soon).toContain('Bahn buchen');
    expect(soon).toContain('Aus Finanzen › Sparziel');
    expect(soon).toContain('Umzug');
    expect(soon).toContain('Kartons packen');
    expect(soon).toContain('Meilenstein · Umzug');
    expect(section(f, 'recent-h').textContent).toContain('heute');
  });
});
