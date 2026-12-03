import { TripBooking } from '../data/travel-api.service';
import { bookingGaps, bookingMoments, bookingSpan, bookingTitle } from './booking-logic';
import { dayDiff, localParts, zonedClock, zonedToIso } from './trip-time';

function booking(extra: Partial<TripBooking>): TripBooking {
  return {
    id: 1, trip: 1, kind: 'OTHER', title: '', status: 'BOOKED', provider: '', start_date: '2027-08-11', start_time: null, start_tz: '',
    end_date: null, end_time: null, end_tz: '', starts_at: '2027-08-10T22:00:00.000Z', ends_at: null, from_place: '', to_place: '', address: '',
    reference_hint: '', has_reference: false, free_cancellation_until: null, cost_amount: null, cost_currency: '', note: '',
    visibility: 'TRIP', mine: true, ...extra,
  };
}

describe('Zeitzonen (trip-time)', () => {
  it('rechnet Ortszeit in einer Zone in einen Zeitpunkt und zurück – auch über die Sommerzeit', () => {
    expect(zonedToIso('2027-08-11', '13:25', 'Europe/Berlin')).toBe('2027-08-11T11:25:00.000Z'); // MESZ
    expect(zonedToIso('2027-01-11', '13:25', 'Europe/Berlin')).toBe('2027-01-11T12:25:00.000Z'); // MEZ
    expect(zonedToIso('2027-08-12', '08:10', 'Asia/Tokyo')).toBe('2027-08-11T23:10:00.000Z');
    expect(localParts('2027-08-11T23:10:00.000Z', 'Asia/Tokyo')).toEqual({ date: '2027-08-12', time: '08:10' });
    expect(dayDiff('2027-08-11', '2027-08-12')).toBe(1);
  });

  it('zeigt die Zone nur, wenn sie von der des Geräts abweicht', () => {
    expect(zonedClock('2027-08-11T11:25:00.000Z', 'Europe/Berlin', 'Europe/Berlin')).toBe('13:25');
    expect(zonedClock('2027-08-11T23:10:00.000Z', 'Asia/Tokyo', 'Europe/Berlin')).toMatch(/^08:10 \S+/);
  });
});

describe('Buchungen (booking-logic)', () => {
  const flight = booking({
    kind: 'FLIGHT', from_place: 'FRA', to_place: 'HND', start_time: '13:25', start_tz: 'Europe/Berlin', end_date: '2027-08-12',
    end_time: '08:10', end_tz: 'Asia/Tokyo', starts_at: '2027-08-11T11:25:00.000Z', ends_at: '2027-08-11T23:10:00.000Z',
  });

  it('Flug: Strecke als Titel, Ortszeiten mit „+1“', () => {
    expect(bookingTitle(flight)).toBe('FRA → HND');
    expect(bookingSpan(flight, 'Europe/Berlin')).toMatch(/^13:25 – 08:10 \S+ \+1$/);
  });

  it('Unterkunft wird zu Check-in und Check-out, Stornierte erscheinen nicht', () => {
    const stay = booking({ kind: 'STAY', title: 'Hotel Gracery', start_date: '2027-08-12', end_date: '2027-08-20', start_tz: 'Asia/Tokyo',
      end_tz: 'Asia/Tokyo', starts_at: '2027-08-11T15:00:00.000Z', ends_at: '2027-08-19T15:00:00.000Z' });
    const moments = bookingMoments(stay, 'Europe/Berlin');
    expect(moments.map((m) => [m.title, m.day, m.time])).toEqual([
      ['Check-in Hotel Gracery', '2027-08-12', ''],
      ['Check-out Hotel Gracery', '2027-08-20', ''],
    ]);
    expect(bookingMoments({ ...stay, status: 'CANCELLED' })).toEqual([]);
  });

  it('der Tag eines Flugs ist der Abflugtag in Ortszeit des Abflugs', () => {
    expect(bookingMoments(flight, 'America/New_York')[0].day).toBe('2027-08-11');
  });

  it('nennt fehlende und unbestätigte Angaben statt sie zu raten', () => {
    expect(bookingGaps(booking({ kind: 'STAY', status: 'PLANNED', title: 'Hotel' }))).toEqual(['noch nicht gebucht', 'Check-in-Zeit fehlt', 'Adresse fehlt']);
    expect(bookingGaps({ ...flight, end_time: null })).toEqual(['Ankunft fehlt', 'Buchungsnummer fehlt']);
    expect(bookingGaps({ ...flight, has_reference: true })).toEqual([]);
  });
});
