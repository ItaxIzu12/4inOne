import { Component, DestroyRef, OnInit, computed, effect, inject, input, output, signal, untracked, viewChild } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Observable } from 'rxjs';
import { AutoLinksApi, DerivedCalendarItem } from '../../../shared/features/connections/auto-links-api.service';
import { LinkHints, connectionHints } from '../../../shared/features/connections/link-hints';
import { ProgressInfo, progressOf, projectSources } from '../shared/project-logic';
import { StateBlock } from '../../../shared/ui/data/state-block';
import { AppIcon } from '../../../shared/ui/icons/app-icon';
import { DailyFocusEntry, OrganisationApi, PersonalEvent, PersonalNote, PersonalTask, PlannerDeadline, PlannerProject } from '../data/organization-api.service';
import { DAY_END_MIN, clock, dayLine, nextUp, span } from '../shared/org-day-logic';
import {
  FOCUS_MAX, FocusRow, UpcomingItem, activeProjects, addDays, focusCandidates, focusProgress, focusRows, overviewTasks, recentNotes, upcoming,
} from '../shared/org-overview-logic';
import { eventCategory, eventsOn, localDay, longDay, noteTitle, shortDay, taskDue } from '../shared/organization-logic';
import { PlannerProgress } from '../shared/ui/planner-progress';
import { PlannerQuickCreate, QuickCreateKind, QuickCreateSubmit } from '../shared/ui/planner-quick-create';
import { PlannerTaskRow } from '../shared/ui/planner-task-row';

type LoadState = 'loading' | 'ready' | 'error';
/** Wohin „Alle …“ führt (Reiter der Organisation). */
export type OverviewTarget = 'calendar' | 'tasks' | 'notes' | 'projects';

/** So viele Aufgaben zeigt die Übersicht höchstens; der Rest steht unter „Alle Aufgaben“. */
const TASKS_SHOWN = 7;
/** Wie oft „jetzt“ neu gesetzt wird (Markierung „jetzt“, vergangene Termine, Datumswechsel um Mitternacht). */
const TICK_MS = 30_000;

/**
 * Organisation › Übersicht – die persönliche Tageszentrale (Planner Phase 04, 09.12.2026; entwickelt aus „Heute“).
 *
 * Primär: Tagesagenda (Termine des Tages chronologisch, ganztägige oben, „jetzt“/vergangen, Herkunft verknüpfter
 * Einträge) und Tagesfokus (bis zu drei bewusst gewählte Aufgaben, DailyFocus-API). Danach die Aufgaben (überfällig ·
 * heute · wichtig ohne Datum) und nachgeordnet „Demnächst“ (Fristen und Einträge aus Finanzen, Haushalt, Reisen),
 * zuletzt bearbeitete Notizen und aktive Projekte und Ziele – jeweils nur eine Auswahl mit Weg in den Reiter.
 *
 * Termine, Aufgaben und Notizen bekommt die Komponente von der Seite (dieselben Listen wie in den Reitern); Fokus,
 * Projekte und die Einträge der nächsten Tage lädt sie selbst. Formulare (Termin, Aufgabe, Notiz) bleiben auf der Seite
 * (`compose`); Schnell anlegen speichert direkt über dieselben Services.
 */
@Component({
  selector: 'app-org-today',
  standalone: true,
  imports: [AppIcon, LinkHints, StateBlock, PlannerProgress, PlannerQuickCreate, PlannerTaskRow],
  templateUrl: './org-today.html',
  styleUrls: ['../shared/org-common.scss', './org-today.scss'],
})
export class OrgToday implements OnInit {
  private readonly api = inject(OrganisationApi);
  private readonly autoLinks = inject(AutoLinksApi);
  private readonly destroy = inject(DestroyRef);

  readonly events = input<PersonalEvent[]>([]);
  readonly tasks = input<PersonalTask[]>([]);
  readonly notes = input<PersonalNote[]>([]);
  /** Termine des Tages werden geladen. */
  readonly loading = input(false);
  /** Aufgaben und Notizen werden geladen (erster Abruf der Seite). */
  readonly listsLoading = input(false);
  readonly busy = input(false);
  /** Neues Konto mit Startleitfaden darüber: ohne Tageskopf („11 Std. ohne Termin“ wirkt für Neue wie ein Fehler). */
  readonly intro = input(false);

