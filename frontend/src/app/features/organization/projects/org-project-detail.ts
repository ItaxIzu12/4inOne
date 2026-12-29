import { Component, DestroyRef, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ConnectionsSection } from '../../../shared/features/connections/connections-section';
import { ConfirmDialog } from '../../../shared/ui/confirm-dialog/confirm-dialog';
import { RowMenu, RowMenuItem } from '../../../shared/ui/data/row-menu';
import { StatusLabel } from '../../../shared/ui/data/status-label';
import { AppDatePicker } from '../../../shared/ui/form/date-picker';
import { AppSelect, SelectOption } from '../../../shared/ui/form/select';
import { AppIcon } from '../../../shared/ui/icons/app-icon';
import { Modal } from '../../../shared/ui/modal/modal';
import { Feedback } from '../../../shared/ui/save-feedback/save-feedback';
import { CALENDAR_COLORS } from '../shared/planner-colors';
import {
  CalendarColor, Milestone, OrganisationApi, PersonalNote, PersonalTask, PlannerProject, ProgressMode, ProjectChanges, ProjectStatus,
} from '../data/organization-api.service';
import { localDay, noteTitle, taskDue } from '../shared/organization-logic';
import {
  PROGRESS_MODES, PROJECT_TRANSITIONS, STATUS_TEXT, assignableTasks, deadlineText, isLate, metricText, moveId, progressFrom, projectTasks,
  serverMessage, statusActionLabel, targetText,
} from '../shared/project-logic';
import { PlannerProgress } from '../shared/ui/planner-progress';
import { PlannerTaskRow } from '../shared/ui/planner-task-row';
import type { TasksChanged } from '../shared/task-logic';
import { SubmissionKey } from '../../../shared/utils/idempotency';

/** Meldung an die Projektliste: geändert, gelöscht oder (Archiv) aus der Liste genommen. */
export interface ProjectChange {
  project?: PlannerProject;
  removed?: number;
}

type MetricField = 'metric_start' | 'metric_target' | 'metric_current';

/** „13,1“ oder „13.1“ → 13.1; leer → null; Unsinn → undefined (Meldung am Feld). */
export function parseMetric(text: string): number | null | undefined {
  const clean = text.trim().replace(/\s/g, '').replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.');
  if (!clean) return null;
  const n = Number(clean);
  return Number.isFinite(n) && Math.abs(n) < 1e10 ? Math.round(n * 100) / 100 : undefined;
}

const STATUS_TONE: Record<ProjectStatus, 'neutral' | 'success' | 'warning' | 'info'> = {
  PLANNED: 'neutral',
  ACTIVE: 'info',
  PAUSED: 'warning',
  COMPLETED: 'success',
  CANCELLED: 'neutral',
};

/**
 * Projekt- oder Ziel-Detail (Planner Phase 08, docs/planner/08-projects.md). Kopf mit Art, Status und Titel,
 * Fortschritt, Beschreibung; links Meilensteine und Aufgaben, rechts Eckdaten, Notizen und Verknüpfungen.
 * Jede Änderung wird sofort mit `version` gespeichert – ein veralteter Stand führt zu 409, dann wird neu geladen.
 * Archivierte Projekte sind nur lesbar (der Server lehnt Änderungen ebenfalls ab).
 */
@Component({
  selector: 'app-org-project-detail',
  standalone: true,
  imports: [AppIcon, AppDatePicker, AppSelect, ConfirmDialog, ConnectionsSection, Modal, PlannerProgress, PlannerTaskRow, RowMenu, StatusLabel],
  templateUrl: './org-project-detail.html',
  styleUrl: './org-project-detail.scss',
})
export class OrgProjectDetail {
  private readonly api = inject(OrganisationApi);
  private readonly destroy = inject(DestroyRef);
  /** Noch einmal gesendet (etwa nach einem Verbindungsfehler) bleibt es ein Eintrag. */
  private readonly submission = new SubmissionKey();

  readonly project = input.required<PlannerProject>();
  readonly tasks = input<PersonalTask[]>([]);
  readonly notes = input<PersonalNote[]>([]);
  /** Alle geladenen Projekte und Ziele – für die Zuordnung Projekt → Ziel und die Projekte eines Ziels. */
  readonly projects = input<PlannerProject[]>([]);
  readonly busy = input(false);

