import { PersonalEvent } from '../data/organization-api.service';
import {
  AREA_INFO, applyFilters, areaOf, canDrag, deadlinesLast, defaultDraft, describeRule, draftError, draftToRule, eventOrigin, isoToZoned, layoutDay, monthDays, overlapping,
  reminderLabel, ruleToDraft, snapMinutes, weekDays, weekStartDay, weekdayLabels, zonedToIso,
} from './calendar-logic';
import { expandEvents } from './organization-logic';

const ev = (id: number, start: string, end: string | null, extra: Partial<PersonalEvent> = {}): PersonalEvent => ({
  id, title: `T${id}`, starts_at: new Date(start).toISOString(), ends_at: end ? new Date(end).toISOString() : null, all_day: false,
  recurrence: '', location: '', description: '', ...extra,
});

describe('Planner Phase 05: Wochenbeginn', () => {
  it('starts the week on Monday, Sunday or Saturday', () => {
    // 09.12.2026 ist ein Mittwoch
    expect(weekStartDay('2026-12-09', 1)).toBe('2026-12-07');
    expect(weekStartDay('2026-12-09', 7)).toBe('2026-12-06');
    expect(weekStartDay('2026-12-09', 6)).toBe('2026-12-05');
    expect(weekDays('2026-12-06', 7)).toEqual(['2026-12-06', '2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11', '2026-12-12']);
    expect(weekdayLabels(7)).toEqual(['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa']);
    expect(weekdayLabels(6)[0]).toBe('Sa');
  });

  it('crosses month and year boundaries and builds six-week month grids', () => {
    expect(weekDays('2027-01-01', 1)).toEqual(['2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02', '2027-01-03']);
    const feb = monthDays(new Date(2028, 1, 1), 1); // Schaltjahr
    expect(feb).toHaveLength(42);
    expect(feb[0]).toBe('2028-01-31');
    expect(feb).toContain('2028-02-29');
    expect(monthDays(new Date(2028, 1, 1), 7)[0]).toBe('2028-01-30');
  });
});

describe('Planner Phase 05: eigene Wiederholung', () => {
  it('turns the form into an RRULE and back', () => {
    const draft = { freq: 'WEEKLY' as const, interval: 2, days: ['WE', 'MO'] as ('MO' | 'WE')[], end: 'until' as const, until: '2027-03-31', count: 10 };
    const rule = draftToRule(draft);
    expect(rule).toBe('FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE;UNTIL=20270331T235959Z');
    expect(ruleToDraft(rule, '2026-12-07')).toEqual({ ...draft, days: ['MO', 'WE'] });
    expect(draftToRule({ ...defaultDraft('2026-12-09'), freq: 'MONTHLY', end: 'count', count: 5 })).toBe('FREQ=MONTHLY;COUNT=5');
  });

  it('keeps rules the form cannot show untouched (null) and describes them', () => {
    expect(ruleToDraft('FREQ=MONTHLY;BYDAY=2TU', '2026-12-08')).toBeNull();
    expect(ruleToDraft('FREQ=HOURLY', '2026-12-08')).toBeNull();
    expect(describeRule('custom', 'FREQ=MONTHLY;BYDAY=2TU')).toBe('eigene Wiederholung');
    expect(describeRule('custom', 'FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE;COUNT=6')).toBe('alle 2 Wochen am Mo, Mi · 6×');
    expect(describeRule('weekly')).toBe('wöchentlich');
    expect(describeRule('')).toBe('');
  });

  it('validates interval, weekdays, end date and count', () => {
    const base = defaultDraft('2026-12-09');
    expect(draftError(base, '2026-12-09')).toBe('');
    expect(draftError({ ...base, interval: 0 }, '2026-12-09')).toMatch(/Abstand/);
    expect(draftError({ ...base, days: [] }, '2026-12-09')).toMatch(/Wochentag/);
    expect(draftError({ ...base, end: 'until', until: '2026-12-01' }, '2026-12-09')).toMatch(/vor dem ersten/);
    expect(draftError({ ...base, end: 'count', count: 1001 }, '2026-12-09')).toMatch(/Anzahl/);
  });

  it('expands custom rules in the demo: every 2 weeks on Mon+Wed, 5 times, and stops at UNTIL', () => {
    const series = ev(1, '2026-12-07T10:00', '2026-12-07T11:00', { recurrence: 'custom', rrule: 'FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE;COUNT=5' });
    const days = expandEvents([series], '2026-12-01', '2027-02-28').map((e) => e.starts_at.slice(0, 10));
    expect(days.map((d) => new Date(d).getUTCDate())).toHaveLength(5);
    const until = ev(2, '2026-12-01T08:00', null, { recurrence: 'custom', rrule: 'FREQ=DAILY;UNTIL=20261203T235959Z' });
    expect(expandEvents([until], '2026-11-25', '2026-12-31')).toHaveLength(3);
  });

  it('applies exceptions in the demo: cancelled occurrences vanish, changed ones get their own title', () => {
    const daily = ev(3, '2026-12-07T18:00', '2026-12-07T19:00', { recurrence: 'daily' });
    const second = new Date('2026-12-08T18:00').toISOString();
    const third = new Date('2026-12-09T18:00').toISOString();
    const rows = expandEvents([daily], '2026-12-07', '2026-12-09', new Map([
      [`3|${second}`, { id: 9, cancelled: true }],
      [`3|${third}`, { id: 10, title: 'Training (Halle B)' }],
    ]));
    expect(rows.map((r) => r.title)).toEqual(['T3', 'Training (Halle B)']);
    expect(rows[1].exception_id).toBe(10);
    expect(rows[0].original_start).toBe(new Date('2026-12-07T18:00').toISOString());
  });
});

