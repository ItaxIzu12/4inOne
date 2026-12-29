import { TaskDto } from '../household/data/household-api.service';
import { TomorrowItem } from './today-api.service';
import { HintBudget, HintTrip, dayHints, demoTomorrow, tomorrowLinks, tomorrowOf } from './today-notes';

const budget: HintBudget = { set: true, hasData: true, over: false, amount: '248,00 €', monthName: 'Dezember', left: 4, perDay: '62 €' };
const trip: HintTrip = { id: 9, title: 'Rom', days: 3, when: 'in 3 Tagen', tasks: '1 Aufgabe offen' };
const deadline = { art: 'wartung' as const, title: 'Wartung: Heizung', days: 5 };

describe('Heute (V3): Hinweise', () => {
  it('höchstens zwei, Budget vor Reise vor Frist', () => {
    expect(dayHints(budget, trip, [deadline]).map((h) => h.key)).toEqual(['budget', 'trip']);
    expect(dayHints(null, trip, [deadline]).map((h) => h.key)).toEqual(['trip', 'deadline']);
    expect(dayHints(null, null, [])).toEqual([]);
  });
  it('nennt Restbudget und Tagessatz, am letzten Tag ohne Tagessatz', () => {
    expect(dayHints(budget, null, [])[0]).toMatchObject({ title: '248,00 € übrig', meta: 'Budget im Dezember · etwa 62 € pro Tag' });
    expect(dayHints({ ...budget, left: 1 }, null, [])[0].meta).toBe('Budget im Dezember');
    expect(dayHints({ ...budget, over: true, perDay: null }, null, [])[0].title).toBe('248,00 € über dem Budget');
  });
  it('ohne Budget: Ausgaben; ohne Daten gar nichts', () => {
    expect(dayHints({ ...budget, set: false }, null, [])[0].title).toBe('248,00 € ausgegeben');
    expect(dayHints({ ...budget, set: false, hasData: false }, null, [])).toEqual([]);
  });
  it('Reise erst ab 14 Tagen vorher, laufende immer; Fristen von heute und morgen stehen woanders', () => {
    expect(dayHints(null, { ...trip, days: 15 }, [])).toEqual([]);
    expect(dayHints(null, { ...trip, days: 14 }, [])).toHaveLength(1);
    expect(dayHints(null, { ...trip, days: -1 }, [])).toHaveLength(1);
    expect(dayHints(null, null, [{ ...deadline, days: 0 }, { ...deadline, days: 1 }, { ...deadline, days: 15 }])).toEqual([]);
  });
});

describe('Heute (V3): Morgen', () => {
  const row = (over: Partial<TomorrowItem>): TomorrowItem => ({ domain: 'organisation', kind: 'event', id: 1, title: 'X', context: '', time: null, ...over });
  it('jede Zeile führt zum Eintrag in ihrem Bereich', () => {
    const links = tomorrowLinks([
      row({ context: 'Café Rosa', time: '12:30' }),
      row({ domain: 'haushalt', kind: 'task', id: 7 }),
      row({ domain: 'haushalt', kind: 'deadline', id: 3, art: 'kuendigung' }),
      row({ domain: 'reisen', kind: 'task', id: 4, trip_id: 9 }),
      row({ domain: 'reisen', kind: 'event', id: 5, trip_id: 9, context: 'Tokio', local: true }),
      row({ kind: 'subscribed', id: 6, context: 'Schule' }),
    ], '/demo');
    expect(links.map((l) => [l.path, l.query])).toEqual([
      ['/demo/organisation', { kind: 'event', id: 1 }],
      ['/demo/haushalt', { tab: 'aufgaben', task: 7 }],
      ['/demo/haushalt', { bereich: 'vertraege' }],
      ['/demo/reisen', { trip: 9, tab: 'planung' }],
      ['/demo/reisen', { trip: 9 }],
      ['/demo/organisation', { tab: 'calendar' }],
    ]);
    expect(links[4].meta).toBe('Reisen · Ortszeit · Tokio');
    expect(links[0].meta).toBe('Organisation · Café Rosa');
  });
  it('Demo: nur meine und nicht zugeteilte Haushaltsaufgaben, mit Uhrzeit zuerst', () => {
    const task = (id: string, name: string | null, due_time: string | null = null) => ({ id, title: id, due_date: '2026-12-29', due_time, assigned_to: name, assigned_to_name: name }) as unknown as TaskDto;
    const rows = demoTomorrow([], [], [task('frei', null), task('max', 'Max', '07:00:00'), task('meine', 'Sophie', '20:00:00')], '2026-12-29', 'Sophie');
    expect(rows.map((r) => [r.id, r.time])).toEqual([['meine', '20:00'], ['frei', null]]);
  });
  it('morgen auch über den Monats- und Jahreswechsel', () => {
    expect(tomorrowOf(new Date(2026, 11, 31, 23, 59))).toBe('2027-01-01');
    expect(tomorrowOf(new Date(2027, 2, 27, 23, 30))).toBe('2027-03-28'); // Tag der Zeitumstellung
  });
});
