import { ChangeDetectionStrategy, Component, DestroyRef, computed, effect, inject, input, output, signal, untracked, viewChild } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { forkJoin, map, of, switchMap } from 'rxjs';
import { AutoLinks } from '../../../shared/features/connections/auto-links';
import { Card } from '../../../shared/ui/data/card';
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
import {
  FinanceCategory, OccurrenceStatus, PaymentRule, PlannedItem, PrivateFinanceApi, RULE_FREQUENCIES, RuleFrequency, RuleOccurrence, euros,
} from '../data/private-finance-api.service';
import { addMonths, nextOccurrence } from '../shared/recurrence';
import { todayIso } from '../shared/finance-periods';

const STATUS: Record<OccurrenceStatus, { text: string; tone: StatusTone }> = {
  due: { text: 'Fällig', tone: 'warning' },
  planned: { text: 'Geplant', tone: 'neutral' },
  booked: { text: 'Bestätigt', tone: 'success' },
  skipped: { text: 'Ausgesetzt', tone: 'neutral' },
  cancelled: { text: 'Storniert', tone: 'neutral' },
};

interface RuleDraft {
  title: string;
  type: 'EXPENSE' | 'INCOME';
  amount: string;
  category: string;
  frequency: RuleFrequency;
  anchor: string;
  end: string;
  active: boolean;
}

/**
 * Finanzen › Transaktionen › Wiederkehrende Zahlungen (docs/FINANZEN_V1.md § 3.7, D21).
 * Oben, was fällig ist oder in den nächsten Wochen ansteht — „Bestätigen“ legt genau eine Transaktion an (Server
 * verhindert eine zweite), „Aussetzen“ nimmt ein Vorkommen aus der Planung. Darunter die Regeln selbst. Änderungen an
 * einer Regel wirken nur auf nicht bestätigte Zahlungen.
 */
