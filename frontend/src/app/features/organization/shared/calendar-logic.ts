import { PersonalEvent, Repeat } from '../data/organization-api.service';
import { localDay, onDay } from './organization-logic';

/**
 * Kalenderregeln von Planner Phase 05 (09.12.2026) — reine Funktionen, einzeln testbar (calendar-logic.spec.ts):
 * Wochenbeginn, eigene Wiederholungsregeln (RRULE-Teilmenge wie backend/core/rrule.py), Zeitraster mit
 * Überschneidungen, Filter nach Kategorie und Herkunft, Erinnerungs-Vorläufe und Zeitzonen.
 * Tage sind „JJJJ-MM-TT“ in lokaler Zeit.
 */

// ---------------------------------------------------------------------------
// Wochenbeginn (ISO-Wochentag wie im Backend: 1 = Montag, 6 = Samstag, 7 = Sonntag)
// ---------------------------------------------------------------------------

export type WeekStart = 1 | 6 | 7;
export const WEEK_START_OPTIONS: { value: WeekStart; label: string }[] = [
  { value: 1, label: 'Montag' },
  { value: 7, label: 'Sonntag' },
  { value: 6, label: 'Samstag' },
];
const SHORT = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];
const noon = (day: string) => new Date(`${day}T12:00`);
const plus = (day: string, n: number) => {
  const d = noon(day);
  return localDay(new Date(d.getFullYear(), d.getMonth(), d.getDate() + n));
};

/** Erster Tag der Woche, in der `day` liegt. */
export function weekStartDay(day: string, weekStart: WeekStart = 1): string {
  const js = noon(day).getDay(); // 0 = Sonntag
  const first = weekStart % 7; // 7 → 0
  return plus(day, -((js - first + 7) % 7));
}

/** Die sieben Tage der Woche von `day`, beginnend mit dem eingestellten Wochentag. */
export function weekDays(day: string, weekStart: WeekStart = 1): string[] {
  const first = weekStartDay(day, weekStart);
  return Array.from({ length: 7 }, (_, i) => plus(first, i));
}

/** Kurznamen der Wochentage in Anzeige-Reihenfolge. */
export function weekdayLabels(weekStart: WeekStart = 1): string[] {
  const first = weekStart % 7;
  return Array.from({ length: 7 }, (_, i) => SHORT[(first + i) % 7]);
}

/** Sechs Wochen Monatsraster ab dem Wochenbeginn vor dem 1. des Monats. */
export function monthDays(month: Date, weekStart: WeekStart = 1): string[] {
  const first = weekStartDay(localDay(new Date(month.getFullYear(), month.getMonth(), 1)), weekStart);
  return Array.from({ length: 42 }, (_, i) => plus(first, i));
}

// ---------------------------------------------------------------------------
// Eigene Wiederholung (RRULE-Teilmenge; das Backend prüft dieselbe Regel noch einmal)
// ---------------------------------------------------------------------------

export type Freq = 'DAILY' | 'WEEKLY' | 'MONTHLY' | 'YEARLY';
export type RuleEnd = 'never' | 'until' | 'count';
export const RRULE_DAYS = ['MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU'] as const;
export type RuleDay = (typeof RRULE_DAYS)[number];
export const RULE_DAY_LABEL: Record<RuleDay, string> = { MO: 'Mo', TU: 'Di', WE: 'Mi', TH: 'Do', FR: 'Fr', SA: 'Sa', SU: 'So' };
export const MAX_INTERVAL = 999;
export const MAX_COUNT = 1000;

export interface RecurrenceDraft {
  freq: Freq;
  interval: number;
  days: RuleDay[];
  end: RuleEnd;
  until: string;
  count: number;
}

export const FREQ_OPTIONS: { value: Freq; one: string; many: string }[] = [
  { value: 'DAILY', one: 'Tag', many: 'Tage' },
  { value: 'WEEKLY', one: 'Woche', many: 'Wochen' },
  { value: 'MONTHLY', one: 'Monat', many: 'Monate' },
  { value: 'YEARLY', one: 'Jahr', many: 'Jahre' },
];

