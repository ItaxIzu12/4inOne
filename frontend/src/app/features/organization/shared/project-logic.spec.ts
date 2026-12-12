import type { Milestone, PersonalTask, PlannerDeadline, PlannerProject } from '../data/organization-api.service';
import {
  PROJECT_TRANSITIONS, assignableTasks, deadlineEvent, deadlineLabel, deadlineText, projectSources, filterProjects, isLate, moveId, progressFrom, progressOf, projectTasks,
  serverMessage, statusActionLabel, targetText, viewCounts,
} from './project-logic';

function project(id: number, over: Partial<PlannerProject> = {}): PlannerProject {
  return {
    id, kind: 'PROJECT', title: `Projekt ${id}`, description: '', status: 'ACTIVE', start_date: null, target_date: null, completed_at: null,
    color: 'violet', position: id, archived_at: null, version: 1, created_at: '', updated_at: '',
    progress: { milestone_count: 0, milestones_done: 0, task_count: 0, tasks_done: 0, progress: null }, ...over,
  };
}
function task(id: number, over: Partial<PersonalTask> = {}): PersonalTask {
  return { id, title: `Aufgabe ${id}`, status: 'OPEN', priority: 'MEDIUM', due_date: null, project_id: null, parent_id: null, archived_at: null, ...over } as PersonalTask;
}
const ms = (done: boolean) => ({ done }) as Pick<Milestone, 'done'>;

describe('project-logic (Planner Phase 08)', () => {
  it('filters views: active = laufend, done = fertig, kinds, search; laufende vor pausierten vor fertigen', () => {
    const list = [
      project(1, { status: 'COMPLETED' }),
      project(2, { kind: 'GOAL', title: 'Halbmarathon' }),
      project(3, { status: 'PAUSED', description: 'Umzug' }),
      project(4, { title: 'Umzug vorbereiten' }),
      project(5, { status: 'CANCELLED' }),
    ];
    expect(filterProjects(list, 'active', '').map((p) => p.id)).toEqual([2, 4, 3]);
    expect(filterProjects(list, 'all', '').map((p) => p.id)).toEqual([2, 4, 3, 1, 5]);
    expect(filterProjects(list, 'done', '').map((p) => p.id)).toEqual([1, 5]);
    expect(filterProjects(list, 'GOAL', '').map((p) => p.id)).toEqual([2]);
    expect(filterProjects(list, 'all', 'UMZUG').map((p) => p.id)).toEqual([4, 3]);
    expect(viewCounts(list)).toEqual({ active: 3, all: 5, PROJECT: 4, GOAL: 1, done: 2 });
  });

  it('progress: milestones first, else main tasks without archived and subtasks; null without anything', () => {
    expect(progressFrom([ms(true), ms(false), ms(false)], [task(1, { status: 'DONE' })])).toEqual({ done: 1, total: 3, unit: 'Meilensteinen', percent: 33 });
    expect(progressFrom([], [task(1, { status: 'DONE' }), task(2), task(3, { parent_id: 1, status: 'DONE' }), task(4, { archived_at: 'x' })]))
      .toEqual({ done: 1, total: 2, unit: 'Aufgaben', percent: 50 });
    expect(progressFrom([], []).percent).toBeNull();
    expect(progressOf(project(1, { progress: { milestone_count: 4, milestones_done: 1, task_count: 9, tasks_done: 9, progress: 25 } })))
      .toEqual({ done: 1, total: 4, unit: 'Meilensteinen', percent: 25 });
  });

  it('deadline words and overdue only while running', () => {
    const today = '2026-12-11';
    expect(deadlineText({ status: 'ACTIVE', target_date: '2026-12-11' }, today)).toBe('heute');
    expect(deadlineText({ status: 'ACTIVE', target_date: '2026-12-12' }, today)).toBe('morgen');
    expect(deadlineText({ status: 'ACTIVE', target_date: '2026-12-31' }, today)).toBe('noch 20 Tage');
    expect(deadlineText({ status: 'PAUSED', target_date: '2026-12-10' }, today)).toBe('1 Tag überfällig');
    expect(deadlineText({ status: 'ACTIVE', target_date: '2026-12-01' }, today)).toBe('10 Tage überfällig');
    expect(deadlineText({ status: 'COMPLETED', target_date: '2026-12-01' }, today)).toBe('');
    expect(deadlineText({ status: 'ACTIVE', target_date: null }, today)).toBe('');
    // Jahreswechsel und Zeitumstellung zählen ganze Tage
    expect(deadlineText({ status: 'ACTIVE', target_date: '2027-03-29' }, '2027-03-27')).toBe('noch 2 Tage');
    expect(isLate({ status: 'ACTIVE', target_date: '2026-12-10' }, today)).toBe(true);
    expect(isLate({ status: 'CANCELLED', target_date: '2026-12-10' }, today)).toBe(false);
    expect(targetText('2026-12-29')).toBe('29. Dez. 2026');
    expect(targetText(null)).toBe('');
  });

  it('status changes mirror the server and are worded from the current state', () => {
    expect(PROJECT_TRANSITIONS.CANCELLED).toEqual(['ACTIVE']);
    expect(PROJECT_TRANSITIONS.ACTIVE).toContain('COMPLETED');
    expect(statusActionLabel('PAUSED', 'ACTIVE')).toBe('Fortsetzen');
    expect(statusActionLabel('COMPLETED', 'ACTIVE')).toBe('Wieder aufnehmen');
    expect(statusActionLabel('ACTIVE', 'PAUSED')).toBe('Pausieren');
  });

  it('project tasks: open before done, by due date then priority; assignable = open, without project', () => {
    const tasks = [
      task(1, { project_id: 7, status: 'DONE' }),
      task(2, { project_id: 7, due_date: '2026-12-20' }),
      task(3, { project_id: 7, due_date: '2026-12-15', priority: 'LOW' }),
      task(4, { project_id: 7, due_date: '2026-12-15', priority: 'HIGH' }),
      task(5, { project_id: 7, parent_id: 2 }),
      task(6),
      task(7, { title: 'Steuer', status: 'DONE' }),
      task(8, { title: 'Steuerberater anrufen' }),
    ];
    expect(projectTasks(tasks, 7).map((t) => t.id)).toEqual([4, 3, 2, 1]);
    expect(assignableTasks(tasks, '').map((t) => t.id)).toEqual([6, 8]);
    expect(assignableTasks(tasks, 'steuer').map((t) => t.id)).toEqual([8]);
  });

  it('moves ids one step and stays put at the edges', () => {
    expect(moveId([1, 2, 3], 3, -1)).toEqual([1, 3, 2]);
    expect(moveId([1, 2, 3], 1, -1)).toEqual([1, 2, 3]);
    expect(moveId([1, 2, 3], 3, 1)).toEqual([1, 2, 3]);
    expect(moveId([1, 2, 3], 9, 1)).toEqual([1, 2, 3]);
  });

  it('server messages: field error, detail, offline, fallback', () => {
    expect(serverMessage({ status: 400, error: { target_date: ['Das Zieldatum liegt vor dem Start.'] } }, 'x')).toBe('Das Zieldatum liegt vor dem Start.');
    expect(serverMessage({ status: 400, error: { detail: 'Archiviert.' } }, 'x')).toBe('Archiviert.');
    expect(serverMessage({ status: 0 }, 'x')).toContain('Keine Verbindung');
    expect(serverMessage({ status: 500, error: '<html>' }, 'Fallback')).toBe('Fallback');
  });
});

