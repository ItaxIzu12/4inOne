import { RecurrenceMode, TaskDto } from '../data/household-api.service';
import { recurrenceLabel } from './household-logic';

/**
 * Home Phase 04 – Wiederholung von Haushaltsaufgaben im Frontend: Beschriftung, Regel-Baustein des Formulars und die
 * Rechnung des Demo-Haushalts. Maßgeblich ist das Backend (haushalt/recurrence.py, docs/home/HOME_RECURRENCE_RULES.md);
 * hier stehen nur die Fälle, die das Formular erzeugt: einfache Intervalle (Tage/Monate ab Startdatum, Monatsende
 * begrenzt) und wöchentliche Regeln mit Wochentagen (FREQ=WEEKLY;INTERVAL=n;BYDAY=…).
 * Gerechnet wird mit Kalendertagen in UTC – Sommerzeit verschiebt so keinen Tag.
 */

export const WEEKDAYS = [
  { code: 'MO', short: 'Mo', long: 'Montag' },
  { code: 'TU', short: 'Di', long: 'Dienstag' },
  { code: 'WE', short: 'Mi', long: 'Mittwoch' },
  { code: 'TH', short: 'Do', long: 'Donnerstag' },
  { code: 'FR', short: 'Fr', long: 'Freitag' },
  { code: 'SA', short: 'Sa', long: 'Samstag' },
  { code: 'SU', short: 'So', long: 'Sonntag' },
] as const;
export type WeekdayCode = (typeof WEEKDAYS)[number]['code'];

/** Vorschau-Grenze wie backend recurrence.MAX_PREVIEW. */
export const MAX_PREVIEW = 12;

function parse(iso: string): Date {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}
function iso(date: Date): string {
  return date.toISOString().slice(0, 10);
}
export function plusDays(day: string, days: number): string {
  const date = parse(day);
  date.setUTCDate(date.getUTCDate() + days);
  return iso(date);
}
/** Monate addieren, auf das Monatsende begrenzt (31.01. + 1 → 28./29.02.) – wie core/recurrence.add_months. */
export function plusMonths(day: string, months: number): string {
  const date = parse(day);
  const index = date.getUTCMonth() + months;
  const year = date.getUTCFullYear() + Math.floor(index / 12);
  const month = ((index % 12) + 12) % 12;
  const last = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return iso(new Date(Date.UTC(year, month, Math.min(date.getUTCDate(), last))));
}
/** ISO-Wochentag 0 = Montag … 6 = Sonntag. */
function weekday(day: string): number {
  return (parse(day).getUTCDay() + 6) % 7;
}

export function isRecurring(task: Pick<TaskDto, 'recurrence_days' | 'recurrence_months'> & { recurrence_mode?: RecurrenceMode }): boolean {
  return !!(task.recurrence_mode || task.recurrence_days || task.recurrence_months);
}

export interface WeeklyRule {
  days: WeekdayCode[];
  interval: number;
}

/** „Jeden Mo und Do“, „jeden 2. Samstag“ → RFC-5545-Regel (Reihenfolge Mo…So, INTERVAL=1 entfällt). */
export function buildWeeklyRule(days: readonly WeekdayCode[], interval = 1): string {
  const ordered = WEEKDAYS.map((w) => w.code).filter((c) => days.includes(c));
  return ['FREQ=WEEKLY', interval > 1 ? `INTERVAL=${interval}` : '', `BYDAY=${ordered.join(',')}`].filter(Boolean).join(';');
}

/** Wöchentliche Regel mit Wochentagen lesen; andere Regeln (vom Server) → null. */
export function parseWeeklyRule(rule: string | null | undefined): WeeklyRule | null {
  if (!rule) return null;
  const parts = Object.fromEntries(rule.split(';').map((p) => p.split('=') as [string, string]));
  if (parts['FREQ'] !== 'WEEKLY' || !parts['BYDAY']) return null;
  if (Object.keys(parts).some((k) => !['FREQ', 'INTERVAL', 'BYDAY'].includes(k))) return null;
  const days = parts['BYDAY'].split(',') as WeekdayCode[];
  if (!days.every((d) => WEEKDAYS.some((w) => w.code === d))) return null;
  const interval = parts['INTERVAL'] ? Number(parts['INTERVAL']) : 1;
  return Number.isInteger(interval) && interval >= 1 ? { days, interval } : null;
}