/** Wochentag eines Tags als RRULE-Kürzel. */
export function ruleDayOf(day: string): RuleDay {
  return RRULE_DAYS[(noon(day).getDay() + 6) % 7];
}

export function defaultDraft(day: string): RecurrenceDraft {
  return { freq: 'WEEKLY', interval: 1, days: [ruleDayOf(day)], end: 'never', until: '', count: 10 };
}

/** Grund, warum die Regel so nicht gespeichert werden kann – leer = in Ordnung. */
export function draftError(draft: RecurrenceDraft, startDay: string): string {
  if (!Number.isInteger(draft.interval) || draft.interval < 1 || draft.interval > MAX_INTERVAL) return `Der Abstand muss zwischen 1 und ${MAX_INTERVAL} liegen.`;
  if (draft.freq === 'WEEKLY' && !draft.days.length) return 'Wähle mindestens einen Wochentag.';
  if (draft.end === 'until' && !draft.until) return 'Wähle, bis wann der Termin sich wiederholt.';
  if (draft.end === 'until' && draft.until < startDay) return 'Das Ende der Wiederholung liegt vor dem ersten Termin.';
  if (draft.end === 'count' && (!Number.isInteger(draft.count) || draft.count < 1 || draft.count > MAX_COUNT)) return `Die Anzahl muss zwischen 1 und ${MAX_COUNT} liegen.`;
  return '';
}

/** Regel-Text für das Backend. UNTIL als Tagesende in UTC – so gehört der letzte Tag in jeder Zone dazu. */
export function draftToRule(draft: RecurrenceDraft): string {
  const parts = [`FREQ=${draft.freq}`];
  if (draft.interval > 1) parts.push(`INTERVAL=${draft.interval}`);
  if (draft.freq === 'WEEKLY' && draft.days.length) parts.push(`BYDAY=${RRULE_DAYS.filter((d) => draft.days.includes(d)).join(',')}`);
  if (draft.end === 'until' && draft.until) parts.push(`UNTIL=${draft.until.replace(/-/g, '')}T235959Z`);
  if (draft.end === 'count') parts.push(`COUNT=${draft.count}`);
  return parts.join(';');
}

/** Regel aus dem Backend → Formular. null, wenn sie Teile enthält, die das Formular nicht abbildet (dann bleibt sie
 *  unverändert stehen und wird nur beschrieben). */
export function ruleToDraft(rule: string, startDay: string): RecurrenceDraft | null {
  const map = new Map(
    rule.replace(/^RRULE:/i, '').split(';').filter(Boolean).map((p) => p.split('=') as [string, string]),
  );
  const freq = map.get('FREQ') as Freq | undefined;
  if (!freq || !FREQ_OPTIONS.some((f) => f.value === freq)) return null;
  const known = new Set(['FREQ', 'INTERVAL', 'BYDAY', 'UNTIL', 'COUNT', 'WKST']);
  if ([...map.keys()].some((k) => !known.has(k))) return null;
  const byday = map.get('BYDAY');
  if (byday && (freq !== 'WEEKLY' || byday.split(',').some((d) => !(RRULE_DAYS as readonly string[]).includes(d)))) return null;
  const until = map.get('UNTIL');
  const count = map.get('COUNT');
  return {
    freq,
    interval: Number(map.get('INTERVAL') ?? 1),
    days: byday ? (byday.split(',') as RuleDay[]) : freq === 'WEEKLY' ? [ruleDayOf(startDay)] : [],
    end: until ? 'until' : count ? 'count' : 'never',
    until: until ? `${until.slice(0, 4)}-${until.slice(4, 6)}-${until.slice(6, 8)}` : '',
    count: count ? Number(count) : 10,
  };
}

const SIMPLE_TEXT: Record<Repeat, string> = { daily: 'täglich', weekly: 'wöchentlich', monthly: 'monatlich', yearly: 'jährlich' };

