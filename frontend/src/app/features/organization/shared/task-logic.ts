import { EventCategory, PersonalTask, PlannerTag, TaskBulkChanges, TaskList, TaskPriority, TaskStatus } from '../data/organization-api.service';
import { addDays } from './org-overview-logic';
import { isRecurring, localDay } from './organization-logic';

/** Geänderte und gelöschte Aufgaben – Meldung an die Hülle (Aufgaben, Projekte & Ziele). */
export interface TasksChanged {
  tasks: PersonalTask[];
  deleted: number[];
}

/**
 * Aufgaben-Logik ohne Angular (Planner Phase 06, docs/planner/06-tasks.md). Ansichten, Statusübergänge, Sortierung,
 * Schnellerfassung und Rückgängig. Die Ansichten entsprechen `services.filter_task_view` im Backend.
 */

// ---------------------------------------------------------------------------- Status

export const STATUS_LABEL: Record<TaskStatus, string> = {
  OPEN: 'Offen',
  IN_PROGRESS: 'In Bearbeitung',
  DONE: 'Erledigt',
  REOPENED: 'Wiedereröffnet',
  ARCHIVED: 'Archiviert',
};

/** Erlaubte Übergänge wie services.TASK_TRANSITIONS. Archiviert verlässt man nur über „Wiederherstellen“. */
export const TASK_TRANSITIONS: Record<TaskStatus, readonly TaskStatus[]> = {
  OPEN: ['IN_PROGRESS', 'DONE', 'ARCHIVED'],
  IN_PROGRESS: ['OPEN', 'DONE', 'ARCHIVED'],
  DONE: ['REOPENED', 'ARCHIVED'],
  REOPENED: ['IN_PROGRESS', 'DONE', 'ARCHIVED'],
  ARCHIVED: [],
};

export const ACTIVE_STATUSES: readonly TaskStatus[] = ['OPEN', 'IN_PROGRESS', 'REOPENED'];
export const isActive = (t: PersonalTask) => ACTIVE_STATUSES.includes(t.status) && !t.archived_at;
export const canMove = (from: TaskStatus, to: TaskStatus) => from === to || TASK_TRANSITIONS[from].includes(to);

/** Auswahl im Formular: der aktuelle Status und wohin es von dort geht (ohne Archiviert – dafür gibt es einen Knopf). */
export function statusChoices(current: TaskStatus): { value: TaskStatus; label: string }[] {
  return [current, ...TASK_TRANSITIONS[current]].filter((s) => s !== 'ARCHIVED' || current === 'ARCHIVED').map((value) => ({ value, label: STATUS_LABEL[value] }));
}

/** Haken: aktive Aufgaben werden erledigt, erledigte wieder geöffnet (REOPENED). */
export const toggledStatus = (t: PersonalTask): TaskStatus => (t.status === 'DONE' ? 'REOPENED' : 'DONE');

// ---------------------------------------------------------------------------- Ansichten

export type TaskViewKey = 'inbox' | 'today' | 'upcoming' | 'overdue' | 'all' | 'done' | 'archive';
export type TaskScope = { kind: 'view'; key: TaskViewKey } | { kind: 'list'; id: number };

export const TASK_VIEW_OPTIONS: { key: TaskViewKey; label: string; icon: 'clipboard' | 'sun' | 'calendar' | 'clock' | 'list' | 'check-circle' | 'archive' }[] = [
  { key: 'inbox', label: 'Inbox', icon: 'clipboard' },
  { key: 'today', label: 'Heute', icon: 'sun' },
  { key: 'upcoming', label: 'Anstehend', icon: 'calendar' },
  { key: 'overdue', label: 'Überfällig', icon: 'clock' },
  { key: 'all', label: 'Alle Aufgaben', icon: 'list' },
  { key: 'done', label: 'Erledigt', icon: 'check-circle' },
  { key: 'archive', label: 'Archiv', icon: 'archive' },
];

