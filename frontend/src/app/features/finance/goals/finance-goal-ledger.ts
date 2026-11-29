import { ChangeDetectionStrategy, Component, DestroyRef, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Subscription } from 'rxjs';
import { Card } from '../../../shared/ui/data/card';
import { Metric } from '../../../shared/ui/data/metric';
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
import { GoalBooking, GoalBookingInput, GoalBookingKind, PrivateFinanceApi, SavingsGoal, euros } from '../data/private-finance-api.service';
import { todayIso } from '../shared/finance-periods';
import { goalRates } from '../shared/savings-rates';

type BookKind = Exclude<GoalBookingKind, 'OPENING'>;
const KIND_LABEL: Record<GoalBookingKind, string> = { CONTRIBUTION: 'Sparbeitrag', WITHDRAWAL: 'Entnahme', CORRECTION: 'Korrektur', OPENING: 'Anfangsstand' };
const STATUS: Record<SavingsGoal['status'], { text: string; tone: StatusTone }> = {
  ACTIVE: { text: 'Aktiv', tone: 'area' }, COMPLETED: { text: 'Erreicht', tone: 'success' }, PAUSED: { text: 'Pausiert', tone: 'neutral' },
  ARCHIVED: { text: 'Archiviert', tone: 'neutral' },
};

/**
 * Finanzen › Sparziele › Sparbuch (D25): je Ziel tatsächlich Gespartes (Summe der Buchungen) neben geplanter und
 * benötigter Monatsrate; Sparbeitrag, Entnahme und Korrektur erfassen — nur Vermerke, Lumiknot bewegt kein Geld und
 * zeigt keine Bankguthaben. Sparbeiträge sind keine Ausgaben. Erreichte Ziele archivieren, archivierte zurückholen.
 */
