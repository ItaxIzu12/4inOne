import type { Trip, TripStatus } from '../data/travel-api.service';
import { dayDiff, deviceZone, localParts } from './trip-time';

/**
 * Lebenszyklus einer Reise – Spiegel von backend `reisen/lifecycle.py` (docs/travel/TRAVEL_LIFECYCLE_SYSTEM.md,
 * Übergänge: docs/travel/TRAVEL_STATUS_TRANSITIONS.md). Die einzige Stelle im Frontend, die aus Status und Zeitraum
 * den Zustand ableitet; Komponenten fragen nur hier.
 *
 * Gespeichert ist nur die Entscheidung (`Trip.status`); „laufend“ und „per Kalender abgeschlossen“ ergeben sich aus
 * dem Zeitraum. Abschluss und Storno gewinnen immer. Zeitzonen: läuft, sobald der erste Tag am Gerät ODER am Ziel
 * begonnen hat; vorbei erst, wenn der letzte Tag an beiden Orten vorbei ist.
 */
export type TripLifecycle = 'draft' | 'planned' | 'ongoing' | 'completed' | 'cancelled';

export const LIFECYCLE_LABELS: Record<TripLifecycle, string> = {
  draft: 'Entwurf',
  planned: 'Geplant',
  ongoing: 'Unterwegs',
  completed: 'Abgeschlossen',
  // In der Oberfläche heißt „storniert“ seit V1 „Abgesagt“ (STATUS_LABELS, whenText) – ein Wort für eine Sache
  cancelled: 'Abgesagt',
};

/** Entscheidungen, bei denen der Kalender den Zustand bestimmt. */
export const OPEN_STATUSES: readonly TripStatus[] = ['PLANNED', 'CONFIRMED'];

export interface TripDays {
  home: string;
  destination: string;
}

type Dated = Pick<Trip, 'start_date' | 'end_date' | 'status'> & { timezone?: string };

