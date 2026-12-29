import { onCaptured } from '../../../shared/features/navigation/quick-add';
import { Feedback } from '../../../shared/ui/save-feedback/save-feedback';
import { StateBlock } from '../../../shared/ui/data/state-block';
import { SearchField } from '../../../shared/ui/data/search-field';
import { DoneToggle } from '../../../shared/ui/done-toggle/done-toggle';
import { ErrorNoticeDirective } from '../../../shared/ui/error-notice/error-notice';
import { Component, Injector, afterNextRender, computed, effect, inject, input, model, output, signal, untracked, viewChild } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { forkJoin, skip } from 'rxjs';
import { LinkHints, connectionHints } from '../../../shared/features/connections/link-hints';
import { AppIcon } from '../../../shared/ui/icons/app-icon';
import { Id, MemberLoadDto, TaskDto, TaskHistoryEntryDto } from '../data/household-api.service';
import { HAUSHALT_DATA_PROVIDER } from '../data/household-data-provider';
import { addDaysIso, relativeDay, todayIso } from '../shared/household-logic';
import { isRecurring, repeatLabel } from '../shared/recurrence-logic';
import { RowMenu, RowMenuItem } from '../../../shared/ui/data/row-menu';
import { AppSelect, SelectOption } from '../../../shared/ui/form/select';
import { AppDatePicker } from '../../../shared/ui/form/date-picker';
import { NO_FILTERS, PRIORITY_LABEL, TaskFilters, dueLabel, durationLabel, filterTasks, initials, notYetCompletable, room, roomKey } from '../shared/tasks-logic';
import { HomeMasterDataStore } from '../data/masterdata.store';
import { TaskGroup, groupTasks } from '../shared/home-logic';
import { RoutinenTab } from './routines-tab';
import { TaskForm, TaskFormChange } from '../shared/task-form';

/** Ansichten im Reiter Aufgaben (Home Phase 04): Heute · Anstehend · Überfällig · Routinen · Erledigt.
 * „Anstehend“ ist alles Offene, nach Tag gruppiert (Standard; früher „Alle“ – ?ansicht=alle wird umgeleitet). */
export type AufgabenView = 'heute' | 'anstehend' | 'ueberfaellig' | 'wiederkehrend' | 'erledigt';
export const AUFGABEN_VIEWS: AufgabenView[] = ['heute', 'anstehend', 'ueberfaellig', 'wiederkehrend', 'erledigt'];
export const DEFAULT_AUFGABEN_VIEW: AufgabenView = 'anstehend';
const VIEW_LABEL: Record<AufgabenView, string> = {
  heute: 'Heute',
  anstehend: 'Anstehend',
  ueberfaellig: 'Überfällig',
  wiederkehrend: 'Routinen',
  erledigt: 'Erledigt',
};
const VIEW_STATUS: Record<AufgabenView, TaskFilters['status']> = {
  heute: 'today',
  anstehend: '',
  ueberfaellig: 'overdue',
  wiederkehrend: '',
  erledigt: 'done',
};
export type TaskSort = 'faellig' | 'prioritaet' | 'titel';
const PRIORITY_RANK: Record<string, number> = { hoch: 0, mittel: 1, niedrig: 2 };

/**
 * Haushaltsaufgaben — derselbe Aufbau wie Organisation → Aufgaben: Ansichten
 * (mit Anzahl), darüber eine Suche, darunter eine ruhige Liste (Haken, Titel,
 * darunter Fälligkeit · Raum · Zuständig · Dauer · Priorität). Gemeinsame
 * Haushaltsangaben stehen in der Zeile statt in Spalten. „Routinen“ zeigt
 * die Serien mit „Wer macht wie viel“ (routinen-tab). Das Formular teilt sich
 * der Reiter mit den wiederkehrenden Aufgaben (task-form.ts).
 */