  readonly back = output<void>();
  readonly changed = output<ProjectChange>();
  readonly openTask = output<PersonalTask>();
  readonly toggleTask = output<PersonalTask>();
  readonly tasksChanged = output<TasksChanged>();
  readonly openNote = output<PersonalNote>();
  readonly newNote = output<number>();
  readonly openProject = output<PlannerProject>();
  readonly feedback = output<Feedback>();
  /** Aktionen mit „Rückgängig“ führt die Liste aus: sie lebt länger als das Detail (Zurück vor dem Klick auf Rückgängig). */
  readonly archivedDone = output<PlannerProject>();
  readonly completed = output<{ project: PlannerProject; previous: ProjectStatus; open: number }>();
  readonly unassigned = output<{ task: PersonalTask; projectId: number }>();

  protected readonly colors = CALENDAR_COLORS;
  protected readonly statusText = STATUS_TEXT;
  protected readonly targetText = targetText;
  protected readonly today = localDay(new Date());

  /** Meilensteine/Aufgaben in Arbeit (eigene Anfragen). */
  protected readonly saving = signal(false);
  /** Projekt-Änderung unterwegs (eine zur Zeit, siehe patch). */
  protected readonly projectSaving = signal(false);
  protected readonly error = signal('');
  protected readonly titleDraft = signal('');
  protected readonly descDraft = signal('');
  protected readonly motivationDraft = signal('');
  protected readonly criteriaDraft = signal('');
  protected readonly metricDraft = signal<Record<MetricField | 'metric_unit' | 'manual_progress', string>>({
    metric_unit: '', metric_start: '', metric_target: '', metric_current: '', manual_progress: '',
  });
  protected readonly metricError = signal('');
  protected readonly metricFields: { key: MetricField | 'metric_unit'; label: string }[] = [
    { key: 'metric_start', label: 'Startwert' }, { key: 'metric_current', label: 'Aktuell' },
    { key: 'metric_target', label: 'Zielwert' }, { key: 'metric_unit', label: 'Einheit' },
  ];
  protected readonly modeOptions: SelectOption[] = PROGRESS_MODES.map((m) => ({ value: m.key, label: m.label }));
  protected readonly modeHint = computed(() => PROGRESS_MODES.find((m) => m.key === this.mode())?.hint ?? '');
  protected readonly editWeight = signal('1');

  // Meilensteine
  protected readonly milestones = signal<Milestone[]>([]);
  protected readonly milestonesState = signal<'loading' | 'ready' | 'error'>('loading');
  protected readonly newMilestone = signal('');
  protected readonly editingMilestone = signal<number | null>(null);
  protected readonly editTitle = signal('');
  protected readonly editDue = signal('');
  protected readonly milestoneError = signal('');
  protected readonly doomedMilestone = signal<Milestone | null>(null);

  // Aufgaben
  protected readonly newTask = signal('');
  protected readonly taskError = signal('');
  protected readonly assigning = signal(false);
  protected readonly assignQuery = signal('');

  // Gefahrzone
  protected readonly confirmDelete = signal(false);

