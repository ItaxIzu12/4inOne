import { ChangeDetectionStrategy, Component, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { AppIcon } from '../../../shared/ui/icons/app-icon';
import { AppDatePicker } from '../../../shared/ui/form/date-picker';
import { AppSelect, SelectOption } from '../../../shared/ui/form/select';
import {
  HomeLinksApi,
  PurchasePantryItem,
  PurchasePantryState,
  TakeoverLine,
  TakeoverResult,
  homeLinkError,
  newRequestId,
} from '../../../shared/features/connections/home-links-api.service';
import { Id } from '../data/household-api.service';
import { HomeMasterDataStore } from '../data/masterdata.store';
import { PantryApi } from '../data/pantry-api.service';
import { EXPIRY_KINDS, ExpiryKind, PantryProductDto } from '../data/pantry.models';
import { SYSTEM_UNITS, ShoppingUnit } from '../shared/shopping-rules';

const NEW = '__neu__';
const AMOUNT = /^\d{1,7}([.,]\d{1,3})?$/;

/** „2.000“ → „2“, „0.500“ → „0,5“ – wie man eine Menge eintippen würde. */
function plainAmount(raw: string | null): string {
  const n = Number(raw);
  return raw && Number.isFinite(n) && n > 0 ? String(n).replace('.', ',') : '1';
}

interface Draft {
  item: Id;
  name: string;
  quantity: string;
  include: boolean;
  product: string;
  newName: string;
  amount: string;
  unit: string;
  location: string;
  expiryKind: ExpiryKind;
  expiryDate: string;
  requestId: string;
  result: TakeoverResult | null;
}

/**
 * „In Vorräte übernehmen“ (Home Phase 08 § 2): gekaufte Artikel eines abgeschlossenen Einkaufs freiwillig in den
 * Vorrat übernehmen – je Zeile Produkt, Menge, Einheit, Lagerort und Haltbarkeit. Jede Zeile wird einzeln
 * übernommen (nie doppelt, Backend haushalt/shopping_pantry.py); was scheitert, steht mit Grund an der Zeile.
 */
@Component({
  selector: 'app-purchase-pantry',
  imports: [AppIcon, AppDatePicker, AppSelect],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './purchase-pantry.html',
  styleUrls: ['../shared/household-common.scss', '../shared/home-links.scss', './purchase-pantry.scss'],
})
export class PurchasePantry {
  private readonly api = inject(HomeLinksApi);
  private readonly pantry = inject(PantryApi);
  private readonly masterData = inject(HomeMasterDataStore, { optional: true });

  readonly tripId = input.required<Id>();

  protected readonly state = signal<PurchasePantryState | null>(null);
  protected readonly loadError = signal('');
  protected readonly error = signal('');
  protected readonly busy = signal(false);
  protected readonly editing = signal(false);
  protected readonly drafts = signal<Draft[]>([]);
  protected readonly products = signal<PantryProductDto[]>([]);
  protected readonly canManage = signal(false);
  protected readonly summary = signal('');
  protected readonly undoing = signal<Id | null>(null);
  /** Zeilenfehler erst nach dem ersten Absenden zeigen */
  protected readonly tried = signal(false);
  protected readonly expiryKinds = EXPIRY_KINDS.map((k) => ({ value: k.value, label: k.short || 'Ohne Datum' }));

  protected readonly taken = computed(() => (this.state()?.items ?? []).filter((i) => i.taken));
  protected readonly units = computed<readonly ShoppingUnit[]>(() => [
    ...SYSTEM_UNITS,
    ...(this.masterData?.units() ?? []).map((u) => ({ key: `u${u.id}`, name: u.name, symbol: u.symbol, dimension: u.dimension, factor: Number(u.factor) })),
  ]);
  protected readonly unitOptions = computed<SelectOption[]>(() => this.units().map((u) => ({ value: u.key, label: u.symbol || u.name })));
  protected readonly locationOptions = computed<SelectOption[]>(() => [
    { value: '', label: 'Ohne Lagerort' },
    ...(this.masterData?.storage() ?? []).filter((l) => !l.is_archived).map((l) => ({ value: String(l.id), label: l.name })),
  ]);
  protected readonly productOptions = computed<SelectOption[]>(() => [
    ...this.products().map((p) => ({ value: String(p.id), label: p.name })),
    ...(this.canManage() ? [{ value: NEW, label: 'Neues Produkt …' }] : []),
  ]);
  protected readonly chosen = computed(() => this.drafts().filter((d) => d.include && d.result?.status !== 'added').length);

  constructor() {
    this.masterData?.load();
    effect(() => {
      this.tripId();
      untracked(() => this.load());
    });
  }

  protected load(): void {
    this.loadError.set('');
    this.api.purchasePantry(this.tripId()).subscribe({
      next: (s) => this.state.set(s),
      error: (e: unknown) => this.loadError.set(homeLinkError(e, 'Ob der Einkauf schon in den Vorräten ist, konnte nicht geladen werden.')),
    });
  }

  protected start(): void {
    const s = this.state();
    if (!s) return;
    this.error.set('');
    this.summary.set('');
    this.pantry.overview().subscribe({
      next: (o) => {
        this.products.set(o.products);
        this.canManage.set(o.can_manage);
        this.drafts.set(s.items.filter((i) => !i.taken).map((i) => this.draftFor(i, o.can_manage)));
        this.tried.set(false);
        this.editing.set(true);
      },
      error: (e: unknown) => this.error.set(homeLinkError(e, 'Die Vorräte konnten nicht geladen werden.')),
    });
  }

  private draftFor(item: PurchasePantryItem, canManage: boolean): Draft {
    const s = item.suggestion;
    const product = s?.product != null ? String(s.product) : canManage ? NEW : '';
    return {
      item: item.item,
      name: item.name,
      quantity: item.quantity,
      include: !!product,
      product,
      newName: s?.product_name ?? item.name,
      amount: plainAmount(s?.amount ?? null),
      unit: s?.unit || 'stueck',
      location: s?.location != null ? String(s.location) : '',
      expiryKind: 'keine',
      expiryDate: '',
      requestId: newRequestId(),
      result: null,
    };
  }

  protected patch(index: number, change: Partial<Draft>): void {
    this.drafts.update((list) => list.map((d, i) => (i === index ? { ...d, ...change, result: change.result ?? (d.result?.status === 'failed' ? null : d.result) } : d)));
  }

  protected lineError(d: Draft): string {
    if (!d.include) return '';
    if (!d.product) return 'Bitte ein Produkt wählen.';
    if (d.product === NEW && !d.newName.trim()) return 'Bitte einen Namen für das neue Produkt angeben.';
    if (!AMOUNT.test(d.amount.trim()) || Number(d.amount.replace(',', '.')) <= 0) return 'Bitte eine Menge wie 1 oder 0,5 angeben.';
    if (d.expiryKind !== 'keine' && !d.expiryDate) return 'Bitte das Datum angeben oder „Ohne Datum“ wählen.';
    return '';
  }

  protected submit(): void {
    if (this.busy()) return;
    this.tried.set(true);
    const open = this.drafts().filter((d) => d.include && d.result?.status !== 'added');
    if (!open.length) {
      this.error.set('Wähle mindestens einen Artikel aus.');
      return;
    }
    if (open.some((d) => this.lineError(d))) {
      this.error.set('Bitte die markierten Zeilen prüfen.');
      return;
    }
    const lines: TakeoverLine[] = open.map((d) => ({
      item: d.item,
      ...(d.product === NEW ? { new_product: d.newName.trim() } : { product: d.product }),
      amount: d.amount.trim().replace(',', '.'),
      unit: d.unit,
      location: d.location || null,
      expiry_kind: d.expiryKind,
      expiry_date: d.expiryKind === 'keine' || !d.expiryDate ? null : d.expiryDate,
      request_id: d.requestId,
    }));
    this.error.set('');
    this.busy.set(true);
    this.api.takeOver(this.tripId(), lines).subscribe({
      next: (r) => {
        this.busy.set(false);
        this.state.set(r);
        const byItem = new Map(r.results.map((x) => [String(x.item), x]));
        this.drafts.update((list) => list.map((d) => ({ ...d, result: byItem.get(String(d.item)) ?? d.result })));
        const added = r.results.filter((x) => x.status === 'added').length;
        const failed = r.results.filter((x) => x.status === 'failed').length;
        const already = r.results.filter((x) => x.status === 'already').length;
        this.summary.set(
          [added ? `${added} übernommen` : '', already ? `${already} waren schon im Vorrat` : '', failed ? `${failed} nicht übernommen` : '']
            .filter(Boolean)
            .join(' · ') + '.',
        );
        if (!failed) this.editing.set(false);
      },
      error: (e: unknown) => {
        this.busy.set(false);
        this.error.set(homeLinkError(e));
      },
    });
  }

  protected undo(item: PurchasePantryItem): void {
    if (this.undoing()) return;
    this.undoing.set(item.item);
    this.error.set('');
    this.api.undoTakeOver(this.tripId(), item.item).subscribe({
      next: (s) => {
        this.undoing.set(null);
        this.state.set(s);
        this.summary.set(`${item.name}: Übernahme zurückgenommen.`);
      },
      error: (e: unknown) => {
        this.undoing.set(null);
        this.error.set(homeLinkError(e));
      },
    });
  }

  protected cancel(): void {
    this.editing.set(false);
    this.error.set('');
  }

  protected isNew(d: Draft): boolean {
    return d.product === NEW;
  }
}