@Component({
  selector: 'app-aufgaben-tab',
  standalone: true,
  imports: [StateBlock, SearchField, DoneToggle, ErrorNoticeDirective, AppIcon, LinkHints, TaskForm, RoutinenTab, RowMenu, AppSelect, AppDatePicker],
  templateUrl: './tasks-tab.html',
  styleUrls: ['../shared/household-common.scss', './tasks-tab.scss'],
})
export class AufgabenTab {
  private readonly provider = inject(HAUSHALT_DATA_PROVIDER);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly masterData = inject(HomeMasterDataStore);
  readonly saved = output<Feedback>();
  /** Steigt bei jedem „Neue Aufgabe“ im Seitenkopf; > 0 öffnet das Formular. */
  readonly newRequest = input(0);
  /** Heute · Anstehend · Überfällig · Routinen · Erledigt — in der URL (?ansicht=). */
  readonly view = model<AufgabenView>(DEFAULT_AUFGABEN_VIEW);
  /** Raumfilter (aus „Heute“ › Räume); leer = alle Räume. Zwei-Wege, damit „Alle Räume“ ihn zurücksetzt. */
  readonly room = model<string>('');
  /** Name des gefilterten Raums — aus den Aufgaben selbst (auch erledigte), sonst aus den Stammdaten. */
  protected readonly roomName = computed(() => {
    const key = this.room();
    if (!key) return '';
    const fromTask = [...(this.tasks() ?? []), ...(this.doneTasks() ?? [])].map((t) => room(t)).find((r) => r?.key === key);
    if (fromTask) return fromTask.label;
    return this.masterData.rooms().find((r) => roomKey(r.id) === key)?.name ?? room({ room: key })?.label ?? '';
  });
  /** Gruppierung der offenen Liste: nach Tag (Standard), Raum oder Person (Person nur bei mehreren Personen). */
  protected readonly groupBy = signal<'tag' | 'raum' | 'person'>('tag');
  protected readonly groupOptions = computed(() =>
    this.members().length > 1
      ? ([['tag', 'Nach Tag'], ['raum', 'Nach Raum'], ['person', 'Nach Person']] as const)
      : ([['tag', 'Nach Tag'], ['raum', 'Nach Raum']] as const),
  );
  /** Gerade abgehakt: Haken und Durchstreichen kurz zeigen, dann verschwindet die Zeile. */
  protected readonly justDone = signal<Id | null>(null);
  protected readonly initials = initials;
  protected readonly views = AUFGABEN_VIEWS;
  protected readonly viewLabel = VIEW_LABEL;
  /** „Aufgabe hinzufügen“ in der Ansicht Routinen öffnet das Formular der Routinen. */
  protected readonly routineRequest = signal(0);

  protected readonly tasks = signal<TaskDto[] | null>(null);
  protected readonly doneTasks = signal<TaskDto[] | null>(null);
  protected readonly reopening = signal<Id | null>(null);
  protected readonly members = signal<MemberLoadDto[]>([]);
  protected readonly loadError = signal(false);
  protected readonly actionError = signal<string | null>(null);
  protected readonly completing = signal<Id | null>(null);

  private readonly taskForm = viewChild.required<TaskForm>('taskForm');
  protected readonly relativeDay = relativeDay;
  /** H1: Einmalige Aufgaben lassen sich jederzeit abhaken, Routinen bis zu zwei Tage vor dem Termin – aber nie so
   * früh, dass man sich Erledigungen „vorarbeiten“ könnte (siehe tasks-logic › notYetCompletable). */
  protected notYetDue(task: TaskDto): boolean {
    return notYetCompletable(task);
  }
  protected readonly repeatLabel = repeatLabel;
  protected readonly isRecurring = isRecurring;
  protected readonly archivedTasks = signal<TaskDto[]>([]);
  protected readonly busy = signal<Id | null>(null);

  // ---------- Filter und Sortierung (Home Phase 04) ----------
  /** Kategorie (Stammdaten, Bereich „Aufgaben“); leer = alle. */
  protected readonly category = signal<string>('');
  protected readonly sort = signal<TaskSort>('faellig');
  protected readonly roomOptions = computed<SelectOption[]>(() => [
    { value: '', label: 'Alle Räume' },
    ...this.masterData.rooms().filter((r) => !r.is_archived).map((r) => ({ value: roomKey(r.id), label: r.name })),
  ]);
  protected readonly categoryOptions = computed<SelectOption[]>(() => [
    { value: '', label: 'Alle Kategorien' },
    ...this.masterData.categories().filter((c) => c.scope === 'aufgabe' && !c.is_archived).map((c) => ({ value: String(c.id), label: c.name })),
  ]);
  protected readonly sortOptions: SelectOption[] = [
    { value: 'faellig', label: 'Nach Fälligkeit' },
    { value: 'prioritaet', label: 'Nach Priorität' },
    { value: 'titel', label: 'Nach Titel' },
  ];
  protected clearFilters(): void {
    this.room.set('');
    this.category.set('');
  }

