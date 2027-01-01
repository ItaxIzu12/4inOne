import { eventTimes, formTimes, isTimesError, reminderDiff, seriesScopeTexts, seriesTimes } from './event-form-logic';

const base = { date: '2026-12-09', all_day: false, start_time: '10:00', end_date: '', end_time: '11:00', timezone: 'Europe/Berlin' };

describe('Planner Phase 05: Termin-Formular', () => {
  it('builds times in the event zone, not the browser zone', () => {
    expect(eventTimes(base)).toEqual({ all_day: false, starts_at: '2026-12-09T09:00:00.000Z', ends_at: '2026-12-09T10:00:00.000Z', start_date: null, end_date: null });
    const ny = eventTimes({ ...base, timezone: 'America/New_York' });
    expect(!isTimesError(ny) && ny.starts_at).toBe('2026-12-09T15:00:00.000Z');
  });

  it('allows events past midnight and rejects an end before the start', () => {
    const night = eventTimes({ ...base, start_time: '22:00', end_date: '2026-12-10', end_time: '02:00' });
    expect(!isTimesError(night) && night.ends_at).toBe('2026-12-10T01:00:00.000Z');
    expect(eventTimes({ ...base, end_time: '09:00' })).toEqual({ field: 'end_time', message: 'Das Ende liegt vor dem Beginn.' });
    expect(eventTimes({ ...base, end_date: '2026-12-08' })).toEqual({ field: 'end_date', message: 'Das Enddatum liegt vor dem Startdatum.' });
  });

  it('keeps all-day events as plain dates (multi-day too)', () => {
    const t = eventTimes({ ...base, all_day: true, end_date: '2026-12-12' });
    expect(t).toMatchObject({ all_day: true, start_date: '2026-12-09', end_date: '2026-12-12' });
    expect(eventTimes({ ...base, start_time: '' })).toMatchObject({ all_day: true, start_date: '2026-12-09', end_date: null });
    expect(eventTimes({ ...base, all_day: true, end_date: '2026-12-01' })).toMatchObject({ field: 'end_date' });
  });

  it('shows an event in its own zone and all-day events on their dates', () => {
    expect(formTimes({ starts_at: '2026-12-09T15:00:00Z', ends_at: '2026-12-09T16:30:00Z', all_day: false }, 'America/New_York'))
      .toEqual({ date: '2026-12-09', start_time: '10:00', end_date: '', end_time: '11:30' });
    expect(formTimes({ starts_at: '2026-12-09T23:00:00Z', ends_at: null, all_day: true, start_date: '2026-12-10', end_date: '2026-12-12' }, 'Europe/Berlin'))
      .toEqual({ date: '2026-12-10', start_time: '', end_date: '2026-12-12', end_time: '' });
  });

  it('moves the whole series by the same number of days and keeps local time across DST', () => {
    // Serie ab Mo 04.01.2027 10:00 (Winterzeit); Vorkommen Mo 05.04.2027 (Sommerzeit) auf Di 11:00 verschoben
    const times = eventTimes({ ...base, date: '2027-04-06', start_time: '11:00', end_time: '12:00' });
    if (isTimesError(times)) throw new Error('unexpected');
    const series = seriesTimes('2027-01-04', '2027-04-05', times, 'Europe/Berlin');
    expect(series.starts_at).toBe('2027-01-05T10:00:00.000Z'); // Di 05.01. 11:00 MEZ
    expect(series.ends_at).toBe('2027-01-05T11:00:00.000Z');
    const allDay = eventTimes({ ...base, all_day: true, date: '2027-04-07', end_date: '2027-04-08' });
    if (isTimesError(allDay)) throw new Error('unexpected');
    expect(seriesTimes('2027-01-04', '2027-04-05', allDay, 'Europe/Berlin')).toMatchObject({ start_date: '2027-01-06', end_date: '2027-01-07' });
  });

  it('works out which reminders to add and remove', () => {
    const current = [{ id: 1, event_id: 5, minutes_before: 10, due_at: null }, { id: 2, event_id: 5, minutes_before: 60, due_at: null }];
    expect(reminderDiff(current, [60, 1440])).toEqual({ add: [1440], remove: [1] });
    expect(reminderDiff([], [])).toEqual({ add: [], remove: [] });
  });
});

describe('Serie ändern in ganzen Worten (V3)', () => {
  it('nennt den Tag des Vorkommens, auch wenn es schon verschoben wurde', () => {
    const t = seriesScopeTexts({ starts_at: '2026-12-23T09:00:00Z', original_start: '2026-12-21T09:00:00Z' });
    expect(t.one.label).toBe('Nur Montag, 21. Dezember');
    expect(t.following.label).toBe('Ab dem 21. Dezember');
    expect(t.all.label).toBe('Alle Termine der Serie');
    expect(seriesScopeTexts(null).one.label).toBe('Nur dieser Termin');
  });
});
