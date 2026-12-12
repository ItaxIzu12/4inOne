// Projekte & Ziele (Planner Phase 08): reine Regeln ohne Angular – Filter, Fortschritt, Fristen, Statuswechsel,
// Reihenfolge. Der Server zählt den Fortschritt genauso (organisation/services.py › project_progress); hier wird er
// für das geöffnete Projekt aus den geladenen Meilensteinen und Aufgaben sofort nachgerechnet.
import type { Milestone, PersonalEvent, PersonalTask, PlannerDeadline, PlannerProject, ProjectStatus } from '../data/organization-api.service';
import { MONTH_ABBR, parse } from '../../../shared/ui/form/date-utils';
import type { IconName } from '../../../shared/ui/icons/app-icon';
import type { ConnectedObject } from '../../../shared/features/connections/connections-api.service';

export type ProjectView = 'active' | 'all' | 'PROJECT' | 'GOAL' | 'done' | 'archive';

export const PROJECT_VIEWS: { key: ProjectView; label: string; icon: IconName }[] = [
  { key: 'active', label: 'Aktiv', icon: 'trend-up' },
  { key: 'all', label: 'Alle', icon: 'list' },
  { key: 'PROJECT', label: 'Projekte', icon: 'folder' },
  { key: 'GOAL', label: 'Ziele', icon: 'flag' },
  { key: 'done', label: 'Abgeschlossen', icon: 'check-circle' },
  { key: 'archive', label: 'Archiv', icon: 'archive' },
];

export const STATUS_TEXT: Record<ProjectStatus, string> = {
  ACTIVE: 'Aktiv',
  PAUSED: 'Pausiert',
  COMPLETED: 'Abgeschlossen',
  CANCELLED: 'Abgebrochen',
};

/** Erlaubte Wechsel wie services.PROJECT_TRANSITIONS im Server. */
export const PROJECT_TRANSITIONS: Record<ProjectStatus, ProjectStatus[]> = {
  ACTIVE: ['PAUSED', 'COMPLETED', 'CANCELLED'],
  PAUSED: ['ACTIVE', 'COMPLETED', 'CANCELLED'],
  COMPLETED: ['ACTIVE'],
  CANCELLED: ['ACTIVE'],
};

/** Beschriftung der Aktion, die zu `to` führt (aus Sicht des aktuellen Status). */
export function statusActionLabel(from: ProjectStatus, to: ProjectStatus): string {
  if (to === 'ACTIVE') return from === 'PAUSED' ? 'Fortsetzen' : 'Wieder aufnehmen';
  return { PAUSED: 'Pausieren', COMPLETED: 'Abschließen', CANCELLED: 'Abbrechen' }[to];
}

/** „12. Dez. 2026“ */
export function targetText(iso: string | null | undefined): string {
  const p = iso ? parse(iso) : null;
  return p ? `${p.day}. ${MONTH_ABBR[p.month0]} ${p.year}` : '';
}

function dayNumber(iso: string): number {
  const [y, m, d] = iso.split('-').map(Number);
  return Math.round(Date.UTC(y, m - 1, d) / 86_400_000);
}

/** Zieldatum überschritten – nur bei laufenden (aktiv/pausiert) Projekten. */
export function isLate(p: Pick<PlannerProject, 'status' | 'target_date'>, today: string): boolean {
  return (p.status === 'ACTIVE' || p.status === 'PAUSED') && !!p.target_date && p.target_date < today;
}

/** Kurzer Text zur Frist: „noch 20 Tage“, „heute“, „morgen“, „3 Tage überfällig“. Leer ohne Zieldatum oder wenn fertig. */
export function deadlineText(p: Pick<PlannerProject, 'status' | 'target_date'>, today: string): string {
  if (!p.target_date || p.status === 'COMPLETED' || p.status === 'CANCELLED') return '';
  const diff = dayNumber(p.target_date) - dayNumber(today);
  if (diff === 0) return 'heute';
  if (diff === 1) return 'morgen';
  if (diff === -1) return '1 Tag überfällig';
  if (diff < 0) return `${-diff} Tage überfällig`;
  return `noch ${diff} Tage`;
}

