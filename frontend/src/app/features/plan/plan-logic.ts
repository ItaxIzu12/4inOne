import { linkFor } from '../../shared/features/connections/connections-section';
import type { ConnectedObject } from '../../shared/features/connections/connections-api.service';
import type { IconName } from '../../shared/ui/icons/app-icon';
import { calendarWeek, isoDay } from '../../shared/utils/dates/calendar-week';
import { notYetCompletable } from '../household/shared/tasks-logic';
import { WeekStart, weekStartDay } from '../organization/shared/calendar-logic';
import type { PlanDomain, PlanDone, PlanItem, PlanOverview, PlanSharing, PlanTask, PlanTrip } from './plan-api.service';
import { taskKey } from './task-ticks';

/** Eine Zeile in „Plan“: Termin oder Aufgabe, fertig zum Anzeigen. */
export interface PlanRow {
  key: string;
  tone: 'finance' | 'household' | 'organization' | 'travel';
  icon: IconName;
  title: string;
  meta: string;
  time: string;
  /** Mit wem geteilt; leer = nur ich sehe den Eintrag */
  shared: string;
  path: string;
  query: Record<string, string | number>;
  /** null = Termin */
  task: PlanTask | null;
  done: boolean;
  /** Warum der Haken gesperrt ist, sonst leer */
  locked: string;
}
export interface PlanDay {
  date: string;
  label: string;
  isToday: boolean;
  trips: PlanTrip[];
  rows: PlanRow[];
}
export interface PlanGroup {
  key: 'late' | 'today' | 'week' | 'later' | 'undated' | 'done';
  label: string;
  rows: PlanRow[];
}

const AREA: Record<PlanDomain, Pick<PlanRow, 'tone' | 'icon'> & { label: string }> = {
  organisation: { tone: 'organization', icon: 'calendar', label: 'Organisation' },
  haushalt: { tone: 'household', icon: 'household', label: 'Haushalt' },
  reisen: { tone: 'travel', icon: 'travel', label: 'Reisen' },
  finanzen: { tone: 'finance', icon: 'finance', label: 'Finanzen' },
};
/** Punkt vor dem Bereich in der Filterauswahl */
export const AREA_COLOR: Record<PlanDomain, string> = {
  organisation: 'var(--organization-accent)', haushalt: 'var(--household-accent)', reisen: 'var(--travel-accent)', finanzen: 'var(--finance-accent)',
};
export const areaLabel = (name: string): string => AREA[name as PlanDomain]?.label ?? 'Fristen und Zahlungen';

const noon = (day: string) => new Date(`${day}T12:00`);
export function addDays(day: string, days: number): string {
  const date = noon(day);
  date.setDate(date.getDate() + days);
  return isoDay(date);
}
const LONG = new Intl.DateTimeFormat('de-DE', { weekday: 'long', day: 'numeric', month: 'long' });
const SHORT = new Intl.DateTimeFormat('de-DE', { weekday: 'short', day: 'numeric', month: 'short' });
/** Mit geschützten Leerzeichen, damit „4. Jan.“ nie auf zwei Zeilen zerfällt */
const short = (at: Date) => SHORT.format(at).replaceAll(' ', '\u00a0');
const DAY = new Intl.DateTimeFormat('de-DE', { day: 'numeric', month: 'short' });

