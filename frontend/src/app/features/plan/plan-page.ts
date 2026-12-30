import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, computed, effect, inject, signal, untracked } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { Subscription } from 'rxjs';
import { AuthService } from '../../core/auth/auth.service';
import { DEMO_MODE } from '../../core/demo-context';
import { AppShell } from '../../layout/app-shell';
import { connectionErrorMessage } from '../../shared/features/connections/connections-section';
import { QuickAdd, onCaptured } from '../../shared/features/navigation/quick-add';
import { AreaTab, AreaTabs } from '../../shared/ui/data/area-tabs';
import { SegmentOption, Segmented } from '../../shared/ui/data/segmented';
import { StateBlock } from '../../shared/ui/data/state-block';
import { DoneToggle } from '../../shared/ui/done-toggle/done-toggle';
import { AppSelect } from '../../shared/ui/form/select';
import { AppIcon } from '../../shared/ui/icons/app-icon';
import { SaveFeedback } from '../../shared/ui/save-feedback/save-feedback';
import { isoDay } from '../../shared/utils/dates/calendar-week';
import { WeekStart, monthDays, weekDays, weekStartDay, weekdayLabels } from '../organization/shared/calendar-logic';
import { PlanApi, PlanCompletion, PlanOverview, PlanTrip } from './plan-api.service';
import {
  AREAS, AREA_COLOR, PlanDay, PlanFilter, PlanGroup, PlanRow, Sharing, TaskStatus, addDays, addMonths, areaLabel, dayFrom, dayLabel, doneRow, filterPlan, fits, monthLabel,
  oneOf, planDays, rangeLabel, taskGroups, taskRow, weekNumber,
} from './plan-logic';
import { PlanMonth } from './plan-month';
import { TaskTicks, taskKey, tickLabel } from './task-ticks';

const EMPTY: PlanOverview = { items: [], tasks: [], trips: [], truncated: false, failed: [] };
const VIEWS = ['woche', 'tag', 'monat', 'aufgaben'] as const;
type View = (typeof VIEWS)[number];
const SHARINGS = ['alle', 'persoenlich', 'geteilt'] as const satisfies readonly Sharing[];
const STATUSES = ['offen', 'ueberfaellig', 'erledigt'] as const satisfies readonly TaskStatus[];

/**
 * „Plan“ (D42): Termine, Aufgaben und Reisen aus allen Bereichen als Tag, Woche, Monat oder Aufgabenliste. Die Seite
 * liest nur; abgehakt wird im Bereich der Aufgabe (PlanCompletion). Ansicht, Zeitraum und Filter stehen in der Adresse,
 * damit „Zurück“ und Lesezeichen stimmen.
 */
