import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, input, output, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Card } from '../../../shared/ui/data/card';
import { ProgressMeter } from '../../../shared/ui/data/progress-meter';
import { SegmentOption, Segmented } from '../../../shared/ui/data/segmented';
import { StateBlock } from '../../../shared/ui/data/state-block';
import { StatusLabel, StatusTone } from '../../../shared/ui/data/status-label';
import { formatMoneyInput, normalizeMoneyInput } from '../../../shared/ui/currency/money-input';
import { AppDatePicker } from '../../../shared/ui/form/date-picker';
import { Field } from '../../../shared/ui/form/field';
import { AppSelect, SelectOption } from '../../../shared/ui/form/select';
import { AppIcon } from '../../../shared/ui/icons/app-icon';
import { Modal } from '../../../shared/ui/modal/modal';
import { SubmissionKey } from '../../../shared/utils/idempotency';
import { BudgetTrip, FinanceCategory, PeriodBudget, PeriodBudgetState, PrivateFinanceApi, euros } from '../data/private-finance-api.service';
import { todayIso } from '../shared/finance-periods';
import { addDays } from '../shared/recurrence';

const STATE: Record<PeriodBudgetState, { text: string; tone: StatusTone }> = {
  ok: { text: 'Im Rahmen', tone: 'success' },
  warning: { text: 'Bald erreicht', tone: 'warning' },
  at_risk: { text: 'Mit Geplantem darüber', tone: 'warning' },
  over: { text: 'Überschritten', tone: 'error' },
  upcoming: { text: 'Beginnt später', tone: 'neutral' },
};

interface Draft {
  title: string; amount: string; start: string; end: string; categories: number[];
  source: '' | 'TRIP' | 'HOUSEHOLD'; trip: string; warn: string;
}
type TripFields = Pick<Draft, 'title' | 'start' | 'end'>;

/**
 * Finanzen › Budgets › Budgets mit eigenem Zeitraum (D28): z. B. Urlaub oder Umzug, parallel zum Monatsbudget und nie
 * dazu addiert. Verbrauch nur aus bestätigten Transaktionen (Erstattungen mindern), Geplantes heller und getrennt;
 * Status in Worten. Verlauf: aufsummierter Verbrauch gegen das gleichmäßige Tempo (Detail).
 */
