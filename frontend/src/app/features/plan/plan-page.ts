import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, computed, effect, inject, signal, untracked } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { Observable, Subscription } from 'rxjs';
import { DEMO_MODE } from '../../core/demo-context';
import { AppShell } from '../../layout/app-shell';
import { connectionErrorMessage } from '../../shared/features/connections/connections-section';
import { QuickAdd, onCaptured } from '../../shared/features/navigation/quick-add';
import { AreaTab, AreaTabs } from '../../shared/ui/data/area-tabs';
import { StateBlock } from '../../shared/ui/data/state-block';
import { DoneToggle } from '../../shared/ui/done-toggle/done-toggle';
import { AppIcon } from '../../shared/ui/icons/app-icon';
import { Feedback, SaveFeedback, feedbackAction, feedbackText } from '../../shared/ui/save-feedback/save-feedback';
import { calendarWeek, isoDay } from '../../shared/utils/dates/calendar-week';
import { PlanApi, PlanCompletion, PlanOverview, PlanTask, PlanTrip } from './plan-api.service';
import { PlanRow, addDays, areaLabel, planDays, rangeLabel, taskGroups, taskKey, taskRow, weekStart } from './plan-logic';

type View = 'woche' | 'aufgaben';
interface Ticked {
  task: PlanTask;
  undo: () => Observable<unknown>;
}

/**
 * „Plan“ (D42, V3 Stufe 3): die Woche und alle offenen Aufgaben aus Organisation, Haushalt und Reisen. Die Seite liest
 * nur; abgehakt wird im Bereich der Aufgabe (PlanCompletion). Woche und Ansicht stehen in der Adresse, damit
 * „Zurück“ und Lesezeichen stimmen.
 */
@Component({
  selector: 'app-plan-page',
  imports: [AppIcon, AppShell, AreaTabs, DoneToggle, NgTemplateOutlet, RouterLink, SaveFeedback, StateBlock],
  providers: [PlanCompletion],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './plan-page.html',
  styleUrl: './plan-page.scss',
})
export class PlanPage {
  private readonly api = inject(PlanApi);
  private readonly completion = inject(PlanCompletion);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly destroyed = inject(DestroyRef);
  protected readonly quickAdd = inject(QuickAdd);
  protected readonly base = inject(DEMO_MODE) ? '/demo' : '';

  protected readonly tabs: readonly AreaTab<View>[] = [
    { key: 'woche', label: 'Woche' },
    { key: 'aufgaben', label: 'Alle Aufgaben' },
  ];
  private readonly params = toSignal(this.route.queryParamMap, { requireSync: true });
  protected readonly view = computed<View>(() => (this.params().get('ansicht') === 'aufgaben' ? 'aufgaben' : 'woche'));
  protected readonly today = signal(isoDay(new Date()));
  protected readonly start = computed(() => weekStart(this.params().get('woche'), this.today()));
  protected readonly end = computed(() => addDays(this.start(), 6));
  protected readonly isThisWeek = computed(() => this.start() === calendarWeek(this.today()).start);
  protected readonly weekLabel = computed(() => rangeLabel(this.start(), this.end()));
  protected readonly weekNumber = computed(() => calendarWeek(this.start()).week);

  /** Antwort samt Woche: Solange eine andere lädt, stehen nie alte Termine unter neuen Tagen. */
  private readonly loaded = signal<{ start: string; data: PlanOverview } | null>(null);
  protected readonly data = computed(() => (this.loaded()?.start === this.start() ? this.loaded()!.data : null));
  protected readonly error = signal('');
  private request?: Subscription;

  /** In dieser Sitzung abgehakt: bleibt durchgestrichen stehen, damit ein Vertipper sichtbar und umkehrbar ist. */
  private readonly ticked = signal<ReadonlyMap<string, Ticked>>(new Map());
  protected readonly busy = signal<ReadonlySet<string>>(new Set());
  private readonly done = computed(() => new Set(this.ticked().keys()));
  private readonly tasks = computed(() => {
    const ticked = this.ticked();
    return [...(this.data()?.tasks ?? []).filter((t) => !ticked.has(taskKey(t))), ...[...ticked.values()].map((t) => t.task)];
  });

