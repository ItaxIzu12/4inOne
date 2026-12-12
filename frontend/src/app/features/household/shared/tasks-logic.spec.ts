import { TaskDto } from '../data/household-api.service';
import { dueLabel, durationLabel, filterTasks, initials, NO_FILTERS, notYetCompletable, room } from './tasks-logic';

const today = new Date(2026, 9, 4); // Sonntag, 4. Oktober 2026
const t = (id: number, over: Partial<TaskDto> = {}): TaskDto =>
  ({
    id, title: `T${id}`, description: '', status: 'open', assigned_to: null, assigned_to_name: null, due_date: null,
    due_time: null, recurrence: null, recurrence_days: null, recurrence_months: null, effort: 1, room: '',
    duration_minutes: null, priority: 'mittel', rotate: false, rotation_member_ids: [], is_done: false,
    is_overdue: false, last_done_at: null, last_done_by_name: null, ...over,
  }) as TaskDto;

describe('Aufgaben-Reiter: Anzeigeregeln', () => {
  it('labels due dates the way the design does', () => {
    expect(dueLabel(t(1, { due_date: '2026-10-03' }), today)).toEqual({ text: 'Gestern', tone: 'late' });
    expect(dueLabel(t(1, { due_date: '2026-09-30' }), today)).toEqual({ text: '30. September', tone: 'late' });
    expect(dueLabel(t(1, { due_date: '2026-10-04' }), today)).toEqual({ text: 'Heute', tone: 'today' });
    expect(dueLabel(t(1, { due_date: '2026-10-08' }), today).text).toBe('Do, 8. Okt.');
    expect(dueLabel(t(1, { due_date: '2026-11-20' }), today).text).toBe('20. November');
  });

  it('formats durations, initials and rooms', () => {
    expect(durationLabel(5)).toBe('5 Min.');
    expect(durationLabel(90)).toBe('1 Std. 30 Min.');
    expect(durationLabel(null)).toBe('');
    expect(initials('Jonas Schneider')).toBe('JS');
    expect(initials('Anna')).toBe('AN');
    expect(room({ room: 'kueche' })).toMatchObject({ key: 'kueche', label: 'Küche', icon: 'utensils' });
    expect(room({ room: '' })).toBeNull();
    // Haushalt V2: der Stammdaten-Raum zählt (Name nach Umbenennen, eigenes Symbol, eigener Schlüssel)
    expect(room({ room: 'kueche', room_id: 4, room_name: 'Wohnküche', room_icon: 'utensils' })).toMatchObject({ key: 'id:4', label: 'Wohnküche', icon: 'utensils', order: 0 });
    expect(room({ room: '', room_id: 12, room_name: 'Hobbykeller', room_icon: 'unbekannt' })).toMatchObject({ key: 'id:12', label: 'Hobbykeller', icon: 'household' });
  });

  it('filters by room, person, priority and due status together', () => {
    const tasks = [
      t(1, { room: 'kueche', assigned_to: 7, priority: 'hoch', due_date: '2026-10-04' }),
      t(2, { room: 'bad', assigned_to: null, priority: 'niedrig', due_date: '2026-10-02' }),
      t(3, { room: '', assigned_to: 7, priority: 'hoch' }),
    ];
    const ids = (f: Partial<typeof NO_FILTERS>) => filterTasks(tasks, { ...NO_FILTERS, ...f }, today).map((x) => x.id);
    expect(ids({})).toEqual([1, 2, 3]);
    expect(ids({ room: 'kueche' })).toEqual([1]);
    expect(ids({ room: 'none' })).toEqual([3]);
    expect(ids({ room: 'none' })).toEqual([3]);
    expect(ids({ person: '7' })).toEqual([1, 3]);
    expect(ids({ person: 'none' })).toEqual([2]);
    expect(ids({ priority: 'hoch', status: 'today' })).toEqual([1]);
    expect(ids({ status: 'overdue' })).toEqual([2]);
  });
});

describe('vorzeitig abhaken (H1)', () => {
  const today = new Date(2026, 2, 10); // 10.03.2026
  const t = (due_date: string | null, extra: Partial<{ recurrence: 'daily' | 'weekly' | 'monthly' | 'yearly' | null; recurrence_days: number | null; recurrence_months: number | null }> = {}) => ({
    due_date, recurrence: null, recurrence_days: null, recurrence_months: null, ...extra,
  });
  it('einmalige Aufgaben jederzeit', () => {
    expect(notYetCompletable(t('2026-04-01'), today)).toBe(false);
  });
  it('Routinen bis zu zwei Tage vorher, tägliche nur am Tag selbst', () => {
    expect(notYetCompletable(t('2026-03-12', { recurrence: 'weekly' }), today)).toBe(false);
    expect(notYetCompletable(t('2026-03-13', { recurrence: 'weekly' }), today)).toBe(true);
    expect(notYetCompletable(t('2026-03-11', { recurrence: 'daily' }), today)).toBe(true);
    expect(notYetCompletable(t('2026-03-10', { recurrence: 'daily' }), today)).toBe(false);
    expect(notYetCompletable(t('2026-03-11', { recurrence_days: 2 }), today)).toBe(false);
    expect(notYetCompletable(t('2026-03-12', { recurrence_days: 2 }), today)).toBe(true);
  });
});
