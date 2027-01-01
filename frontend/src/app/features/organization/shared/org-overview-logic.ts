import type { DerivedCalendarItem } from '../../../shared/features/connections/auto-links-api.service';
import type { DailyFocusEntry, PersonalEvent, PersonalNote, PersonalTask, PlannerDeadline, PlannerProject } from '../data/organization-api.service';
import { localDay } from './organization-logic';

/**
 * Planner Phase 04 – Übersicht: reine Auswahl-Regeln (ohne Angular, einzeln getestet). Die Übersicht zeigt immer nur
 * eine Auswahl und führt für alles Weitere in den passenden Reiter.
 */

/** Höchstens so viele Aufgaben stehen im Tagesfokus (wie organisation.models.DailyFocus.MAX_PER_DAY). */
export const FOCUS_MAX = 3;

export function addDays(day: string, days: number): string {
  const [y, m, d] = day.split('-').map(Number);
  return localDay(new Date(y, m - 1, d + days));
}

export interface OverviewTasks {
  overdue: PersonalTask[];
  today: PersonalTask[];
  /** Ohne Fälligkeit, aber relevant: hohe Priorität oder schon angefangen. */
  undated: PersonalTask[];
}

const PRIORITY_RANK: Record<PersonalTask['priority'], number> = { HIGH: 0, MEDIUM: 1, LOW: 2 };
const byTime = (a: PersonalTask, b: PersonalTask) =>
  (a.due_time ?? '99').localeCompare(b.due_time ?? '99') || PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority] || a.id - b.id;

/** Aufgaben der Übersicht, ohne die im Tagesfokus (die stehen schon dort) und ohne erledigte. */
export function overviewTasks(tasks: readonly PersonalTask[], today: string, focusIds: ReadonlySet<number>): OverviewTasks {
  const open = tasks.filter((t) => t.status !== 'DONE' && !focusIds.has(t.id));
  return {
    overdue: open.filter((t) => !!t.due_date && t.due_date < today).sort((a, b) => a.due_date!.localeCompare(b.due_date!) || byTime(a, b)),
    today: open.filter((t) => t.due_date === today).sort(byTime),
    undated: open
      .filter((t) => !t.due_date && (t.priority === 'HIGH' || t.status === 'IN_PROGRESS'))
      .sort((a, b) => PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority] || a.id - b.id),
  };
}

/** Vorschläge für den Tagesfokus: offene Aufgaben, die noch nicht drin sind – Überfälliges, Heutiges, Wichtiges zuerst. */
export function focusCandidates(tasks: readonly PersonalTask[], focusIds: ReadonlySet<number>, today: string, max = 8): PersonalTask[] {
  const rank = (t: PersonalTask) => {
    if (t.due_date && t.due_date < today) return 0;
    if (t.due_date === today) return 1;
    if (t.priority === 'HIGH' || t.status === 'IN_PROGRESS') return 2;
    return t.due_date ? 3 : 4;
  };
  return tasks
    .filter((t) => t.status !== 'DONE' && !focusIds.has(t.id))
    .sort((a, b) => rank(a) - rank(b) || (a.due_date ?? '9999').localeCompare(b.due_date ?? '9999') || byTime(a, b))
    .slice(0, max);
}

export interface FocusRow {
  entry: DailyFocusEntry;
  /** Die Aufgabe, wie die Seite sie gerade kennt (nach dem Abhaken sofort aktuell), sonst die vom Server mitgelieferte. */
  task: Pick<PersonalTask, 'id' | 'title' | 'status' | 'priority' | 'due_date' | 'due_time' | 'project'>;
  full: PersonalTask | null;
}

export function focusRows(entries: readonly DailyFocusEntry[], tasks: readonly PersonalTask[]): FocusRow[] {
  const byId = new Map(tasks.map((t) => [t.id, t]));
  return entries.map((entry) => {
    const full = byId.get(entry.task.id) ?? null;
    return { entry, task: full ?? entry.task, full };
  });
}

export function focusProgress(rows: readonly FocusRow[]): { done: number; total: number } {
  return { done: rows.filter((r) => r.task.status === 'DONE').length, total: rows.length };
}

export type UpcomingKind = 'task' | 'project' | 'derived' | 'event';

export interface UpcomingItem {
  key: string;
  kind: UpcomingKind;
  date: string;
  title: string;
  /** Herkunft in Worten: „Aufgabe“, „Ziel“, „Aus Finanzen › Vertrag“ … */
  origin: string;
  task?: PersonalTask;
  /** Planner Phase 09: Zieldatum oder Meilenstein eines laufenden Projekts (GET deadlines/). */
  deadline?: PlannerDeadline;
  derived?: DerivedCalendarItem;
  /** Nur „Nächste Tage“ (neue Navigation): eigener oder gemeinsamer Termin. */
  event?: PersonalEvent;
}

const DERIVED_LABEL: Partial<Record<DerivedCalendarItem['kind'], string>> = {
  CONTRACT_REMINDER: 'Aus Haushalt › Vertrag',
  DEVICE_MAINTENANCE: 'Aus Haushalt › Gerät',
  TRIP_CALENDAR: 'Aus Reisen',
  TRIP_ITINERARY: 'Aus Reisen › Ablauf',
  SAVINGS_REMINDER: 'Aus Finanzen › Sparziel',
};