  protected readonly archived = computed(() => !!this.project().archived_at);
  protected readonly readonly = computed(() => this.archived());
  protected readonly ownTasks = computed(() => projectTasks(this.tasks(), this.project().id));
  protected readonly openTaskCount = computed(() => this.ownTasks().filter((t) => t.status !== 'DONE').length);
  protected readonly ownNotes = computed(() => this.notes().filter((n) => n.project_id === this.project().id));
  protected readonly candidates = computed(() => assignableTasks(this.tasks(), this.assignQuery()));
  protected readonly mode = computed<ProgressMode>(() => this.project().progress_mode ?? 'MILESTONES');
  protected readonly progress = computed(() => progressFrom(this.project(), this.milestones(), this.ownTasks()));
  /** Ziele, denen dieses Projekt dienen kann (eigene, nicht archiviert). */
  protected readonly goalOptions = computed<SelectOption[]>(() => [
    { value: '', label: 'Keinem Ziel' },
    ...this.projects().filter((x) => x.kind === 'GOAL' && !x.archived_at && x.id !== this.project().id).map((g) => ({ value: String(g.id), label: g.title })),
    // Ein inzwischen archiviertes Ziel bleibt sichtbar zugeordnet, bis man es ändert
    ...(this.project().goal_id && !this.projects().some((x) => x.id === this.project().goal_id && !x.archived_at)
      ? [{ value: String(this.project().goal_id), label: `${this.project().goal_title ?? 'Ziel'} (archiviert)` }] : []),
  ]);
  /** Projekte, die diesem Ziel dienen. */
  protected readonly goalProjects = computed(() => this.projects().filter((x) => x.goal_id === this.project().id && !x.archived_at));
  protected readonly manualAt = computed(() => {
    const at = this.project().manual_progress_at;
    return at ? targetText(localDay(new Date(at))) : '';
  });
  protected readonly late = computed(() => isLate(this.project(), this.today));
  protected readonly deadline = computed(() => deadlineText(this.project(), this.today));
  protected readonly kindLabel = computed(() => (this.project().kind === 'GOAL' ? 'Ziel' : 'Projekt'));
  protected readonly tone = computed(() => STATUS_TONE[this.project().status]);
  protected readonly nextStatus = computed(() => PROJECT_TRANSITIONS[this.project().status]);
  /** Hauptaktion im Kopf: Abschließen bei laufenden, Wieder aufnehmen bei fertigen Projekten. */
  protected readonly primaryStatus = computed<ProjectStatus>(() => (this.nextStatus().includes('COMPLETED') ? 'COMPLETED' : 'ACTIVE'));
  protected readonly primaryLabel = computed(() => statusActionLabel(this.project().status, this.primaryStatus()));
  protected readonly menu = computed<RowMenuItem[]>(() => {
    if (this.archived()) {
      return [
        { key: 'restore', label: 'Wiederherstellen', icon: 'undo' },
        { key: 'delete', label: `${this.kindLabel()} löschen`, icon: 'trash', danger: true },
      ];
    }
    const status = this.project().status;
    return [
      ...this.nextStatus()
        .filter((s) => s !== this.primaryStatus())
        .map((s) => ({ key: `status:${s}`, label: statusActionLabel(status, s), icon: (s === 'PAUSED' ? 'clock' : s === 'CANCELLED' ? 'close' : s === 'PLANNED' ? 'calendar' : 'repeat') as RowMenuItem['icon'] })),
      { key: 'kind', label: this.project().kind === 'GOAL' ? 'In ein Projekt umwandeln' : 'In ein Ziel umwandeln', icon: this.project().kind === 'GOAL' ? 'folder' : 'flag' },
      { key: 'archive', label: 'Archivieren', icon: 'archive' },
      { key: 'delete', label: `${this.kindLabel()} löschen`, icon: 'trash', danger: true },
    ];
  });

  constructor() {
    // Neues Projekt geöffnet oder neuer Stand vom Server: Entwürfe übernehmen, Meilensteine laden
    let loadedId = 0;
    effect(() => {
      const p = this.project();
      untracked(() => {
        // Was gerade getippt wird, überschreibt ein neuer Stand nicht (z. B. Fortschritt nach einem Meilenstein)
        const typing = document.activeElement?.id;
        if (p.id !== loadedId || typing !== 'pd-title') this.titleDraft.set(p.title);
        if (p.id !== loadedId || typing !== 'pd-desc') this.descDraft.set(p.description);
        if (p.id !== loadedId || typing !== 'pd-motivation') this.motivationDraft.set(p.motivation ?? '');
        if (p.id !== loadedId || typing !== 'pd-criteria') this.criteriaDraft.set(p.success_criteria ?? '');
        if (p.id !== loadedId || !typing?.startsWith('pd-metric')) this.syncMetricDraft(p);
        if (p.id !== loadedId) {
          loadedId = p.id;
          this.error.set('');
          this.editingMilestone.set(null);
          this.loadMilestones();
        }
      });
    });
  }

  // ------------------------------------------------------------------ Projekt

