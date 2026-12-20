import { describe, expect, it } from 'vitest';
import { Trip, TripBooking, TripEvent } from '../data/travel-api.service';
import { bookingMoments } from './booking-logic';
import { durationText, eventDuration, moveUntimed, overlaps, stayNights, stayNightsText, travelDuration } from './planning-logic';
import { itinerary } from './travel-logic';

// Planung, Unterkünfte, Transport (05.12.2026): docs/travel/TRAVEL_PLANNING_SYSTEM.md und Geschwister

const TRIP = { start_date: '2027-04-01', end_date: '2027-04-04' } as Pick<Trip, 'start_date' | 'end_date'>;

function ev(id: number, extra: Partial<TripEvent>): TripEvent {
  return { id, trip: 1, title: `Punkt ${id}`, kind: 'ACTIVITY', starts_at: '2027-04-02T01:00:00Z', ends_at: null, location: '', note: '',
    timezone: 'Asia/Tokyo', local: null, ...extra };
}
function booking(id: number, extra: Partial<TripBooking>): TripBooking {
  return { id, trip: 1, kind: 'TRAIN', title: '', status: 'BOOKED', provider: '', start_date: '2027-04-02', start_time: '10:00',
    start_tz: 'Asia/Tokyo', end_date: null, end_time: null, end_tz: '', starts_at: '2027-04-02T01:00:00Z', ends_at: null,
    from_place: 'Tokio', to_place: 'Kyoto', address: '', reference_hint: '', has_reference: false, free_cancellation_until: null,
    cost_amount: null, cost_currency: '', note: '', visibility: 'TRIP', mine: true, ...extra };
}

describe('Unterkünfte: Nächte', () => {
  it('rechnet Nächte aus Check-in- und Check-out-Tag', () => {
    expect(stayNights({ start_date: '2027-04-01', end_date: '2027-04-04' })).toBe(3);
    expect(stayNights({ start_date: '2027-03-30', end_date: '2027-04-02' })).toBe(3); // über den Monatswechsel
    expect(stayNights({ start_date: '2027-03-27', end_date: '2027-03-29' })).toBe(2); // Zeitumstellung Europa
    expect(stayNights({ start_date: '2027-04-01', end_date: null })).toBeNull();
    expect(stayNightsText({ start_date: '2027-04-01', end_date: '2027-04-02' })).toBe('1 Nacht (Do., 1. Apr. – Fr., 2. Apr.)');
    expect(stayNightsText({ start_date: '2027-04-01', end_date: '2027-04-01' })).toMatch(/^Tagesaufenthalt/);
  });
});

describe('Dauer', () => {
  it('formatiert Minuten, Stunden und Tage', () => {
    expect(durationText(45 * 60_000)).toBe('45 Min.');
    expect(durationText((2 * 60 + 5) * 60_000)).toBe('2 Std. 5 Min.');
    expect(durationText(27 * 3_600_000)).toBe('1 Tag 3 Std.');
    expect(durationText(0)).toBe('');
  });

  it('Fahrt über Zeitzonen: echte Dauer aus den Zeitpunkten', () => {
    // Fähre Dover 10:00 (London) → Calais 12:30 (Paris) = 1 Std. 30 Min.
    const ferry = booking(1, { kind: 'FERRY', start_time: '10:00', end_time: '12:30', end_date: '2027-04-02',
      starts_at: '2027-04-02T09:00:00Z', ends_at: '2027-04-02T10:30:00Z', start_tz: 'Europe/London', end_tz: 'Europe/Paris' });
    expect(travelDuration(ferry)).toBe('1 Std. 30 Min.');
    expect(travelDuration(booking(2, { end_time: null }))).toBe('');
  });

  it('Programmpunkt ohne Uhrzeit hat keine Dauer', () => {
    expect(eventDuration({ starts_at: '2027-04-02T01:00:00Z', ends_at: '2027-04-02T03:00:00Z' })).toBe('2 Std.');
    expect(eventDuration({ starts_at: '2027-04-02T01:00:00Z', ends_at: null, untimed: true })).toBe('');
  });
});

describe('Überschneidungen', () => {
  const at = (h: number, m = 0) => Date.UTC(2027, 3, 2, h, m);
  it('findet sich überlappende Zeiträume und Zeitpunkte darin, nie bloß angrenzende', () => {
    const result = overlaps([
      { key: 'a', title: 'Zug', start: at(9), end: at(12) },
      { key: 'b', title: 'Museum', start: at(11), end: at(13) },
      { key: 'c', title: 'Mittag', start: at(12), end: at(13) }, // überschneidet nur das Museum
      { key: 'd', title: 'Anruf', start: at(10), end: at(10) }, // Zeitpunkt im Zug
      { key: 'e', title: 'Abendessen', start: at(19), end: at(21) },
    ]);
    expect(result.get('a')).toEqual(['Anruf', 'Museum']);
    expect(result.get('b')).toEqual(['Zug', 'Mittag']);
    expect(result.get('c')).toEqual(['Museum']);
    expect(result.get('d')).toEqual(['Zug']);
    expect(result.has('e')).toBe(false);
  });

  it('zwei Zeitpunkte zur selben Minute sind keine Überschneidung', () => {
    expect(overlaps([
      { key: 'a', title: 'Treffpunkt', start: at(9), end: at(9) },
      { key: 'b', title: 'Abfahrt', start: at(9), end: at(9) },
    ]).size).toBe(0);
  });
});