/** Hauptaufgaben einer Ansicht oder Liste. Unteraufgaben stehen nur unter ihrer Hauptaufgabe. */
export function tasksInScope(tasks: readonly PersonalTask[], scope: TaskScope, today: string): PersonalTask[] {
  const top = tasks.filter((t) => !t.parent_id);
  if (scope.kind === 'list') return top.filter((t) => t.list_id === scope.id && (isActive(t) || t.status === 'DONE'));
  switch (scope.key) {
    case 'inbox':
      return top.filter((t) => isActive(t) && !t.list_id && !t.project_id);
    case 'today':
      return top.filter((t) => isActive(t) && !!t.due_date && t.due_date <= today);
    case 'upcoming':
      return top.filter((t) => isActive(t) && !!t.due_date && t.due_date > today);
    case 'overdue':
      return top.filter((t) => isActive(t) && !!t.due_date && t.due_date < today);
    case 'all':
      return top.filter(isActive);
    case 'done':
      return top.filter((t) => t.status === 'DONE' && !t.archived_at);
    case 'archive':
      return top.filter((t) => !!t.archived_at);
  }
}

export function scopeTitle(scope: TaskScope, lists: readonly TaskList[]): string {
  if (scope.kind === 'list') return lists.find((l) => l.id === scope.id)?.name ?? 'Liste';
  return TASK_VIEW_OPTIONS.find((v) => v.key === scope.key)!.label;
}

/** Was eine neue Aufgabe aus der Schnellerfassung in dieser Ansicht mitbekommt (Liste, „heute“, „morgen“). */
export function captureDefaults(scope: TaskScope, today: string): Partial<PersonalTask> {
  if (scope.kind === 'list') return { list_id: scope.id };
  if (scope.key === 'today' || scope.key === 'overdue') return { due_date: today };
  if (scope.key === 'upcoming') return { due_date: addDays(today, 1) };
  return {};
}

// ---------------------------------------------------------------------------- Filter und Sortierung

export type TaskSort = 'smart' | 'due' | 'priority' | 'title' | 'updated' | 'manual';
export const SORT_OPTIONS: { value: TaskSort; label: string }[] = [
  { value: 'smart', label: 'Empfohlen' },
  { value: 'due', label: 'Fälligkeit' },
  { value: 'priority', label: 'Priorität' },
  { value: 'title', label: 'Titel' },
  { value: 'updated', label: 'Zuletzt geändert' },
  { value: 'manual', label: 'Eigene Reihenfolge' },
];
const RANK: Record<TaskPriority, number> = { HIGH: 0, MEDIUM: 1, LOW: 2 };
const due = (t: PersonalTask) => `${t.due_date ?? '9999-99-99'}T${t.due_time ?? '99'}`;

export function sortTasks(tasks: readonly PersonalTask[], sort: TaskSort): PersonalTask[] {
  const list = [...tasks];
  const by: Record<TaskSort, (a: PersonalTask, b: PersonalTask) => number> = {
    // In Bearbeitung zuerst, dann Fälligkeit, dann Priorität – so liest sich eine Liste von oben nach unten
    smart: (a, b) => Number(b.status === 'IN_PROGRESS') - Number(a.status === 'IN_PROGRESS') || due(a).localeCompare(due(b)) || RANK[a.priority] - RANK[b.priority] || a.id - b.id,
    due: (a, b) => due(a).localeCompare(due(b)) || a.id - b.id,
    priority: (a, b) => RANK[a.priority] - RANK[b.priority] || due(a).localeCompare(due(b)) || a.id - b.id,
    title: (a, b) => a.title.localeCompare(b.title, 'de') || a.id - b.id,
    updated: (a, b) => (b.updated_at ?? '').localeCompare(a.updated_at ?? '') || b.id - a.id,
    manual: (a, b) => (a.position ?? 0) - (b.position ?? 0) || a.id - b.id,
  };
  return list.sort(by[sort]);
}

export type TaskFilterKey = 'high' | 'in-progress' | 'recurring' | 'no-date' | `tag:${number}`;
export interface TaskFilter {
  query: string;
  active: readonly string[];
}

/** Suche (Titel, Beschreibung, Projekt, Schlagwörter) und Filter-Chips – alle aktiven Chips müssen passen. */
export function applyTaskFilter(tasks: readonly PersonalTask[], filter: TaskFilter, tags: readonly PlannerTag[]): PersonalTask[] {
  const q = filter.query.trim().toLocaleLowerCase('de');
  const tagName = new Map(tags.map((t) => [t.id, t.name]));
  return tasks.filter((t) => {
    if (q) {
      const text = [t.title, t.description, t.project ?? '', ...(t.tag_ids ?? []).map((id) => tagName.get(id) ?? '')].join('\n').toLocaleLowerCase('de');
      if (!text.includes(q)) return false;
    }
    return filter.active.every((key) => {
      if (key === 'high') return t.priority === 'HIGH';
      if (key === 'in-progress') return t.status === 'IN_PROGRESS';
      if (key === 'recurring') return isRecurring(t);
      if (key === 'no-date') return !t.due_date;
      if (key.startsWith('tag:')) return (t.tag_ids ?? []).includes(Number(key.slice(4)));
      return true;
    });
  });
}

