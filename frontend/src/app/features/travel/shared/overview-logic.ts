import { IconName } from '../../../shared/ui/icons/app-icon';
import { TravelDocument, Trip, TripBooking, TripDraft, TripIdea } from '../data/travel-api.service';
import { BOOKING_META, bookingTitle, bookingWhen } from './booking-logic';
import { documentLabel, validity } from './document-logic';
import { CANCELLATION_SOON_DAYS, cancellationInfo, daysUntil, tripPhase } from './travel-logic';
import { isOpenTrip, tripLifecycle } from './trip-lifecycle';
import type { TripTab } from './travel-logic';

export type { TripTab };

/**
 * Reisen-Übersicht (Reisen V2 Stufe 6, Spezifikation § 4.1): feste, nachvollziehbare Regeln statt Empfehlungslogik.
 * Alles hier ist rein (ohne Angular) und bekommt „heute“ von außen – dadurch testbar und überall gleich.
 */

/**
 * Reisen, die als Fokus in Frage kommen (docs/travel/TRAVEL_DASHBOARD_PRIORITY_RULES.md § 1): erst die laufenden
 * (früheste Rückkehr zuerst), dann die kommenden (früheste Abreise zuerst). Abgesagte und abgeschlossene nie.
 */
export function focusCandidates(trips: Trip[], today: string): Trip[] {
  const active = trips.filter((t) => isOpenTrip(t, today));
  const ongoing = active
    .filter((t) => tripPhase(t, today) === 'ongoing')
    .sort((a, b) => a.end_date.localeCompare(b.end_date) || a.id - b.id);
  const upcoming = active
    .filter((t) => tripPhase(t, today) === 'upcoming')
    .sort((a, b) => a.start_date.localeCompare(b.start_date) || a.id - b.id);
  return [...ongoing, ...upcoming];
}

/** Die Reise, um die sich die Übersicht dreht: die laufende (früheste Rückkehr zuerst), sonst die nächste. Abgesagte und
 * abgeschlossene Reisen nie. Eine ausgewählte Reise (`chosen`) gilt, solange sie in Frage kommt. */
export function focusTrip(trips: Trip[], today: string, chosen: number | null = null): Trip | null {
  const candidates = focusCandidates(trips, today);
  return candidates.find((t) => t.id === chosen) ?? candidates[0] ?? null;
}

