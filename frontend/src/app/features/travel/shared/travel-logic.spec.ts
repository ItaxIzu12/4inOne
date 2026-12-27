import { describe, expect, it } from 'vitest';
import { PackingItem, Trip, TripEvent, TripTask } from '../data/travel-api.service';
import {
  cancellationInfo,
  eventIcon,
  eventTime,
  itinerary,
  passStub,
  placeParts,
  packingShare,
  taskTimeline,
  tripValue,
  parseBudgetAmount,
  budgetRows,
  countdown,
  dueLabel,
  urgentTasks,
  filterTasks,
  formatMoney,
  groupTrips,
  initials,
  longRange,
  nights,
  workdays,
  packingGroups,
  planningTips,
  shortRange,
  tripDays,
  tripPhase,
  whenText,
} from './travel-logic';

function trip(extra: Partial<Trip>): Trip {
  return {
    id: 1, title: 'Reise', destination: '', departure: '', start_date: '2026-03-14', end_date: '2026-03-16', notes: '', status: 'PLANNED',
    travel_type: '', transport_type: '', baggage: [], climate: '', budget_amount: null, currency: 'EUR', accommodation: '',
    accommodation_area: '', transport_note: '', created_at: '', updated_at: '2026-01-01', packing_total: 0, packing_packed: 0,
    tasks_open: 0, tasks_total: 0, events_count: 0, budget_spent: '0.00', participants: [], my_role: 'OWNER', ...extra,
  };
}
function item(id: number, title: string, category: PackingItem['category'], is_packed = false): PackingItem {
  return { id, trip: 1, title, category, is_packed, quantity: 1, note: '' };
}
function task(id: number, extra: Partial<TripTask> = {}): TripTask {
  return { id, trip: 1, title: `Aufgabe ${id}`, due_date: null, due_time: null, status: 'OPEN', note: '', assignee: null, ...extra };
}