/** „alle 2 Wochen am Mo, Mi · bis 31.03.2027“ – für Agenda und Formular. */
export function describeRule(recurrence: Repeat | 'custom' | '' | undefined, rule?: string): string {
  if (!recurrence) return '';
  if (recurrence !== 'custom') return SIMPLE_TEXT[recurrence];
  const draft = rule ? ruleToDraft(rule, localDay(new Date())) : null;
  if (!draft) return 'eigene Wiederholung';
  const unit = FREQ_OPTIONS.find((f) => f.value === draft.freq)!;
  let text = draft.interval === 1 ? SIMPLE_TEXT[draft.freq.toLowerCase() as Repeat] : `alle ${draft.interval} ${unit.many}`;
  if (draft.freq === 'WEEKLY' && draft.days.length) text += ` am ${RRULE_DAYS.filter((d) => draft.days.includes(d)).map((d) => RULE_DAY_LABEL[d]).join(', ')}`;
  if (draft.end === 'until') text += ` · bis ${draft.until.split('-').reverse().join('.')}`;
  if (draft.end === 'count') text += ` · ${draft.count}×`;
  return text;
}

// ---------------------------------------------------------------------------
// Zeitraster (Tag/Woche am Rechner): Lage und Überschneidungen
// ---------------------------------------------------------------------------

export interface TimedBlock {
  event: PersonalEvent;
  /** Minuten ab Mitternacht dieses Tages (0–1440). */
  start: number;
  end: number;
  /** Spalte innerhalb einer Gruppe sich überschneidender Termine und deren Anzahl. */
  column: number;
  columns: number;
  /** Beginnt bzw. endet der Termin an einem anderen Tag (über Mitternacht). */
  continuesBefore: boolean;
  continuesAfter: boolean;
}

/** Termin mit Uhrzeit, der im Zeitraster steht (ganztägige und mehrtägige ganztägige laufen oben in der Leiste). */
export const isTimed = (e: PersonalEvent) => !e.all_day;
const MIN_LENGTH = 30;

/** Termine mit Uhrzeit eines Tages im Raster: Überschneidungen bekommen nebeneinanderliegende Spalten. */
export function layoutDay(events: readonly PersonalEvent[], day: string): TimedBlock[] {
  const dayStart = new Date(`${day}T00:00`).getTime();
  const next = noon(day);
  next.setDate(next.getDate() + 1);
  const dayEnd = new Date(`${localDay(next)}T00:00`).getTime();
  const blocks = events
    .filter((e) => isTimed(e) && onDay(e, day))
    .map((event) => {
      const from = new Date(event.starts_at).getTime();
      const to = event.ends_at ? new Date(event.ends_at).getTime() : from + MIN_LENGTH * 60_000;
      const start = Math.max(0, (from - dayStart) / 60_000);
      const end = Math.min((dayEnd - dayStart) / 60_000, Math.max(start + MIN_LENGTH, (to - dayStart) / 60_000));
      return { event, start, end, column: 0, columns: 1, continuesBefore: from < dayStart, continuesAfter: to > dayEnd };
    })
    .sort((a, b) => a.start - b.start || b.end - a.end);
  // Gruppen: zusammenhängende Ketten von Überschneidungen; in jeder Gruppe die erste freie Spalte.
  let group: TimedBlock[] = [];
  let groupEnd = -1;
  const close = () => {
    const columns = Math.max(1, ...group.map((b) => b.column + 1));
    group.forEach((b) => (b.columns = columns));
    group = [];
  };
  for (const block of blocks) {
    if (block.start >= groupEnd) close();
    const taken = new Set(group.filter((b) => b.end > block.start).map((b) => b.column));
    let column = 0;
    while (taken.has(column)) column++;
    block.column = column;
    group.push(block);
    groupEnd = Math.max(groupEnd, block.end);
  }
  close();
  return blocks;
}

/** Ganztägige Termine eines Tages (Leiste über dem Raster). */
export function allDayOn(events: readonly PersonalEvent[], day: string): PersonalEvent[] {
  return events.filter((e) => e.all_day && onDay(e, day));
}