// ---------------------------------------------------------------------------- Gruppen

export interface TaskGroup {
  key: string;
  label: string;
  late: boolean;
  tasks: PersonalTask[];
}

const WEEKDAY = new Intl.DateTimeFormat('de-DE', { weekday: 'long', day: 'numeric', month: 'long' });
const dayLabel = (day: string, today: string) =>
  day === addDays(today, 1) ? 'Morgen' : WEEKDAY.format(new Date(`${day}T12:00:00`));

/** Neue Navigation: „Alle“ ist nach Dringlichkeit gegliedert statt eine lange Liste. */
export function groupByUrgency(tasks: readonly PersonalTask[], today: string): TaskGroup[] {
  const pick = (key: string, label: string, test: (t: PersonalTask) => boolean, late = false): TaskGroup => ({ key, label, late, tasks: tasks.filter(test) });
  return [
    pick('late', 'Überfällig', (t) => !!t.due_date && t.due_date < today, true),
    pick('today', 'Heute', (t) => t.due_date === today),
    pick('soon', 'Demnächst', (t) => !!t.due_date && t.due_date > today),
    pick('none', 'Ohne Datum', (t) => !t.due_date),
  ].filter((g) => g.tasks.length);
}

/** Heute: „Überfällig“ und „Heute“; Anstehend: je Tag; Erledigt: nach Erledigungstag; sonst eine Gruppe. */
export function groupForScope(tasks: readonly PersonalTask[], scope: TaskScope, today: string): TaskGroup[] {
  const groups = new Map<string, TaskGroup>();
  const add = (key: string, label: string, t: PersonalTask, late = false) => {
    if (!groups.has(key)) groups.set(key, { key, label, late, tasks: [] });
    groups.get(key)!.tasks.push(t);
  };
  if (scope.kind === 'view' && scope.key === 'today') {
    for (const t of tasks) t.due_date! < today ? add('late', 'Überfällig', t, true) : add('today', 'Heute', t);
    return [...groups.values()].sort((a, b) => Number(b.late) - Number(a.late));
  }
  if (scope.kind === 'view' && scope.key === 'upcoming') {
    for (const t of tasks) add(t.due_date!, dayLabel(t.due_date!, today), t);
    return [...groups.values()].sort((a, b) => a.key.localeCompare(b.key));
  }
  if (scope.kind === 'view' && scope.key === 'done') {
    for (const t of tasks) {
      const day = (t.completed_at ?? t.updated_at ?? '').slice(0, 10) || today;
      add(day, day === today ? 'Heute erledigt' : day === addDays(today, -1) ? 'Gestern' : WEEKDAY.format(new Date(`${day}T12:00:00`)), t);
    }
    return [...groups.values()].sort((a, b) => b.key.localeCompare(a.key));
  }
  return tasks.length ? [{ key: 'all', label: '', late: false, tasks: [...tasks] }] : [];
}

// ---------------------------------------------------------------------------- Zeilen-Metadaten

export function formatMinutes(minutes: number | null | undefined): string {
  if (!minutes) return '';
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (!h) return `${m} Min.`;
  return m ? `${h} Std. ${m} Min.` : `${h} Std.`;
}

export const ESTIMATE_OPTIONS: { value: string; label: string }[] = [
  { value: '', label: 'Keine Schätzung' },
  ...[15, 30, 45, 60, 90, 120, 180, 240, 480].map((m) => ({ value: String(m), label: formatMinutes(m) })),
];

export const TASK_CATEGORY_OPTIONS: { value: EventCategory | ''; label: string }[] = [
  { value: '', label: 'Keine Kategorie' },
  { value: 'arbeit', label: 'Arbeit' },
  { value: 'familie', label: 'Familie' },
  { value: 'gesundheit', label: 'Gesundheit' },
  { value: 'freizeit', label: 'Freizeit' },
  { value: 'sport', label: 'Sport' },
  { value: 'sonstiges', label: 'Sonstiges' },
];

