import { Component, DestroyRef, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Observable } from 'rxjs';
import { AmountInput } from '../../../shared/ui/directives/amount-input';
import { Field } from '../../../shared/ui/form/field';
import { ModalForm } from '../../../shared/ui/form/modal-form';
import { BudgetCategory, ReisenApi, Trip, TripBudgetCategory, TripExpense } from '../data/travel-api.service';
import { BUDGET_META, formatMoney, parseBudgetAmount } from '../shared/travel-logic';

/**
 * Eine Budgetkategorie planen (Reise › Budget › „Nach Kategorien“). Aus travel.ts gelöst (07.12.2026,
 * docs/travel/TRAVEL_DOMAIN_ARCHITECTURE.md § 5; Verhalten unverändert): leer oder 0 entfernt eine bestehende
 * Planung, Entfernen löscht nie Ausgaben. Meldet nach dem Speichern, dass die Reise neu geladen werden muss.
 */
@Component({
  selector: 'app-trip-category-plan-editor',
  imports: [ModalForm, Field, AmountInput],
  templateUrl: './trip-category-plan-editor.html',
})
export class TripCategoryPlanEditor {
  private readonly api = inject(ReisenApi);
  private readonly destroy = inject(DestroyRef);

  readonly trip = input.required<Trip>();
  readonly categories = input<TripBudgetCategory[]>([]);
  readonly expenses = input<TripExpense[]>([]);
  /** null = geschlossen */
  readonly category = input<BudgetCategory | null>(null);
  readonly saved = output<void>();
  readonly closed = output<void>();

  readonly budgetMeta = BUDGET_META;
  readonly amount = signal('');
  readonly amountError = signal('');
  readonly error = signal('');
  readonly saving = signal(false);
  readonly existing = computed(() => this.categories().find((r) => r.category === this.category()) ?? null);
  readonly hint = computed(() => {
    const category = this.category();
    const trip = this.trip();
    if (!category) return '';
    const spent = this.expenses().filter((e) => (e.category || 'SONSTIGES') === category).reduce((s, e) => s + Number(e.amount), 0);
    const base = spent > 0 ? `Bisher ausgegeben: ${formatMoney(spent, trip.currency)}.` : 'Noch nichts ausgegeben.';
    return this.existing() ? `${base} Entfernen löscht nur die Planung, keine Ausgaben.` : base;
  });

  constructor() {
    effect(() => {
      if (this.category()) untracked(() => this.reset());
    });
  }

  private reset(): void {
    const existing = this.existing();
    this.amount.set(existing ? existing.planned_amount.replace('.', ',') : '');
    this.amountError.set('');
    this.error.set('');
  }

  close(): void {
    if (!this.saving()) this.closed.emit();
  }

  save(): void {
    const trip = this.trip();
    const category = this.category();
    if (!category || this.saving()) return;
    const value = parseBudgetAmount(this.amount());
    const existing = this.existing();
    if (value === null) {
      this.amountError.set('Bitte gib einen gültigen Betrag ein, z. B. 300 oder 1.200,50.');
      return;
    }
    if (value === 0) {
      // Leer oder 0: bei bestehender Planung wie „Planung entfernen“, sonst sagen, was fehlt.
      if (existing) this.remove();
      else this.amountError.set('Bitte gib einen Betrag ein, z. B. 300.');
      return;
    }
    if (existing && Number(existing.planned_amount) === value) {
      this.closed.emit();
      return;
    }
    this.run(this.api.saveBudgetCategory({ trip: trip.id, category, planned_amount: value.toFixed(2) }, existing?.id));
  }

  remove(): void {
    const existing = this.existing();
    if (!existing || this.saving()) return;
    this.run(this.api.removeBudgetCategory(existing.id));
  }

  private run(step: Observable<unknown>): void {
    this.saving.set(true);
    this.error.set('');
    step.pipe(takeUntilDestroyed(this.destroy)).subscribe({
      next: () => {
        this.saving.set(false);
        this.saved.emit();
      },
      error: () => {
        this.saving.set(false);
        this.error.set('Die Planung konnte nicht gespeichert werden. Bitte versuche es erneut.');
      },
    });
  }
}
