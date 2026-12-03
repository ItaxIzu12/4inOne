import { IconName } from '../../../shared/ui/icons/app-icon';
import { BookingKind, BookingStatus, TripBooking, TripEventKind } from '../data/travel-api.service';
import { dayDiff, deviceZone, localParts, zonedClock } from './trip-time';

/** Buchungen (Reisen V2 Stufe 2, docs/reisen/REISEN_PRODUCT_SPECIFICATION.md § 4.3) – reine Logik, ohne Angular. */

export const BOOKING_META: Record<BookingKind, { label: string; plural: string; icon: IconName; eventKind: TripEventKind }> = {
  STAY: { label: 'Unterkunft', plural: 'Unterkünfte', icon: 'bed', eventKind: 'STAY' },
  FLIGHT: { label: 'Flug', plural: 'Flüge', icon: 'travel', eventKind: 'TRANSPORT' },
  TRAIN: { label: 'Zugfahrt', plural: 'Zugfahrten', icon: 'train', eventKind: 'TRANSPORT' },
  CAR_RENTAL: { label: 'Mietwagen', plural: 'Mietwagen', icon: 'car', eventKind: 'TRANSPORT' },
  TRANSFER: { label: 'Transfer', plural: 'Transfers', icon: 'bus', eventKind: 'TRANSPORT' },
  ACTIVITY: { label: 'Aktivität', plural: 'Aktivitäten', icon: 'ticket', eventKind: 'ACTIVITY' },
  OTHER: { label: 'Sonstiges', plural: 'Sonstiges', icon: 'map-pin', eventKind: 'OTHER' },
};
export const BOOKING_ORDER: BookingKind[] = ['STAY', 'FLIGHT', 'TRAIN', 'CAR_RENTAL', 'TRANSFER', 'ACTIVITY', 'OTHER'];

export const BOOKING_STATUS: Record<BookingStatus, { label: string; tone: 'gray' | 'blue' | 'green' | 'red' }> = {
  PLANNED: { label: 'Geplant', tone: 'gray' },
  BOOKED: { label: 'Gebucht', tone: 'blue' },
  CONFIRMED: { label: 'Bestätigt', tone: 'green' },
  CANCELLED: { label: 'Storniert', tone: 'red' },
};

/** Welche Felder eine Art braucht (wie backend BOOKING_REQUIRED) und wie sie im Formular heißen. */
export const BOOKING_FIELDS: Record<BookingKind, { from?: string; to?: string; title: string; start: string; end?: string; needsTime: boolean; needsEnd: boolean; endNeedsTime?: boolean }> = {
  STAY: { title: 'Name der Unterkunft', start: 'Check-in', end: 'Check-out', needsTime: false, needsEnd: true },
  FLIGHT: { from: 'Abflughafen', to: 'Zielflughafen', title: 'Bezeichnung (optional)', start: 'Abflug (Ortszeit)', end: 'Ankunft (Ortszeit)', needsTime: true, needsEnd: false },
  TRAIN: { from: 'Von', to: 'Nach', title: 'Bezeichnung (optional)', start: 'Abfahrt (Ortszeit)', end: 'Ankunft (Ortszeit)', needsTime: true, needsEnd: false },
  CAR_RENTAL: { from: 'Abholung', to: 'Rückgabe (optional, sonst wie Abholung)', title: 'Bezeichnung (optional)', start: 'Abholung', end: 'Rückgabe', needsTime: true, needsEnd: true, endNeedsTime: true },
  TRANSFER: { from: 'Von', to: 'Nach', title: 'Bezeichnung (optional)', start: 'Abholung (Ortszeit)', needsTime: true, needsEnd: false },
  ACTIVITY: { title: 'Was?', start: 'Datum', needsTime: false, needsEnd: false },
  OTHER: { title: 'Was?', start: 'Datum', needsTime: false, needsEnd: false },
};

/** Überschrift einer Buchung: Titel, sonst „FRA → HND“ bzw. die Art. */
export function bookingTitle(b: Pick<TripBooking, 'kind' | 'title' | 'from_place' | 'to_place'>): string {
  if (b.title.trim() && b.kind !== 'FLIGHT' && b.kind !== 'TRAIN' && b.kind !== 'TRANSFER') return b.title.trim();
  if (b.from_place && b.to_place && b.from_place !== b.to_place) return `${b.from_place} → ${b.to_place}`;
  return b.title.trim() || b.from_place || BOOKING_META[b.kind].label;
}

