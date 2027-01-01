import { QuickAdd, QuickAddDraft, onCaptured } from '../../shared/features/navigation/quick-add';
import { OrgHouseholdTasks } from './tasks/org-household-tasks';
import { AreaTabs } from '../../shared/ui/data/area-tabs';
import { AutoLinksApi, DerivedCalendarItem } from '../../shared/features/connections/auto-links-api.service';
import { linkFor } from '../../shared/features/connections/connections-section';
import { DEMO_MODE } from '../../core/demo-context';
import { PlaceInput } from '../../shared/ui/form/place-input';
import { ErrorNoticeDirective } from '../../shared/ui/error-notice/error-notice';
import { MobileAction } from '../../shared/ui/mobile-action/mobile-action';
import { HttpErrorResponse } from '@angular/common/http';
import { Component, DestroyRef, computed, effect, inject, signal, untracked, viewChild } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, ParamMap, Router } from '@angular/router';
import { Observable, forkJoin, map, of, skip, switchMap } from 'rxjs';
import { ORGANIZATION_SUBPAGES, type OrgTab } from './shared/organization-subpages';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { AppShell } from '../../layout/app-shell';
import { AppIcon, IconName } from '../../shared/ui/icons/app-icon';
import { ConnectionsSection } from '../../shared/features/connections/connections-section';
import { AppDatePicker } from '../../shared/ui/form/date-picker';
import { Field } from '../../shared/ui/form/field';
import { AppSelect, SelectOption } from '../../shared/ui/form/select';
import { AppTimePicker } from '../../shared/ui/form/time-picker';
import { ModalForm } from '../../shared/ui/form/modal-form';
import { ScopeNote } from '../../shared/ui/scope-note/scope-note';
import { CalendarShares, DayRange, EventInput, EventReminder, OrganisationApi, PersonalEvent, PersonalNote, PersonalTask, PlannerProject, PlannerTag, Repeat, SeriesScope, SharedCalendar, TaskInput, TaskList, TaskTimeBlock } from './data/organization-api.service';
import { AuthService } from '../../core/auth/auth.service';
import { CalendarFilters, NO_FILTERS, RecurrenceDraft, WeekStart, browserTimezone, defaultDraft, describeRule, draftError, draftToRule, overlapping, ruleToDraft, timezoneOptions } from './shared/calendar-logic';
import { seriesScopeTexts, EventTimes, eventTimes, formTimes, isTimesError, reminderDiff, seriesTimes } from './shared/event-form-logic';
import { isoToZoned } from './shared/calendar-logic';
import { OrgRecurrenceEditor } from './calendar/org-recurrence-editor';
import { OrgReminderPicker, ReminderChannel } from './calendar/org-reminder-picker';
import type { EventMove } from './calendar/org-time-grid';
import { EVENT_CATEGORIES, eventsOn, localDay } from './shared/organization-logic';
import { ESTIMATE_OPTIONS, TASK_CATEGORY_OPTIONS, statusChoices } from './shared/task-logic';
import { OrgTaskDetails } from './tasks/org-task-details';
import { derivedLabel } from './shared/org-overview-logic';
import { CalendarView, OrgCalendar } from './calendar/org-calendar';
import { CalendarFilter, OrgCalendars } from './calendar/org-calendars';
import { OrgDaySheet } from './calendar/org-day-sheet';
import { OrgSourceSheet } from './calendar/org-source-sheet';
import { OrgTasks } from './tasks/org-tasks';
import type { NoteRequest, NotesChanged } from './notes/org-notes';
// Planner Phase 10: der Notizbereich (mit dem TipTap-Editor) lädt erst, wenn der Reiter offen ist (@defer im Template)
import { OrgNotes } from './notes/org-notes';
import { escapeMarkdown } from './shared/note-format';
import { addDays } from './shared/org-overview-logic';
import { UnsavedChanges } from '../../shared/ui/form/unsaved-changes';
import { deadlineEvent } from './shared/project-logic';
import { OrgProjects, ProjectRequest } from './projects/org-projects';
import { OrgImportDialog } from './calendar/org-import-dialog';
import { OrgSubscriptions } from './calendar/org-subscriptions';
import { NgTemplateOutlet } from '@angular/common';
import { NavigationV3 } from '../../shared/features/navigation/navigation-v3';
import { OrgLeaf } from './today/org-leaf';
import { OrgToday, OverviewTarget } from './today/org-today';
import type { QuickCreateSubmit } from './shared/ui/planner-quick-create';
import { GuideService } from '../../core/onboarding/guide.service';
import { GuideStep, StartGuide } from '../../shared/features/start-guide/start-guide';
import { Feedback, SaveFeedback, feedbackAction, feedbackText } from '../../shared/ui/save-feedback/save-feedback';
import type { TasksChanged } from './tasks/org-tasks';

export { localDay } from './shared/organization-logic';

const hhmm = (iso: string) => {
  const d = new Date(iso);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};

export type { OrgTab };
// Organisation (31.10.2026): „Heute“ zuerst — der Tag als eine Linie aus Terminen, Aufgaben und freier Zeit.
// Planner Phase 03 (09.12.2026): fünf Unterseiten – „Heute“ heißt „Übersicht“ (Schlüssel bleibt `today`, alte Links
// ?tab= gelten weiter), neu „Projekte & Ziele“ (?tab=projects).
const TABS = ORGANIZATION_SUBPAGES;
const TAB_KEYS = TABS.map((t) => t.key);
const HEAD_ACTIONS: Record<OrgTab, string> = {
  today: 'Termin hinzufügen',
  calendar: 'Termin hinzufügen',
  tasks: 'Aufgabe hinzufügen',
  notes: 'Notiz erstellen',
  projects: 'Projekt anlegen',
};
const REPEAT_OPTIONS: SelectOption[] = [
  { value: '', label: 'Einmalig' },
  { value: 'daily', label: 'Täglich' },
  { value: 'weekly', label: 'Wöchentlich' },
  { value: 'monthly', label: 'Monatlich' },
  { value: 'yearly', label: 'Jährlich' },
];
/** Termine (Planner Phase 05): zusätzlich eine eigene Regel – Aufgaben behalten die einfachen Rhythmen. */
const EVENT_REPEAT_OPTIONS: SelectOption[] = [...REPEAT_OPTIONS, { value: 'custom', label: 'Eigene …' }];
const SCOPE_OPTIONS: { value: SeriesScope; label: string }[] = [
  { value: 'one', label: 'Nur dieser Termin' },
  { value: 'following', label: 'Dieser und alle folgenden' },
  { value: 'all', label: 'Alle Termine der Serie' },
];

/** Erste Fehlermeldung eines Felds aus einer 400-Antwort (DRF liefert sie pro Feld). */
function apiFieldError(error: unknown, field: string): string {
  if (!(error instanceof HttpErrorResponse) && !(error as { status?: number })?.status) return '';
  const body = (error as { error?: Record<string, unknown> }).error;
  const value = body?.[field];
  return Array.isArray(value) && typeof value[0] === 'string' ? value[0] : '';
}

/**
 * Organisation: Kalender · Aufgaben · Notizen — privat, nur für die eigene
 * Person (der Server filtert nach Eigentümer). Diese Komponente ist die
 * Seitenhülle: Kopf, Reiter, Laden und die gemeinsamen Formulare. Der
 * Kalender lädt nur seinen sichtbaren Zeitraum; nach Änderungen wird gezielt
 * der betroffene Teil neu geladen, nie die ganze Seite. Fehler stehen direkt
 * am Feld; nur ein fehlgeschlagenes Speichern erscheint oben.
 */
@Component({
  selector: 'app-organisation',
  standalone: true,
  imports: [AreaTabs, 
    MobileAction, ErrorNoticeDirective, AppShell, AppIcon, ConnectionsSection, Field, ModalForm, ReactiveFormsModule,
    AppSelect, AppDatePicker, AppTimePicker, OrgCalendar, OrgRecurrenceEditor, OrgReminderPicker, OrgCalendars, OrgDaySheet, OrgSourceSheet, PlaceInput, OrgHouseholdTasks, OrgTasks, OrgTaskDetails, OrgNotes, OrgProjects, OrgToday, OrgLeaf, NgTemplateOutlet, ScopeNote, OrgImportDialog, OrgSubscriptions, SaveFeedback, StartGuide,
  ],
  templateUrl: './organization.html',
  styleUrl: './organization.scss',
})
export class Organisation {
  private api = inject(OrganisationApi);
  private destroy = inject(DestroyRef);
  private fb = inject(FormBuilder);
  private route = inject(ActivatedRoute);
  private readonly quickAdd = inject(QuickAdd);
  private readonly unsaved = inject(UnsavedChanges);
  private router = inject(Router);
  private auth = inject(AuthService);
  private loaded = false;
  readonly tabs = TABS;
  readonly tab = signal<OrgTab>('today');
  /** Planner Phase 08: im geöffneten Projekt kein „Projekt anlegen“ – dort zählen Zurück und Abschließen. */
  readonly projectDetailOpen = signal(false);
  readonly headAction = computed(() => (this.tab() === 'projects' && this.projectDetailOpen() ? '' : HEAD_ACTIONS[this.tab()]));

