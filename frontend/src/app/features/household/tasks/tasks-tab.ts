import { Feedback } from '../../../shared/ui/save-feedback/save-feedback';
import { StateBlock } from '../../../shared/ui/data/state-block';
import { SearchField } from '../../../shared/ui/data/search-field';
import { DoneToggle } from '../../../shared/ui/done-toggle/done-toggle';
import { ErrorNoticeDirective } from '../../../shared/ui/error-notice/error-notice';
import { Component, computed, effect, inject, input, model, output, signal, untracked, viewChild } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { forkJoin } from 'rxjs';
import { LinkHints, connectionHints } from '../../../shared/features/connections/link-hints';
import { AppIcon } from '../../../shared/ui/icons/app-icon';
import { Id, MemberLoadDto, TaskDto } from '../data/household-api.service';
import { HAUSHALT_DATA_PROVIDER } from '../data/household-data-provider';
import { recurrenceLabel, relativeDay } from '../shared/household-logic';
import { NO_FILTERS, PRIORITY_LABEL, TaskFilters, dueLabel, durationLabel, filterTasks, initials, notYetCompletable, room, roomKey } from '../shared/tasks-logic';
import { HomeMasterDataStore } from '../data/masterdata.store';
import { TaskGroup, groupTasks } from '../shared/home-logic';
import { RoutinenTab } from './routines-tab';
import { TaskForm, TaskFormChange } from './task-form';

