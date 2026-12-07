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
import { BudgetCategory, ReisenApi, Trip, TripExpense } from '../data/travel-api.service';
import { BUDGET_COLOR, BUDGET_META, BUDGET_ORDER, localDay, parseBudgetAmount } from '../shared/travel-logic';
import { OpenCost } from '../shared/budget-logic';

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
  imports: [ReactiveFormsModule, ModalForm, Field, AppIcon, AppDatePicker, AppSelect, FxHint, AmountInput],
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
  });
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
    });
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
    if (!v.title.trim() || amount === null || amount <= 0 || !v.date || v.note.length > 240) return;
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
      ...(this.sharedTrip() ? this.splitFields(v.paid_by) : {}),
      ...(!id && source ? { [source.source]: source.id } : {}),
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
        error: (err: { error?: { booking?: string[]; event?: string[] } }) => {
          this.saving.set(false);
          // Quelle schon erfasst, storniert oder nicht mehr sichtbar: Meldung des Servers in Worten
          const sourceError = err?.error?.booking?.[0] ?? err?.error?.event?.[0];
          this.error.set(sourceError ?? (id ? 'Die Ausgabe konnte nicht gespeichert werden.' : 'Die Ausgabe konnte nicht hinzugefügt werden.'));
        },
      });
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
