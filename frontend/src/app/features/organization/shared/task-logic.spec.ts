import { PersonalTask } from '../data/organization-api.service';
import {
  applyTaskFilter, canMove, captureDefaults, groupByUrgency, groupForScope, isActive, parseCapture, quickDue, sortTasks, statusChoices, tasksInScope, timeHint,
  toggledStatus, undoItems,
} from './task-logic';

const TODAY = '2026-12-10';
const task = (id: number, extra: Partial<PersonalTask> = {}): PersonalTask =>
  ({
    id, title: `Aufgabe ${id}`, description: '', due_date: null, due_time: null, priority: 'MEDIUM', status: 'OPEN', project: '',
    repeat: null, project_id: null, list_id: null, parent_id: null, tag_ids: [], position: 0, archived_at: null, completed_at: null,
    estimated_minutes: null, category: '', ...extra,
  }) as PersonalTask;

describe('task-logic: Statusmodell', () => {
  it('erlaubt nur definierte Übergänge', () => {
    expect(canMove('OPEN', 'IN_PROGRESS')).toBe(true);
    expect(canMove('DONE', 'IN_PROGRESS')).toBe(false);
    expect(canMove('DONE', 'REOPENED')).toBe(true);
    expect(canMove('ARCHIVED', 'OPEN')).toBe(false);
  });
  it('bietet im Formular den aktuellen Status und seine Ziele ohne Archiviert', () => {
    expect(statusChoices('DONE').map((c) => c.value)).toEqual(['DONE', 'REOPENED']);
    expect(statusChoices('OPEN').map((c) => c.value)).toEqual(['OPEN', 'IN_PROGRESS', 'DONE']);
  });
  it('öffnet Erledigtes als „Wiedereröffnet“ und zählt archivierte nicht als aktiv', () => {
    expect(toggledStatus(task(1, { status: 'DONE' }))).toBe('REOPENED');
    expect(toggledStatus(task(1))).toBe('DONE');
    expect(isActive(task(1, { status: 'REOPENED' }))).toBe(true);
    expect(isActive(task(1, { archived_at: '2026-12-01T10:00:00Z' }))).toBe(false);
  });
});

describe('task-logic: Ansichten', () => {
  const rows = [
    task(1, { due_date: '2026-12-08' }),
    task(2, { due_date: TODAY, list_id: 5 }),
    task(3, { due_date: '2026-12-12', project_id: 9 }),
    task(4),
    task(5, { status: 'DONE', completed_at: `${TODAY}T08:00:00Z` }),
    task(6, { archived_at: '2026-12-01T10:00:00Z', status: 'ARCHIVED' }),
    task(7, { parent_id: 2, due_date: TODAY }),
  ];
  const ids = (key: Parameters<typeof tasksInScope>[1]) => tasksInScope(rows, key, TODAY).map((t) => t.id);
  it('teilt Aufgaben auf Inbox, Heute, Anstehend, Überfällig, Alle, Erledigt, Archiv und Listen auf', () => {
    expect(ids({ kind: 'view', key: 'inbox' })).toEqual([1, 4]);
    expect(ids({ kind: 'view', key: 'today' })).toEqual([1, 2]);
    expect(ids({ kind: 'view', key: 'upcoming' })).toEqual([3]);
    expect(ids({ kind: 'view', key: 'overdue' })).toEqual([1]);
    expect(ids({ kind: 'view', key: 'all' })).toEqual([1, 2, 3, 4]);
    expect(ids({ kind: 'view', key: 'done' })).toEqual([5]);
    expect(ids({ kind: 'view', key: 'archive' })).toEqual([6]);
    expect(ids({ kind: 'list', id: 5 })).toEqual([2]);
  });
  it('gruppiert „Heute“ mit Überfälligem zuerst', () => {
    const groups = groupForScope(tasksInScope(rows, { kind: 'view', key: 'today' }, TODAY).reverse(), { kind: 'view', key: 'today' }, TODAY);
    expect(groups.map((g) => [g.key, g.late, g.tasks.map((t) => t.id)])).toEqual([['late', true, [1]], ['today', false, [2]]]);
  });
  it('gibt neuen Aufgaben die Liste oder das Datum der Ansicht mit', () => {
    expect(captureDefaults({ kind: 'list', id: 5 }, TODAY)).toEqual({ list_id: 5 });
    expect(captureDefaults({ kind: 'view', key: 'today' }, TODAY)).toEqual({ due_date: TODAY });
    expect(captureDefaults({ kind: 'view', key: 'upcoming' }, TODAY)).toEqual({ due_date: '2026-12-11' });
    expect(captureDefaults({ kind: 'view', key: 'inbox' }, TODAY)).toEqual({});
  });
});