describe('Planner Phase 05: Zeitraster', () => {
  it('puts overlapping events side by side and keeps separate ones full width', () => {
    const blocks = layoutDay([
      ev(1, '2026-12-09T09:00', '2026-12-09T10:30'),
      ev(2, '2026-12-09T10:00', '2026-12-09T11:00'),
      ev(3, '2026-12-09T10:15', '2026-12-09T10:45'),
      ev(4, '2026-12-09T14:00', '2026-12-09T15:00'),
    ], '2026-12-09');
    const by = (id: number) => blocks.find((b) => b.event.id === id)!;
    expect([by(1).column, by(2).column, by(3).column]).toEqual([0, 1, 2]);
    expect(by(1).columns).toBe(3);
    expect(by(4)).toMatchObject({ column: 0, columns: 1, start: 14 * 60, end: 15 * 60 });
  });

  it('cuts events past midnight at the day edge and marks the continuation', () => {
    const late = ev(5, '2026-12-09T22:00', '2026-12-10T02:00');
    const [today] = layoutDay([late], '2026-12-09');
    const [tomorrow] = layoutDay([late], '2026-12-10');
    expect(today).toMatchObject({ start: 22 * 60, end: 24 * 60, continuesAfter: true, continuesBefore: false });
    expect(tomorrow).toMatchObject({ start: 0, end: 2 * 60, continuesBefore: true });
  });

  it('gives events without an end a minimum height and leaves all-day events out', () => {
    const blocks = layoutDay([ev(6, '2026-12-09T08:00', null), ev(7, '2026-12-09T00:00', null, { all_day: true })], '2026-12-09');
    expect(blocks).toHaveLength(1);
    expect(blocks[0].end - blocks[0].start).toBe(30);
  });

  it('finds overlaps for the form hint, ignoring all-day events and the event itself', () => {
    const list = [ev(1, '2026-12-09T09:00', '2026-12-09T10:00'), ev(2, '2026-12-09T10:00', '2026-12-09T11:00'), ev(3, '2026-12-09T00:00', null, { all_day: true })];
    expect(overlapping(list, new Date('2026-12-09T09:30'), new Date('2026-12-09T10:15')).map((e) => e.id)).toEqual([1, 2]);
    expect(overlapping(list, new Date('2026-12-09T09:30'), new Date('2026-12-09T09:45'), 1)).toEqual([]);
    expect(overlapping(list, new Date('2026-12-09T11:00'), null)).toEqual([]); // Ende 11:00 berührt nur
  });

  it('snaps to quarter hours and only lets own single timed events be dragged', () => {
    expect(snapMinutes(607)).toBe(600);
    expect(snapMinutes(608)).toBe(615);
    expect(snapMinutes(-20)).toBe(0);
    expect(snapMinutes(2000)).toBe(24 * 60 - 15);
    expect(canDrag(ev(1, '2026-12-09T09:00', null))).toBe(true);
    expect(canDrag(ev(1, '2026-12-09T09:00', null, { recurrence: 'weekly' }))).toBe(false);
    expect(canDrag(ev(1, '2026-12-09T09:00', null, { can_edit: false }))).toBe(false);
    expect(canDrag(ev(1, '2026-12-09T09:00', null, { derived: { kind: 'X', source_type: 'y', source_id: 1, domain: 'z' } }))).toBe(false);
    expect(canDrag(ev(1, '2026-12-09T00:00', null, { all_day: true }))).toBe(false);
  });
});

