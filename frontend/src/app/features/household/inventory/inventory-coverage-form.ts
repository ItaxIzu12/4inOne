import { ChangeDetectionStrategy, Component, effect, inject, input, output, signal, untracked } from '@angular/core';
import { AppDatePicker } from '../../../shared/ui/form/date-picker';
import { Field } from '../../../shared/ui/form/field';
import { ModalForm } from '../../../shared/ui/form/modal-form';
import { AppSelect, SelectOption } from '../../../shared/ui/form/select';
import { Id } from '../data/household-api.service';
import { InventoryApi } from '../data/inventory-api.service';
import { CoverageDto, CoverageKind } from '../data/inventory.models';
import { COVERAGE_LABEL, COVERAGE_NOTE, inventoryErrorText } from '../shared/inventory-rules';

const KIND_OPTIONS: SelectOption[] = (Object.keys(COVERAGE_LABEL) as CoverageKind[]).map((key) => ({ value: key, label: COVERAGE_LABEL[key] }));

/**
 * Garantie, Gewährleistung oder eigene Frist eintragen (Home Phase 07, docs/home/HOME_WARRANTY_MANAGEMENT.md). Die drei
 * Arten bleiben getrennt; Lumiknot rechnet keine gesetzlichen Fristen aus – Beginn und Ende trägt die Person ein.
 */
@Component({
  selector: 'app-inventory-coverage-form',
  imports: [AppDatePicker, AppSelect, Field, ModalForm],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-modal-form
      [open]="open()"
      [title]="coverage() ? 'Frist bearbeiten' : 'Garantie oder Frist eintragen'"
      [submitLabel]="coverage() ? 'Speichern' : 'Eintragen'"
      submitIcon="check"
      icon="shield"
      [saving]="saving()"
      [error]="error()"
      [deleteLabel]="coverage() ? 'Frist löschen' : ''"
      (submitted)="submit()"
      (deleted)="remove()"
      (closed)="closed.emit()"
    >
      <app-field label="Art">
        <app-select [options]="kindOptions" [value]="kind()" (valueChange)="kind.set($any($event))" />
      </app-field>
      @if (kind() === 'eigene') {
        <app-field label="Name der Frist" [error]="titleError()">
          <input id="coverage-title" type="text" maxlength="80" autocomplete="off" placeholder="z. B. Rückgabe, Anschlussgarantie" [value]="title()" (input)="title.set($any($event.target).value)" />
        </app-field>
      }
      <app-field [label]="kind() === 'gewaehrleistung' ? 'Verkäufer' : 'Anbieter'" [optional]="true">
        <input id="coverage-provider" type="text" maxlength="120" autocomplete="off" [value]="provider()" (input)="provider.set($any($event.target).value)" />
      </app-field>
      <div class="field-row">
        <app-field label="Beginn" [optional]="true">
          <app-date-picker mode="date" inputId="coverage-start" [clearable]="true" [value]="start()" (valueChange)="start.set($event)" />
        </app-field>
        <app-field label="Ende" [error]="endError()">
          <app-date-picker mode="date" inputId="coverage-end" [value]="end()" (valueChange)="end.set($event)" />
        </app-field>
      </div>
      <app-field label="Bedingungen" [optional]="true" hint="Was gilt, was du dafür brauchst (Registrierung, Kaufbeleg …).">
        <textarea id="coverage-terms" rows="3" maxlength="2000" [value]="terms()" (input)="terms.set($any($event.target).value)"></textarea>
      </app-field>
      <p class="muted small">{{ note }}</p>
    </app-modal-form>
  `,
  styleUrls: ['../shared/household-common.scss'],
})
export class InventoryCoverageForm {
  private readonly api = inject(InventoryApi);

  readonly open = input.required<boolean>();
  readonly entryId = input.required<Id | null>();
  readonly coverage = input<CoverageDto | null>(null);
  /** Kaufdatum des Gegenstands als Vorschlag für den Beginn */
  readonly purchaseDate = input<string | null>(null);
  readonly closed = output<void>();
  readonly saved = output<CoverageDto>();
  readonly deleted = output<CoverageDto>();

  protected readonly kindOptions = KIND_OPTIONS;
  protected readonly note = COVERAGE_NOTE;
  protected readonly kind = signal<CoverageKind>('garantie');
  protected readonly title = signal('');
  protected readonly provider = signal('');
  protected readonly start = signal('');
  protected readonly end = signal('');
  protected readonly terms = signal('');
  protected readonly saving = signal(false);
  protected readonly error = signal('');
  protected readonly titleError = signal('');
  protected readonly endError = signal('');

  constructor() {
    let wasOpen = false;
    effect(() => {
      const open = this.open();
      untracked(() => {
        if (open && !wasOpen) this.fill(this.coverage());
        wasOpen = open;
      });
    });
  }

  private fill(c: CoverageDto | null): void {
    this.kind.set(c?.kind ?? 'garantie');
    this.title.set(c?.title ?? '');
    this.provider.set(c?.provider ?? '');
    this.start.set(c?.start_date ?? this.purchaseDate() ?? '');
    this.end.set(c?.end_date ?? '');
    this.terms.set(c?.terms ?? '');
    this.error.set('');
    this.titleError.set('');
    this.endError.set('');
    this.saving.set(false);
  }

  protected submit(): void {
    if (this.saving()) return;
    this.titleError.set(this.kind() === 'eigene' && !this.title().trim() ? 'Bitte der Frist einen Namen geben.' : '');
    this.endError.set(!this.end() ? 'Bitte das Enddatum angeben.' : this.start() && this.end() < this.start() ? 'Das Ende darf nicht vor dem Beginn liegen.' : '');
    if (this.titleError() || this.endError()) return;
    const input = { kind: this.kind(), title: this.kind() === 'eigene' ? this.title().trim() : '', provider: this.provider().trim(),
      start_date: this.start() || null, end_date: this.end(), terms: this.terms().trim() };
    const c = this.coverage();
    this.saving.set(true);
    (c ? this.api.updateCoverage(c.id, input) : this.api.createCoverage({ ...input, entry_id: this.entryId()! })).subscribe({
      next: (saved) => {
        this.saving.set(false);
        this.saved.emit(saved);
      },
      error: (e: unknown) => {
        this.saving.set(false);
        this.error.set(inventoryErrorText(e));
      },
    });
  }

  protected remove(): void {
    const c = this.coverage();
    if (!c) return;
    this.api.deleteCoverage(c.id).subscribe({ next: () => this.deleted.emit(c), error: (e: unknown) => this.error.set(inventoryErrorText(e)) });
  }
}