describe('task-logic: Filter und Sortierung', () => {
  const rows = [
    task(1, { title: 'Steuer', priority: 'LOW', due_date: '2026-12-12' }),
    task(2, { title: 'Arzt anrufen', priority: 'HIGH', tag_ids: [3] }),
    task(3, { title: 'Bericht', status: 'IN_PROGRESS', due_date: '2026-12-20', repeat: 'weekly', recurrence_days: 7 }),
  ];
  it('sucht in Titel und Schlagwörtern und kombiniert Chips', () => {
    const tags = [{ id: 3, name: 'telefonieren', color: 'blue' as const }];
    expect(applyTaskFilter(rows, { query: 'telefon', active: [] }, tags).map((t) => t.id)).toEqual([2]);
    expect(applyTaskFilter(rows, { query: '', active: ['no-date', 'high'] }, tags).map((t) => t.id)).toEqual([2]);
    expect(applyTaskFilter(rows, { query: '', active: ['recurring'] }, tags).map((t) => t.id)).toEqual([3]);
  });
  it('sortiert empfohlen: In Bearbeitung, dann Fälligkeit, dann Priorität', () => {
    expect(sortTasks(rows, 'smart').map((t) => t.id)).toEqual([3, 1, 2]);
    expect(sortTasks(rows, 'priority').map((t) => t.id)).toEqual([2, 3, 1]);
    expect(sortTasks(rows, 'title').map((t) => t.id)).toEqual([2, 3, 1]);
  });
});

describe('task-logic: Schnellerfassung, Zeit und Rückgängig', () => {
  it('erkennt Datum, Priorität, Schlagwort und Schätzung', () => {
    const r = parseCapture('Zahnarzt anrufen morgen !hoch #telefonieren ~1,5h', TODAY);
    expect(r).toMatchObject({ title: 'Zahnarzt anrufen', due_date: '2026-12-11', priority: 'HIGH', tags: ['telefonieren'], estimated_minutes: 90 });
  });
  it('lässt ein einzelnes Schlüsselwort als Titel stehen', () => {
    expect(parseCapture('morgen', TODAY)).toEqual({ title: 'morgen', tags: [], chips: [] });
  });
  it('trennt Schätzung und eingeplante Zeit', () => {
    expect(timeHint(task(1, { estimated_minutes: 60, planned: { count: 1, minutes: 30, next: null } }))).toBe('~1 Std. · 30 Min. eingeplant');
  });
  it('merkt sich für Rückgängig den Stand jeder Aufgabe', () => {
    const before = [task(1, { due_date: '2026-12-08' }), task(2)];
    expect(undoItems(before, { due_date: '2026-12-11' })).toEqual([
      { id: 1, changes: { due_date: '2026-12-08' } },
      { id: 2, changes: { due_date: null } },
    ]);
  });
  it('rechnet Kurzwahlen für Fälligkeit', () => {
    const now = new Date('2026-12-10T10:00:00'); // Donnerstag
    expect(quickDue('tomorrow', now)).toBe('2026-12-11');
    expect(quickDue('next-week', now)).toBe('2026-12-14');
    expect(quickDue('none', now)).toBeNull();
  });
});

describe('task-logic: „Alle“ nach Dringlichkeit (V3)', () => {
  it('ordnet jede Aufgabe genau einer Gruppe zu und lässt leere weg', () => {
    const groups = groupByUrgency([task(1, { due_date: '2026-12-09' }), task(2, { due_date: TODAY }), task(3), task(4)], TODAY);
    expect(groups.map((g) => [g.label, g.late, g.tasks.map((t) => t.id)])).toEqual([['Überfällig', true, [1]], ['Heute', false, [2]], ['Ohne Datum', false, [3, 4]]]);
  });
});
