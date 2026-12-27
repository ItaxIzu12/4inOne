import { FEDERAL_STATES, FederalState, easter, holidays, workdayHolidays } from './holidays';

// Dieselben Zahlen wie backend core/test_holidays.py
describe('Feiertage nach Bundesland (Travel E3)', () => {
  it('Ostersonntag', () => {
    for (const day of ['2024-03-31', '2025-04-20', '2026-04-05', '2027-03-28', '2028-04-16', '2029-04-01', '2030-04-21', '2038-04-25'])
      expect(easter(Number(day.slice(0, 4)))).toBe(day);
  });
  it('Anzahl je Bundesland 2026', () => {
    const count = Object.fromEntries((Object.keys(FEDERAL_STATES) as FederalState[]).map((s) => [s, holidays(2026, s).length]));
    expect(count).toEqual({ BW: 12, BY: 12, BE: 10, BB: 10, HB: 10, HH: 10, HE: 10, MV: 11, NI: 10, NW: 11, RP: 11, SL: 12, SN: 11, ST: 11, SH: 10, TH: 11 });
  });
  it('einzelne Tage, Einführungsjahre und einmalige Feiertage', () => {
    const cases: [string, FederalState, string | undefined][] = [
      ['2027-05-06', 'NW', 'Christi Himmelfahrt'], ['2027-05-17', 'NW', 'Pfingstmontag'], ['2027-05-27', 'HE', 'Fronleichnam'], ['2027-05-27', 'BE', undefined],
      ['2026-11-18', 'SN', 'Buß- und Bettag'], ['2023-11-22', 'SN', 'Buß- und Bettag'], ['2018-03-08', 'BE', undefined], ['2019-03-08', 'BE', 'Internationaler Frauentag'],
      ['2022-03-08', 'MV', undefined], ['2025-05-08', 'BE', 'Tag der Befreiung'], ['2026-05-08', 'BE', undefined],
      ['2017-10-31', 'BY', 'Reformationstag'], ['2026-10-31', 'BY', undefined], ['2026-08-15', 'BY', undefined],
    ];
    for (const [day, state, name] of cases) expect(holidays(Number(day.slice(0, 4)), state).find((h) => h.date === day)?.name, `${day} ${state}`).toBe(name);
  });
  it('nur Werktage, über den Jahreswechsel; ohne Bundesland nichts', () => {
    const names = (state: FederalState | '') => workdayHolidays('2026-12-24', '2027-01-06', state).map((h) => h.name);
    expect(names('BY')).toEqual(['1. Weihnachtstag', 'Neujahr', 'Heilige Drei Könige']);
    expect(names('NW')).toEqual(['1. Weihnachtstag', 'Neujahr']);
    expect(names('')).toEqual([]);
  });
});
