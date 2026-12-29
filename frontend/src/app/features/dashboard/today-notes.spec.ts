import { TaskDto } from '../household/data/household-api.service';
import { TomorrowItem } from './today-api.service';
import { dayHints, demoTomorrow, tomorrowLinks, tomorrowOf } from './today-notes';

const deadline = { art: 'wartung' as const, title: 'Wartung: Heizung', days: 5 };

describe('Heute (V3): Im Blick', () => {
  it('offener Einkauf vor der nächsten Frist; ohne beides nichts', () => {
    expect(dayHints(4, [deadline], '/demo').map((h) => [h.key, h.path, h.meta])).toEqual([
      ['shopping', '/demo/haushalt', 'Haushalt · 4 offen'], ['deadline', '/demo/haushalt', 'Haushalt · in 5 Tagen'],
    ]);
    expect(dayHints(0, [])).toEqual([]);
  });
  it('nur die nächste Frist in 14 Tagen; heute und morgen stehen woanders', () => {
    expect(dayHints(0, [{ ...deadline, days: 0 }, { ...deadline, days: 1 }, { ...deadline, days: 15 }])).toEqual([]);
    expect(dayHints(0, [{ ...deadline, days: 9 }, { ...deadline, title: 'Früher', days: 2 }]).map((h) => h.title)).toEqual(['Früher']);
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
