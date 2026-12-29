import { HttpErrorResponse } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, computed, effect, inject, input, output, signal, untracked, viewChild } from '@angular/core';
import { map, of, switchMap } from 'rxjs';
import { deviceMaintenance } from '../../../shared/features/connections/auto-link-rules';
import { AutoLinks } from '../../../shared/features/connections/auto-links';
import { ScopeNote } from '../../../shared/ui/scope-note/scope-note';
import { HouseholdPeople } from './household-people.service';
import { HomeCurrency } from '../../../core/fx/home-currency';
import { CURRENCY_OPTIONS } from '../../../shared/ui/currency/currencies';
import { AppDatePicker } from '../../../shared/ui/form/date-picker';
import { Field } from '../../../shared/ui/form/field';
import { ModalForm } from '../../../shared/ui/form/modal-form';
import { AppSelect, SelectOption } from '../../../shared/ui/form/select';
import { Id } from '../data/household-api.service';
import { InventoryApi } from '../data/inventory-api.service';
import { InventoryItem, InventoryItemInput, ItemCondition, ItemType } from '../data/inventory.models';
import { todayIso } from './household-logic';
import { CONDITION_LABEL, ITEM_TYPE_LABEL, inventoryErrorText, parsePrice } from './inventory-rules';
import { CategorySelect, RoomSelect } from './masterdata-pickers';
import { SubmissionKey } from '../../../shared/utils/idempotency';

const TYPE_OPTIONS: SelectOption[] = (Object.keys(ITEM_TYPE_LABEL) as ItemType[]).map((key) => ({ value: key, label: ITEM_TYPE_LABEL[key] }));
const CONDITION_OPTIONS: SelectOption[] = [
  { value: '', label: 'Keine Angabe' },
  ...(Object.keys(CONDITION_LABEL) as Exclude<ItemCondition, ''>[]).map((key) => ({ value: key, label: CONDITION_LABEL[key] })),
];
const STATUS_OPTIONS: SelectOption[] = [
  { value: 'ACTIVE', label: 'In Gebrauch' },
  { value: 'REPAIR', label: 'In Reparatur' },
  { value: 'RETIRED', label: 'Außer Betrieb' },
];

/**
 * Gegenstand anlegen oder bearbeiten (Home Phase 07). Kaufpreis ist privat wie alle Beträge im Haushaltsordner: wer
 * ihn nicht sehen darf, bekommt das Feld nicht und überschreibt ihn auch nicht. Garantie, Wartung und Dokumente
 * werden im Detail gepflegt, nicht hier – das Formular bleibt kurz.
 */