export function dayLabel(day: string, today: string): string {
  const name = day === today ? 'Heute' : day === addDays(today, 1) ? 'Morgen' : '';
  return name ? `${name}, ${DAY.format(noon(day))}` : LONG.format(noon(day));
}
export function rangeLabel(start: string, end: string): string {
  return start === end ? DAY.format(noon(start)) : `${DAY.format(noon(start))} – ${DAY.format(noon(end))}`;
}
/** Tag aus der Adresse; Unsinn und fehlende Angaben führen zu heute. */
export function dayFrom(param: string | null, today: string): string {
  // isoDay fängt Tage, die es nicht gibt: Der 31. Februar wäre sonst der 3. März
  return param && /^(19|20|21)\d\d-\d\d-\d\d$/.test(param) && !Number.isNaN(noon(param).getTime()) && isoDay(noon(param)) === param ? param : today;
}
/** Derselbe Tag im Nachbarmonat, höchstens dessen letzter (31. Januar → 28. Februar). */
export function addMonths(day: string, months: number): string {
  const at = noon(day);
  const last = new Date(at.getFullYear(), at.getMonth() + months + 1, 0, 12);
  return isoDay(new Date(last.getFullYear(), last.getMonth(), Math.min(at.getDate(), last.getDate()), 12));
}
const MONTH = new Intl.DateTimeFormat('de-DE', { month: 'long', year: 'numeric' });
export const monthLabel = (day: string): string => MONTH.format(noon(day));
/** Kalenderwoche der Woche ab `start`: Sie gehört zum Donnerstag, auch wenn die Woche sonntags beginnt. */
export const weekNumber = (start: string): number => calendarWeek(addDays(start, 3)).week;

// ---------------------------------------------------------------------------
// Filter
// ---------------------------------------------------------------------------

export type Sharing = 'alle' | 'persoenlich' | 'geteilt';
export type TaskStatus = 'offen' | 'ueberfaellig' | 'erledigt';
export interface PlanFilter {
  area: PlanDomain | 'alle';
  sharing: Sharing;
}
export const AREAS = ['organisation', 'haushalt', 'reisen', 'finanzen'] as const satisfies readonly PlanDomain[];
/** Der Wert aus der Adresse, wenn es ihn gibt, sonst der erste. */
export const oneOf = <T extends string>(value: string | null, all: readonly T[]): T => all.find((v) => v === value) ?? all[0];

export function fits(row: PlanSharing, domain: PlanDomain, filter: PlanFilter): boolean {
  return (filter.area === 'alle' || filter.area === domain) && (filter.sharing === 'alle' || (filter.sharing === 'geteilt') === !!row.shared);
}
export function filterPlan(data: PlanOverview, filter: PlanFilter): PlanOverview {
  return {
    ...data,
    items: data.items.filter((i) => fits(i, i.domain, filter)),
    tasks: data.tasks.filter((t) => fits(t, t.domain, filter)),
    trips: data.trips.filter((t) => fits(t, 'reisen', filter)),
    done: data.done?.filter((t) => fits(t, t.domain, filter)),
  };
}
const sharedText = (row: PlanSharing) => (row.shared ? row.shared_label || 'Geteilt' : '');

const join = (...parts: string[]) => parts.filter(Boolean).join(' · ');

function itemRow(item: PlanItem, day: string, base: string): PlanRow {
  const area = AREA[item.domain];
  let link: Pick<PlanRow, 'path' | 'query'>;
  if (item.kind === 'deadline') {
    const target = linkFor({ type: item.source_type, id: item.source_id } as ConnectedObject);
    link = { path: base + target.path.join('/'), query: target.query };
  } else if (item.domain === 'reisen') {
    link = { path: `${base}/reisen`, query: { trip: item.trip_id!, ...(item.kind === 'event' ? {} : { tab: 'planung' }) } };
  } else {
    link = { path: `${base}/organisation`, query: item.kind === 'event' ? { kind: 'event', id: item.id } : { tab: 'calendar' } };
  }
  const until = item.end_date ? (day < item.end_date ? `bis ${short(noon(item.end_date))}` : 'letzter Tag') : '';
  return {
    shared: sharedText(item),
    key: `${item.domain}-${item.kind}-${item.id}-${item.date}-${item.time ?? ''}`, tone: area.tone, icon: area.icon, title: item.title,
    // Die Uhrzeit gehört zum ersten Tag; an den folgenden wäre sie falsch
    time: day === item.date ? (item.time ?? '') : '',
    meta: join(area.label, item.context, item.local && day === item.date ? 'Ortszeit' : '', until), ...link, task: null, done: false, locked: '',
  };
}

