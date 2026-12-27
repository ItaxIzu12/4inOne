// Projekte & Ziele (Planner Phase 08): reine Regeln ohne Angular – Filter, Fortschritt, Fristen, Statuswechsel,
// Reihenfolge. Der Server zählt den Fortschritt genauso (organisation/services.py › project_progress); hier wird er
// für das geöffnete Projekt aus den geladenen Meilensteinen und Aufgaben sofort nachgerechnet.
import type { Milestone, PersonalEvent, PersonalTask, PlannerDeadline, PlannerProject, ProgressMode, ProjectStatus } from '../data/organization-api.service';
import type { ProgressMeasure } from './ui/planner-progress';
import { MONTH_ABBR, parse } from '../../../shared/ui/form/date-utils';
import type { IconName } from '../../../shared/ui/icons/app-icon';
import type { ConnectedObject } from '../../../shared/features/connections/connections-api.service';

export type ProjectView = 'active' | 'planned' | 'all' | 'PROJECT' | 'GOAL' | 'done' | 'archive';

export const PROJECT_VIEWS: { key: ProjectView; label: string; icon: IconName }[] = [
  { key: 'active', label: 'Aktiv', icon: 'trend-up' },
  { key: 'planned', label: 'Geplant', icon: 'calendar' },
  { key: 'all', label: 'Alle', icon: 'list' },
  { key: 'PROJECT', label: 'Projekte', icon: 'folder' },
  { key: 'GOAL', label: 'Ziele', icon: 'flag' },
  { key: 'done', label: 'Abgeschlossen', icon: 'check-circle' },
  { key: 'archive', label: 'Archiv', icon: 'archive' },
];

export const STATUS_TEXT: Record<ProjectStatus, string> = {
  PLANNED: 'Geplant',
  ACTIVE: 'Aktiv',
  PAUSED: 'Pausiert',
  COMPLETED: 'Abgeschlossen',
  CANCELLED: 'Abgebrochen',
};

/** Erlaubte Wechsel wie services.PROJECT_TRANSITIONS im Server. */
export const PROJECT_TRANSITIONS: Record<ProjectStatus, ProjectStatus[]> = {
  PLANNED: ['ACTIVE', 'CANCELLED'],
  ACTIVE: ['PLANNED', 'PAUSED', 'COMPLETED', 'CANCELLED'],
  PAUSED: ['ACTIVE', 'COMPLETED', 'CANCELLED'],
  COMPLETED: ['ACTIVE'],
  CANCELLED: ['ACTIVE', 'PLANNED'],
};