@Component({
  selector: 'app-finance-goal-ledger',
  standalone: true,
  imports: [Card, Metric, ProgressMeter, Segmented, StateBlock, StatusLabel, Field, AppSelect, AppDatePicker, Modal, AppIcon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-card heading="Sparbuch" subtitle="Was du wirklich zurückgelegt hast — Beiträge, Entnahmen und Korrekturen als Vermerk">
      @if (!all().length) {
        <app-state-block title="Noch kein Sparziel" text="Lege oben über „Sparziel“ ein Ziel an — danach erfasst du hier Beiträge und Entnahmen." />
      } @else {
        <div class="gl__pick">
          <app-field label="Sparziel"><app-select [options]="goalOptions()" [value]="selectedId() ? '' + selectedId() : ''" (valueChange)="select($event)" /></app-field>
        </div>
        @if (selected(); as g) {
          @let r = rates();
          <div class="gl__head">
            <app-metric label="Gespart" [value]="euro(g.current_amount)" [caption]="'von ' + euro(g.target_amount) + (+r.missing > 0 ? ' · noch ' + euro(r.missing) : ' · Ziel erreicht')" tone="area" />
            <app-status-label [text]="status(g).text" [tone]="status(g).tone" />
          </div>
          <app-progress-meter data-finance-chart [value]="+g.current_amount" [max]="+g.target_amount" [label]="'Sparziel ' + g.title" [valueText]="euro(g.current_amount) + ' von ' + euro(g.target_amount) + ' gespart'" />
          <dl class="gl__rates">
            <div><dt>Geplante Monatsrate</dt><dd class="num">{{ g.monthly_amount ? euro(g.monthly_amount) + ' / Monat' : 'keine' }}</dd></div>
            <div><dt>Benötigt pro Monat</dt><dd class="num">{{ r.required_monthly ? euro(r.required_monthly) + ' / Monat' : (g.target_date ? '—' : 'ohne Zieltermin') }}</dd></div>
            <div><dt>Einschätzung</dt><dd>{{ verdict(g) }}</dd></div>
          </dl>
          <div class="gl__actions">
            @if (g.status === 'ARCHIVED') {
              <button type="button" class="gl__btn gl__btn--primary" [disabled]="busy()" (click)="setStatus(g, 'ACTIVE')">Aus dem Archiv holen</button>
            } @else {
              <button type="button" class="gl__btn gl__btn--primary" (click)="openBook('CONTRIBUTION')">Sparbeitrag erfassen</button>
              <button type="button" class="gl__btn" [disabled]="+g.current_amount <= 0" (click)="openBook('WITHDRAWAL')">Entnahme</button>
              <button type="button" class="gl__btn" (click)="openBook('CORRECTION')">Stand korrigieren</button>
              <button type="button" class="gl__btn" (click)="editGoal.emit(g)">Sparrate bearbeiten</button>
              <button type="button" class="gl__btn" [disabled]="busy()" (click)="setStatus(g, 'ARCHIVED')">Archivieren</button>
            }
          </div>
          <h3 class="gl__h">Verlauf</h3>
          @if (bookings().length) {
            <ul class="gl__list">
              @for (b of bookings().slice(0, showAll() ? 200 : 6); track b.id) {
                <li class="gl__row">
                  <span class="gl__main"><span class="gl__kind">{{ kindLabel(b.kind) }}</span><span class="gl__meta">{{ date(b.date) }}@if (b.note) { · {{ b.note }} }</span></span>
                  <span class="gl__amount num" [class.is-plus]="+b.amount > 0">{{ +b.amount > 0 ? '+' : '−' }}{{ euro(abs(b.amount)) }}</span>
                  <span class="gl__balance num">Stand {{ euro(b.balance) }}</span>
                </li>
              }
            </ul>
            @if (bookings().length > 6 && !showAll()) {
              <button type="button" class="gl__btn gl__more" (click)="showAll.set(true)">Alle {{ bookings().length }} Buchungen anzeigen</button>
            }
          } @else {
            <p class="gl__note">Noch keine Buchung.</p>
          }
        }
      }
      @if (archived().length) {
        <details class="gl__archive">
          <summary>Archiv ({{ archived().length }})</summary>
          <ul class="gl__list">
            @for (a of archived(); track a.id) {
              <li class="gl__row"><span class="gl__main"><span class="gl__kind">{{ a.title }}</span><span class="gl__meta">{{ euro(a.current_amount) }} von {{ euro(a.target_amount) }}</span></span>
                <button type="button" class="gl__btn" (click)="selectGoal(a)" [attr.aria-label]="a.title + ' ansehen'">Ansehen</button></li>
            }
          </ul>
        </details>
      }
      @if (notice()) { <p class="gl__note" role="status">{{ notice() }}</p> }
    </app-card>

    <app-modal [open]="dialogOpen()" labelledBy="gl-dialog-title" [dismissOnBackdrop]="false" (closed)="dialogOpen.set(false)">
      <h2 modalHeading id="gl-dialog-title" class="gl__title">{{ selected()?.title }}</h2>
      <form class="gl__form" (submit)="$event.preventDefault(); save()" novalidate>
        <app-segmented [options]="kinds" [value]="kind()" (valueChange)="changeKind($event)" label="Art der Buchung" [fullWidth]="true" [highlightSelection]="true" />
        <app-field [label]="kind() === 'CORRECTION' ? 'Neuer Sparstand in EUR' : 'Betrag'"
          [hint]="kind() === 'CORRECTION' ? 'Aktueller Stand: ' + euro(selected()?.current_amount ?? '0') + '. Im Verlauf wird die Differenz festgehalten.' : kind() === 'CONTRIBUTION' ? 'Einmaliger Beitrag zu diesem Sparziel. Deine Monatsrate legst du im Sparziel fest.' : ''"
          [error]="errors()['amount'] ?? ''">
          <input inputmode="decimal" [value]="amount()" (input)="amount.set($any($event.target).value)" placeholder="0,00" />
        </app-field>
        <app-field label="Datum" [error]="errors()['date'] ?? ''"><app-date-picker [value]="day()" (valueChange)="day.set($event)" [max]="today" /></app-field>
        <app-field label="Notiz" [optional]="true"><input [value]="note()" (input)="note.set($any($event.target).value)" maxlength="160" placeholder="z. B. Bonus" /></app-field>
        <p class="gl__hint">Nur ein Vermerk für deine Übersicht — Lumiknot bewegt kein Geld. Sparbeiträge zählen nicht als Ausgabe.</p>
        @if (errors()['form']) { <p class="gl__error" role="alert">{{ errors()['form'] }}</p> }
        <div class="gl__foot">
          <span class="gl__spacer"></span>
          <button type="button" class="finance-modal-action gl__btn" (click)="dialogOpen.set(false)"><app-icon name="close" aria-hidden="true" />Abbrechen</button>
          <button type="submit" class="finance-modal-action gl__btn gl__btn--primary" [disabled]="busy()"><app-icon name="check" aria-hidden="true" />Speichern</button>
        </div>
      </form>
    </app-modal>
  `,
  styles: `
    :host { display: block; }
    .gl__pick { max-width: 420px; margin-bottom: var(--space-4); }
    .gl__head { display: flex; justify-content: space-between; align-items: flex-start; gap: var(--space-3); margin-bottom: var(--space-3); }
    .gl__rates { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: var(--space-3); margin: var(--space-4) 0; }
    .gl__rates dt { font-size: var(--fs-meta); color: var(--text-secondary); }
    .gl__rates dd { margin: 2px 0 0; font-weight: var(--fw-semibold); font-size: var(--fs-secondary); }
    .gl__actions, .gl__foot { display: flex; flex-wrap: wrap; gap: var(--space-2); }
    .gl__h { margin: var(--space-5) 0 var(--space-2); font-size: var(--fs-meta); font-weight: var(--fw-semibold); color: var(--text-secondary); }
    .gl__list { list-style: none; margin: 0; padding: 0; }
    .gl__list li + li { border-top: var(--border-width) solid var(--border-subtle); }
    .gl__row { display: grid; grid-template-columns: minmax(0, 1fr) auto auto; align-items: center; gap: var(--space-3); min-height: 52px; padding: var(--space-1) 0; }
    .gl__main { display: flex; flex-direction: column; min-width: 0; }
    .gl__kind { font-weight: var(--fw-semibold); }
    .gl__meta, .gl__balance { font-size: var(--fs-meta); color: var(--text-secondary); }
    .gl__amount { font-weight: var(--fw-semibold); }
    .gl__amount.is-plus { color: var(--success); }
    .gl__more { margin-top: var(--space-2); }
    .gl__archive { margin-top: var(--space-5); }
    .gl__archive summary { min-height: var(--control-height); display: flex; align-items: center; cursor: pointer; font-weight: var(--fw-semibold); }
    .gl__archive summary:focus-visible { outline: var(--focus-ring); outline-offset: var(--focus-offset); }
    .gl__note, .gl__hint { margin: var(--space-3) 0 0; font-size: var(--fs-secondary); color: var(--text-secondary); }
    .gl__error { margin: 0; color: var(--error); font-size: var(--fs-secondary); }
    .gl__btn { min-height: var(--button-height); padding: 0 var(--space-4); border-radius: var(--button-radius); cursor: pointer; white-space: nowrap;
      border: var(--border-width) solid var(--button-secondary-border); background: var(--button-secondary-bg); color: var(--button-secondary-fg);
      font: inherit; font-size: var(--fs-button); font-weight: var(--fw-semibold); }
    .gl__btn:hover { background: var(--button-secondary-bg-hover); }
    .gl__btn--primary { background: var(--button-primary-bg); color: var(--button-primary-fg); border-color: transparent; }
    .gl__btn--primary:hover { background: var(--button-primary-bg-hover); }
    .gl__btn:disabled { opacity: var(--state-disabled-opacity); cursor: default; }
    .gl__btn:focus-visible { outline: var(--focus-ring); outline-offset: var(--focus-offset); }
    .gl__form { display: grid; gap: var(--space-4); }
    .gl__title { margin: 0; font-family: var(--font-display); font-size: var(--fs-section); }
    .gl__spacer { flex: 1; }
    @media (max-width: 760px) {
      .gl__rates { grid-template-columns: 1fr; }
      .gl__row { grid-template-columns: minmax(0, 1fr) auto; }
      .gl__balance { grid-column: 1 / -1; }
      .gl__actions .gl__btn { flex: 1 1 calc(50% - var(--space-2)); }
    }
  `,
})
export class FinanceGoalLedger {
  private readonly api = inject(PrivateFinanceApi);
  private readonly destroyRef = inject(DestroyRef);
  /** Die Ziele des angezeigten Monats (ohne Archiv). */
  readonly goals = input.required<SavingsGoal[]>();
  readonly changed = output<string>();
  readonly editGoal = output<SavingsGoal>();

  readonly archived = signal<SavingsGoal[]>([]);
  readonly selectedId = signal<number | null>(null);
  readonly current = signal<SavingsGoal | null>(null);
  readonly bookings = signal<GoalBooking[]>([]);
  readonly showAll = signal(false);
  readonly busy = signal(false);
  readonly notice = signal('');
  readonly dialogOpen = signal(false);
  readonly kind = signal<BookKind>('CONTRIBUTION');
  readonly amount = signal('');
  readonly day = signal(todayIso());
  readonly note = signal('');
  readonly errors = signal<Record<string, string>>({});
  readonly today = todayIso();
  private readonly key = new SubmissionKey();
  private bookingRequest?: Subscription;

  readonly kinds: SegmentOption<BookKind>[] = [{ value: 'CONTRIBUTION', label: 'Sparbeitrag' }, { value: 'WITHDRAWAL', label: 'Entnahme' }, { value: 'CORRECTION', label: 'Korrektur' }];
  readonly all = computed(() => [...this.goals(), ...this.archived()]);
  readonly goalOptions = computed<SelectOption[]>(() => this.all().map((g) => ({ value: String(g.id), label: g.status === 'ARCHIVED' ? `${g.title} (Archiv)` : g.title })));
  readonly selected = computed(() => this.current() ?? this.all().find((g) => g.id === this.selectedId()) ?? null);
  readonly rates = computed(() => { const g = this.selected()!; return g.rates ?? goalRates(g); });

  constructor() {
    this.loadArchive();
    effect(() => {
      const list = this.goals();
      untracked(() => {
        if (this.selectedId() === null && list.length) this.selectGoal(list[0]);
        else if (this.selectedId() !== null) {
          const fresh = list.find((g) => g.id === this.selectedId());
          if (fresh) this.current.set(fresh);
        }
      });
    });
  }

  euro(value: string | number) { return euros(String(value)); }
  abs(value: string) { return Math.abs(Number(value)).toFixed(2); }
  kindLabel(kind: GoalBookingKind) { return KIND_LABEL[kind]; }
  status(g: SavingsGoal) { return STATUS[g.status]; }
  date(iso: string) { return new Date(`${iso}T12:00:00`).toLocaleDateString('de-DE', { day: 'numeric', month: 'short', year: 'numeric' }); }
  verdict(g: SavingsGoal) {
    const r = this.rates();
    if (g.status === 'COMPLETED' || +r.missing === 0) return 'Ziel erreicht';
    if (g.status === 'ARCHIVED') return 'Archiviert — bindet nichts';
    if (g.status === 'PAUSED') return 'Pausiert — bindet nichts';
    if (r.on_track === null) return g.target_date ? 'Trage eine Sparrate ein, um es einzuschätzen' : 'Ohne Zieltermin keine Einschätzung';
    return r.on_track ? 'Die geplante Rate reicht' : `Es fehlen ${this.euro((+r.required_monthly! - +(g.monthly_amount ?? 0)).toFixed(2))} pro Monat`;
  }

  select(value: string) {
    const goal = this.all().find((g) => String(g.id) === value);
    if (goal) this.selectGoal(goal);
  }
  selectGoal(goal: SavingsGoal) {
    if (this.busy()) return;
    if (this.selectedId() !== goal.id) {
      this.bookings.set([]);
      this.notice.set('');
    }
    this.selectedId.set(goal.id);
    this.current.set(goal);
    this.showAll.set(false);
    this.loadBookings(goal.id);
  }
  openBook(kind: BookKind) {
    this.kind.set(kind);
    this.amount.set(kind === 'CORRECTION' ? formatMoneyInput(this.selected()?.current_amount ?? '0.00') : '');
    this.day.set(todayIso());
    this.note.set('');
    this.errors.set({});
    this.key.reset();
    this.dialogOpen.set(true);
  }
  changeKind(kind: BookKind) {
    const previous = this.kind();
    if (kind === previous || this.busy()) return;
    if (kind === 'CORRECTION' || previous === 'CORRECTION') {
      this.amount.set(kind === 'CORRECTION' ? formatMoneyInput(this.selected()?.current_amount ?? '0.00') : '');
    }
    this.kind.set(kind);
    this.errors.set({});
  }
  save() {
    const goal = this.selected();
    if (!goal || this.busy()) return;
    const kind = this.kind();
    const value = normalizeMoneyInput(this.amount());
    if (value === null || (kind !== 'CORRECTION' && Number(value) <= 0)) {
      this.errors.set({ amount: kind === 'CORRECTION' ? 'Bitte einen gültigen Sparstand eingeben.' : 'Bitte einen Betrag über 0 eingeben.' });
      return;
    }
    if (kind === 'CORRECTION' && Number(value) > Number(goal.target_amount)) {
      this.errors.set({ amount: 'Der Sparstand darf den Zielbetrag nicht überschreiten.' });
      return;
    }
    if (kind === 'CORRECTION' && Number(value) === Number(goal.current_amount)) {
      this.errors.set({ amount: 'Der Sparstand ist unverändert.' });
      return;
    }
    const details = { date: this.day(), note: this.note().trim() };
    const body: GoalBookingInput = kind === 'CORRECTION' ? { kind, new_balance: value, ...details } : { kind, amount: value, ...details };
    this.busy.set(true);
    this.api.bookGoal(goal.id, body, this.key.for({ goal: goal.id, ...body })).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (updated) => {
        this.busy.set(false);
        this.dialogOpen.set(false);
        this.current.set(updated);
        this.loadBookings(goal.id);
        const label = KIND_LABEL[body.kind];
        this.after(updated.status === 'COMPLETED' && goal.status !== 'COMPLETED' ? `${label} erfasst — „${goal.title}“ ist erreicht.` : `${label} für „${goal.title}“ erfasst.`);
      },
      error: (e) => {
        this.busy.set(false);
        const err = (e?.error ?? {}) as Record<string, string[] | string>;
        const first = (v: string[] | string | undefined) => (Array.isArray(v) ? v[0] : v) ?? '';
        this.errors.set({ amount: first(err['amount']), date: first(err['date']), form: first(err['detail']) || first(err['kind']) || (Object.keys(err).length ? '' : 'Speichern hat nicht geklappt.') });
      },
    });
  }
  setStatus(goal: SavingsGoal, status: 'ACTIVE' | 'ARCHIVED') {
    this.busy.set(true);
    this.api.save('goals', { status }, goal.id).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (updated) => {
        this.busy.set(false);
        this.current.set({ ...(updated as SavingsGoal), rates: goalRates(updated as SavingsGoal) });
        this.loadArchive();
        this.after(status === 'ARCHIVED' ? `„${goal.title}“ ist archiviert und bindet nichts mehr.` : `„${goal.title}“ ist wieder aktiv.`);
      },
      error: () => {
        this.busy.set(false);
        this.notice.set('Das hat nicht geklappt. Bitte versuche es noch einmal.');
      },
    });
  }

  private loadArchive() {
    this.api.archivedGoals().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({ next: (list) => this.archived.set(Array.isArray(list) ? list : []), error: () => this.archived.set([]) });
  }
  private loadBookings(id: number) {
    // Nur echte Buchungen übernehmen (Art, Betrag, Stand) — eine unerwartete Antwort darf die Ansicht nicht stören.
    const valid = (b: GoalBooking) => !!b && typeof b.kind === 'string' && typeof b.amount === 'string' && typeof b.balance === 'string';
    this.bookingRequest?.unsubscribe();
    this.bookingRequest = this.api.goalBookings(id).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (list) => this.bookings.set(Array.isArray(list) ? list.filter(valid) : []),
      error: () => this.bookings.set([]),
    });
  }
  private after(message: string) {
    this.notice.set(message);
    this.changed.emit(message);
  }
}
