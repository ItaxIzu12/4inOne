import { TripBooking } from '../data/travel-api.service';
import {
  OFFLINE_DOCS_LIMIT,
  canKeepOffline,
  docCopyExpired,
  fitsOffline,
  localToday,
  offlineBookings,
  offlineStand,
  tripCopyExpired,
} from './trip-offline-logic';

describe('trip-offline-logic', () => {
  const trip = (end_date: string, status = 'PLANNED') => ({ start_date: '2026-12-10', end_date, status }) as never;

  it('nimmt nur laufende oder kommende Reisen offline', () => {
    expect(canKeepOffline(trip('2026-12-03'), '2026-12-03')).toBe(true);
    expect(canKeepOffline(trip('2026-12-02'), '2026-12-03')).toBe(false);
    expect(canKeepOffline(trip('2026-12-20', 'CANCELLED'), '2026-12-03')).toBe(false);
    expect(canKeepOffline(trip('2026-12-20', 'DONE'), '2026-12-03')).toBe(false);
  });

  it('löscht die Kopie ab dem zweiten Tag nach Reiseende oder bei Absage', () => {
    expect(tripCopyExpired({ trip: trip('2026-12-01') }, '2026-12-02')).toBe(false);
    expect(tripCopyExpired({ trip: trip('2026-12-01') }, '2026-12-03')).toBe(true);
    expect(tripCopyExpired({ trip: trip('2026-12-30', 'CANCELLED') }, '2026-12-03')).toBe(true);
    // über den Monatswechsel
    expect(tripCopyExpired({ trip: trip('2026-11-30') }, '2026-12-01')).toBe(false);
  });

  it('Dokumente ohne Reise bleiben, mit Reise enden sie mit ihr', () => {
    expect(docCopyExpired({ tripEnd: null }, '2030-01-01')).toBe(false);
    expect(docCopyExpired({ tripEnd: '2026-12-01' }, '2026-12-02')).toBe(false);
    expect(docCopyExpired({ tripEnd: '2026-12-01' }, '2026-12-03')).toBe(true);
  });

  it('hält die 50-MB-Grenze ein', () => {
    expect(fitsOffline(0, OFFLINE_DOCS_LIMIT)).toBe(true);
    expect(fitsOffline(1, OFFLINE_DOCS_LIMIT)).toBe(false);
    expect(fitsOffline(40 * 1024 * 1024, 5 * 1024 * 1024)).toBe(true);
  });

  it('beschreibt den Stand in Worten', () => {
    const now = new Date(2026, 11, 3, 15, 0);
    expect(offlineStand(new Date(2026, 11, 3, 8, 12).toISOString(), now)).toBe('Offline-Stand von heute, 08:12');
    expect(offlineStand(new Date(2026, 11, 2, 19, 40).toISOString(), now)).toBe('Offline-Stand von gestern, 19:40');
    expect(offlineStand(new Date(2026, 10, 28, 7, 5).toISOString(), now)).toBe('Offline-Stand vom 28.11., 07:05');
  });

  it('speichert keine abgesagten Buchungen und keine Buchungsnummer', () => {
    const base = { id: 1, status: 'CONFIRMED', reference_hint: '••42', reference: 'ABC42' } as unknown as TripBooking;
    const out = offlineBookings([base, { ...base, id: 2, status: 'CANCELLED' } as TripBooking]);
    expect(out.length).toBe(1);
    expect(out[0].reference).toBeUndefined();
    expect(out[0].reference_hint).toBe('••42');
    expect(base.reference).toBe('ABC42');
  });

  it('kennt das heutige Datum dieses Geräts', () => {
    expect(localToday(new Date(2026, 0, 5, 23, 59))).toBe('2026-01-05');
  });
});
