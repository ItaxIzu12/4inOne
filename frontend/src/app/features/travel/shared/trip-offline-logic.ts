import { TravelDocument, Trip, TripBooking, TripEvent } from '../data/travel-api.service';
import { isManual, isOpenTrip } from './trip-lifecycle';

/**
 * Offline-Kopie (Reisen V2 Stufe 7, Spezifikation § 7) – die reinen Regeln, ohne Browser-Speicher (der steht in
 * trip-offline.ts). Nur auf Wunsch je Gerät, nur eigene bzw. lesbare Daten, nie Buchungsnummern im Klartext (die API
 * liefert ohnehin nur die gekürzte Fassung), nach der Reise und beim Abmelden gelöscht.
 */

/** Eine Reise, wie sie offline liegt: die Reise selbst, Ablauf und Buchungen (inkl. Flüge) zum Zeitpunkt `savedAt`. */
export interface OfflineTrip {
  id: number;
  savedAt: string;
  trip: Trip;
  events: TripEvent[];
  bookings: TripBooking[];
}

/** Ein Dokument mit Datei, offline markiert. `tripEnd`: gehört es zu einer Reise, endet die Kopie mit ihr. */
export interface OfflineDocument {
  id: number;
  savedAt: string;
  meta: TravelDocument;
  tripEnd: string | null;
  size: number;
  type: string;
  blob: Blob;
}

/** Höchstens so viel Platz belegen offline gespeicherte Dokumente auf einem Gerät. */
export const OFFLINE_DOCS_LIMIT = 50 * 1024 * 1024;

function dayAfter(iso: string): string {
  const d = new Date(`${iso.slice(0, 10)}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

/** Eine Reise kann offline gehen, solange sie nicht vorbei oder abgesagt ist. */
export function canKeepOffline(trip: Pick<Trip, 'start_date' | 'end_date' | 'status'> & { timezone?: string }, today: string): boolean {
  return isOpenTrip(trip, today);
}

/** Abgelaufen: ab dem zweiten Tag nach Reiseende (der Rückreisetag und der Tag danach bleiben). */
export function tripCopyExpired(copy: Pick<OfflineTrip, 'trip'>, today: string): boolean {
  // Storniert oder vorzeitig beendet: sofort; sonst ab dem zweiten Tag nach dem Ende
  return isManual(copy.trip.status) || dayAfter(copy.trip.end_date) < today;
}
export function docCopyExpired(copy: Pick<OfflineDocument, 'tripEnd'>, today: string): boolean {
  return !!copy.tripEnd && dayAfter(copy.tripEnd) < today;
}

/** Passt ein weiteres Dokument dieser Größe noch in den Offline-Speicher? */
export function fitsOffline(used: number, size: number): boolean {
  return used + size <= OFFLINE_DOCS_LIMIT;
}

/** „Offline-Stand von heute, 08:12“ / „von gestern, 19:40“ / „vom 28.11., 07:05“. */
export function offlineStand(savedAt: string, now: Date = new Date()): string {
  const saved = new Date(savedAt);
  const time = saved.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
  const day = (d: Date) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (day(saved) === day(now)) return `Offline-Stand von heute, ${time}`;
  if (day(saved) === day(yesterday)) return `Offline-Stand von gestern, ${time}`;
  return `Offline-Stand vom ${saved.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit' })}, ${time}`;
}

/** Nur was offline gebraucht wird: abgesagte Buchungen und Schreib-Felder fallen weg; die Nummer bleibt gekürzt. */
export function offlineBookings(bookings: TripBooking[]): TripBooking[] {
  return bookings
    .filter((b) => b.status !== 'CANCELLED')
    .map((b) => {
      const copy: TripBooking = { ...b };
      delete copy.reference;
      return copy;
    });
}

/** Heute auf diesem Gerät als „JJJJ-MM-TT“. */
export function localToday(now: Date = new Date()): string {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}