@Component({
  selector: 'app-finance-recurring',
  standalone: true,
  imports: [AutoLinks, Card, Segmented, StateBlock, StatusLabel, Field, AppSelect, AppDatePicker, Modal, AppIcon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-card heading="Wiederkehrende Zahlungen" subtitle="Miete, Abos, Gehalt — geplant, bis du sie bestätigst" [level]="2">
      <button cardAction type="button" class="rc__add" (click)="edit(null)">Neue Zahlung</button>
      @if (loading()) {
        <app-state-block kind="loading" [rows]="3" title="Wiederkehrende Zahlungen werden geladen" />
      } @else if (error()) {
        <app-state-block kind="error" [text]="error()" (action)="load()" />
      } @else if (!rules().length) {
        <app-state-block title="Noch keine wiederkehrende Zahlung"
          text="Lege Miete, Abos oder Gehalt einmal an. Sie erscheinen dann als geplant und du bestätigst sie, wenn sie gebucht sind."
          actionLabel="Zahlung anlegen" (action)="edit(null)" />
      } @else {
        <h3 class="rc__h">Fällig und demnächst</h3>
        @if (upcoming().length) {
          <ul class="rc__list">
            @for (o of upcoming(); track o.rule + o.date) {
              <li class="rc__row" [class.is-muted]="o.status === 'skipped' || o.status === 'cancelled'">
                <span class="rc__main">
                  <span class="rc__title">{{ o.title }}</span>
                  <span class="rc__meta">{{ dateLabel(o.date) }} · {{ categoryName(o.category) }}</span>
                </span>
                <span class="rc__amount num" [class.is-income]="o.type === 'INCOME'">{{ o.type === 'INCOME' ? '+' : '−' }}{{ euro(o.amount) }}</span>
                <app-status-label [text]="status(o).text" [tone]="status(o).tone" />
                <span class="rc__actions">
                  @if (o.status === 'due' || o.status === 'planned') {
                    <button type="button" class="rc__btn rc__btn--primary" [disabled]="busy()" (click)="book(o)"
                      [attr.aria-label]="o.title + ' vom ' + dateLabel(o.date) + ' bestätigen'">Bestätigen</button>
                    <button type="button" class="rc__btn" [disabled]="busy()" (click)="skip(o)"
                      [attr.aria-label]="o.title + ' vom ' + dateLabel(o.date) + ' aussetzen'">Aussetzen</button>
                  } @else if (o.status === 'skipped') {
                    <button type="button" class="rc__btn" [disabled]="busy()" (click)="unskip(o)"
                      [attr.aria-label]="'Aussetzen von ' + o.title + ' zurücknehmen'">Zurücknehmen</button>
                  }
                </span>
              </li>
            }
          </ul>
        } @else {
          <p class="rc__empty">In den nächsten Wochen steht nichts an.</p>
        }
        <h3 class="rc__h">Deine Regeln</h3>
        <ul class="rc__list">
          @for (r of rules(); track r.id) {
            <li class="rc__row">
              <span class="rc__main">
                <span class="rc__title">{{ r.title }} @if (!r.active) { <span class="rc__paused">· pausiert</span> }</span>
                <span class="rc__meta">{{ frequencyLabel(r.frequency) }} · {{ next(r) }}</span>
              </span>
              <span class="rc__amount num" [class.is-income]="r.type === 'INCOME'">{{ r.type === 'INCOME' ? '+' : '−' }}{{ euro(r.amount) }}</span>
              <span class="rc__actions"><button type="button" class="rc__btn" (click)="edit(r)" [attr.aria-label]="r.title + ' bearbeiten'">Bearbeiten</button></span>
            </li>
          }
        </ul>
      }
      @if (notice()) { <p class="rc__notice" role="status">{{ notice() }}</p> }
    </app-card>

    <app-modal [open]="dialogOpen()" labelledBy="rc-dialog-title" [dismissOnBackdrop]="false" (closed)="dialogOpen.set(false)">
      <h2 modalHeading id="rc-dialog-title" class="rc__dialog-title">{{ editing() ? 'Zahlung bearbeiten' : 'Neue wiederkehrende Zahlung' }}</h2>
      <form class="rc__form" (submit)="$event.preventDefault(); save()" novalidate>
        <app-segmented [options]="types" [(value)]="draftType" label="Art der Zahlung" [fullWidth]="true" [highlightSelection]="true" />
        <app-field label="Name" [error]="errors()['title'] ?? ''"><input [value]="draft().title" (input)="patch('title', $any($event.target).value)" maxlength="120" placeholder="z. B. Miete" /></app-field>
        <div class="rc__two">
          <app-field label="Betrag" [error]="errors()['amount'] ?? ''"><input inputmode="decimal" [value]="draft().amount" (input)="patch('amount', $any($event.target).value)" placeholder="0,00" /></app-field>
          <app-field label="Rhythmus"><app-select [options]="frequencies" [value]="draft().frequency" (valueChange)="patch('frequency', $any($event))" /></app-field>
        </div>
        <app-field label="Kategorie" [optional]="true"><app-select [options]="categoryOptions()" [value]="draft().category" (valueChange)="patch('category', $event)" placeholder="Ohne Kategorie" /></app-field>
        <div class="rc__two">
          <app-field label="Erste Zahlung" [error]="errors()['anchor_date'] ?? ''"><app-date-picker [value]="draft().anchor" (valueChange)="patch('anchor', $event)" /></app-field>
          <app-field label="Endet am" [optional]="true" [error]="errors()['end_date'] ?? ''"><app-date-picker [value]="draft().end" (valueChange)="patch('end', $event)" [min]="draft().anchor" /></app-field>
        </div>
        @if (editing()) {
          <label class="rc__check"><input type="checkbox" [checked]="draft().active" (change)="patch('active', $any($event.target).checked)" /> Aktiv (pausiert plant nichts mehr ein)</label>
          <p class="rc__hint">Änderungen gelten nur für Zahlungen, die noch nicht bestätigt sind.</p>
        }
        <!-- Connection Engine: Fälligkeitstage freiwillig im Kalender zeigen (nur Anzeige, gebucht wird hier) -->
        <app-auto-links sourceType="PAYMENT_RULE" [sourceId]="editing()?.id ?? null" sourceLabel="Die Zahlung" />
        @if (errors()['form']) { <p class="rc__error" role="alert">{{ errors()['form'] }}</p> }
        <div class="rc__foot">
          @if (editing()) { <button type="button" class="rc__btn rc__btn--danger" [disabled]="busy()" (click)="remove()">Löschen</button> }
          <span class="rc__spacer"></span>
          <button type="button" class="finance-modal-action rc__btn" (click)="dialogOpen.set(false)"><app-icon name="close" aria-hidden="true" />Abbrechen</button>
          <button type="submit" class="finance-modal-action rc__btn rc__btn--primary" [disabled]="busy()"><app-icon name="check" aria-hidden="true" />Speichern</button>
        </div>
      </form>
    </app-modal>
  `,
  styles: `
    :host { display: block; }
    .rc__h { margin: var(--space-4) 0 var(--space-2); font-size: var(--fs-meta); font-weight: var(--fw-semibold); color: var(--text-secondary); }
    .rc__h:first-of-type { margin-top: 0; }
    .rc__list { list-style: none; margin: 0; padding: 0; }
    .rc__list li + li { border-top: var(--border-width) solid var(--border-subtle); }
    .rc__row { display: grid; grid-template-columns: minmax(0, 1fr) auto auto auto; align-items: center; gap: var(--space-3); min-height: 60px; padding: var(--space-2) 0; }
    .rc__row.is-muted .rc__title, .rc__row.is-muted .rc__amount { color: var(--text-secondary); text-decoration: line-through; }
    .rc__main { display: flex; flex-direction: column; min-width: 0; gap: 2px; }
    .rc__title { font-weight: var(--fw-semibold); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .rc__paused { font-weight: var(--fw-regular); color: var(--text-secondary); }
    .rc__meta { font-size: var(--fs-meta); color: var(--text-secondary); }
    .rc__amount { font-weight: var(--fw-semibold); white-space: nowrap; }
    .rc__amount.is-income { color: var(--success); }
    .rc__actions { display: flex; gap: var(--space-2); justify-content: flex-end; }
    .rc__empty, .rc__hint { margin: 0; font-size: var(--fs-secondary); color: var(--text-secondary); }
    .rc__notice { margin: var(--space-3) 0 0; font-size: var(--fs-secondary); color: var(--text-secondary); }
    .rc__error { margin: 0; color: var(--error); font-size: var(--fs-secondary); }
    .rc__add, .rc__btn {
      min-height: var(--button-height); padding: 0 var(--space-4); border-radius: var(--button-radius); cursor: pointer; white-space: nowrap;
      border: var(--border-width) solid var(--button-secondary-border); background: var(--button-secondary-bg); color: var(--button-secondary-fg);
      font: inherit; font-size: var(--fs-button); font-weight: var(--fw-semibold);
    }
    .rc__add:hover, .rc__btn:hover { background: var(--button-secondary-bg-hover); }
    .rc__btn--primary { background: var(--button-primary-bg); color: var(--button-primary-fg); border-color: transparent; }
    .rc__btn--primary:hover { background: var(--button-primary-bg-hover); }
    .rc__btn--danger { color: var(--error); }
    .rc__btn:disabled { opacity: var(--state-disabled-opacity); cursor: default; }
    .rc__add:focus-visible, .rc__btn:focus-visible { outline: var(--focus-ring); outline-offset: var(--focus-offset); }
    .rc__form { display: grid; gap: var(--space-4); }
    .rc__dialog-title { margin: 0; font-family: var(--font-display); font-size: var(--fs-section); }
    .rc__two { display: grid; grid-template-columns: 1fr 1fr; gap: var(--space-3); }
    .rc__check { display: flex; align-items: center; gap: var(--space-2); min-height: var(--control-height); font-size: var(--fs-secondary); }
    .rc__check input { width: 22px; height: 22px; }
    .rc__foot { display: flex; gap: var(--space-2); flex-wrap: wrap; }
    .rc__spacer { flex: 1; }
    @media (max-width: 760px) {
      .rc__row { grid-template-columns: minmax(0, 1fr) auto; }
      .rc__row app-status-label { grid-column: 1; justify-self: start; }
      .rc__actions { grid-column: 1 / -1; justify-content: stretch; }
      .rc__actions .rc__btn { flex: 1; }
      .rc__two { grid-template-columns: 1fr; }
    }
  `,
})
export class FinanceRecurring {
  private readonly api = inject(PrivateFinanceApi);
  private readonly destroyRef = inject(DestroyRef);
  readonly categories = input.required<FinanceCategory[]>();
  /** Geplante Zeile „RULE“ aus der Transaktionsliste: bestätigt dieses Vorkommen. */
  readonly confirm = input<PlannedItem | null>(null);
  readonly changed = output<string>();

  readonly rules = signal<PaymentRule[]>([]);
  readonly occurrences = signal<RuleOccurrence[]>([]);
  readonly loading = signal(true);
  readonly error = signal('');
  readonly busy = signal(false);
  readonly notice = signal('');
  readonly dialogOpen = signal(false);
  readonly editing = signal<PaymentRule | null>(null);
  readonly draft = signal<RuleDraft>(this.blank());
  readonly errors = signal<Record<string, string>>({});
  private readonly autoLinkBox = viewChild(AutoLinks);
  private readonly createKey = new SubmissionKey();
  private readonly bookKey = new SubmissionKey();

  readonly types: SegmentOption<'EXPENSE' | 'INCOME'>[] = [{ value: 'EXPENSE', label: 'Ausgabe' }, { value: 'INCOME', label: 'Einnahme' }];
  readonly frequencies: SelectOption[] = RULE_FREQUENCIES.map((f) => ({ value: f.value, label: f.label }));
  readonly categoryOptions = computed<SelectOption[]>(() => [{ value: '', label: 'Ohne Kategorie' }, ...this.categories().map((c) => ({ value: String(c.id), label: c.name, color: c.color }))]);
  readonly draftType = signal<'EXPENSE' | 'INCOME'>('EXPENSE');
  /** Fällige zuerst, dann die nächsten Wochen (ohne Bestätigte, die stehen in der Liste darüber). */
  readonly upcoming = computed(() => {
    const list = this.occurrences().filter((o) => o.status !== 'booked' && o.status !== 'cancelled');
    return [...list.filter((o) => o.status === 'due'), ...list.filter((o) => o.status !== 'due')].slice(0, 12);
  });

  constructor() {
    this.load();
    effect(() => {
      const item = this.confirm();
      if (!item || item.kind !== 'RULE' || item.source_id === null) return;
      untracked(() => {
        const match = this.occurrences().find((o) => o.rule === item.source_id && o.date === item.date);
        this.book(match ?? { rule: item.source_id!, date: item.date, title: item.title } as RuleOccurrence);
      });
    });
  }

  load() {
    const from = addMonths(todayIso().slice(0, 7) + '-01', -1);
    const to = addMonths(todayIso(), 2);
    this.loading.set(true);
    forkJoin({ rules: this.api.rules(), occurrences: this.api.occurrences(from, to) })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: ({ rules, occurrences }) => {
          // Unerwartete Antwort (kein Array) nie als Liste behandeln — sonst bräche die ganze Seite ab.
          this.rules.set(Array.isArray(rules) ? rules : []);
          this.occurrences.set(Array.isArray(occurrences) ? occurrences : []);
          this.error.set('');
          this.loading.set(false);
        },
        error: () => {
          this.error.set('Die wiederkehrenden Zahlungen konnten nicht geladen werden.');
          this.loading.set(false);
        },
      });
  }

  status(o: RuleOccurrence) {
    return STATUS[o.status];
  }
  euro(value: string) {
    return euros(value);
  }
  categoryName(id: number | null) {
    return this.categories().find((c) => c.id === id)?.name ?? 'Ohne Kategorie';
  }
  frequencyLabel(value: RuleFrequency) {
    return RULE_FREQUENCIES.find((f) => f.value === value)?.label ?? value;
  }
  dateLabel(iso: string) {
    return new Date(`${iso}T12:00:00`).toLocaleDateString('de-DE', { weekday: 'short', day: 'numeric', month: 'short' });
  }
  next(rule: PaymentRule) {
    if (!rule.active) return 'plant nichts ein';
    const day = nextOccurrence(rule.frequency, rule.anchor_date, rule.end_date, todayIso());
    return day ? `nächste am ${this.dateLabel(day)}` : 'beendet';
  }

  book(o: Pick<RuleOccurrence, 'rule' | 'date' | 'title'>) {
    this.run(this.api.bookOccurrence(o.rule, o.date, this.bookKey.for({ rule: o.rule, date: o.date })), `„${o.title}“ ist bestätigt und zählt jetzt als Transaktion.`,
      (status) => (status === 409 ? 'Diese Zahlung war schon bestätigt.' : null));
  }
  skip(o: RuleOccurrence) {
    this.run(this.api.skipOccurrence(o.rule, o.date), `„${o.title}“ am ${this.dateLabel(o.date)} ist ausgesetzt.`);
  }
  unskip(o: RuleOccurrence) {
    this.run(this.api.unskipOccurrence(o.rule, o.date), `„${o.title}“ ist wieder geplant.`);
  }

  edit(rule: PaymentRule | null) {
    this.editing.set(rule);
    this.errors.set({});
    this.createKey.reset();
    this.draft.set(rule ? {
      title: rule.title, type: rule.type, amount: formatMoneyInput(rule.amount), category: rule.category ? String(rule.category) : '',
      frequency: rule.frequency, anchor: rule.anchor_date, end: rule.end_date ?? '', active: rule.active,
    } : this.blank());
    this.draftType.set(rule?.type ?? 'EXPENSE');
    this.dialogOpen.set(true);
  }
  patch<K extends keyof RuleDraft>(key: K, value: RuleDraft[K]) {
    this.draft.update((d) => ({ ...d, [key]: value }));
  }
  save() {
    const d = this.draft();
    const amount = normalizeMoneyInput(d.amount);
    const errors: Record<string, string> = {};
    if (!d.title.trim()) errors['title'] = 'Gib der Zahlung einen Namen.';
    if (!amount || Number(amount) <= 0) errors['amount'] = 'Bitte einen Betrag über 0 eingeben.';
    if (!d.anchor) errors['anchor_date'] = 'Wann ist die erste Zahlung?';
    if (d.end && d.anchor && d.end < d.anchor) errors['end_date'] = 'Das Ende darf nicht vor der ersten Zahlung liegen.';
    this.errors.set(errors);
    if (Object.keys(errors).length) return;
    const payload = { title: d.title.trim(), type: this.draftType(), amount: amount!, category: d.category ? Number(d.category) : null,
      frequency: d.frequency, anchor_date: d.anchor, end_date: d.end || null, active: d.active, note: '' };
    const id = this.editing()?.id;
    this.busy.set(true);
    this.api.saveRule(payload, id, id ? undefined : this.createKey.for(payload)).pipe(
      // Kalender-Verbindung erst nach dem Speichern (eine neue Regel braucht zuerst ihre ID)
      switchMap((saved) => {
        const links = this.autoLinkBox();
        return links && saved?.id ? links.commit(saved.id).pipe(map(() => saved)) : of(saved);
      }),
      takeUntilDestroyed(this.destroyRef),
    ).subscribe({
      next: () => {
        this.busy.set(false);
        this.dialogOpen.set(false);
        this.after(id ? `„${payload.title}“ ist geändert.` : `„${payload.title}“ ist angelegt und erscheint als geplant.`);
      },
      error: (e) => {
        this.busy.set(false);
        const body = (e?.error ?? {}) as Record<string, string[] | string>;
        const first = (v: string[] | string | undefined) => (Array.isArray(v) ? v[0] : v) ?? '';
        this.errors.set({ title: first(body['title']), amount: first(body['amount']), anchor_date: first(body['anchor_date']),
          end_date: first(body['end_date']), form: body['detail'] ? first(body['detail']) : Object.keys(body).length ? '' : 'Speichern hat nicht geklappt. Bitte versuche es noch einmal.' });
      },
    });
  }
  remove() {
    const rule = this.editing();
    if (!rule) return;
    this.busy.set(true);
    this.api.deleteRule(rule.id).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: () => {
        this.busy.set(false);
        this.dialogOpen.set(false);
        this.after(`„${rule.title}“ ist gelöscht. Bestätigte Transaktionen bleiben erhalten.`);
      },
      error: () => {
        this.busy.set(false);
        this.errors.set({ form: 'Löschen hat nicht geklappt.' });
      },
    });
  }

  private run(request: ReturnType<PrivateFinanceApi['skipOccurrence']>, success: string, onError?: (status: number) => string | null) {
    this.busy.set(true);
    request.pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: () => {
        this.busy.set(false);
        this.after(success);
      },
      error: (e) => {
        this.busy.set(false);
        const own = onError?.(e?.status ?? 0);
        if (own) this.after(own);
        else this.notice.set(this.errorText(e) || 'Das hat nicht geklappt. Bitte versuche es noch einmal.');
      },
    });
  }
  private after(message: string) {
    this.notice.set(message);
    this.load();
    this.changed.emit(message);
  }
  private errorText(e: unknown): string {
    const body = (e as { error?: Record<string, unknown> })?.error ?? {};
    const value = Object.values(body)[0];
    return Array.isArray(value) ? String(value[0]) : typeof value === 'string' ? value : '';
  }
  private blank(): RuleDraft {
    return { title: '', type: 'EXPENSE', amount: '', category: '', frequency: 'MONTHLY', anchor: todayIso(), end: '', active: true };
  }
}