  protected readonly days = computed(() => {
    const data = this.data();
    // In der laufenden Woche fallen vergangene leere Tage weg, damit heute oben steht
    return data
      ? planDays(data, this.tasks(), this.done(), this.start(), this.today(), this.base).filter((d) => !this.isThisWeek() || d.date >= this.today() || d.rows.length || d.trips.length)
      : [];
  });
  protected readonly late = computed(() =>
    this.isThisWeek()
      // Was in dieser Woche überfällig wurde, steht schon an seinem Tag
      ? this.tasks().filter((t) => t.due_date && t.due_date < this.start()).map((t) => taskRow(t, this.done().has(taskKey(t)), this.today(), this.base, true))
      : [],
  );
  protected readonly groups = computed(() => taskGroups(this.tasks(), this.done(), this.today(), this.base));
  protected readonly failed = computed(() => (this.data()?.failed ?? []).map(areaLabel).join(', '));

  protected readonly notice = signal<Feedback | null>(null);
  protected readonly noticeStamp = signal(0);
  protected readonly noticeText = computed(() => feedbackText(this.notice()));
  protected readonly noticeAction = computed(() => feedbackAction(this.notice()));

  constructor() {
    effect(() => {
      this.start();
      untracked(() => this.load());
    });
    onCaptured(['organisation'], () => this.load());
  }

  protected load(): void {
    const [start, end] = [this.start(), this.end()];
    this.request?.unsubscribe();
    this.error.set('');
    this.request = this.api.overview(start, end).pipe(takeUntilDestroyed(this.destroyed)).subscribe({
      next: (data) => this.loaded.set({ start, data }),
      // Nach dem Abhaken still nachgeladen: Der gezeigte Stand bleibt brauchbar
      error: (e) => this.data() || this.error.set(connectionErrorMessage(e, 'Dein Plan konnte nicht geladen werden.')),
    });
  }

  protected select(view: View): void {
    this.go({ ansicht: view === 'aufgaben' ? view : null });
  }
  protected step(weeks: number): void {
    const start = addDays(this.start(), weeks * 7);
    this.go({ woche: start === calendarWeek(this.today()).start ? null : start });
  }
  protected toToday(): void {
    this.today.set(isoDay(new Date()));
    this.go({ woche: null });
  }
  private go(queryParams: Record<string, string | null>): void {
    this.router.navigate([], { relativeTo: this.route, queryParams, queryParamsHandling: 'merge' });
  }

  protected toggle(row: PlanRow): void {
    const task = row.task!;
    if (this.busy().has(row.key)) return;
    const ticked = this.ticked().get(row.key);
    if (ticked) this.reopen(row.key, ticked);
    else
      this.run(row.key, this.completion.complete(task), (undo) => {
        const entry = { task, undo };
        this.ticked.update((all) => new Map(all).set(row.key, entry));
        this.say({ message: `„${task.title}“ erledigt.`, actionLabel: 'Rückgängig', action: () => this.reopen(row.key, entry) });
      });
  }
  private reopen(key: string, entry: Ticked): void {
    if (this.busy().has(key)) return;
    this.run(key, entry.undo(), () => {
      this.ticked.update((all) => new Map([...all].filter(([k]) => k !== key)));
      this.loaded.update((l) => l && { ...l, data: { ...l.data, tasks: [...l.data.tasks.filter((t) => taskKey(t) !== key), entry.task] } });
      this.say(`„${entry.task.title}“ ist wieder offen.`);
    });
  }
  private run<T>(key: string, request: Observable<T>, then: (result: T) => void): void {
    this.busy.update((all) => new Set(all).add(key));
    const free = () => this.busy.update((all) => new Set([...all].filter((k) => k !== key)));
    // Bewusst nicht an die Seite gebunden: Wer gleich weitergeht, hat trotzdem abgehakt
    request.subscribe({
      next: (result) => {
        free();
        then(result);
        this.load(); // Routinen rücken weiter
      },
      error: (e) => {
        free();
        this.say(`Das hat nicht geklappt. ${connectionErrorMessage(e, 'Bitte versuche es noch einmal.')}`);
      },
    });
  }

  private say(feedback: Feedback): void {
    this.notice.set(feedback);
    this.noticeStamp.update((n) => n + 1);
  }
  protected runNotice(): void {
    const action = this.noticeAction()?.action;
    this.notice.set(null);
    action?.();
  }

  protected toggleLabel(row: PlanRow): string {
    return row.done ? `${row.title} wieder öffnen` : `${row.title} als erledigt markieren`;
  }
  protected tripRange(trip: PlanTrip): string {
    return rangeLabel(trip.start_date, trip.end_date);
  }
}
