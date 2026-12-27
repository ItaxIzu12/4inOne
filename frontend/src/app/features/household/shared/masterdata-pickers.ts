import { ChangeDetectionStrategy, Component, Directive, computed, inject, input, model } from '@angular/core';
import { AppSelect } from '../../../shared/ui/form/select';
import { Id } from '../data/household-api.service';
import { categoryOptions, idFromOption, roomOptions, storageOptions } from './masterdata-logic';
import { CategoryScope } from '../data/masterdata.models';
import { HomeMasterDataStore } from '../data/masterdata.store';

/**
 * Wiederverwendbare Auswahl für Räume, Kategorien und Lagerorte (Haushalt V2). Wert ist die Id (oder null), Optionen
 * kommen aus HomeMasterDataStore — der muss von der Seite bereitgestellt sein (Haushalt, Stammdaten-Seite). Eine
 * archivierte, aber gewählte Angabe bleibt sichtbar („(archiviert)“), wird sonst nicht angeboten. Beschriftung wie
 * jedes app-select über das umgebende <app-field>.
 *
 *   <app-field label="Raum" [optional]="true"><app-room-select [(value)]="roomId" /></app-field>
 */
@Directive()
abstract class MasterDataPicker {
  protected readonly store = inject(HomeMasterDataStore);
  readonly value = model<Id | null>(null);
  readonly disabled = input(false);
  readonly ariaLabelledby = input<string | null>(null);

  constructor() {
    this.store.load();
  }

  protected select(option: string): void {
    this.value.set(idFromOption(option));
  }
  protected readonly current = computed<string>(() => (this.value() == null ? '' : String(this.value())));
}

/** Auswahlwert für „alle Räume“ — kollidiert nicht mit Ids (Zahlen bzw. „demo-…“). */
const EVERYWHERE = 'alle';

const TEMPLATE = `
  <app-select
    [options]="options()"
    [value]="current()"
    [disabled]="disabled() || store.loading()"
    [ariaLabelledby]="ariaLabelledby()"
    [placeholder]="store.loading() ? 'Wird geladen …' : 'Auswählen …'"
    (valueChange)="select($event)"
  />
`;

/** Mit `everywhereLabel` zusätzlich „Alle Räume“ (Aufgaben): dann ist `value` null und `everywhere` true. */
@Component({
  selector: 'app-room-select',
  standalone: true,
  imports: [AppSelect],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: TEMPLATE,
})
export class RoomSelect extends MasterDataPicker {
  readonly emptyLabel = input<string | null>('Ohne Raum');
  readonly everywhereLabel = input<string | null>(null);
  readonly everywhere = model(false);
  protected override readonly current = computed(() => (this.everywhere() ? EVERYWHERE : this.value() == null ? '' : String(this.value())));
  protected readonly options = computed(() => {
    const options = roomOptions(this.store.rooms(), this.value(), this.emptyLabel());
    const label = this.everywhereLabel();
    if (label) options.splice(this.emptyLabel() === null ? 0 : 1, 0, { value: EVERYWHERE, label });
    return options;
  });
  protected override select(option: string): void {
    this.everywhere.set(option === EVERYWHERE);
    this.value.set(option === EVERYWHERE ? null : idFromOption(option));
  }
}

@Component({
  selector: 'app-category-select',
  standalone: true,
  imports: [AppSelect],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: TEMPLATE,
})
export class CategorySelect extends MasterDataPicker {
  readonly scope = input.required<CategoryScope>();
  protected readonly options = computed(() => categoryOptions(this.store.categories(), this.scope(), this.value()));
}

@Component({
  selector: 'app-storage-location-select',
  standalone: true,
  imports: [AppSelect],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: TEMPLATE,
})
export class StorageLocationSelect extends MasterDataPicker {
  protected readonly options = computed(() => storageOptions(this.store.storage(), this.value()));
}