/** Beschriftung der Aktion, die zu `to` führt (aus Sicht des aktuellen Status). */
export function statusActionLabel(from: ProjectStatus, to: ProjectStatus): string {
  if (to === 'ACTIVE') return from === 'PAUSED' ? 'Fortsetzen' : from === 'PLANNED' ? 'Beginnen' : 'Wieder aufnehmen';
  return { PLANNED: 'Auf später verschieben', PAUSED: 'Pausieren', COMPLETED: 'Abschließen', CANCELLED: 'Abbrechen' }[to];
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
  // Geplante (noch nicht begonnen) und fertige zählen nicht als überfällig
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

const RANK: Record<ProjectStatus, number> = { ACTIVE: 0, PAUSED: 1, PLANNED: 2, COMPLETED: 3, CANCELLED: 4 };

/** Ansicht + Suche in Titel und Beschreibung. Laufende vor Pausierten vor Fertigen, dann gespeicherte Reihenfolge. */
export function filterProjects(list: readonly PlannerProject[], view: ProjectView, query: string): PlannerProject[] {
  const q = query.trim().toLocaleLowerCase('de');
  const inView = (p: PlannerProject): boolean => {
    switch (view) {
      case 'active':
        return p.status === 'ACTIVE' || p.status === 'PAUSED';
      case 'planned':
        return p.status === 'PLANNED';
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
    planned: list.filter((p) => p.status === 'PLANNED').length,
    all: list.length,
    PROJECT: list.filter((p) => p.kind === 'PROJECT').length,
    GOAL: list.filter((p) => p.kind === 'GOAL').length,
    done: list.filter((p) => p.status === 'COMPLETED' || p.status === 'CANCELLED').length,
  };
}

// ---------- Fortschritt (Planner Phase 08, Ausbau) ----------
// Genau eine Quelle je Projekt/Ziel (`progress_mode`), wie services.project_progress im Server. Ohne passende Grundlage
// gibt es keine Prozentzahl, sondern einen Hinweis, was fehlt. Beispiele: docs/planner/08-projects.md › Fortschritt.

export const PROGRESS_MODES: { key: ProgressMode; label: string; hint: string }[] = [
  { key: 'MILESTONES', label: 'Erledigte Meilensteine', hint: 'Jeder Meilenstein zählt gleich.' },
  { key: 'WEIGHTED', label: 'Gewichtete Meilensteine', hint: 'Große Etappen zählen mehr (Gewicht 1–10).' },
  { key: 'METRIC', label: 'Messwert', hint: 'Weg vom Start- zum Zielwert, z. B. Kilometer oder Euro.' },
  { key: 'TASKS', label: 'Erledigte Aufgaben', hint: 'Hauptaufgaben des Vorhabens, ohne archivierte.' },
  { key: 'MANUAL', label: 'Selbst eingeschätzt', hint: 'Du trägst den Stand selbst ein – er ist so gekennzeichnet.' },
];

export interface ProgressInfo {
  basis: ProgressMode;
  done: number;
  total: number;
  unit: string;
  percent: number | null;
  /** Für app-planner-progress: eigener Text bei Gewicht, Messwert und Schätzung (null = Zählung erledigt/gesamt). */
  measure: ProgressMeasure | null;
  /** Selbst eingeschätzt – nie als berechnet ausgeben. */
  manual: boolean;
  /** Was fehlt, wenn es keine Prozentzahl gibt. */
  missing: string;
}

type ProgressSource = Pick<PlannerProject, 'progress_mode' | 'metric_unit' | 'metric_start' | 'metric_target' | 'metric_current' | 'manual_progress'>;

/** „13,1“ – Messwerte deutsch, höchstens zwei Nachkommastellen. */
export function metricText(value: number | string | null | undefined): string {
  if (value === null || value === undefined || value === '') return '';
  const n = Number(value);
  return Number.isFinite(n) ? n.toLocaleString('de-DE', { maximumFractionDigits: 2 }) : '';
}

/** Messwert in Prozent wie im Server: Weg vom Start (fehlt = 0) zum Ziel, auch abwärts; 0–100; null ohne Ziel/aktuellen Wert. */
export function metricPercent(p: ProgressSource): number | null {
  const start = p.metric_start === null || p.metric_start === undefined ? 0 : Number(p.metric_start);
  if (p.metric_target === null || p.metric_target === undefined || p.metric_current === null || p.metric_current === undefined) return null;
  const target = Number(p.metric_target);
  const current = Number(p.metric_current);
  if (target === start) return null;
  return Math.max(0, Math.min(100, Math.round(((current - start) / (target - start)) * 100)));
}

const MISSING: Record<ProgressMode, string> = {
  MILESTONES: 'Fortschritt zählt, sobald es Meilensteine gibt.',
  WEIGHTED: 'Fortschritt zählt, sobald es Meilensteine gibt.',
  METRIC: 'Noch nicht messbar – Zielwert und aktuellen Wert eintragen.',
  TASKS: 'Fortschritt zählt, sobald dem Vorhaben Aufgaben zugeordnet sind.',
  MANUAL: 'Noch nicht eingeschätzt.',
};

function buildInfo(basis: ProgressMode, counts: { md: number; mt: number; wd: number; wt: number; td: number; tt: number }, p: ProgressSource): ProgressInfo {
  const pct = (done: number, total: number): number | null => (total ? Math.round((done * 100) / total) : null);
  const base = { basis, manual: basis === 'MANUAL', missing: MISSING[basis] };
  switch (basis) {
    case 'TASKS':
      return { ...base, done: counts.td, total: counts.tt, unit: 'Aufgaben', percent: pct(counts.td, counts.tt), measure: null };
    case 'WEIGHTED': {
      const percent = pct(counts.wd, counts.wt);
      return {
        ...base, done: counts.wd, total: counts.wt, unit: 'Gewichtspunkten', percent,
        measure: percent === null ? null : { percent, short: `${percent} %`, spoken: `${counts.wd} von ${counts.wt} Gewichtspunkten erledigt, ${percent} Prozent` },
      };
    }
    case 'METRIC': {
      const percent = metricPercent(p);
      const unit = p.metric_unit ? ` ${p.metric_unit}` : '';
      const current = metricText(p.metric_current);
      const target = metricText(p.metric_target);
      return {
        ...base, done: 0, total: 0, unit: p.metric_unit ?? '', percent,
        measure: { percent, short: percent === null ? 'nicht messbar' : `${current} / ${target}${unit}`,
          spoken: percent === null ? MISSING.METRIC : `${current} von ${target}${unit} erreicht, ${percent} Prozent` },
      };
    }
    case 'MANUAL': {
      const percent = p.manual_progress ?? null;
      return {
        ...base, done: 0, total: 0, unit: '', percent,
        measure: { percent, short: percent === null ? 'nicht eingeschätzt' : `${percent} % · geschätzt`,
          spoken: percent === null ? MISSING.MANUAL : `Selbst eingeschätzt: ${percent} Prozent` },
      };
    }
    default:
      return { ...base, done: counts.md, total: counts.mt, unit: 'Meilensteinen', percent: pct(counts.md, counts.mt), measure: null };
  }
}

/** Fortschritt aus der Server-Zählung (Liste, Übersicht). */
export function progressOf(p: Pick<PlannerProject, 'progress'> & Partial<ProgressSource>): ProgressInfo {
  const pr = p.progress;
  const basis = pr.basis ?? p.progress_mode ?? 'MILESTONES';
  const info = buildInfo(basis, {
    md: pr.milestones_done, mt: pr.milestone_count, wd: pr.weight_done ?? pr.milestones_done, wt: pr.weight_total ?? pr.milestone_count,
    td: pr.tasks_done, tt: pr.task_count,
  }, p);
  // Die Prozentzahl des Servers gilt (gleiche Regel); lokal nur für Texte
  return info.measure ? { ...info, percent: pr.progress, measure: { ...info.measure, percent: pr.progress } } : { ...info, percent: pr.progress };
}

/** Dieselbe Regel lokal für das geöffnete Projekt: sofort nach Abhaken, Gewicht oder Messwert. */
export function progressFrom(
  project: ProgressSource,
  milestones: readonly Pick<Milestone, 'done' | 'weight'>[],
  tasks: readonly Pick<PersonalTask, 'status' | 'parent_id' | 'archived_at'>[],
): ProgressInfo {
  const main = tasks.filter((t) => !t.parent_id && !t.archived_at);
  const doneMs = milestones.filter((m) => m.done);
  const weight = (list: readonly Pick<Milestone, 'weight'>[]): number => list.reduce((sum, m) => sum + (m.weight ?? 1), 0);
  return buildInfo(project.progress_mode ?? 'MILESTONES', {
    md: doneMs.length, mt: milestones.length, wd: weight(doneMs), wt: weight(milestones),
    td: main.filter((t) => t.status === 'DONE').length, tt: main.length,
  }, project);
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