@Component({
  selector: 'app-inventory-item-form',
  imports: [AppDatePicker, AppSelect, AutoLinks, CategorySelect, Field, ModalForm, RoomSelect, ScopeNote],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-modal-form
      [open]="open()"
      [title]="item() ? 'Gegenstand bearbeiten' : 'Neuer Gegenstand'"
      [submitLabel]="item() ? 'Speichern' : 'Anlegen'"
      submitIcon="check"
      icon="device"
      [saving]="saving()"
      [error]="error()"
      [deleteLabel]="item() ? 'Gegenstand löschen' : ''"
      (submitted)="submit()"
      (deleted)="remove()"
      (closed)="closed.emit()"
    >
      <app-scope-note scope="shared">{{ audience() }}</app-scope-note>
      <app-field label="Name" [error]="nameError()">
        <input id="item-name" type="text" maxlength="120" autocomplete="off" placeholder="z. B. Waschmaschine" [value]="name()" (input)="name.set($any($event.target).value)" />
      </app-field>
      <div class="field-row">
        <app-field label="Art">
          <app-select [options]="typeOptions" [value]="type()" (valueChange)="type.set($any($event))" />
        </app-field>
        <app-field label="Raum" [optional]="true">
          <app-room-select [value]="room()" (valueChange)="room.set($event)" />
        </app-field>
      </div>
      <div class="field-row">
        <app-field label="Hersteller" [optional]="true">
          <input id="item-maker" type="text" maxlength="120" autocomplete="off" [value]="maker()" (input)="maker.set($any($event.target).value)" />
        </app-field>
        <app-field label="Modell" [optional]="true">
          <input id="item-model" type="text" maxlength="120" autocomplete="off" [value]="model()" (input)="model.set($any($event.target).value)" />
        </app-field>
      </div>
      <div class="field-row">
        <app-field label="Seriennummer" [optional]="true" hint="Nur im Detail sichtbar.">
          <input id="item-serial" type="text" maxlength="80" autocomplete="off" [value]="serial()" (input)="serial.set($any($event.target).value)" />
        </app-field>
        <app-field label="Kategorie" [optional]="true">
          <app-category-select scope="geraet" [value]="category()" (valueChange)="category.set($event)" />
        </app-field>
      </div>
      <fieldset class="item-form__group">
        <legend>Kauf</legend>
        <div class="field-row">
          <app-field label="Kaufdatum" [optional]="true" [error]="dateError()">
            <app-date-picker mode="date" inputId="item-bought" [max]="today" [clearable]="true" [value]="bought()" (valueChange)="bought.set($event)" />
          </app-field>
          <app-field label="Händler" [optional]="true">
            <input id="item-retailer" type="text" maxlength="120" autocomplete="off" [value]="retailer()" (input)="retailer.set($any($event.target).value)" />
          </app-field>
        </div>
        @if (priceVisible()) {
          <div class="field-row">
            <app-field label="Kaufpreis" [optional]="true" [error]="priceError()" hint="Nur du siehst den Betrag.">
              <input id="item-price" type="text" inputmode="decimal" autocomplete="off" placeholder="0,00" [value]="price()" (input)="price.set($any($event.target).value)" />
            </app-field>
            <app-field label="Währung">
              <app-select [options]="currencyOptions" [value]="currency()" (valueChange)="currency.set($event)" />
            </app-field>
          </div>
        } @else {
          <p class="muted small">Den Kaufpreis hat jemand anderes eingetragen – nur diese Person sieht ihn.</p>
        }
      </fieldset>
      <div class="field-row">
        <app-field label="Zustand" [optional]="true">
          <app-select [options]="conditionOptions" [value]="condition()" (valueChange)="condition.set($any($event))" />
        </app-field>
        <app-field label="Status">
          <app-select [options]="statusOptions" [value]="status()" (valueChange)="status.set($any($event))" />
        </app-field>
      </div>
      <app-field label="Notizen" [optional]="true">
        <textarea id="item-notes" rows="2" maxlength="2000" [value]="notes()" (input)="notes.set($any($event.target).value)"></textarea>
      </app-field>
      <!-- Connection Engine V2: nächste Wartung im Kalender (wie zuvor im Geräteformular), wirkt beim Speichern -->
      <app-auto-links sourceType="DEVICE" [sourceId]="item()?.id ?? null" [previews]="autoPreviews()" sourceLabel="Der Gegenstand" />
    </app-modal-form>
  `,
  styles: `
    .item-form__group { display: grid; gap: var(--space-3); margin: 0; padding: 0; border: 0; }
    .item-form__group legend { margin-bottom: var(--space-2); padding: 0; font-weight: 700; }
  `,
  styleUrls: ['./household-common.scss'],
})
export class InventoryItemForm {
  private readonly api = inject(InventoryApi);
  /** Noch einmal gesendet (etwa nach einem Verbindungsfehler) bleibt es ein Eintrag. */
  private readonly submission = new SubmissionKey();
  private readonly homeCurrency = inject(HomeCurrency);
  private readonly people = inject(HouseholdPeople, { optional: true });
  private readonly autoLinks = viewChild(AutoLinks);

  readonly open = input.required<boolean>();
  /** null = neuer Gegenstand */
  readonly item = input<InventoryItem | null>(null);
  readonly closed = output<void>();
  readonly saved = output<InventoryItem>();
  readonly deleted = output<InventoryItem>();

  protected readonly typeOptions = TYPE_OPTIONS;
  protected readonly conditionOptions = CONDITION_OPTIONS;
  protected readonly statusOptions = STATUS_OPTIONS;
  protected readonly currencyOptions = CURRENCY_OPTIONS;
  protected readonly today = todayIso();

  protected readonly name = signal('');
  protected readonly type = signal<ItemType>('haushaltsgeraet');
  protected readonly room = signal<Id | null>(null);
  protected readonly category = signal<Id | null>(null);
  protected readonly maker = signal('');
  protected readonly model = signal('');
  protected readonly serial = signal('');
  protected readonly bought = signal('');
  protected readonly retailer = signal('');
  protected readonly price = signal('');
  protected readonly currency = signal('EUR');
  protected readonly condition = signal<ItemCondition>('');
  protected readonly status = signal<InventoryItem['status']>('ACTIVE');
  protected readonly notes = signal('');
  protected readonly priceVisible = signal(true);
  protected readonly saving = signal(false);
  protected readonly error = signal('');
  protected readonly nameError = signal('');
  protected readonly priceError = signal('');
  protected readonly dateError = signal('');

  protected readonly audience = computed(() => {
    const base = this.people?.audience(true) || 'Alle Erwachsenen im Haushalt sehen diesen Eintrag.';
    return this.priceVisible() ? `${base} Den Kaufpreis siehst nur du.` : base;
  });
  /** Termin für den Kalender: die nächste Wartung des Gegenstands (Wartungspläne pflegt das Detail). */
  protected readonly autoPreviews = computed(() => ({
    DEVICE_MAINTENANCE: deviceMaintenance(this.name().trim(), this.item()?.maintenance_due_date ?? null, this.status()),
  }));

  constructor() {
    let wasOpen = false;
    effect(() => {
      const open = this.open();
      untracked(() => {
        if (open && !wasOpen) this.fill(this.item());
        wasOpen = open;
      });
    });
  }

  private fill(item: InventoryItem | null): void {
    this.name.set(item?.name ?? '');
    this.type.set(item?.item_type ?? 'haushaltsgeraet');
    this.room.set(item?.room_id ?? null);
    this.category.set(item?.category_id ?? null);
    this.maker.set(item?.provider ?? '');
    this.model.set(item?.model ?? '');
    this.serial.set(item?.serial_number ?? '');
    this.bought.set(item?.purchase_date ?? '');
    this.retailer.set(item?.retailer ?? '');
    this.price.set(item?.purchase_price ? item.purchase_price.replace('.', ',') : '');
    this.currency.set(item?.purchase_currency || this.homeCurrency.code());
    this.condition.set(item?.condition ?? '');
    this.status.set(item?.status ?? 'ACTIVE');
    this.notes.set(item?.notes ?? '');
    this.priceVisible.set(item ? item.cost_visible !== false : true);
    this.error.set('');
    this.nameError.set('');
    this.priceError.set('');
    this.dateError.set('');
    this.saving.set(false);
    this.autoLinks()?.reset();
  }

  protected submit(): void {
    if (this.saving()) return;
    const name = this.name().trim();
    this.nameError.set(name ? '' : 'Bitte einen Namen eingeben.');
    const price = parsePrice(this.price());
    this.priceError.set(price === undefined ? 'Bitte einen Betrag ab 0 mit höchstens zwei Nachkommastellen angeben.' : '');
    this.dateError.set(this.bought() && this.bought() > this.today ? 'Das Kaufdatum darf nicht in der Zukunft liegen.' : '');
    if (!name || price === undefined || this.dateError()) return;
    const input: InventoryItemInput = {
      kind: 'geraet',
      name,
      item_type: this.type(),
      room_id: this.room(),
      category_id: this.category(),
      provider: this.maker().trim(),
      model: this.model().trim(),
      serial_number: this.serial().trim(),
      purchase_date: this.bought() || null,
      retailer: this.retailer().trim(),
      condition: this.condition(),
      status: this.status(),
      notes: this.notes().trim(),
      ...(this.priceVisible() ? { purchase_price: price, purchase_currency: price ? this.currency() : '' } : {}),
    };
    const item = this.item();
    this.saving.set(true);
    (item ? this.api.updateItem(item.id, input) : this.api.createItem(input, this.submission.for(input)))
      .pipe(switchMap((saved) => (this.autoLinks() ? this.autoLinks()!.commit(saved.id) : of(undefined)).pipe(map(() => saved))))
      .subscribe({
      next: (saved) => {
        this.submission.reset();
        this.saving.set(false);
        this.saved.emit(saved);
      },
      error: (e: unknown) => {
        this.saving.set(false);
        const body = e instanceof HttpErrorResponse ? e.error : (e as { error?: Record<string, string[]> })?.error;
        if (body?.name) return this.nameError.set(body.name[0]);
        if (body?.purchase_price) return this.priceError.set(body.purchase_price[0]);
        if (body?.purchase_date) return this.dateError.set(body.purchase_date[0]);
        this.error.set(inventoryErrorText(e));
      },
    });
  }

  protected remove(): void {
    const item = this.item();
    if (!item) return;
    this.api.deleteItem(item.id).subscribe({
      next: () => this.deleted.emit(item),
      error: (e: unknown) => this.error.set(inventoryErrorText(e)),
    });
  }
}