  protected saveTitle(): void {
    const title = this.titleDraft().trim();
    if (!title) {
      this.titleDraft.set(this.project().title);
      this.error.set('Der Titel darf nicht leer sein.');
      return;
    }
    if (title !== this.project().title) this.patch({ title });
  }
  protected titleKey(event: KeyboardEvent): void {
    if (event.key === 'Enter') {
      event.preventDefault();
      (event.target as HTMLInputElement).blur();
    } else if (event.key === 'Escape') {
      this.titleDraft.set(this.project().title);
      (event.target as HTMLInputElement).blur();
    }
  }
  protected saveDescription(): void {
    const description = this.descDraft().trim();
    if (description !== this.project().description) this.patch({ description });
  }
  protected saveText(field: 'motivation' | 'success_criteria'): void {
    const value = (field === 'motivation' ? this.motivationDraft() : this.criteriaDraft()).trim();
    if (value !== (this.project()[field] ?? '')) this.patch({ [field]: value });
  }
  protected setMode(mode: string): void {
    if (mode !== this.mode()) this.patch({ progress_mode: mode as ProgressMode }, () => this.feedback.emit(`Fortschritt zählt jetzt nach „${PROGRESS_MODES.find((m) => m.key === mode)?.label}“.`));
  }
  protected setGoal(value: string): void {
    const goal = value ? Number(value) : null;
    if (goal !== (this.project().goal_id ?? null)) this.patch({ goal_id: goal });
  }
  protected setMetricDraft(field: MetricField | 'metric_unit' | 'manual_progress', value: string): void {
    this.metricDraft.update((d) => ({ ...d, [field]: value }));
  }
  /** Messwert oder Schätzung speichern (beim Verlassen des Felds). */
  protected saveMetric(field: MetricField | 'metric_unit' | 'manual_progress'): void {
    const p = this.project();
    const text = this.metricDraft()[field];
    this.metricError.set('');
    if (field === 'metric_unit') {
      if (text.trim() !== (p.metric_unit ?? '')) this.patch({ metric_unit: text.trim() });
      return;
    }
    const value = parseMetric(text);
    if (value === undefined) {
      this.metricError.set('Bitte eine Zahl eintragen, z. B. 12,5.');
      return;
    }
    if (field === 'manual_progress') {
      if (value !== null && (value < 0 || value > 100 || !Number.isInteger(value))) {
        this.metricError.set('Eine ganze Zahl von 0 bis 100.');
        return;
      }
      if (value !== (p.manual_progress ?? null)) this.patch({ manual_progress: value });
      return;
    }
    const current = p[field] === null || p[field] === undefined ? null : Number(p[field]);
    if (value !== current) this.patch({ [field]: value });
  }
  private syncMetricDraft(p: PlannerProject): void {
    this.metricDraft.set({
      metric_unit: p.metric_unit ?? '', metric_start: metricText(p.metric_start), metric_target: metricText(p.metric_target),
      metric_current: metricText(p.metric_current), manual_progress: p.manual_progress === null || p.manual_progress === undefined ? '' : String(p.manual_progress),
    });
  }
  protected setDate(field: 'start_date' | 'target_date', value: string): void {
    const next = value || null;
    if (next !== this.project()[field]) this.patch({ [field]: next });
  }
  protected setColor(color: CalendarColor): void {
    if (color !== this.project().color) this.patch({ color });
  }
  protected setStatus(status: ProjectStatus): void {
    const previous = this.project().status;
    const open = this.milestones().filter((m) => !m.done).length;
    this.patch({ status }, (saved) => {
      if (status === 'COMPLETED') this.completed.emit({ project: saved, previous, open });
      else this.feedback.emit(`${this.kindLabel()} ist jetzt „${STATUS_TEXT[status]}“.`);
    });
  }
  protected menuPick(key: string): void {
    if (key.startsWith('status:')) return this.setStatus(key.slice(7) as ProjectStatus);
    if (key === 'kind') {
      // Ein Ziel dient keinem Ziel – beim Umwandeln wird die Zuordnung gelöst
      return this.project().kind === 'GOAL' ? this.patch({ kind: 'PROJECT' }) : this.patch({ kind: 'GOAL', goal_id: null });
    }
    if (key === 'archive') return this.archive();
    if (key === 'restore') return this.restore();
    if (key === 'delete') this.confirmDelete.set(true);
  }

  /** Wartende Änderungen, solange eine Anfrage läuft – danach in einer Anfrage mit der neuen Version. */
  private pending: { changes: ProjectChanges; after: ((saved: PlannerProject) => void)[] } | null = null;
  /** Zuletzt gespeicherte Version: das Input `project` kommt erst beim nächsten Rendern nach. Eine Änderung direkt
   * nach einer Antwort (Beschreibung verlassen, gleich Farbe tippen) ginge sonst mit der alten Version raus → 409. */
  private savedVersion: { id: number; version: number } | null = null;
  private currentVersion(): number {
    const p = this.project();
    return this.savedVersion?.id === p.id && this.savedVersion.version > p.version ? this.savedVersion.version : p.version;
  }

