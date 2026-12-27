import { ChangeDetectionStrategy, Component, effect, inject, input, output, signal, untracked } from '@angular/core';
import { HomeCurrency } from '../../../core/fx/home-currency';
import { CURRENCY_OPTIONS } from '../../../shared/ui/currency/currencies';
import { AppDatePicker } from '../../../shared/ui/form/date-picker';
import { Field } from '../../../shared/ui/form/field';
import { ModalForm } from '../../../shared/ui/form/modal-form';
import { AppSelect } from '../../../shared/ui/form/select';
import { InventoryApi } from '../data/inventory-api.service';
import { CompleteResult, MaintenancePlanDto } from '../data/inventory.models';
import { formatDate } from '../shared/contracts-logic';
import { todayIso } from '../shared/household-logic';
import { inventoryErrorText, nextAfterCompletion, parsePrice } from '../shared/inventory-rules';
import { newRequestId } from '../shared/pantry-rules';

/**
 * Wartung erledigt (Home Phase 07): Datum, optional Kosten (privat), wer es gemacht hat und eine Notiz. Eine feste
 * `request_id` je Öffnen macht Doppeltippen und Wiederholen nach Netzabbruch harmlos. Den Nachweis (PDF/Foto) hängt die
 * Person danach im Detail an den Historieneintrag.
 */
@Component({
  selector: 'app-inventory-complete-dialog',
  imports: [AppDatePicker, AppSelect, Field, ModalForm],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-modal-form
      [open]="open()"
      [title]="plan() ? plan()!.title + ' erledigt' : 'Wartung erledigt'"
      submitLabel="Erledigt"
      submitIcon="check"
      icon="wrench"
      [saving]="saving()"
      [error]="error()"
      (submitted)="submit()"
      (closed)="closed.emit()"
    >
      <app-field label="Erledigt am" [error]="dateError()" [hint]="nextHint()">
        <app-date-picker mode="date" inputId="done-on" [max]="today" [value]="doneOn()" (valueChange)="doneOn.set($event)" />
      </app-field>
      <div class="field-row">
        <app-field label="Kosten" [optional]="true" [error]="costError()" hint="Nur du siehst den Betrag.">
          <input id="done-cost" type="text" inputmode="decimal" autocomplete="off" placeholder="0,00" [value]="cost()" (input)="cost.set($any($event.target).value)" />
        </app-field>
        <app-field label="Währung">
          <app-select [options]="currencyOptions" [value]="currency()" (valueChange)="currency.set($event)" />
        </app-field>
      </div>
      <app-field label="Durchgeführt von" [optional]="true">
        <input id="done-by" type="text" maxlength="120" autocomplete="off" placeholder="z. B. Kundendienst, Max" [value]="by()" (input)="by.set($any($event.target).value)" />
      </app-field>
      <app-field label="Notiz" [optional]="true">
        <textarea id="done-note" rows="2" maxlength="1000" [value]="note()" (input)="note.set($any($event.target).value)"></textarea>
      </app-field>
    </app-modal-form>
  `,
  styleUrls: ['../shared/household-common.scss'],
})
export class InventoryCompleteDialog {
  private readonly api = inject(InventoryApi);
  private readonly homeCurrency = inject(HomeCurrency);

  readonly open = input.required<boolean>();
  readonly plan = input<MaintenancePlanDto | null>(null);
  readonly closed = output<void>();
  readonly done = output<CompleteResult>();

  protected readonly currencyOptions = CURRENCY_OPTIONS;
  protected readonly today = todayIso();
  protected readonly doneOn = signal(todayIso());
  protected readonly cost = signal('');
  protected readonly currency = signal('EUR');
  protected readonly by = signal('');
  protected readonly note = signal('');
  protected readonly saving = signal(false);
  protected readonly error = signal('');
  protected readonly dateError = signal('');
  protected readonly costError = signal('');
  private requestId = newRequestId();

  constructor() {
    let wasOpen = false;
    effect(() => {
      const open = this.open();
      untracked(() => {
        if (open && !wasOpen) {
          this.doneOn.set(todayIso());
          this.cost.set('');
          this.currency.set(this.homeCurrency.code());
          this.by.set('');
          this.note.set('');
          this.error.set('');
          this.dateError.set('');
          this.costError.set('');
          this.saving.set(false);
          this.requestId = newRequestId();
        }
        wasOpen = open;
      });
    });
  }

  protected nextHint(): string {
    const p = this.plan();
    if (!p || !this.doneOn()) return '';
    const next = nextAfterCompletion(p, this.doneOn());
    return next ? `Nächster Termin dann: ${formatDate(next)}` : 'Danach ist diese Wartung abgeschlossen.';
  }

  protected submit(): void {
    const p = this.plan();
    if (!p || this.saving()) return;
    const cost = parsePrice(this.cost());
    this.dateError.set(!this.doneOn() ? 'Bitte das Datum angeben.' : this.doneOn() > this.today ? 'Das Datum darf nicht in der Zukunft liegen.' : '');
    this.costError.set(cost === undefined ? 'Bitte einen Betrag ab 0 mit höchstens zwei Nachkommastellen angeben.' : '');
    if (this.dateError() || this.costError()) return;
    this.saving.set(true);
    this.api
      .complete(p.id, { done_on: this.doneOn(), cost: cost ?? null, currency: cost ? this.currency() : '', performed_by: this.by().trim(), note: this.note().trim(), request_id: this.requestId })
      .subscribe({
        next: (result) => {
          this.saving.set(false);
          this.done.emit(result);
        },
        error: (e: unknown) => {
          this.saving.set(false);
          this.error.set(inventoryErrorText(e));
        },
      });
  }
}