describe('reisen-logic', () => {
  it('TC4: zählt Werktage Mo–Fr im Zeitraum, beide Enden eingeschlossen; Feiertage nur mit Bundesland', () => {
    const w = (start_date: string, end_date: string) => workdays({ start_date, end_date });
    expect(w('2027-05-07', '2027-05-09')).toBe(1); // Fr–So
    expect(w('2027-05-08', '2027-05-09')).toBe(0); // nur Wochenende
    expect(w('2027-05-10', '2027-05-10')).toBe(1);
    expect(w('2027-05-10', '2027-05-23')).toBe(10);
    expect(w('2026-12-31', '2027-01-02')).toBe(2); // ohne Bundesland zählt Neujahr mit
    expect(workdays({ start_date: '2026-12-31', end_date: '2027-01-02' }, 'NW')).toBe(1);
    expect(workdays({ start_date: '2027-05-24', end_date: '2027-05-30' }, 'NW')).toBe(4); // Fronleichnam
    expect(workdays({ start_date: '2027-05-24', end_date: '2027-05-30' }, 'BE')).toBe(5);
    expect(workdays({ start_date: '2027-01-01', end_date: '2027-01-03' }, 'BE')).toBe(0);
    expect(w('2027-02-26', '2027-03-03')).toBe(4);
    expect(w('2027-03-26', '2027-03-29')).toBe(2); // Zeitumstellung Ende März
    expect(w('2027-05-09', '2027-05-08')).toBe(0);
  });

  it('counts days and nights of a trip and the countdown', () => {
    const t = trip({});
    expect(tripDays(t)).toBe(3);
    expect(nights(t)).toBe(2);
    expect(countdown(t, '2026-03-02')).toBe('in 12 Tagen');
    expect(countdown(t, '2026-03-13')).toBe('morgen');
    expect(countdown(t, '2026-03-14')).toBe('heute');
    expect(countdown(t, '2026-03-15')).toBeNull();
  });

  it('builds initials', () => {
    expect(initials('Tom Schulz')).toBe('TS');
    expect(initials('Anna')).toBe('AN');
  });

  it('groups the packing list and keeps the count of the whole category in every view', () => {
    const items = [item(1, 'Pass', 'DOKUMENTE', true), item(2, 'Ticket', 'DOKUMENTE'), item(3, 'Jacke', 'KLEIDUNG', true)];
    const open = packingGroups(items, 'open');
    expect(open.map((g) => g.label)).toEqual(['Wichtige Dokumente']);
    expect(open[0].packed).toBe(1);
    expect(open[0].total).toBe(2);
    expect(packingGroups(items, 'done').map((g) => g.category)).toEqual(['DOKUMENTE', 'KLEIDUNG']);
  });

  it('compares planned and spent per category, only where something is planned or spent', () => {
    const rows = budgetRows(
      [{ id: 1, trip: 1, category: 'UNTERKUNFT', planned_amount: '300.00' }, { id: 2, trip: 1, category: 'ESSEN', planned_amount: '100.00' }],
      [
        { id: 1, trip: 1, title: 'Hotel', amount: '240.00', date: '2026-03-01', category: 'UNTERKUNFT', currency: 'EUR' },
        { id: 2, trip: 1, title: 'Essen', amount: '120.00', date: '2026-03-01', category: 'ESSEN', currency: 'EUR' },
        { id: 3, trip: 1, title: 'Souvenir', amount: '10.00', date: '2026-03-01', category: 'SHOPPING', currency: 'EUR' },
      ],
      'EUR',
    );
    expect(rows.map((r) => [r.label, r.pct, r.remaining, r.over])).toEqual([
      ['Unterkunft', 80, 60, false],
      ['Essen', 120, -20, true],
      ['Shopping', 100, -10, false],
    ]);
  });

  it('formats money compactly only for whole amounts', () => {
    expect(formatMoney(700, 'EUR', true)).toBe('700\u00a0€');
    expect(formatMoney('45.5', 'EUR', true)).toBe('45,50\u00a0€');
    expect(formatMoney(2000, 'USD', true)).toBe('2.000\u00a0$');
    expect(formatMoney(700, 'EUR')).toBe('700,00\u00a0€');
    // Yen ohne Nachkommastellen — Symbol und Stellen kommen aus Intl.
    expect(formatMoney(250000, 'JPY')).toBe('250.000\u00a0¥');
  });

  it('sums expenses in the trip currency — never the raw amount of another currency', () => {
    expect(tripValue({ amount: '100.00', currency: 'EUR', amount_trip: '17450.00' }, 'JPY')).toBe(17450);
    expect(tripValue({ amount: '8500.00', currency: 'JPY', amount_trip: '8500.00' }, 'JPY')).toBe(8500);
    expect(tripValue({ amount: '350.00', currency: 'EUR', amount_trip: null }, 'JPY')).toBe(0);
    const rows = budgetRows([], [
      { id: 1, trip: 1, title: 'Flug', amount: '100.00', currency: 'EUR', amount_trip: '17450.00', date: '2026-03-01', category: 'TRANSPORT' },
      { id: 2, trip: 1, title: 'Bahn', amount: '3000.00', currency: 'JPY', amount_trip: '3000.00', date: '2026-03-01', category: 'TRANSPORT' },
    ], 'JPY');
    expect(rows[0].spent).toBe(20450);
  });

  it('derives the phase of a trip from its dates — "unterwegs" is not a stored status', () => {
    const t = trip({ start_date: '2026-11-12', end_date: '2026-11-15' });
    expect(tripPhase(t, '2026-10-06')).toBe('upcoming');
    expect(tripPhase(t, '2026-11-13')).toBe('ongoing');
    expect(tripPhase(t, '2026-11-16')).toBe('past');
    expect(tripPhase({ ...t, status: 'CANCELLED' }, '2026-10-06')).toBe('cancelled');
    expect(whenText(t, '2026-10-06')).toBe('In 37 Tagen');
    expect(whenText(t, '2026-11-11')).toBe('Morgen');
    expect(whenText(t, '2026-11-12')).toBe('Unterwegs · Tag 1 von 4');
    expect(whenText(t, '2026-11-20')).toBe('Vorbei');
  });

  it('formats date ranges compactly in German', () => {
    expect(shortRange(trip({ start_date: '2026-11-12', end_date: '2026-11-15' }))).toBe('12.–15. Nov. 2026');
    expect(shortRange(trip({ start_date: '2026-11-30', end_date: '2026-12-02' }))).toBe('30. Nov. – 2. Dez. 2026');
    expect(shortRange(trip({ start_date: '2026-12-30', end_date: '2027-01-02' }))).toBe('30. Dez. 2026 – 2. Jan. 2027');
    expect(longRange(trip({ start_date: '2026-11-12', end_date: '2026-11-15' }))).toBe('12.–15. November 2026');
  });

  it('groups Meine Reisen: upcoming (incl. running) earliest first, past newest first, cancelled apart', () => {
    const today = '2026-10-06';
    const trips = [
      trip({ id: 1, start_date: '2027-05-01', end_date: '2027-05-10' }),
      trip({ id: 2, start_date: '2026-10-05', end_date: '2026-10-08' }),
      trip({ id: 3, start_date: '2026-01-01', end_date: '2026-01-05', status: 'DONE' }),
      trip({ id: 4, start_date: '2026-09-01', end_date: '2026-09-05' }),
      trip({ id: 5, start_date: '2026-12-01', end_date: '2026-12-03', status: 'CANCELLED' }),
    ];
    const g = groupTrips(trips, today);
    expect(g.upcoming.map((t) => t.id)).toEqual([2, 1]);
    expect(g.past.map((t) => t.id)).toEqual([4, 3]);
    expect(g.cancelled.map((t) => t.id)).toEqual([5]);
  });

  it('filters trip tasks into open (by due date), done and mine', () => {
    const tasks = [
      task(1, { due_date: '2026-11-10' }),
      task(2),
      task(3, { due_date: '2026-11-01', assignee: 7 }),
      task(4, { status: 'DONE', assignee: 7 }),
    ];
    expect(filterTasks(tasks, 'open', 7).map((t) => t.id)).toEqual([3, 1, 2]);
    expect(filterTasks(tasks, 'done', 7).map((t) => t.id)).toEqual([4]);
    expect(filterTasks(tasks, 'mine', 7).map((t) => t.id)).toEqual([3]);
    expect(filterTasks(tasks, 'mine', null)).toEqual([]);
  });

  it('gives at most three general planning tips that fit the transport', () => {
    expect(planningTips(trip({ transport_type: 'FLIGHT' }))).toContain('Online Check-in öffnet oft 24–48 Stunden vor Abflug.');
    expect(planningTips(trip({ transport_type: 'TRAIN' }))).toContain('Tickets auch offline speichern.');
    expect(planningTips(trip({})).length).toBeLessThanOrEqual(3);
  });

  it('labels due dates', () => {
    const today = '2026-03-01';
    expect(dueLabel('2026-03-01', today)).toEqual({ text: 'Heute', urgent: true });
    expect(dueLabel('2026-02-27', today)).toEqual({ text: 'Überfällig', urgent: true });
    expect(dueLabel('2026-03-02', today)).toEqual({ text: 'Morgen', urgent: true });
    expect(dueLabel('2026-03-03', today)).toEqual({ text: 'Übermorgen', urgent: true });
    expect(dueLabel('2026-03-04', today)).toEqual({ text: '4. März', urgent: false });
    expect(dueLabel('2026-03-12', today)).toEqual({ text: '12. März', urgent: false });
    expect(dueLabel(null, today)).toEqual({ text: 'Ohne Datum', urgent: false });
  });

  it('counts open tasks due within two days as urgent (R1)', () => {
    const today = '2026-03-01';
    const task = (id: number, due_date: string | null, status: 'OPEN' | 'DONE' = 'OPEN') =>
      ({ id, trip: 1, title: 'x', due_date, due_time: null, status, note: '', assignee: null, assignee_name: '' }) as TripTask;
    const tasks = [task(1, '2026-02-20'), task(2, '2026-03-03'), task(3, '2026-03-04'), task(4, null), task(5, '2026-03-01', 'DONE')];
    expect(urgentTasks(tasks, today).map((t) => t.id)).toEqual([1, 2]);
  });

  it('parses budget amounts the way people type them', () => {
    expect(parseBudgetAmount('700')).toBe(700);
    expect(parseBudgetAmount('700,50')).toBe(700.5);
    expect(parseBudgetAmount('700.50')).toBe(700.5);
    expect(parseBudgetAmount('1.500')).toBe(1500);
    expect(parseBudgetAmount('1.500,50')).toBe(1500.5);
    expect(parseBudgetAmount(' 2 000 € ')).toBe(2000);
    expect(parseBudgetAmount('')).toBe(0);
    expect(parseBudgetAmount('abc')).toBeNull();
    expect(parseBudgetAmount('-5')).toBeNull();
    expect(parseBudgetAmount('1,2,3')).toBeNull();
  });
});

