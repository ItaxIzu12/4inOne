import { HttpErrorResponse } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import { AppDatePicker } from '../../../shared/ui/form/date-picker';
import { Field } from '../../../shared/ui/form/field';
import { ModalForm } from '../../../shared/ui/form/modal-form';
import { AppSelect, SelectOption } from '../../../shared/ui/form/select';
import { AppIcon } from '../../../shared/ui/icons/app-icon';
import { Id } from '../data/household-api.service';
import { PantryApi } from '../data/pantry-api.service';
import { EXPIRY_KINDS, ExpiryKind, PantryBatchDto, PantryProductDto, StockResult, TakeKind } from '../data/pantry.models';
import { StorageLocationSelect } from '../shared/masterdata-pickers';
import { compatibleUnits, expiryText, EXPIRY_ADVICE, newRequestId, toBase, unitFor } from '../shared/pantry-rules';
import { ShoppingUnit } from '../shared/shopping-rules';

export type StockMode = 'add' | 'take' | 'correct' | 'move' | 'expiry';

/** Aus einer Fehlerantwort der API eine Meldung für Menschen (Feldfehler, 409, Netz). */
export function pantryErrorText(error: unknown): string {
  if (error instanceof HttpErrorResponse) {
    if (error.status === 0) return 'Keine Verbindung – nichts wurde gespeichert. Versuch es gleich noch einmal; doppelt wird nichts gebucht.';
    const body = error.error;
    if (body && typeof body === 'object') {
      if (typeof body.detail === 'string') return body.detail;
      for (const [key, value] of Object.entries(body)) {
        if (key === 'code') continue;
        if (Array.isArray(value) && typeof value[0] === 'string') return value[0];
        if (typeof value === 'string') return value;
      }
    }
    if (Array.isArray(body) && typeof body[0] === 'string') return body[0];
  }
  return 'Das hat nicht geklappt. Bitte versuch es noch einmal.';
}

/**
 * Ein Dialog für alle Bestandsvorgänge (Home Phase 06, docs/home/HOME_STOCK_MOVEMENT_RULES.md): Zugang, Verbrauch/
 * Entsorgung, Korrektur, Umlagerung und Haltbarkeit ändern. Jede Öffnung hat eine eigene Anfrage-ID – ein Doppeltipp
 * bucht nichts doppelt. Beim Verbrauch schlägt er die Charge mit der frühesten Haltbarkeit vor und warnt vor
 * überschrittenen Verbrauchsdaten; eine Handauswahl bleibt möglich und wird im Verlauf vermerkt.
 */
@Component({
  selector: 'app-pantry-stock-dialog',
  imports: [AppDatePicker, AppIcon, AppSelect, Field, ModalForm, StorageLocationSelect],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './pantry-stock-dialog.html',
  styleUrls: ['../shared/household-common.scss', './pantry-stock-dialog.scss'],
})
export class PantryStockDialog {
  private readonly api = inject(PantryApi);

  readonly open = input.required<boolean>();
  readonly mode = input.required<StockMode>();
  readonly product = input.required<PantryProductDto | null>();
  readonly batch = input<PantryBatchDto | null>(null);
  readonly takeKind = input<TakeKind>('verbrauch');
  readonly canManage = input(true);
  readonly units = input.required<readonly ShoppingUnit[]>();
  readonly today = input.required<string>();
  readonly closed = output<void>();
  readonly done = output<StockResult | PantryProductDto>();

  protected readonly expiryKinds = EXPIRY_KINDS;
  protected readonly amount = signal('');
  protected readonly unit = signal('');
  protected readonly location = signal<Id | null>(null);
  protected readonly expiryKind = signal<ExpiryKind>('mhd');
  protected readonly expiryDate = signal('');
  protected readonly note = signal('');
  protected readonly kind = signal<TakeKind>('verbrauch');
  /** 'auto' = Vorschlag (früheste Haltbarkeit zuerst) oder die Id einer Charge */
  protected readonly choice = signal<string>('auto');
  protected readonly confirmUseBy = signal(false);
  protected readonly saving = signal(false);
  protected readonly error = signal('');
  private expected = '';
  private requestId = newRequestId();

