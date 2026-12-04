import { TripStatus } from '../data/travel-api.service';
import {
  OPEN_STATUSES,
  TripDays,
  allowedStatuses,
  deriveLifecycle,
  isOpenTrip,
  lifecycleAction,
  transitionError,
  tripDays,
} from './trip-lifecycle';

/** Dieselbe Tabelle wie backend reisen/test_lifecycle.py – Frontend und Backend dürfen nie auseinanderlaufen. */
const D = '2027-06-10';
const TODAY: TripDays = { home: D, destination: D };
function d(offset: number): string {
  const x = new Date(`${D}T12:00:00Z`);
  x.setUTCDate(x.getUTCDate() + offset);
  return x.toISOString().slice(0, 10);
}

describe('Lebenszyklus: Ableitung', () => {
  const cases: [TripStatus | 'DRAFT', string | null, string | null, string][] = [
    ['DRAFT', null, null, 'draft'],
    ['PLANNED', null, null, 'draft'],
    ['PLANNED', d(1), d(5), 'planned'],
    ['CONFIRMED', d(1), d(5), 'planned'],
    ['PLANNED', d(0), d(5), 'ongoing'],
    ['PLANNED', d(-5), d(0), 'ongoing'],
    ['PLANNED', d(0), d(0), 'ongoing'],
    ['PLANNED', d(-1), d(-1), 'completed'],
    ['CONFIRMED', d(-9), d(-1), 'completed'],
    ['DONE', d(-3), d(3), 'completed'],
    ['CANCELLED', d(-3), d(3), 'cancelled'],
    ['CANCELLED', d(5), d(9), 'cancelled'],
    ['CANCELLED', d(-9), d(-5), 'cancelled'],
  ];
  for (const [status, start, end, expected] of cases) {
    it(`${status} ${start}–${end} → ${expected}`, () => {
      expect(deriveLifecycle(status, start, end, TODAY)).toBe(expected);
    });
  }

  it('Zeitzonen: beginnt mit dem früheren Ort, endet mit dem späteren', () => {
    expect(deriveLifecycle('PLANNED', d(1), d(4), { home: D, destination: d(1) })).toBe('ongoing');
    expect(deriveLifecycle('PLANNED', d(-3), D, { home: d(1), destination: D })).toBe('ongoing');
    expect(deriveLifecycle('PLANNED', d(-3), d(-1), { home: d(1), destination: D })).toBe('completed');
  });

  it('tripDays: ohne Zone oder mit kaputter Zone gilt das Gerät', () => {
    expect(tripDays('', D)).toEqual(TODAY);
    expect(tripDays('Kein/Ort', D)).toEqual(TODAY);
    const far = tripDays('Pacific/Kiritimati', D, new Date('2027-06-10T12:00:00Z'));
    expect(far.home).toBe(D);
    expect([D, d(1)]).toContain(far.destination);
  });
});

describe('Lebenszyklus: Übergänge (vollständige Matrix)', () => {
  const stored: TripStatus[] = ['PLANNED', 'CONFIRMED', 'DONE', 'CANCELLED'];
  const when: Record<string, [string, string]> = { vorher: [d(3), d(6)], laufend: [d(-1), d(2)], vorbei: [d(-6), d(-2)] };
  const allowed = new Set<string>();
  const add = (a: TripStatus, b: TripStatus, ws: string[]) => ws.forEach((w) => allowed.add(`${a}>${b}@${w}`));
  const all = Object.keys(when);
  add('PLANNED', 'CONFIRMED', all);
  add('CONFIRMED', 'PLANNED', all);
  for (const a of OPEN_STATUSES) {
    add(a, 'DONE', ['laufend', 'vorbei']);
    add(a, 'CANCELLED', all);
  }
  for (const b of OPEN_STATUSES) {
    add('DONE', b, all);
    add('CANCELLED', b, ['vorher', 'laufend']);
  }
  for (const a of stored) {
    for (const b of stored) {
      if (a === b) continue;
      for (const w of all) {
        it(`${a} → ${b} (${w})`, () => {
          const [start, end] = when[w];
          expect(transitionError(a, b, start, end, TODAY) === null).toBe(allowed.has(`${a}>${b}@${w}`));
        });
      }
    }
  }

  it('Neue Reisen sind nur geplant oder bestätigt', () => {
    expect(transitionError(null, 'PLANNED', d(1), d(3), TODAY)).toBeNull();
    expect(transitionError(null, 'CONFIRMED', d(1), d(3), TODAY)).toBeNull();
    expect(transitionError(null, 'DONE', d(1), d(3), TODAY)).toBe('create');
    expect(transitionError(null, 'CANCELLED', d(1), d(3), TODAY)).toBe('create');
  });

  it('Abgeschlossen in die Zukunft verschoben ist ein Widerspruch', () => {
    expect(transitionError('DONE', 'DONE', d(2), d(4), TODAY)).toBe('done_before_start');
    expect(transitionError('DONE', 'DONE', d(-2), d(2), TODAY)).toBeNull();
  });
});

describe('Lebenszyklus: Auswahl und Aktionen', () => {
  const trip = (status: TripStatus, start: number, end: number) => ({ status, start_date: d(start), end_date: d(end) });

  it('Auswahl: aktueller Status zuerst, nur Mögliches; Backend-Antwort hat Vorrang', () => {
    expect(allowedStatuses(trip('PLANNED', 3, 5), D)).toEqual(['PLANNED', 'CONFIRMED', 'CANCELLED']);
    expect(allowedStatuses(trip('PLANNED', -1, 2), D)).toEqual(['PLANNED', 'CONFIRMED', 'DONE', 'CANCELLED']);
    expect(allowedStatuses(trip('CANCELLED', -6, -2), D)).toEqual(['CANCELLED']);
    expect(allowedStatuses({ ...trip('PLANNED', 3, 5), allowed_statuses: ['PLANNED'] }, D)).toEqual(['PLANNED']);
    expect(allowedStatuses(null, D)).toEqual(['PLANNED', 'CONFIRMED']);
  });

  it('Aktion je Zustand', () => {
    expect(lifecycleAction(trip('PLANNED', 3, 5), D)).toBeNull();
    expect(lifecycleAction(trip('CONFIRMED', -1, 2), D)?.status).toBe('DONE');
    expect(lifecycleAction(trip('PLANNED', -6, -2), D)).toBeNull(); // per Kalender vorbei: nichts zu tun
    expect(lifecycleAction(trip('DONE', -1, 2), D)?.label).toBe('Abschluss zurücknehmen');
    expect(lifecycleAction(trip('DONE', -6, -2), D)).toBeNull(); // ohnehin vorbei: Zurücknehmen änderte nichts
    expect(lifecycleAction(trip('CANCELLED', 3, 5), D)?.label).toBe('Wieder aufnehmen');
    expect(lifecycleAction(trip('CANCELLED', -6, -2), D)).toBeNull(); // erst neuer Zeitraum
  });

  it('Offen für Erinnerungen und Offline: nur geplant oder laufend', () => {
    expect(isOpenTrip(trip('PLANNED', 3, 5), D)).toBe(true);
    expect(isOpenTrip(trip('CONFIRMED', -1, 1), D)).toBe(true);
    expect(isOpenTrip(trip('PLANNED', -6, -2), D)).toBe(false);
    expect(isOpenTrip(trip('DONE', -1, 2), D)).toBe(false);
    expect(isOpenTrip(trip('CANCELLED', 3, 5), D)).toBe(false);
  });
});
