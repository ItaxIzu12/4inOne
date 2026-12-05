import { TripBooking } from '../data/travel-api.service';
import { archiveStats, checkinInfo, dayShift, durationLabel, flightJourneys, flightMinutes, journeyTitle, layoverBetween } from './flight-logic';
import { localCandidates, localTimeKind, zonedToIso } from './trip-time';

let nextId = 1;
/** Flug mit Ortszeiten; Zeitpunkte wie im Backend aus Ortszeit + Zone. */
function flight(extra: Partial<TripBooking> & { from?: string; to?: string }): TripBooking {
  const { from = 'FRA', to = 'HND', ...rest } = extra;
  const f = {
    id: nextId++, trip: 1, kind: 'FLIGHT', title: '', status: 'BOOKED', provider: '', start_date: '2027-08-10', start_time: '13:25',
    start_tz: 'Europe/Berlin', end_date: '2027-08-11', end_time: '08:50', end_tz: 'Asia/Tokyo', from_place: from, to_place: to,
    address: '', reference_hint: '', has_reference: false, free_cancellation_until: null, cost_amount: null, cost_currency: '', note: '',
    visibility: 'TRIP', mine: true, starts_at: '', ends_at: null, ...rest,
  } as TripBooking;
  f.starts_at = zonedToIso(f.start_date, f.start_time, f.start_tz, !!f.start_fold);
  f.ends_at = f.end_date ? zonedToIso(f.end_date, f.end_time, f.end_tz || f.start_tz, !!f.end_fold) : null;
  return f;
}

describe('Ortszeit an Tagen der Zeitumstellung (trip-time)', () => {
  it('erkennt Lücke, doppelte und normale Ortszeit', () => {
    expect(localTimeKind('2026-03-29', '02:30', 'Europe/Berlin')).toEqual({ kind: 'gap' });
    expect(localTimeKind('2026-10-25', '02:30', 'Europe/Berlin')).toEqual({ kind: 'ambiguous', offsets: ['UTC+02:00', 'UTC+01:00'] });
    expect(localTimeKind('2026-10-25', '03:30', 'Europe/Berlin')).toEqual({ kind: 'ok' });
    expect(localTimeKind('2026-03-08', '02:15', 'America/New_York')).toEqual({ kind: 'gap' });
    expect(localTimeKind('2026-08-10', '02:30', 'Asia/Tokyo')).toEqual({ kind: 'ok' });
    expect(localTimeKind('2026-10-25', null, 'Europe/Berlin')).toEqual({ kind: 'ok' });
  });
  it('wählt bei doppelter Ortszeit das erste oder zweite Vorkommen', () => {
    expect(localCandidates('2026-10-25', '02:30', 'Europe/Berlin').map((t) => new Date(t).toISOString())).toEqual([
      '2026-10-25T00:30:00.000Z', '2026-10-25T01:30:00.000Z']);
    expect(zonedToIso('2026-10-25', '02:30', 'Europe/Berlin')).toBe('2026-10-25T00:30:00.000Z');
    expect(zonedToIso('2026-10-25', '02:30', 'Europe/Berlin', true)).toBe('2026-10-25T01:30:00.000Z');
    expect(zonedToIso('2026-08-10', '13:25', 'Europe/Berlin', true)).toBe('2026-08-10T11:25:00.000Z');
  });
});