/** Ortszeit einer Grenze (Beginn/Ende) als Text: „Mo., 11. Aug. · 13:25 MEZ“, ohne Uhrzeit nur das Datum. */
export function bookingWhen(date: string, time: string | null, iso: string | null, zone: string, device = deviceZone()): string {
  const day = new Date(`${date}T12:00:00Z`).toLocaleDateString('de-DE', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
  if (!time || !iso) return day;
  return `${day} · ${zone ? zonedClock(iso, zone, device) : time}`;
}

/** „13:25 – 08:10 +1“ für Fahrten; Tage relativ zum Beginn in Ortszeit. */
export function bookingSpan(b: TripBooking, device = deviceZone()): string {
  if (!b.start_time) return '';
  const start = b.start_tz ? zonedClock(b.starts_at, b.start_tz, device) : b.start_time;
  if (!b.end_time || !b.end_date || !b.ends_at) return start;
  const end = b.end_tz ? zonedClock(b.ends_at, b.end_tz, device) : b.end_time;
  const diff = dayDiff(b.start_date, b.end_date);
  return `${start} – ${end}${diff > 0 ? ` +${diff}` : diff < 0 ? ` −${-diff}` : ''}`;
}

/** Fehlende oder unbestätigte Angaben – sichtbar statt geraten (Spezifikation § 4.3). */
export function bookingGaps(b: TripBooking): string[] {
  const gaps: string[] = [];
  if (b.status === 'PLANNED') gaps.push('noch nicht gebucht');
  if (b.kind === 'STAY' && !b.start_time) gaps.push('Check-in-Zeit fehlt');
  if ((b.kind === 'FLIGHT' || b.kind === 'TRAIN') && !b.end_time) gaps.push('Ankunft fehlt');
  if (b.kind === 'STAY' && !b.address.trim()) gaps.push('Adresse fehlt');
  if (b.status !== 'PLANNED' && b.status !== 'CANCELLED' && !b.has_reference && b.kind !== 'ACTIVITY' && b.kind !== 'OTHER') gaps.push('Buchungsnummer fehlt');
  return gaps;
}

/** Ein Eintrag im Ablauf, abgeleitet aus einer Buchung (nicht gespeichert, eine Quelle: die Buchung). */
export interface BookingMoment {
  key: string;
  booking: TripBooking;
  /** Tag in Ortszeit („YYYY-MM-DD“) */
  day: string;
  /** Sortierschlüssel (Zeitpunkt) */
  sort: string;
  title: string;
  time: string;
  kind: TripEventKind;
  icon: IconName;
  meta: string;
}

/** Unterkunft → Check-in und Check-out, Mietwagen → Abholung und Rückgabe, Fahrten und Aktivitäten → ein Eintrag.
 * Stornierte Buchungen erscheinen nicht im Ablauf. */
export function bookingMoments(b: TripBooking, device = deviceZone()): BookingMoment[] {
  if (b.status === 'CANCELLED') return [];
  const meta = BOOKING_META[b.kind];
  const startZone = b.start_tz || device;
  const endZone = b.end_tz || startZone;
  const startDay = b.start_time ? localParts(b.starts_at, startZone).date : b.start_date;
  const clock = (iso: string, zone: string, time: string | null) => (time ? zonedClock(iso, zone, device) : '');
  const base = { booking: b, kind: meta.eventKind, icon: meta.icon };
  const place = (...parts: string[]) => parts.filter((p) => p?.trim()).join(' · ');
  if (b.kind === 'STAY') {
    const out: BookingMoment[] = [{ ...base, key: `b${b.id}-in`, day: startDay, sort: b.starts_at, title: `Check-in ${b.title}`,
      time: clock(b.starts_at, startZone, b.start_time), meta: place(b.address) }];
    if (b.end_date && b.ends_at) {
      out.push({ ...base, key: `b${b.id}-out`, day: b.end_time ? localParts(b.ends_at, endZone).date : b.end_date, sort: b.ends_at,
        title: `Check-out ${b.title}`, time: clock(b.ends_at, endZone, b.end_time), meta: '' });
    }
    return out;
  }
  if (b.kind === 'CAR_RENTAL') {
    const label = b.title.trim() && b.title.trim() !== 'Mietwagen' ? `Mietwagen ${b.title.trim()}` : 'Mietwagen';
    const out: BookingMoment[] = [{ ...base, key: `b${b.id}-pick`, day: startDay, sort: b.starts_at, title: `${label} abholen`,
      time: clock(b.starts_at, startZone, b.start_time), meta: place(b.from_place, b.provider) }];
    if (b.end_date && b.ends_at) {
      out.push({ ...base, key: `b${b.id}-drop`, day: b.end_time ? localParts(b.ends_at, endZone).date : b.end_date, sort: b.ends_at,
        title: `${label} zurückgeben`, time: clock(b.ends_at, endZone, b.end_time), meta: place(b.to_place || b.from_place) });
    }
    return out;
  }
  return [{ ...base, key: `b${b.id}`, day: startDay, sort: b.starts_at, title: bookingTitle(b), time: bookingSpan(b, device),
    meta: place(b.kind === 'ACTIVITY' || b.kind === 'OTHER' ? b.from_place || b.address : '', b.provider) }];
}
