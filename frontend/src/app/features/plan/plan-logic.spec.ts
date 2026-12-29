import type { PlanItem, PlanOverview, PlanTask } from './plan-api.service';
import { weekDays } from '../organization/shared/calendar-logic';
import { addMonths, dayFrom, dayLabel, doneRow, filterPlan, oneOf, planDays, taskGroups, taskRow, weekNumber } from './plan-logic';
import { taskKey } from './task-ticks';

const TODAY = '2026-10-14'; // Mittwoch
const WEEK = weekDays(TODAY);
const none = new Set<string>();
const task = (over: Partial<PlanTask> = {}): PlanTask => ({ domain: 'organisation', id: 1, title: 'A', context: '', due_date: TODAY, due_time: null, can_complete: true, ...over });
const item = (over: Partial<PlanItem> = {}): PlanItem => ({ domain: 'organisation', kind: 'event', id: 1, title: 'T', context: '', date: TODAY, end_date: null, time: null, ...over });
const data = (over: Partial<PlanOverview> = {}): PlanOverview => ({ items: [], tasks: [], trips: [], truncated: false, failed: [], ...over });

describe('Plan', () => {
  it('survives nonsense in the address', () => {
    expect(dayFrom('2026-10-25', TODAY)).toBe('2026-10-25');
    for (const bad of [null, 'x', '2026-13-40', '2026-02-31', '99999-01-01']) expect(dayFrom(bad, TODAY)).toBe(TODAY);
    expect([oneOf('geteilt', ['alle', 'geteilt']), oneOf('quatsch', ['alle', 'geteilt'])]).toEqual(['geteilt', 'alle']);
  });

  it('turns months without skipping one, and numbers weeks by their Thursday', () => {
    expect([addMonths('2027-01-31', 1), addMonths('2026-12-15', 1), addMonths('2026-03-31', -1)]).toEqual(['2027-02-28', '2027-01-15', '2026-02-28']);
    expect([weekNumber('2026-10-12'), weekNumber('2026-10-11')]).toEqual([42, 42]); // Montag oder Sonntag als Wochenbeginn
  });

  it('names today and tomorrow, otherwise the weekday', () => {
    expect([TODAY, '2026-10-15', '2026-10-16'].map((d) => dayLabel(d, TODAY))).toEqual(['Heute, 14. Okt.', 'Morgen, 15. Okt.', 'Freitag, 16. Oktober']);
  });

  it('orders a day: whole day, by time, then tasks without time', () => {
    const tasks = [task({ title: 'offen' }), task({ id: 2, title: 'um acht', due_time: '08:00' })];
    const days = planDays(data({ items: [item({ title: 'um zehn', time: '10:00' }), item({ id: 2, title: 'ganztags' })] }), tasks, none, WEEK, TODAY, '');
    expect(days).toHaveLength(7);
    expect(days[2].rows.map((r) => r.title)).toEqual(['ganztags', 'um acht', 'um zehn', 'offen']);
  });

  it('repeats a long event on each of its days, the time only on the first', () => {
    const days = planDays(data({ items: [item({ time: '22:00', end_date: '2026-10-16' })] }), [], none, WEEK, TODAY, '');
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
    const row = planDays(data({ items: [item({ domain: 'haushalt', kind: 'deadline', id: 'contract:4', source_type: 'CONTRACT', source_id: 4 })] }), [], none, WEEK, TODAY, '/demo')[2].rows[0];
    expect([row.path, row.query]).toEqual(['/demo/haushalt', { bereich: 'vertraege', entry: 4 }]);
  });

  it('filters by area and by who else sees it, trips and finished tasks included', () => {
    const all = data({
      items: [item({ title: 'Allein' }), item({ title: 'Familie', shared: true, shared_label: 'Familie' }), item({ domain: 'finanzen', title: 'Miete' })],
      tasks: [task({ title: 'Steuer' }), task({ domain: 'haushalt', title: 'Bad', shared: true })],
      trips: [{ id: 1, title: 'Rom', destination: '', start_date: TODAY, end_date: TODAY, shared: true }],
      done: [{ ...task({ domain: 'haushalt', title: 'Müll', shared: true }), done_on: TODAY }],
    });
    const titles = (area: Parameters<typeof filterPlan>[1]['area'], sharing: Parameters<typeof filterPlan>[1]['sharing']) => {
      const d = filterPlan(all, { area, sharing });
      return [...d.items, ...d.tasks, ...d.trips, ...d.done!].map((r) => r.title);
    };
    expect(titles('alle', 'persoenlich')).toEqual(['Allein', 'Miete', 'Steuer']);
    expect(titles('alle', 'geteilt')).toEqual(['Familie', 'Bad', 'Rom', 'Müll']);
    expect(titles('haushalt', 'alle')).toEqual(['Bad', 'Müll']);
    expect(titles('finanzen', 'geteilt')).toEqual([]);
    expect(titles('alle', 'alle')).toHaveLength(7);
  });

  it('says with whom something is shared, and nothing for personal entries', () => {
    const shared = (over: Partial<PlanTask>) => taskRow(task(over), false, TODAY, '', false).shared;
    expect([shared({}), shared({ shared: true, shared_label: 'Zuhause' }), shared({ shared: true })]).toEqual(['', 'Zuhause', 'Geteilt']);
  });

  it('shows finished tasks without a tick, and without a date when the area knows none', () => {
    const done = (done_on: string | null) => doneRow({ ...task({ domain: 'reisen', trip_id: 9, context: 'Rom' }), done_on }, 0, '');
    expect(done(null)).toMatchObject({ meta: 'Reisen · Rom · erledigt', task: null, done: true, path: '/reisen', query: { trip: 9, tab: 'planung' } });
    expect(done(TODAY).meta).toContain('14.');
  });

  it('ends „Diese Woche“ where the own week ends', () => {
    const keys = (begins: 1 | 7) => taskGroups([task({ due_date: '2026-10-18' })], none, TODAY, '', begins).map((g) => g.key);
    expect([keys(1), keys(7)]).toEqual([['week'], ['later']]); // Sonntag, 18.10.
  });
});
