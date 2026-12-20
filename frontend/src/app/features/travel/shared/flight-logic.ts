import { TripBooking } from '../data/travel-api.service';
import { dayDiff, deviceZone, localParts, zoneAbbr } from './trip-time';

/**
 * Flight Management (05.12.2026, docs/travel/TRAVEL_FLIGHT_SYSTEM.md): reine Funktionen für Flugkarten, Anschlüsse,
 * Check-in-Status und Flugarchiv. Nichts wird ergänzt: fehlt eine Angabe, fehlt sie auch in der Anzeige.
 */

export type FlightLeg = 'OUTBOUND' | 'RETURN';
export const FLIGHT_LEG: Record<FlightLeg, string> = { OUTBOUND: 'Hinflug', RETURN: 'Rückflug' };
export type CheckinSource = 'AIRLINE' | 'OWN';
export const CHECKIN_SOURCE: Record<CheckinSource, string> = { AIRLINE: 'laut Airline', OWN: 'eigene Erinnerung' };
export const CABIN: Record<string, string> = { ECONOMY: 'Economy', PREMIUM_ECONOMY: 'Premium Economy', BUSINESS: 'Business', FIRST: 'First' };

/** Längster Abstand, der noch als Umstieg gilt (Anzeige-Regel, keine Airline-Regel). */
export const MAX_LAYOVER_MINUTES = 24 * 60;

/** „12 Std. 25 Min.“, „45 Min.“, „3 Std.“ – leer ohne Dauer. */
export function durationLabel(minutes: number | null | undefined): string {
  if (minutes === null || minutes === undefined || minutes < 0) return '';
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (!h) return `${m} Min.`;
  return m ? `${h} Std. ${m} Min.` : `${h} Std.`;
}

/** Flugdauer aus den beiden Zeitpunkten – nur wenn Abflug- und Ankunftszeit bekannt sind. */
export function flightMinutes(f: TripBooking): number | null {
  if (f.duration_minutes !== undefined && f.duration_minutes !== null) return f.duration_minutes;
  if (!f.start_time || !f.end_time || !f.ends_at) return null;
  return Math.round((Date.parse(f.ends_at) - Date.parse(f.starts_at)) / 60_000);
}

/** Kalendertage zwischen Abflug- und Ankunftstag (Ortszeit): 1 = „+1“. */
export function dayShift(f: TripBooking): number {
  return f.end_date ? dayDiff(f.start_date, f.end_date) : 0;
}

/** Eine Seite des Flugs: Uhrzeit, Zonenkürzel und Tag in Ortszeit. */
export interface FlightEnd {
  code: string;
  time: string;
  zone: string;
  day: string;
}
const dayFmt = (date: string) =>
  new Date(`${date}T12:00:00Z`).toLocaleDateString('de-DE', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });

export function departure(f: TripBooking): FlightEnd {
  const zone = f.start_tz || deviceZone();
  return { code: f.from_place || '', time: f.start_time ? f.start_time.slice(0, 5) : '', zone: f.start_time ? zoneAbbr(f.starts_at, zone) : '', day: dayFmt(f.start_date) };
}
export function arrival(f: TripBooking): FlightEnd {
  if (!f.end_date) return { code: f.to_place || '', time: '', zone: '', day: '' };
  const zone = f.end_tz || f.start_tz || deviceZone();
  return {
    code: f.to_place || '',
    time: f.end_time ? f.end_time.slice(0, 5) : '',
    zone: f.end_time && f.ends_at ? zoneAbbr(f.ends_at, zone) : '',
    day: dayFmt(f.end_date),
  };
}

export type CheckinState = 'none' | 'upcoming' | 'open' | 'closed' | 'done';
export interface CheckinInfo {
  state: CheckinState;
  title: string;
  detail: string;
}

function localWhen(iso: string, zone: string): string {
  const { date, time } = localParts(iso, zone);
  return `${dayFmt(date)} · ${time} ${zoneAbbr(iso, zone)}`;
}

