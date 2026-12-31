import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { forkJoin, of } from 'rxjs';
import { catchError } from 'rxjs/operators';
import { DEMO_MODE } from '../../../core/demo-context';
import { AutoLinksApi } from '../../../shared/features/connections/auto-links-api.service';
import { NgTemplateOutlet } from '@angular/common';
import { NavigationV3 } from '../../../shared/features/navigation/navigation-v3';
import { Card } from '../../../shared/ui/data/card';
import { Metric } from '../../../shared/ui/data/metric';
import { SearchField } from '../../../shared/ui/data/search-field';
import { SegmentOption, Segmented } from '../../../shared/ui/data/segmented';
import { ScopeNote } from '../../../shared/ui/scope-note/scope-note';
import { StateBlock } from '../../../shared/ui/data/state-block';
import { StatusLabel, StatusTone } from '../../../shared/ui/data/status-label';
import { formatMoneyInput, normalizeMoneyInput } from '../../../shared/ui/currency/money-input';
import { AppDatePicker } from '../../../shared/ui/form/date-picker';
import { Field } from '../../../shared/ui/form/field';
import { AppSelect, SelectOption } from '../../../shared/ui/form/select';
import { AppIcon } from '../../../shared/ui/icons/app-icon';
import { Modal } from '../../../shared/ui/modal/modal';
import { SubmissionKey } from '../../../shared/utils/idempotency';
import { FolderEntryDto, FolderEntryInput } from '../../household/data/household-api.service';
import { HAUSHALT_DATA_PROVIDER } from '../../household/data/household-data-provider';
import { PaymentRule, PrivateFinanceApi, RuleOccurrence, euros } from '../data/private-finance-api.service';
import { FINANCE_CONTEXT } from '../finance-context';
import { contractTotals, monthlyCost, yearlyCost } from '../shared/contracts-finance';
import { todayIso } from '../shared/finance-periods';
import { addMonths } from '../shared/recurrence';

type StatusFilter = 'ALL' | 'RUNNING' | 'EXPIRING' | 'CANCELLED' | 'ENDED';
const CYCLE_LABEL: Record<FolderEntryDto['billing_cycle'], string> = { MONTHLY: 'monatlich', QUARTERLY: 'vierteljährlich', YEARLY: 'jährlich', ONE_TIME: 'einmalig' };
const STATUS: Record<string, { text: string; tone: StatusTone }> = {
  ACTIVE: { text: 'Läuft', tone: 'success' },
  EXPIRING: { text: 'Kündigungsfrist naht', tone: 'warning' },
  CANCELLED: { text: 'Gekündigt', tone: 'neutral' },
  ENDED: { text: 'Beendet', tone: 'neutral' },
};
const PAYMENT: Record<RuleOccurrence['status'], { text: string; tone: StatusTone }> = {
  due: { text: 'Fällig', tone: 'warning' },
  planned: { text: 'Geplant', tone: 'neutral' },
  booked: { text: 'Bestätigt', tone: 'success' },
  skipped: { text: 'Übersprungen', tone: 'neutral' },
  cancelled: { text: 'Storniert', tone: 'neutral' },
};

interface Draft {
  name: string; provider: string; category: string; cost: string; cycle: FolderEntryDto['billing_cycle'];
  start: string; end: string; noticeValue: string; noticeUnit: 'days' | 'months'; autoRenewal: boolean;
  status: 'ACTIVE' | 'CANCELLED' | 'ENDED'; lead: string; reminder: boolean;
}

/**
 * Finanzen › Verträge & Abos (D24/D27): dieselben Verträge wie Haushalt › Zuhause — eine Quelle, hier mit Kosten,
 * Fristen und Zahlungen. Angelegt und geändert wird über die Haushalts-API; „Zahlung in Finanzen planen“ verbindet den
 * Vertrag mit einer Zahlungsregel. Zahlungen: geplant · fällig · bestätigt · übersprungen · storniert; Bestätigen legt
 * genau eine Transaktion an. Kündigungserinnerung im Kalender über die Connection Engine (CONTRACT_REMINDER).
 */
@Component({
  selector: 'app-finance-contracts-tab',
  standalone: true,
  imports: [NgTemplateOutlet, Card, Metric, SearchField, Segmented, StateBlock, StatusLabel, Field, AppSelect, AppDatePicker, Modal, RouterLink, AppIcon, ScopeNote],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './finance-contracts-tab.html',
  styleUrl: './finance-contracts-tab.scss',
})
export class FinanceContractsTab {
  protected readonly navigationV3 = inject(NavigationV3).enabled;
  private readonly finance = inject(PrivateFinanceApi);
  /** Echt: Haushalts-API · Demo: Demo-Haushalt (dieselbe Quelle wie Haushalt › Zuhause). */
  private readonly household = inject(HAUSHALT_DATA_PROVIDER);
  private readonly links = inject(AutoLinksApi);
  private readonly destroyRef = inject(DestroyRef);
  protected readonly ctx = inject(FINANCE_CONTEXT);
  protected readonly demo = inject(DEMO_MODE);