/** Andere Termine, die sich mit [start, end) überschneiden – für den Hinweis im Formular. Ganztägige zählen nicht. */
export function overlapping(events: readonly PersonalEvent[], start: Date, end: Date | null, ignoreId?: number): PersonalEvent[] {
  const from = start.getTime();
  const to = (end ?? new Date(from + MIN_LENGTH * 60_000)).getTime();
  return events.filter((e) => {
    if (e.all_day || (ignoreId !== undefined && e.id === ignoreId && !e.derived && !e.subscription)) return false;
    const a = new Date(e.starts_at).getTime();
    const b = e.ends_at ? new Date(e.ends_at).getTime() : a + MIN_LENGTH * 60_000;
    return a < to && b > from;
  });
}

/** Minuten auf ein Raster (Standard 15) runden – für Ziehen und Klick ins Raster. */
export function snapMinutes(minutes: number, step = 15): number {
  return Math.max(0, Math.min(24 * 60 - step, Math.round(minutes / step) * step));
}

/** „HH:MM“ aus Minuten ab Mitternacht. */
export function clock(minutes: number): string {
  return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(Math.round(minutes % 60)).padStart(2, '0')}`;
}

/** Darf der Termin im Raster gezogen werden? Nur eigene bearbeitbare Einzeltermine mit Uhrzeit – Serien, abgeleitete,
 *  abonnierte und fremde Termine ändert man über das Formular (dort mit Auswahl „nur dieser / folgende / alle“). */
export function canDrag(e: PersonalEvent): boolean {
  return !e.all_day && !e.recurrence && !e.derived && !e.subscription && e.can_edit !== false;
}

// ---------------------------------------------------------------------------
// Filter: Kategorie und Herkunft
// ---------------------------------------------------------------------------

/** Planner Phase 09: „Aus Bereichen“ ist nach Bereich getrennt filterbar (Finanzen, Haushalt, Reisen). */
export type EventOrigin = 'own' | 'shared' | 'projects' | 'finance' | 'home' | 'travel' | 'subscriptions';
export const ORIGIN_OPTIONS: { value: EventOrigin; label: string }[] = [
  { value: 'own', label: 'Eigene' },
  { value: 'shared', label: 'Gemeinsam & geteilt' },
  { value: 'projects', label: 'Projekte & Ziele' },
  { value: 'finance', label: 'Aus Finanzen' },
  { value: 'home', label: 'Aus Haushalt' },
  { value: 'travel', label: 'Aus Reisen' },
  { value: 'subscriptions', label: 'Abos' },
];

/** Bereich eines verknüpften Eintrags: Name, Symbol und Herkunft im Filter – Farbe nie allein (immer mit Text/Symbol). */
export type AreaDomain = 'finanzen' | 'haushalt' | 'reisen';
export const AREA_INFO: Record<AreaDomain, { name: string; icon: 'finance' | 'household' | 'travel'; origin: EventOrigin }> = {
  finanzen: { name: 'Finanzen', icon: 'finance', origin: 'finance' },
  haushalt: { name: 'Haushalt', icon: 'household', origin: 'home' },
  reisen: { name: 'Reisen', icon: 'travel', origin: 'travel' },
};
export function areaOf(e: PersonalEvent): AreaDomain | null {
  const domain = e.derived?.domain;
  return domain === 'finanzen' || domain === 'haushalt' || domain === 'reisen' ? domain : null;
}

/** Planner Phase 09: In der Monatszelle (zwei Plätze) stehen Termine vor Fristen aus Projekte & Ziele – eine Frist
 *  soll kein Treffen hinter „+1 weitere“ schieben. Sonst bleibt die Reihenfolge (stabil). */
export function deadlinesLast(events: readonly PersonalEvent[]): PersonalEvent[] {
  return [...events.filter((e) => !e.deadline), ...events.filter((e) => !!e.deadline)];
}

export function eventOrigin(e: PersonalEvent): EventOrigin {
  if (e.deadline) return 'projects';
  if (e.derived) return AREA_INFO[areaOf(e) ?? 'haushalt'].origin;
  if (e.subscription) return 'subscriptions';
  if (e.calendar || e.shared_by) return 'shared';
  return 'own';
}

export interface CalendarFilters {
  /** Ausgeblendete Kategorien und Herkünfte (leer = alles sichtbar). */
  hiddenCategories: readonly string[];
  hiddenOrigins: readonly EventOrigin[];
}
export const NO_FILTERS: CalendarFilters = { hiddenCategories: [], hiddenOrigins: [] };

export function applyFilters(events: readonly PersonalEvent[], filters: CalendarFilters): PersonalEvent[] {
  if (!filters.hiddenCategories.length && !filters.hiddenOrigins.length) return [...events];
  return events.filter(
    (e) => !filters.hiddenCategories.includes(e.category ?? 'sonstiges') && !filters.hiddenOrigins.includes(eventOrigin(e)),
  );
}

export const filterCount = (f: CalendarFilters) => f.hiddenCategories.length + f.hiddenOrigins.length;

// ---------------------------------------------------------------------------
// Erinnerungen und Zeitzonen
// ---------------------------------------------------------------------------

export const REMINDER_OPTIONS: { minutes: number; label: string }[] = [
  { minutes: 0, label: 'Zum Beginn' },
  { minutes: 10, label: '10 Min. vorher' },
  { minutes: 30, label: '30 Min. vorher' },
  { minutes: 60, label: '1 Std. vorher' },
  { minutes: 24 * 60, label: '1 Tag vorher' },
  { minutes: 7 * 24 * 60, label: '1 Woche vorher' },
];

/** Bei ganztägigen Terminen erinnert der Server um 09:00 am Tag (organisation/services.py) – die Beschriftung sagt das. */
export function reminderLabel(minutes: number, allDay: boolean): string {
  if (allDay) {
    if (minutes === 0) return 'Am Tag, 9 Uhr';
    if (minutes === 24 * 60) return 'Am Vortag, 9 Uhr';
  }
  return REMINDER_OPTIONS.find((o) => o.minutes === minutes)?.label ?? `${minutes} Min. vorher`;
}

export const browserTimezone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || 'Europe/Berlin';

/** Zeitzonen zur Auswahl: die eigene und die gespeicherte zuerst, dann alle IANA-Zonen des Browsers. */
export function timezoneOptions(...first: string[]): { value: string; label: string }[] {
  const all: string[] = typeof Intl.supportedValuesOf === 'function' ? Intl.supportedValuesOf('timeZone') : [];
  const ordered = [...new Set([...first.filter(Boolean), ...all])];
  return ordered.map((zone) => ({ value: zone, label: zone.replace(/_/g, ' ') }));
}

/** Wandelt Datum + Uhrzeit in einer IANA-Zone in einen Zeitpunkt (ISO, UTC). Lücken der Sommerzeit verschieben nach
 *  vorn (wie das Backend), doppelte Stunden nehmen das erste Vorkommen. */
export function zonedToIso(day: string, time: string, zone: string): string {
  const [y, m, d] = day.split('-').map(Number);
  const [hh, mm] = time.split(':').map(Number);
  const wall = Date.UTC(y, m - 1, d, hh, mm);
  const offset = (at: number) => {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: zone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
    }).formatToParts(new Date(at));
    const get = (t: string) => Number(parts.find((p) => p.type === t)!.value);
    return Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute')) - at;
  };
  // Zwei Kandidaten (Versatz vor und nach einer möglichen Umstellung); der frühere passende gewinnt.
  const before = wall - offset(wall - 12 * 3_600_000);
  const after = wall - offset(wall + 12 * 3_600_000);
  const fits = [before, after].filter((t) => t + offset(t) === wall).sort((a, b) => a - b);
  return new Date(fits[0] ?? before).toISOString();
}

/** Datum und Uhrzeit eines Zeitpunkts in einer Zone: { day: 'JJJJ-MM-TT', time: 'HH:MM' }. */
export function isoToZoned(iso: string, zone: string): { day: string; time: string } {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: zone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
  }).formatToParts(new Date(iso));
  const get = (t: string) => parts.find((p) => p.type === t)!.value;
  return { day: `${get('year')}-${get('month')}-${get('day')}`, time: `${get('hour')}:${get('minute')}` };
}
