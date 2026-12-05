import { IconName } from '../../../shared/ui/icons/app-icon';
import { TravelDocument, Trip, TripBooking, TripIdea } from '../data/travel-api.service';
import { bookingTitle } from './booking-logic';
import { documentLabel, validity } from './document-logic';
import { CANCELLATION_SOON_DAYS, cancellationInfo, daysUntil, tripPhase } from './travel-logic';
import { isOpenTrip, tripLifecycle } from './trip-lifecycle';
import type { TripTab } from './travel-logic';

export type { TripTab };

/**
 * Reisen-Übersicht (Reisen V2 Stufe 6, Spezifikation § 4.1): feste, nachvollziehbare Regeln statt Empfehlungslogik.
 * Alles hier ist rein (ohne Angular) und bekommt „heute“ von außen – dadurch testbar und überall gleich.
 */

/** Die Reise, um die sich die Übersicht dreht: die laufende (früheste Rückkehr zuerst), sonst die nächste. Abgesagte und
 * abgeschlossene Reisen nie. */
export function focusTrip(trips: Trip[], today: string): Trip | null {
  const active = trips.filter((t) => isOpenTrip(t, today));
  const ongoing = active
    .filter((t) => tripPhase(t, today) === 'ongoing')
    .sort((a, b) => a.end_date.localeCompare(b.end_date) || a.id - b.id);
  if (ongoing.length) return ongoing[0];
  return (
    active.filter((t) => tripPhase(t, today) === 'upcoming').sort((a, b) => a.start_date.localeCompare(b.start_date) || a.id - b.id)[0] ?? null
  );
}

/** Kommende und laufende Reisen (ohne Abgesagte), früheste zuerst. */
export function upcomingTrips(trips: Trip[], today: string): Trip[] {
  return trips
    .filter((t) => isOpenTrip(t, today))
    .sort((a, b) => a.start_date.localeCompare(b.start_date) || a.id - b.id);
}

export interface Attention {
  key: string;
  icon: IconName;
  title: string;
  detail: string;
  /** red = heute/abgelaufen/vor Reiseende, amber = bald */
  tone: 'red' | 'amber';
  /** Tage bis zum Stichtag (negativ = vorbei) – bestimmt die Reihenfolge */
  days: number;
  /** Wohin das Antippen führt */
  target: { kind: 'trip'; trip: number; tab: TripTab } | { kind: 'documents' };
}

/** So weit vorher erscheint das Öffnen des Online-Check-ins. */
export const CHECKIN_SOON_DAYS = 2;
/** Höchstens so viele Hinweise – der Rest steht in den jeweiligen Seiten. */
export const ATTENTION_LIMIT = 5;

