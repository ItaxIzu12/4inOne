import { ChangeDetectionStrategy, Component, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import { StateBlock } from '../../../shared/ui/data/state-block';
import { SearchField } from '../../../shared/ui/data/search-field';
import { Modal } from '../../../shared/ui/modal/modal';
import { AppSelect, SelectOption } from '../../../shared/ui/form/select';
import { AppIcon } from '../../../shared/ui/icons/app-icon';
import { Feedback } from '../../../shared/ui/save-feedback/save-feedback';
import { HAUSHALT_DATA_PROVIDER } from '../data/household-data-provider';
import { Id } from '../data/household-api.service';
import { HomeMasterDataStore } from '../data/masterdata.store';
import { PantryApi } from '../data/pantry-api.service';
import { ExpiryState, PantryBatchDto, PantryOverviewDto, PantryProductDto, StockResult, TakeKind } from '../data/pantry.models';
import { DISCLAIMER, expiryText, newRequestId } from '../shared/pantry-rules';
import { SYSTEM_UNITS, ShoppingUnit } from '../shared/shopping-rules';
import { LowStockCard } from './low-stock-card';
import { PantryDetail } from './pantry-detail';
import { PantryProductForm } from './pantry-product-form';
import { PantryStockDialog, StockMode, pantryErrorText } from '../shared/pantry-stock-dialog';

type View = 'alle' | 'ablauf' | 'knapp' | 'archiv';

const EXPIRY_LABEL: Partial<Record<ExpiryState, string>> = {
  verbrauch_ueberschritten: 'Verbrauchsdatum überschritten',
  mhd_ueberschritten: 'MHD überschritten',
  bald: 'Läuft bald ab',
};

/**
 * Haushalt › Vorräte (Home Phase 06, docs/home/HOME_PANTRY_MANAGEMENT.md): was zu Hause da ist, wo es liegt und was
 * bald abläuft. Der Bestand kommt immer vom Server (Chargen und Bewegungen) – die Seite rechnet nichts selbst fort,
 * sie zeigt nach jedem Vorgang den zurückgegebenen Stand. Kinder sehen nur Verbrauchen und Hinzufügen.
 */
@Component({
  selector: 'app-vorraete-tab',
  imports: [AppIcon, AppSelect, LowStockCard, Modal, PantryDetail, PantryProductForm, PantryStockDialog, SearchField, StateBlock],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './supplies-tab.html',
  styleUrls: ['../shared/household-common.scss', './supplies-tab.scss'],
})
export class VorraeteTab {
  private readonly api = inject(PantryApi);
  private readonly shopping = inject(HAUSHALT_DATA_PROVIDER);
  private readonly masterData = inject(HomeMasterDataStore, { optional: true });

  /** Hochzählen = „Vorrat hinzufügen“ aus dem Seitenkopf */
  readonly newRequest = input(0);
  readonly saved = output<Feedback>();

  protected readonly disclaimer = DISCLAIMER;
  protected readonly data = signal<PantryOverviewDto | null>(null);
  protected readonly loadError = signal(false);
  protected readonly actionError = signal('');
  protected readonly view = signal<View>('alle');
  protected readonly search = signal('');
  protected readonly location = signal('');
  protected readonly category = signal('');

  // Dialoge
  protected readonly detailId = signal<Id | null>(null);
  protected readonly detail = signal<PantryProductDto | null>(null);
  protected readonly stockOpen = signal(false);
  protected readonly stockMode = signal<StockMode>('add');
  protected readonly stockProduct = signal<PantryProductDto | null>(null);
  protected readonly stockBatch = signal<PantryBatchDto | null>(null);
  protected readonly stockKind = signal<TakeKind>('verbrauch');
  protected readonly formOpen = signal(false);
  protected readonly formProduct = signal<PantryProductDto | null>(null);
  protected readonly pickOpen = signal(false);
  protected readonly pickQuery = signal('');
  /** Nach „Neues Produkt“ aus dem Hinzufügen-Weg direkt den Bestand erfassen */
  private addAfterCreate = false;
  private readonly busy = new Set<Id>();

  constructor() {
    this.masterData?.load();
    this.load();
    effect(() => {
      if (this.newRequest() > 0) untracked(() => this.startAdd());
    });
  }

  protected load(): void {
    this.loadError.set(false);
    this.api.overview(this.view() === 'archiv').subscribe({
      next: (d) => this.data.set(d),
      error: () => this.loadError.set(true),
    });
  }

  protected readonly canManage = computed(() => this.data()?.can_manage ?? false);
  protected readonly today = computed(() => this.data()?.today ?? new Date().toISOString().slice(0, 10));
  protected readonly units = computed<readonly ShoppingUnit[]>(() => [
    ...SYSTEM_UNITS,
    ...(this.masterData?.units() ?? []).map((u) => ({ key: `u${u.id}`, name: u.name, symbol: u.symbol, dimension: u.dimension, factor: Number(u.factor) })),
  ]);

  protected readonly views = computed(() => {
    const h = this.data()?.hints;
    const expiring = h ? h.verbrauch_ueberschritten.length + h.mhd_ueberschritten.length + h.bald.length : 0;
    const low = h ? h.niedrig.length + h.leer.length : 0;
    const views: { key: View; label: string; count: number }[] = [
      { key: 'alle', label: 'Alle', count: 0 },
      { key: 'ablauf', label: 'Läuft ab', count: expiring },
      { key: 'knapp', label: 'Wenig da', count: low },
    ];
    if (this.canManage() || this.view() === 'archiv') views.push({ key: 'archiv', label: 'Archiv', count: 0 });
    return views;
  });
  protected setView(view: View): void {
    const reload = (view === 'archiv') !== (this.view() === 'archiv');
    this.view.set(view);
    if (reload) {
      this.data.set(null);
      this.load();
    }
  }

  /** Hinweiskarte: nur, was Aufmerksamkeit braucht – die schwerste Stufe zuerst. */
  protected readonly hints = computed(() => {
    const d = this.data();
    if (!d || this.view() === 'archiv') return [];
    const names = (ids: Id[]) => ids.map((id) => d.products.find((p) => String(p.id) === String(id))?.name).filter((n): n is string => !!n);
    return [
      { key: 'verbrauch', tone: 'danger', label: 'Verbrauchsdatum überschritten – nicht mehr essen', names: names(d.hints.verbrauch_ueberschritten), view: 'ablauf' as View },
      { key: 'mhd', tone: 'warn', label: 'MHD überschritten – prüfen, oft noch gut', names: names(d.hints.mhd_ueberschritten), view: 'ablauf' as View },
      { key: 'bald', tone: 'warn', label: d.warn_days === 1 ? 'Läuft bis morgen ab' : `Läuft in den nächsten ${d.warn_days} Tagen ab`, names: names(d.hints.bald), view: 'ablauf' as View },
      { key: 'leer', tone: 'neutral', label: 'Aufgebraucht', names: names(d.hints.leer), view: 'knapp' as View },
      { key: 'niedrig', tone: 'neutral', label: 'Wird knapp', names: names(d.hints.niedrig), view: 'knapp' as View },
    ].filter((h) => h.names.length);
  });

  protected readonly locationOptions = computed<SelectOption[]>(() => [
    { value: '', label: 'Alle Lagerorte' },
    ...(this.masterData?.storage() ?? []).filter((s) => !s.is_archived).map((s) => ({ value: String(s.id), label: s.name })),
  ]);
  protected readonly categoryOptions = computed<SelectOption[]>(() => [
    { value: '', label: 'Alle Kategorien' },
    ...(this.masterData?.categories() ?? []).filter((c) => c.scope === 'vorrat' && !c.is_archived).map((c) => ({ value: String(c.id), label: c.name })),
  ]);

  protected readonly products = computed(() => {
    const d = this.data();
    if (!d) return [];
    const q = this.search().trim().toLocaleLowerCase('de');
    const view = this.view();
    const location = this.location();
    return d.products.filter((p) => {
      if (q && !`${p.name} ${p.category_name ?? ''} ${p.description}`.toLocaleLowerCase('de').includes(q)) return false;
      if (location && !p.location_ids.map(String).includes(location) && !(p.batch_count === 0 && String(p.preferred_location_id) === location)) return false;
      if (this.category() && String(p.category_id) !== this.category()) return false;
      if (view === 'ablauf') return !!EXPIRY_LABEL[p.expiry_state];
      if (view === 'knapp') return p.stock_state !== 'ok';
      return true;
    });
  });
  protected readonly filtered = computed(() => !!(this.search().trim() || this.location() || this.category()));
  protected clearFilters(): void {
    this.search.set('');
    this.location.set('');
    this.category.set('');
  }

  protected expiryLabel(p: PantryProductDto): string {
    return EXPIRY_LABEL[p.expiry_state] ?? '';
  }
  protected nextExpiry(p: PantryProductDto): string {
    return p.next_expiry ? expiryText(p.next_expiry.kind, p.next_expiry.date, this.today()) : '';
  }

  // ---------- Detail ----------
  protected openDetail(p: PantryProductDto): void {
    this.detailId.set(p.id);
    this.detail.set(null);
    this.api.product(p.id).subscribe({
      next: (full) => this.detail.set(full),
      error: (e: unknown) => {
        this.detailId.set(null);
        this.actionError.set(pantryErrorText(e));
      },
    });
  }
  protected closeDetail(): void {
    this.detailId.set(null);
    this.detail.set(null);
  }

  /** Neuer Stand eines Produkts (vom Server) in Liste und Detail übernehmen; Hinweise frisch vom Server. */
  private applyProduct(product: PantryProductDto): void {
    const d = this.data();
    if (d) {
      const exists = d.products.some((p) => String(p.id) === String(product.id));
      const products = exists ? d.products.map((p) => (String(p.id) === String(product.id) ? product : p)) : [...d.products, product];
      this.data.set({ ...d, products: products.sort((a, b) => a.name.localeCompare(b.name, 'de')) });
    }
    if (String(this.detailId()) === String(product.id)) this.detail.set(product);
    this.api.overview(this.view() === 'archiv').subscribe({ next: (fresh) => this.data.set(fresh), error: () => undefined });
  }

  // ---------- Vorgänge ----------
  protected openStock(product: PantryProductDto, mode: StockMode, batch: PantryBatchDto | null = null, kind: TakeKind = 'verbrauch'): void {
    const show = (full: PantryProductDto) => {
      this.stockProduct.set(full);
      this.stockBatch.set(batch);
      this.stockMode.set(mode);
      this.stockKind.set(kind);
      this.stockOpen.set(true);
    };
    // Verbrauchen braucht die Chargen (Vorschlag, Warnung) – die Liste hat nur die Summen
    if (product.batches) show(product);
    else this.api.product(product.id).subscribe({ next: show, error: (e: unknown) => this.actionError.set(pantryErrorText(e)) });
  }
  protected stockDone(result: StockResult | PantryProductDto): void {
    this.stockOpen.set(false);
    if ('operation' in result) {
      this.applyProduct(result.product);
      this.saved.emit(this.feedbackFor(result));
    } else {
      this.applyProduct(result);
      this.saved.emit('Haltbarkeit gespeichert.');
    }
  }
  private feedbackFor(result: StockResult): Feedback {
    const op = result.operation;
    const text = `${op.product_name}: ${op.kind_label} ${op.net_text.replace(/^[+−]/, '')}.`;
    return op.can_reverse ? { message: text, actionLabel: 'Rückgängig', action: () => this.reverse(op.id) } : text;
  }
  protected reverse(operationId: Id): void {
    this.api.reverse(operationId, newRequestId()).subscribe({
      next: (r) => {
        this.applyProduct(r.product);
        this.saved.emit('Zurückgenommen.');
      },
      error: (e: unknown) => this.saved.emit(pantryErrorText(e)),
    });
  }

  /** Schnell verbrauchen: bei Stück eins nach Vorschlag (mit Rückgängig), sonst der Dialog für die Menge. */
  protected quickTake(p: PantryProductDto): void {
    if (p.dimension !== 'COUNT' || p.expiry_state === 'verbrauch_ueberschritten') return this.openStock(p, 'take');
    if (this.busy.has(p.id)) return;
    this.busy.add(p.id);
    this.actionError.set('');
    this.api.takeStock(p.id, { kind: 'verbrauch', amount: '1', unit: p.unit, batch_id: null, confirm_use_by: false, request_id: newRequestId() }).subscribe({
      next: (r) => {
        this.busy.delete(p.id);
        this.applyProduct(r.product);
        this.saved.emit(this.feedbackFor(r));
      },
      error: (e: unknown) => {
        this.busy.delete(p.id);
        this.actionError.set(pantryErrorText(e));
      },
    });
  }

  // ---------- Hinzufügen: Produkt wählen oder neu anlegen ----------
  protected startAdd(): void {
    this.pickQuery.set('');
    this.pickOpen.set(true);
  }
  protected readonly pickList = computed(() => {
    const q = this.pickQuery().trim().toLocaleLowerCase('de');
    return (this.data()?.products ?? []).filter((p) => !p.is_archived && (!q || p.name.toLocaleLowerCase('de').includes(q)));
  });
  protected pickProduct(p: PantryProductDto): void {
    this.pickOpen.set(false);
    this.openStock(p, 'add');
  }
  protected newProductFromPick(): void {
    this.pickOpen.set(false);
    this.addAfterCreate = true;
    this.openForm(null);
  }
  protected openForm(product: PantryProductDto | null): void {
    if (!this.canManage()) return;
    this.formProduct.set(product);
    this.formOpen.set(true);
  }
  protected formSaved(product: PantryProductDto): void {
    const wasNew = !this.formProduct();
    this.formOpen.set(false);
    this.applyProduct(product);
    this.saved.emit(wasNew ? `${product.name} angelegt.` : 'Produkt gespeichert.');
    if (this.addAfterCreate) {
      this.addAfterCreate = false;
      this.openStock(product, 'add');
    }
  }
  protected formClosed(): void {
    this.formOpen.set(false);
    this.addAfterCreate = false;
  }
  protected formDeleted(product: PantryProductDto): void {
    this.formOpen.set(false);
    this.closeDetail();
    const d = this.data();
    if (d) this.data.set({ ...d, products: d.products.filter((p) => String(p.id) !== String(product.id)) });
    this.saved.emit(`${product.name} gelöscht.`);
  }
  protected setArchived(product: PantryProductDto, archived: boolean): void {
    this.api.updateProduct(product.id, { archived, version: product.version }).subscribe({
      next: () => {
        this.closeDetail();
        this.load();
        this.saved.emit(archived ? `${product.name} archiviert.` : `${product.name} ist wieder aktiv.`);
      },
      error: (e: unknown) => this.saved.emit(pantryErrorText(e)),
    });
  }

  /** Vorbereitung Einkauf: ein knappes Produkt auf die Standard-Einkaufsliste setzen (Name, ohne Menge). */
  protected toShoppingList(p: PantryProductDto): void {
    this.shopping.addItem(p.name, '', null).subscribe({
      next: () => this.saved.emit(`${p.name} steht auf der Einkaufsliste.`),
      error: (e: unknown) => this.saved.emit(pantryErrorText(e)),
    });
  }
}