  /** Neue Navigation (D42): Kalenderblatt, ruhige Formulare und Aufgabenliste. Aus = alles wie bisher. */
  protected readonly navigationV3 = inject(NavigationV3).enabled;
  /** Kopfknopf: auf dem Kalenderblatt steht „Termin hinzufügen“ schon in der Karte. */
  protected readonly headButton = computed(() => (this.navigationV3() && this.tab() === 'today' ? '' : this.headAction()));
  /** Schwebender Knopf am Handy: in der neuen Aufgabenliste steht an derselben Stelle das Eingabefeld. */
  protected readonly floatButton = computed(() => (this.navigationV3() && this.tab() === 'tasks' ? '' : this.headButton()));

  // ---------- Daten ----------
  readonly events = signal<PersonalEvent[]>([]);
  /** Kalender-Import (ICS) geöffnet, und die kurze Bestätigung danach. */
  readonly importOpen = signal(false);
  readonly notice = signal('');
  readonly noticeStamp = signal(0);
  /** Planner Phase 06: Aktion der aktuellen Meldung („Rückgängig“, „Öffnen“). */
  readonly noticeAction = signal<ReturnType<typeof feedbackAction>>(null);
  showFeedback(feedback: Feedback) {
    this.noticeAction.set(feedbackAction(feedback));
    this.notice.set(feedbackText(feedback));
    this.noticeStamp.update((n) => n + 1);
  }
  runNoticeAction() {
    const action = this.noticeAction();
    this.dismissNotice();
    action?.action();
  }
  dismissNotice() {
    this.noticeAction.set(null);
    this.notice.set('');
  }
  /** Aufgaben-Reiter hat Aufgaben geändert/gelöscht: Liste ohne Neuladen nachführen (archivierte fallen heraus). */
  tasksChanged(change: TasksChanged) {
    const byId = new Map(change.tasks.map((t) => [t.id, t]));
    this.tasks.update((list) => {
      const kept = list.filter((t) => !change.deleted.includes(t.id)).map((t) => byId.get(t.id) ?? t).filter((t) => !t.archived_at);
      const added = change.tasks.filter((t) => !t.archived_at && !list.some((x) => x.id === t.id));
      return [...kept, ...added];
    });
    // Unteraufgaben-Zähler der Eltern stimmen erst nach dem Laden wieder
    if (change.tasks.some((t) => t.parent_id) || change.deleted.length) this.reloadTasks();
  }
  readonly tasks = signal<PersonalTask[]>([]);
  readonly notes = signal<PersonalNote[]>([]);
  readonly loading = signal(true);
  readonly eventsLoading = signal(true);
  readonly error = signal('');
  readonly eventsError = signal('');
  private range: DayRange | null = null;
  /** Zeitraum, dessen Termine schon da sind (Kalenderblatt: Blättern ohne „keine Termine“ während des Ladens). */
  protected readonly eventsRange = signal<DayRange | null>(null);

  // ---------- Kalender ----------
  readonly selectedDay = signal(localDay(new Date()));
  // Handy: die Tagesagenda mit Wochenstreifen ist die Startansicht (Planner Phase 05), am Rechner der Monat.
  readonly calendarView = signal<CalendarView>(
    typeof matchMedia === 'function' && matchMedia('(max-width: 760px)').matches ? 'day' : 'month',
  );
  /** Erster Wochentag aus dem Profil (1 = Montag, 6 = Samstag, 7 = Sonntag). */
  readonly weekStart = computed<WeekStart>(() => this.auth.currentUser()?.week_start ?? 1);
  /** Filter nach Kategorie und Herkunft (nur im Kalender, nicht in der Übersicht). */
  readonly calendarFilters = signal<CalendarFilters>(NO_FILTERS);

  // ---------- Gemeinsame Kalender (31.10.2026) ----------
  readonly calendars = signal<SharedCalendar[]>([]);
  readonly calendarFilter = signal<CalendarFilter>('all');
  /** Kalenderfreigaben wie Outlook: für wen meiner freigegeben ist, wer seinen für mich freigegeben hat. */
  readonly shares = signal<CalendarShares | null>(null);
  /** Kalender-Ansicht nach Filter: alle, nur meine, ein gemeinsamer Kalender oder der Kalender einer Person. */
  /** Connection Engine V2: abgeleitete Einträge (Kündigungsfrist, Wartung, Reise, Sparziel) — nur lesbar. */
  private readonly autoLinks = inject(AutoLinksApi);
  private readonly demo = inject(DEMO_MODE);
  // Startleitfaden (21.11.2026): Schritte aus echten Daten (GuideService), nie in der Demo; neu geladen, sobald sich
  // die Zahl der Termine, Aufgaben oder Notizen ändert — so hakt sich ein Schritt direkt nach dem Speichern ab
  protected readonly guide = inject(GuideService);
  protected readonly showGuide = computed(() => !this.demo && this.guide.shows('organisation'));
  protected readonly guideSteps = computed<GuideStep[]>(() => {
    const o = this.guide.status()?.areas.organisation;
    return [
      { key: 'event', title: 'Ersten Termin eintragen', hint: 'Arzt, Elternabend, Geburtstag – mit Erinnerung, wenn du möchtest.', done: !!o?.event },
      { key: 'task', title: 'Eine Aufgabe festhalten', hint: 'Mit Fälligkeit taucht sie hier unter „Heute“ auf.', done: !!o?.task },
      { key: 'note', title: 'Eine Notiz anlegen', hint: 'Für Ideen, Listen und alles, was du nicht vergessen willst.', done: !!o?.note, optional: true },
    ];
  });
  private readonly guideCounts = effect(() => {
    const counts = [this.events().length, this.tasks().length, this.notes().length];
    if (!this.demo && counts) untracked(() => this.guide.load());
  });
  guidePick(key: string) {
    if (key === 'note') this.openNote();
    else if (key === 'event') this.open('event');
    else {
      // „Mit Fälligkeit taucht sie hier unter ‚Heute‘ auf“ — aus dem Leitfaden heraus also gleich mit heute
      this.open('task');
      this.form.patchValue({ due_date: localDay(new Date()) });
    }
  }
  readonly derivedEvents = signal<PersonalEvent[]>([]);
  /** Planner Phase 09: im eigenen Kalender ausgeblendete Einträge aus Bereichen (Filter › Ausgeblendet). */
  readonly hiddenDerived = signal<DerivedCalendarItem[]>([]);
  /** Planner Phase 09: Herkunftsdialog eines verknüpften Eintrags (null = zu). */
  readonly sourceEvent = signal<PersonalEvent | null>(null);
  readonly sourceBusy = signal(false);
  /** O3: Termine aus abonnierten Kalendern – nur lesbar, gehören zu „Alle“ und „Nur meine“. */
  readonly subscribedEvents = signal<PersonalEvent[]>([]);
  /** Planner Phase 06: Zeitblöcke von Aufgaben im geladenen Zeitraum, als eigene Kalendereinträge. */
  readonly blockEvents = signal<PersonalEvent[]>([]);
  /** Planner Phase 09: Fristen aus Projekte & Ziele (Zieldaten, offene Meilensteine) – berechnet, nur lesbar. */
  readonly deadlineEvents = signal<PersonalEvent[]>([]);
  readonly subscriptionsOpen = signal(false);
  readonly visibleEvents = computed(() => {
    const filter = this.calendarFilter();
    const own = this.events();
    // Abgeleitetes gehört zu „Alle“ und „Nur meine“ (es stammt aus meinen Verbindungen), nicht zu fremden Kalendern
    const list = filter === 'all' || filter === 'mine' ? [...own, ...this.blockEvents(), ...this.deadlineEvents(), ...this.derivedEvents(), ...this.subscribedEvents()] : own;
    if (filter === 'all') return list;
    if (filter === 'mine') return list.filter((e) => !e.calendar && !e.shared_by);
    if (typeof filter === 'string') return list.filter((e) => !e.calendar && e.shared_by === Number(filter.slice(1)));
    return list.filter((e) => e.calendar === filter);
  });
  /** Übersicht (Planner Phase 04): alle Termine des Tages unabhängig vom Kalenderfilter – eigene, gemeinsame,
   *  abonnierte und die aus Finanzen, Haushalt und Reisen (mit Herkunft als Marke). */
  readonly overviewEvents = computed(() => [...this.events(), ...this.blockEvents(), ...this.deadlineEvents(), ...this.derivedEvents(), ...this.subscribedEvents()]);
  /** Mit wem ein eigener Termin geteilt wird (Konto-IDs; nur Personen mit Kalenderfreigabe). */
  readonly audience = signal<number[]>([]);
  readonly sharePeople = computed(() => this.shares()?.given ?? []);
  toggleAudience(userId: number) {
    this.audience.update((list) => (list.includes(userId) ? list.filter((id) => id !== userId) : [...list, userId]));
  }
  makePrivate() {
    this.form.controls.calendar.setValue('');
    this.audience.set([]);
  }
  /** Kalender, in die ich Termine eintragen darf (Besitzer:in oder „Kann bearbeiten“). */
  readonly writableCalendars = computed(() => this.calendars().filter((c) => c.role !== 'VIEWER'));
  /** Der geöffnete Termin gehört zu einem gemeinsamen Kalender und wurde von jemand anderem eingetragen. */
  private readonly editingEvent = signal<PersonalEvent | null>(null);
  readonly foreignEvent = computed(() => !!this.editingEvent()?.created_by);
  /** Nur ansehen: gemeinsamer Termin ohne Schreibrecht. */
  readonly eventReadOnly = computed(() => {
    const e = this.editingEvent();
    return this.editor() === 'event' && e && e.can_edit === false ? e : null;
  });
  /** Den Kalender eines fremden Termins ändert nur, wer ihn eingetragen hat (Server-Regel). */
  readonly calendarLocked = computed(() => !!this.editId() && this.foreignEvent());
  /** Nur bei gesperrter Auswahl (fremder Termin): warum man nicht ändern kann. Sonst kein Text unter den Chips. */
  readonly calendarHint = computed(() =>
    this.calendarLocked() ? `Eingetragen von ${this.editingEvent()?.created_by} – wer den Termin sieht, bestimmt nur diese Person.` : '',
  );
  loadCalendars() {
    this.api.calendars().pipe(takeUntilDestroyed(this.destroy)).subscribe({
      next: (list) => {
        this.calendars.set(list);
        const filter = this.calendarFilter();
        if (typeof filter === 'number' && !list.some((c) => c.id === filter)) this.calendarFilter.set('all');
      },
      error: () => this.calendars.set([]),
    });
    this.api.shares().pipe(takeUntilDestroyed(this.destroy)).subscribe({
      next: (raw) => {
        // Nur eine vollständige Antwort übernehmen — sonst so tun, als gäbe es keine Freigaben
        const shares = raw && Array.isArray(raw.given) && Array.isArray(raw.received) && Array.isArray(raw.pending) ? raw : null;
        this.shares.set(shares);
        if (!shares) return;
        const filter = this.calendarFilter();
        if (typeof filter === 'string' && filter.startsWith('p') && !shares.received.some((r) => `p${r.user_id}` === filter)) this.calendarFilter.set('all');
      },
      error: () => this.shares.set(null),
    });
  }
  calendarsChanged() {
    this.loadCalendars();
    onCaptured(['organisation'], () => {
      this.load();
      if (this.tab() === 'today') this.loadToday();
    });
    if (this.range) this.loadEvents(this.range);
  }
  /** „Samstag, 2. November · 18:30–21:00“ für die Nur-ansehen-Ansicht. */
  readOnlyWhen(e: PersonalEvent): string {
    const start = new Date(e.starts_at);
    const day = start.toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long' });
    if (e.all_day) return `${day} · ganztägig`;
    const end = e.ends_at ? `–${hhmm(e.ends_at)}` : '';
    return `${day} · ${hhmm(e.starts_at)}${end} Uhr`;
  }