/** Ansichten im Reiter Aufgaben — „Routinen“ (Filter) ersetzt den früheren eigenen Reiter. */
export type AufgabenView = 'alle' | 'heute' | 'ueberfaellig' | 'wiederkehrend' | 'erledigt';
export const AUFGABEN_VIEWS: AufgabenView[] = ['alle', 'heute', 'ueberfaellig', 'wiederkehrend', 'erledigt'];
const VIEW_LABEL: Record<AufgabenView, string> = {
  alle: 'Alle',
  heute: 'Heute',
  ueberfaellig: 'Überfällig',
  wiederkehrend: 'Routinen',
  erledigt: 'Erledigt',
};
const VIEW_STATUS: Record<AufgabenView, TaskFilters['status']> = {
  alle: '',
  heute: 'today',
  ueberfaellig: 'overdue',
  wiederkehrend: '',
  erledigt: 'done',
};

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
  imports: [StateBlock, SearchField, DoneToggle, ErrorNoticeDirective, AppIcon, LinkHints, TaskForm, RoutinenTab],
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
  /** Alle · Heute · Überfällig · Routinen · Erledigt — in der URL (?ansicht=). */
  readonly view = model<AufgabenView>('alle');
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
  protected readonly recurrenceLabel = recurrenceLabel;

  /** Pausierte Routinen ruhen — sie stehen nur im Routinen-Reiter. */
  protected readonly visibleTasks = computed(() => (this.tasks() ?? []).filter((t) => !t.is_paused));

  // ---------- Ansicht und Suche ----------
  /** Suche über Titel, Beschreibung, Raum und zuständige Person — innerhalb der Ansicht. */
  protected readonly search = signal('');
  private matches(t: TaskDto, q: string): boolean {
    return !q || [t.title, t.description, room(t)?.label ?? '', t.assigned_to_name ?? ''].some((v) => v.toLocaleLowerCase('de').includes(q));
  }
  private byDue(list: TaskDto[]): TaskDto[] {
    return [...list].sort(
      (a, b) =>
        (a.due_date ?? '9999').localeCompare(b.due_date ?? '9999') ||
        (a.due_time ?? '99').localeCompare(b.due_time ?? '99') ||
        String(a.id).localeCompare(String(b.id)),
    );
  }
  private inView(view: AufgabenView): TaskDto[] {
    if (view === 'erledigt') return this.doneTasks() ?? [];
    const filters: TaskFilters = { ...NO_FILTERS, status: VIEW_STATUS[view] };
    return this.byDue(filterTasks(this.visibleTasks(), filters));
  }
  protected readonly visible = computed(() => {
    const q = this.search().trim().toLocaleLowerCase('de');
    const r = this.room();
    return this.inView(this.view()).filter((t) => this.matches(t, q) && (!r || room(t)?.key === r));
  });
  /** Offene Ansichten gruppiert; „Erledigt“ bleibt eine Liste (neueste zuerst). */
  protected readonly groups = computed<TaskGroup[]>(() =>
    this.view() === 'erledigt' ? [{ key: 'done', label: '', tasks: this.visible() }] : groupTasks(this.visible(), this.groupBy()),
  );
  /** Anzahl je Ansicht für die Chips (Alle ohne Zahl). */
  /** Wohin Aufgaben gehören („✈ Berlin Wochenende“) — ein Abruf für die sichtbare Liste. */
  protected readonly links = connectionHints('HOUSEHOLD_TASK', () => this.visible().map((t) => t.id));
  protected readonly counts = computed(() => ({
    heute: this.inView('heute').length,
    ueberfaellig: this.inView('ueberfaellig').length,
    wiederkehrend: this.visibleTasks().filter((t) => !!(t.recurrence_days || t.recurrence_months)).length,
    erledigt: (this.doneTasks() ?? []).length,
  }) as Partial<Record<AufgabenView, number>>);
  protected readonly emptyText = computed(() => {
    if (this.search().trim()) return `Keine Aufgabe passt zu „${this.search().trim()}“.`;
    return {
      alle: 'Keine offenen Aufgaben. Leg eine Aufgabe an oder richte eine Routine ein.',
      heute: 'Heute ist nichts fällig.',
      ueberfaellig: 'Nichts überfällig – alles im Griff.',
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
    const by = this.view() === 'erledigt' ? null : this.groupBy();
    const r = room(t);
    if (r && by !== 'raum') parts.push(r.label);
    if (t.rotate && t.assigned_to_name) parts.push('reihum');
    if (t.duration_minutes) parts.push(durationLabel(t.duration_minutes));
    if (t.priority !== 'mittel') parts.push(PRIORITY_LABEL[t.priority]);
    if (t.recurrence_days || t.recurrence_months) parts.push(recurrenceLabel(t.recurrence_days, t.recurrence_months));
    // Nach Tag gruppiert: die Gruppe nennt den Tag — außer ein genaues Datum sagt mehr (Diese Woche / Später)
    const groupSaysDay = by === 'tag' && ['Heute', 'Morgen'].includes(due.text);
    const showDue = !!t.due_date && !groupSaysDay && !(by === 'tag' && due.tone === 'late' && due.text === 'Gestern');
    return { due: showDue ? due.text : '', late: due.tone === 'late', parts };
  }

  constructor() {
    this.load();
    effect(() => {
      if (this.newRequest() > 0) {
        untracked(() => (this.view() === 'wiederkehrend' ? this.routineRequest.update((n) => n + 1) : this.openNew()));
      }
    });
  }

  protected load(): void {
    // Erledigte gleich mitladen: der Chip „Erledigt“ zeigt ihre Anzahl.
    forkJoin({ tasks: this.provider.getTasks(), done: this.provider.getTasks('done'), members: this.provider.getTaskLoad() }).subscribe({
      next: ({ tasks, done, members }) => {
        this.tasks.set(tasks);
        this.doneTasks.set(done);
        this.members.set(members);
        this.loadError.set(false);
        this.openTaskFromQuery(tasks);
      },
      error: () => this.loadError.set(true),
    });
  }

  /** Deep-Link (?task=<id>) aus „Verknüpft“: öffnet die Aufgabe, auch wenn sie schon erledigt ist. */
  private openTaskFromQuery(open: TaskDto[]): void {
    const id = Number(this.route.snapshot.queryParamMap.get('task'));
    if (!id) return;
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { task: null },
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
    const found = open.find((t) => t.id === id);
    if (found) return this.openEdit(found);
    this.provider.getTasks('done').subscribe({
      next: (rows) => {
        this.doneTasks.set(rows);
        const done = rows.find((t) => t.id === id);
        if (done) {
          this.view.set('erledigt');
          this.openEdit(done);
        }
      },
      error: () => undefined,
    });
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
    this.provider.reopenTask(task.id).subscribe({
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
      // Ü1: einmalige Aufgabe – einige Sekunden „Rückgängig“ (öffnet sie über den vorhandenen Endpunkt wieder)
      this.saved.emit({ message: `„${task.title}“ erledigt.`, actionLabel: 'Rückgängig', action: () => this.reopen(updated) });
    } else {
      const next = updated.due_date ? relativeDay(updated.due_date) : '';
      const who = updated.assigned_to_name && updated.rotate ? ` · ${updated.assigned_to_name} ist dran` : '';
      this.saved.emit(`„${task.title}“ erledigt · wieder fällig ${next}${who}.`);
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
