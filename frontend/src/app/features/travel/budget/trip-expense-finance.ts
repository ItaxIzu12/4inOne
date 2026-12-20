import { Component, DestroyRef, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormBuilder, ReactiveFormsModule } from '@angular/forms';
import { AppIcon } from '../../../shared/ui/icons/app-icon';
import { AppDatePicker } from '../../../shared/ui/form/date-picker';
import { Field } from '../../../shared/ui/form/field';
import { ModalForm } from '../../../shared/ui/form/modal-form';
import {
  ConnectionsApi,
  FinanceBookingTx,
  TripExpenseBookingState,
  TripExpenseFinance as FinanceState,
} from '../../../shared/features/connections/connections-api.service';
import { Trip, TripExpense } from '../data/travel-api.service';
import { formatMoney } from '../shared/travel-logic';

type ApiError = { status?: number; error?: { detail?: string } | Record<string, string[] | string> };
const AMOUNT = /^\d{1,6}([.,]\d{1,2})?$/;

function message(err: ApiError, fallback: string): string {
  const body = err?.error as Record<string, unknown> | undefined;
  const first = body ? (body['detail'] ?? Object.values(body)[0]) : null;
  return (Array.isArray(first) ? String(first[0]) : typeof first === 'string' ? first : '') || fallback;
}

/**
 * „In deine Finanzen“ unter Reise › Budget (Reisen V2 E11, docs/DECISIONS.md D36): wer eine Ausgabe bezahlt hat,
 * übernimmt sie als eigene Ausgabe in Euro – oder verknüpft sie mit einer schon vorhandenen Buchung. Eine erhaltene
 * Erstattung wird eine Erstattung in Finanzen (Travel TC1, 18.12.2026). Nie automatisch, nie doppelt (Backend
 * connections/trip_finance.py), nur die eigene Person sieht, was gebucht ist.
 */
@Component({
  selector: 'app-trip-expense-finance',
  imports: [AppIcon, AppDatePicker, Field, ModalForm, ReactiveFormsModule],
  templateUrl: './trip-expense-finance.html',
  styleUrls: ['../shared/trip-common.scss', './trip-budget.scss', './trip-expense-finance.scss'],
})
export class TripExpenseFinanceCard {
  private readonly api = inject(ConnectionsApi);
  private readonly destroy = inject(DestroyRef);
  private readonly fb = inject(FormBuilder);

  readonly trip = input.required<Trip>();
  readonly expenses = input.required<TripExpense[]>();