  // ---------- Formular Termin/Aufgabe ----------
  readonly saving = signal(false);
  readonly formError = signal('');
  readonly editor = signal<'event' | 'task' | null>(null);
  readonly editId = signal<number | undefined>(undefined);
  readonly editingSeries = signal(false);
  readonly titleError = signal('');
  readonly dateError = signal('');
  readonly endError = signal('');
  readonly endDateError = signal('');
  readonly dueError = signal('');
  readonly timeError = signal('');
  readonly priorityOptions: SelectOption[] = [
    { value: 'LOW', label: 'Niedrig' },
    { value: 'MEDIUM', label: 'Normal' },
    { value: 'HIGH', label: 'Hoch' },
  ];
  /** Planner Phase 06: nur erlaubte Übergänge vom aktuellen Status aus (Archivieren hat einen eigenen Knopf). */
  readonly editingTask = signal<PersonalTask | null>(null);
  readonly statusOptions = computed<SelectOption[]>(() => statusChoices(this.editingTask()?.status ?? 'OPEN'));
  readonly estimateOptions: SelectOption[] = ESTIMATE_OPTIONS;
  readonly taskCategoryOptions: SelectOption[] = TASK_CATEGORY_OPTIONS;
  readonly taskLists = signal<TaskList[]>([]);
  readonly plannerProjects = signal<PlannerProject[]>([]);
  readonly plannerTags = signal<PlannerTag[]>([]);
  readonly taskTagIds = signal<number[]>([]);
  readonly newTagName = signal('');
  readonly listOptions = computed<SelectOption[]>(() => [{ value: '', label: 'Keine Liste (Inbox)' }, ...this.taskLists().map((l) => ({ value: String(l.id), label: l.name }))]);
  readonly projectOptions = computed<SelectOption[]>(() => [
    { value: '', label: 'Kein Projekt / Ziel' },
    ...this.plannerProjects()
      .filter((p) => !p.archived_at)
      .map((p) => ({ value: String(p.id), label: `${p.kind === 'GOAL' ? 'Ziel' : 'Projekt'}: ${p.title}` })),
  ]);
  private taskReminderRows: EventReminder[] = [];
  /** Lädt Listen, Projekte und Schlagwörter, sobald das Aufgaben-Formular zum ersten Mal aufgeht. */
  private loadTaskMeta() {
    forkJoin({ lists: this.api.taskLists(), projects: this.api.projects(), tags: this.api.tags() })
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: (r) => {
          this.taskLists.set(r.lists);
          this.plannerProjects.set(r.projects);
          this.plannerTags.set(r.tags);
        },
        error: () => undefined,
      });
  }
  toggleTaskTag(id: number) {
    this.taskTagIds.update((ids) => (ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]));
  }
  addTaskTag(event: Event) {
    event.preventDefault();
    const name = this.newTagName().trim().replace(/^#/, '').slice(0, 40);
    if (!name) return;
    const known = this.plannerTags().find((t) => t.name.toLocaleLowerCase('de') === name.toLocaleLowerCase('de'));
    if (known) {
      if (!this.taskTagIds().includes(known.id)) this.toggleTaskTag(known.id);
      this.newTagName.set('');
      return;
    }
    this.api.createTag(name).pipe(takeUntilDestroyed(this.destroy)).subscribe({
      next: (tag) => {
        this.plannerTags.update((tags) => [...tags, tag]);
        this.taskTagIds.update((ids) => [...ids, tag.id]);
        this.newTagName.set('');
      },
      error: () => this.formError.set('Das Schlagwort konnte nicht angelegt werden.'),
    });
  }
  /** Aufgabe aus dem Formular archivieren (mit Rückgängig). */
  archiveEditing() {
    const id = this.editId();
    if (!id || this.saving()) return;
    this.saving.set(true);
    this.api.archiveTask(id).pipe(takeUntilDestroyed(this.destroy)).subscribe({
      next: (task) => {
        this.saving.set(false);
        this.editorClosed();
        this.reloadTasks();
        this.showFeedback({
          message: `„${task.title}“ archiviert.`,
          actionLabel: 'Rückgängig',
          action: () => this.api.restoreTask(id).pipe(takeUntilDestroyed(this.destroy)).subscribe({ next: () => this.reloadTasks() }),
        });
      },
      error: () => {
        this.saving.set(false);
        this.formError.set('Die Aufgabe konnte nicht archiviert werden.');
      },
    });
  }
  private syncTaskReminders(taskId: number): Observable<unknown> {
    if (this.reminderChannel() === null) return of(null);
    const { add, remove } = reminderDiff(this.taskReminderRows, this.reminderMinutes());
    return forkJoin([of(null), ...add.map((m) => this.api.addTaskReminder(taskId, m)), ...remove.filter((r) => r > 0).map((r) => this.api.deleteReminder(r))]);
  }
  readonly repeatOptions = REPEAT_OPTIONS;
  readonly categoryOptions: SelectOption[] = EVENT_CATEGORIES.map((c) => ({ value: c.value, label: c.label }));
  readonly form = this.fb.nonNullable.group({
    title: ['', [Validators.required, Validators.maxLength(120)]],
    description: ['', Validators.maxLength(5000)],
    date: [''],
    all_day: [false],
    start_time: [''],
    end_date: [''],
    end_time: [''],
    recurrence: [''],
    location: ['', Validators.maxLength(240)],
    category: ['sonstiges'],
    due_date: [''],
    due_time: [''],
    priority: ['MEDIUM'],
    status: ['OPEN'],
    project: ['', Validators.maxLength(60)],
    /** Planner Phase 06: Liste, Projekt/Ziel (IDs als Text, '' = keins), Kategorie und Schätzung in Minuten. */
    list_id: [''],
    project_id: [''],
    task_category: [''],
    estimated: [''],
    /** Gemeinsamer Kalender als ID-Text, '' = privat (nur ich). */
    calendar: [''],
    /** IANA-Zeitzone, in der Datum und Uhrzeit des Termins gelten (Planner Phase 05). */
    timezone: [browserTimezone()],
  });
  readonly eventRepeatOptions = EVENT_REPEAT_OPTIONS;
  readonly scopeOptions = SCOPE_OPTIONS;
  /** Serie bearbeiten: für welche Vorkommen die Änderung (oder das Löschen) gilt. */
  readonly scope = signal<SeriesScope>('all');
  /** Eigene Wiederholung (bei „Eigene …“). */
  readonly draft = signal<RecurrenceDraft>(defaultDraft(localDay(new Date())));
  readonly draftProblem = signal('');
  /** Gewählte Erinnerungs-Vorläufe und die gespeicherten (zum Abgleich). */
  readonly reminderMinutes = signal<number[]>([]);
  private reminderRows: EventReminder[] = [];
  /** null = kein funktionierender Kanal (Push auf dem Server nicht eingerichtet) → keine Erinnerungen im Formular. */
  readonly reminderChannel = signal<ReminderChannel | null>(null);
  readonly timezoneOpen = signal(false);
  /** Neue Navigation: seltene Angaben („Ort, Kategorie, Zeitzone …“) aufgeklappt. */
  protected readonly moreOpen = signal(false);
  protected readonly moreShown = computed(() => this.moreOpen() || !!this.endDateError());
  /** Aufklappen und gleich ins erste neue Feld – der Knopf selbst verschwindet. */
  protected showMore() {
    this.moreOpen.set(true);
    setTimeout(() => document.querySelector<HTMLElement>('.form-quiet__first :is(input, button)')?.focus());
  }
  /** Serie ändern in ganzen Worten: „Nur Montag, 21. Dezember“. */
  protected readonly scopeTexts = computed(() => seriesScopeTexts(this.editingEvent()));
  readonly timezoneChoices = computed(() => timezoneOptions(browserTimezone(), this.form.controls.timezone.value));
  readonly foreignZone = computed(() => this.formValue().timezone !== browserTimezone());
  /** Formularwerte als Signal (für Hinweise wie Überschneidungen). */
  private readonly formValue = signal(this.form.getRawValue());
  /** Andere Termine im selben Zeitraum – nur ein Hinweis, Speichern bleibt möglich. */
  readonly overlaps = computed(() => {
    const v = this.formValue();
    if (this.editor() !== 'event' || v.all_day || !v.start_time || !v.date) return [];
    const times = eventTimes(v);
    if (isTimesError(times)) return [];
    const others = [...this.events(), ...this.subscribedEvents()].filter((e) => {
      const editing = this.editingEvent();
      return !(editing && e.id === editing.id && !e.subscription && (!editing.original_start || e.original_start === editing.original_start || this.scope() !== 'one'));
    });
    return overlapping(others, new Date(times.starts_at), times.ends_at ? new Date(times.ends_at) : null).slice(0, 3);
  });
  readonly isSeriesOccurrence = computed(() => !!this.editingEvent()?.recurrence && !!this.editId());
  readonly repeatSummary = computed(() => describeRule(this.formValue().recurrence as Repeat | 'custom' | '', draftToRule(this.draft())));

  constructor() {
    const raw = this.route.snapshot.queryParamMap.get('tab');
    // Alte Links (Übersicht, Dateien) landen bei „Heute“.
    if (raw && TAB_KEYS.includes(raw as OrgTab)) this.tab.set(raw as OrgTab);
    else if (raw) this.selectTab('today');
    this.load(true);
    this.loadCalendars();
    this.form.valueChanges.pipe(takeUntilDestroyed(this.destroy)).subscribe(() => this.formValue.set(this.form.getRawValue()));
    // Erinnerungen nur anbieten, wenn ihr einziger Kanal (Web Push) auf dem Server eingerichtet ist.
    this.api.pushStatus().pipe(takeUntilDestroyed(this.destroy)).subscribe({
      next: (p) => {
        if (!p.enabled) return this.reminderChannel.set(null);
        if ('demo' in p) return this.reminderChannel.set('demo');
        this.reminderChannel.set(p.devices.length && p.preferences['calendar'] !== false ? 'on' : 'off');
      },
      error: () => this.reminderChannel.set(null),
    });
    if (this.tab() === 'today') this.loadToday();
    // Reiterwechsel über die Adresse, während Organisation offen ist (Untermenü der Seitenleiste, Zurück-Taste)
    this.route.queryParamMap.pipe(skip(1), takeUntilDestroyed(this.destroy)).subscribe((q) => {
      const next = q.get('tab') as OrgTab | null;
      if (next && next !== this.tab() && TAB_KEYS.includes(next)) this.selectTab(next);
    });
    // Wechsel auf ein anderes Objekt derselben Seite (z. B. Aufgabe → verknüpfter Termin)
    this.route.queryParamMap.pipe(takeUntilDestroyed(this.destroy)).subscribe(() => {
      if (this.loaded) this.openFromQuery();
    });
  }

  /** Aufgaben und Notizen; Termine lädt der Kalender für seinen Zeitraum (loadEvents). */
  load(openRequested = false) {
    this.loading.set(this.tasks().length === 0 && this.notes().length === 0);
    this.error.set('');
    forkJoin({ tasks: this.api.tasks(), notes: this.api.notes() })
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: (r) => {
          this.tasks.set(r.tasks);
          this.notes.set(r.notes);
          this.loading.set(false);
          this.loaded = true;
          if (openRequested) this.openFromQuery();
        },
        error: () => {
          this.loading.set(false);
          this.error.set('Deine Aufgaben und Notizen konnten nicht geladen werden. Bitte versuche es erneut.');
        },
      });
    if (this.range) this.loadEvents(this.range);
  }

  /** O3: Abo angelegt, aktualisiert oder entfernt → Kalender neu laden. */
  onSubscriptionsChanged() {
    if (this.range) this.loadEvents(this.range);
  }
  onImported(created: number) {
    this.notice.set(created === 1 ? '1 Termin importiert.' : `${created} Termine importiert.`);
    if (this.range) this.loadEvents(this.range);
  }
  loadEvents(range: DayRange) {
    this.range = range;
    this.autoLinks.calendar(range.start, range.end, true).pipe(takeUntilDestroyed(this.destroy)).subscribe({
      next: (items) => {
        if (this.range !== range) return;
        // Einträge ohne gültiges Datum überspringen statt die ganze Liste abzubrechen (toISOString wirft sonst)
        this.derivedEvents.set(items.flatMap((item, i) => (item.hidden ? [] : derivedEvent(item, i) ?? [])));
        this.hiddenDerived.set(items.filter((item) => item.hidden));
      },
      error: () => {
        this.derivedEvents.set([]);
        this.hiddenDerived.set([]);
      },
    });
    // Planner Phase 09: Fristen der Projekte im selben Zeitraum – ein Zusatz; ohne sie bleibt der Kalender nutzbar
    this.api.deadlines(range).pipe(takeUntilDestroyed(this.destroy)).subscribe({
      next: (rows) => {
        if (this.range === range) this.deadlineEvents.set(rows.flatMap((d) => deadlineEvent(d) ?? []));
      },
      error: () => this.deadlineEvents.set([]),
    });
    this.api.timeBlocks(range).pipe(takeUntilDestroyed(this.destroy)).subscribe({
      next: (rows) => {
        // Zeilen ohne Aufgabe überspringen statt den ganzen Kalender abzubrechen (wie bei abgeleiteten Einträgen)
        if (this.range === range) this.blockEvents.set(rows.filter((b) => !!b?.task).map(blockEvent));
      },
      error: () => this.blockEvents.set([]),
    });
    this.api.subscribedEvents(range).pipe(takeUntilDestroyed(this.destroy)).subscribe({
      next: (rows) => {
        if (this.range !== range) return;
        this.subscribedEvents.set(
          rows.map((e, i) => ({
            id: -500_000 - i, title: e.title, starts_at: e.starts_at, ends_at: e.ends_at, all_day: e.all_day, recurrence: '',
            location: e.location, description: '', category: 'sonstiges', calendar: null, calendar_name: `Abo · ${e.subscription_name}`,
            calendar_color: e.color, created_by: '', can_edit: false, subscription: e.subscription,
          })),
        );
      },
      error: () => this.subscribedEvents.set([]),
    });
    this.eventsLoading.set(this.events().length === 0);
    this.eventsError.set('');
    this.api
      .events(range)
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: (events) => {
          // Nur übernehmen, wenn noch derselbe Zeitraum gilt (schnelles Blättern).
          if (this.range === range) {
            this.events.set(events);
            this.eventsRange.set(range);
            this.eventsLoading.set(false);
          }
        },
        error: () => {
          this.eventsLoading.set(false);
          this.eventsError.set('Die Termine konnten nicht geladen werden.');
        },
      });
  }

  reloadTasksPublic() {
    this.reloadTasks();
  }

  private reloadTasks() {
    this.api.tasks().pipe(takeUntilDestroyed(this.destroy)).subscribe({
      next: (tasks) => this.tasks.set(tasks),
      error: () => this.error.set('Die Aufgaben konnten nicht aktualisiert werden.'),
    });
  }

  private reloadNotes() {
    this.api.notes().pipe(takeUntilDestroyed(this.destroy)).subscribe({
      next: (notes) => this.notes.set(notes),
      error: () => this.error.set('Die Notizen konnten nicht geladen werden.'),
    });
  }

  // ---------- Übersicht (Planner Phase 04) ----------
  /** Schnell angelegt: die Liste neu laden, damit der Eintrag überall erscheint. */
  overviewChanged(kind: 'tasks' | 'notes') {
    if (kind === 'tasks') this.reloadTasks();
    else this.reloadNotes();
  }

  overviewShow(target: OverviewTarget) {
    this.selectTab(target);
  }

  /** Formular mit vorausgefülltem Titel: Termin heute zur nächsten vollen Stunde, Aufgabe heute fällig. */
  overviewCompose(q: QuickCreateSubmit) {
    const today = localDay(new Date());
    if (q.kind === 'event') {
      this.open('event', undefined, today);
      const hour = Math.min(new Date().getHours() + 1, 23);
      this.form.patchValue({ title: q.title, start_time: `${String(hour).padStart(2, '0')}:00` });
    } else if (q.kind === 'task') {
      this.open('task');
      this.form.patchValue({ title: q.title, due_date: today });
    } else if (q.kind === 'note') {
      this.openNote(undefined, q.title);
    } else if (q.kind === 'project' || q.kind === 'goal') {
      this.selectTab('projects');
      this.projectRequest.set({ kind: 'new', projectKind: q.kind === 'goal' ? 'GOAL' : 'PROJECT', title: q.title, stamp: this.stamp() });
    }
  }

  /** Eintrag aus Finanzen, Haushalt oder Reisen: zur Quelle, dort wird er geändert. */
  openDerived(item: Pick<DerivedCalendarItem, 'kind' | 'source_type' | 'source_id'>) {
    const link = linkFor({ type: item.source_type, id: item.source_id } as Parameters<typeof linkFor>[0]);
    const query = item.kind === 'TRIP_ITINERARY' ? { ...link.query, tab: 'ablauf' } : link.query;
    void this.router.navigate(this.demo ? ['/demo' + link.path[0]] : link.path, { queryParams: query });
  }

  /** Planner Phase 09: aus dem Herkunftsdialog in die Quelle. */
  openSourceOf(e: PersonalEvent) {
    this.sourceEvent.set(null);
    if (e.derived) this.openDerived(e.derived as Pick<DerivedCalendarItem, 'kind' | 'source_type' | 'source_id'>);
  }
  /** Nur im eigenen Kalender ausblenden – die Quelle (Zahlung, Vertrag, Buchung …) bleibt unverändert. */
  hideDerived(e: PersonalEvent) {
    const key = e.derived?.key;
    const day = e.derived?.date;
    if (!key || !day) return;
    this.sourceBusy.set(true);
    this.autoLinks.hide(key, day).pipe(takeUntilDestroyed(this.destroy)).subscribe({
      next: () => {
        this.sourceBusy.set(false);
        this.sourceEvent.set(null);
        this.notice.set('Im Kalender ausgeblendet. Wieder zeigen: Filter › Ausgeblendet.');
        if (this.range) this.loadEvents(this.range);
      },
      error: () => {
        this.sourceBusy.set(false);
        this.sourceEvent.set(null);
        this.notice.set('Der Eintrag ist nicht mehr da – der Kalender wurde neu geladen.');
        if (this.range) this.loadEvents(this.range);
      },
    });
  }
  unhideDerived(key: string) {
    this.autoLinks.unhide(key).pipe(takeUntilDestroyed(this.destroy)).subscribe({
      next: () => {
        this.notice.set('Wird wieder im Kalender gezeigt.');
        if (this.range) this.loadEvents(this.range);
      },
      error: () => this.notice.set('Das hat nicht geklappt. Bitte versuche es noch einmal.'),
    });
  }

  /** „Heute“ braucht nur die Termine dieses Tages (der Kalender lädt seinen Zeitraum selbst, sobald er erscheint). */
  loadToday() {
    const day = localDay(new Date());
    // Das Kalenderblatt zeigt auch die nächsten Tage und blättert ohne Warten
    this.loadEvents(this.navigationV3() ? { start: addDays(day, -7), end: addDays(day, 14) } : { start: day, end: day });
  }
  /** Kalenderblatt: auf einen Tag geblättert – nur nachladen, was der geladene Zeitraum nicht enthält. */
  protected leafDay(day: string) {
    const r = this.range;
    if (r && !this.eventsError() && day >= r.start && day <= r.end) return;
    const today = localDay(new Date());
    this.loadEvents({ start: [addDays(day, -14), today].sort()[0], end: [addDays(day, 14), addDays(today, 14)].sort()[1] });
  }

  selectTab(tab: OrgTab) {
    this.tab.set(tab);
    if (tab === 'today') this.loadToday();
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { tab: tab === 'today' ? null : tab },
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
  }


  /** Hauptknopf im Kopf — öffnet das passende Formular des Reiters. */
  headActionClick() {
    switch (this.tab()) {
      case 'today':
        return this.open('event', undefined, localDay(new Date()));
      case 'calendar':
        return this.open('event', undefined, this.selectedDay());
      case 'tasks':
        return this.open('task');
      case 'notes':
        return this.openNote();
      case 'projects':
        return this.projectRequest.set({ kind: 'new', projectKind: 'PROJECT', stamp: this.stamp() });
    }
  }

  /** Aus der Schnellerfassung weiter mit allen Angaben: das schon Eingegebene steht im Formular. */
  private fillFrom({ title = '', date = '', time = '', endTime = '' }: QuickAddDraft, event: boolean) {
    this.form.patchValue(
      event
        ? { title, ...(date ? { date } : {}), all_day: !time, start_time: time, end_time: endTime, end_date: date && endTime && endTime < time ? addDays(date, 1) : '' }
        : { title, due_date: date, due_time: time },
    );
    if (this.form.controls.end_date.value) this.moreOpen.set(true);
    this.formValue.set(this.form.getRawValue());
    this.unsaved.carry();
  }

  /** Deep-Link (?kind=task|event&id=…) aus Dashboard und „Verknüpft“: öffnet das Objekt und räumt die Adresse auf. */
  private freshOpened: ParamMap | null = null;
  private openFromQuery() {
    const q = this.route.snapshot.queryParamMap;
    // Schnellerfassung von der Startseite: nur diese festen Werte, danach Adresse aufräumen.
    const fresh = q.get('neu');
    if (fresh === 'termin' || fresh === 'aufgabe' || fresh === 'notiz') {
      // Beim Laden kommt derselbe Aufruf zweimal an; das zweite Öffnen würde übernommene Eingaben leeren
      if (this.freshOpened === q) return;
      this.freshOpened = q;
      const tab: OrgTab = fresh === 'termin' ? 'calendar' : fresh === 'aufgabe' ? 'tasks' : 'notes';
      this.tab.set(tab);
      void this.router.navigate([], {
        relativeTo: this.route,
        queryParams: { neu: null, tab },
        queryParamsHandling: 'merge',
        replaceUrl: true,
      });
      const given = this.quickAdd.takeDraft();
      if (fresh === 'notiz') {
        this.noteRequest.set({ kind: 'new', title: given?.title, body: given?.body, stamp: this.stamp() });
        return;
      }
      this.open(fresh === 'termin' ? 'event' : 'task');
      if (given) this.fillFrom(given, fresh === 'termin');
      return;
    }
    const kind = q.get('kind');
    const id = Number(q.get('id'));
    // O4: Treffer der Suche öffnet auch eine Notiz (?kind=note&id=…).
    if (kind === 'note' && id) {
      this.tab.set('notes');
      void this.router.navigate([], { relativeTo: this.route, queryParams: { kind: null, id: null, tab: 'notes' }, queryParamsHandling: 'merge', replaceUrl: true });
      this.noteRequest.set({ kind: 'open', id, stamp: Date.now() }); // der Notizbereich lädt sie, falls sie nicht in der Liste ist
      return;
    }
    // Planner Phase 08: Verknüpfungen und Suche öffnen ein Projekt/Ziel (?kind=project&id=…)
    if (kind === 'project' && id) {
      this.tab.set('projects');
      void this.router.navigate([], { relativeTo: this.route, queryParams: { kind: null, id: null, tab: 'projects' }, queryParamsHandling: 'merge', replaceUrl: true });
      this.projectRequest.set({ kind: 'open', id, stamp: this.stamp() });
      return;
    }
    if ((kind !== 'event' && kind !== 'task') || !id) return;
    // Eine einzige Navigation: Reiter setzen und die Adresse aufräumen. Zwei getrennte Navigationen
    // (Reiter, dann kind/id leeren) überschreiben sich gegenseitig und lassen kind= stehen.
    const tab: OrgTab = kind === 'task' ? 'tasks' : 'calendar';
    this.tab.set(tab);
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { kind: null, id: null, tab },
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
    if (kind === 'task') {
      const task = this.tasks().find((t) => t.id === id);
      if (task) return this.open('task', task);
      // Die Suche findet auch archivierte Aufgaben; die Liste kennt sie nicht
      this.api.archivedTasks().pipe(takeUntilDestroyed(this.destroy)).subscribe({
        next: (rows) => {
          const archived = rows.find((t) => t.id === id);
          if (archived) this.open('task', archived);
        },
        error: () => undefined,
      });
      return;
    }
    this.api.event(id).pipe(takeUntilDestroyed(this.destroy)).subscribe({
      next: (event) => {
        this.selectedDay.set(localDay(new Date(event.starts_at)));
        this.open('event', event);
      },
      error: () => undefined,
    });
  }

  private clearErrors() {
    for (const s of [this.formError, this.titleError, this.dateError, this.endError, this.endDateError, this.dueError, this.timeError]) s.set('');
  }

  /** Termin von einem angeklickten Tag: der Tag steht fest und ist im Formular gesperrt. */
  readonly dateLocked = signal(false);
  /** Tagesblatt (31.10.2026): angeklickter Tag mit Terminen; nach Termin-Dialog geht es dorthin zurück. */
  readonly daySheet = signal<string | null>(null);
  private returnToDay: string | null = null;
  /** Klick auf einen Tag: mit Terminen erst das Tagesblatt, leere Tage direkt „Termin hinzufügen“. */
  /** Zeitraster: Klick in eine freie Viertelstunde → neuer Termin mit dieser Uhrzeit (eine Stunde lang). */
  openAt(slot: { day: string; time: string }) {
    this.open('event', undefined, slot.day);
    const [h, m] = slot.time.split(':').map(Number);
    const end = Math.min(23 * 60 + 59, h * 60 + m + 60);
    this.form.patchValue({ start_time: slot.time, end_time: `${String(Math.floor(end / 60)).padStart(2, '0')}:${String(end % 60).padStart(2, '0')}` });
  }
  /** Zeitraster: eigener Einzeltermin gezogen → sofort speichern; bei einem Fehler springt er zurück. */
  moveEvent(move: EventMove) {
    if (this.saving()) return;
    const block = move.event.block;
    if (block) {
      // Zeitblock verschieben: nur der Block ändert sich, Fälligkeit und Aufgabe bleiben
      const before = this.blockEvents();
      this.blockEvents.update((list) => list.map((e) => (e.id === move.event.id ? { ...e, starts_at: move.starts_at, ends_at: move.ends_at } : e)));
      this.api
        .saveTimeBlock({ starts_at: move.starts_at, ends_at: move.ends_at ?? move.starts_at, version: move.event.version }, block.id)
        .pipe(takeUntilDestroyed(this.destroy))
        .subscribe({
          next: (saved) => {
            this.blockEvents.update((list) => list.map((e) => (e.id === move.event.id ? blockEvent(saved) : e)));
            this.showFeedback(`Arbeitszeit für „${saved.task.title}“ verschoben.`);
          },
          error: () => {
            this.blockEvents.set(before);
            this.eventsError.set('Der Zeitblock konnte nicht verschoben werden. Bitte öffne die Aufgabe und plane ihn dort neu.');
          },
        });
      return;
    }
    const before = this.events();
    this.events.update((list) => list.map((e) => (e.id === move.event.id ? { ...e, starts_at: move.starts_at, ends_at: move.ends_at } : e)));
    this.api
      .patchEvent(move.event.id, { starts_at: move.starts_at, ends_at: move.ends_at, ...(move.event.version ? { version: move.event.version } : {}) })
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: () => {
          this.notice.set(`„${move.event.title}“ verschoben.`);
          if (this.range) this.loadEvents(this.range);
        },
        error: () => {
          this.events.set(before);
          this.eventsError.set('Der Termin konnte nicht verschoben werden. Bitte öffne ihn und ändere die Zeit dort.');
        },
      });
  }
  /** Eigene Termine als ICS-Datei herunterladen (ohne Konto bei Google oder Microsoft). */
  exportCalendar() {
    this.api.exportEvents().pipe(takeUntilDestroyed(this.destroy)).subscribe({
      next: (blob) => {
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = `lumiknot-kalender-${localDay(new Date())}.ics`;
        link.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      },
      error: (e: { error?: { detail?: string } }) => this.notice.set(e?.error?.detail ?? 'Der Export hat nicht geklappt. Bitte versuche es noch einmal.'),
    });
  }
  openOnDay(day: string) {
    if (eventsOn(this.visibleEvents(), day).length) {
      this.daySheet.set(day);
      return;
    }
    this.addOnDay(day);
  }
  private addOnDay(day: string) {
    this.open('event', undefined, day);
    this.dateLocked.set(true);
  }
  fromSheetOpen(e: PersonalEvent) {
    this.returnToDay = this.daySheet();
    this.daySheet.set(null);
    this.open('event', e);
  }
  fromSheetAdd(day: string) {
    this.returnToDay = day;
    this.daySheet.set(null);
    this.addOnDay(day);
  }
  /** Termin-Dialog zu: war er aus dem Tagesblatt geöffnet, zurück dorthin (weitere Termine eintragen). */
  private editorClosed() {
    this.editor.set(null);
    if (this.returnToDay) this.daySheet.set(this.returnToDay);
    this.returnToDay = null;
  }
  open(kind: 'event' | 'task', item?: PersonalEvent | PersonalTask, day?: string): void {
    // Zeitblock im Kalender: die Aufgabe öffnen
    if (item && 'block' in item && item.block) {
      const task = this.tasks().find((t) => t.id === item.block!.task_id);
      if (task) return this.open('task', task);
      return this.showFeedback('Die Aufgabe zu diesem Zeitblock ist nicht mehr da.');
    }
    // Frist aus Projekte & Ziele (Phase 09): das Projekt öffnen – dort werden Zieldatum und Meilensteine geändert
    if (item && 'deadline' in item && item.deadline) return this.openProject(item.deadline.project_id);
    // Abgeleiteter Eintrag: zur Quelle (Vertrag, Gerät, Reise, Sparziel) — dort wird er geändert, nicht hier
    if (item && 'derived' in item && item.derived) {
      // Planner Phase 09: erst die Herkunft zeigen (Bereich, Ortszeit), dann in die Quelle oder nur hier ausblenden
      this.sourceEvent.set(item);
      return;
    }
    this.dateLocked.set(false);
    this.form.reset({
      title: '', description: '', date: day ?? localDay(new Date()), all_day: false, start_time: '09:00', end_date: '',
      end_time: '', recurrence: '', location: '', category: 'sonstiges', due_date: '', due_time: '', priority: 'MEDIUM',
      status: 'OPEN', project: '', timezone: browserTimezone(), list_id: '', project_id: '', task_category: '', estimated: '',
      // Neuer Termin: im gerade gefilterten gemeinsamen Kalender, wenn ich dort schreiben darf — sonst privat
      calendar: typeof this.calendarFilter() === 'number' && this.writableCalendars().some((c) => c.id === this.calendarFilter()) ? String(this.calendarFilter()) : '',
    });
    this.audience.set(item && 'starts_at' in item ? [...(item.shared_with ?? [])] : []);
    this.editingEvent.set(item && 'starts_at' in item ? item : null);
    this.editor.set(kind);
    this.editId.set(item?.id);
    this.editingSeries.set(false);
    this.scope.set('all');
    this.timezoneOpen.set(false);
    this.moreOpen.set(!!item && this.hasMore(item));
    this.draft.set(defaultDraft(day ?? localDay(new Date())));
    this.reminderMinutes.set([]);
    this.reminderRows = [];
    this.taskReminderRows = [];
    this.editingTask.set(item && !('starts_at' in item) ? item : null);
    this.taskTagIds.set(item && !('starts_at' in item) ? [...(item.tag_ids ?? [])] : []);
    this.newTagName.set('');
    if (kind === 'task' && !this.taskLists().length && !this.plannerProjects().length) this.loadTaskMeta();
    this.clearErrors();
    this.formValue.set(this.form.getRawValue());
    if (!item) return;
    this.form.patchValue({ title: item.title, description: item.description });
    if ('starts_at' in item) {
      // Planner Phase 05: das Formular zeigt das angeklickte Vorkommen in der Zone des Termins. Bei einer Serie wählt
      // man, ob die Änderung nur für dieses, für dieses und alle folgenden oder für alle Vorkommen gilt.
      const zone = item.timezone || browserTimezone();
      this.editingSeries.set(!!item.recurrence);
      this.scope.set(item.recurrence && (item.exception_id || this.navigationV3()) ? 'one' : 'all');
      if (item.recurrence === 'custom') this.draft.set(ruleToDraft(item.rrule ?? '', item.start_date ?? localDay(new Date(item.starts_at))) ?? defaultDraft(localDay(new Date(item.starts_at))));
      this.form.patchValue({
        ...formTimes(item, zone),
        all_day: item.all_day,
        recurrence: item.recurrence ?? '',
        location: item.location,
        category: item.category ?? 'sonstiges',
        calendar: item.calendar ? String(item.calendar) : '',
        timezone: zone,
      });
      this.formValue.set(this.form.getRawValue());
      if (!item.subscription && !item.derived) {
        this.api.reminders(item.id).pipe(takeUntilDestroyed(this.destroy)).subscribe({
          next: (rows) => {
            if (this.editId() !== item.id) return;
            this.reminderRows = rows;
            this.reminderMinutes.set(rows.map((r) => r.minutes_before).sort((a, b) => a - b));
          },
          error: () => undefined,
        });
      }
    } else {
      this.form.patchValue({
        due_date: item.due_date || '',
        due_time: item.due_time?.slice(0, 5) || '',
        priority: item.priority,
        status: item.status,
        project: item.project ?? '',
        recurrence: item.repeat && item.repeat !== 'custom' ? item.repeat : '',
        list_id: item.list_id ? String(item.list_id) : '',
        project_id: item.project_id ? String(item.project_id) : '',
        task_category: item.category ?? '',
        estimated: item.estimated_minutes ? String(item.estimated_minutes) : '',
      });
      this.formValue.set(this.form.getRawValue());
      this.api.taskReminders(item.id).pipe(takeUntilDestroyed(this.destroy)).subscribe({
        next: (rows) => {
          if (this.editId() !== item.id) return;
          this.taskReminderRows = rows;
          this.reminderMinutes.set(rows.map((r) => r.minutes_before).sort((a, b) => a - b));
        },
        error: () => undefined,
      });
    }
  }

  /** Steht in den seltenen Angaben schon etwas, sind sie beim Öffnen sichtbar. */
  private hasMore(item: PersonalEvent | PersonalTask): boolean {
    if (item.description) return true;
    if (!('starts_at' in item)) return !!(item.list_id || item.project_id || item.project || item.category || item.estimated_minutes || item.tag_ids?.length);
    return !!item.location || (item.category ?? 'sonstiges') !== 'sonstiges' || (!!item.timezone && item.timezone !== browserTimezone()) || !!formTimes(item, item.timezone || browserTimezone()).end_date;
  }

  close() {
    if (!this.saving()) this.editorClosed();
  }

  /** Formular → Termin. Datum und Uhrzeit gelten in der gewählten Zone; ganztägig sind es reine Daten. */
  private eventTimesOrError(): EventTimes | null {
    const times = eventTimes(this.form.getRawValue());
    if (isTimesError(times)) {
      (times.field === 'end_time' ? this.endError : this.endDateError).set(times.message);
      return null;
    }
    return times;
  }

  private eventInput(times: EventTimes): EventInput {
    const v = this.form.getRawValue();
    const custom = v.recurrence === 'custom';
    return {
      title: v.title.trim(),
      description: v.description,
      location: v.location.trim(),
      category: v.category as PersonalEvent['category'],
      ...times,
      timezone: v.timezone,
      recurrence: v.recurrence as Repeat | 'custom' | '',
      ...(custom ? { rrule: draftToRule(this.draft()) } : {}),
      calendar: v.calendar ? Number(v.calendar) : null,
      // Wer den Termin sieht, bestimmt nur, wer ihn eingetragen hat — bei fremden Terminen nichts mitschicken.
      ...(this.foreignEvent() ? {} : { shared_with: this.audience() }),
    };
  }

  /** Speichern eines Termins je nach Serien-Auswahl; Antwort = der Termin, an dem die Erinnerungen hängen (oder null). */
  private saveEventRequest(times: EventTimes): Observable<PersonalEvent | null> {
    const item = this.editingEvent();
    const id = this.editId();
    const input = this.eventInput(times);
    if (!id || !item || !item.recurrence || !item.original_start) return this.api.saveEvent(input, id);
    const isFirst = !!item.series_starts_at && new Date(item.series_starts_at).getTime() >= new Date(item.original_start).getTime();
    const scope = this.scope() === 'following' && isFirst ? 'all' : this.scope();
    if (scope === 'one') {
      // Nur dieses Vorkommen: eine Ausnahme mit den geänderten Feldern (Kategorie, Kalender, Wiederholung bleiben)
      const v = this.form.getRawValue();
      return this.api
        .saveException(
          {
            event_id: id, original_start: item.original_start, title: v.title.trim(), location: v.location.trim(), description: v.description,
            starts_at: times.all_day ? null : times.starts_at, ends_at: times.all_day ? null : times.ends_at,
          },
          item.exception_id,
        )
        .pipe(map(() => null));
    }
    if (scope === 'following') {
      const { shared_with: _ignored, calendar: _calendar, ...changes } = input;
      return this.api.splitEvent(id, item.original_start, changes);
    }
    // Alle: Tag und Uhrzeit des Vorkommens auf den Serienbeginn übertragen
    const zone = input.timezone || browserTimezone();
    const seriesDay = isoToZoned(item.series_starts_at ?? item.starts_at, item.timezone || zone).day;
    const occurrenceDay = formTimes(item, item.timezone || zone).date;
    return this.api.saveEvent({ ...input, ...seriesTimes(seriesDay, occurrenceDay, times, zone) }, id);
  }

  /** Erinnerungen abgleichen (anlegen/löschen) – nach dem Speichern des Termins. */
  private syncReminders(eventId: number, carried: boolean): Observable<unknown> {
    if (this.reminderChannel() === null) return of(null);
    // Neue Serie aus „dieser und folgende“: der Server hat die Erinnerungen schon übernommen
    const current = carried ? this.reminderRows.map((r) => ({ ...r, id: -1 })) : this.reminderRows;
    const { add, remove } = reminderDiff(current, this.reminderMinutes());
    if (carried && remove.length) {
      // Kopien kennen wir nicht einzeln – neu laden und dann abgleichen
      return this.api.reminders(eventId).pipe(
        switchMap((rows) => {
          const diff = reminderDiff(rows, this.reminderMinutes());
          return forkJoin([of(null), ...diff.add.map((m) => this.api.addReminder(eventId, m)), ...diff.remove.map((r) => this.api.deleteReminder(r))]);
        }),
      );
    }
    return forkJoin([of(null), ...add.map((m) => this.api.addReminder(eventId, m)), ...remove.filter((r) => r > 0).map((r) => this.api.deleteReminder(r))]);
  }

  save() {
    if (this.saving()) return;
    this.clearErrors();
    const v = this.form.getRawValue();
    if (!v.title.trim()) this.titleError.set('Bitte gib einen Titel ein.');
    const kind = this.editor();
    if (kind === 'event' && !v.date) this.dateError.set('Bitte wähle ein Datum.');
    if (kind === 'task' && v.due_time && !v.due_date) this.timeError.set('Zur Uhrzeit gehört ein Fälligkeitsdatum.');
    if (kind === 'task' && v.recurrence && !v.due_date) this.dueError.set('Eine wiederkehrende Aufgabe braucht ein Fälligkeitsdatum.');
    if (this.titleError() || this.dateError() || this.timeError() || this.dueError()) return;
    if (kind === 'event') {
      const times = this.eventTimesOrError();
      if (!times) return;
      if (v.recurrence === 'custom' && this.scope() !== 'one') {
        const problem = draftError(this.draft(), v.date);
        this.draftProblem.set(problem);
        if (problem) return;
      }
      const following = this.scope() === 'following' && this.isSeriesOccurrence();
      const request = this.saveEventRequest(times).pipe(
        switchMap((saved) => (saved ? this.syncReminders(saved.id, following).pipe(map(() => saved)) : of(null))),
      );
      this.submit(request, 'Der Termin konnte nicht gespeichert werden.');
    } else {
      const input: TaskInput = {
        title: v.title.trim(),
        description: v.description,
        due_date: v.due_date || null,
        due_time: v.due_time || null,
        priority: v.priority as PersonalTask['priority'],
        status: v.status as PersonalTask['status'],
        project: v.project.trim(),
        recurrence: (v.recurrence || null) as Repeat | null,
        list_id: v.list_id ? Number(v.list_id) : null,
        project_id: v.project_id ? Number(v.project_id) : null,
        category: v.task_category as PersonalTask['category'],
        estimated_minutes: v.estimated ? Number(v.estimated) : null,
        tag_ids: this.taskTagIds(),
      };
      // Status nur senden, wenn er sich ändert (sonst würde „Erledigt“ bei wiederkehrenden Aufgaben erneut abhaken)
      if (this.editId() && this.editingTask()?.status === input.status) delete input.status;
      const request = this.api.saveTask(input, this.editId()).pipe(switchMap((saved) => this.syncTaskReminders(saved.id).pipe(map(() => saved))));
      this.submit(request, 'Die Aufgabe konnte nicht gespeichert werden.');
    }
  }

  private submit(request: Observable<PersonalEvent | PersonalTask | null>, failure: string) {
    const kind = this.editor();
    this.saving.set(true);
    request.pipe(takeUntilDestroyed(this.destroy)).subscribe({
      next: () => {
        this.saving.set(false);
        this.editorClosed();
        if (kind === 'event' && this.range) this.loadEvents(this.range);
        else this.reloadTasks();
      },
      error: (error: unknown) => {
        this.saving.set(false);
        // Feldfehler vom Server direkt am Feld; sonst eine verständliche Meldung oben. Eingaben bleiben erhalten.
        this.titleError.set(apiFieldError(error, 'title'));
        this.endError.set(apiFieldError(error, 'ends_at'));
        this.dueError.set(apiFieldError(error, 'due_date'));
        this.draftProblem.set(apiFieldError(error, 'rrule'));
        this.endDateError.set(apiFieldError(error, 'end_date'));
        this.timeError.set(apiFieldError(error, 'due_time'));
        if (!this.titleError() && !this.endError() && !this.dueError() && !this.timeError() && !this.draftProblem() && !this.endDateError()) {
          this.formError.set(apiFieldError(error, 'original_start') || failure);
        }
      },
    });
  }

  toggle(task: PersonalTask) {
    if (this.saving()) return;
    this.saving.set(true);
    // Sofort sichtbar abhaken; bei einem Fehler springt die Zeile zurück.
    const next: PersonalTask['status'] = task.status === 'DONE' ? 'REOPENED' : 'DONE';
    this.tasks.update((list) => list.map((t) => (t.id === task.id ? { ...t, status: next } : t)));
    this.api
      .saveTask({ status: next }, task.id)
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: (saved) => {
          this.saving.set(false);
          // Wiederkehrend: der Server hat die Fälligkeit weitergerückt, die Aufgabe bleibt offen.
          this.tasks.update((list) => list.map((t) => (t.id === saved.id ? saved : t)));
        },
        error: () => {
          this.saving.set(false);
          this.tasks.update((list) => list.map((t) => (t.id === task.id ? task : t)));
          this.error.set('Die Aufgabe konnte nicht aktualisiert werden.');
        },
      });
  }

  remove() {
    const id = this.editId(),
      kind = this.editor();
    if (!id || !kind || this.saving()) return;
    this.saving.set(true);
    const item = this.editingEvent();
    const scope = kind === 'event' && item?.recurrence && item.original_start ? this.scope() : 'all';
    // Nur die Anfrage erzeugen, die gebraucht wird (die Demo-API ändert ihre Daten schon beim Aufruf)
    let request: Observable<unknown>;
    if (scope === 'one') {
      // Nur dieses Vorkommen absagen (Ausnahme „abgesagt“); die Serie bleibt
      request = this.api.saveException({ event_id: id, original_start: item!.original_start!, cancelled: true }, item!.exception_id);
    } else if (scope === 'following') {
      // Serie vor diesem Vorkommen beenden: teilen und den neuen Teil löschen. Beim ersten Vorkommen = alles löschen.
      const first = item!.series_starts_at && new Date(item!.series_starts_at).getTime() >= new Date(item!.original_start!).getTime();
      request = first ? this.api.remove('event', id) : this.api.splitEvent(id, item!.original_start!, {}).pipe(switchMap((next) => this.api.remove('event', next.id)));
    } else {
      request = this.api.remove(kind, id);
    }
    request
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: () => {
          this.saving.set(false);
          this.editorClosed();
          if (kind === 'event' && scope !== 'all' && this.range) this.loadEvents(this.range);
          else if (kind === 'event') this.events.update((list) => list.filter((e) => e.id !== id));
          else this.tasks.update((list) => list.filter((t) => t.id !== id));
        },
        error: () => {
          this.saving.set(false);
          this.formError.set(kind === 'event' ? 'Der Termin konnte nicht gelöscht werden.' : 'Die Aufgabe konnte nicht gelöscht werden.');
        },
      });
  }

  // ---------- Notizen ----------
  /**
   * Planner Phase 07: Bearbeiten, Autosave, Archiv und Löschen übernimmt der Notizbereich (notes/org-notes.ts).
   * Die Hülle reicht nur weiter, welche Notiz geöffnet oder neu begonnen werden soll, und hält die Liste aktuell.
   */
  readonly noteRequest = signal<NoteRequest | null>(null);
  /** Planner Phase 08: Auftrag an den Reiter Projekte & Ziele (öffnen oder anlegen). */
  readonly projectRequest = signal<ProjectRequest | null>(null);
  private lastStamp = 0;
  /** Streng steigend, auch wenn die Uhr steht (Tests) oder zwei Aufträge in derselben Millisekunde kommen. */
  private stamp(): number {
    return (this.lastStamp = Math.max(Date.now(), this.lastStamp + 1));
  }
  openProject(id: number) {
    this.selectTab('projects');
    this.projectRequest.set({ kind: 'open', id, stamp: this.stamp() });
  }
  /** „Notiz zum Projekt“: neue Notiz im Notizbereich, gleich mit dem Projekt verbunden. */
  newProjectNote(projectId: number) {
    this.selectTab('notes');
    this.noteRequest.set({ kind: 'new', project_id: projectId, stamp: this.stamp() });
  }

  openNote(note?: PersonalNote, title = '') {
    this.tab.set('notes');
    this.noteRequest.set(note ? { kind: 'open', id: note.id, stamp: Date.now() } : { kind: 'new', title, stamp: Date.now() });
  }

  /** Bestätigte Änderung aus dem Notizbereich: Liste für Übersicht und Suche nachführen. */
  notesChanged(change: NotesChanged) {
    if (change.reload) return this.reloadNotes();
    if (change.removed) this.notes.update((list) => list.filter((n) => n.id !== change.removed));
    const note = change.note;
    if (note && !note.archived_at) {
      this.notes.update((list) => (list.some((n) => n.id === note.id) ? list.map((n) => (n.id === note.id ? { ...n, ...note } : n)) : [note, ...list]));
    }
  }

  /** „Schnell notieren“: eine Zeile ohne Editor als Notiz speichern (Titel ergibt sich aus der ersten Zeile). */
  quickNote(text: string) {
    if (this.saving() || !text.trim()) return;
    this.saving.set(true);
    this.api
      .saveNote({ title: '', body: escapeMarkdown(text.trim()), body_format: 'markdown', pinned: false })
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: (note) => {
          this.saving.set(false);
          this.notesChanged({ note });
        },
        error: () => {
          this.saving.set(false);
          this.error.set('Die Notiz konnte nicht gespeichert werden.');
        },
      });
  }
}

