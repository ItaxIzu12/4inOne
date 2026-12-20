import { TestBed } from '@angular/core/testing';
import { Subject, of, throwError } from 'rxjs';
import { Milestone, OrganisationApi, PersonalTask, PlannerProject } from '../data/organization-api.service';
import { OrgProjects, filterProjects, targetText } from './org-projects';

function project(id: number, over: Partial<PlannerProject> = {}): PlannerProject {
  return {
    id, kind: 'PROJECT', title: `Projekt ${id}`, description: '', status: 'ACTIVE', start_date: null, target_date: null, completed_at: null,
    color: 'violet', position: id, archived_at: null, version: 1, created_at: '', updated_at: '', next_milestone: null,
    progress: { milestone_count: 0, milestones_done: 0, task_count: 0, tasks_done: 0, progress: null }, ...over,
  };
}
function milestone(id: number, over: Partial<Milestone> = {}): Milestone {
  return { id, project_id: 1, title: `Etappe ${id}`, due_date: null, done: false, done_at: null, position: id, version: 1, ...over };
}

describe('org-projects logic (re-exports)', () => {
  it('keeps the Phase 03 helpers available', () => {
    expect(filterProjects([project(1, { status: 'COMPLETED' }), project(2)], 'all', '').map((p) => p.id)).toEqual([2, 1]);
    expect(targetText('2026-12-29')).toBe('29. Dez. 2026');
  });
});

describe('OrgProjects', () => {
  beforeEach(() => localStorage.removeItem('4io-org-projekte-ansicht'));

  function create(api: Partial<OrganisationApi>, tasks: PersonalTask[] = []) {
    TestBed.configureTestingModule({ providers: [{ provide: OrganisationApi, useValue: { milestones: () => of([]), project: (id: number) => of(project(id)), ...api } }] });
    const fixture = TestBed.createComponent(OrgProjects);
    fixture.componentRef.setInput('tasks', tasks);
    fixture.detectChanges();
    return { fixture, el: fixture.nativeElement as HTMLElement };
  }

  it('shows progress from milestones (else tasks), next step and overdue targets; cards open the detail', async () => {
    const { fixture, el } = create({
      projects: () => of([
        project(1, { title: 'Umzug', target_date: '2000-01-01', next_milestone: { id: 3, title: 'Firma buchen', due_date: null }, progress: { milestone_count: 5, milestones_done: 2, task_count: 8, tasks_done: 7, progress: 40 } }),
        project(2, { title: 'Steuer', progress_mode: 'TASKS', progress: { basis: 'TASKS', milestone_count: 0, milestones_done: 0, task_count: 4, tasks_done: 3, progress: 75 } }),
      ]),
    });
    const bars = el.querySelectorAll('[role="progressbar"]');
    expect(bars[0].getAttribute('aria-valuetext')).toBe('2 von 5 Meilensteinen erledigt, 40 Prozent');
    expect(bars[1].getAttribute('aria-valuetext')).toBe('3 von 4 Aufgaben erledigt, 75 Prozent');
    expect(el.textContent).toContain('Überfällig');
    expect(el.textContent).toContain('Firma buchen');
    (el.querySelector('[data-project="1"] .ppc__open') as HTMLButtonElement).click();
    fixture.detectChanges();
    await fixture.whenStable();
    expect((el.querySelector('#pd-title') as HTMLInputElement).value).toBe('Umzug');
    expect(el.querySelector('.pgrid')).toBeNull();
  });

  it('shows the empty state and the error state with retry', () => {
    expect(create({ projects: () => of([]) }).el.textContent).toContain('Noch keine Projekte oder Ziele');
    TestBed.resetTestingModule();
    let calls = 0;
    const { el } = create({ projects: () => (calls++ ? of([]) : throwError(() => ({ status: 500 }))) });
    expect(el.querySelector('[role="alert"]')!.textContent).toContain('Projekte konnten nicht geladen werden.');
    (el.querySelector('[role="alert"] button') as HTMLButtonElement).click();
    expect(calls).toBe(2);
  });

  it('remembers the view and loads the archive only when asked', () => {
    let archiveCalls = 0;
    const { fixture, el } = create({
      projects: () => of([project(1), project(2, { status: 'COMPLETED' })]),
      archivedProjects: () => (archiveCalls++, of([project(9, { title: 'Alt', archived_at: '2026-01-01T00:00:00Z' })])),
    });
    expect(el.querySelectorAll('.pgrid > li')).toHaveLength(1); // Standard „Aktiv“
    expect(archiveCalls).toBe(0);
    const archiveBtn = [...el.querySelectorAll<HTMLButtonElement>('.tnav__item')].find((b) => b.textContent!.includes('Archiv'))!;
    archiveBtn.click();
    fixture.detectChanges();
    expect(archiveCalls).toBe(1);
    expect(el.textContent).toContain('Alt');
    expect(localStorage.getItem('4io-org-projekte-ansicht')).toBe('archive');
  });

  it('creates a project with kind, title and target date; empty title is refused locally', () => {
    const created: unknown[] = [];
    const { fixture, el } = create({
      projects: () => of([]),
      createProject: (data) => (created.push(data), of(project(5, { title: data.title, kind: data.kind, target_date: data.target_date ?? null }))),
    });
    fixture.componentInstance.startCreate('GOAL', '');
    fixture.detectChanges();
    const form = document.querySelector('form.modal-form') as HTMLFormElement;
    form.requestSubmit();
    fixture.detectChanges();
    expect(created).toHaveLength(0);
    expect(document.getElementById('pc-title-error')!.textContent).toContain('Titel');
    const title = document.getElementById('pc-title') as HTMLInputElement;
    title.value = 'Halbmarathon';
    title.dispatchEvent(new Event('input'));
    form.requestSubmit();
    fixture.detectChanges();
    expect(created).toEqual([{ kind: 'GOAL', title: 'Halbmarathon', description: '', target_date: null, color: 'green', status: 'ACTIVE' }]);
    expect((el.querySelector('#pd-title') as HTMLInputElement).value).toBe('Halbmarathon');
  });

  it('opens a project from a request (overview, links) and asks the server for unknown ones', () => {
    const asked: number[] = [];
    const { fixture, el } = create({ projects: () => of([project(1)]), project: (id: number) => (asked.push(id), of(project(id, { title: 'Von woanders' }))) });
    fixture.componentRef.setInput('request', { kind: 'open', id: 42, stamp: Date.now() + 1 });
    fixture.detectChanges();
    expect(asked).toEqual([42]);
    expect((el.querySelector('#pd-title') as HTMLInputElement).value).toBe('Von woanders');
  });
});

