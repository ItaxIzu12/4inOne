import { TestBed } from '@angular/core/testing';
import { of, throwError } from 'rxjs';
import { OrganisationApi, PlannerProject } from '../data/organization-api.service';
import { OrgProjects, filterProjects, targetText } from './org-projects';

function project(id: number, over: Partial<PlannerProject> = {}): PlannerProject {
  return {
    id, kind: 'PROJECT', title: `Projekt ${id}`, description: '', status: 'ACTIVE', start_date: null, target_date: null, completed_at: null,
    color: 'violet', position: id, archived_at: null, version: 1, created_at: '', updated_at: '',
    progress: { milestone_count: 0, milestones_done: 0, task_count: 0, tasks_done: 0, progress: null }, ...over,
  };
}

describe('org-projects logic', () => {
  it('filters by kind and text, sorts active before paused before finished', () => {
    const list = [
      project(1, { status: 'COMPLETED' }),
      project(2, { kind: 'GOAL', title: 'Halbmarathon' }),
      project(3, { status: 'PAUSED', description: 'Umzug' }),
      project(4, { title: 'Umzug vorbereiten' }),
    ];
    expect(filterProjects(list, 'all', '').map((p) => p.id)).toEqual([2, 4, 3, 1]);
    expect(filterProjects(list, 'GOAL', '').map((p) => p.id)).toEqual([2]);
    expect(filterProjects(list, 'all', 'umzug').map((p) => p.id)).toEqual([4, 3]);
    expect(targetText('2026-12-29')).toBe('29. Dez. 2026');
    expect(targetText(null)).toBe('');
  });
});

describe('OrgProjects', () => {
  function create(api: Partial<OrganisationApi>) {
    TestBed.configureTestingModule({ providers: [{ provide: OrganisationApi, useValue: api }] });
    const fixture = TestBed.createComponent(OrgProjects);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  it('shows progress from milestones (else tasks) and overdue targets', () => {
    const el = create({
      projects: () => of([
        project(1, { title: 'Umzug', target_date: '2000-01-01', progress: { milestone_count: 5, milestones_done: 2, task_count: 8, tasks_done: 7, progress: 40 } }),
        project(2, { title: 'Steuer', progress: { milestone_count: 0, milestones_done: 0, task_count: 4, tasks_done: 3, progress: 75 } }),
      ]),
    });
    const bars = el.querySelectorAll('[role="progressbar"]');
    expect(bars[0].getAttribute('aria-valuetext')).toBe('2 von 5 Meilensteinen erledigt, 40 Prozent');
    expect(bars[1].getAttribute('aria-valuetext')).toBe('3 von 4 Aufgaben erledigt, 75 Prozent');
    expect(el.textContent).toContain('Überfällig');
    expect(el.querySelector('app-planner-project-card button')).toBeNull();
  });

  it('shows the empty state and the error state with retry', () => {
    expect(create({ projects: () => of([]) }).textContent).toContain('Noch keine Projekte oder Ziele');
    TestBed.resetTestingModule();
    let calls = 0;
    const el = create({ projects: () => (calls++ ? of([]) : throwError(() => ({ status: 500 }))) });
    expect(el.querySelector('[role="alert"]')!.textContent).toContain('Projekte konnten nicht geladen werden.');
    (el.querySelector('[role="alert"] button') as HTMLButtonElement).click();
    expect(calls).toBe(2);
  });
});