  // ---------- Zeilenaktionen ----------
  protected readonly postponeFor = signal<Id | null>(null);
  protected readonly postponeDate = signal('');
  protected readonly historyFor = signal<Id | null>(null);
  protected readonly historyRows = signal<TaskHistoryEntryDto[] | null>(null);
  protected readonly todayIso = todayIso;

  protected menuItems(task: TaskDto): RowMenuItem[] {
    if (task.is_archived) {
      return [
        { key: 'restore', label: 'Wiederherstellen', icon: 'repeat' },
        { key: 'history', label: 'Verlauf', icon: 'clock' },
      ];
    }
    if (this.view() === 'erledigt') return [{ key: 'history', label: 'Verlauf', icon: 'clock' }];
    const recurring = isRecurring(task);
    return [
      { key: 'tomorrow', label: 'Auf morgen verschieben', icon: 'calendar' },
      { key: 'week', label: 'Eine Woche später', icon: 'calendar' },
      { key: 'pick', label: 'Anderer Tag …', icon: 'calendar-check' },
      ...(recurring
        ? [
            { key: 'skip', label: 'Diesmal überspringen', icon: 'arrow' as const },
            { key: 'pause', label: 'Pausieren', icon: 'clock' as const },
          ]
        : []),
      { key: 'history', label: 'Verlauf', icon: 'clock' },
      { key: 'archive', label: 'Archivieren', icon: 'archive' },
    ];
  }

  protected onMenu(task: TaskDto, key: string): void {
    switch (key) {
      case 'tomorrow':
        return this.postpone(task, addDaysIso(1));
      case 'week':
        return this.postpone(task, addDaysIso(7, task.due_date && task.due_date > todayIso() ? parseIso(task.due_date) : new Date()));
      case 'pick':
        this.postponeDate.set(addDaysIso(1));
        this.postponeFor.set(task.id);
        return;
      case 'skip':
        return this.skip(task);
      case 'pause':
        return this.run(task, this.provider.setTaskPaused(task.id, true), `„${task.title}“ pausiert – zu finden unter Routinen.`);
      case 'archive':
        return this.run(task, this.provider.setTaskArchived(task.id, true), `„${task.title}“ archiviert.`, () => this.restore(task));
      case 'restore':
        return this.restore(task);
      case 'history':
        return this.toggleHistory(task);
    }
  }

  protected postpone(task: TaskDto, day: string): void {
    this.postponeFor.set(null);
    this.run(task, this.provider.postponeTask(task.id, day), `„${task.title}“ verschoben auf ${relativeDay(day)}.`);
  }

  protected skip(task: TaskDto): void {
    this.run(task, this.provider.skipTask(task.id, task.due_date), (updated) => `„${task.title}“ übersprungen · nächstes Mal ${updated.due_date ? relativeDay(updated.due_date) : ''}.`, (updated) => this.undo(updated));
  }

  private restore(task: TaskDto): void {
    this.run(task, this.provider.setTaskArchived(task.id, false), `„${task.title}“ ist wieder aktiv.`);
  }

  /** Letztes Erledigen/Überspringen zurücknehmen (der Eintrag, den die Meldung meint). */
  protected undo(task: TaskDto): void {
    this.run(task, this.provider.undoTask(task.id, task.last_entry?.id ?? null), `„${task.title}“ zurückgenommen.`);
  }

  private toggleHistory(task: TaskDto): void {
    if (this.historyFor() === task.id) {
      this.historyFor.set(null);
      return;
    }
    this.historyFor.set(task.id);
    this.historyRows.set(null);
    this.provider.getTaskHistory(task.id).subscribe({
      next: (rows) => this.historyRows.set(rows),
      error: () => this.historyRows.set([]),
    });
  }