  /** Eine Änderung mit Version speichern. Nie zwei Anfragen gleichzeitig: was während einer Anfrage geändert wird,
   * geht danach gesammelt raus (sonst ginge es verloren oder liefe in einen falschen Konflikt).
   * 409: neu laden und Bescheid geben; 400: Meldung des Servers. */
  private patch(changes: ProjectChanges, after?: (saved: PlannerProject) => void): void {
    if (this.archived()) return;
    if (this.projectSaving()) {
      this.pending = { changes: { ...this.pending?.changes, ...changes }, after: [...(this.pending?.after ?? []), ...(after ? [after] : [])] };
      return;
    }
    this.send(changes, after ? [after] : []);
  }
  private send(changes: ProjectChanges, after: ((saved: PlannerProject) => void)[], version = this.currentVersion()): void {
    const p = this.project();
    this.projectSaving.set(true);
    this.error.set('');
    this.api.updateProject(p.id, { ...changes, version }).pipe(takeUntilDestroyed(this.destroy)).subscribe({
      next: (saved) => {
        this.savedVersion = { id: saved.id, version: saved.version };
        this.changed.emit({ project: saved });
        after.forEach((fn) => fn(saved));
        const next = this.pending;
        this.pending = null;
        if (next) this.send(next.changes, next.after, saved.version);
        else this.projectSaving.set(false);
      },
      error: (err) => {
        this.projectSaving.set(false);
        this.pending = null;
        if (err?.status === 409) {
          this.error.set('Inzwischen woanders geändert – der aktuelle Stand ist geladen. Bitte noch einmal ändern.');
          this.reload();
          return;
        }
        this.titleDraft.set(this.project().title);
        this.descDraft.set(this.project().description);
        this.error.set(serverMessage(err, 'Das konnte nicht gespeichert werden. Bitte versuch es noch einmal.'));
      },
    });
  }
  private reload(): void {
    this.api.project(this.project().id).pipe(takeUntilDestroyed(this.destroy)).subscribe({
      next: (fresh) => this.changed.emit({ project: fresh }),
      error: (err) => {
        if (err?.status === 404) {
          this.feedback.emit('Dieses Projekt gibt es nicht mehr.');
          this.changed.emit({ removed: this.project().id });
          this.back.emit();
        }
      },
    });
    this.loadMilestones();
  }
  private archive(): void {
    this.api.archiveProject(this.project().id).pipe(takeUntilDestroyed(this.destroy)).subscribe({
      next: (archived) => this.archivedDone.emit(archived),
      error: (err) => this.error.set(serverMessage(err, 'Das Archivieren hat nicht geklappt.')),
    });
  }
  private restore(): void {
    this.api.restoreProject(this.project().id).pipe(takeUntilDestroyed(this.destroy)).subscribe({
      next: (restored) => {
        this.changed.emit({ project: restored });
        this.feedback.emit(`„${restored.title}“ ist wieder da.`);
      },
      error: (err) => this.error.set(serverMessage(err, 'Das Wiederherstellen hat nicht geklappt.')),
    });
  }
  protected remove(): void {
    const p = this.project();
    this.saving.set(true);
    this.api.deleteProject(p.id).pipe(takeUntilDestroyed(this.destroy)).subscribe({
      next: () => {
        this.saving.set(false);
        this.confirmDelete.set(false);
        // Aufgaben und Notizen bleiben – ohne Projekt
        this.tasksChanged.emit({ tasks: this.ownTasks().map((t) => ({ ...t, project_id: null, project: '' })), deleted: [] });
        this.changed.emit({ removed: p.id });
        this.back.emit();
        this.feedback.emit(`„${p.title}“ gelöscht. Aufgaben und Notizen sind erhalten.`);
      },
      error: (err) => {
        this.saving.set(false);
        this.error.set(serverMessage(err, 'Das Löschen hat nicht geklappt.'));
        this.confirmDelete.set(false);
      },
    });
  }

  // ------------------------------------------------------------------ Meilensteine

