import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import { RowMenu, RowMenuItem } from '../../../shared/ui/data/row-menu';
import { StateBlock } from '../../../shared/ui/data/state-block';
import { Modal } from '../../../shared/ui/modal/modal';
import { AppIcon } from '../../../shared/ui/icons/app-icon';
import { Id } from '../data/household-api.service';
import { PantryApi } from '../data/pantry-api.service';
import { PantryBatchDto, PantryProductDto, StockOperationDto, TakeKind } from '../data/pantry.models';
import { DISCLAIMER, EXPIRY_ADVICE, expiryText } from '../shared/pantry-rules';
import { StockMode } from '../shared/pantry-stock-dialog';

export interface StockRequest {
  product: PantryProductDto;
  mode: StockMode;
  batch: PantryBatchDto | null;
  kind: TakeKind;
}

/**
 * Produktdetail (Home Phase 06): Chargen mit Lagerort und Haltbarkeit, je Charge Verbrauchen/Umlagern/Korrigieren/
 * Entsorgen, darunter der Verlauf aller Bewegungen mit „Zurücknehmen“. Die Aktionen selbst laufen im Bestandsdialog
 * der Seite; dieser Dialog zeigt nur an und meldet, was gewünscht ist.
 */
@Component({
  selector: 'app-pantry-detail',
  imports: [AppIcon, DatePipe, Modal, RowMenu, StateBlock],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './pantry-detail.html',
  styleUrls: ['../shared/household-common.scss', './pantry-detail.scss'],
})
export class PantryDetail {
  private readonly api = inject(PantryApi);

  readonly open = input.required<boolean>();
  readonly product = input.required<PantryProductDto | null>();
  readonly canManage = input(false);
  readonly today = input.required<string>();
  readonly closed = output<void>();
  readonly stock = output<StockRequest>();
  readonly edit = output<PantryProductDto>();
  readonly archive = output<{ product: PantryProductDto; archived: boolean }>();
  readonly shop = output<PantryProductDto>();
  readonly reversed = output<Id>();

  protected readonly disclaimer = DISCLAIMER;
  protected readonly advice = EXPIRY_ADVICE;
  protected readonly history = signal<StockOperationDto[] | null>(null);
  protected readonly historyError = signal(false);
  protected readonly showAll = signal(false);

  constructor() {
    // Verlauf neu laden, sobald ein Produkt (oder ein neuer Stand davon) gezeigt wird
    effect(() => {
      const p = this.product();
      const open = this.open();
      untracked(() => (open && p ? this.loadHistory(p.id) : this.history.set(null)));
    });
  }

  protected loadHistory(id: Id): void {
    this.historyError.set(false);
    this.api.history(id).subscribe({
      next: (ops) => this.history.set(ops),
      error: () => this.historyError.set(true),
    });
  }
  protected readonly shownHistory = computed(() => {
    const all = this.history() ?? [];
    return this.showAll() ? all : all.slice(0, 8);
  });

  protected isNext(p: PantryProductDto, b: PantryBatchDto): boolean {
    return p.batch_count > 1 && String(b.id) === String(p.suggested_batch_id);
  }
  protected readonly batchMenu = computed<RowMenuItem[]>(() => {
    const items: RowMenuItem[] = [{ key: 'take', label: 'Davon verbrauchen', icon: 'check' }];
    if (this.canManage()) {
      items.push(
        { key: 'move', label: 'Umlagern', icon: 'arrow' },
        { key: 'correct', label: 'Menge korrigieren', icon: 'edit' },
        { key: 'expiry', label: 'Haltbarkeit ändern', icon: 'clock' },
        { key: 'discard', label: 'Entsorgen', icon: 'trash', danger: true },
      );
    }
    return items;
  });
  protected onBatch(product: PantryProductDto, b: PantryBatchDto, key: string): void {
    const mode: StockMode = key === 'discard' ? 'take' : (key as StockMode);
    this.stock.emit({ product, mode, batch: b, kind: key === 'discard' ? 'entsorgung' : 'verbrauch' });
  }
  protected request(product: PantryProductDto, mode: StockMode, kind: TakeKind = 'verbrauch'): void {
    this.stock.emit({ product, mode, batch: null, kind });
  }

  protected expiryText(b: PantryBatchDto): string {
    return expiryText(b.expiry_kind, b.expiry_date, this.today());
  }
  protected readonly hasUseByPassed = computed(() => (this.product()?.batches ?? []).some((b) => b.expiry_state === 'verbrauch_ueberschritten'));
  protected readonly hasMhdPassed = computed(() => (this.product()?.batches ?? []).some((b) => b.expiry_state === 'mhd_ueberschritten'));
}