function taskLink(task: PlanTask, base: string): Pick<PlanRow, 'path' | 'query'> {
  const query: PlanRow['query'] = task.domain === 'organisation' ? { kind: 'task', id: task.id }
    : task.domain === 'haushalt' ? { tab: 'aufgaben', task: task.id } : { trip: task.trip_id!, tab: 'planung' };
  return { path: `${base}/${task.domain}`, query };
}

/** Erledigtes zum Nachsehen: ohne Haken, wieder geöffnet wird im Bereich. */
export function doneRow(task: PlanDone, index: number, base: string): PlanRow {
  const area = AREA[task.domain];
  return {
    ...taskLink(task, base), shared: sharedText(task), key: `${task.domain}-done-${task.id}-${index}`, tone: area.tone, icon: 'check-circle',
    title: task.title, time: '', meta: join(area.label, task.context, task.done_on ? `erledigt ${short(noon(task.done_on))}` : 'erledigt'),
    task: null, done: true, locked: '',
  };
}

export function taskRow(task: PlanTask, done: boolean, today: string, base: string, withDate: boolean): PlanRow {
  const area = AREA[task.domain];
  const early = task.domain === 'haushalt' && notYetCompletable(
    { due_date: task.due_date, recurrence: null, recurrence_days: task.recurrence_days ?? null, recurrence_months: task.recurrence_months ?? null }, noon(today));
  const locked = !task.can_complete ? 'nur ansehen' : early ? `Erst ${short(noon(task.due_date!))} fällig` : '';
  return {
    ...taskLink(task, base), shared: sharedText(task), key: taskKey(task), tone: area.tone, icon: 'check-circle', title: task.title, time: task.due_time ?? '',
    meta: join(area.label, task.context, withDate && task.due_date ? short(noon(task.due_date)) : '',
      !withDate && !done && task.due_date && task.due_date < today ? 'überfällig' : '', done || task.can_complete ? '' : locked),
    task, done, locked: done ? '' : locked,
  };
}

/** Ganztägiges zuerst, dann nach Uhrzeit, dann Aufgaben ohne Uhrzeit. */
const slot = (row: PlanRow) => (row.time ? `1${row.time}` : row.task ? '2' : '0');

export function planDays(data: PlanOverview, tasks: PlanTask[], done: ReadonlySet<string>, days: readonly string[], today: string, base: string): PlanDay[] {
  return days.map((date) => {
    const rows = [
      ...data.items.filter((item) => item.date <= date && (item.end_date ?? item.date) >= date).map((item) => itemRow(item, date, base)),
      ...tasks.filter((task) => task.due_date === date).map((task) => taskRow(task, done.has(taskKey(task)), today, base, false)),
    ];
    return {
      date, label: dayLabel(date, today), isToday: date === today, trips: data.trips.filter((t) => t.start_date <= date && t.end_date >= date),
      rows: rows.sort((a, b) => slot(a).localeCompare(slot(b))),
    };
  });
}

/** Alle offenen Aufgaben nach Dringlichkeit; leere Gruppen entfallen. */
export function taskGroups(tasks: PlanTask[], done: ReadonlySet<string>, today: string, base: string, weekBegins: WeekStart = 1): PlanGroup[] {
  const lastDay = addDays(weekStartDay(today, weekBegins), 6);
  const place = (due: string | null): PlanGroup['key'] => (!due ? 'undated' : due < today ? 'late' : due === today ? 'today' : due <= lastDay ? 'week' : 'later');
  const groups: PlanGroup[] = [
    { key: 'late', label: 'Überfällig', rows: [] },
    { key: 'today', label: 'Heute', rows: [] },
    { key: 'week', label: 'Diese Woche', rows: [] },
    { key: 'later', label: 'Später', rows: [] },
    { key: 'undated', label: 'Ohne Datum', rows: [] },
  ];
  const order = (t: PlanTask) => `${t.due_date ?? '9'} ${t.due_time ?? '99'}`;
  for (const task of [...tasks].sort((a, b) => order(a).localeCompare(order(b)))) {
    const key = place(task.due_date);
    groups.find((g) => g.key === key)!.rows.push(taskRow(task, done.has(taskKey(task)), today, base, key !== 'today'));
  }
  return groups.filter((g) => g.rows.length);
}