describe('Bordkarte und Countdown-Linie (31.10.2026)', () => {
  const trip = { start_date: '2026-11-12', end_date: '2026-11-14', status: 'CONFIRMED' as const };

  it('placeParts: Ort und Zusatz', () => {
    expect(placeParts('Berlin, Deutschland')).toEqual({ place: 'Berlin', region: 'Deutschland' });
    expect(placeParts('DUS')).toEqual({ place: 'DUS', region: '' });
    expect(placeParts('')).toEqual({ place: '', region: '' });
  });

  it('passStub: Tage bis zur Abreise, morgen, heute, unterwegs, vorbei', () => {
    expect(passStub(trip, '2026-10-31')).toEqual({ big: '12', small: 'Tage bis zur Abreise' });
    expect(passStub(trip, '2026-11-11')).toEqual({ big: '1', small: 'Tag bis zur Abreise' });
    expect(passStub(trip, '2026-11-12')).toEqual({ big: '1', small: 'Tag von 3' });
    expect(passStub(trip, '2026-11-13')).toEqual({ big: '2', small: 'Tag von 3' });
    expect(passStub(trip, '2026-11-20')).toEqual({ big: '3', small: 'Tage unterwegs' });
    expect(passStub({ ...trip, status: 'CANCELLED' }, '2026-10-31').small).toBe('Abgesagt');
  });

  it('packingShare: nur die Packliste, nie mit Aufgaben vermischt; ohne Packliste null', () => {
    expect(packingShare(12, 24)).toEqual({ packed: 12, total: 24, pct: 50 });
    expect(packingShare(0, 0)).toBeNull();
  });

  it('taskTimeline: Überfällig · Vor der Abreise · Unterwegs · Nach der Reise · Ohne Datum', () => {
    let id = 0;
    const task = (due: string | null, status: 'OPEN' | 'DONE' = 'OPEN') => ({ id: ++id, trip: 1, title: `T${id}`, due_date: due, status, note: '' });
    const groups = taskTimeline(
      [task(null), task('2026-11-20'), task('2026-11-13'), task('2026-11-05'), task('2026-10-20'), task('2026-10-20', 'DONE')],
      trip,
      '2026-10-31',
    );
    expect(groups.map((g) => [g.label, g.tasks.length])).toEqual([
      ['Überfällig', 1],
      ['Vor der Abreise', 2],
      ['Unterwegs', 1],
      ['Nach der Reise', 1],
      ['Ohne Datum', 1],
    ]);
  });
});