  readonly states = signal<Record<string, TripExpenseBookingState>>({});
  readonly loaded = signal(false);
  readonly loadError = signal(false);
  /** Meine Ausgaben und Erstattungen (ich habe bezahlt bzw. bekommen), neueste zuerst */
  readonly mine = computed(() =>
    [...this.expenses()].filter((e) => this.states()[e.id]?.can_book).sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id),
  );
  readonly bookedCount = computed(() => this.mine().filter((e) => this.states()[e.id]?.booking).length);
  readonly showAll = signal(false);
  readonly shown = computed(() => (this.showAll() ? this.mine() : this.mine().slice(0, 5)));

  constructor() {
    // Neu laden, wenn sich Reise oder Ausgaben ändern (anlegen, bearbeiten, löschen)
    effect(() => {
      const id = this.trip().id;
      this.expenses();
      untracked(() => this.load(id));
    });
  }

  load(tripId = this.trip().id): void {
    this.api.tripFinanceStates(tripId).pipe(takeUntilDestroyed(this.destroy)).subscribe({
      next: (r) => {
        this.states.set(r.expenses);
        this.loaded.set(true);
        this.loadError.set(false);
      },
      error: () => {
        this.loaded.set(true);
        this.loadError.set(true);
      },
    });
  }

  booking(e: TripExpense): TripExpenseBookingState['booking'] {
    return this.states()[e.id]?.booking ?? null;
  }
  isRefund(e: TripExpense | null): boolean {
    return e?.kind === 'REFUND';
  }
  /** Hinweis unter dem Formular: wohin die Buchung in Finanzen geht */
  readonly bookingNote = computed(() => {
    const e = this.open();
    if (!this.isRefund(e)) return 'Kategorie „Reisen“, Herkunft „Aus einer Reise“. Nur du siehst die Buchung.';
    const of = this.detail()?.refund_of;
    if (of) {
      const category = of.category ? `, Kategorie „${of.category}“` : '';
      return `Als Erstattung zu deiner Buchung über ${this.euro(of.amount)} vom ${this.shortDate(of.date)}${category}. Sie mindert die Ausgaben dieser Kategorie. Nur du siehst die Buchung.`;
    }
    return 'Als Erstattung in der Kategorie „Reisen“. Sie mindert deine Ausgaben, Herkunft „Aus einer Reise“. Nur du siehst die Buchung.';
  });
  original(e: TripExpense): string {
    return formatMoney(e.amount, e.currency || this.trip().currency);
  }
  euro(value: string): string {
    return formatMoney(value, 'EUR');
  }
  shortDate(iso: string): string {
    return new Date(`${iso}T12:00`).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' });
  }

  // ---------- Dialog ----------
  readonly open = signal<TripExpense | null>(null);
  readonly detail = signal<FinanceState | null>(null);
  readonly saving = signal(false);
  readonly error = signal('');
  readonly submitted = signal(false);
  readonly form = this.fb.nonNullable.group({ amount: [''], date: [''], description: [''] });
  readonly sourceNote = computed(() => {
    const d = this.detail();
    if (!d) return '';
    switch (d.amount_source) {
      case 'SNAPSHOT': return 'Umgerechnet mit dem Kurs vom Tag der Ausgabe. Passe den Betrag an, wenn deine Bank anders abgerechnet hat.';
      case 'CURRENT': return 'Umgerechnet mit dem heutigen Richtkurs. Trag am besten den Betrag aus deinem Kontoauszug ein.';
      case 'NONE': return 'Für diese Währung liegt kein Kurs vor. Trag den Betrag in Euro aus deinem Kontoauszug ein.';
      default: return '';
    }
  });

  start(e: TripExpense): void {
    this.open.set(e);
    this.detail.set(null);
    this.error.set('');
    this.submitted.set(false);
    this.form.reset({ amount: '', date: e.date, description: `${this.trip().title}: ${e.title}`.slice(0, 255) });
    this.api.tripExpenseFinance(e.id).pipe(takeUntilDestroyed(this.destroy)).subscribe({
      next: (d) => {
        this.detail.set(d);
        this.form.patchValue({ amount: d.amount_eur ?? '', date: d.date, description: d.description });
      },
      error: (err: ApiError) => this.error.set(message(err, 'Die Ausgabe konnte nicht geladen werden.')),
    });
  }
  close(): void {
    this.open.set(null);
  }
  amountError(): string {
    const v = this.form.controls.amount.value.trim();
    if (!this.submitted()) return '';
    if (!v) return 'Bitte gib den Betrag in Euro an.';
    if (!AMOUNT.test(v) || Number(v.replace(',', '.')) <= 0) return 'Bitte einen Betrag wie 84,50 angeben.';
    return '';
  }
  confirm(): void {
    const e = this.open();
    if (!e || this.saving()) return;
    this.submitted.set(true);
    const v = this.form.getRawValue();
    if (this.amountError() || !v.date) {
      if (!v.date) this.error.set('Bitte wähle ein Datum.');
      return;
    }
    this.send(e, { amount: v.amount.trim().replace(',', '.'), date: v.date, description: v.description.trim() });
  }
  link(e: TripExpense, tx: FinanceBookingTx): void {
    if (this.saving()) return;
    this.send(e, { transaction: tx.id });
  }
  private send(e: TripExpense, body: Parameters<ConnectionsApi['bookTripExpense']>[1]): void {
    this.saving.set(true);
    this.error.set('');
    this.api.bookTripExpense(e.id, body).pipe(takeUntilDestroyed(this.destroy)).subscribe({
      next: (state) => {
        this.saving.set(false);
        this.states.update((s) => ({ ...s, [e.id]: state }));
        this.open.set(null);
      },
      error: (err: ApiError) => {
        this.saving.set(false);
        this.error.set(message(err, 'Das hat nicht geklappt. Bitte versuche es erneut.'));
        if (err?.status === 409) this.load();
      },
    });
  }

  // ---------- Rückgängig ----------
  readonly undoing = signal<number | null>(null);
  readonly undoError = signal('');
  undo(e: TripExpense): void {
    if (this.undoing()) return;
    this.undoing.set(e.id);
    this.undoError.set('');
    this.api.unbookTripExpense(e.id).pipe(takeUntilDestroyed(this.destroy)).subscribe({
      next: () => {
        this.undoing.set(null);
        this.states.update((s) => ({ ...s, [e.id]: { can_book: true, booking: null } }));
      },
      error: () => {
        this.undoing.set(null);
        this.undoError.set('Das konnte nicht rückgängig gemacht werden.');
        this.load();
      },
    });
  }
}