@Component({
  selector: 'app-plan-page',
  imports: [AppIcon, AppSelect, AppShell, AreaTabs, DoneToggle, NgTemplateOutlet, PlanMonth, RouterLink, SaveFeedback, Segmented, StateBlock],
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
  private readonly auth = inject(AuthService);
  protected readonly quickAdd = inject(QuickAdd);
  protected readonly base = inject(DEMO_MODE) ? '/demo' : '';

  protected readonly tabs: readonly AreaTab<View>[] = [
    { key: 'tag', label: 'Tag' },
    { key: 'woche', label: 'Woche' },
    { key: 'monat', label: 'Monat' },
    { key: 'aufgaben', label: 'Alle Aufgaben', short: 'Aufgaben' },
  ];
  private readonly params = toSignal(this.route.queryParamMap, { requireSync: true });
  protected readonly view = computed<View>(() => oneOf(this.params().get('ansicht'), VIEWS));
  protected readonly today = signal(isoDay(new Date()));
  private readonly weekBegins = computed<WeekStart>(() => this.auth.currentUser()?.week_start ?? 1);
  protected readonly weekdays = computed(() => weekdayLabels(this.weekBegins()));

  /** Der Tag, um den es geht: In der Woche ist es einer ihrer Tage, sonst der gewählte. */
  protected readonly day = computed(() => dayFrom(this.params().get('tag') ?? this.params().get('woche'), this.today()));
  protected readonly week = computed(() => weekDays(this.view() === 'aufgaben' ? this.today() : this.day(), this.weekBegins()));
  /** Alle Tage, die geladen werden; der Tag nimmt seine Woche mit, für die Leiste darüber */
  private readonly range = computed(() => (this.view() === 'monat' ? monthDays(new Date(`${this.day()}T12:00`), this.weekBegins()) : this.week()));
  protected readonly isNow = computed(() => {
    if (this.view() === 'woche') return this.week().includes(this.today());
    return this.view() === 'monat' ? this.day().slice(0, 7) === this.today().slice(0, 7) : this.day() === this.today();
  });
  protected readonly heading = computed(() =>
    this.view() === 'tag' ? dayLabel(this.day(), this.today()) : this.view() === 'monat' ? monthLabel(this.day()) : rangeLabel(this.week()[0], this.week()[6]),
  );
  protected readonly weekNumber = computed(() => weekNumber(this.week()[0]));
  protected readonly steps = computed(
    () => ({ tag: ['Vorheriger Tag', 'Nächster Tag', 'Heute'], woche: ['Vorherige Woche', 'Nächste Woche', 'Diese Woche'], monat: ['Vorheriger Monat', 'Nächster Monat', 'Dieser Monat'], aufgaben: ['', '', ''] })[this.view()],
  );

  // ---------- Filter ----------
  protected readonly filter = computed<PlanFilter>(() => ({ area: oneOf(this.params().get('bereich'), ['alle', ...AREAS]), sharing: oneOf(this.params().get('teilen'), SHARINGS) }));
  protected readonly status = computed<TaskStatus>(() => oneOf(this.params().get('status'), STATUSES));
  protected readonly filtered = computed(() => this.filter().area !== 'alle' || this.filter().sharing !== 'alle');
  protected readonly areaOptions = [{ value: 'alle', label: 'Alle Bereiche' }, ...AREAS.map((area) => ({ value: area, label: areaLabel(area), color: AREA_COLOR[area] }))];
  protected readonly sharingOptions = [{ value: 'alle', label: 'Alle Einträge' }, { value: 'persoenlich', label: 'Nur persönliche' }, { value: 'geteilt', label: 'Nur geteilte' }];
  protected readonly statusOptions: readonly SegmentOption<TaskStatus>[] = [{ value: 'offen', label: 'Offen' }, { value: 'ueberfaellig', label: 'Überfällig' }, { value: 'erledigt', label: 'Erledigt' }];

  /** Antwort samt Zeitraum: Solange ein anderer lädt, stehen nie alte Termine unter neuen Tagen. */
  private readonly loaded = signal<{ key: string; data: PlanOverview } | null>(null);
  private readonly wantsDone = computed(() => this.view() === 'aufgaben' && this.status() === 'erledigt');
  private readonly key = computed(() => `${this.range()[0]} ${this.range().at(-1)} ${this.wantsDone()}`);
  private readonly raw = computed(() => (this.loaded()?.key === this.key() ? this.loaded()!.data : null));
  protected readonly data = computed(() => {
    const raw = this.raw();
    return raw && filterPlan(raw, this.filter());
  });
  protected readonly error = signal('');
  private request?: Subscription;

  private readonly done = this.ticks.done;
  private readonly tasks = computed(() => {
    const ticked = this.ticks.ticked();
    const mine = [...ticked.values()].map((t) => t.task).filter((t) => fits(t, t.domain, this.filter()));
    return [...(this.data()?.tasks ?? []).filter((t) => !ticked.has(taskKey(t))), ...mine];
  });

  /** Woche und Monat; der Monat bleibt beim Laden stehen, damit Raster und Fokus nicht springen */
  protected readonly allDays = computed(() => planDays(this.data() ?? EMPTY, this.data() ? this.tasks() : [], this.done(), this.range(), this.today(), this.base));
  protected readonly days = computed(() =>
    // In der laufenden Woche fallen vergangene leere Tage weg, damit heute oben steht
    this.allDays().filter((d) => !this.isNow() || d.date >= this.today() || d.rows.length || d.trips.length),
  );
  protected readonly chosen = computed(() => this.allDays().find((d) => d.date === this.day())!);
  protected readonly late = computed(() => {
    if (!this.isNow() || (this.view() !== 'woche' && this.view() !== 'tag')) return [];
    // Was in dieser Woche überfällig wurde, steht schon an seinem Tag
    const before = this.view() === 'tag' ? this.today() : this.week()[0];
    return this.tasks().filter((t) => t.due_date && t.due_date < before).map((t) => taskRow(t, this.done().has(taskKey(t)), this.today(), this.base, true));
  });
  /** In der Tagesansicht nur die Reisen dieses Tages */
  protected readonly trips = computed(() => (this.view() === 'tag' ? this.chosen().trips : (this.data()?.trips ?? [])));
  protected readonly groups = computed<PlanGroup[]>(() => {
    if (this.status() === 'erledigt') {
      const rows = (this.data()?.done ?? []).map((t, i) => doneRow(t, i, this.base));
      return rows.length ? [{ key: 'done', label: 'In den letzten 30 Tagen', rows }] : [];
    }
    return taskGroups(this.tasks(), this.done(), this.today(), this.base, this.weekBegins()).filter((g) => this.status() === 'offen' || g.key === 'late');
  });
  protected readonly nothing = computed(() => ({ offen: 'Keine offenen Aufgaben', ueberfaellig: 'Nichts überfällig', erledigt: 'In den letzten 30 Tagen nichts erledigt' })[this.status()]);
  protected readonly failed = computed(() => (this.data()?.failed ?? []).map(areaLabel).join(', '));

  constructor() {
    this.ticks.changed = () => this.load();
    this.ticks.reopened = (task) =>
      this.loaded.update((l) => l && { ...l, data: { ...l.data, tasks: [...l.data.tasks.filter((t) => taskKey(t) !== taskKey(task)), task] } });
    effect(() => {
      this.key();
      untracked(() => this.load());
    });
    onCaptured(['organisation', 'household', 'travel'], () => this.load());
  }

  protected load(): void {
    const [key, start, end] = [this.key(), this.range()[0], this.range().at(-1)!];
    this.request?.unsubscribe();
    this.error.set('');
    this.request = this.api.overview(start, end, this.wantsDone()).pipe(takeUntilDestroyed(this.destroyed)).subscribe({
      next: (data) => this.loaded.set({ key, data }),
      // Nach dem Abhaken still nachgeladen: Der gezeigte Stand bleibt brauchbar
      error: (e) => this.raw() || this.error.set(connectionErrorMessage(e, 'Dein Plan konnte nicht geladen werden.')),
    });
  }

  protected select(view: View): void {
    // Tag und Monat merken sich den Tag, die Woche ihren Beginn: So bleibt man beim Wechseln an derselben Stelle
    const day = this.view() === 'woche' && this.isNow() ? this.today() : this.day();
    this.go({ ansicht: view === 'woche' ? null : view, status: null, ...this.at(day, view) });
  }
  protected step(by: number): void {
    const day = this.day();
    this.go(this.at(this.view() === 'monat' ? addMonths(day, by) : addDays(this.view() === 'woche' ? this.week()[0] : day, by * (this.view() === 'woche' ? 7 : 1))));
  }
  protected toToday(): void {
    this.today.set(isoDay(new Date()));
    this.go({ woche: null, tag: null });
  }
  /** Tag in der Leiste oder im Monat: kein eigener Schritt für „Zurück“ */
  protected pick(day: string): void {
    this.go(this.at(day), true);
  }
  private at(day: string, view: View = this.view()): Record<string, string | null> {
    if (view === 'aufgaben') return { tag: null, woche: null };
    if (view !== 'woche') return { woche: null, tag: day === this.today() ? null : day };
    const start = weekStartDay(day, this.weekBegins());
    return { tag: null, woche: start === weekStartDay(this.today(), this.weekBegins()) ? null : start };
  }
  /** „alle“ und „offen“ sind der Normalfall und stehen nicht in der Adresse */
  protected setFilter(name: 'bereich' | 'teilen' | 'status', value: string): void {
    this.go({ [name]: value === 'alle' || value === 'offen' ? null : value }, true);
  }
  protected resetFilter(): void {
    this.go({ bereich: null, teilen: null }, true);
  }
  private go(queryParams: Record<string, string | null>, replaceUrl = false): void {
    this.router.navigate([], { relativeTo: this.route, queryParams, queryParamsHandling: 'merge', replaceUrl });
  }

  /** „Mi“ und Zahl der Einträge für die Tagesleiste */
  protected stripName(day: PlanDay): string {
    const count = day.rows.length + day.trips.length;
    return `${day.label}, ${count === 0 ? 'nichts geplant' : count === 1 ? '1 Eintrag' : `${count} Einträge`}`;
  }
  protected tones(day: PlanDay): PlanRow['tone'][] {
    return [...new Set([...(day.trips.length ? ['travel' as const] : []), ...day.rows.map((r) => r.tone)])];
  }
  protected toggleLabel(row: PlanRow): string {
    return tickLabel(row.title, row.done);
  }
  protected tripRange(trip: PlanTrip): string {
    return rangeLabel(trip.start_date, trip.end_date);
  }
}