/** Bis zu `count` reguläre Termine ≥ `lower` einer Kalenderserie ab `start`. */
export function calendarDates(start: string, rule: string, days: number | null, months: number | null, lower: string, count: number): string[] {
  const out: string[] = [];
  const weekly = parseWeeklyRule(rule);
  if (weekly) {
    const chosen = new Set(weekly.days.map((c) => WEEKDAYS.findIndex((w) => w.code === c)));
    const weekStart = plusDays(start, -weekday(start));
    for (let week = 0; out.length < count && week < 600; week += weekly.interval) {
      for (let d = 0; d < 7; d++) {
        const day = plusDays(weekStart, week * 7 + d);
        if (chosen.has(d) && day >= start && day >= lower) out.push(day);
        if (out.length >= count) break;
      }
    }
    return out;
  }
  if (rule || !(days || months)) return out;
  for (let step = 0; out.length < count && step < 20000; step++) {
    const day = days ? plusDays(start, days * step) : plusMonths(start, (months ?? 1) * step);
    if (day >= lower) out.push(day);
  }
  return out;
}

export function nextCalendar(start: string, rule: string, days: number | null, months: number | null, after: string): string | null {
  return calendarDates(start, rule, days, months, plusDays(after, 1), 1)[0] ?? null;
}

/** Modell „Erledigung“: Erledigungstag + Intervall. */
export function afterCompletion(doneOn: string, days: number | null, months: number | null): string {
  return days ? plusDays(doneOn, days) : plusMonths(doneOn, months ?? 1);
}

function unit(n: number, one: string, many: string): string {
  return n === 1 ? one : `${n} ${many}`;
}

/** Beschriftung des Rhythmus: „jeden Mo, Do“, „alle 2 Wochen: Sa“, „7 Tage nach Erledigung“, „monatlich“. */
export function repeatLabel(task: Pick<TaskDto, 'recurrence_days' | 'recurrence_months'> & { recurrence_mode?: RecurrenceMode; rrule?: string }): string {
  if (task.recurrence_mode === 'erledigung') {
    const span = task.recurrence_months
      ? unit(task.recurrence_months, '1 Monat', 'Monate')
      : task.recurrence_days && task.recurrence_days % 7 === 0
        ? unit(task.recurrence_days / 7, '1 Woche', 'Wochen')
        : unit(task.recurrence_days ?? 1, '1 Tag', 'Tage');
    return `${span} nach Erledigung`;
  }
  const weekly = parseWeeklyRule(task.rrule);
  if (weekly) {
    const names = weekly.days.map((c) => WEEKDAYS.find((w) => w.code === c)!.short).join(', ');
    return weekly.interval > 1 ? `alle ${weekly.interval} Wochen: ${names}` : `jeden ${names}`;
  }
  if (task.rrule) return 'eigene Regel';
  return recurrenceLabel(task.recurrence_days, task.recurrence_months);
}

/** Erinnerungen wie backend reminders.OFFSETS (Minuten vor Fälligkeit; ohne Uhrzeit gilt 09:00). */
export const REMINDER_OPTIONS: { value: number; label: string }[] = [
  { value: 0, label: 'Zur Fälligkeit' },
  { value: 15, label: '15 Minuten vorher' },
  { value: 60, label: '1 Stunde vorher' },
  { value: 180, label: '3 Stunden vorher' },
  { value: 1440, label: '1 Tag vorher' },
  { value: 2880, label: '2 Tage vorher' },
  { value: 10080, label: '1 Woche vorher' },
];