const RANK: Record<ProjectStatus, number> = { ACTIVE: 0, PAUSED: 1, COMPLETED: 2, CANCELLED: 3 };

/** Ansicht + Suche in Titel und Beschreibung. Laufende vor Pausierten vor Fertigen, dann gespeicherte Reihenfolge. */
export function filterProjects(list: readonly PlannerProject[], view: ProjectView, query: string): PlannerProject[] {
  const q = query.trim().toLocaleLowerCase('de');
  const inView = (p: PlannerProject): boolean => {
    switch (view) {
      case 'active':
        return p.status === 'ACTIVE' || p.status === 'PAUSED';
      case 'done':
        return p.status === 'COMPLETED' || p.status === 'CANCELLED';
      case 'PROJECT':
      case 'GOAL':
        return p.kind === view;
      default:
        return true;
    }
  };
  return list
    .filter(inView)
    .filter((p) => !q || `${p.title} ${p.description}`.toLocaleLowerCase('de').includes(q))
    .sort((a, b) => RANK[a.status] - RANK[b.status] || a.position - b.position || a.id - b.id);
}

export function viewCounts(list: readonly PlannerProject[]): Record<Exclude<ProjectView, 'archive'>, number> {
  return {
    active: list.filter((p) => p.status === 'ACTIVE' || p.status === 'PAUSED').length,
    all: list.length,
    PROJECT: list.filter((p) => p.kind === 'PROJECT').length,
    GOAL: list.filter((p) => p.kind === 'GOAL').length,
    done: list.filter((p) => p.status === 'COMPLETED' || p.status === 'CANCELLED').length,
  };
}

export interface ProgressInfo {
  done: number;
  total: number;
  unit: 'Meilensteinen' | 'Aufgaben';
  percent: number | null;
}

/** Fortschritt aus der Server-Zählung (Liste, Übersicht). */
export function progressOf(p: Pick<PlannerProject, 'progress'>): ProgressInfo {
  const pr = p.progress;
  return pr.milestone_count
    ? { done: pr.milestones_done, total: pr.milestone_count, unit: 'Meilensteinen', percent: pr.progress }
    : { done: pr.tasks_done, total: pr.task_count, unit: 'Aufgaben', percent: pr.progress };
}

/** Dieselbe Regel lokal: Meilensteine, wenn es welche gibt, sonst Hauptaufgaben ohne Archivierte. */
export function progressFrom(milestones: readonly Pick<Milestone, 'done'>[], tasks: readonly Pick<PersonalTask, 'status' | 'parent_id' | 'archived_at'>[]): ProgressInfo {
  if (milestones.length) {
    const done = milestones.filter((m) => m.done).length;
    return { done, total: milestones.length, unit: 'Meilensteinen', percent: Math.round((done * 100) / milestones.length) };
  }
  const main = tasks.filter((t) => !t.parent_id && !t.archived_at);
  const done = main.filter((t) => t.status === 'DONE').length;
  return { done, total: main.length, unit: 'Aufgaben', percent: main.length ? Math.round((done * 100) / main.length) : null };
}

/** Aufgaben eines Projekts: offene zuerst (Fälligkeit, dann Priorität), erledigte danach. Nur Hauptaufgaben. */
export function projectTasks(tasks: readonly PersonalTask[], projectId: number): PersonalTask[] {
  const prio = { HIGH: 0, MEDIUM: 1, LOW: 2 } as const;
  return tasks
    .filter((t) => t.project_id === projectId && !t.parent_id && !t.archived_at)
    .sort((a, b) => {
      const doneA = a.status === 'DONE' ? 1 : 0;
      const doneB = b.status === 'DONE' ? 1 : 0;
      if (doneA !== doneB) return doneA - doneB;
      const dueA = a.due_date ?? '9999-99-99';
      const dueB = b.due_date ?? '9999-99-99';
      return dueA.localeCompare(dueB) || prio[a.priority] - prio[b.priority] || a.id - b.id;
    });
}

