import { Component, DestroyRef, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { Observable, forkJoin, of, switchMap } from 'rxjs';
import { connectionHints } from '../../../shared/features/connections/link-hints';
import { Feedback } from '../../../shared/ui/save-feedback/save-feedback';
import { NgTemplateOutlet } from '@angular/common';
import { AppIcon } from '../../../shared/ui/icons/app-icon';
import { RowMenu, RowMenuItem } from '../../../shared/ui/data/row-menu';
import { ScopeNote } from '../../../shared/ui/scope-note/scope-note';
import { ConfirmDialog } from '../../../shared/ui/confirm-dialog/confirm-dialog';
import {
  OrganisationApi,
  PersonalTask,
  PlannerProject,
  PlannerTag,
  TaskBulkChanges,
  TaskBulkRequest,
  TaskBulkResult,
  TaskList,
  TaskPriority,
} from '../data/organization-api.service';
import { REPEAT_LABEL, isRecurring, localDay, taskDue } from '../shared/organization-logic';
import {
  STATUS_LABEL,
  SORT_OPTIONS,
  TASK_VIEW_OPTIONS,
  TaskScope,
  TaskSort,
  TaskViewKey,
  applyTaskFilter,
  canMove,
  captureDefaults,
  groupByUrgency,
  groupForScope,
  isActive,
  parseCapture,
  quickDue,
  scopeTitle,
  sortTasks,
  tasksInScope,
  timeHint,
  undoItems,
} from '../shared/task-logic';
import { NavigationV3 } from '../../../shared/features/navigation/navigation-v3';
import { lateSince } from '../shared/org-overview-logic';
import { PlannerFilterBar, PlannerFilterChip } from '../shared/ui/planner-filter-bar';
import { PlannerTaskRow } from '../shared/ui/planner-task-row';

const SORT_KEY = '4io-org-aufgaben-sortierung';
const SCOPE_KEY = '4io-org-aufgaben-ansicht';

const MAIN_VIEWS: readonly TaskViewKey[] = ['today', 'upcoming', 'all'];
const VIEWS_V3 = [...MAIN_VIEWS, ...TASK_VIEW_OPTIONS.map((v) => v.key).filter((k) => !MAIN_VIEWS.includes(k))].map((key) => ({
  ...TASK_VIEW_OPTIONS.find((v) => v.key === key)!,
  ...(key === 'upcoming' ? { label: 'Demnächst' } : key === 'all' ? { label: 'Alle' } : {}),
}));

import type { TasksChanged } from '../shared/task-logic';
export type { TasksChanged };

/**
 * Aufgaben (Planner Phase 06, docs/planner/06-tasks.md): links die Ansichten Inbox · Heute · Anstehend · Überfällig ·
 * Alle Aufgaben · Erledigt · Archiv und die eigenen Listen, rechts Schnellerfassung, Suche/Filter/Sortierung und eine
 * ruhige Liste aus `app-planner-task-row` (keine Karte je Aufgabe). Mehrfachauswahl mit Aktionsleiste, Rückgängig über
 * die Rückmeldung der Seite, Umbenennen direkt in der Zeile, Ziehen nur als Ergänzung (auf eine Liste, auf „Heute“,
 * in eigener Reihenfolge) – alles geht auch über Menüs und Tastatur. Details öffnet die Hülle (organization.ts).
 */
@Component({
  selector: 'app-org-tasks',
  standalone: true,
  imports: [AppIcon, NgTemplateOutlet, RouterLink, ScopeNote, RowMenu, ConfirmDialog, PlannerFilterBar, PlannerTaskRow],
  templateUrl: './org-tasks.html',
  styleUrls: ['../shared/org-common.scss', '../shared/planner-nav.scss', './org-tasks.scss'],
})
export class OrgTasks {
  private readonly api = inject(OrganisationApi);
  private readonly destroy = inject(DestroyRef);

  /** Alle nicht archivierten Aufgaben der Seite (auch erledigte und Unteraufgaben). */
  readonly tasks = input<PersonalTask[]>([]);
  readonly busy = input(false);
  readonly openTask = output<PersonalTask>();
  readonly addTask = output<Partial<PersonalTask>>();
  readonly changed = output<TasksChanged>();
  readonly feedback = output<Feedback>();

  /** Neue Navigation (D42): Heute · Demnächst · Alle zuerst, alles Weitere hinter „Mehr“; Suche und Sortierung auf Wunsch. */
  protected readonly navigationV3 = inject(NavigationV3).enabled;
  protected readonly navOpen = signal(false);
  protected readonly toolsOpen = signal(false);
  protected readonly toolsShown = computed(() => !this.navigationV3() || this.toolsOpen() || !!this.query() || !!this.active().length);
  protected readonly views = this.navigationV3() ? VIEWS_V3 : TASK_VIEW_OPTIONS;
  protected toggleTools(): void {
    const open = this.toolsShown();
    this.toolsOpen.set(!open);
    if (!open) return;
    this.query.set('');
    this.active.set([]);
    this.clearSelection();
  }
  protected isExtra(key: TaskViewKey): boolean {
    return this.navigationV3() && !MAIN_VIEWS.includes(key);
  }
  protected lateText(t: PersonalTask): string {
    return this.navigationV3() && t.due_date ? lateSince(t.due_date, this.today()) : 'Überfällig';
  }
  protected readonly sortOptions = SORT_OPTIONS;
  protected readonly statusLabel = STATUS_LABEL;
  protected readonly today = signal(localDay(new Date()));

  // ---- Listen, Schlagwörter, Projekte ----
  protected readonly lists = signal<TaskList[]>([]);
  protected readonly tags = signal<PlannerTag[]>([]);
  protected readonly projects = signal<PlannerProject[]>([]);
  protected readonly archived = signal<PersonalTask[] | null>(null);

  // ---- Ansicht, Filter, Sortierung ----
  protected readonly scope = signal<TaskScope>(readScope());
  protected readonly query = signal('');
  protected readonly active = signal<readonly string[]>([]);
  protected readonly sort = signal<TaskSort>(readSort());
  protected readonly title = computed(() => {
    const s = this.scope();
    return s.kind === 'view' ? this.views.find((v) => v.key === s.key)!.label : scopeTitle(s, this.lists());
  });
  protected readonly isArchive = computed(() => this.scope().kind === 'view' && (this.scope() as { key: TaskViewKey }).key === 'archive');

  private readonly source = computed(() => (this.isArchive() ? (this.archived() ?? []) : this.tasks()));
  protected readonly visible = computed(() => {
    const inScope = tasksInScope(this.source(), this.scope(), this.today());
    return sortTasks(applyTaskFilter(inScope, { query: this.query(), active: this.active() }, this.tags()), this.sort());
  });
  protected readonly groups = computed(() => {
    const s = this.scope();
    // „Eigene Reihenfolge“ braucht eine durchgehende Liste
    return this.navigationV3() && s.kind === 'view' && s.key === 'all' && this.sort() !== 'manual'
      ? groupByUrgency(this.visible(), this.today())
      : groupForScope(this.visible(), s, this.today());
  });
  protected readonly counts = computed(() => {
    const result = {} as Record<TaskViewKey, number>;
    for (const v of TASK_VIEW_OPTIONS) result[v.key] = tasksInScope(this.tasks(), { kind: 'view', key: v.key }, this.today()).length;
    result.archive = this.archived()?.length ?? 0;
    return result;
  });
  protected readonly listCounts = computed(() => {
    const result: Record<number, number> = {};
    for (const t of this.tasks()) if (t.list_id && !t.parent_id && isActive(t)) result[t.list_id] = (result[t.list_id] ?? 0) + 1;
    return result;
  });
  protected readonly chips = computed<PlannerFilterChip[]>(() => [
    { key: 'high', label: 'Hohe Priorität' },
    { key: 'in-progress', label: 'In Bearbeitung' },
    { key: 'recurring', label: 'Wiederkehrend' },
    { key: 'no-date', label: 'Ohne Datum' },
    ...this.tags().map((t) => ({ key: `tag:${t.id}`, label: `#${t.name}` })),
  ]);
  protected readonly subtasksOf = computed(() => {
    const map = new Map<number, PersonalTask[]>();
    for (const t of this.source()) {
      if (!t.parent_id) continue;
      map.set(t.parent_id, [...(map.get(t.parent_id) ?? []), t]);
    }
    for (const rows of map.values()) rows.sort((a, b) => (a.position ?? 0) - (b.position ?? 0) || a.id - b.id);
    return map;
  });
  protected readonly links = connectionHints('TASK', () => this.visible().map((t) => t.id));

  constructor() {
    forkJoin({ lists: this.api.taskLists(), tags: this.api.tags(), projects: this.api.projects() })
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: (r) => {
          this.lists.set(r.lists);
          this.tags.set(r.tags);
          this.projects.set(r.projects);
          const s = this.scope();
          if (s.kind === 'list' && !r.lists.some((l) => l.id === s.id)) this.setScope({ kind: 'view', key: 'inbox' });
        },
        error: () => undefined, // ohne Listen bleibt die Seite benutzbar
      });
    // Archiv erst laden, wenn es gebraucht wird
    effect(() => {
      if (this.isArchive() && this.archived() === null) untracked(() => this.loadArchive());
    });
  }

  protected setScope(scope: TaskScope): void {
    this.scope.set(scope);
    this.clearSelection();
    try {
      localStorage.setItem(SCOPE_KEY, JSON.stringify(scope));
    } catch {
      /* nur für diesen Besuch */
    }
  }
  protected isScope(scope: TaskScope): boolean {
    const s = this.scope();
    return s.kind === scope.kind && (s.kind === 'list' ? s.id === (scope as { id: number }).id : s.key === (scope as { key: TaskViewKey }).key);
  }
  protected setSort(value: string): void {
    this.sort.set(value as TaskSort);
    try {
      localStorage.setItem(SORT_KEY, value);
    } catch {
      /* nur für diesen Besuch */
    }
  }
  private loadArchive(): void {
    this.api.archivedTasks().pipe(takeUntilDestroyed(this.destroy)).subscribe({ next: (rows) => this.archived.set(rows), error: () => this.archived.set([]) });
  }

  // ---- Zeilen ----
  protected readonly priorityLabel: Record<TaskPriority, string> = { LOW: 'Niedrig', MEDIUM: 'Normal', HIGH: 'Hoch' };
  protected listName(id: number | null | undefined): string {
    return id ? (this.lists().find((l) => l.id === id)?.name ?? '') : '';
  }
  protected projectName(t: PersonalTask): string {
    return (t.project_id ? this.projects().find((p) => p.id === t.project_id)?.title : '') || t.project || '';
  }
  /** Fälligkeit, wo der Gruppenkopf sie nicht schon sagt (in „Heute“ nur die Uhrzeit). */
  protected due(t: PersonalTask, group: string): { text: string; late: boolean } {
    if (!t.due_date) return { text: '', late: false };
    const d = taskDue(t);
    if (group === 'today' || (this.scope().kind === 'view' && (this.scope() as { key: string }).key === 'upcoming')) {
      return { text: t.due_time ? `${t.due_time.slice(0, 5)} Uhr` : '', late: false };
    }
    if (this.navigationV3() && d.late) return { text: '', late: true };
    if (group === 'late') return { text: d.text, late: false };
    return d;
  }
  protected extra(t: PersonalTask): string[] {
    const parts: string[] = [];
    const s = this.scope();
    if (s.kind !== 'list' && t.list_id) parts.push(this.listName(t.list_id));
    if (isRecurring(t)) parts.push(REPEAT_LABEL[t.repeat ?? 'custom'] ?? 'Wiederkehrend');
    const time = timeHint(t);
    if (time) parts.push(time);
    const names = new Map(this.tags().map((tag) => [tag.id, tag.name]));
    for (const id of t.tag_ids ?? []) if (names.has(id)) parts.push(`#${names.get(id)}`);
    return parts.filter(Boolean);
  }
  protected statusWord(t: PersonalTask): string {
    return t.status === 'IN_PROGRESS' || t.status === 'REOPENED' ? STATUS_LABEL[t.status] : '';
  }

  // ---- Unteraufgaben aufklappen ----
  protected readonly expanded = signal<ReadonlySet<number>>(new Set());
  protected toggleExpanded(id: number): void {
    const next = new Set(this.expanded());
    next.has(id) ? next.delete(id) : next.add(id);
    this.expanded.set(next);
  }

  // ---- Abhaken mit Rückgängig ----
  protected readonly justDone = signal<number | null>(null);
  protected toggle(task: PersonalTask): void {
    if (this.justDone() !== null || this.busy()) return;
    if (task.status === 'DONE') {
      this.run({ action: 'reopen', ids: [task.id] }, `„${task.title}“ ist wieder offen.`);
      return;
    }
    this.justDone.set(task.id);
    const calm = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    setTimeout(() => {
      this.justDone.set(null);
      const recurring = isRecurring(task);
      this.run({ action: 'complete', ids: [task.id] }, recurring ? `„${task.title}“ erledigt – nächstes Mal wieder dran.` : `„${task.title}“ erledigt.`, {
        action: 'uncomplete',
        ids: [task.id],
      });
    }, calm ? 0 : 480);
  }

  /** Eine Mehrfach-Anfrage ausführen, Ergebnis an die Seite melden, optional mit „Rückgängig“. */
  private run(request: TaskBulkRequest, message: string, undo?: TaskBulkRequest | null, done?: () => void): void {
    this.saving.set(true);
    this.api
      .bulkTasks(request)
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: (result) => {
          this.saving.set(false);
          this.apply(result);
          done?.();
          if (undo) this.feedback.emit({ message, actionLabel: 'Rückgängig', action: () => this.run(undo, 'Rückgängig gemacht.') });
          else this.feedback.emit(message);
        },
        error: (e: { error?: Record<string, string[] | string> }) => {
          this.saving.set(false);
          const detail = e?.error ? Object.values(e.error).flat()[0] : '';
          this.feedback.emit(typeof detail === 'string' && detail ? `Das hat nicht geklappt: ${detail}` : 'Das hat nicht geklappt. Bitte versuche es noch einmal.');
        },
      });
  }
  private apply(result: TaskBulkResult): void {
    const archived = this.archived();
    if (archived !== null) {
      const byId = new Map(result.tasks.map((t) => [t.id, t]));
      const kept = archived.filter((t) => !result.deleted.includes(t.id) && !(byId.has(t.id) && !byId.get(t.id)!.archived_at));
      const added = result.tasks.filter((t) => t.archived_at && !kept.some((k) => k.id === t.id));
      this.archived.set([...kept.map((t) => byId.get(t.id) ?? t), ...added]);
    }
    this.changed.emit(result);
  }
  protected readonly saving = signal(false);

  // ---- Menü je Zeile ----
  protected menu(t: PersonalTask): RowMenuItem[] {
    if (t.archived_at) {
      return [
        { key: 'restore', label: 'Wiederherstellen', icon: 'arrow-left' },
        { key: 'delete', label: 'Endgültig löschen', icon: 'trash', danger: true },
      ];
    }
    if (t.status === 'DONE') {
      return [
        { key: 'reopen', label: 'Wieder öffnen', icon: 'repeat' },
        { key: 'archive', label: 'Archivieren', icon: 'archive' },
      ];
    }
    return [
      t.status === 'IN_PROGRESS' ? { key: 'stop', label: 'Nicht mehr in Bearbeitung', icon: 'clock' } : { key: 'start', label: 'In Bearbeitung', icon: 'clock' },
      { key: 'due:today', label: 'Heute erledigen', icon: 'sun' },
      { key: 'due:tomorrow', label: 'Auf morgen', icon: 'calendar' },
      { key: 'due:none', label: 'Ohne Datum', icon: 'calendar' },
      t.priority === 'HIGH' ? { key: 'prio:MEDIUM', label: 'Priorität normal', icon: 'flag' } : { key: 'prio:HIGH', label: 'Priorität hoch', icon: 'flag' },
      { key: 'focus', label: 'Zum Tagesfokus', icon: 'star' },
      { key: 'rename', label: 'Umbenennen', icon: 'edit' },
      { key: 'archive', label: 'Archivieren', icon: 'archive' },
    ];
  }
  protected menuChoice(t: PersonalTask, key: string): void {
    if (key === 'rename') return this.startRename(t);
    if (key === 'focus') return this.addFocus(t);
    if (key === 'delete') return this.confirmDelete([t.id]);
    if (key.startsWith('due:')) return this.update([t], { due_date: quickDue(key.slice(4) as 'today'), ...(key === 'due:none' ? { due_time: null } : {}) });
    if (key.startsWith('prio:')) return this.update([t], { priority: key.slice(5) as TaskPriority });
    this.act(key as 'start' | 'stop' | 'reopen' | 'archive' | 'restore', [t]);
  }

  /** Status-Aktionen für eine oder mehrere Aufgaben, mit passender Gegenaktion. */
  protected act(action: 'complete' | 'start' | 'stop' | 'reopen' | 'archive' | 'restore', tasks: readonly PersonalTask[]): void {
    const ids = tasks.map((t) => t.id);
    const n = tasks.length === 1 ? `„${tasks[0].title}“` : `${tasks.length} Aufgaben`;
    const done = () => this.clearSelection();
    switch (action) {
      case 'complete': {
        const open = tasks.filter(isActive);
        if (!open.length) return;
        return this.run({ action: 'complete', ids: open.map((t) => t.id) }, `${n} erledigt.`, { action: 'uncomplete', ids: open.map((t) => t.id) }, done);
      }
      case 'start': {
        const items = tasks.filter((t) => t.status !== 'IN_PROGRESS').map((t) => ({ id: t.id, changes: { status: canMove('IN_PROGRESS', t.status) ? t.status : 'OPEN' } as TaskBulkChanges }));
        return this.run({ action: 'start', ids }, `${n} in Bearbeitung.`, items.length ? { action: 'update', items } : null, done);
      }
      case 'stop':
        return this.update(tasks, { status: 'OPEN' });
      case 'reopen':
        return this.run({ action: 'reopen', ids }, `${n} wieder offen.`, null, done);
      case 'archive':
        return this.run({ action: 'archive', ids }, `${n} archiviert.`, { action: 'restore', ids }, done);
      case 'restore':
        return this.run({ action: 'restore', ids }, `${n} wiederhergestellt.`, { action: 'archive', ids }, done);
    }
  }
  /** Felder ändern (Fälligkeit, Priorität, Liste …) mit Rückgängig auf den Stand jeder Aufgabe. */
  protected update(tasks: readonly PersonalTask[], changes: TaskBulkChanges): void {
    const n = tasks.length === 1 ? `„${tasks[0].title}“` : `${tasks.length} Aufgaben`;
    this.run({ action: 'update', ids: tasks.map((t) => t.id), changes }, `${n} geändert.`, { action: 'update', items: undoItems(tasks, changes) }, () => this.clearSelection());
  }

  // ---- Tagesfokus ----
  private addFocus(t: PersonalTask): void {
    this.api
      .addFocus(this.today(), t.id)
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: () => this.feedback.emit(`„${t.title}“ ist im Tagesfokus.`),
        error: (e: { error?: { task_id?: string[] } }) => this.feedback.emit(e?.error?.task_id?.[0] ?? 'Das hat nicht geklappt.'),
      });
  }

  // ---- Umbenennen in der Zeile ----
  protected readonly renaming = signal<number | null>(null);
  private startRename(t: PersonalTask): void {
    this.renaming.set(t.id);
    setTimeout(() => document.getElementById(`rename-${t.id}`)?.focus());
  }
  protected saveRename(t: PersonalTask, value: string): void {
    const title = value.trim().slice(0, 120);
    this.renaming.set(null);
    if (!title || title === t.title) return;
    this.api
      .saveTask({ title }, t.id)
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: (saved) => {
          this.changed.emit({ tasks: [saved], deleted: [] });
          this.feedback.emit({ message: `Umbenannt in „${title}“.`, actionLabel: 'Rückgängig', action: () => this.saveRename(saved, t.title) });
        },
        error: () => this.feedback.emit('Der Titel konnte nicht gespeichert werden.'),
      });
  }

  // ---- Mehrfachauswahl ----
  protected readonly selecting = signal(false);
  protected readonly selected = signal<ReadonlySet<number>>(new Set());
  protected readonly selectedTasks = computed(() => this.visible().filter((t) => this.selected().has(t.id)));
  protected setSelected(id: number, on: boolean): void {
    const next = new Set(this.selected());
    on ? next.add(id) : next.delete(id);
    this.selected.set(next);
  }
  protected selectAll(): void {
    this.selected.set(new Set(this.visible().map((t) => t.id)));
  }
  protected clearSelection(): void {
    this.selected.set(new Set());
    this.selecting.set(false);
  }
  protected readonly dueItems: RowMenuItem[] = [
    { key: 'today', label: 'Heute', icon: 'sun' },
    { key: 'tomorrow', label: 'Morgen', icon: 'calendar' },
    { key: 'next-week', label: 'Nächste Woche', icon: 'calendar' },
    { key: 'none', label: 'Ohne Datum', icon: 'close' },
  ];
  protected readonly prioItems: RowMenuItem[] = [
    { key: 'HIGH', label: 'Hoch', icon: 'flag' },
    { key: 'MEDIUM', label: 'Normal', icon: 'flag' },
    { key: 'LOW', label: 'Niedrig', icon: 'flag' },
  ];
  protected readonly listItems = computed<RowMenuItem[]>(() => [
    { key: 'none', label: 'Keine Liste (Inbox)', icon: 'clipboard' },
    ...this.lists().map((l) => ({ key: String(l.id), label: l.name, icon: 'list' as const })),
  ]);
  protected bulkDue(key: string): void {
    this.update(this.selectedTasks(), { due_date: quickDue(key as 'today'), ...(key === 'none' ? { due_time: null } : {}) });
  }
  protected bulkPrio(key: string): void {
    this.update(this.selectedTasks(), { priority: key as TaskPriority });
  }
  protected bulkList(key: string): void {
    this.update(this.selectedTasks(), { list_id: key === 'none' ? null : Number(key) });
  }

  // ---- Löschen (nicht rückgängig zu machen → Rückfrage) ----
  protected readonly deleting = signal<number[] | null>(null);
  protected confirmDelete(ids: number[]): void {
    this.deleting.set(ids);
  }
  protected doDelete(): void {
    const ids = this.deleting();
    if (!ids) return;
    this.deleting.set(null);
    this.run({ action: 'delete', ids }, ids.length === 1 ? 'Aufgabe gelöscht.' : `${ids.length} Aufgaben gelöscht.`, null, () => this.clearSelection());
  }

  // ---- Schnellerfassung ----
  protected readonly capture = signal('');
  protected readonly parsed = computed(() => parseCapture(this.capture(), this.today()));
  protected readonly canCapture = computed(() => !this.isArchive() && !(this.scope().kind === 'view' && (this.scope() as { key: string }).key === 'done'));
  protected submitCapture(event: Event): void {
    event.preventDefault();
    const text = this.capture().trim();
    if (!text || this.saving()) return;
    const parsed = this.parsed();
    const defaults = captureDefaults(this.scope(), this.today());
    this.saving.set(true);
    this.tagIds(parsed.tags)
      .pipe(
        switchMap((tag_ids) =>
          this.api.saveTask({
            ...defaults,
            title: parsed.title.slice(0, 120),
            ...(parsed.due_date ? { due_date: parsed.due_date } : {}),
            ...(parsed.priority ? { priority: parsed.priority } : {}),
            ...(parsed.estimated_minutes ? { estimated_minutes: parsed.estimated_minutes } : {}),
            ...(tag_ids.length ? { tag_ids } : {}),
          }),
        ),
        takeUntilDestroyed(this.destroy),
      )
      .subscribe({
        next: (task) => {
          this.saving.set(false);
          this.capture.set('');
          this.changed.emit({ tasks: [task], deleted: [] });
          this.feedback.emit({ message: `„${task.title}“ angelegt.`, actionLabel: 'Öffnen', action: () => this.openTask.emit(task) });
        },
        error: () => {
          this.saving.set(false);
          this.feedback.emit('Die Aufgabe konnte nicht gespeichert werden.');
        },
      });
  }
  /** Schlagwörter nach Namen finden oder anlegen. */
  private tagIds(names: string[]): Observable<number[]> {
    if (!names.length) return of([]);
    const known = new Map(this.tags().map((t) => [t.name.toLocaleLowerCase('de'), t.id]));
    const missing = [...new Set(names.filter((n) => !known.has(n.toLocaleLowerCase('de'))))];
    if (!missing.length) return of(names.map((n) => known.get(n.toLocaleLowerCase('de'))!));
    return forkJoin(missing.map((n) => this.api.createTag(n))).pipe(
      switchMap((created) => {
        this.tags.update((list) => [...list, ...created]);
        for (const t of created) known.set(t.name.toLocaleLowerCase('de'), t.id);
        return of([...new Set(names.map((n) => known.get(n.toLocaleLowerCase('de'))!))]);
      }),
    );
  }

  // ---- Listen anlegen, umbenennen, löschen ----
  protected readonly newList = signal<string | null>(null);
  protected readonly listError = signal('');
  protected saveList(event: Event): void {
    event.preventDefault();
    const name = (this.newList() ?? '').trim();
    if (!name) return this.newList.set(null);
    this.api
      .saveTaskList({ name })
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: (list) => {
          this.lists.update((rows) => [...rows, list]);
          this.newList.set(null);
          this.listError.set('');
          this.setScope({ kind: 'list', id: list.id });
        },
        error: (e: { error?: { name?: string[] } }) => this.listError.set(e?.error?.name?.[0] ?? 'Die Liste konnte nicht angelegt werden.'),
      });
  }
  protected readonly listMenu: RowMenuItem[] = [
    { key: 'rename', label: 'Umbenennen', icon: 'edit' },
    { key: 'delete', label: 'Liste löschen', icon: 'trash', danger: true },
  ];
  protected readonly renamingList = signal<number | null>(null);
  protected readonly deletingList = signal<TaskList | null>(null);
  protected listChoice(list: TaskList, key: string): void {
    if (key === 'rename') {
      this.renamingList.set(list.id);
      setTimeout(() => document.getElementById(`list-rename-${list.id}`)?.focus());
    } else this.deletingList.set(list);
  }
  protected renameList(list: TaskList, value: string): void {
    const name = value.trim();
    this.renamingList.set(null);
    if (!name || name === list.name) return;
    this.api
      .saveTaskList({ name }, list.id)
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: (saved) => this.lists.update((rows) => rows.map((l) => (l.id === saved.id ? saved : l))),
        error: (e: { error?: { name?: string[] } }) => this.feedback.emit(e?.error?.name?.[0] ?? 'Die Liste konnte nicht umbenannt werden.'),
      });
  }
  protected doDeleteList(): void {
    const list = this.deletingList();
    if (!list) return;
    this.deletingList.set(null);
    this.api
      .deleteTaskList(list.id)
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: () => {
          this.lists.update((rows) => rows.filter((l) => l.id !== list.id));
          const moved = this.tasks().filter((t) => t.list_id === list.id).map((t) => ({ ...t, list_id: null }));
          this.changed.emit({ tasks: moved, deleted: [] });
          if (this.isScope({ kind: 'list', id: list.id })) this.setScope({ kind: 'view', key: 'inbox' });
          this.feedback.emit(`Liste „${list.name}“ gelöscht – ihre Aufgaben stehen jetzt in der Inbox.`);
        },
        error: () => this.feedback.emit('Die Liste konnte nicht gelöscht werden.'),
      });
  }

  // ---- Ziehen (nur Ergänzung; am Rechner) ----
  protected readonly dragging = signal<number | null>(null);
  protected readonly dropTarget = signal<string | null>(null);
  protected dragStart(event: DragEvent, t: PersonalTask): void {
    if (this.selecting() || t.archived_at) return event.preventDefault();
    this.dragging.set(t.id);
    event.dataTransfer?.setData('text/plain', String(t.id));
    if (event.dataTransfer) event.dataTransfer.effectAllowed = 'move';
  }
  protected dragEnd(): void {
    this.dragging.set(null);
    this.dropTarget.set(null);
  }
  protected dragOver(event: DragEvent, target: string): void {
    if (this.dragging() === null) return;
    event.preventDefault();
    this.dropTarget.set(target);
  }
  /** Auf eine Liste: dorthin verschieben; auf „Heute“: heute fällig; auf „Inbox“: ohne Liste; auf „Archiv“: archivieren. */
  protected dropOnNav(event: DragEvent, target: string): void {
    event.preventDefault();
    const task = this.tasks().find((t) => t.id === this.dragging());
    this.dragEnd();
    if (!task) return;
    if (target.startsWith('list:')) this.update([task], { list_id: Number(target.slice(5)) });
    else if (target === 'today') this.update([task], { due_date: this.today() });
    else if (target === 'upcoming') this.update([task], { due_date: quickDue('tomorrow') });
    else if (target === 'inbox') this.update([task], { list_id: null, project_id: null });
    else if (target === 'archive') this.act('archive', [task]);
  }
  /** In eigener Reihenfolge: vor die Zielzeile setzen (Positionen der sichtbaren Liste neu durchzählen). */
  protected dropOnRow(event: DragEvent, target: PersonalTask): void {
    event.preventDefault();
    const id = this.dragging();
    this.dragEnd();
    if (id === null || id === target.id || this.sort() !== 'manual') return;
    const order = this.visible().filter((t) => t.id !== id);
    order.splice(order.findIndex((t) => t.id === target.id), 0, this.visible().find((t) => t.id === id)!);
    const items = order.map((t, index) => ({ id: t.id, changes: { position: index + 1 } as TaskBulkChanges })).filter((item, index) => order[index].position !== item.changes.position);
    if (!items.length) return;
    const undo = order.filter((t) => items.some((i) => i.id === t.id)).map((t) => ({ id: t.id, changes: { position: t.position ?? 0 } as TaskBulkChanges }));
    this.run({ action: 'update', items }, 'Reihenfolge geändert.', { action: 'update', items: undo });
  }
  /** Tastatur-Alternative zum Ziehen in eigener Reihenfolge. */
  protected moveBy(t: PersonalTask, delta: -1 | 1): void {
    const list = this.visible();
    const index = list.findIndex((x) => x.id === t.id);
    const other = list[index + delta];
    if (!other) return;
    const a = t.position ?? index;
    const b = other.position ?? index + delta;
    this.run(
      { action: 'update', items: [{ id: t.id, changes: { position: b === a ? a + delta : b } }, { id: other.id, changes: { position: a } }] },
      'Reihenfolge geändert.',
      { action: 'update', items: [{ id: t.id, changes: { position: a } }, { id: other.id, changes: { position: b } }] },
    );
  }

  protected readonly emptyText = computed(() => {
    if (this.query().trim() || this.active().length) return 'Keine Aufgabe passt zu Suche und Filter.';
    const s = this.scope();
    if (s.kind === 'list') return 'Diese Liste ist leer. Schreib oben eine Aufgabe hinein.';
    return {
      inbox: 'Die Inbox ist leer',
      today: 'Heute ist nichts fällig.',
      upcoming: 'Nichts geplant für die nächsten Tage.',
      overdue: 'Nichts überfällig.',
      all: 'Keine offenen Aufgaben',
      done: 'Noch nichts erledigt.',
      archive: 'Das Archiv ist leer.',
    }[s.key];
  });
}

function readSort(): TaskSort {
  try {
    const value = localStorage.getItem(SORT_KEY) as TaskSort | null;
    return value && SORT_OPTIONS.some((o) => o.value === value) ? value : 'smart';
  } catch {
    return 'smart';
  }
}
function readScope(): TaskScope {
  try {
    const value = JSON.parse(localStorage.getItem(SCOPE_KEY) ?? 'null') as TaskScope | null;
    if (value?.kind === 'list' && typeof value.id === 'number') return value;
    if (value?.kind === 'view' && TASK_VIEW_OPTIONS.some((v) => v.key === value.key)) return value;
  } catch {
    /* Standard */
  }
  return { kind: 'view', key: 'today' };
}