@Component({
  selector: 'app-finance-period-budgets',
  standalone: true,
  imports: [Card, ProgressMeter, Segmented, StateBlock, StatusLabel, Field, AppSelect, AppDatePicker, Modal, AppIcon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-card heading="Budgets mit eigenem Zeitraum" subtitle="Urlaub, Umzug, Projekt — läuft neben dem Monatsbudget, wird nie dazugezählt">
      <button cardAction type="button" class="pb__btn" (click)="edit(null)">Budget mit Zeitraum</button>
      @if (loading()) {
        <app-state-block kind="loading" [rows]="3" title="Budgets werden geladen" />
      } @else if (error()) {
        <app-state-block kind="error" [text]="error()" (action)="load()" />
      } @else if (!budgets().length) {
        <app-state-block title="Noch kein Budget mit Zeitraum" text="Leg fest, wie viel z. B. ein Urlaub kosten darf — gezählt werden nur bestätigte Ausgaben in diesem Zeitraum."
          actionLabel="Budget anlegen" (action)="edit(null)" />
      } @else {
        <ul class="pb__list">
          @for (b of budgets(); track b.id) {
            @let f = b.figures;
            <li class="pb__item">
              <div class="pb__head">
                <div class="pb__titles">
                  <h3 class="pb__name">{{ b.title }}</h3>
                  <p class="pb__meta">{{ range(b) }}@if (b.source_label) { · {{ b.source_label }} }@if (b.categories.length) { · {{ categoryNames(b) }} } @else { · alle Ausgaben }</p>
                </div>
                <app-status-label [text]="f.finished && f.state !== 'over' ? 'Abgeschlossen im Rahmen' : state(b).text" [tone]="f.finished && f.state !== 'over' ? 'success' : state(b).tone" />
              </div>
              <app-progress-meter data-finance-chart [value]="+f.spent" [planned]="+f.planned" [max]="+b.amount" [label]="'Budget ' + b.title"
                [valueText]="euro(f.spent) + ' von ' + euro(b.amount) + ' verbraucht' + (+f.planned > 0 ? ', ' + euro(f.planned) + ' geplant' : '')" />
              <p class="pb__figures num">
                <strong>{{ +f.remaining >= 0 ? euro(f.remaining) + ' übrig' : euro(abs(f.remaining)) + ' darüber' }}</strong>
                <span>{{ euro(f.spent) }} verbraucht@if (+f.planned > 0) { · {{ euro(f.planned) }} geplant }@if (+f.refunds > 0) { · {{ euro(f.refunds) }} erstattet } · von {{ euro(b.amount) }}</span>
              </p>
              <div class="pb__actions">
                <button data-finance-chart type="button" class="pb__btn" (click)="toggle(b)" [attr.aria-expanded]="openId() === b.id" [attr.aria-controls]="'pb-detail-' + b.id">{{ openId() === b.id ? 'Verlauf ausblenden' : 'Verlauf' }}</button>
                <button type="button" class="pb__btn" (click)="edit(b)" [attr.aria-label]="b.title + ' bearbeiten'">Bearbeiten</button>
              </div>
              @if (openId() === b.id) {
                <div data-finance-chart class="pb__detail" [id]="'pb-detail-' + b.id">
                  @if (curve(); as c) {
                    <div class="pb__chartwrap">
                    <svg class="pb__chart" viewBox="0 0 300 90" preserveAspectRatio="none" role="img" [attr.aria-label]="c.summary">
                      <line x1="0" y1="90" x2="300" y2="15" class="pb__pace" vector-effect="non-scaling-stroke" />
                      <polyline [attr.points]="c.points" class="pb__line" vector-effect="non-scaling-stroke" />
                    </svg>
                    <span class="pb__dotmark" aria-hidden="true" [style.left.%]="c.dot.x / 3" [style.top.%]="c.dot.y / 0.9"></span>
                    </div>
                    <p class="pb__summary">{{ c.summary }}</p>
                    <p class="pb__legend"><span class="pb__key pb__key--line"></span>Verbrauch aufsummiert <span class="pb__key pb__key--pace"></span>gleichmäßiges Tempo</p>
                  } @else {
                    <p class="pb__summary">Noch kein Verlauf — der Zeitraum hat noch nicht begonnen.</p>
                  }
                </div>
              }
            </li>
          }
        </ul>
      }
      @if (notice()) { <p class="pb__notice" role="status">{{ notice() }}</p> }
    </app-card>

    <app-modal [open]="dialogOpen()" labelledBy="pb-dialog-title" [dismissOnBackdrop]="false" (closed)="dialogOpen.set(false)">
      <h2 modalHeading id="pb-dialog-title" class="pb__dialog-title">{{ editing() ? 'Budget bearbeiten' : 'Budget mit Zeitraum' }}</h2>
      <form class="pb__form" (submit)="$event.preventDefault(); save()" novalidate>
        <app-field label="Name" [error]="errors()['title'] ?? ''"><input [value]="draft().title" (input)="patch('title', $any($event.target).value)" maxlength="120" [placeholder]="draft().source === 'HOUSEHOLD' ? 'z. B. Umzug' : draft().source === 'TRIP' ? 'z. B. Reisebudget' : 'z. B. Urlaub Juli'" /></app-field>
        <app-field label="Betrag" [error]="errors()['amount'] ?? ''"><input inputmode="decimal" [value]="draft().amount" (input)="patch('amount', $any($event.target).value)" placeholder="0,00" /></app-field>
        <app-segmented [options]="sources" [value]="draft().source" (valueChange)="setSource($event)" label="Zuordnung" [fullWidth]="true" [highlightSelection]="true" />
        @if (draft().source === 'TRIP') {
          <app-field label="Reise" [error]="errors()['source_id'] ?? ''"><app-select [options]="tripOptions()" [value]="draft().trip" (valueChange)="chooseTrip($event)" placeholder="Reise wählen" /></app-field>
        }
        <div class="pb__two">
          <app-field label="Von"><app-date-picker [value]="draft().start" (valueChange)="patch('start', $event)" /></app-field>
          <app-field label="Bis" [error]="errors()['end_date'] ?? ''"><app-date-picker [value]="draft().end" (valueChange)="patch('end', $event)" [min]="draft().start" /></app-field>
        </div>
        <fieldset class="pb__cats">
          <legend>Kategorien <span class="pb__opt">(ohne Auswahl: alle Ausgaben)</span></legend>
          <div class="pb__chips">
            @for (c of categories(); track c.id) {
              <button type="button" class="pb__chip" [attr.aria-pressed]="draft().categories.includes(c.id)" (click)="toggleCategory(c.id)">
                <span class="pb__dot" [style.background]="c.color" aria-hidden="true"></span>{{ c.name }}
              </button>
            }
          </div>
        </fieldset>
        <app-field label="Warnen ab"><app-select [options]="warnOptions" [value]="draft().warn" (valueChange)="patch('warn', $event)" /></app-field>
        <p class="pb__hint">Gezählt werden nur bestätigte Ausgaben im Zeitraum, Erstattungen werden abgezogen. Das Monatsbudget bleibt unverändert.</p>
        @if (errors()['form']) { <p class="pb__error" role="alert">{{ errors()['form'] }}</p> }
        <div class="pb__foot">
          @if (editing()) { <button type="button" class="pb__btn pb__btn--danger" [disabled]="busy()" (click)="remove()">Löschen</button> }
          <span class="pb__spacer"></span>
          <button type="button" class="finance-modal-action pb__btn" (click)="dialogOpen.set(false)"><app-icon name="close" aria-hidden="true" />Abbrechen</button>
          <button type="submit" class="finance-modal-action pb__btn pb__btn--primary" [disabled]="busy()"><app-icon name="check" aria-hidden="true" />Speichern</button>
        </div>
      </form>
    </app-modal>
  `,
  styles: `
    :host { display: block; }
    .pb__list { list-style: none; margin: 0; padding: 0; }
    .pb__item { display: grid; gap: var(--space-3); padding: var(--space-4) 0; }
    .pb__item + .pb__item { border-top: var(--border-width) solid var(--border-subtle); }
    .pb__item:first-child { padding-top: 0; }
    .pb__head { display: flex; justify-content: space-between; align-items: flex-start; gap: var(--space-3); }
    .pb__titles { min-width: 0; }
    .pb__name { margin: 0; font-size: var(--fs-card-heading); font-weight: var(--fw-semibold); }
    .pb__meta { margin: 2px 0 0; font-size: var(--fs-meta); color: var(--text-secondary); }
    .pb__figures { display: flex; flex-wrap: wrap; gap: var(--space-1) var(--space-3); align-items: baseline; margin: 0; font-size: var(--fs-secondary); }
    .pb__figures span { color: var(--text-secondary); }
    .pb__actions { display: flex; flex-wrap: wrap; gap: var(--space-2); }
    .pb__detail { display: grid; gap: var(--space-2); padding: var(--space-3); border-radius: var(--radius-md); background: var(--surface-sunken); }
    .pb__chartwrap { position: relative; }
    .pb__chart { width: 100%; height: 96px; display: block; }
    .pb__dotmark { position: absolute; width: 10px; height: 10px; margin: -5px 0 0 -5px; border-radius: 50%; background: var(--area-fill, var(--brand-primary)); box-shadow: 0 0 0 2px var(--surface-sunken); }
    .pb__pace { stroke: var(--text-secondary); stroke-width: 1.5; stroke-dasharray: 4 4; fill: none; }
    .pb__line { stroke: var(--area-fill, var(--brand-primary)); stroke-width: 2.5; fill: none; stroke-linejoin: round; }
    .pb__summary, .pb__legend, .pb__hint, .pb__notice { margin: 0; font-size: var(--fs-secondary); color: var(--text-secondary); }
    .pb__notice { margin-top: var(--space-3); }
    .pb__legend { display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-2); font-size: var(--fs-meta); }
    .pb__key { display: inline-block; width: 16px; height: 0; border-top: 2.5px solid var(--area-fill, var(--brand-primary)); }
    .pb__key--pace { border-top: 1.5px dashed var(--text-secondary); margin-left: var(--space-2); }
    .pb__error { margin: 0; color: var(--error); font-size: var(--fs-secondary); }
    .pb__btn { min-height: var(--button-height); padding: 0 var(--space-4); border-radius: var(--button-radius); cursor: pointer; white-space: nowrap;
      border: var(--border-width) solid var(--button-secondary-border); background: var(--button-secondary-bg); color: var(--button-secondary-fg);
      font: inherit; font-size: var(--fs-button); font-weight: var(--fw-semibold); }
    .pb__btn:hover { background: var(--button-secondary-bg-hover); }
    .pb__btn--primary { background: var(--button-primary-bg); color: var(--button-primary-fg); border-color: transparent; }
    .pb__btn--primary:hover { background: var(--button-primary-bg-hover); }
    .pb__btn--danger { color: var(--error); }
    .pb__btn:disabled { opacity: var(--state-disabled-opacity); cursor: default; }
    .pb__btn:focus-visible, .pb__chip:focus-visible { outline: var(--focus-ring); outline-offset: var(--focus-offset); }
    .pb__form { display: grid; gap: var(--space-4); }
    .pb__dialog-title { margin: 0; font-family: var(--font-display); font-size: var(--fs-section); }
    .pb__two { display: grid; grid-template-columns: 1fr 1fr; gap: var(--space-3); }
    .pb__cats { margin: 0; padding: 0; border: 0; }
    .pb__cats legend { padding: 0; margin-bottom: var(--space-2); font-size: var(--fs-label); font-weight: var(--fw-bold); }
    .pb__opt { font-weight: var(--fw-regular); color: var(--text-secondary); }
    .pb__chips { display: flex; flex-wrap: wrap; gap: var(--space-2); }
    .pb__chip { display: inline-flex; align-items: center; gap: var(--space-2); min-height: var(--control-height); padding: 0 var(--space-3);
      border: var(--border-width) solid var(--border-default); border-radius: var(--radius-pill); background: var(--surface-card); color: var(--text-primary);
      font: inherit; font-size: var(--fs-secondary); cursor: pointer; }
    .pb__chip[aria-pressed='true'] { border-color: var(--text-primary); background: var(--surface-pressed); font-weight: var(--fw-semibold); }
    .pb__dot { width: 10px; height: 10px; border-radius: var(--radius-xs); }
    .pb__foot { display: flex; flex-wrap: wrap; gap: var(--space-2); }
    .pb__spacer { flex: 1; }
    @media (max-width: 760px) {
      .pb__two { grid-template-columns: 1fr; }
      .pb__actions .pb__btn { flex: 1; }
    }
  `,
})
export class FinancePeriodBudgets {
  private readonly api = inject(PrivateFinanceApi);
  private readonly destroyRef = inject(DestroyRef);
  readonly categories = input.required<FinanceCategory[]>();
  readonly changed = output<string>();

  readonly budgets = signal<PeriodBudget[]>([]);
  readonly trips = signal<BudgetTrip[]>([]);
  readonly loading = signal(true);
  readonly error = signal('');
  readonly busy = signal(false);
  readonly notice = signal('');
  readonly openId = signal<number | null>(null);
  readonly detail = signal<PeriodBudget | null>(null);
  readonly dialogOpen = signal(false);
  readonly editing = signal<PeriodBudget | null>(null);
  readonly draft = signal<Draft>(this.blank());
  readonly errors = signal<Record<string, string>>({});
  private readonly createKey = new SubmissionKey();
  private beforeTrip: TripFields | null = null;

  readonly sources: SegmentOption<'' | 'TRIP' | 'HOUSEHOLD'>[] = [{ value: '', label: 'Ohne' }, { value: 'TRIP', label: 'Reise' }, { value: 'HOUSEHOLD', label: 'Haushalt' }];
  readonly warnOptions: SelectOption[] = [{ value: '70', label: '70 % des Budgets' }, { value: '80', label: '80 % des Budgets' }, { value: '90', label: '90 % des Budgets' }, { value: '100', label: 'Erst bei 100 %' }];
  readonly tripOptions = computed<SelectOption[]>(() => this.trips().map((t) => ({ value: String(t.id), label: `${t.title} · ${this.short(t.start_date)}–${this.short(t.end_date)}` })));
  /** Verlauf als Kurve: x = Tag im Zeitraum, y = aufsummierter Verbrauch; 100 % Budget = Höhe 75 von 90, darüber Platz
   * bis 120 % (gekappt). Die gestrichelte Linie ist das gleichmäßige Tempo bis 100 % am letzten Tag. */
  readonly curve = computed(() => {
    const b = this.detail();
    const history = b?.figures.history ?? [];
    if (!b || !history.length) return null;
    const days = Math.max(1, Math.round((Date.parse(b.end_date) - Date.parse(b.start_date)) / 86_400_000));
    const top = Number(b.amount) * 1.2;
    const xy = (i: number, spent: string) => ({ x: (i / days) * 300, y: 90 - Math.min(1, Number(spent) / top) * 90 });
    const points = history.map((h, i) => { const p = xy(i, h.spent); return `${p.x.toFixed(1)},${p.y.toFixed(1)}`; }).join(' ');
    const last = history[history.length - 1];
    const dot = xy(history.length - 1, last.spent);
    // Tempo einschließlich des laufenden Tages: nach n von N Tagen sind n/N des Budgets „dran“.
    const pace = (Number(b.amount) * Math.min(history.length, days + 1)) / (days + 1);
    const diff = Number(last.spent) - pace;
    const summary = `Bis ${this.short(last.date)}: ${euros(last.spent)} verbraucht — ${Math.abs(diff) < 1 ? 'genau im Tempo' : diff > 0 ? `${euros(diff.toFixed(2))} über dem gleichmäßigen Tempo` : `${euros((-diff).toFixed(2))} unter dem gleichmäßigen Tempo`}.`;
    return { points, summary, dot };
  });

  constructor() {
    this.load();
  }

  load() {
    this.loading.set(true);
    this.api.periodBudgets().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (list) => {
        this.budgets.set(Array.isArray(list) ? list : []);
        this.error.set('');
        this.loading.set(false);
      },
      error: () => {
        this.error.set('Die Budgets mit Zeitraum konnten nicht geladen werden.');
        this.loading.set(false);
      },
    });
  }
  state(b: PeriodBudget) {
    return STATE[b.figures.state];
  }
  euro(value: string | number) {
    return euros(String(value));
  }
  abs(value: string) {
    return Math.abs(Number(value)).toFixed(2);
  }
  short(iso: string) {
    return new Date(`${iso}T12:00:00`).toLocaleDateString('de-DE', { day: 'numeric', month: 'short' });
  }
  range(b: PeriodBudget) {
    const year = (iso: string) => iso.slice(0, 4);
    return `${this.short(b.start_date)}${year(b.start_date) !== year(b.end_date) ? ' ' + year(b.start_date) : ''} – ${this.short(b.end_date)} ${year(b.end_date)}`;
  }
  categoryNames(b: PeriodBudget) {
    return b.categories.map((id) => this.categories().find((c) => c.id === id)?.name).filter(Boolean).join(', ');
  }
  toggle(b: PeriodBudget) {
    if (this.openId() === b.id) {
      this.openId.set(null);
      return;
    }
    this.openId.set(b.id);
    this.detail.set(null);
    this.api.periodBudget(b.id).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({ next: (full) => this.detail.set(full) });
  }

  edit(b: PeriodBudget | null) {
    this.editing.set(b);
    this.errors.set({});
    this.createKey.reset();
    this.beforeTrip = null;
    this.draft.set(b ? {
      title: b.title, amount: formatMoneyInput(b.amount), start: b.start_date, end: b.end_date, categories: [...b.categories],
      source: b.source_type, trip: b.source_id ? String(b.source_id) : '', warn: String(b.warn_percent),
    } : this.blank());
    this.dialogOpen.set(true);
    if (!this.trips().length) this.api.budgetTrips().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({ next: (t) => this.trips.set(Array.isArray(t) ? t : []) });
  }
  patch<K extends keyof Draft>(key: K, value: Draft[K]) {
    if (this.beforeTrip && (key === 'title' || key === 'start' || key === 'end')) {
      this.beforeTrip = { ...this.beforeTrip, [key]: value };
    }
    this.draft.update((d) => ({ ...d, [key]: value }));
  }
  setSource(value: Draft['source']) {
    const draft = this.draft();
    if (draft.source === value) return;

    const fields = draft.source === 'TRIP' ? this.beforeTrip ?? this.independentFields(draft) : {};
    this.beforeTrip = null;
    this.draft.set({ ...draft, ...fields, source: value, trip: '' });
    this.errors.update((errors) => ({ ...errors, source_id: '' }));
  }
  chooseTrip(value: string) {
    const trip = this.trips().find((t) => String(t.id) === value);
    const draft = this.draft();
    if (!trip || draft.source !== 'TRIP' || draft.trip === value) return;

    this.beforeTrip ??= this.independentFields(draft);
    this.draft.set({ ...draft, trip: value, start: trip.start_date, end: trip.end_date,
      title: this.beforeTrip.title.trim() ? this.beforeTrip.title : `Reise ${trip.title}` });
    this.errors.update((errors) => ({ ...errors, source_id: '' }));
  }
  private independentFields(draft: Draft): TripFields {
    const linked = this.trips().find((trip) => String(trip.id) === draft.trip);
    if (!linked) return { title: draft.title, start: draft.start, end: draft.end };

    // Bei gespeicherten Budgets sind nur die unverändert übernommenen Vorschläge reisegebunden.
    const defaults = this.blank();
    const usesTripDates = draft.start === linked.start_date && draft.end === linked.end_date;
    return {
      title: draft.title === `Reise ${linked.title}` ? '' : draft.title,
      start: usesTripDates ? defaults.start : draft.start,
      end: usesTripDates ? defaults.end : draft.end,
    };
  }
  toggleCategory(id: number) {
    this.draft.update((d) => ({ ...d, categories: d.categories.includes(id) ? d.categories.filter((c) => c !== id) : [...d.categories, id] }));
  }
  save() {
    const d = this.draft();
    const amount = normalizeMoneyInput(d.amount);
    const errors: Record<string, string> = {};
    if (!d.title.trim()) errors['title'] = 'Gib dem Budget einen Namen.';
    if (!amount || Number(amount) <= 0) errors['amount'] = 'Bitte einen Betrag über 0 eingeben.';
    if (!d.start || !d.end || d.end < d.start) errors['end_date'] = 'Das Ende darf nicht vor dem Beginn liegen.';
    if (d.source === 'TRIP' && !d.trip) errors['source_id'] = 'Bitte eine Reise wählen.';
    this.errors.set(errors);
    if (Object.keys(errors).length) return;
    const payload = { title: d.title.trim(), amount: amount!, start_date: d.start, end_date: d.end, categories: d.categories,
      source_type: d.source, source_id: d.source === 'TRIP' ? Number(d.trip) : null, warn_percent: Number(d.warn) };
    const id = this.editing()?.id;
    this.busy.set(true);
    this.api.savePeriodBudget(payload, id, id ? undefined : this.createKey.for(payload)).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: () => {
        this.busy.set(false);
        this.dialogOpen.set(false);
        this.after(id ? `„${payload.title}“ ist geändert.` : `„${payload.title}“ ist angelegt.`);
      },
      error: (e) => {
        this.busy.set(false);
        const body = (e?.error ?? {}) as Record<string, string[] | string>;
        const first = (v: string[] | string | undefined) => (Array.isArray(v) ? v[0] : v) ?? '';
        this.errors.set({ title: first(body['title']), amount: first(body['amount']), end_date: first(body['end_date']),
          source_id: first(body['source_id']), form: first(body['categories']) || first(body['detail']) || (Object.keys(body).length ? '' : 'Speichern hat nicht geklappt.') });
      },
    });
  }
  remove() {
    const b = this.editing();
    if (!b) return;
    this.busy.set(true);
    this.api.deletePeriodBudget(b.id).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: () => {
        this.busy.set(false);
        this.dialogOpen.set(false);
        this.after(`„${b.title}“ ist gelöscht.`);
      },
      error: () => {
        this.busy.set(false);
        this.errors.set({ form: 'Löschen hat nicht geklappt.' });
      },
    });
  }
  private after(message: string) {
    this.notice.set(message);
    this.openId.set(null);
    this.load();
    this.changed.emit(message);
  }
  private blank(): Draft {
    const today = todayIso();
    return { title: '', amount: '', start: today, end: addDays(today, 13), categories: [], source: '', trip: '', warn: '80' };
  }
}