  protected loadMilestones(): void {
    this.milestonesState.set('loading');
    this.api.milestones(this.project().id).pipe(takeUntilDestroyed(this.destroy)).subscribe({
      next: (list) => {
        this.milestones.set(list);
        this.milestonesState.set('ready');
      },
      error: () => this.milestonesState.set('error'),
    });
  }
  protected addMilestone(event?: Event): void {
    event?.preventDefault();
    const title = this.newMilestone().trim();
    if (!title || this.readonly()) return;
    this.saving.set(true);
    this.milestoneError.set('');
    const data = { project_id: this.project().id, title };
    this.api.saveMilestone(data, undefined, this.submission.for(data)).pipe(takeUntilDestroyed(this.destroy)).subscribe({
      next: (created) => {
        this.submission.reset();
        this.saving.set(false);
        this.newMilestone.set('');
        this.milestones.update((list) => [...list, created]);
        this.refreshProgress();
      },
      error: (err) => {
        this.saving.set(false);
        this.milestoneError.set(serverMessage(err, 'Der Meilenstein konnte nicht angelegt werden.'));
      },
    });
  }
  protected toggleMilestone(m: Milestone): void {
    if (this.readonly()) return;
    // sofort sichtbar; bei Fehler zurück
    this.milestones.update((list) => list.map((x) => (x.id === m.id ? { ...x, done: !m.done } : x)));
    this.api.saveMilestone({ done: !m.done, version: m.version }, m.id).pipe(takeUntilDestroyed(this.destroy)).subscribe({
      next: (saved) => {
        this.milestones.update((list) => list.map((x) => (x.id === saved.id ? saved : x)));
        this.refreshProgress();
      },
      error: (err) => {
        this.milestones.update((list) => list.map((x) => (x.id === m.id ? m : x)));
        this.milestoneFailed(err, 'Der Meilenstein konnte nicht geändert werden.');
      },
    });
  }
  protected startEdit(m: Milestone): void {
    this.editingMilestone.set(m.id);
    this.editTitle.set(m.title);
    this.editDue.set(m.due_date ?? '');
    this.editWeight.set(String(m.weight ?? 1));
    this.milestoneError.set('');
    setTimeout(() => document.getElementById(`ms-edit-${m.id}`)?.focus());
  }
  protected saveEdit(m: Milestone, event?: Event): void {
    event?.preventDefault();
    const title = this.editTitle().trim();
    if (!title) {
      this.milestoneError.set('Der Meilenstein braucht einen Namen.');
      return;
    }
    const due = this.editDue() || null;
    const weight = Number(this.editWeight());
    if (!Number.isInteger(weight) || weight < 1 || weight > 10) {
      this.milestoneError.set('Gewicht von 1 bis 10.');
      return;
    }
    if (title === m.title && due === m.due_date && weight === (m.weight ?? 1)) return this.editingMilestone.set(null);
    this.saving.set(true);
    this.api.saveMilestone({ title, due_date: due, weight, version: m.version }, m.id).pipe(takeUntilDestroyed(this.destroy)).subscribe({
      next: (saved) => {
        this.saving.set(false);
        this.editingMilestone.set(null);
        this.milestones.update((list) => list.map((x) => (x.id === saved.id ? saved : x)));
        this.refreshProgress();
      },
      error: (err) => {
        this.saving.set(false);
        this.milestoneFailed(err, 'Der Meilenstein konnte nicht gespeichert werden.');
      },
    });
  }
  protected milestoneMenu(m: Milestone, index: number): RowMenuItem[] {
    const count = this.milestones().length;
    return [
      { key: 'edit', label: 'Bearbeiten', icon: 'edit' },
      { key: 'up', label: 'Nach oben', icon: 'chevron-up', disabled: index === 0 },
      { key: 'down', label: 'Nach unten', icon: 'chevron-down', disabled: index === count - 1 },
      { key: 'delete', label: 'Löschen', icon: 'trash', danger: true },
    ];
  }
  protected milestonePick(m: Milestone, key: string): void {
    if (key === 'edit') this.startEdit(m);
    else if (key === 'up' || key === 'down') this.move(m, key === 'up' ? -1 : 1);
    else if (key === 'delete') this.doomedMilestone.set(m);
  }
  private move(m: Milestone, direction: -1 | 1): void {
    const before = this.milestones();
    const ids = moveId(before.map((x) => x.id), m.id, direction);
    this.milestones.set(ids.map((id) => before.find((x) => x.id === id)!));
    this.api.reorderMilestones(this.project().id, ids).pipe(takeUntilDestroyed(this.destroy)).subscribe({
      next: (list) => {
        this.milestones.set(list);
        this.refreshProgress();
        setTimeout(() => document.querySelector<HTMLElement>(`[data-milestone="${m.id}"] .ms__check`)?.focus());
      },
      error: (err) => {
        this.milestones.set(before);
        this.milestoneFailed(err, 'Die Reihenfolge konnte nicht gespeichert werden.');
      },
    });
  }
  protected removeMilestone(): void {
    const m = this.doomedMilestone();
    if (!m) return;
    this.saving.set(true);
    this.api.deleteMilestone(m.id).pipe(takeUntilDestroyed(this.destroy)).subscribe({
      next: () => {
        this.saving.set(false);
        this.doomedMilestone.set(null);
        this.milestones.update((list) => list.filter((x) => x.id !== m.id));
        this.refreshProgress();
      },
      error: (err) => {
        this.saving.set(false);
        this.doomedMilestone.set(null);
        this.milestoneFailed(err, 'Der Meilenstein konnte nicht gelöscht werden.');
      },
    });
  }
  private milestoneFailed(err: unknown, fallback: string): void {
    if ((err as { status?: number })?.status === 409) {
      this.milestoneError.set('Inzwischen woanders geändert – die Meilensteine sind neu geladen.');
      this.loadMilestones();
      return;
    }
    this.milestoneError.set(serverMessage(err, fallback));
  }
  /** Fortschritt und nächster Schritt in der Liste neu vom Server (gezählt dort, nie gespeichert). */
  private refreshProgress(): void {
    this.api.project(this.project().id).pipe(takeUntilDestroyed(this.destroy)).subscribe({
      next: (fresh) => this.changed.emit({ project: fresh }),
      error: () => undefined,
    });
  }