/** Höchstens so viele Reisen in der Auswahl über der Bordkarte; weitere stehen unter „Meine Reisen“. */
export const FOCUS_CHOICES_LIMIT = 4;
export interface FocusChoice {
  trip: Trip;
  /** „unterwegs“, „heute“, „morgen“, „in 12 Tagen“ */
  when: string;
  /** Die Reise, die ohne Auswahl im Fokus stünde */
  auto: boolean;
}
/** Auswahl bei mehreren laufenden oder kommenden Reisen; mit nur einer Reise leer (nichts zu wählen). */
export function focusChoices(trips: Trip[], today: string): FocusChoice[] {
  const candidates = focusCandidates(trips, today);
  if (candidates.length < 2) return [];
  return candidates.slice(0, FOCUS_CHOICES_LIMIT).map((trip, i) => {
    const days = daysUntil(trip.start_date, today);
    const when = tripPhase(trip, today) === 'ongoing' ? 'unterwegs' : days === 0 ? 'heute' : days === 1 ? 'morgen' : `in ${days} Tagen`;
    return { trip, when, auto: i === 0 };
  });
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

/** So weit vorher erscheint eine fällige Vorbereitungsaufgabe. */
export const TASKS_SOON_DAYS = 3;
/** So weit vorher erscheint das Öffnen des Online-Check-ins. */
export const CHECKIN_SOON_DAYS = 2;
/** Höchstens so viele Hinweise – der Rest steht in den jeweiligen Seiten. */
export const ATTENTION_LIMIT = 5;

function dayOf(iso: string): string {
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
function shortDate(iso: string): string {
  return new Date(`${iso}T12:00:00Z`).toLocaleDateString('de-DE', { day: 'numeric', month: 'short', timeZone: 'UTC' });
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

  // 4. Vorbereitungsaufgaben: früheste offene Fälligkeit je kommender Reise (überfällig oder in 3 Tagen)
  for (const t of upcoming) {
    if (!t.tasks_next_due) continue;
    const days = daysUntil(t.tasks_next_due, today);
    if (days > TASKS_SOON_DAYS) continue;
    items.push({
      key: `tasks:${t.id}`,
      icon: 'check-circle',
      title: days < 0 ? 'Aufgabe überfällig' : 'Aufgabe bald fällig',
      detail: `${t.title} · ${days < 0 ? `seit ${shortDate(t.tasks_next_due)}` : days === 0 ? 'heute' : days === 1 ? 'morgen' : `in ${days} Tagen`}`,
      tone: days <= 0 ? 'red' : 'amber',
      days,
      target: { kind: 'trip', trip: t.id, tab: 'planung' },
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

// ---------- Anstehende Buchungen und Reihenfolge (docs/travel/TRAVEL_OVERVIEW.md) ----------

/** Höchstens so viele anstehende Buchungen in der Übersicht. */
export const UPCOMING_BOOKINGS_LIMIT = 3;

export interface UpcomingBooking {
  booking: TripBooking;
  icon: IconName;
  title: string;
  /** „Unterkunft · Fr., 18. Dez. · 15:00 MEZ“ */
  detail: string;
  /** Status „Geplant“: noch nicht gebucht */
  planned: boolean;
  /** Läuft gerade (Unterkunft zwischen Check-in und Check-out) */
  now: boolean;
}

/**
 * Anstehende Buchungen der Fokus-Reise ohne Flüge (die haben eine eigene Karte): nicht storniert, noch nicht vorbei
 * (Ende bzw. Beginn nach jetzt), nach Beginn sortiert. Laufende Unterkunft zuerst als „jetzt“ markiert.
 */
export function upcomingBookings(bookings: TripBooking[], now: Date = new Date(), limit = UPCOMING_BOOKINGS_LIMIT): UpcomingBooking[] {
  return bookings
    .filter((b) => b.kind !== 'FLIGHT' && b.status !== 'CANCELLED' && b.starts_at)
    .filter((b) => new Date(b.ends_at ?? b.starts_at) > now)
    .sort((a, b) => a.starts_at.localeCompare(b.starts_at) || a.id - b.id)
    .slice(0, limit)
    .map((b) => ({
      booking: b,
      icon: BOOKING_META[b.kind].icon,
      title: bookingTitle(b),
      detail: `${BOOKING_META[b.kind].label} · ${bookingWhen(b.start_date, b.start_time, b.starts_at, b.start_tz)}`,
      planned: b.status === 'PLANNED',
      now: new Date(b.starts_at) <= now,
    }));
}

/** `plan` = Vorbereitung und Budget & Sparen nebeneinander (unterwegs mit Geld zuerst); `today` = unterwegs: Bordkarten,
 * heutiger Ablauf, Unterkunft heute Nacht; `drafts` = Entwürfe planen; `review` = Rückblick und Reisehistorie. */
export type HomeSection = 'attention' | 'today' | 'bookings' | 'flights' | 'plan' | 'drafts' | 'review' | 'lists' | 'ideas';
/** Ab so vielen Tagen vor der Abreise gilt eine Reise als „bald“. */
export const SOON_TRIP_DAYS = 14;
export type HomeMode = 'ongoing' | 'soon' | 'later' | 'draft' | 'completed' | 'none';

/**
 * Wie nah ist die Fokus-Reise? Bestimmt die Reihenfolge der Übersicht. Ohne Fokus-Reise: Entwürfe vor Rückblick vor
 * leer – wer schon plant, sieht zuerst die Planung (TRAVEL_DASHBOARD_PRIORITY_RULES.md § 2).
 */
export function homeMode(focus: Trip | null, today: string, rest: { drafts?: number; completed?: number } = {}): HomeMode {
  if (!focus) {
    if (rest.drafts) return 'draft';
    if (rest.completed) return 'completed';
    return 'none';
  }
  if (tripPhase(focus, today) === 'ongoing') return 'ongoing';
  return daysUntil(focus.start_date, today) <= SOON_TRIP_DAYS ? 'soon' : 'later';
}

/**
 * Reihenfolge der Bausteine nach Reisestatus – feste Regeln, keine Gewichtung:
 * - unterwegs: was heute zählt (Hinweise, Bordkarten und heutiger Ablauf, Buchungen, Flüge), dann Budget vor Vorbereitung;
 * - bald (≤ 14 Tage): Hinweise und Vorbereitung zuerst, dann Flüge und Buchungen;
 * - später: Vorbereitung und Sparen, Ideen vor den übrigen Listen;
 * - Entwurf: Planung der Entwürfe (offene Entscheidungen, Budget), Ideen, dann der Rückblick;
 * - abgeschlossen: Rückblick mit tatsächlichen Kosten und Erinnerungen, dann Ideen;
 * - keine Reise: Ideen und offene Listen.
 * Leere Bausteine blendet die Seite aus.
 */
export function homeSections(mode: HomeMode): HomeSection[] {
  switch (mode) {
    case 'ongoing':
      return ['attention', 'today', 'bookings', 'flights', 'plan', 'lists', 'ideas'];
    case 'soon':
      return ['attention', 'plan', 'flights', 'bookings', 'lists', 'ideas'];
    case 'later':
      return ['attention', 'plan', 'flights', 'bookings', 'ideas', 'lists'];
    case 'draft':
      return ['attention', 'drafts', 'ideas', 'review', 'lists'];
    case 'completed':
      return ['attention', 'review', 'ideas', 'lists'];
    default:
      return ['attention', 'ideas', 'lists'];
  }
}

// ---------- Entwürfe und Rückblick (docs/travel/TRAVEL_DASHBOARD.md) ----------

/** Höchstens so viele Entwürfe bzw. vergangene Reisen in der Übersicht. */
export const DRAFTS_LIMIT = 3;
export const HISTORY_LIMIT = 3;

export interface DraftRow {
  draft: TripDraft;
  /** Was vor dem Reisen noch zu entscheiden ist – in Worten, Reihenfolge fest: Zeitraum, Ziel, Budget */
  open: string[];
  /** „Budget 1.500 €“ oder leer */
  budget: string;
  /** „3 Ideen gesammelt“ oder leer */
  ideas: string;
}
/** Entwürfe ohne Termin, zuletzt bearbeitete zuerst. Der Zeitraum ist bei einem Entwurf immer offen. */
export function draftRows(drafts: TripDraft[], money: (amount: number, currency: string) => string, limit = DRAFTS_LIMIT): DraftRow[] {
  return [...drafts]
    .sort((a, b) => (b.updated_at ?? b.created_at ?? '').localeCompare(a.updated_at ?? a.created_at ?? '') || b.id - a.id)
    .slice(0, limit)
    .map((draft) => {
      const amount = Number(draft.budget_amount || 0);
      const open = ['Zeitraum'];
      if (!draft.destination.trim()) open.push('Ziel');
      if (amount <= 0) open.push('Budget');
      return {
        draft,
        open,
        budget: amount > 0 ? `Budget ${money(amount, draft.currency)}` : '',
        ideas: draft.idea_count === 1 ? '1 Idee gesammelt' : draft.idea_count > 1 ? `${draft.idea_count} Ideen gesammelt` : '',
      };
    });
}

/** Abgeschlossene Reisen (nach Kalender oder von Hand), zuletzt beendete zuerst. Abgesagte zählen nicht. */
export function completedTrips(trips: Trip[], today: string, limit = HISTORY_LIMIT): Trip[] {
  return trips
    .filter((t) => tripLifecycle(t, today) === 'completed')
    .sort((a, b) => b.end_date.localeCompare(a.end_date) || b.id - a.id)
    .slice(0, limit);
}

/** Tatsächliche Kosten einer Reise in Reisewährung (Ausgaben minus Erstattungen, TRAVEL_BUDGET_SYSTEM.md § 1). */
export function actualCosts(trip: Trip): { spent: number; planned: number | null; over: boolean; currency: string } {
  const spent = Number(trip.budget_spent || 0);
  const planned = Number(trip.budget_amount || 0) > 0 ? Number(trip.budget_amount) : null;
  return { spent, planned, over: planned !== null && spent > planned, currency: trip.currency };
}