/** Abgeleiteter Kalendereintrag → Anzeigeform eines Termins (ganztägig, nur lesbar, mit Herkunft als Marke).
 *  null, wenn das Datum fehlt oder ungültig ist; ein ungültiges Enddatum fällt weg (eintägig). */
function derivedEvent(item: DerivedCalendarItem, index: number): PersonalEvent | null {
  // Programmpunkte einer Reise kommen mit Uhrzeit (TRIP_ITINERARY), alles andere ist ganztägig
  if (!item.all_day && item.starts_at) {
    const begins = new Date(item.starts_at);
    if (Number.isNaN(begins.getTime())) return null;
    const until = item.ends_at ? new Date(item.ends_at) : null;
    return {
      id: -1 - index, title: item.title, starts_at: begins.toISOString(), ends_at: until && !Number.isNaN(until.getTime()) ? until.toISOString() : null,
      all_day: false, recurrence: '', location: item.location ?? '', description: '', category: 'sonstiges', calendar: null,
      calendar_name: derivedLabel(item), calendar_color: 'slate', created_by: '', can_edit: false,
      derived: derivedRef(item),
    };
  }
  const start = new Date(`${item.date}T00:00`);
  if (Number.isNaN(start.getTime())) return null;
  const endDate = item.end_date && item.end_date !== item.date ? new Date(`${item.end_date}T00:00`) : null;
  const end = endDate && !Number.isNaN(endDate.getTime()) ? endDate : null;
  return {
    id: -1 - index, title: item.title, starts_at: start.toISOString(), ends_at: end ? end.toISOString() : null, all_day: true,
    recurrence: '', location: item.location ?? '', description: '', category: 'sonstiges', calendar: null,
    calendar_name: derivedLabel(item), calendar_color: 'slate', created_by: '', can_edit: false,
    derived: derivedRef(item),
  };
}

function derivedRef(item: DerivedCalendarItem): NonNullable<PersonalEvent['derived']> {
  return {
    kind: item.kind, source_type: item.source_type, source_id: item.source_id, domain: item.domain,
    key: item.key, date: item.date, timezone: item.timezone ?? '', context: item.context ?? '',
  };
}

/** Planner Phase 06: Zeitblock als Kalendereintrag (eigene ID-Spanne, damit er nie mit Terminen kollidiert). */
function blockEvent(b: TaskTimeBlock): PersonalEvent {
  return {
    id: -700_000 - b.id, title: b.task.title, starts_at: b.starts_at, ends_at: b.ends_at, all_day: false, recurrence: '',
    timezone: b.timezone, version: b.version, location: '', description: '', category: b.task.category || 'arbeit',
    calendar: null, calendar_name: 'Eingeplante Aufgabe', created_by: '', can_edit: true,
    block: { id: b.id, task_id: b.task_id, done: b.task.status === 'DONE' },
  };
}