describe('Planner Phase 09: Fristen und Quellen', () => {
  const due = (over: Partial<PlannerDeadline> = {}): PlannerDeadline => ({
    key: 'p1', kind: 'PROJECT_TARGET', date: '2027-01-20', title: 'Umzug', milestone_id: null, project_id: 1, project_title: 'Umzug',
    project_kind: 'PROJECT', project_color: 'green', ...over,
  });

  it('turns a deadline into a read-only all-day calendar entry with its own id range', () => {
    const target = deadlineEvent(due())!;
    expect(target).toMatchObject({ id: -800_001, title: 'Umzug', all_day: true, can_edit: false, calendar_name: 'Zieldatum · Projekt', calendar_color: 'green' });
    expect(target.deadline).toEqual({ kind: 'PROJECT_TARGET', project_id: 1, milestone_id: null });
    expect(new Date(target.starts_at).getDate()).toBe(20);
    const step = deadlineEvent(due({ key: 'm7', kind: 'MILESTONE', milestone_id: 7, title: 'Kartons packen' }))!;
    expect(step.id).toBe(-900_007);
    expect(step.calendar_name).toBe('Meilenstein · Umzug');
    expect(deadlineLabel(due({ project_kind: 'GOAL' }))).toBe('Zieldatum · Ziel');
    expect(deadlineEvent(due({ date: 'kaputt' }))).toBeNull();
    expect(deadlineEvent({ id: 5, title: 'Termin', date: '2027-01-20' } as unknown as PlannerDeadline)).toBeNull();
  });

  it('shows only trips and savings goals as sources of a project', () => {
    const o = (type: 'TRIP' | 'SAVINGS_GOAL' | 'TASK' | 'NOTE', id: number) => ({ type, id, title: `${type} ${id}`, subtitle: '', domain: 'reisen' as const });
    expect(projectSources([o('TASK', 1), o('TRIP', 2), o('NOTE', 3), o('SAVINGS_GOAL', 4)]).map((x) => x.id)).toEqual([2, 4]);
    expect(projectSources(undefined)).toEqual([]);
  });
});