  constructor() {
    let wasOpen = false;
    effect(() => {
      const open = this.open();
      untracked(() => {
        if (open && !wasOpen) this.reset();
        wasOpen = open;
      });
    });
  }

  private reset(): void {
    const product = this.product();
    const batch = this.batch();
    const mode = this.mode();
    this.error.set('');
    this.saving.set(false);
    this.confirmUseBy.set(false);
    this.note.set(batch && mode === 'expiry' ? batch.note : '');
    this.requestId = newRequestId();
    this.kind.set(this.takeKind());
    this.choice.set(batch && mode === 'take' ? String(batch.id) : 'auto');
    this.location.set(mode === 'add' ? product?.preferred_location_id ?? null : null);
    this.expiryKind.set(mode === 'expiry' && batch ? batch.expiry_kind : product?.next_expiry?.kind ?? 'mhd');
    this.expiryDate.set(mode === 'expiry' && batch ? batch.expiry_date ?? '' : '');
    this.expected = batch?.quantity ?? '';
    if ((mode === 'correct' || mode === 'move') && batch) {
      this.amount.set(batch.amount.replace('.', ','));
      this.unit.set(batch.unit);
    } else {
      this.unit.set(product?.unit ?? 'stueck');
      this.amount.set(mode === 'take' && product?.dimension === 'COUNT' ? '1' : '');
    }
  }

  protected readonly title = computed(() => {
    const name = this.product()?.name ?? '';
    switch (this.mode()) {
      case 'add': return `${name}: Bestand hinzufügen`;
      case 'take': return this.kind() === 'entsorgung' ? `${name} entsorgen` : `${name} verbrauchen`;
      case 'correct': return `${name}: Bestand korrigieren`;
      case 'move': return `${name} umlagern`;
      default: return `${name}: Haltbarkeit`;
    }
  });
  protected readonly submitLabel = computed(() => {
    switch (this.mode()) {
      case 'add': return 'Hinzufügen';
      case 'take': return this.kind() === 'entsorgung' ? 'Entsorgen' : 'Verbrauchen';
      case 'correct': return 'Korrigieren';
      case 'move': return 'Umlagern';
      default: return 'Speichern';
    }
  });
  protected readonly icon = computed(() => ({ add: 'plus', take: this.kind() === 'entsorgung' ? 'trash' : 'check', correct: 'edit', move: 'arrow', expiry: 'clock' } as const)[this.mode()]);

  private productUnit = computed(() => unitFor(this.product()?.unit ?? 'stueck', this.units()));
  protected readonly unitOptions = computed<SelectOption[]>(() =>
    compatibleUnits(this.productUnit(), this.units()).map((u) => ({ value: u.key, label: `${u.name} (${u.symbol})` })),
  );
  protected readonly batches = computed(() => (this.product()?.batches ?? []).filter((b) => !b.is_empty));
  protected readonly chosenBatch = computed(() => this.batches().find((b) => String(b.id) === this.choice()) ?? null);
  protected readonly suggested = computed(() => this.batches().find((b) => String(b.id) === String(this.product()?.suggested_batch_id)) ?? null);
  /** Verbrauch einer Charge, deren Verbrauchsdatum überschritten ist: nur nach ausdrücklicher Bestätigung. */
  protected readonly useByWarning = computed(() => this.mode() === 'take' && this.kind() === 'verbrauch' && this.chosenBatch()?.expiry_state === 'verbrauch_ueberschritten');
  protected readonly onlyExpiredLeft = computed(
    () => this.mode() === 'take' && this.kind() === 'verbrauch' && this.choice() === 'auto' && this.batches().length > 0 && !this.suggested(),
  );
  protected readonly expiryAdvice = EXPIRY_ADVICE;
  protected readonly expiryText = (b: PantryBatchDto) => expiryText(b.expiry_kind, b.expiry_date, this.today());