describe('OrgProjectDetail via OrgProjects', () => {
  function openDetail(api: Partial<OrganisationApi>, p: PlannerProject, tasks: PersonalTask[] = []) {
    TestBed.configureTestingModule({ providers: [{ provide: OrganisationApi, useValue: { projects: () => of([p]), project: () => of(p), ...api } }] });
    const fixture = TestBed.createComponent(OrgProjects);
    fixture.componentRef.setInput('tasks', tasks);
    fixture.detectChanges();
    (fixture.nativeElement.querySelector(`[data-project="${p.id}"] .ppc__open`) as HTMLButtonElement).click();
    fixture.detectChanges();
    return { fixture, el: fixture.nativeElement as HTMLElement };
  }

  it('checks off a milestone right away and counts progress from milestones', () => {
    const saves: unknown[] = [];
    const { fixture, el } = openDetail({
      milestones: () => of([milestone(1, { done: true }), milestone(2)]),
      saveMilestone: (data, id) => (saves.push({ data, id }), of(milestone(id!, { done: !!data.done, version: 2 }))),
    }, project(1));
    expect(el.querySelector('.pd [role=progressbar]')!.getAttribute('aria-valuetext')).toBe('1 von 2 Meilensteinen erledigt, 50 Prozent');
    (el.querySelectorAll<HTMLButtonElement>('.ms__check')[1]).click();
    fixture.detectChanges();
    expect(saves).toEqual([{ data: { done: true, version: 1 }, id: 2 }]);
    expect(el.querySelector('.pd [role=progressbar]')!.getAttribute('aria-valuetext')).toBe('2 von 2 Meilensteinen erledigt, 100 Prozent');
  });

  it('rolls a milestone back when saving fails and shows the server message', () => {
    const { fixture, el } = openDetail({
      milestones: () => of([milestone(1)]),
      saveMilestone: () => throwError(() => ({ status: 400, error: { project_id: ['Das Projekt ist archiviert. Stell es zuerst wieder her.'] } })),
    }, project(1));
    el.querySelector<HTMLButtonElement>('.ms__check')!.click();
    fixture.detectChanges();
    expect(el.querySelector('.ms__check')!.getAttribute('aria-checked')).toBe('false');
    expect(el.textContent).toContain('Das Projekt ist archiviert');
  });

  it('saves the title with the version and reloads on a conflict (409)', () => {
    const patches: unknown[] = [];
    let reloads = 0;
    const { fixture, el } = openDetail({
      milestones: () => of([]),
      updateProject: (_id, data) => (patches.push(data), throwError(() => ({ status: 409, error: { current_version: 3 } }))),
      project: () => (reloads++, of(project(1, { title: 'Neuer Stand', version: 3 }))),
    }, project(1, { title: 'Alt' }));
    const title = el.querySelector('#pd-title') as HTMLInputElement;
    title.value = 'Mein Titel';
    title.dispatchEvent(new Event('input'));
    title.dispatchEvent(new Event('blur'));
    fixture.detectChanges();
    expect(patches).toEqual([{ title: 'Mein Titel', version: 1 }]);
    expect(reloads).toBeGreaterThan(0);
    expect(el.textContent).toContain('Inzwischen woanders geändert');
    expect(title.value).toBe('Neuer Stand');
  });

  it('archived projects are read only: no add forms, disabled checks, restore offered', () => {
    const { el } = openDetail({ milestones: () => of([milestone(1)]), archivedProjects: () => of([]) }, project(1, { archived_at: '2026-12-01T00:00:00Z' }));
    // archivierte stehen nicht in projects(); hier direkt geöffnet über die Liste der Seite
    expect(el.querySelector('.pd__banner')?.textContent).toContain('Archiviert – nur lesbar');
    expect(el.querySelector('#pd-new-ms')).toBeNull();
    expect(el.querySelector('#pd-new-task')).toBeNull();
    expect(el.querySelector<HTMLButtonElement>('.ms__check')!.disabled).toBe(true);
    expect((el.querySelector('#pd-title') as HTMLInputElement).readOnly).toBe(true);
  });

  it('lists the project tasks, adds a new one with project_id and emits it', () => {
    const tasks = [
      { id: 1, title: 'Kartons', status: 'OPEN', priority: 'MEDIUM', due_date: null, project_id: 1, parent_id: null, archived_at: null },
      { id: 2, title: 'Fremd', status: 'OPEN', priority: 'MEDIUM', due_date: null, project_id: 9, parent_id: null, archived_at: null },
    ] as PersonalTask[];
    const sent: unknown[] = [];
    const { fixture, el } = openDetail({
      milestones: () => of([]),
      saveTask: (data) => (sent.push(data), of({ ...tasks[0], id: 3, title: String(data.title) })),
    }, project(1), tasks);
    const emitted: unknown[] = [];
    fixture.componentInstance.tasksChanged.subscribe((c) => emitted.push(c));
    expect([...el.querySelectorAll('.pd__task')].map((t) => t.textContent)).toEqual([expect.stringContaining('Kartons')]);
    const input = el.querySelector('#pd-new-task') as HTMLInputElement;
    input.value = 'Ummelden';
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    (input.closest('form') as HTMLFormElement).requestSubmit();
    fixture.detectChanges();
    expect(sent).toEqual([{ title: 'Ummelden', project_id: 1, priority: 'MEDIUM', status: 'OPEN' }]);
    expect(emitted).toHaveLength(1);
  });

  it('queues changes made while a save is running and sends them with the new version', () => {
    const first = new Subject<PlannerProject>();
    const calls: unknown[] = [];
    const { fixture, el } = openDetail({
      milestones: () => of([]),
      updateProject: (_id, data) => {
        calls.push(data);
        return calls.length === 1 ? first : of(project(1, { title: 'Neu', description: 'Text', version: 3 }));
      },
    }, project(1, { title: 'Alt' }));
    const title = el.querySelector('#pd-title') as HTMLInputElement;
    title.value = 'Neu';
    title.dispatchEvent(new Event('input'));
    title.dispatchEvent(new Event('blur'));
    const desc = el.querySelector('#pd-desc') as HTMLTextAreaElement;
    desc.value = 'Text';
    desc.dispatchEvent(new Event('input'));
    desc.dispatchEvent(new Event('blur'));
    (el.querySelector('.pd__swatch[data-color="green"]') as HTMLButtonElement).click();
    expect(calls).toEqual([{ title: 'Neu', version: 1 }]); // nur eine Anfrage gleichzeitig
    first.next(project(1, { title: 'Neu', version: 2 }));
    first.complete();
    fixture.detectChanges();
    expect(calls[1]).toEqual({ description: 'Text', color: 'green', version: 2 });
  });
  it('a change right after a save answer uses the saved version, even before the view has caught up', () => {
    // Antwort kommt sofort (Demo); ohne neues Rendern dazwischen hätte die zweite Änderung noch Version 1 → 409
    const calls: { version?: number }[] = [];
    const { el } = openDetail({
      milestones: () => of([]),
      updateProject: (_id, data) => (calls.push(data), of(project(1, { title: 'Neu', version: calls.length + 1 }))),
    }, project(1, { title: 'Alt' }));
    const title = el.querySelector('#pd-title') as HTMLInputElement;
    title.value = 'Neu';
    title.dispatchEvent(new Event('input'));
    title.dispatchEvent(new Event('blur'));
    const desc = el.querySelector('#pd-desc') as HTMLTextAreaElement;
    desc.value = 'Text';
    desc.dispatchEvent(new Event('input'));
    desc.dispatchEvent(new Event('blur'));
    expect(calls.map((c) => c.version)).toEqual([1, 2]);
  });
  // ---------- Ziele und Fortschritt (Planner Phase 08, Ausbau 14.12.2026) ----------

  function openFrom(api: Partial<OrganisationApi>, list: PlannerProject[], id: number) {
    TestBed.configureTestingModule({
      providers: [{ provide: OrganisationApi, useValue: { projects: () => of(list), project: (x: number) => of(list.find((p) => p.id === x)!), milestones: () => of([]), ...api } }],
    });
    localStorage.setItem('4io-org-projekte-ansicht', 'all');
    const fixture = TestBed.createComponent(OrgProjects);
    fixture.componentRef.setInput('tasks', []);
    fixture.detectChanges();
    (fixture.nativeElement.querySelector(`[data-project="${id}"] .ppc__open`) as HTMLButtonElement).click();
    fixture.detectChanges();
    return { fixture, el: fixture.nativeElement as HTMLElement };
  }
  const blurWith = (el: HTMLElement, selector: string, value: string) => {
    const input = el.querySelector(selector) as HTMLInputElement | HTMLTextAreaElement;
    input.value = value;
    input.dispatchEvent(new Event('input'));
    input.dispatchEvent(new Event('blur'));
  };

  it('goal: motivation and success criteria are saved; its projects are listed and open', () => {
    const goal = project(2, { kind: 'GOAL', title: 'Halbmarathon', motivation: '', success_criteria: '' });
    const child = project(3, { title: 'Trainingsplan', goal_id: 2, goal_title: 'Halbmarathon' });
    const calls: unknown[] = [];
    const { fixture, el } = openFrom({ updateProject: (_id, data) => (calls.push(data), of({ ...goal, ...data, version: 2 } as PlannerProject)) }, [goal, child], 2);
    blurWith(el, '#pd-motivation', 'Gesünder leben');
    fixture.detectChanges();
    blurWith(el, '#pd-criteria', '21,1 km unter 2:15 h');
    fixture.detectChanges();
    expect(calls).toEqual([{ motivation: 'Gesünder leben', version: 1 }, { success_criteria: '21,1 km unter 2:15 h', version: 2 }]);
    const linked = [...el.querySelectorAll('[aria-labelledby="pd-goal-projects-h"] .pd__note')];
    expect(linked.map((b) => b.textContent)).toEqual([expect.stringContaining('Trainingsplan')]);
    (linked[0] as HTMLButtonElement).click();
    fixture.detectChanges();
    expect((el.querySelector('#pd-title') as HTMLInputElement).value).toBe('Trainingsplan');
  });

  it('measurable value: German numbers are saved, nonsense is refused at the field, progress shows the way to the target', () => {
    const goal = project(2, { kind: 'GOAL', title: 'Notgroschen', progress_mode: 'METRIC', metric_unit: '€', metric_start: 0, metric_target: 6000, metric_current: 1500 });
    const calls: unknown[] = [];
    const { fixture, el } = openFrom({ updateProject: (_id, data) => (calls.push(data), of({ ...goal, ...data, version: 2 } as PlannerProject)) }, [goal], 2);
    expect(el.querySelector('.pd [role=progressbar]')!.getAttribute('aria-valuetext')).toBe('1.500 von 6.000 € erreicht, 25 Prozent');
    blurWith(el, '#pd-metric-metric_current', 'viel');
    fixture.detectChanges();
    expect(el.textContent).toContain('Bitte eine Zahl eintragen');
    expect(calls).toEqual([]);
    blurWith(el, '#pd-metric-metric_current', '3.000,50');
    fixture.detectChanges();
    expect(calls).toEqual([{ metric_current: 3000.5, version: 1 }]);
  });

  it('progress without criteria shows what is missing instead of a number; manual values are marked', () => {
    const empty = project(1, { kind: 'GOAL', progress_mode: 'METRIC' });
    const first = openFrom({}, [empty], 1);
    const bar = first.el.querySelector('.pd [role=progressbar]')!;
    expect(bar.getAttribute('aria-valuenow')).toBeNull();
    expect(first.el.querySelector('.pd__head')!.textContent).toContain('Noch nicht messbar');
    TestBed.resetTestingModule();
    const estimated = project(1, { kind: 'GOAL', progress_mode: 'MANUAL', manual_progress: 40, manual_progress_at: '2026-12-01T10:00:00Z' });
    const second = openFrom({}, [estimated], 1);
    expect(second.el.querySelector('.pd__manual')!.textContent).toContain('Selbst eingeschätzt am 1. Dez. 2026 – nicht berechnet');
    expect(second.el.querySelector('.pd [role=progressbar]')!.getAttribute('aria-valuetext')).toBe('Selbst eingeschätzt: 40 Prozent');
  });

  it('weighted milestones show their weight; a planned project starts with „Beginnen“ and can serve a goal', () => {
    const goal = project(2, { kind: 'GOAL', title: 'Fit werden' });
    const planned = project(1, { status: 'PLANNED', progress_mode: 'WEIGHTED' });
    const calls: unknown[] = [];
    const { fixture, el } = openFrom({
      milestones: () => of([milestone(1, { done: true, weight: 1 }), milestone(2, { weight: 3 })]),
      updateProject: (_id, data) => (calls.push(data), of({ ...planned, ...data, version: 2 } as PlannerProject)),
    }, [planned, goal], 1);
    expect([...el.querySelectorAll('.ms__weight')].map((w) => w.textContent?.trim())).toEqual(['×1', '×3']);
    expect(el.querySelector('.pd [role=progressbar]')!.getAttribute('aria-valuetext')).toBe('1 von 4 Gewichtspunkten erledigt, 25 Prozent');
    const primary = el.querySelector('.pd__primary') as HTMLButtonElement;
    expect(primary.textContent).toContain('Beginnen');
    primary.click();
    fixture.detectChanges();
    expect(calls[0]).toEqual({ status: 'ACTIVE', version: 1 });
  });
});