  readonly openEvent = output<PersonalEvent>();
  readonly openDerived = output<DerivedCalendarItem>();
  readonly addEvent = output<string>();
  readonly openTask = output<PersonalTask>();
  readonly toggleTask = output<PersonalTask>();
  readonly openNote = output<PersonalNote>();
  readonly showAll = output<OverviewTarget>();
  /** Planner Phase 08: Projekt/Ziel im Reiter öffnen. */
  readonly openProject = output<number>();
  /** Formular der Seite öffnen, Titel schon eingetragen (Termin immer, Aufgabe/Notiz über „Mit Details anlegen“). */
  readonly compose = output<QuickCreateSubmit>();
  /** Etwas wurde direkt angelegt – die Seite lädt die Liste neu. */
  readonly changed = output<'tasks' | 'notes'>();
  /** Der Kalendertag hat gewechselt (Mitternacht, Gerät aus dem Ruhezustand) – die Seite lädt die Termine neu. */
  readonly dayChanged = output<string>();

  // ---------- Zeit ----------
  protected readonly now = signal(new Date());
  protected readonly today = computed(() => localDay(this.now()));
  /** Neue Navigation (org-leaf.ts): im Kalenderblatt gewählter Tag; null = heute. In der bisherigen Ansicht immer heute. */
  protected readonly picked = signal<string | null>(null);
  protected readonly shown = computed(() => this.picked() ?? this.today());
  protected readonly todayLong = computed(() => longDay(this.today()).replace(/ \d{4}$/, ''));