function shift(iso: string, days: number): string {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** „Heute“ am Gerät und am Ziel. `today` ist der Tag des Geräts; das Ziel liegt höchstens einen Tag daneben. */
export function tripDays(timezone: string | undefined, today: string, now = new Date()): TripDays {
  if (!timezone || timezone === deviceZone()) return { home: today, destination: today };
  try {
    const offset = dayDiff(localParts(now.toISOString(), deviceZone()).date, localParts(now.toISOString(), timezone).date);
    return { home: today, destination: shift(today, offset) };
  } catch {
    return { home: today, destination: today };
  }
}

export function deriveLifecycle(status: TripStatus | 'DRAFT', start: string | null, end: string | null, days: TripDays): TripLifecycle {
  if (status === 'DRAFT' || !start || !end) return 'draft';
  if (status === 'CANCELLED') return 'cancelled';
  if (status === 'DONE') return 'completed';
  const earliest = days.home < days.destination ? days.home : days.destination;
  const latest = days.home < days.destination ? days.destination : days.home;
  if (end < earliest) return 'completed';
  return start <= latest ? 'ongoing' : 'planned';
}

export function tripLifecycle(trip: Dated, today: string, now = new Date()): TripLifecycle {
  return deriveLifecycle(trip.status, trip.start_date, trip.end_date, tripDays(trip.timezone, today, now));
}

/** Abschluss und Storno sind bewusste Entscheidungen; alles andere folgt dem Kalender. */
export function isManual(status: TripStatus): boolean {
  return status === 'DONE' || status === 'CANCELLED';
}

/** Noch nicht storniert oder abgeschlossen (auch nicht per Kalender): Vorbereitung, Erinnerungen, Offline-Kopie. */
export function isOpenTrip(trip: Dated, today: string, now = new Date()): boolean {
  const phase = tripLifecycle(trip, today, now);
  return phase === 'planned' || phase === 'ongoing';
}

const TRANSITIONS: Record<TripStatus, readonly TripStatus[]> = {
  PLANNED: ['CONFIRMED', 'DONE', 'CANCELLED'],
  CONFIRMED: ['PLANNED', 'DONE', 'CANCELLED'],
  DONE: ['PLANNED', 'CONFIRMED'],
  CANCELLED: ['PLANNED', 'CONFIRMED'],
};

export type TransitionError = 'not_allowed' | 'create' | 'done_before_start' | 'resume_past';
export const TRANSITION_MESSAGES: Record<TransitionError, string> = {
  not_allowed: 'Dieser Statuswechsel ist nicht möglich.',
  create: 'Eine neue Reise ist geplant oder bestätigt – abschließen oder stornieren geht erst danach.',
  done_before_start: 'Abschließen geht erst ab dem ersten Reisetag. Soll die Reise nicht stattfinden, storniere sie.',
  resume_past: 'Diese Reise liegt in der Vergangenheit. Lege einen neuen Zeitraum fest, um sie wieder aufzunehmen.',
};

/** Wie `transition_error` im Backend; `old` null = neue Reise. */
export function transitionError(old: TripStatus | null, next: TripStatus, start: string, end: string, days: TripDays): TransitionError | null {
  if (old === null) return OPEN_STATUSES.includes(next) ? null : 'create';
  if (next !== old && !TRANSITIONS[old].includes(next)) return 'not_allowed';
  const latest = days.home < days.destination ? days.destination : days.home;
  const earliest = days.home < days.destination ? days.home : days.destination;
  if (next === 'DONE' && start > latest) return 'done_before_start';
  if (old === 'CANCELLED' && OPEN_STATUSES.includes(next) && end < earliest) return 'resume_past';
  return null;
}

/** Was jetzt wählbar ist, der aktuelle Status zuerst. Bevorzugt die Antwort des Backends. */
export function allowedStatuses(trip: Dated & { allowed_statuses?: TripStatus[] } | null, today: string, now = new Date()): TripStatus[] {
  if (!trip) return [...OPEN_STATUSES];
  if (trip.allowed_statuses?.length) return trip.allowed_statuses;
  const days = tripDays(trip.timezone, today, now);
  return [trip.status, ...TRANSITIONS[trip.status].filter((s) => !transitionError(trip.status, s, trip.start_date, trip.end_date, days))];
}

/** Die eine Lebenszyklus-Aktion, die die Übersicht anbietet (oder null). */
export interface LifecycleAction {
  status: TripStatus;
  label: string;
  hint: string;
}
export function lifecycleAction(trip: Dated & { allowed_statuses?: TripStatus[] }, today: string, now = new Date()): LifecycleAction | null {
  const phase = tripLifecycle(trip, today, now);
  const allowed = allowedStatuses(trip, today, now);
  if (phase === 'ongoing' && allowed.includes('DONE')) {
    return { status: 'DONE', label: 'Reise beenden', hint: 'Schon zurück? Dann endet die Vorbereitung, und die Reise steht im Rückblick.' };
  }
  // Zurücknehmen nur, solange die Reise nicht ohnehin per Kalender vorbei ist – sonst änderte sich nichts
  const calendar = deriveLifecycle('PLANNED', trip.start_date, trip.end_date, tripDays(trip.timezone, today, now));
  if (trip.status === 'DONE' && calendar !== 'completed' && allowed.includes('PLANNED')) {
    return { status: 'PLANNED', label: 'Abschluss zurücknehmen', hint: 'Die Reise folgt dann wieder ihrem Zeitraum.' };
  }
  if (trip.status === 'CANCELLED' && allowed.includes('PLANNED')) {
    return { status: 'PLANNED', label: 'Wieder aufnehmen', hint: 'Die Reise ist dann wieder geplant, Erinnerungen laufen wieder.' };
  }
  return null;
}

/** Ins Archiv dürfen nur abgeschlossene oder abgesagte Reisen (wie reisen/views.py › archive). */
export function canArchive(trip: Dated & { archived?: boolean }, today: string, now = new Date()): boolean {
  const phase = tripLifecycle(trip, today, now);
  return !trip.archived && (phase === 'completed' || phase === 'cancelled');
}