  protected historyText(entry: TaskHistoryEntryDto): string {
    const when = new Intl.DateTimeFormat('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' }).format(new Date(entry.done_at));
    const verb = entry.kind === 'uebersprungen' ? 'Übersprungen' : 'Erledigt';
    const by = entry.done_by_name ? ` von ${entry.done_by_name}` : '';
    const due = entry.occurrence_date ? ` · Termin ${relativeDay(entry.occurrence_date)}` : '';
    return `${verb} am ${when}${by}${due}`;
  }

  /** Eine Aktion an einer Zeile: sperren, ausführen, neu laden, Meldung (optional mit „Rückgängig“). */
  private run(
    task: TaskDto,
    request: ReturnType<typeof this.provider.skipTask>,
    message: string | ((updated: TaskDto) => string),
    undo?: (updated: TaskDto) => void,
  ): void {
    if (this.busy() !== null) return;
    this.busy.set(task.id);
    this.actionError.set(null);
    request.subscribe({
      next: (updated) => {
        this.busy.set(null);
        this.load();
        const text = typeof message === 'string' ? message : message(updated);
        this.saved.emit(undo ? { message: text, actionLabel: 'Rückgängig', action: () => undo(updated) } : text);
      },
      error: (error: { status?: number; error?: { detail?: string } }) => {
        this.busy.set(null);
        this.actionError.set(error?.error?.detail ?? `„${task.title}“: Das hat nicht geklappt. Bitte noch einmal versuchen.`);
        if (error?.status === 409) this.load();
      },
    });
  }

  /** Pausierte Routinen ruhen — sie stehen nur im Routinen-Reiter. */
  protected readonly visibleTasks = computed(() => (this.tasks() ?? []).filter((t) => !t.is_paused));

  // ---------- Ansicht und Suche ----------
  /** Suche über Titel, Beschreibung, Raum und zuständige Person — innerhalb der Ansicht. */
  protected readonly search = signal('');
  private matches(t: TaskDto, q: string): boolean {
    return !q || [t.title, t.description, room(t)?.label ?? '', t.assigned_to_name ?? '', t.category_name ?? ''].some((v) => v.toLocaleLowerCase('de').includes(q));
  }
  private byDue(list: TaskDto[]): TaskDto[] {
    const sort = this.sort();
    if (sort === 'titel') return [...list].sort((a, b) => a.title.localeCompare(b.title, 'de'));
    return [...list].sort(
      (a, b) =>
        (sort === 'prioritaet' ? (PRIORITY_RANK[a.priority] ?? 1) - (PRIORITY_RANK[b.priority] ?? 1) : 0) ||
        (a.due_date ?? '9999').localeCompare(b.due_date ?? '9999') ||
        (a.due_time ?? '99').localeCompare(b.due_time ?? '99') ||
        String(a.id).localeCompare(String(b.id)),
    );
  }
  private inView(view: AufgabenView): TaskDto[] {
    if (view === 'erledigt') return this.doneTasks() ?? [];
    if (view === 'wiederkehrend') return this.byDue(this.visibleTasks().filter((t) => isRecurring(t)));
    const filters: TaskFilters = { ...NO_FILTERS, status: VIEW_STATUS[view] };
    return this.byDue(filterTasks(this.visibleTasks(), filters));
  }
  protected readonly visible = computed(() => {
    const q = this.search().trim().toLocaleLowerCase('de');
    const r = this.room();
    const c = this.category();
    return this.inView(this.view()).filter((t) => this.matches(t, q) && (!r || room(t)?.key === r) && (!c || String(t.category_id ?? '') === c));
  });
  /** Archivierte Aufgaben – unter „Erledigt“, mit „Wiederherstellen“. */
  protected readonly archivedVisible = computed(() => {
    const q = this.search().trim().toLocaleLowerCase('de');
    return this.view() === 'erledigt' ? this.archivedTasks().filter((t) => this.matches(t, q)) : [];
  });
  /** Offene Ansichten gruppiert; „Erledigt“ bleibt eine Liste (neueste zuerst). */
  protected readonly groups = computed<TaskGroup[]>(() =>
    this.view() === 'erledigt' || this.sort() !== 'faellig'
      ? [{ key: 'done', label: '', tasks: this.visible() }]
      : groupTasks(this.visible(), this.groupBy()),
  );
  /** Anzahl je Ansicht für die Chips (Alle ohne Zahl). */
  /** Wohin Aufgaben gehören („✈ Berlin Wochenende“) — ein Abruf für die sichtbare Liste. */
  protected readonly links = connectionHints('HOUSEHOLD_TASK', () => this.visible().map((t) => t.id));
  protected readonly counts = computed(() => ({
    heute: this.inView('heute').length,
    ueberfaellig: this.inView('ueberfaellig').length,
    wiederkehrend: this.visibleTasks().filter((t) => isRecurring(t)).length,
    erledigt: (this.doneTasks() ?? []).length,
  }) as Partial<Record<AufgabenView, number>>);
  protected readonly emptyText = computed(() => {
    if (this.search().trim()) return `Keine Aufgabe passt zu „${this.search().trim()}“.`;
    return {
      anstehend: 'Keine offenen Aufgaben. Leg eine Aufgabe an oder richte eine Routine ein.',
      heute: 'Heute ist nichts fällig.',
      ueberfaellig: 'Nichts überfällig',
      wiederkehrend: '',
      erledigt: 'Noch nichts erledigt.',
    }[this.view()];
  });

  protected selectView(view: AufgabenView): void {
    this.view.set(view);
  }

  /** Zeile unter dem Titel: nur, was etwas aussagt (Priorität „Normal“ fällt weg). Was die Gruppe schon sagt
   * (Tag, Raum, Person), steht nicht noch einmal in der Zeile; die Person steht rechts als Kürzel. */
  protected meta(t: TaskDto): { due: string; late: boolean; parts: string[] } {
    const due = dueLabel(t);
    const parts: string[] = [];
    const by = this.view() === 'erledigt' || this.sort() !== 'faellig' ? null : this.groupBy();
    const r = room(t);
    if (r && by !== 'raum') parts.push(r.label);
    if (t.category_name) parts.push(t.category_name);
    if (t.rotate && t.assigned_to_name) parts.push('reihum');
    if (t.duration_minutes) parts.push(durationLabel(t.duration_minutes));
    if (t.priority !== 'mittel') parts.push(PRIORITY_LABEL[t.priority]);
    if (isRecurring(t)) parts.push(repeatLabel(t));
    if (t.is_postponed) parts.push('verschoben');
    if (t.reminder_offset_minutes != null) parts.push('mit Erinnerung');
    // Nach Tag gruppiert: die Gruppe nennt den Tag — außer ein genaues Datum sagt mehr (Diese Woche / Später)
    const groupSaysDay = by === 'tag' && ['Heute', 'Morgen'].includes(due.text);
    const showDue = !!t.due_date && !groupSaysDay && !(by === 'tag' && due.tone === 'late' && due.text === 'Gestern');
    return { due: showDue ? due.text : '', late: due.tone === 'late', parts };
  }

  private readonly injector = inject(Injector);

  constructor() {
    this.load();
    onCaptured(['household'], () => this.load());
    this.masterData.load(); // Räume und Kategorien für die Filter (lädt nur einmal)
    // Suchtreffer, während die Aufgaben schon offen sind
    this.route.queryParamMap.pipe(skip(1), takeUntilDestroyed()).subscribe((q) => {
      if (q.has('task') || q.has('aufgabe')) this.load();
    });
    effect(() => {
      if (this.newRequest() > 0) {
        untracked(() => (this.view() === 'wiederkehrend' ? this.routineRequest.update((n) => n + 1) : this.openNew()));
      }
    });
  }

  protected load(): void {
    // Erledigte gleich mitladen: der Chip „Erledigt“ zeigt ihre Anzahl.
    forkJoin({
      tasks: this.provider.getTasks(),
      done: this.provider.getTasks('done'),
      archived: this.provider.getTasks('archived'),
      members: this.provider.getTaskLoad(),
    }).subscribe({
      next: ({ tasks, done, archived, members }) => {
        this.tasks.set(tasks);
        this.doneTasks.set(done);
        this.archivedTasks.set(archived);
        this.members.set(members);
        this.loadError.set(false);
        // Die Demo antwortet sofort, noch bevor das Formular gezeichnet ist
        afterNextRender(() => this.openTaskFromQuery(tasks), { injector: this.injector });
      },
      error: () => this.loadError.set(true),
    });
  }

  /** Deep-Link aus „Verknüpft“ und Suche (?task=<id>) oder Push (?aufgabe=<id>): öffnet die
   * Aufgabe, auch wenn sie schon erledigt oder archiviert ist. */
  private openTaskFromQuery(open: TaskDto[]): void {
    const params = this.route.snapshot.queryParamMap;
    const id = params.get('task') ?? params.get('aufgabe');
    if (!id) return;
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { task: null, aufgabe: null },
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
    const found = open.find((t) => String(t.id) === id);
    if (found) return this.openEdit(found);
    const past = [...(this.doneTasks() ?? []), ...this.archivedTasks()].find((t) => String(t.id) === id);
    if (!past) return;
    this.view.set('erledigt');
    this.openEdit(past);
  }

  private loadDone(): void {
    this.provider.getTasks('done').subscribe({
      next: (rows) => this.doneTasks.set(rows),
      error: () => this.actionError.set('Erledigte Aufgaben konnten nicht geladen werden.'),
    });
  }

  protected reopen(task: TaskDto): void {
    if (this.reopening() !== null) return;
    this.reopening.set(task.id);
    this.actionError.set(null);
    (task.last_entry ? this.provider.undoTask(task.id, task.last_entry.id) : this.provider.reopenTask(task.id)).subscribe({
      next: () => {
        this.reopening.set(null);
        this.load();
        this.saved.emit(`„${task.title}“ ist wieder offen.`);
      },
      error: () => {
        this.reopening.set(null);
        this.actionError.set(`„${task.title}“ konnte nicht wieder geöffnet werden.`);
      },
    });
  }

  private reloadLoad(): void {
    this.provider.getTaskLoad().subscribe({ next: (members) => this.members.set(members), error: () => undefined });
  }

  protected complete(task: TaskDto): void {
    if (this.completing() !== null) return;
    this.completing.set(task.id);
    this.actionError.set(null);
    this.provider.completeTask(task.id, task.due_date).subscribe({
      next: (updated) => {
        this.completing.set(null);
        // Erledigt-Moment: Haken und Durchstreichen kurz zeigen (bei reduzierter Bewegung sofort weiter)
        this.justDone.set(task.id);
        const calm = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
        setTimeout(() => this.afterComplete(task, updated), calm ? 0 : 520);
      },
      error: () => {
        this.completing.set(null);
        this.actionError.set(`„${task.title}“ konnte nicht abgehakt werden. Bitte noch einmal versuchen.`);
      },
    });
  }

  private afterComplete(task: TaskDto, updated: TaskDto): void {
    this.justDone.set(null);
    this.tasks.update((tasks) =>
      (tasks ?? [])
        .map((t) => (t.id === task.id ? updated : t))
        .filter((t) => !t.is_done)
        .sort((a, b) => (a.due_date ?? '9999').localeCompare(b.due_date ?? '9999')),
    );
    this.reloadLoad();
    this.loadDone();
    if (updated.is_done) {
      // Ü1: einmalige Aufgabe – einige Sekunden „Rückgängig“
      this.saved.emit({ message: `„${task.title}“ erledigt.`, actionLabel: 'Rückgängig', action: () => this.reopen(updated) });
    } else {
      // Home Phase 04: auch Routinen lassen sich zurücknehmen (Termin, Zuständigkeit, Serie wie vorher)
      const next = updated.due_date ? relativeDay(updated.due_date) : '';
      const who = updated.assigned_to_name && updated.rotate ? ` · ${updated.assigned_to_name} ist dran` : '';
      this.saved.emit({ message: `„${task.title}“ erledigt · wieder fällig ${next}${who}.`, actionLabel: 'Rückgängig', action: () => this.undo(updated) });
    }
  }

  // ---------- Formular (TaskForm) ----------

  protected openNew(): void {
    this.taskForm().openNew();
  }

  protected openEdit(task: TaskDto): void {
    this.taskForm().openEdit(task);
  }

  protected onFormChanged(change: TaskFormChange): void {
    if (change.deletedId !== undefined) this.tasks.update((tasks) => (tasks ?? []).filter((t) => t.id !== change.deletedId));
    this.load();
    this.saved.emit(change.message);
  }
}

function parseIso(iso: string): Date {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d);
}