/** Marke am Eintrag: woher er kommt – bei Reisen auch, WELCHE Reise bzw. was für eine („Reise · Städtereise · Zug“,
 *  „Reise „Berlin Wochenende“ · Ablauf“). Kalender und Übersicht benutzen dieselbe Beschriftung. */
export function derivedLabel(item: DerivedCalendarItem): string {
  if (item.kind === 'TRIP_CALENDAR') return item.context ? `Reise · ${item.context}` : 'Aus Reisen';
  if (item.kind === 'TRIP_ITINERARY') return item.context ? `Reise „${item.context}“ · Ablauf` : 'Aus Reisen › Ablauf';
  return DERIVED_LABEL[item.kind] ?? 'Verbunden';
}

/**
 * „Demnächst“: was in den nächsten Tagen fällig wird – eigene Aufgaben (7 Tage), Fristen laufender Projekte und Ziele
 * (Zieldaten und offene Meilensteine, 30 Tage, seit Phase 09 vom Server berechnet) und Einträge aus Finanzen, Haushalt und Reisen (14 Tage, über die Connection Engine). Heute steht schon in
 * Agenda und Aufgaben; deshalb ab morgen. Nach Datum, höchstens `max`.
 */
export function upcoming(
  tasks: readonly PersonalTask[],
  deadlines: readonly PlannerDeadline[],
  derived: readonly DerivedCalendarItem[],
  today: string,
  max = 6,
): UpcomingItem[] {
  const tomorrow = addDays(today, 1);
  const items: UpcomingItem[] = [
    ...tasks
      .filter((t) => t.status !== 'DONE' && !!t.due_date && t.due_date >= tomorrow && t.due_date <= addDays(today, 7))
      .map((t): UpcomingItem => ({ key: `t${t.id}`, kind: 'task', date: t.due_date!, title: t.title, origin: 'Aufgabe', task: t })),
    ...deadlines
      .filter((d) => d.date >= tomorrow && d.date <= addDays(today, 30))
      .map((d): UpcomingItem => ({
        key: d.key, kind: 'project', date: d.date, title: d.title, deadline: d,
        origin: d.kind === 'MILESTONE' ? `Meilenstein · ${d.project_title}` : d.project_kind === 'GOAL' ? 'Ziel' : 'Projekt',
      })),
    ...derived
      .filter((d) => d.date >= tomorrow && d.date <= addDays(today, 14))
      .map((d): UpcomingItem => ({ key: `d${d.key}`, kind: 'derived', date: d.date, title: d.title, origin: derivedLabel(d), derived: d })),
  ];
  return items.sort((a, b) => a.date.localeCompare(b.date) || a.key.localeCompare(b.key)).slice(0, max);
}

/** Zuletzt bearbeitete Notizen (nicht die angehefteten zuerst – hier zählt, woran man zuletzt saß). */
export function recentNotes(notes: readonly PersonalNote[], max = 3): PersonalNote[] {
  return [...notes].sort((a, b) => b.updated_at.localeCompare(a.updated_at) || b.id - a.id).slice(0, max);
}

/** Aktive Projekte und Ziele, das nächste Zieldatum zuerst (ohne Datum zuletzt). */
export function activeProjects(projects: readonly PlannerProject[], max = 3): PlannerProject[] {
  return projects
    .filter((p) => p.status === 'ACTIVE' && !p.archived_at)
    .sort((a, b) => (a.target_date ?? '9999').localeCompare(b.target_date ?? '9999') || a.position - b.position || a.id - b.id)
    .slice(0, max);
}

/**
 * „Nächste Tage“ (neue Navigation): Termine der nächsten 7 Tage zusammen mit allem aus „Demnächst“, nach Tag und
 * Uhrzeit. Eine Serie steht nur mit ihrem nächsten Vorkommen da. Zeitblöcke, Fristen und Einträge aus anderen Bereichen
 * kommen schon über `soon` und zählen hier nicht noch einmal.
 */
export function nextDays(events: readonly PersonalEvent[], soon: readonly UpcomingItem[], today: string, max = 5): UpcomingItem[] {
  const seen = new Set<number>();
  const own = events
    .filter((e) => !e.derived && !e.deadline && !e.block)
    .map((event) => ({ event, date: localDay(new Date(event.starts_at)) }))
    .filter(({ date }) => date > today && date <= addDays(today, 7))
    .sort((a, b) => a.event.starts_at.localeCompare(b.event.starts_at))
    .filter(({ event }) => !seen.has(event.id) && !!seen.add(event.id))
    .map(({ event, date }): UpcomingItem => ({ key: `e${event.id}`, kind: 'event', date, title: event.title, origin: 'Termin', event }));
  const time = (i: UpcomingItem) => (i.event && !i.event.all_day ? new Date(i.event.starts_at).getTime() : 0);
  return [...own, ...soon].sort((a, b) => a.date.localeCompare(b.date) || time(a) - time(b) || a.key.localeCompare(b.key)).slice(0, max);
}

/** „Seit gestern überfällig“ · „Seit 3 Tagen überfällig“. */
export function lateSince(due: string, today: string): string {
  const days = Math.round((Date.parse(`${today}T12:00Z`) - Date.parse(`${due}T12:00Z`)) / 86_400_000);
  return days <= 1 ? 'Seit gestern überfällig' : `Seit ${days} Tagen überfällig`;
}