/** „Schätzung 1 Std. · eingeplant 30 Min.“ – nur, was gesetzt ist. Die Schätzung ist nicht die eingeplante Zeit. */
export function timeHint(t: PersonalTask): string {
  const parts: string[] = [];
  if (t.estimated_minutes) parts.push(`~${formatMinutes(t.estimated_minutes)}`);
  if (t.planned?.minutes) parts.push(`${formatMinutes(t.planned.minutes)} eingeplant`);
  return parts.join(' · ');
}

// ---------------------------------------------------------------------------- Schnellerfassung

export interface CaptureResult {
  title: string;
  due_date?: string;
  priority?: TaskPriority;
  tags: string[];
  estimated_minutes?: number;
  /** Erkannte Wörter, die die Zeile als Marken zeigt. */
  chips: string[];
}

/**
 * Schnellerfassung im Stil von TickTick, bewusst klein: „heute“, „morgen“, „übermorgen“ → Fälligkeit; „!hoch“,
 * „!niedrig“ oder „!!“ → Priorität; „#wort“ → Schlagwort; „~30m“, „~2h“, „~1,5h“ → Schätzung. Alles andere bleibt Titel.
 * Ein einzelnes erkanntes Wort ohne weiteren Text bleibt Titel (sonst wäre der Titel leer).
 */
export function parseCapture(text: string, today: string): CaptureResult {
  const out: CaptureResult = { title: '', tags: [], chips: [] };
  const words = text.trim().split(/\s+/).filter(Boolean);
  const rest: string[] = [];
  for (const word of words) {
    const lower = word.toLocaleLowerCase('de');
    const days = { heute: 0, morgen: 1, übermorgen: 2 }[lower];
    const estimate = /^~(\d+(?:[.,]\d+)?)(m|min|h|std)$/.exec(lower);
    if (days !== undefined && out.due_date === undefined) {
      out.due_date = addDays(today, days);
      out.chips.push(word);
    } else if ((lower === '!hoch' || lower === '!!') && !out.priority) {
      out.priority = 'HIGH';
      out.chips.push('Hoch');
    } else if (lower === '!niedrig' && !out.priority) {
      out.priority = 'LOW';
      out.chips.push('Niedrig');
    } else if (/^#[\p{L}\p{N}_-]{1,39}$/u.test(word)) {
      out.tags.push(word.slice(1));
      out.chips.push(word);
    } else if (estimate && out.estimated_minutes === undefined) {
      const value = Number(estimate[1].replace(',', '.'));
      const minutes = Math.round(estimate[2].startsWith('m') ? value : value * 60);
      if (minutes >= 1 && minutes <= 60 * 24 * 7) {
        out.estimated_minutes = minutes;
        out.chips.push(`~${formatMinutes(minutes)}`);
      } else rest.push(word);
    } else rest.push(word);
  }
  out.title = rest.join(' ');
  if (!out.title) return { title: text.trim(), tags: [], chips: [] };
  return out;
}

// ---------------------------------------------------------------------------- Rückgängig

/** Werte der Felder vor einer Änderung – für „Rückgängig“ als bulk update mit `items`. */
export function undoItems(before: readonly PersonalTask[], changes: TaskBulkChanges): { id: number; changes: TaskBulkChanges }[] {
  const keys = Object.keys(changes) as (keyof TaskBulkChanges)[];
  return before.map((t) => ({
    id: t.id,
    changes: Object.fromEntries(keys.map((k) => [k, (t[k] ?? (k === 'tag_ids' ? [] : k === 'category' ? '' : null)) as never])) as TaskBulkChanges,
  }));
}

/** Gegenaktion einer Mehrfachaktion (null = nicht rückgängig zu machen, z. B. Löschen). */
export function inverseAction(action: 'complete' | 'archive' | 'restore' | 'start' | 'reopen' | 'delete'): 'uncomplete' | 'restore' | 'archive' | null {
  return action === 'complete' ? 'uncomplete' : action === 'archive' ? 'restore' : action === 'restore' ? 'archive' : null;
}

/** Fälligkeits-Kurzwahl für Menü und Mehrfachauswahl. */
export function quickDue(key: 'today' | 'tomorrow' | 'next-week' | 'none', now: Date = new Date()): string | null {
  const today = localDay(now);
  if (key === 'today') return today;
  if (key === 'tomorrow') return addDays(today, 1);
  if (key === 'next-week') {
    const dow = (new Date(`${today}T12:00:00`).getDay() + 6) % 7; // Mo = 0
    return addDays(today, 7 - dow);
  }
  return null;
}