  protected setChoice(value: string): void {
    this.choice.set(value);
    this.confirmUseBy.set(false);
    this.error.set('');
  }

  /** „Alles“: die ganze gewählte Charge bzw. alles, was der Vorschlag nehmen darf. */
  protected takeAll(): void {
    const batch = this.chosenBatch();
    if (batch) {
      this.amount.set(batch.amount.replace('.', ','));
      this.unit.set(batch.unit);
      return;
    }
    const usable = this.kind() === 'entsorgung' ? this.batches() : this.batches().filter((b) => b.expiry_state !== 'verbrauch_ueberschritten');
    const total = usable.reduce((sum, b) => sum + Number(b.amount_in_product_unit), 0);
    this.amount.set(String(Math.round(total * 1000) / 1000).replace('.', ','));
    this.unit.set(this.product()?.unit ?? 'stueck');
  }

  protected submit(): void {
    const product = this.product();
    if (!product || this.saving()) return;
    const mode = this.mode();
    if (mode === 'expiry') return this.saveExpiry();
    const unit = unitFor(this.unit(), this.units());
    if (!(mode === 'correct' && this.amount().trim() === '0')) {
      const checked = toBase(this.amount(), unit);
      if (!checked.ok) return this.error.set(checked.error);
    }
    if (mode === 'add' && this.expiryKind() !== 'keine' && !this.expiryDate()) return this.error.set('Bitte das Datum angeben (oder „unbekannt“ wählen).');
    if (mode === 'move' && String(this.location() ?? '') === String(this.batch()?.location_id ?? '')) return this.error.set('Bitte einen anderen Lagerort wählen.');
    if (this.useByWarning() && !this.confirmUseBy()) return this.error.set('Bitte bestätige zuerst den Hinweis zum Verbrauchsdatum – oder wähle „Entsorgt“.');
    this.saving.set(true);
    this.error.set('');
    const base = { amount: this.amount().trim(), unit: unit.key, request_id: this.requestId };
    const batch = this.batch();
    const request =
      mode === 'add'
        ? this.api.addStock(product.id, { ...base, location_id: this.location(), expiry_kind: this.expiryKind(), expiry_date: this.expiryKind() === 'keine' ? null : this.expiryDate(), note: this.note().trim() })
        : mode === 'take'
          ? this.api.takeStock(product.id, { ...base, kind: this.kind(), batch_id: this.choice() === 'auto' ? null : this.choice(), confirm_use_by: this.confirmUseBy(), note: this.note().trim() })
          : mode === 'correct'
            ? this.api.correctStock(batch!.id, { ...base, expected: this.expected, note: this.note().trim() })
            : this.api.moveStock(batch!.id, { ...base, location_id: this.location() });
    request.subscribe({
      next: (result) => {
        this.saving.set(false);
        this.done.emit(result);
      },
      error: (e: unknown) => {
        this.saving.set(false);
        // Korrektur auf veraltetem Stand: neuen Stand zeigen; ein zweites Tippen setzt dann bewusst die eigene Zahl
        if (e instanceof HttpErrorResponse && e.status === 409 && e.error?.current?.quantity !== undefined) {
          this.expected = e.error.current.quantity;
          this.requestId = newRequestId();
        }
        this.error.set(pantryErrorText(e));
      },
    });
  }

  private saveExpiry(): void {
    const batch = this.batch();
    if (!batch) return;
    if (this.expiryKind() !== 'keine' && !this.expiryDate()) return this.error.set('Bitte das Datum angeben (oder „unbekannt“ wählen).');
    this.saving.set(true);
    this.api.updateBatch(batch.id, { expiry_kind: this.expiryKind(), expiry_date: this.expiryKind() === 'keine' ? null : this.expiryDate(), note: this.note().trim() }).subscribe({
      next: (product) => {
        this.saving.set(false);
        this.done.emit(product);
      },
      error: (e: unknown) => {
        this.saving.set(false);
        this.error.set(pantryErrorText(e));
      },
    });
  }
}
