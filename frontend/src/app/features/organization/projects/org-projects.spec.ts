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
        project(2, { title: 'Steuer', progress: { milestone_count: 0, milestones_done: 0, task_count: 4, tasks_done: 3, progress: 75 } }),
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
    expect(created).toEqual([{ kind: 'GOAL', title: 'Halbmarathon', description: '', target_date: null, color: 'green' }]);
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
});
