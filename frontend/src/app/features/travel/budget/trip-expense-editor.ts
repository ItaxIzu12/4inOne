import { Component, DestroyRef, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { AppIcon } from '../../../shared/ui/icons/app-icon';
import { AmountInput } from '../../../shared/ui/directives/amount-input';
import { Field } from '../../../shared/ui/form/field';
import { ModalForm } from '../../../shared/ui/form/modal-form';
import { AppDatePicker } from '../../../shared/ui/form/date-picker';
import { AppSelect, SelectOption } from '../../../shared/ui/form/select';
import { CURRENCY_OPTIONS } from '../../../shared/ui/currency/currencies';
import { FxHint } from '../../../shared/ui/currency/fx-hint';
import { SubmissionKey } from '../../../shared/utils/idempotency';
import { HomeCurrency } from '../../../core/fx/home-currency';
import { BudgetCategory, ExpenseKind, ReisenApi, Trip, TripExpense } from '../data/travel-api.service';
import { BUDGET_COLOR, BUDGET_META, BUDGET_ORDER, formatMoney, localDay, parseBudgetAmount } from '../shared/travel-logic';
import { OpenCost, refundable } from '../shared/budget-logic';
import { Segmented, SegmentOption } from '../../../shared/ui/data/segmented';

/** Eigener Kurs aus dem Feld: „0,0062“ oder „0.0062“, bis zu zehn Nachkommastellen, keine Tausenderpunkte.
 * Leer → undefined (EZB), ungültig oder ≤ 0 → null. */
export function parseRate(raw: string): number | undefined | null {
  const text = raw.trim().replace(',', '.');
  if (!text) return undefined;
  if (!/^\d+(\.\d{1,10})?$/.test(text)) return null;
  const value = Number(text);
  return value > 0 ? value : null;
}

/** Was der Dialog öffnet: neue Ausgabe (optional aus einer Buchung/einem Programmpunkt) oder eine bestehende. */
export type ExpenseEditorRequest = { expense: TripExpense; source?: undefined } | { expense?: undefined; source?: OpenCost };

/**
 * Ausgabe anlegen/bearbeiten (Reise › Budget). Aus travel.ts gelöst (07.12.2026, docs/travel/TRAVEL_DOMAIN_ARCHITECTURE.md
 * § 5; Verhalten unverändert): Betrag mit Zahlenprüfung, Währung wie bezahlt, Kategorie als Chips, bei mehreren
 * Mitreisenden „Bezahlt von“ und „Für wen“. „Als Ausgabe übernehmen“ füllt aus der Quelle vor und verknüpft sie beim
 * Anlegen (docs/travel/TRAVEL_BUDGET.md). Speichert selbst über die Reisen-API und meldet das Ergebnis.
 */
@Component({
  selector: 'app-trip-expense-editor',
  imports: [ReactiveFormsModule, ModalForm, Field, AppIcon, AppDatePicker, AppSelect, FxHint, AmountInput, Segmented],
  templateUrl: './trip-expense-editor.html',
  styleUrls: ['../trip-dialogs.scss', '../shared/trip-editor-fields.scss'],
})
export class TripExpenseEditor {
  private readonly api = inject(ReisenApi);
  private readonly destroy = inject(DestroyRef);
  private readonly fb = inject(FormBuilder);
  /** Dieselbe Absendung (z. B. nach Verbindungsfehler erneut) legt serverseitig keine zweite Ausgabe an. */
  private readonly submission = new SubmissionKey();

  readonly trip = input.required<Trip>();
  /** Ausgaben der Reise – für „Erstattung zu …“ (07.12.2026). */
  readonly expenses = input<TripExpense[]>([]);
  /** null = geschlossen */
  readonly request = input<ExpenseEditorRequest | null>(null);
  readonly saved = output<TripExpense>();
  readonly removed = output<number>();
  readonly closed = output<void>();

  readonly homeCurrency = inject(HomeCurrency).code;
  readonly currencyOptions = CURRENCY_OPTIONS;
  readonly categoryChips = BUDGET_ORDER.map((value) => ({ value, label: BUDGET_META[value].label, icon: BUDGET_META[value].icon, color: BUDGET_COLOR[value] }));

  readonly editId = computed(() => this.request()?.expense?.id);
  readonly source = computed(() => this.request()?.source ?? null);
  readonly saving = signal(false);
  readonly error = signal('');
  /** Fehler am Feld — erst nach „Speichern“, danach live (siehe Field). */
  readonly amountError = signal('');
  readonly form = this.fb.nonNullable.group({
    title: ['', [Validators.required, Validators.maxLength(120)]],
    amount: ['', Validators.required],
    currency: [''],
    date: [localDay(new Date()), Validators.required],
    category: ['SONSTIGES'],
    note: ['', Validators.maxLength(240)],
    /** Wer schuldet wem (15.11.2026): Nutzer-ID als Text, leer = nicht angegeben */
    paid_by: [''],
    // Budget & Finanzen (07.12.2026, docs/travel/TRAVEL_BUDGET_SYSTEM.md): Art, Bezug einer Erstattung, eigener Kurs
    kind: ['EXPENSE' as ExpenseKind],
    refund_of: [''],
    manual_rate: [''],
  });
  readonly kindOptions: SegmentOption<ExpenseKind>[] = [
    { value: 'EXPENSE', label: 'Ausgabe' },
    { value: 'REFUND', label: 'Erstattung' },
  ];
  readonly rateError = signal('');
  readonly isRefund = computed(() => this.value().kind === 'REFUND');
  /** Art wählbar nur bei neuen Einträgen ohne Quelle – eine Ausgabe mit Erstattungen bleibt Ausgabe (Backend prüft). */
  readonly kindChoosable = computed(() => !this.editId() && !this.source());
  /** Die Ausgabe, auf die sich die Erstattung bezieht (dann gelten deren Währung und Kategorie). */
  readonly refundTarget = computed(() => {
    const id = Number(this.value().refund_of);
    return this.isRefund() && id ? (this.expenses().find((e) => e.id === id) ?? null) : null;
  });
  readonly refundOptions = computed<SelectOption[]>(() => {
    const current = this.request()?.expense?.refund_of ?? null;
    const own = this.editId();
    return [
      { value: '', label: 'Ohne Bezug (z. B. Kaution zurück)' },
      ...this.expenses()
        .filter((e) => e.kind !== 'REFUND' && e.id !== own && (refundable(e, this.expenses()) > 0 || e.id === current))
        .map((e) => ({ value: String(e.id), label: `${e.title} · ${formatMoney(e.amount, e.currency)}` })),
    ];
  });
  /** Eigener Kurs nur bei fremder Währung (docs/travel/TRAVEL_CURRENCY_RULES.md § 4). */
  readonly foreign = computed(() => !!this.value().currency && this.value().currency !== this.trip().currency);
  readonly rateHint = computed(() => `1 ${this.value().currency} = … ${this.trip().currency}. Leer = EZB-Referenzkurs.`);
  readonly value = signal(this.form.getRawValue());
  readonly amountValue = computed(() => parseBudgetAmount(this.value().amount) || null);
  /** „Für wen“: ausgewählte Mitreisende; alle ausgewählt wird als „alle“ gespeichert (shared_with leer). */
  readonly shares = signal<number[]>([]);
  readonly sharedTrip = computed(() => this.trip().participants.length > 1);
  readonly payerOptions = computed<SelectOption[]>(() => [
    ...this.trip().participants.map((p) => ({ value: String(p.user), label: p.is_self ? `${p.display_name} (Du)` : p.display_name })),
    { value: '', label: 'Nicht angegeben' },
  ]);

  constructor() {
    this.form.valueChanges.pipe(takeUntilDestroyed(this.destroy)).subscribe(() => {
      this.value.set(this.form.getRawValue());
      this.amountError.set('');
      this.rateError.set('');
      // Erstattung zu einer Ausgabe: deren Währung und Kategorie (das Backend setzt sie ohnehin so)
      const target = this.refundTarget();
      if (target && (this.form.controls.currency.value !== target.currency || this.form.controls.category.value !== target.category)) {
        this.form.patchValue({ currency: target.currency, category: target.category });
      }
      // Währung dann gesperrt – über das Control statt [disabled] im Template (Reactive-Forms-Regel)
      const currency = this.form.controls.currency;
      if (!!target === currency.enabled) {
        if (target) currency.disable({ emitEvent: false });
        else currency.enable({ emitEvent: false });
      }
    });
    effect(() => {
      const req = this.request();
      if (req) untracked(() => this.reset(req));
    });
  }

  private reset(req: ExpenseEditorRequest): void {
    const item = req.expense;
    const trip = this.trip();
    this.form.reset({
      title: item?.title ?? '',
      amount: item ? item.amount.replace('.', ',') : '',
      // Neue Ausgabe: in der Reisewährung vorausgewählt — änderbar, wenn anders bezahlt wurde.
      currency: item?.currency ?? trip.currency ?? this.homeCurrency(),
      date: item?.date ?? localDay(new Date()),
      category: item?.category ?? 'SONSTIGES',
      note: item?.note ?? '',
      // Neue Ausgabe: „Ich“ habe bezahlt; ältere Ausgaben ohne Angabe bleiben offen, bis jemand sie zuordnet.
      paid_by: item ? (item.paid_by ? String(item.paid_by) : '') : String(trip.participants.find((p) => p.is_self)?.user ?? ''),
      kind: item?.kind ?? 'EXPENSE',
      refund_of: item?.refund_of ? String(item.refund_of) : '',
      manual_rate: item?.trip_rate_source === 'MANUAL' && item.rate_to_trip ? String(Number(item.rate_to_trip)).replace('.', ',') : '',
    });
    this.rateError.set('');
    // „Als Ausgabe übernehmen“: Titel, Betrag, Währung, Kategorie aus der Quelle; Datum = heute (bezahlt wird meist
    // beim Buchen, nicht am Reisetag) – alles änderbar.
    if (req.source) {
      this.form.patchValue({
        title: req.source.title.slice(0, 120),
        amount: req.source.amount.toFixed(2).replace('.', ','),
        currency: req.source.currency,
        category: req.source.category,
      });
    }
    const everyone = trip.participants.map((p) => p.user);
    this.shares.set(item?.shared_with?.length ? item.shared_with.filter((u) => everyone.includes(u)) : everyone);
    this.error.set('');
    this.amountError.set('');
  }

  toggleShare(user: number): void {
    const current = this.shares();
    if (current.includes(user)) {
      if (current.length > 1) this.shares.set(current.filter((u) => u !== user)); // mindestens eine Person
    } else {
      this.shares.set([...current, user]);
    }
  }

  close(): void {
    if (!this.saving()) this.closed.emit();
  }

  save(): void {
    if (this.saving()) return;
    this.form.markAllAsTouched();
    const v = this.form.getRawValue();
    const amount = parseBudgetAmount(v.amount);
    // Beschreibung und Datum prüft das Feld selbst (Pflichtfeld); der Betrag braucht die Zahlenprüfung.
    if (amount === null || amount <= 0) {
      this.amountError.set(v.amount.trim() ? 'Bitte gib einen Betrag größer als 0 ein, z. B. 45,50.' : 'Bitte gib einen Betrag ein.');
    }
    const rate = this.foreign() ? parseRate(v.manual_rate) : undefined;
    if (rate === null) this.rateError.set('Bitte gib einen Kurs größer als 0 ein, z. B. 0,0062.');
    if (!v.title.trim() || amount === null || amount <= 0 || !v.date || v.note.length > 240 || rate === null) return;
    this.saving.set(true);
    this.error.set('');
    const id = this.editId();
    const source = this.source();
    const data = {
      trip: this.trip().id,
      title: v.title.trim(),
      amount: amount.toFixed(2),
      currency: v.currency as TripExpense['currency'],
      date: v.date,
      category: v.category as BudgetCategory,
      note: v.note.trim(),
      // Neue Erstattung zu einer Ausgabe: Zahler und Personen übernimmt das Backend von der Ausgabe
      ...(this.sharedTrip() && !(this.refundTarget() && !id) ? this.splitFields(v.paid_by) : {}),
      ...(!id && source ? { [source.source]: source.id } : {}),
      kind: v.kind,
      refund_of: v.kind === 'REFUND' && v.refund_of ? Number(v.refund_of) : null,
      ...this.rateField(rate),
    };
    this.api
      .saveExpense(data, id, id ? undefined : this.submission.for(data))
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: (saved) => {
          this.saving.set(false);
          if (!id) this.submission.reset();
          this.saved.emit(saved);
        },
        error: (err: { error?: Record<string, string[] | undefined> }) => {
          this.saving.set(false);
          // Meldungen des Servers in Worten: Quelle schon erfasst/storniert, Erstattung über dem Bezahlten, Kurs …
          const e = err?.error ?? {};
          if (e['amount']?.[0]) this.amountError.set(e['amount'][0]);
          if (e['manual_rate']?.[0]) this.rateError.set(e['manual_rate'][0]);
          const message = e['booking']?.[0] ?? e['event']?.[0] ?? e['refund_of']?.[0] ?? e['currency']?.[0] ?? e['kind']?.[0];
          if (!e['amount'] && !e['manual_rate']) {
            this.error.set(message ?? (id ? 'Die Ausgabe konnte nicht gespeichert werden.' : 'Die Ausgabe konnte nicht hinzugefügt werden.'));
          }
        },
      });
  }

  categoryLabel(category: BudgetCategory): string {
    return BUDGET_META[category].label;
  }

  /** Eigener Kurs: gesetzt senden; geleert bei einem bisher eigenen Kurs → null (wieder EZB); sonst nichts senden. */
  private rateField(rate: number | null | undefined): Pick<TripExpense, 'manual_rate'> | object {
    if (rate) return { manual_rate: String(rate) };
    return this.request()?.expense?.trip_rate_source === 'MANUAL' ? { manual_rate: null } : {};
  }

  private splitFields(paidBy: string): Pick<TripExpense, 'paid_by' | 'shared_with'> {
    const everyone = this.trip().participants.map((p) => p.user);
    const shares = this.shares().filter((u) => everyone.includes(u));
    return { paid_by: paidBy ? Number(paidBy) : null, shared_with: shares.length && shares.length < everyone.length ? shares : [] };
  }

  remove(): void {
    const id = this.editId();
    if (!id || this.saving()) return;
    this.saving.set(true);
    this.api
      .removeExpense(id)
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: () => {
          this.saving.set(false);
          this.removed.emit(id);
        },
        error: () => {
          this.saving.set(false);
          this.error.set('Die Ausgabe konnte nicht gelöscht werden. Bitte versuche es erneut.');
        },
      });
  }
}
