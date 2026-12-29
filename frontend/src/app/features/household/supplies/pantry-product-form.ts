import { HttpErrorResponse } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import { Field } from '../../../shared/ui/form/field';
import { ModalForm } from '../../../shared/ui/form/modal-form';
import { AppSelect, SelectOption } from '../../../shared/ui/form/select';
import { Id } from '../data/household-api.service';
import { PantryApi } from '../data/pantry-api.service';
import { PantryProductDto } from '../data/pantry.models';
import { CategorySelect, StorageLocationSelect } from '../shared/masterdata-pickers';
import { parseAmount, unitFor } from '../shared/pantry-rules';
import { ShoppingUnit } from '../shared/shopping-rules';
import { pantryErrorText } from '../shared/pantry-stock-dialog';
import { SubmissionKey } from '../../../shared/utils/idempotency';

/**
 * Produkt anlegen oder bearbeiten (Home Phase 06): Stammdaten getrennt vom Bestand. Beim Bearbeiten schickt der Dialog
 * die gelesene `version` mit – hat inzwischen jemand anderes gespeichert, zeigt er dessen Stand statt still zu
 * überschreiben. Hat ein Produkt schon Bestand, bietet er nur Einheiten derselben Größe an (g ↔ kg, nicht Stück).
 */
@Component({
  selector: 'app-pantry-product-form',
  imports: [AppSelect, CategorySelect, Field, ModalForm, StorageLocationSelect],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-modal-form
      [open]="open()"
      [title]="product() ? 'Produkt bearbeiten' : 'Neues Produkt'"
      [submitLabel]="product() ? 'Speichern' : 'Anlegen'"
      submitIcon="check"
      icon="fridge"
      [saving]="saving()"
      [error]="error()"
      [deleteLabel]="product() ? 'Produkt löschen' : ''"
      (submitted)="submit()"
      (deleted)="remove()"
      (closed)="closed.emit()"
    >
      <app-field label="Name" [error]="nameError()">
        <input id="product-name" type="text" maxlength="80" autocomplete="off" placeholder="z. B. Milch" [value]="name()" (input)="name.set($any($event.target).value)" />
      </app-field>
      <div class="field-row">
        <app-field label="Kategorie" [optional]="true">
          <app-category-select scope="vorrat" [value]="category()" (valueChange)="category.set($event)" />
        </app-field>
        <app-field label="Standardeinheit" [hint]="unitHint()">
          <app-select [options]="unitOptions()" [value]="unit()" (valueChange)="unit.set($event)" />
        </app-field>
      </div>
      <div class="field-row">
        <app-field label="Mindestbestand" [optional]="true" [hint]="'In ' + unitSymbol() + '. Ab dieser Menge gilt der Bestand als niedrig.'">
          <input id="product-min" type="text" inputmode="decimal" autocomplete="off" [value]="minStock()" (input)="minStock.set($any($event.target).value)" />
        </app-field>
        <app-field label="Bevorzugter Lagerort" [optional]="true">
          <app-storage-location-select [value]="location()" (valueChange)="location.set($event)" />
        </app-field>
      </div>
      <app-field label="Beschreibung" [optional]="true">
        <textarea id="product-description" rows="2" maxlength="500" [value]="description()" (input)="description.set($any($event.target).value)"></textarea>
      </app-field>
    </app-modal-form>
  `,
  styleUrls: ['../shared/household-common.scss'],
})
export class PantryProductForm {
  private readonly api = inject(PantryApi);
  /** Noch einmal gesendet (etwa nach einem Verbindungsfehler) bleibt es ein Eintrag. */
  private readonly submission = new SubmissionKey();

  readonly open = input.required<boolean>();
  /** null = neues Produkt */
  readonly product = input<PantryProductDto | null>(null);
  readonly units = input.required<readonly ShoppingUnit[]>();
  readonly closed = output<void>();
  readonly saved = output<PantryProductDto>();
  readonly deleted = output<PantryProductDto>();

  protected readonly name = signal('');
  protected readonly category = signal<Id | null>(null);
  protected readonly unit = signal('stueck');
  protected readonly minStock = signal('');
  protected readonly location = signal<Id | null>(null);
  protected readonly description = signal('');
  protected readonly saving = signal(false);
  protected readonly error = signal('');
  protected readonly nameError = signal('');

  constructor() {
    let wasOpen = false;
    effect(() => {
      const open = this.open();
      untracked(() => {
        if (open && !wasOpen) this.fill(this.product());
        wasOpen = open;
      });
    });
  }

  private fill(p: PantryProductDto | null): void {
    this.name.set(p?.name ?? '');
    this.category.set(p?.category_id ?? null);
    this.unit.set(p?.unit ?? 'stueck');
    this.minStock.set(p?.min_stock?.replace('.', ',') ?? '');
    this.location.set(p?.preferred_location_id ?? null);
    this.description.set(p?.description ?? '');
    this.error.set('');
    this.nameError.set('');
    this.saving.set(false);
  }

  /** Mit Bestand nur dieselbe Größe – die Umrechnung von Stück in Gramm hätte keine Grundlage. */
  protected readonly unitOptions = computed<SelectOption[]>(() => {
    const p = this.product();
    const current = p ? unitFor(p.unit, this.units()) : null;
    return this.units()
      .filter((u) => !current || !p?.batch_count || u.dimension === current.dimension)
      .map((u) => ({ value: u.key, label: `${u.name} (${u.symbol})` }));
  });
  protected readonly unitSymbol = computed(() => unitFor(this.unit(), this.units()).symbol);
  protected readonly unitHint = computed(() => (this.product()?.batch_count ? 'Mit Bestand nur Einheiten derselben Art (z. B. g ↔ kg).' : ''));

  protected submit(): void {
    if (this.saving()) return;
    const name = this.name().trim();
    if (!name) return this.nameError.set('Bitte einen Namen eingeben.');
    this.nameError.set('');
    const min = this.minStock().trim();
    if (min && !(parseAmount(min) >= 0)) return this.error.set('Mindestbestand: bitte eine Zahl ab 0 angeben.');
    const input = {
      name,
      category_id: this.category(),
      unit: this.unit(),
      min_stock: min ? min.replace(',', '.') : null,
      preferred_location_id: this.location(),
      description: this.description().trim(),
    };
    const p = this.product();
    this.saving.set(true);
    const request = p ? this.api.updateProduct(p.id, { ...input, version: p.version }) : this.api.createProduct(input, this.submission.for(input));
    request.subscribe({
      next: (saved) => {
        this.submission.reset();
        this.saving.set(false);
        this.saved.emit(saved);
      },
      error: (e: unknown) => {
        this.saving.set(false);
        if (e instanceof HttpErrorResponse && e.status === 409 && e.error?.current) {
          // Anderer Stand gewinnt nicht still: übernehmen und zeigen, die Person entscheidet neu
          this.fill(e.error.current as PantryProductDto);
          this.saved.emit(e.error.current as PantryProductDto);
        }
        if (e instanceof HttpErrorResponse && e.error?.name) return this.nameError.set(e.error.name[0]);
        this.error.set(pantryErrorText(e));
      },
    });
  }

  protected remove(): void {
    const p = this.product();
    if (!p) return;
    this.api.deleteProduct(p.id).subscribe({
      next: () => this.deleted.emit(p),
      error: (e: unknown) => this.error.set(pantryErrorText(e)),
    });
  }
}