/** Check-in-Status nur aus eingetragenen Fristen und „Eingecheckt“ – keine erfundenen Airline-Fristen. */
export function checkinInfo(f: TripBooking, now = Date.now()): CheckinInfo {
  const zone = f.start_tz || deviceZone();
  const source = f.checkin_source ? CHECKIN_SOURCE[f.checkin_source] : '';
  const withSource = (text: string) => (source ? `${text} · ${source}` : text);
  if (f.checked_in_at) return { state: 'done', title: 'Eingecheckt', detail: `markiert ${localWhen(f.checked_in_at, zone)}` };
  const opens = f.checkin_opens_at ? Date.parse(f.checkin_opens_at) : null;
  const closes = f.checkin_closes_at ? Date.parse(f.checkin_closes_at) : null;
  const departed = now >= Date.parse(f.starts_at);
  if (opens === null && closes === null) {
    return { state: 'none', title: 'Keine Check-in-Frist hinterlegt', detail: departed ? '' : 'Die Frist steht in der Buchungsbestätigung oder bei der Airline.' };
  }
  if ((closes !== null && now >= closes) || departed) return { state: 'closed', title: 'Check-in geschlossen', detail: source };
  if (opens !== null && now < opens) return { state: 'upcoming', title: `Check-in öffnet ${localWhen(f.checkin_opens_at!, zone)}`, detail: withSource(closes !== null ? `schließt ${localWhen(f.checkin_closes_at!, zone)}` : '').replace(/^ · /, '') };
  return { state: 'open', title: 'Check-in ist geöffnet', detail: withSource(closes !== null ? `bis ${localWhen(f.checkin_closes_at!, zone)}` : '').replace(/^ · /, '') };
}

/** Umstieg zwischen zwei Segmenten derselben Verbindung. */
export interface Layover {
  airport: string;
  minutes: number;
}
/** Eine Verbindung: ein Segment oder mehrere mit Umstiegen (abgeleitet, nicht gespeichert). */
export interface Journey {
  key: string;
  trip: number;
  leg: FlightLeg | '';
  segments: TripBooking[];
  /** layovers[i] liegt zwischen segments[i] und segments[i + 1] */
  layovers: Layover[];
}

const iata = (value: string) => value.trim().toUpperCase();

/** Umstieg, wenn derselbe Flughafen, beide Zeiten bekannt, gleiche Reise, nicht storniert, kein Wechsel Hin-/Rückflug
 * und 0 bis 24 Stunden dazwischen. Sonst null. */
export function layoverBetween(a: TripBooking, b: TripBooking): Layover | null {
  if (a.trip !== b.trip || a.status === 'CANCELLED' || b.status === 'CANCELLED') return null;
  if (!a.to_place || iata(a.to_place) !== iata(b.from_place)) return null;
  if (!a.end_time || !a.ends_at || !b.start_time) return null;
  if (a.flight_leg && b.flight_leg && a.flight_leg !== b.flight_leg) return null;
  const minutes = Math.round((Date.parse(b.starts_at) - Date.parse(a.ends_at)) / 60_000);
  return minutes >= 0 && minutes <= MAX_LAYOVER_MINUTES ? { airport: iata(a.to_place), minutes } : null;
}

/** Flüge (beliebige Reihenfolge) → Verbindungen in zeitlicher Reihenfolge. */
export function flightJourneys(flights: TripBooking[]): Journey[] {
  const sorted = [...flights].sort((a, b) => a.starts_at.localeCompare(b.starts_at) || a.id - b.id);
  const out: Journey[] = [];
  const lastOfTrip = new Map<number, Journey>();
  for (const f of sorted) {
    const open = lastOfTrip.get(f.trip);
    const layover = open ? layoverBetween(open.segments[open.segments.length - 1], f) : null;
    if (open && layover) {
      open.segments.push(f);
      open.layovers.push(layover);
      if (!open.leg && f.flight_leg) open.leg = f.flight_leg;
      continue;
    }
    const journey: Journey = { key: `j${f.id}`, trip: f.trip, leg: f.flight_leg || '', segments: [f], layovers: [] };
    out.push(journey);
    lastOfTrip.set(f.trip, journey);
  }
  return out;
}

/** „Hinflug · FRA → HND · 1 Umstieg“ (nur was bekannt ist). */
export function journeyTitle(j: Journey): string {
  const first = j.segments[0];
  const last = j.segments[j.segments.length - 1];
  const stops = j.layovers.length;
  return [
    j.leg ? FLIGHT_LEG[j.leg] : '',
    first.from_place && last.to_place ? `${iata(first.from_place)} → ${iata(last.to_place)}` : '',
    stops === 0 ? '' : stops === 1 ? '1 Umstieg' : `${stops} Umstiege`,
  ].filter((v) => !!v).join(' · ');
}

/** Persönliches Flugarchiv: Anzahl, Flugzeit (nur Flüge mit beiden Zeiten), verschiedene Flughäfen. Ohne Stornierte. */
export function archiveStats(flights: TripBooking[]): { count: number; minutes: number; timed: number; airports: number } {
  const done = flights.filter((f) => f.status !== 'CANCELLED');
  const durations = done.map(flightMinutes).filter((m): m is number => m !== null && m >= 0);
  const airports = new Set(done.flatMap((f) => [f.from_place, f.to_place]).filter((c) => !!c).map(iata));
  return { count: done.length, minutes: durations.reduce((a, b) => a + b, 0), timed: durations.length, airports: airports.size };
}