  readonly contracts = signal<FolderEntryDto[]>([]);
  readonly rules = signal<PaymentRule[]>([]);
  readonly occurrences = signal<RuleOccurrence[]>([]);
  readonly loading = signal(true);
  readonly error = signal('');
  readonly busy = signal(false);
  readonly notice = signal('');
  readonly filter = signal<StatusFilter>('ALL');
  readonly query = signal('');
  readonly dialogOpen = signal(false);
  readonly editing = signal<FolderEntryDto | null>(null);
  readonly draft = signal<Draft>(this.blank());
  readonly errors = signal<Record<string, string>>({});
  private reminderLinkId: number | null = null;
  private readonly contractKey = new SubmissionKey();
  private readonly createKey = new SubmissionKey();
  private readonly bookKey = new SubmissionKey();

  readonly filters: SegmentOption<StatusFilter>[] = [
    { value: 'ALL', label: 'Alle' }, { value: 'RUNNING', label: 'Laufend' }, { value: 'EXPIRING', label: 'Frist naht' },
    { value: 'CANCELLED', label: 'Gekündigt' }, { value: 'ENDED', label: 'Beendet' },
  ];
  readonly cycles: SelectOption[] = [
    { value: 'MONTHLY', label: 'Monatlich' }, { value: 'QUARTERLY', label: 'Vierteljährlich' }, { value: 'YEARLY', label: 'Jährlich' }, { value: 'ONE_TIME', label: 'Einmalig' },
  ];
  readonly statuses: SelectOption[] = [{ value: 'ACTIVE', label: 'Aktiv' }, { value: 'CANCELLED', label: 'Gekündigt' }, { value: 'ENDED', label: 'Beendet' }];
  readonly units: SelectOption[] = [{ value: 'days', label: 'Tage' }, { value: 'months', label: 'Monate' }];
  readonly leads: SelectOption[] = [{ value: '0', label: 'Nur am Fristtag' }, { value: '7', label: '7 Tage vorher' }, { value: '14', label: '14 Tage vorher' }, { value: '30', label: '30 Tage vorher' }];

  readonly totals = computed(() => contractTotals(this.contracts()));
  readonly nextDeadline = computed(() => this.contracts()
    .filter((c) => c.cancellation_deadline && c.cancellation_deadline >= todayIso() && ['ACTIVE', 'EXPIRING'].includes(c.effective_status))
    .sort((a, b) => a.cancellation_deadline!.localeCompare(b.cancellation_deadline!))[0] ?? null);
  readonly visible = computed(() => {
    const q = this.query().trim().toLocaleLowerCase('de');
    const f = this.filter();
    return this.contracts().filter((c) =>
      (f === 'ALL' || (f === 'RUNNING' ? c.effective_status === 'ACTIVE' : c.effective_status === f)) &&
      (!q || `${c.name} ${c.provider} ${c.category}`.toLocaleLowerCase('de').includes(q)));
  });

  constructor() {
    this.load();
  }