function dayOf(iso: string): string {
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
function inDays(days: number): string {
  if (days < 0) return 'abgelaufen';
  if (days === 0) return 'heute';
  if (days === 1) return 'morgen';
  return `in ${days} Tagen`;
}

/**
 * „Braucht Aufmerksamkeit“ – nur aus eingetragenen Daten, nichts geschätzt:
 * 1. Dokumente, die abgelaufen sind, vor dem Ende einer kommenden Reise ablaufen oder in 30 Tagen ablaufen;
 * 2. Fristen für kostenloses Stornieren (Unterkunft der Reise und Buchungen) in den nächsten 14 Tagen;
 * 3. Online-Check-in, der in den nächsten 2 Tagen öffnet oder gerade offen ist.
 * Sortiert nach Stichtag, bei Gleichstand Rot vor Gelb, dann nach Titel – bei gleichen Daten immer gleich.
 */
export function attentionItems(
  input: { trips: Trip[]; documents: TravelDocument[]; bookings: TripBooking[]; flights: TripBooking[] },
  today: string,
  now: Date = new Date(),
): Attention[] {
  const items: Attention[] = [];
  const upcoming = upcomingTrips(input.trips, today);
  const tripOf = (id: number | null) => (id === null ? null : (input.trips.find((t) => t.id === id) ?? null));

  for (const d of input.documents) {
    if (!d.valid_until) continue;
    const trip = tripOf(d.trip);
    // Ein Dokument ohne Reise misst sich an der nächsten Reise (der Pass muss auf jeder gelten)
    const against = trip && upcoming.includes(trip) ? trip : (d.trip === null ? (upcoming[0] ?? null) : null);
    const v = validity(d, today, against);
    if (!v || v.tone === 'gray') continue;
    items.push({
      key: `doc:${d.id}`,
      icon: 'folder',
      title: d.title || documentLabel(d),
      detail: v.label,
      tone: v.tone === 'red' ? 'red' : 'amber',
      days: daysUntil(d.valid_until, today),
      target: { kind: 'documents' },
    });
  }

  for (const t of upcoming) {
    const info = cancellationInfo(t, today);
    if (!info || !info.soon) continue;
    items.push({
      key: `trip-cancel:${t.id}`,
      icon: 'calendar',
      title: `${t.accommodation.trim() || 'Unterkunft'} kostenlos stornieren`,
      detail: `${t.title} · bis ${info.date}, ${info.status}`,
      tone: info.days <= 2 ? 'red' : 'amber',
      days: info.days,
      target: { kind: 'trip', trip: t.id, tab: 'buchungen' },
    });
  }
  for (const b of input.bookings) {
    if (!b.free_cancellation_until || b.status === 'CANCELLED') continue;
    const days = daysUntil(b.free_cancellation_until, today);
    if (days < 0 || days > CANCELLATION_SOON_DAYS) continue;
    const trip = tripOf(b.trip);
    items.push({
      key: `booking-cancel:${b.id}`,
      icon: 'calendar',
      title: `${bookingTitle(b)} kostenlos stornieren`,
      detail: `${trip ? trip.title + ' · ' : ''}${inDays(days)} letzter Tag`,
      tone: days <= 2 ? 'red' : 'amber',
      days,
      target: { kind: 'trip', trip: b.trip, tab: 'buchungen' },
    });
  }

  for (const f of input.flights) {
    if (!f.checkin_opens_at || f.status === 'CANCELLED') continue;
    const opens = new Date(f.checkin_opens_at);
    const closes = f.checkin_closes_at ? new Date(f.checkin_closes_at) : new Date(f.starts_at);
    if (closes <= now) continue;
    const open = opens <= now;
    const days = open ? 0 : daysUntil(dayOf(f.checkin_opens_at), today);
    if (days > CHECKIN_SOON_DAYS) continue;
    items.push({
      key: `checkin:${f.id}`,
      icon: 'ticket',
      title: `Check-in ${f.flight_number || bookingTitle(f)}`,
      detail: open ? 'Online-Check-in ist offen' : `Online-Check-in öffnet ${inDays(days)}`,
      tone: open ? 'red' : 'amber',
      days,
      target: { kind: 'trip', trip: f.trip, tab: 'buchungen' },
    });
  }

  const rank = { red: 0, amber: 1 };
  return items
    .sort((a, b) => a.days - b.days || rank[a.tone] - rank[b.tone] || a.title.localeCompare(b.title, 'de') || a.key.localeCompare(b.key))
    .slice(0, ATTENTION_LIMIT);
}

export interface PrepStep {
  key: 'packing' | 'tasks' | 'bookings' | 'itinerary';
  label: string;
  value: string;
  /** 0–100, null = nichts eingetragen */
  pct: number | null;
  tab: TripTab;
}

/** Vorbereitung der Fokus-Reise: Packliste, Aufgaben, Buchungen, Ablauf – jeweils nur, was eingetragen ist. */
export function preparation(trip: Trip, bookings: number): PrepStep[] {
  const share = (part: number, total: number) => (total ? Math.round((part / total) * 100) : null);
  const done = trip.tasks_total - trip.tasks_open;
  return [
    {
      key: 'packing', label: 'Packliste', tab: 'packliste', pct: share(trip.packing_packed, trip.packing_total),
      value: trip.packing_total ? `${trip.packing_packed} von ${trip.packing_total} gepackt` : 'Noch leer',
    },
    {
      key: 'tasks', label: 'Aufgaben', tab: 'planung', pct: share(done, trip.tasks_total),
      value: trip.tasks_total ? (trip.tasks_open ? `${trip.tasks_open} offen` : 'Alles erledigt') : 'Noch keine',
    },
    { key: 'bookings', label: 'Buchungen', tab: 'buchungen', pct: null, value: bookings === 1 ? '1 Buchung' : bookings ? `${bookings} Buchungen` : 'Noch keine' },
    {
      key: 'itinerary', label: 'Ablauf', tab: 'ablauf', pct: null,
      value: trip.events_count === 1 ? '1 Programmpunkt' : trip.events_count ? `${trip.events_count} Programmpunkte` : 'Noch leer',
    },
  ];
}

/** Offene Listen der übrigen kommenden Reisen (die Fokus-Reise steht schon oben), höchstens drei. */
export function openChecklists(trips: Trip[], focus: Trip | null, today: string): { trip: Trip; tasks: number; unpacked: number }[] {
  return upcomingTrips(trips, today)
    .filter((t) => t.id !== focus?.id)
    .map((t) => ({ trip: t, tasks: t.tasks_open, unpacked: t.packing_total - t.packing_packed }))
    .filter((row) => row.tasks > 0 || row.unpacked > 0)
    .slice(0, 3);
}

/** Eigene gemerkte Ideen, die noch in keiner Reise stecken – die neuesten zuerst, höchstens drei. Im Haushalt geteilte
 * Ideen anderer (E9) zählen nicht: sie bleiben in „Entdecken“. */
export function savedIdeas(ideas: TripIdea[]): TripIdea[] {
  return ideas
    .filter((i) => i.trip === null && i.mine !== false)
    .sort((a, b) => (b.created_at ?? '').localeCompare(a.created_at ?? '') || b.id - a.id)
    .slice(0, 3);
}

export interface SavingsGoalLink {
  id: number;
  title: string;
  current_amount: string;
  target_amount: string;
}
/** Sparfortschritt der verknüpften Sparziele (in Euro, wie Finanzen) – getrennt vom Reisebudget. */
export function savingsProgress(goals: SavingsGoalLink[]): { current: number; target: number; pct: number } | null {
  if (!goals.length) return null;
  const current = goals.reduce((sum, g) => sum + Number(g.current_amount || 0), 0);
  const target = goals.reduce((sum, g) => sum + Number(g.target_amount || 0), 0);
  return { current, target, pct: target > 0 ? Math.min(100, Math.round((current / target) * 100)) : 0 };
}

/** Reise-Detail › „Noch zu klären“ erscheint so viele Tage vor der Abreise (Spezifikation § 4.1). */
export const OPEN_POINTS_DAYS = 14;
export interface OpenPoint {
  key: string;
  icon: IconName;
  title: string;
  detail: string;
  tone: 'red' | 'amber';
  tab: TripTab;
}

/**
 * Reise-Detail › „Noch zu klären“ (docs/travel/TRAVEL_TRIP_DETAIL.md § 3): nur für eine geplante Reise in den letzten
 * {@link OPEN_POINTS_DAYS} Tagen vor der Abreise. Dieselben Regeln wie „Braucht Aufmerksamkeit“ (Dokumente vor
 * Reiseende abgelaufen, Stornofristen ≤ 14 Tage, Check-in), dazu Buchungen, die noch „geplant“ sind. Ohne Treffer leer
 * (der Baustein fällt weg). Nur eingetragene Daten, nichts geschätzt.
 */
export function tripOpenPoints(trip: Trip, bookings: TripBooking[], documents: TravelDocument[], today: string, now: Date = new Date()): OpenPoint[] {
  if (tripLifecycle(trip, today, now) !== 'planned') return [];
  if (daysUntil(trip.start_date, today) > OPEN_POINTS_DAYS) return [];
  const own = bookings.filter((b) => b.trip === trip.id);
  const docs = documents.filter((d) => d.trip === trip.id || d.trip === null);
  const flights = own.filter((b) => b.kind === 'FLIGHT');
  const points: OpenPoint[] = attentionItems({ trips: [trip], documents: docs, bookings: own, flights }, today, now).map((a) => ({
    key: a.key,
    icon: a.icon,
    title: a.title,
    detail: a.detail.replace(`${trip.title} · `, ''),
    tone: a.tone,
    tab: a.target.kind === 'documents' ? 'dokumente' : a.target.tab,
  }));
  for (const b of own) {
    if (b.status !== 'PLANNED') continue;
    points.push({ key: `planned:${b.id}`, icon: 'ticket', title: `${bookingTitle(b)} noch nicht gebucht`, detail: 'Status „Geplant“', tone: 'amber', tab: 'buchungen' });
  }
  return points;
}
