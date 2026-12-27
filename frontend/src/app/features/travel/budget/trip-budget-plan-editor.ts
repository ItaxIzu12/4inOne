import { Component, DestroyRef, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Observable, forkJoin } from 'rxjs';
import { AppIcon } from '../../../shared/ui/icons/app-icon';
import { AmountInput } from '../../../shared/ui/directives/amount-input';
import { Field } from '../../../shared/ui/form/field';
import { ModalForm } from '../../../shared/ui/form/modal-form';
import { AppSelect } from '../../../shared/ui/form/select';
import { CURRENCY_OPTIONS, currencyForDestination } from '../../../shared/ui/currency/currencies';
import { FxHint } from '../../../shared/ui/currency/fx-hint';
import { HomeCurrency } from '../../../core/fx/home-currency';
import { BudgetCategory, ReisenApi, Trip, TripBudgetCategory } from '../data/travel-api.service';
import { BUDGET_META, BUDGET_ORDER, formatMoney, parseBudgetAmount } from '../shared/travel-logic';

/**
 * Reisebudget festlegen (Reise › Budget): Gesamtbudget, Währung und optional je Kategorie. Aus travel.ts gelöst
 * (07.12.2026, docs/travel/TRAVEL_DOMAIN_ARCHITECTURE.md § 5; Verhalten unverändert). Speichert nur Änderungen –
 * leer oder 0 entfernt eine geplante Kategorie – und meldet, wann die Reise neu geladen werden muss.
 */
@Component({
  selector: 'app-trip-budget-plan-editor',
  imports: [ModalForm, Field, AppIcon, AppSelect, FxHint, AmountInput],
  templateUrl: './trip-budget-plan-editor.html',
  styleUrls: ['../shared/trip-editor-fields.scss', './trip-budget-plan-editor.scss'],
})
export class TripBudgetPlanEditor {
  private readonly api = inject(ReisenApi);
  private readonly destroy = inject(DestroyRef);

  readonly trip = input.required<Trip>();
  readonly categories = input<TripBudgetCategory[]>([]);
  /** Ob schon Ausgaben erfasst sind (dann keine Währung mehr vorschlagen). */
  readonly hasExpenses = input(false);
  readonly open = input(false);
  /** Gespeichert: Dialog schließen und die Reise neu laden. */
  readonly saved = output<void>();
  /** Teilweise gespeichert: Reise neu laden, Dialog bleibt mit Fehler offen. */
  readonly refresh = output<void>();
  readonly closed = output<void>();

  readonly homeCurrency = inject(HomeCurrency).code;
  readonly currencyOptions = CURRENCY_OPTIONS;
  readonly budgetMeta = BUDGET_META;
  readonly budgetCategoryOrder: BudgetCategory[] = BUDGET_ORDER;
  protected readonly formatMoney = formatMoney;

  readonly saving = signal(false);
  readonly error = signal('');
  /** Fehler direkt am Feld „Gesamtbudget“ (leer oder ungültig) — dort, wo man ihn behebt. */
  readonly totalError = signal('');
  /** Land, für das die Währung vorgeschlagen wurde („Vorgeschlagen für Japan“); leer = kein Vorschlag. */
  readonly suggestion = signal('');
  readonly total = signal('');
  readonly currency = signal<string>('');
  readonly draft = signal<Record<string, string>>({});
  readonly totalValue = computed(() => parseBudgetAmount(this.total()) || null);
  readonly title = computed(() => (Number(this.trip().budget_amount || 0) > 0 ? 'Reisebudget bearbeiten' : 'Gesamtbudget festlegen'));
  readonly sum = computed(() => Object.values(this.draft()).reduce((sum, raw) => sum + (parseBudgetAmount(raw) ?? 0), 0));

  constructor() {
    effect(() => {
      if (this.open()) untracked(() => this.reset());
    });
  }

  private reset(): void {
    const trip = this.trip();
    const draft: Record<string, string> = {};
    for (const category of BUDGET_ORDER) {
      const row = this.categories().find((r) => r.category === category);
      draft[category] = row ? row.planned_amount.replace('.', ',') : '';
    }
    this.draft.set(draft);
    this.total.set(trip.budget_amount ? trip.budget_amount.replace('.', ',') : '');
    // Noch nichts geplant oder ausgegeben: die Landeswährung des Ziels vorschlagen (sichtbar als Vorschlag).
    const suggestion = currencyForDestination(trip.destination);
    const untouched = !trip.budget_amount && !this.categories().length && !this.hasExpenses();
    this.suggestion.set(untouched && suggestion && suggestion.code !== trip.currency ? suggestion.country : '');
    this.currency.set(untouched && suggestion ? suggestion.code : trip.currency);
    this.error.set('');
    this.totalError.set('');
  }

  setAmount(category: BudgetCategory, value: string): void {
    this.draft.update((d) => ({ ...d, [category]: value }));
  }

  close(): void {
    if (!this.saving()) this.closed.emit();
  }

  /** Speichert nur Änderungen: leer oder 0 entfernt eine geplante Kategorie. */
  save(): void {
    const trip = this.trip();
    if (this.saving()) return;
    const parse = parseBudgetAmount;
    const total = parse(this.total());
    this.totalError.set('');
    if (total === null || total <= 0) {
      this.totalError.set(total === null ? 'Bitte gib ein gültiges Gesamtbudget ein, z. B. 700 oder 1.500,50.' : 'Bitte gib ein Gesamtbudget größer als 0 ein.');
      return;
    }
    const steps: Observable<unknown>[] = [];
    for (const category of BUDGET_ORDER) {
      const value = parse(this.draft()[category] ?? '');
      if (value === null) {
        this.error.set(`Bitte gib für „${BUDGET_META[category].label}“ einen gültigen Betrag ein.`);
        return;
      }
      const existing = this.categories().find((r) => r.category === category);
      if (value === 0 && existing) steps.push(this.api.removeBudgetCategory(existing.id));
      else if (value > 0 && (!existing || Number(existing.planned_amount) !== value))
        steps.push(this.api.saveBudgetCategory({ trip: trip.id, category, planned_amount: value.toFixed(2) }, existing?.id));
    }
    const tripChanges: Partial<Trip> = {};
    if (total !== Number(trip.budget_amount || 0)) tripChanges.budget_amount = total > 0 ? total.toFixed(2) : null;
    if (this.currency() !== trip.currency) tripChanges.currency = this.currency() as Trip['currency'];
    if (Object.keys(tripChanges).length) steps.push(this.api.saveTrip(tripChanges, trip.id));
    if (!steps.length) {
      this.closed.emit();
      return;
    }
    this.saving.set(true);
    this.error.set('');
    forkJoin(steps)
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: () => {
          this.saving.set(false);
          this.saved.emit();
        },
        error: () => {
          this.saving.set(false);
          this.error.set('Das Budget konnte nicht vollständig gespeichert werden. Bitte prüfe die Beträge und versuche es erneut.');
          this.refresh.emit();
        },
      });
  }
}
