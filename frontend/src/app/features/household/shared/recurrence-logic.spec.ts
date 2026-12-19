import { afterCompletion, buildWeeklyRule, calendarDates, nextCalendar, parseWeeklyRule, plusMonths, repeatLabel } from './recurrence-logic';

// Home Phase 04: dieselben Fälle wie backend haushalt/test_aufgaben_routinen.py (Monatsende, Schaltjahr, Parität).
describe('recurrence-logic', () => {
  it('clamps monthly series to the month end and returns to the 31st', () => {
    expect(calendarDates('2027-01-31', '', null, 1, '2027-01-31', 4)).toEqual(['2027-01-31', '2027-02-28', '2027-03-31', '2027-04-30']);
    expect(plusMonths('2028-01-31', 1)).toBe('2028-02-29');
  });

  it('yearly from 29 February uses the 28th in common years', () => {
    expect(calendarDates('2028-02-29', '', null, 12, '2028-02-29', 5)).toEqual([
      '2028-02-29', '2029-02-28', '2030-02-28', '2031-02-28', '2032-02-29',
    ]);
  });

  it('every second Saturday keeps its parity', () => {
    const rule = buildWeeklyRule(['SA'], 2);
    expect(rule).toBe('FREQ=WEEKLY;INTERVAL=2;BYDAY=SA');
    expect(nextCalendar('2026-12-12', rule, null, null, '2026-12-12')).toBe('2026-12-26');
    expect(calendarDates('2026-12-12', rule, null, null, '2027-01-03', 1)).toEqual(['2027-01-09']);
  });

  it('weekday rules stay on their days across daylight saving changes', () => {
    expect(calendarDates('2027-03-22', 'FREQ=WEEKLY;BYDAY=MO', null, null, '2027-03-22', 3)).toEqual(['2027-03-22', '2027-03-29', '2027-04-05']);
    expect(buildWeeklyRule(['TH', 'MO'])).toBe('FREQ=WEEKLY;BYDAY=MO,TH');
  });

  it('completion based counts from the completion day', () => {
    expect(afterCompletion('2026-12-12', 7, null)).toBe('2026-12-19');
    expect(afterCompletion('2027-11-30', null, 3)).toBe('2028-02-29');
  });

  it('parses only weekly weekday rules and labels every model', () => {
    expect(parseWeeklyRule('FREQ=WEEKLY;INTERVAL=2;BYDAY=SA')).toEqual({ days: ['SA'], interval: 2 });
    expect(parseWeeklyRule('FREQ=MONTHLY;BYMONTHDAY=1')).toBeNull();
    expect(repeatLabel({ recurrence_days: 14, recurrence_months: null, recurrence_mode: 'kalender', rrule: 'FREQ=WEEKLY;INTERVAL=2;BYDAY=SA' })).toBe('alle 2 Wochen: Sa');
    expect(repeatLabel({ recurrence_days: 7, recurrence_months: null, recurrence_mode: 'kalender', rrule: 'FREQ=WEEKLY;BYDAY=MO,TH' })).toBe('jeden Mo, Do');
    expect(repeatLabel({ recurrence_days: null, recurrence_months: 3, recurrence_mode: 'erledigung' })).toBe('3 Monate nach Erledigung');
    expect(repeatLabel({ recurrence_days: 7, recurrence_months: null, recurrence_mode: 'erledigung' })).toBe('1 Woche nach Erledigung');
    expect(repeatLabel({ recurrence_days: 7, recurrence_months: null })).toBe('wöchentlich');
  });
});