  load() {
    const from = todayIso().slice(0, 7) + '-01';
    this.loading.set(true);
    forkJoin({
      folder: this.household.getFolder(),
      rules: this.finance.rules().pipe(catchError(() => of([] as PaymentRule[]))),
      occurrences: this.finance.occurrences(from, addMonths(from, 3)).pipe(catchError(() => of([] as RuleOccurrence[]))),
    }).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: ({ folder, rules, occurrences }) => {
        this.contracts.set((Array.isArray(folder) ? folder : []).filter((e) => e.kind === 'vertrag'));
        this.rules.set(Array.isArray(rules) ? rules.filter((r) => r.source_type === 'CONTRACT') : []);
        this.occurrences.set(Array.isArray(occurrences) ? occurrences : []);
        this.error.set('');
        this.loading.set(false);
      },
      error: () => {
        this.error.set('Deine Verträge konnten nicht geladen werden.');
        this.loading.set(false);
      },
    });
  }

  ruleOf(c: FolderEntryDto) {
    return this.rules().find((r) => String(r.source_id) === String(c.id)) ?? null;
  }
  paymentsOf(c: FolderEntryDto) {
    const rule = this.ruleOf(c);
    return rule ? this.occurrences().filter((o) => o.rule === rule.id).slice(0, 3) : [];
  }
  nextPayment(c: FolderEntryDto) {
    const rule = this.ruleOf(c);
    if (!rule) return undefined;
    return this.occurrences()
      .filter((o) => o.rule === rule.id && (o.status === 'planned' || o.status === 'due'))
      .reduce<RuleOccurrence | undefined>((first, o) => !first || o.date < first.date ? o : first, undefined);
  }
  status(c: FolderEntryDto) {
    return STATUS[c.effective_status] ?? STATUS['ACTIVE'];
  }
  payment(o: RuleOccurrence) {
    return PAYMENT[o.status];
  }
  costText(c: FolderEntryDto) {
    if (c.cost_visible === false) return 'Betrag privat';
    if (c.cost === null) return 'ohne Betrag';
    return `${euros(c.cost)} ${CYCLE_LABEL[c.billing_cycle]}`;
  }
  normalizedText(c: FolderEntryDto) {
    const m = monthlyCost(c), y = yearlyCost(c);
    if (m === null || y === null || c.billing_cycle === 'MONTHLY') return y === null ? '' : `≈ ${this.eur(y)} im Jahr`;
    return `≈ ${this.eur(m)} im Monat · ${this.eur(y)} im Jahr`;
  }
  plannable(c: FolderEntryDto) {
    return c.cost_visible !== false && !!c.cost && Number(c.cost) > 0 && c.effective_status !== 'ENDED';
  }
  euro(value: string) {
    return euros(value);
  }
  eur(value: number) {
    return euros(value.toFixed(2));
  }
  date(iso: string | null) {
    return iso ? new Date(`${iso}T12:00:00`).toLocaleDateString('de-DE', { day: 'numeric', month: 'short', year: 'numeric' }) : '';
  }
  /** Dokumente am Vertrag (Haushaltsordner, `app-attachment-field` dort). */
  documents(c: FolderEntryDto) {
    return c.attachments?.length ?? 0;
  }
  folderLink() {
    return this.demo ? '/demo/haushalt' : '/haushalt';
  }

  plan(c: FolderEntryDto) {
    this.run(this.finance.planContract(c.id), `„${c.name}“ ist in Finanzen geplant. Zahlungen erscheinen als geplant, bis du sie bestätigst.`);
  }
  unplan(c: FolderEntryDto) {
    this.run(this.finance.unplanContract(c.id), `Planung für „${c.name}“ gelöst. Bestätigte Transaktionen bleiben.`);
  }
  book(c: FolderEntryDto, o: RuleOccurrence) {
    this.run(this.finance.bookOccurrence(o.rule, o.date, this.bookKey.for({ rule: o.rule, date: o.date })), `Zahlung für „${c.name}“ bestätigt.`,
      (status) => (status === 409 ? 'Diese Zahlung war schon bestätigt.' : null));
  }
  skip(c: FolderEntryDto, o: RuleOccurrence) {
    this.run(this.finance.skipOccurrence(o.rule, o.date), `Zahlung für „${c.name}“ am ${this.date(o.date)} übersprungen.`);
  }
  unskip(c: FolderEntryDto, o: RuleOccurrence) {
    this.run(this.finance.unskipOccurrence(o.rule, o.date), `Zahlung für „${c.name}“ wieder geplant.`);
  }

  edit(c: FolderEntryDto | null) {
    this.editing.set(c);
    this.errors.set({});
    this.createKey.reset();
    this.reminderLinkId = null;
    this.draft.set(c ? {
      name: c.name, provider: c.provider, category: c.category, cost: c.cost ? formatMoneyInput(c.cost) : '', cycle: c.billing_cycle,
      start: c.start_date ?? '', end: c.end_date ?? '', noticeValue: String(c.notice_period_months ?? c.notice_period_days ?? ''),
      noticeUnit: c.notice_period_months ? 'months' : 'days', autoRenewal: c.auto_renewal,
      status: (['ACTIVE', 'CANCELLED', 'ENDED'].includes(c.status) ? c.status : 'ACTIVE') as Draft['status'],
      lead: String(c.reminder_lead_days ?? 14), reminder: false,
    } : this.blank());
    this.dialogOpen.set(true);
    if (c) {
      this.links.states('CONTRACT', c.id).pipe(takeUntilDestroyed(this.destroyRef), catchError(() => of([]))).subscribe((states) => {
        const reminder = states.find((s) => s.kind === 'CONTRACT_REMINDER');
        this.reminderLinkId = reminder?.link_id ?? null;
        this.patch('reminder', !!reminder?.link_id && reminder.status === 'ACTIVE');
      });
    }
  }
  patch<K extends keyof Draft>(key: K, value: Draft[K]) {
    this.draft.update((d) => ({ ...d, [key]: value }));
  }
  save() {
    const d = this.draft();
    const cost = d.cost.trim() ? normalizeMoneyInput(d.cost) : null;
    const errors: Record<string, string> = {};
    if (!d.name.trim()) errors['name'] = 'Gib dem Vertrag einen Namen.';
    if (d.cost.trim() && (!cost || Number(cost) < 0)) errors['cost'] = 'Bitte einen gültigen Betrag eingeben.';
    if (d.end && d.start && d.end < d.start) errors['end_date'] = 'Das Ende darf nicht vor dem Beginn liegen.';
    if (d.noticeValue && !/^\d{1,3}$/.test(d.noticeValue)) errors['notice'] = 'Bitte eine ganze Zahl eingeben.';
    if (d.reminder && (!d.end || !d.noticeValue)) errors['reminder'] = 'Für eine Erinnerung braucht der Vertrag ein Ende und eine Kündigungsfrist.';
    this.errors.set(errors);
    if (Object.keys(errors).length) return;
    const notice = d.noticeValue ? Number(d.noticeValue) : null;
    const input = {
      kind: 'vertrag', name: d.name.trim(), provider: d.provider.trim(), category: d.category.trim(), status: d.status,
      cost, billing_cycle: d.cycle, start_date: d.start || null, end_date: d.end || null,
      notice_period_days: d.noticeUnit === 'days' ? notice : null, notice_period_months: d.noticeUnit === 'months' ? notice : null,
      auto_renewal: d.autoRenewal, reminder_lead_days: Number(d.lead),
    } as unknown as FolderEntryInput;
    const editing = this.editing();
    this.busy.set(true);
    (editing ? this.household.updateFolderEntry(editing.id, input) : this.household.createFolderEntry(input, this.contractKey.for(input)))
      .pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
        next: (saved) => {
          this.contractKey.reset();
          this.afterSave(saved, editing ? `„${saved.name}“ ist gespeichert.` : `„${saved.name}“ ist angelegt — auch in Haushalt › Zuhause.`);
        },
        error: (e) => {
          this.busy.set(false);
          const body = (e?.error ?? {}) as Record<string, string[] | string>;
          const first = (v: string[] | string | undefined) => (Array.isArray(v) ? v[0] : v) ?? '';
          this.errors.set({ name: first(body['name']), cost: first(body['cost']), end_date: first(body['end_date']),
            notice: first(body['notice_period_days']) || first(body['notice_period_months']),
            form: first(body['detail']) || first(body['non_field_errors']) || (Object.keys(body).length ? '' : 'Speichern hat nicht geklappt.') });
        },
      });
  }
  remove() {
    const c = this.editing();
    if (!c) return;
    this.busy.set(true);
    this.household.deleteFolderEntry(c.id).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: () => {
        this.busy.set(false);
        this.dialogOpen.set(false);
        this.after(`„${c.name}“ ist gelöscht. Bestätigte Transaktionen bleiben erhalten.`);
      },
      error: () => {
        this.busy.set(false);
        this.errors.set({ form: 'Löschen hat nicht geklappt.' });
      },
    });
  }

  /** Nach dem Speichern: Kündigungserinnerung im Kalender (Connection Engine) an- oder ausschalten. */
  private afterSave(saved: FolderEntryDto, message: string) {
    const want = this.draft().reminder;
    const done = () => {
      this.busy.set(false);
      this.dialogOpen.set(false);
      this.after(message);
    };
    if (want && !this.reminderLinkId) {
      this.links.create('CONTRACT_REMINDER', saved.id).pipe(catchError(() => of(null))).subscribe(done);
    } else if (!want && this.reminderLinkId) {
      this.links.unlink(this.reminderLinkId).pipe(catchError(() => of(null))).subscribe(done);
    } else {
      done();
    }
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
        if (own) return this.after(own);
        const body = e?.error ?? {};
        const value = Object.values(body)[0];
        this.notice.set(Array.isArray(value) ? String(value[0]) : typeof value === 'string' ? value : 'Das hat nicht geklappt. Bitte versuche es noch einmal.');
      },
    });
  }
  private after(message: string) {
    this.notice.set(message);
    this.load();
    this.ctx.load();
  }
  private blank(): Draft {
    return { name: '', provider: '', category: '', cost: '', cycle: 'MONTHLY', start: todayIso(), end: '', noticeValue: '', noticeUnit: 'months',
      autoRenewal: true, status: 'ACTIVE', lead: '14', reminder: false };
  }
}
