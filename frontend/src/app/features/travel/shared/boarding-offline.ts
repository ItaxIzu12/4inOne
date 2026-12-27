import { OFFLINE_BOARDING_KEY } from '../../../core/offline/offline-keys';
import { BoardingPass } from './boarding-logic';

/**
 * Offline-Kopie der eigenen Bordkarten auf diesem Gerät (wie die Offline-Einkaufsliste): am Gate gibt es oft kein Netz.
 * Gespeichert wird je Reise der zuletzt geladene Stand. Der Code enthält Name und Buchungscode – deshalb bleibt er
 * nicht länger als nötig auf dem Gerät (Bestandsanalyse 30.11.2026, R2): Karten mit Flugdatum bis einen Tag nach dem
 * Flug, Karten ohne Flugdatum bis einen Tag nach Reiseende, ohne beides höchstens 30 Tage. Abgelaufenes wird schon beim
 * Lesen aus dem Speicher entfernt (auch auf /offline, ohne Netz); beim Abmelden löscht clearOfflineData() alles.
 */
export interface OfflineBoarding {
  savedAt: string;
  trips: Record<string, { title: string; passes: BoardingPass[]; tripEnd?: string | null }>;
}

const MAX_DAYS_WITHOUT_DATE = 30;

function read(): OfflineBoarding {
  try {
    const raw = localStorage.getItem(OFFLINE_BOARDING_KEY);
    const data = raw ? (JSON.parse(raw) as OfflineBoarding) : null;
    return data && typeof data.trips === 'object' ? data : { savedAt: '', trips: {} };
  } catch {
    return { savedAt: '', trips: {} };
  }
}

function dayAfter(iso: string): string {
  const d = new Date(`${iso.slice(0, 10)}T12:00`);
  d.setDate(d.getDate() + 1);
  return d.toISOString().slice(0, 10);
}

/** Noch aktuell: Flug höchstens einen Tag her; ohne Flugdatum bis einen Tag nach Reiseende, sonst 30 Tage ab Speichern. */
function current(pass: BoardingPass, today: string, tripEnd: string | null | undefined, savedAt: string): boolean {
  if (pass.flight_date) return dayAfter(pass.flight_date) >= today;
  if (tripEnd) return dayAfter(tripEnd) >= today;
  if (!savedAt) return false;
  const limit = new Date(savedAt);
  limit.setDate(limit.getDate() + MAX_DAYS_WITHOUT_DATE);
  return limit.toISOString().slice(0, 10) >= today;
}

function write(trips: OfflineBoarding['trips'], savedAt: string): void {
  try {
    if (Object.keys(trips).length) localStorage.setItem(OFFLINE_BOARDING_KEY, JSON.stringify({ savedAt, trips }));
    else localStorage.removeItem(OFFLINE_BOARDING_KEY);
  } catch {
    /* Speicher voll oder gesperrt: dann eben nur online */
  }
}

/** Abgelaufene Karten entfernen; gibt die verbleibenden Reisen zurück. */
function prune(data: OfflineBoarding, today: string): OfflineBoarding['trips'] {
  for (const [id, trip] of Object.entries(data.trips)) {
    trip.passes = (trip.passes ?? []).filter((p) => current(p, today, trip.tripEnd, data.savedAt));
    if (!trip.passes.length) delete data.trips[id];
  }
  return data.trips;
}

export function saveOfflinePasses(
  tripId: number,
  title: string,
  passes: BoardingPass[],
  now = new Date(),
  tripEnd: string | null = null,
): void {
  const today = now.toISOString().slice(0, 10);
  const savedAt = now.toISOString();
  const data = read();
  prune(data, today);
  const keep = passes.filter((p) => p.message && current(p, today, tripEnd, savedAt));
  if (keep.length) data.trips[String(tripId)] = { title, passes: keep, tripEnd };
  else delete data.trips[String(tripId)];
  write(data.trips, savedAt);
}

/** Nur die Karten dieser Reisen behalten – für Reisen, die ich nicht mehr sehen darf, verschwinden sie vom Gerät. */
export function keepOfflinePasses(tripIds: ReadonlySet<number>): void {
  const data = read();
  const gone = Object.keys(data.trips).filter((id) => !tripIds.has(Number(id)));
  if (!gone.length) return;
  for (const id of gone) delete data.trips[id];
  write(data.trips, data.savedAt);
}

/** Alle gespeicherten Bordkarten, nach Flugdatum. */
export function offlinePasses(now = new Date()): { title: string; pass: BoardingPass }[] {
  const today = now.toISOString().slice(0, 10);
  const data = read();
  const before = JSON.stringify(data.trips);
  const trips = prune(data, today);
  if (JSON.stringify(trips) !== before) write(trips, data.savedAt);
  return Object.values(trips)
    .flatMap((t) => t.passes.map((pass) => ({ title: t.title, pass })))
    .sort((a, b) => (a.pass.flight_date ?? '9').localeCompare(b.pass.flight_date ?? '9'));
}
