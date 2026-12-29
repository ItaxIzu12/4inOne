import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, computed, effect, inject, signal, untracked } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { Subscription } from 'rxjs';
import { DEMO_MODE } from '../../core/demo-context';
import { AppShell } from '../../layout/app-shell';
import { connectionErrorMessage } from '../../shared/features/connections/connections-section';
import { QuickAdd, onCaptured } from '../../shared/features/navigation/quick-add';
import { AreaTab, AreaTabs } from '../../shared/ui/data/area-tabs';
import { StateBlock } from '../../shared/ui/data/state-block';
import { DoneToggle } from '../../shared/ui/done-toggle/done-toggle';
import { AppIcon } from '../../shared/ui/icons/app-icon';
import { SaveFeedback } from '../../shared/ui/save-feedback/save-feedback';
import { calendarWeek, isoDay } from '../../shared/utils/dates/calendar-week';
import { PlanApi, PlanCompletion, PlanOverview, PlanTrip } from './plan-api.service';
import { PlanRow, addDays, areaLabel, planDays, rangeLabel, taskGroups, taskRow, weekStart } from './plan-logic';
import { TaskTicks, taskKey, tickLabel } from './task-ticks';

type View = 'woche' | 'aufgaben';

/**
 * „Plan“ (D42, V3 Stufe 3): die Woche und alle offenen Aufgaben aus Organisation, Haushalt und Reisen. Die Seite liest
 * nur; abgehakt wird im Bereich der Aufgabe (PlanCompletion). Woche und Ansicht stehen in der Adresse, damit
 * „Zurück“ und Lesezeichen stimmen.
 */
@Component({
  selector: 'app-plan-page',
  imports: [AppIcon, AppShell, AreaTabs, DoneToggle, NgTemplateOutlet, RouterLink, SaveFeedback, StateBlock],
  providers: [PlanCompletion, TaskTicks],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './plan-page.html',
  styleUrl: './plan-page.scss',
})
export class PlanPage {
  private readonly api = inject(PlanApi);
  protected readonly ticks = inject(TaskTicks);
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

  private readonly done = this.ticks.done;
  private readonly tasks = computed(() => {
    const ticked = this.ticks.ticked();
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

  constructor() {
    this.ticks.changed = () => this.load();
    this.ticks.reopened = (task) =>
      this.loaded.update((l) => l && { ...l, data: { ...l.data, tasks: [...l.data.tasks.filter((t) => taskKey(t) !== taskKey(task)), task] } });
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

  protected toggleLabel(row: PlanRow): string {
    return tickLabel(row.title, row.done);
  }
  protected tripRange(trip: PlanTrip): string {
    return rangeLabel(trip.start_date, trip.end_date);
  }
}