  // ------------------------------------------------------------------ Aufgaben

  protected addTask(event?: Event): void {
    event?.preventDefault();
    const title = this.newTask().trim();
    if (!title || this.readonly()) return;
    this.saving.set(true);
    this.taskError.set('');
    this.api.saveTask({ title, project_id: this.project().id, priority: 'MEDIUM', status: 'OPEN' }).pipe(takeUntilDestroyed(this.destroy)).subscribe({
      next: (created) => {
        this.saving.set(false);
        this.newTask.set('');
        this.tasksChanged.emit({ tasks: [created], deleted: [] });
        this.refreshProgress();
      },
      error: (err) => {
        this.saving.set(false);
        this.taskError.set(serverMessage(err, 'Die Aufgabe konnte nicht angelegt werden.'));
      },
    });
  }
  protected assign(task: PersonalTask): void {
    if (this.readonly()) return;
    this.saving.set(true);
    this.api.saveTask({ project_id: this.project().id }, task.id).pipe(takeUntilDestroyed(this.destroy)).subscribe({
      next: (saved) => {
        this.saving.set(false);
        this.tasksChanged.emit({ tasks: [saved], deleted: [] });
        this.feedback.emit(`„${saved.title}“ gehört jetzt zu „${this.project().title}“.`);
        this.refreshProgress();
      },
      error: (err) => {
        this.saving.set(false);
        this.taskError.set(serverMessage(err, 'Die Aufgabe konnte nicht zugeordnet werden.'));
      },
    });
  }
  protected unassign(task: PersonalTask): void {
    if (this.readonly()) return;
    const projectId = this.project().id;
    this.api.saveTask({ project_id: null }, task.id).pipe(takeUntilDestroyed(this.destroy)).subscribe({
      next: (saved) => {
        this.tasksChanged.emit({ tasks: [saved], deleted: [] });
        this.unassigned.emit({ task: saved, projectId });
        this.refreshProgress();
      },
      error: (err) => this.taskError.set(serverMessage(err, 'Die Aufgabe konnte nicht geändert werden.')),
    });
  }
  protected due(t: PersonalTask) {
    return t.due_date ? taskDue(t) : null;
  }
  protected readonly noteTitle = noteTitle;
  protected openAssign(): void {
    this.assignQuery.set('');
    this.assigning.set(true);
  }
}