// ---------- Tagesablauf und Stornofrist (12.11.2026) ----------
function ev(id: number, local: string, extra: Partial<TripEvent> = {}): TripEvent {
  // lokale Zeit wie im Formular → ISO mit Zeitzone, wie sie vom Server kommt
  return { id, trip: 1, title: `Punkt ${id}`, kind: 'ACTIVITY', starts_at: new Date(local).toISOString(), ends_at: null, location: '', note: '', ...extra };
}

describe('itinerary', () => {
  it('zeigt jeden Reisetag (auch leere), sortiert nach Uhrzeit, und sammelt vorher/nachher', () => {
    const days = itinerary(trip({}), [
      ev(1, '2026-03-15T15:00'),
      ev(2, '2026-03-15T09:00'),
      ev(3, '2026-03-10T18:00'),
      ev(4, '2026-03-20T10:00'),
    ], '2026-03-15');
    expect(days.map((d) => [d.key, d.sub, d.events.map((e) => e.id)])).toEqual([
      ['vorher', '', [3]],
      ['2026-03-14', 'Tag 1 · Anreise', []],
      ['2026-03-15', 'Tag 2', [2, 1]],
      ['2026-03-16', 'Tag 3 · Rückreise', []],
      ['nachher', '', [4]],
    ]);
    expect(days.find((d) => d.today)?.key).toBe('2026-03-15');
  });

  it('eine eintägige Reise hat weder Anreise noch Rückreise; ohne Einträge außerhalb keine Zusatzabschnitte', () => {
    const days = itinerary(trip({ start_date: '2026-03-14', end_date: '2026-03-14' }), [], '2026-01-01');
    expect(days.map((d) => d.sub)).toEqual(['Tag 1']);
  });
});

