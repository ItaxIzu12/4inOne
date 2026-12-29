import { setAmountsHidden } from '../finance/data/amount-privacy';
import { PlannedItem } from '../finance/data/private-finance-api.service';
import { TaskDto } from '../household/data/household-api.service';
import { TomorrowItem } from './today-api.service';
import { HintSources, dayHints, demoNextTask, demoTomorrow, tomorrowLinks, tomorrowOf } from './today-notes';

const deadline = { art: 'wartung' as const, title: 'Wartung: Heizung', days: 5 };

describe('Heute (V3): Im Blick', () => {
  const today = '2026-12-29';
  const pay = (over: Partial<PlannedItem>) => ({ kind: 'RULE' as const, title: 'Miete', amount: '500.00', date: '2027-01-01', ...over });
  const task = { id: 7, title: 'Fenster putzen', due_date: '2027-01-02', mine: false };
  const metas = (from: Omit<HintSources, 'today'>) => dayHints({ today, ...from }).map((h) => h.meta);
  afterEach(() => setAmountsHidden(false));

  it('das Dringendste zuerst, je Bereich nur das Nächste, der Einkauf am Ende; ohne alles nichts', () => {
    const links = dayHints({
      today, shoppingOpen: 4, deadlines: [deadline], task, payments: [pay({ date: '2027-01-08', title: 'Strom' }), pay({})],
      documents: [{ title: 'Reisepass', valid_until: '2027-01-10' }],
    }, '/demo');
    expect(links.map((h) => [h.key, h.path, h.query, h.meta])).toEqual([
      ['payment', '/demo/finanzen', { tab: 'overview' }, 'Finanzen · in 3 Tagen · 500,00 €'],
      ['task', '/demo/haushalt', { tab: 'aufgaben', task: 7 }, 'Haushalt · in 4 Tagen · noch niemand zugeteilt'],
      ['deadline', '/demo/haushalt', { tab: 'inventar' }, 'Haushalt · in 5 Tagen'],
      ['document', '/demo/reisen/dokumente', {}, 'Reisen · läuft in 12 Tagen ab'],
      ['shopping', '/demo/haushalt', { tab: 'einkaufen' }, 'Haushalt · 4 offen'],
    ]);
    expect(dayHints({ today })).toEqual([]);
    expect(dayHints({ today, shoppingOpen: 0, deadlines: [], task: null, payments: [], documents: [] })).toEqual([]);
  });
  it('nur die nächste Frist in 14 Tagen; heute und morgen stehen woanders', () => {
    const titles = (deadlines: HintSources['deadlines']) => dayHints({ today, deadlines }).map((h) => h.title);
    expect(titles([{ ...deadline, days: 0 }, { ...deadline, days: 1 }, { ...deadline, days: 15 }])).toEqual([]);
    expect(titles([{ ...deadline, days: 9 }, { ...deadline, title: 'Früher', days: 2 }])).toEqual(['Früher']);
  });
  it('Zahlungen: überfällig, heute, morgen; Reisebudgets und Fernes fehlen; Beträge lassen sich verdecken', () => {
    expect(metas({ payments: [pay({ date: '2026-12-01' })] })).toEqual(['Finanzen · fällig seit 01.12. · 500,00 €']);
    expect(metas({ payments: [pay({ date: today })] })).toEqual(['Finanzen · heute fällig · 500,00 €']);
    expect(metas({ payments: [pay({ date: '2026-12-30' })] })).toEqual(['Finanzen · morgen · 500,00 €']);
    expect(metas({ payments: [pay({ kind: 'TRIP', date: today }), pay({ date: '2027-01-13' })] })).toEqual([]);
    setAmountsHidden(true);
    expect(metas({ payments: [pay({ date: today })] })[0]).not.toContain('500');
  });
  it('abgelaufenes Reisedokument', () => {
    expect(metas({ documents: [{ title: 'Pass', valid_until: '2026-12-20' }] })).toEqual(['Reisen · abgelaufen am 20.12.']);
  });
  it('Demo: nächste Haushaltsaufgabe nach morgen, nur meine und nicht zugeteilte', () => {
    const t = (id: string, due_date: string | null, name: string | null) => ({ id, title: id, due_date, assigned_to: name, assigned_to_name: name }) as unknown as TaskDto;
    const rows = [t('ohne', null, null), t('morgen', '2026-12-30', null), t('max', '2026-12-31', 'Max'), t('spät', '2027-01-20', null), t('meine', '2027-01-03', 'Sophie')];
    const now = new Date(2026, 11, 29, 22);
    expect(demoNextTask(rows, now, 'Sophie')).toEqual({ id: 'meine', title: 'meine', due_date: '2027-01-03', mine: true });
    expect(demoNextTask(rows.slice(0, 4), now, 'Sophie')).toBeNull();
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