  constructor() {
    const timer = setInterval(() => this.tick(), TICK_MS);
    const wake = () => document.visibilityState === 'visible' && this.tick();
    document.addEventListener('visibilitychange', wake);
    this.destroy.onDestroy(() => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', wake);
    });
    // Neuer Tag: Fokus und „Demnächst“ gehören zum Datum – neu laden, der Seite Bescheid geben.
    let shownDay = this.today();
    effect(() => {
      const day = this.today();
      if (day === shownDay) return;
      shownDay = day;
      untracked(() => {
        this.picking.set(false);
        this.loadFocus();
        this.loadUpcoming();
        this.dayChanged.emit(day);
      });
    });
  }

  ngOnInit(): void {
    this.loadFocus();
    this.loadProjects();
    this.loadUpcoming();
  }

  /** Öffentlich für Tests und für die Seite: „jetzt“ neu setzen. */
  tick(at: Date = new Date()): void {
    this.now.set(at);
  }

  // ---------- Tagesagenda ----------
  /** Nur die Termine dieses Tages – beim Wechsel aus dem Kalender liegen kurz noch die des ganzen Monats vor. */
  protected readonly dayEvents = computed(() => eventsOn(this.events(), this.shown()));
  protected readonly line = computed(() => dayLine(this.dayEvents(), this.shown(), this.now()));
  protected readonly next = computed(() => nextUp(this.dayEvents(), this.now()));
  /** Wohin Termine und Aufgaben gehören („✈ Berlin Wochenende“) – ein Abruf je Art, nur für echte (eigene) Einträge. */
  protected readonly eventLinks = connectionHints('CALENDAR_EVENT', () => this.dayEvents().filter((e) => e.id > 0).map((e) => e.id));
  protected readonly eventCount = computed(() => this.dayEvents().length);
  /** Der Tag ist (für freie Zeit) vorbei: nach 22:00. */
  protected readonly dayOver = computed(() => this.now().getHours() * 60 + this.now().getMinutes() >= DAY_END_MIN);

  // ---------- Tagesfokus ----------
  protected readonly focus = signal<DailyFocusEntry[]>([]);
  protected readonly focusState = signal<LoadState>('loading');
  protected readonly focusNotice = signal('');
  protected readonly focusBusy = signal(false);
  protected readonly picking = signal(false);
  protected readonly focusMax = FOCUS_MAX;
  protected readonly focusList = computed(() => focusRows(this.focus(), this.tasks()));
  protected readonly focusIds = computed(() => new Set(this.focus().map((f) => f.task.id)));
  /** Aufgaben, die schon an anderer Stelle der Übersicht stehen und in der Liste nicht noch einmal erscheinen. */
  protected placedIds(): ReadonlySet<number> {
    return this.focusIds();
  }
  protected readonly progress = computed(() => focusProgress(this.focusList()));
  protected readonly candidates = computed(() => focusCandidates(this.tasks(), this.focusIds(), this.today()));
  protected readonly canAddFocus = computed(() => this.focus().length < FOCUS_MAX);

  loadFocus(): void {
    const day = this.today();
    this.focusState.set('loading');
    this.api.focus(day).pipe(takeUntilDestroyed(this.destroy)).subscribe({
      next: (entries) => {
        if (day !== this.today()) return;
        this.focus.set(entries);
        this.focusState.set('ready');
      },
      error: () => this.focusState.set('error'),
    });
  }

  protected addFocus(task: PersonalTask): void {
    if (this.focusBusy() || !this.canAddFocus()) return;
    this.focusBusy.set(true);
    this.focusNotice.set('');
    this.api.addFocus(this.today(), task.id).pipe(takeUntilDestroyed(this.destroy)).subscribe({
      next: (entry) => {
        this.focusBusy.set(false);
        this.focus.update((list) => [...list, entry]);
        if (this.focus().length >= FOCUS_MAX) this.picking.set(false);
      },
      error: (err) => {
        this.focusBusy.set(false);
        this.focusNotice.set(firstMessage(err, 'Die Aufgabe konnte nicht in den Tagesfokus.'));
      },
    });
  }

  protected removeFocus(row: FocusRow): void {
    if (this.focusBusy()) return;
    this.focusBusy.set(true);
    this.focusNotice.set('');
    this.api.removeFocus(row.entry.id).pipe(takeUntilDestroyed(this.destroy)).subscribe({
      next: () => {
        this.focusBusy.set(false);
        this.focus.update((list) => list.filter((f) => f.id !== row.entry.id));
      },
      error: () => {
        this.focusBusy.set(false);
        this.focusNotice.set('Die Aufgabe konnte nicht aus dem Tagesfokus genommen werden.');
      },
    });
  }

  /** Status im Fokus ändern: über die Seite (dieselbe Aufgabe, dieselbe Speicherung wie im Reiter Aufgaben). */
  protected toggleFocus(row: FocusRow): void {
    if (row.full && !this.busy()) this.toggleTask.emit(row.full);
  }

  // ---------- Aufgaben ----------
  protected readonly taskGroups = computed(() => overviewTasks(this.tasks(), this.today(), this.placedIds()));
  /** Höchstens TASKS_SHOWN Zeilen über alle Gruppen, Überfälliges zuerst. */
  protected readonly shownTasks = computed(() => {
    const g = this.taskGroups();
    let left = TASKS_SHOWN;
    const take = (list: PersonalTask[]) => {
      const part = list.slice(0, Math.max(0, left));
      left -= part.length;
      return part;
    };
    return { overdue: take(g.overdue), today: take(g.today), undated: take(g.undated) };
  });
  protected readonly taskTotal = computed(() => {
    const g = this.taskGroups();
    return g.overdue.length + g.today.length + g.undated.length;
  });
  protected readonly moreTasks = computed(() => Math.max(0, this.taskTotal() - TASKS_SHOWN));
  protected readonly lateCount = computed(() => this.taskGroups().overdue.length);
  private readonly hintTaskIds = computed(() => {
    const s = this.shownTasks();
    return [...s.overdue, ...s.today, ...s.undated, ...this.focusList().map((r) => r.task as PersonalTask)].map((t) => t.id);
  });
  protected readonly taskLinks = connectionHints('TASK', () => this.hintTaskIds());

  /** Gerade abgehakt: Haken und Durchstreichen kurz zeigen, dann erst speichern (die Zeile verschwindet danach). */
  protected readonly justDone = signal<number | null>(null);
  protected tickTask(task: PersonalTask): void {
    if (this.justDone() !== null || this.busy()) return;
    this.justDone.set(task.id);
    const calm = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    setTimeout(() => {
      this.toggleTask.emit(task);
      this.justDone.set(null);
    }, calm ? 0 : 480);
  }

  protected readonly title = computed(() => {
    const e = this.eventCount();
    const t = this.taskGroups().today.length + this.focusList().filter((r) => r.task.status !== 'DONE' && r.task.due_date === this.today()).length;
    if (!e && !t) return 'Heute ist nichts geplant';
    const parts = [];
    if (e) parts.push(e === 1 ? '1 Termin' : `${e} Termine`);
    if (t) parts.push(t === 1 ? '1 Aufgabe' : `${t} Aufgaben`);
    return parts.join(' · ');
  });

  // ---------- Demnächst, Notizen, Projekte ----------
  protected readonly projects = signal<PlannerProject[]>([]);
  protected readonly projectsState = signal<LoadState>('loading');
  protected readonly derived = signal<DerivedCalendarItem[]>([]);
  protected readonly derivedState = signal<LoadState>('loading');
  /** Planner Phase 09: Zieldaten und offene Meilensteine der nächsten 30 Tage (berechnet vom Server). */
  protected readonly deadlines = signal<PlannerDeadline[]>([]);
  protected readonly deadlinesState = signal<LoadState>('loading');

  loadProjects(): void {
    this.projectsState.set('loading');
    this.api.projects().pipe(takeUntilDestroyed(this.destroy)).subscribe({
      next: (list) => {
        this.projects.set(list);
        this.projectsState.set('ready');
      },
      error: () => this.projectsState.set('error'),
    });
  }

  loadUpcoming(): void {
    this.loadDeadlines();
    this.loadDerived();
  }

  private loadDeadlines(): void {
    const day = this.today();
    this.deadlinesState.set('loading');
    this.api.deadlines({ start: addDays(day, 1), end: addDays(day, 30) }).pipe(takeUntilDestroyed(this.destroy)).subscribe({
      next: (rows) => {
        if (day !== this.today()) return;
        this.deadlines.set(rows);
        this.deadlinesState.set('ready');
      },
      error: () => this.deadlinesState.set('error'),
    });
  }

  private loadDerived(): void {
    const day = this.today();
    this.derivedState.set('loading');
    this.autoLinks.calendar(addDays(day, 1), addDays(day, 14)).pipe(takeUntilDestroyed(this.destroy)).subscribe({
      next: (items) => {
        if (day !== this.today()) return;
        this.derived.set(items);
        this.derivedState.set('ready');
      },
      error: () => this.derivedState.set('error'),
    });
  }

  protected readonly upcomingItems = computed(() => upcoming(this.tasks(), this.deadlines(), this.derived(), this.today()));
  /** „Demnächst“ ist erst vollständig, wenn Fristen der Projekte und verbundene Einträge da sind. */
  protected readonly upcomingState = computed<LoadState>(() =>
    this.derivedState() === 'error' || this.deadlinesState() === 'error' ? 'error' : this.derivedState() === 'loading' || this.deadlinesState() === 'loading' || this.listsLoading() ? 'loading' : 'ready',
  );
  protected readonly recent = computed(() => recentNotes(this.notes()));
  protected readonly active = computed(() => activeProjects(this.projects()));
  /** Planner Phase 09: verknüpfte Reise/Sparziel der gezeigten Projekte (Quellen aus anderen Bereichen). */
  private readonly projectLinks = connectionHints('PROJECT', () => this.active().map((p) => p.id));
  protected projectSources(id: number) {
    return projectSources(this.projectLinks()[id]);
  }
  protected readonly activeTotal = computed(() => this.projects().filter((p) => p.status === 'ACTIVE' && !p.archived_at).length);

  protected retryUpcoming(): void {
    if (this.deadlinesState() === 'error') this.loadDeadlines();
    if (this.derivedState() === 'error') this.loadDerived();
  }

  protected openUpcoming(item: UpcomingItem): void {
    if (item.task) this.openTask.emit(item.task);
    else if (item.derived) this.openDerived.emit(item.derived);
    else if (item.deadline) this.openProject.emit(item.deadline.project_id);
    else this.showAll.emit('projects');
  }

  // ---------- Schnell anlegen ----------
  private readonly quickCreate = viewChild(PlannerQuickCreate);
  protected readonly quickKinds: readonly QuickCreateKind[] = ['task', 'event', 'note', 'project', 'goal'];
  /** Seit Phase 08 auch Projekt und Ziel mit Dialog („Mit Details anlegen“). */
  protected readonly detailKinds: readonly QuickCreateKind[] = ['task', 'event', 'note', 'project', 'goal'];
  protected readonly quickBusy = signal(false);
  protected readonly quickError = signal('');
  /** Sichtbare Bestätigung mit Weg zum neuen Eintrag (Projekte stehen nicht immer unter den ersten drei). */
  protected readonly quickDone = signal<{ text: string; target: OverviewTarget } | null>(null);

  protected quick(q: QuickCreateSubmit): void {
    if (this.quickBusy()) return;
    if (q.kind === 'event') {
      // Ein Termin braucht Tag und Uhrzeit – also gleich das Formular, der Titel steht schon drin.
      this.compose.emit(q);
      this.quickCreate()?.clear();
      return;
    }
    const request: Observable<unknown> =
      q.kind === 'task'
        ? this.api.saveTask({ title: q.title, due_date: this.today(), priority: 'MEDIUM', status: 'OPEN' })
        : q.kind === 'note'
          ? this.api.saveNote({ title: q.title, body: '', pinned: false })
          : this.api.createProject({ kind: q.kind === 'goal' ? 'GOAL' : 'PROJECT', title: q.title });
    this.quickBusy.set(true);
    this.quickError.set('');
    this.quickDone.set(null);
    request.pipe(takeUntilDestroyed(this.destroy)).subscribe({
      next: (saved) => {
        this.quickBusy.set(false);
        if (q.kind === 'task') this.changed.emit('tasks');
        else if (q.kind === 'note') this.changed.emit('notes');
        else this.projects.update((list) => [...list, saved as PlannerProject]);
        const label: Record<QuickCreateKind, string> = { task: 'Aufgabe', event: 'Termin', note: 'Notiz', project: 'Projekt', goal: 'Ziel' };
        const target: OverviewTarget = q.kind === 'task' ? 'tasks' : q.kind === 'note' ? 'notes' : 'projects';
        this.quickDone.set({ text: `${label[q.kind]} „${q.title}“ angelegt${q.kind === 'task' ? ' – heute fällig' : ''}.`, target });
        this.quickCreate()?.done();
      },
      error: (err) => {
        this.quickBusy.set(false);
        this.quickError.set(firstMessage(err, 'Das hat nicht geklappt. Bitte versuch es noch einmal.'));
      },
    });
  }

  protected details(q: QuickCreateSubmit): void {
    this.compose.emit(q);
    this.quickCreate()?.clear();
  }

  // ---------- Darstellung ----------
  protected readonly clock = clock;
  protected readonly span = span;
  protected readonly category = eventCategory;
  protected readonly noteTitle = noteTitle;
  protected readonly shortDay = shortDay;
  protected eventEnd(e: PersonalEvent): string {
    return e.ends_at ? clock(new Date(e.ends_at).getHours() * 60 + new Date(e.ends_at).getMinutes()) : '';
  }
  protected due(task: Pick<PersonalTask, 'due_date' | 'due_time' | 'status'>): string {
    return task.due_date ? taskDue(task as PersonalTask, this.now()).text : '';
  }
  protected late(task: Pick<PersonalTask, 'due_date' | 'status'>): boolean {
    return task.status !== 'DONE' && !!task.due_date && task.due_date < this.today();
  }
  protected relative(day: string): string {
    const diff = Math.round((new Date(`${day}T00:00`).getTime() - new Date(`${this.today()}T00:00`).getTime()) / 86_400_000);
    if (diff === 1) return 'morgen';
    if (diff === 2) return 'übermorgen';
    return `in ${diff} Tagen`;
  }
  protected edited(note: PersonalNote): string {
    const day = localDay(new Date(note.updated_at));
    if (day === this.today()) return 'heute';
    if (day === addDays(this.today(), -1)) return 'gestern';
    return shortDay(day);
  }
  /** Fortschritt nach der Art des Vorhabens (Planner Phase 08, Ausbau) – dieselbe Regel wie Liste und Detail. */
  protected projectProgress(p: PlannerProject): ProgressInfo {
    return progressOf(p);
  }
}

/** Erste Meldung aus einer DRF-Fehlerantwort ({feld: ['…']} oder {detail: '…'}), sonst der Ersatztext. */
function firstMessage(err: unknown, fallback: string): string {
  const body = (err as { error?: unknown })?.error;
  if (body && typeof body === 'object') {
    for (const value of Object.values(body as Record<string, unknown>)) {
      if (typeof value === 'string' && value) return value;
      if (Array.isArray(value) && typeof value[0] === 'string') return value[0];
    }
  }
  return fallback;
}
