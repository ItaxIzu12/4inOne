import { linkFor } from '../../shared/features/connections/connections-section';
import type { ConnectedObject } from '../../shared/features/connections/connections-api.service';
import type { IconName } from '../../shared/ui/icons/app-icon';
import { calendarWeek, isoDay } from '../../shared/utils/dates/calendar-week';
import { notYetCompletable } from '../household/shared/tasks-logic';
import type { PlanDomain, PlanItem, PlanOverview, PlanTask, PlanTrip } from './plan-api.service';

/** Eine Zeile in „Plan“: Termin oder Aufgabe, fertig zum Anzeigen. */
export interface PlanRow {
  key: string;
  tone: 'finance' | 'household' | 'organization' | 'travel';
  icon: IconName;
  title: string;
  meta: string;
  time: string;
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
  key: 'late' | 'today' | 'week' | 'later' | 'undated';
  label: string;
  rows: PlanRow[];
}

const AREA: Record<PlanDomain, Pick<PlanRow, 'tone' | 'icon'> & { label: string }> = {
  organisation: { tone: 'organization', icon: 'calendar', label: 'Organisation' },
  haushalt: { tone: 'household', icon: 'household', label: 'Haushalt' },
  reisen: { tone: 'travel', icon: 'travel', label: 'Reisen' },
  finanzen: { tone: 'finance', icon: 'finance', label: 'Finanzen' },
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
/** Montag der Woche aus der Adresse; Unsinn und fehlende Angaben führen zur laufenden Woche. */
export function weekStart(param: string | null, today: string): string {
  const valid = !!param && /^(19|20|21)\d\d-\d\d-\d\d$/.test(param) && !Number.isNaN(noon(param).getTime());
  return calendarWeek(valid ? param : today).start;
}

/** Eindeutig je Fälligkeit: Eine Routine rückt nach dem Abhaken weiter und ist dann eine neue Zeile. */
export const taskKey = (task: PlanTask): string => `${task.domain}-task-${task.id}-${task.due_date ?? ''}`;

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
    key: `${item.domain}-${item.kind}-${item.id}-${item.date}-${item.time ?? ''}`, tone: area.tone, icon: area.icon, title: item.title,
    // Die Uhrzeit gehört zum ersten Tag; an den folgenden wäre sie falsch
    time: day === item.date ? (item.time ?? '') : '',
    meta: join(area.label, item.context, item.local && day === item.date ? 'Ortszeit' : '', until), ...link, task: null, done: false, locked: '',
  };
}

export function taskRow(task: PlanTask, done: boolean, today: string, base: string, withDate: boolean): PlanRow {
  const area = AREA[task.domain];
  const early = task.domain === 'haushalt' && notYetCompletable(
    { due_date: task.due_date, recurrence: null, recurrence_days: task.recurrence_days ?? null, recurrence_months: task.recurrence_months ?? null }, noon(today));
  const locked = !task.can_complete ? 'nur ansehen' : early ? `Erst ${short(noon(task.due_date!))} fällig` : '';
  const query: PlanRow['query'] = task.domain === 'organisation' ? { kind: 'task', id: task.id }
    : task.domain === 'haushalt' ? { tab: 'aufgaben', task: task.id } : { trip: task.trip_id!, tab: 'planung' };
  return {
    key: taskKey(task), tone: area.tone, icon: 'check-circle', title: task.title, time: task.due_time ?? '',
    meta: join(area.label, task.context, withDate && task.due_date ? short(noon(task.due_date)) : '',
      !withDate && !done && task.due_date && task.due_date < today ? 'überfällig' : '', done || task.can_complete ? '' : locked),
    path: `${base}/${task.domain}`, query, task, done, locked: done ? '' : locked,
  };
}

/** Ganztägiges zuerst, dann nach Uhrzeit, dann Aufgaben ohne Uhrzeit. */
const slot = (row: PlanRow) => (row.time ? `1${row.time}` : row.task ? '2' : '0');

export function planDays(data: PlanOverview, tasks: PlanTask[], done: ReadonlySet<string>, start: string, today: string, base: string): PlanDay[] {
  return Array.from({ length: 7 }, (_, i) => {
    const date = addDays(start, i);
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
export function taskGroups(tasks: PlanTask[], done: ReadonlySet<string>, today: string, base: string): PlanGroup[] {
  const sunday = calendarWeek(today).end;
  const place = (due: string | null): PlanGroup['key'] => (!due ? 'undated' : due < today ? 'late' : due === today ? 'today' : due <= sunday ? 'week' : 'later');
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
