import type { PlanItem, PlanOverview, PlanTask } from './plan-api.service';
import { dayLabel, planDays, taskGroups, taskRow, weekStart } from './plan-logic';
import { taskKey } from './task-ticks';

const TODAY = '2026-10-14'; // Mittwoch
const MONDAY = '2026-10-12';
const none = new Set<string>();
const task = (over: Partial<PlanTask> = {}): PlanTask => ({ domain: 'organisation', id: 1, title: 'A', context: '', due_date: TODAY, due_time: null, can_complete: true, ...over });
const item = (over: Partial<PlanItem> = {}): PlanItem => ({ domain: 'organisation', kind: 'event', id: 1, title: 'T', context: '', date: TODAY, end_date: null, time: null, ...over });
const data = (over: Partial<PlanOverview> = {}): PlanOverview => ({ items: [], tasks: [], trips: [], truncated: false, failed: [], ...over });

describe('Plan', () => {
  it('starts every week on Monday and survives nonsense in the address', () => {
    expect(weekStart(null, TODAY)).toBe(MONDAY);
    expect(weekStart('2026-10-25', TODAY)).toBe('2026-10-19');
    for (const bad of ['x', '2026-13-40', '99999-01-01']) expect(weekStart(bad, TODAY)).toBe(MONDAY);
  });

  it('names today and tomorrow, otherwise the weekday', () => {
    expect([TODAY, '2026-10-15', '2026-10-16'].map((d) => dayLabel(d, TODAY))).toEqual(['Heute, 14. Okt.', 'Morgen, 15. Okt.', 'Freitag, 16. Oktober']);
  });

  it('orders a day: whole day, by time, then tasks without time', () => {
    const tasks = [task({ title: 'offen' }), task({ id: 2, title: 'um acht', due_time: '08:00' })];
    const days = planDays(data({ items: [item({ title: 'um zehn', time: '10:00' }), item({ id: 2, title: 'ganztags' })] }), tasks, none, MONDAY, TODAY, '');
    expect(days).toHaveLength(7);
    expect(days[2].rows.map((r) => r.title)).toEqual(['ganztags', 'um acht', 'um zehn', 'offen']);
  });

  it('repeats a long event on each of its days, the time only on the first', () => {
    const days = planDays(data({ items: [item({ time: '22:00', end_date: '2026-10-16' })] }), [], none, MONDAY, TODAY, '');
    expect(days.map((d) => d.rows.map((r) => r.time))).toEqual([[], [], ['22:00'], [''], [''], [], []]);
    expect(days[4].rows[0].meta).toContain('letzter Tag');
  });

  it('locks what the area would refuse', () => {
    expect(taskRow(task({ domain: 'reisen', trip_id: 3, can_complete: false }), false, TODAY, '', false)).toMatchObject({ locked: 'nur ansehen', meta: 'Reisen · nur ansehen' });
    const weekly = (due_date: string) => taskRow(task({ domain: 'haushalt', due_date, recurrence_days: 7 }), false, TODAY, '', false).locked;
    expect(weekly('2026-10-16')).toBe('');
    expect(weekly('2026-10-20')).toContain('fällig');
  });

  it('groups open tasks by urgency and leaves out empty groups', () => {
    const groups = taskGroups([task({ due_date: null }), task({ due_date: '2026-10-18' }), task({ due_date: '2026-10-19' }), task({ due_date: '2026-10-01' })], none, TODAY, '');
    expect(groups.map((g) => g.key)).toEqual(['late', 'week', 'later', 'undated']);
  });

  it('keeps the ticked date of a routine apart from its next one', () => {
    expect(taskKey(task({ due_date: '2026-10-14' }))).not.toBe(taskKey(task({ due_date: '2026-10-21' })));
  });

  it('links to the source, in the demo as well', () => {
    const row = planDays(data({ items: [item({ domain: 'haushalt', kind: 'deadline', id: 'contract:4', source_type: 'CONTRACT', source_id: 4 })] }), [], none, MONDAY, TODAY, '/demo')[2].rows[0];
    expect([row.path, row.query]).toEqual(['/demo/haushalt', { bereich: 'vertraege', entry: 4 }]);
  });
});