/** Offene Aufgaben ohne Projekt, passend zur Suche – zum Zuordnen. */
export function assignableTasks(tasks: readonly PersonalTask[], query: string): PersonalTask[] {
  const q = query.trim().toLocaleLowerCase('de');
  return tasks
    .filter((t) => !t.project_id && !t.parent_id && !t.archived_at && t.status !== 'DONE')
    .filter((t) => !q || t.title.toLocaleLowerCase('de').includes(q))
    .slice(0, 50);
}

/** Neue Reihenfolge nach „nach oben/unten“; unverändert, wenn es nicht weitergeht. */
export function moveId(ids: readonly number[], id: number, direction: -1 | 1): number[] {
  const from = ids.indexOf(id);
  const to = from + direction;
  if (from < 0 || to < 0 || to >= ids.length) return [...ids];
  const next = [...ids];
  [next[from], next[to]] = [next[to], next[from]];
  return next;
}

/** Erste verständliche Meldung des Servers (Feldfehler oder `detail`), sonst der Ersatztext. Ohne Verbindung eigener Text. */
export function serverMessage(err: unknown, fallback: string): string {
  if ((err as { status?: number } | null)?.status === 0) return 'Keine Verbindung. Bitte versuch es gleich noch einmal.';
  const body = (err as { error?: unknown } | null)?.error;
  if (body && typeof body === 'object') {
    for (const value of Object.values(body as Record<string, unknown>)) {
      if (typeof value === 'string' && value) return value;
      if (Array.isArray(value) && typeof value[0] === 'string') return value[0];
    }
  }
  return fallback;
}

// ---------- Fristen im Kalender und in der Übersicht (Planner Phase 09) ----------

/** Eigene ID-Spannen, damit Fristen nie mit Terminen, Zeitblöcken (-700 000…) oder Abgeleitetem kollidieren. */
const TARGET_ID_BASE = -800_000;
const MILESTONE_ID_BASE = -900_000;

/** Wo die Frist herkommt, in Worten: „Zieldatum · Projekt“ bzw. „Meilenstein · Umzug vorbereiten“. */
export function deadlineLabel(d: Pick<PlannerDeadline, 'kind' | 'project_kind' | 'project_title'>): string {
  return d.kind === 'PROJECT_TARGET' ? `Zieldatum · ${d.project_kind === 'GOAL' ? 'Ziel' : 'Projekt'}` : `Meilenstein · ${d.project_title}`;
}

/** Frist → Anzeigeform eines Termins: ganztägig, nur lesbar, Farbe des Projekts. Nichts davon wird gespeichert. */
export function deadlineEvent(d: PlannerDeadline): PersonalEvent | null {
  // Nur echte Fristen – eine fremde Zeile (z. B. aus einem alten Server-Stand) wird übersprungen, nie geraten
  if ((d?.kind !== 'PROJECT_TARGET' && d?.kind !== 'MILESTONE') || typeof d.project_id !== 'number') return null;
  const start = new Date(`${d.date}T00:00`);
  if (Number.isNaN(start.getTime())) return null;
  return {
    id: d.kind === 'PROJECT_TARGET' ? TARGET_ID_BASE - d.project_id : MILESTONE_ID_BASE - (d.milestone_id ?? 0),
    title: d.title, starts_at: start.toISOString(), ends_at: null, all_day: true, recurrence: '', location: '', description: '',
    category: 'sonstiges', calendar: null, calendar_name: deadlineLabel(d), calendar_color: d.project_color, created_by: '', can_edit: false,
    deadline: { kind: d.kind, project_id: d.project_id, milestone_id: d.milestone_id },
  };
}

/** Verknüpfte Quellen eines Projekts aus anderen Bereichen (Reise, Sparziel) – für Karte und Übersicht. Aufgaben und
 *  Notizen stehen im Projekt selbst, darum nicht als Marke. */
export function projectSources(links: readonly ConnectedObject[] | undefined): ConnectedObject[] {
  return (links ?? []).filter((o) => o.type === 'TRIP' || o.type === 'SAVINGS_GOAL');
}