describe('Reihenfolge ohne Uhrzeit', () => {
  it('tauscht mit dem Nachbarn und meldet nur geänderte Positionen', () => {
    const day = [ev(1, { untimed: true, position: 0 }), ev(2, { untimed: true, position: 1 }), ev(3, { untimed: true, position: 2 }), ev(4, {})];
    expect(moveUntimed(day, 3, -1)).toEqual([{ id: 3, position: 1 }, { id: 2, position: 2 }]);
    expect(moveUntimed(day, 1, -1)).toEqual([]); // schon oben
    expect(moveUntimed(day, 4, 1)).toEqual([]); // mit Uhrzeit: keine Reihenfolge
  });
});

describe('gemeinsamer Reiseablauf', () => {
  it('Flug, Unterkunft, Fahrt und Aktivitäten chronologisch; ohne Uhrzeit oben; Überschneidung als Hinweis', () => {
    const local = (d: string, t: string | null) => ({ start_date: d, start_time: t, end_date: null, end_time: null }) as TripEvent['local'];
    const events = [
      ev(1, { title: 'Markt', untimed: true, position: 1, starts_at: '2027-04-02T03:00:00Z', local: local('2027-04-02', null) }),
      ev(2, { title: 'Tempel', untimed: true, position: 0, starts_at: '2027-04-02T03:00:00Z', local: local('2027-04-02', null) }),
      // 11:00–13:00 Tokio: überschneidet die Zugfahrt 10:00–12:15
      ev(3, { title: 'Teezeremonie', starts_at: '2027-04-02T02:00:00Z', ends_at: '2027-04-02T04:00:00Z',
        local: { start_date: '2027-04-02', start_time: '11:00', end_date: '2027-04-02', end_time: '13:00' } }),
    ];
    const bookings = [
      booking(10, { kind: 'TRAIN', title: 'Shinkansen', end_date: '2027-04-02', end_time: '12:15', ends_at: '2027-04-02T03:15:00Z', end_tz: 'Asia/Tokyo' }),
      // Ryokan-Check-in 15:00 fällt in nichts hinein und wird nie als Überschneidung gemeldet
      booking(11, { kind: 'STAY', title: 'Ryokan', stay_type: 'RYOKAN', start_time: '15:00', starts_at: '2027-04-02T06:00:00Z',
        end_date: '2027-04-04', end_time: '10:00', ends_at: '2027-04-04T01:00:00Z', end_tz: 'Asia/Tokyo', from_place: '', to_place: '' }),
      booking(12, { kind: 'FLIGHT', from_place: 'FRA', to_place: 'HND', start_date: '2027-04-01', start_time: '13:25', start_tz: 'Europe/Berlin',
        starts_at: '2027-04-01T11:25:00Z' }),
    ];
    const days = itinerary(TRIP, events, '2027-03-01', bookings, 'Asia/Tokyo');
    const day2 = days.find((d) => d.key === '2027-04-02')!;
    expect(day2.entries.map((e) => e.title)).toEqual(['Tempel', 'Markt', 'Tokio → Kyoto', 'Teezeremonie', 'Check-in Ryokan']);
    expect(day2.entries.find((e) => e.title === 'Teezeremonie')?.overlaps).toEqual(['Tokio → Kyoto']);
    expect(day2.entries.find((e) => e.title === 'Tokio → Kyoto')?.overlaps).toEqual(['Teezeremonie']);
    expect(day2.entries.find((e) => e.title === 'Check-in Ryokan')?.overlaps).toBeUndefined();
    expect(day2.entries[0].time).toBe('');
    expect(days.find((d) => d.key === '2027-04-01')!.entries.map((e) => e.title)).toEqual(['FRA → HND']);
    expect(days.find((d) => d.key === '2027-04-04')!.entries.map((e) => e.title)).toEqual(['Check-out Ryokan']);
    // Jede Buchung erscheint genau einmal je Moment – keine doppelten Einträge
    const keys = days.flatMap((d) => d.entries.map((e) => e.key));
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('Fähre und Bus erscheinen als Fahrt mit Dauer', () => {
    const bus = booking(20, { kind: 'BUS', from_place: 'Kyoto', to_place: 'Osaka', end_date: '2027-04-02', end_time: '11:00',
      ends_at: '2027-04-02T02:00:00Z', end_tz: 'Asia/Tokyo' });
    const [moment] = bookingMoments(bus, 'Asia/Tokyo');
    expect(moment.title).toBe('Kyoto → Osaka');
    expect(moment.icon).toBe('bus');
    expect(moment.meta).toContain('1 Std.');
    expect(travelDuration(bus)).toBe('1 Std.');
  });
});