describe('Planner Phase 05: Filter', () => {
  it('filters by category and origin', () => {
    const list = [
      ev(1, '2026-12-09T09:00', null, { category: 'sport' }),
      ev(2, '2026-12-09T09:00', null, { calendar: 4 }),
      ev(3, '2026-12-09T09:00', null, { derived: { kind: 'CONTRACT', source_type: 'c', source_id: 1, domain: 'finanzen' } }),
      ev(4, '2026-12-09T09:00', null, { subscription: 2 }),
    ];
    expect(list.map(eventOrigin)).toEqual(['own', 'shared', 'finance', 'subscriptions']);
    // Planner Phase 09: Fristen aus Projekte & Ziele bilden eine eigene Herkunft
    const due = ev(5, '2026-12-09T00:00', null, { deadline: { kind: 'MILESTONE', project_id: 1, milestone_id: 3 } });
    expect(eventOrigin(due)).toBe('projects');
    expect(applyFilters([...list, due], { hiddenCategories: [], hiddenOrigins: ['projects'] }).map((e) => e.id)).toEqual([1, 2, 3, 4]);
    // Monatszelle: Termine vor Fristen, sonst unverändert
    expect(deadlinesLast([due, list[0], list[1]]).map((e) => e.id)).toEqual([1, 2, 5]);
    expect(applyFilters(list, { hiddenCategories: ['sport'], hiddenOrigins: [] }).map((e) => e.id)).toEqual([2, 3, 4]);
    expect(applyFilters(list, { hiddenCategories: [], hiddenOrigins: ['finance', 'subscriptions'] }).map((e) => e.id)).toEqual([1, 2]);
  });

  it('Planner Phase 09: separates linked entries by area, so one area can be hidden alone', () => {
    const fin = ev(1, '2026-12-09T09:00', null, { derived: { kind: 'PAYMENT_CALENDAR', source_type: 'PAYMENT_RULE', source_id: 1, domain: 'finanzen' } });
    const home = ev(2, '2026-12-09T09:00', null, { derived: { kind: 'DEVICE_MAINTENANCE', source_type: 'DEVICE', source_id: 2, domain: 'haushalt' } });
    const trip = ev(3, '2026-12-09T09:00', null, { derived: { kind: 'TRIP_CALENDAR', source_type: 'TRIP', source_id: 3, domain: 'reisen' } });
    expect([fin, home, trip].map(eventOrigin)).toEqual(['finance', 'home', 'travel']);
    expect([fin, home, trip, ev(4, '2026-12-09T09:00', null)].map(areaOf)).toEqual(['finanzen', 'haushalt', 'reisen', null]);
    expect(applyFilters([fin, home, trip], { hiddenCategories: [], hiddenOrigins: ['travel'] }).map((e) => e.id)).toEqual([1, 2]);
    expect(AREA_INFO.reisen).toEqual({ name: 'Reisen', icon: 'travel', origin: 'travel' });
  });
});

describe('Planner Phase 05: Zeitzonen', () => {
  it('converts local wall time in an IANA zone, also across DST', () => {
    expect(zonedToIso('2026-12-09', '10:00', 'Europe/Berlin')).toBe('2026-12-09T09:00:00.000Z');
    expect(zonedToIso('2027-07-01', '10:00', 'Europe/Berlin')).toBe('2027-07-01T08:00:00.000Z');
    expect(zonedToIso('2026-12-09', '10:00', 'America/New_York')).toBe('2026-12-09T15:00:00.000Z');
    expect(zonedToIso('2026-12-09', '10:00', 'UTC')).toBe('2026-12-09T10:00:00.000Z');
  });

  it('moves times in the spring gap forward and takes the first of a doubled hour', () => {
    // 28.03.2027: 02:00 → 03:00 in Berlin – 02:30 gibt es nicht, gilt als 03:30 MESZ (wie das Backend)
    expect(zonedToIso('2027-03-28', '02:30', 'Europe/Berlin')).toBe('2027-03-28T01:30:00.000Z');
    // 31.10.2027: 02:30 gibt es zweimal – die erste (MESZ)
    expect(zonedToIso('2027-10-31', '02:30', 'Europe/Berlin')).toBe('2027-10-31T00:30:00.000Z');
  });

  it('reads date and time back in any zone', () => {
    expect(isoToZoned('2026-12-09T23:30:00Z', 'Europe/Berlin')).toEqual({ day: '2026-12-10', time: '00:30' });
    expect(isoToZoned('2026-12-09T23:30:00Z', 'America/Los_Angeles')).toEqual({ day: '2026-12-09', time: '15:30' });
  });

  it('labels all-day reminders with the 9 o’clock rule', () => {
    expect(reminderLabel(0, true)).toBe('Am Tag, 9 Uhr');
    expect(reminderLabel(24 * 60, true)).toBe('Am Vortag, 9 Uhr');
    expect(reminderLabel(30, false)).toBe('30 Min. vorher');
  });
});