describe('eventTime und eventIcon', () => {
  it('zeigt Beginn, Spanne oder Ende am nächsten Tag', () => {
    expect(eventTime(ev(1, '2026-03-14T15:00'))).toBe('15:00');
    expect(eventTime({ starts_at: new Date('2026-03-14T08:12').toISOString(), ends_at: new Date('2026-03-14T12:31').toISOString() })).toBe('08:12 – 12:31');
    expect(eventTime({ starts_at: new Date('2026-03-14T22:00').toISOString(), ends_at: new Date('2026-03-15T06:30').toISOString() })).toMatch(/^22:00 – .*15\. März, 06:30$/);
  });
  it('„Unterwegs“ nimmt das Verkehrsmittel der Reise', () => {
    expect(eventIcon('TRANSPORT', 'TRAIN')).toBe('train');
    expect(eventIcon('TRANSPORT', '')).toBe('train');
    expect(eventIcon('STAY', 'FLIGHT')).toBe('bed');
  });
});

describe('cancellationInfo', () => {
  it('rechnet die Tage bis zur Frist und markiert die letzten 14 Tage', () => {
    expect(cancellationInfo(trip({ free_cancellation_until: '2026-03-10' }), '2026-03-02')).toMatchObject({ days: 8, status: 'noch 8 Tage', soon: true, passed: false });
    expect(cancellationInfo(trip({ free_cancellation_until: '2026-03-10' }), '2026-03-10')).toMatchObject({ days: 0, status: 'heute letzter Tag', soon: true });
    expect(cancellationInfo(trip({ free_cancellation_until: '2026-03-10' }), '2026-02-01')).toMatchObject({ soon: false, passed: false });
    expect(cancellationInfo(trip({ free_cancellation_until: '2026-03-10' }), '2026-03-12')).toMatchObject({ status: 'abgelaufen', soon: false, passed: true });
  });
  it('ohne Frist oder bei abgesagten und abgeschlossenen Reisen: nichts', () => {
    expect(cancellationInfo(trip({}), '2026-03-02')).toBeNull();
    expect(cancellationInfo(trip({ free_cancellation_until: '2026-03-10', status: 'CANCELLED' }), '2026-03-02')).toBeNull();
    expect(cancellationInfo(trip({ free_cancellation_until: '2026-03-10', status: 'DONE' }), '2026-03-02')).toBeNull();
  });
});