describe('Flüge (flight-logic)', () => {
  it('Dauer aus den Zeitpunkten, Datumswechsel als Kalendertage', () => {
    const f = flight({});
    expect(flightMinutes(f)).toBe(745);
    expect(durationLabel(745)).toBe('12 Std. 25 Min.');
    expect(durationLabel(45)).toBe('45 Min.');
    expect(durationLabel(180)).toBe('3 Std.');
    expect(durationLabel(null)).toBe('');
    expect(dayShift(f)).toBe(1);
    // Westwärts: Ankunft nach Ortsuhr früher, Dauer trotzdem richtig
    const west = flight({ to: 'JFK', start_time: '10:30', end_date: '2027-08-10', end_time: '13:05', end_tz: 'America/New_York' });
    expect([flightMinutes(west), dayShift(west)]).toEqual([515, 0]);
    // Nacht der Zeitumstellung
    const night = flight({ from: 'JFK', to: 'FRA', start_date: '2026-10-24', start_time: '22:00', start_tz: 'America/New_York',
      end_date: '2026-10-25', end_time: '11:00', end_tz: 'Europe/Berlin' });
    expect(flightMinutes(night)).toBe(480);
    expect(flightMinutes(flight({ end_time: null }))).toBeNull();
  });

  it('Anschlüsse: gleicher Flughafen, 0–24 Std., gleiche Reise, nicht storniert, kein Wechsel Hin/Rück', () => {
    const a = flight({ to: 'DOH', start_time: '10:00', end_date: '2027-08-10', end_time: '17:30', end_tz: 'Asia/Qatar', flight_leg: 'OUTBOUND' });
    const b = flight({ from: 'DOH', start_time: '19:45', start_tz: 'Asia/Qatar', end_time: '11:15', flight_leg: 'OUTBOUND' });
    expect(layoverBetween(a, b)).toEqual({ airport: 'DOH', minutes: 135 });
    expect(layoverBetween(a, { ...b, from_place: 'DXB' })).toBeNull();
    expect(layoverBetween(a, { ...b, trip: 2 })).toBeNull();
    expect(layoverBetween(a, { ...b, status: 'CANCELLED' })).toBeNull();
    expect(layoverBetween(a, { ...b, flight_leg: 'RETURN' })).toBeNull();
    expect(layoverBetween({ ...a, end_time: null }, b)).toBeNull();
    const late = flight({ from: 'DOH', start_date: '2027-08-12', start_time: '19:45', start_tz: 'Asia/Qatar', end_date: '2027-08-13' });
    expect(layoverBetween(a, late)).toBeNull();
  });

  it('gruppiert Segmente zu Verbindungen in zeitlicher Reihenfolge', () => {
    const back = flight({ from: 'HND', to: 'FRA', start_date: '2027-08-19', start_time: '11:30', start_tz: 'Asia/Tokyo', end_date: '2027-08-19',
      end_time: '17:20', end_tz: 'Europe/Berlin', flight_leg: 'RETURN' });
    const b = flight({ from: 'DOH', start_time: '19:45', start_tz: 'Asia/Qatar', end_time: '11:15' });
    const a = flight({ to: 'DOH', start_time: '10:00', end_date: '2027-08-10', end_time: '17:30', end_tz: 'Asia/Qatar', flight_leg: 'OUTBOUND' });
    const journeys = flightJourneys([back, b, a]);
    expect(journeys.map((j) => j.segments.map((s) => s.id))).toEqual([[a.id, b.id], [back.id]]);
    expect(journeys.map(journeyTitle)).toEqual(['Hinflug · FRA → HND · 1 Umstieg', 'Rückflug · HND → FRA']);
    expect(journeys[0].layovers).toEqual([{ airport: 'DOH', minutes: 135 }]);
    expect(journeyTitle(flightJourneys([flight({ from: '', to: '' })])[0])).toBe('');
  });

  it('Check-in-Status nur aus eingetragenen Fristen – nie erfunden', () => {
    const now = Date.parse('2027-08-09T10:00:00Z');
    const none = checkinInfo(flight({}), now);
    expect(none.state).toBe('none');
    expect(none.title).toBe('Keine Check-in-Frist hinterlegt');
    expect(none.detail).not.toMatch(/Stunden/);
    const opens = zonedToIso('2027-08-09', '13:25', 'Europe/Berlin');
    const closes = zonedToIso('2027-08-10', '12:25', 'Europe/Berlin');
    const f = flight({ checkin_opens_at: opens, checkin_closes_at: closes, checkin_source: 'AIRLINE' });
    expect(checkinInfo(f, now)).toMatchObject({ state: 'upcoming', title: expect.stringContaining('13:25') });
    expect(checkinInfo(f, now).detail).toContain('laut Airline');
    expect(checkinInfo(f, Date.parse(opens) + 1).state).toBe('open');
    expect(checkinInfo(f, Date.parse(closes) + 1).state).toBe('closed');
    expect(checkinInfo({ ...f, checked_in_at: opens }, Date.parse(opens) + 1)).toMatchObject({ state: 'done', title: 'Eingecheckt' });
    expect(checkinInfo({ ...f, checkin_source: 'OWN' }, now).detail).toContain('eigene Erinnerung');
  });

  it('Flugarchiv: Anzahl, Flugzeit nur mit beiden Zeiten, Flughäfen, ohne Stornierte', () => {
    const rows = [flight({}), flight({ from: 'HND', to: 'FRA', end_time: null }), flight({ from: 'FRA', to: 'LIS', status: 'CANCELLED' })];
    expect(archiveStats(rows)).toEqual({ count: 2, minutes: 745, timed: 1, airports: 2 });
  });
});
