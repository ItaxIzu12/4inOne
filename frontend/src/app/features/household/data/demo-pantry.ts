import { HttpErrorResponse } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, of, throwError } from 'rxjs';
import { addDaysIso, todayIso } from '../shared/household-logic';
import {
  expiryState, fromBase, incompatibleMessage, parseAmount, planTake, plain, quantityText, roundBase,
  stockState, suggestionOrder, toBase, unitFor, worstExpiry,
} from '../shared/pantry-rules';
import { ShoppingUnit, SYSTEM_UNITS } from '../shared/shopping-rules';
import { DemoHomeMasterData } from './demo-masterdata';
import { Id } from './household-api.service';
import { PantryApi } from './pantry-api.service';
import {
  AddStockInput, BatchInput, CorrectStockInput, ExpiryKind, MoveStockInput, OperationKind, PantryOverviewDto,
  PantryProductDto, ProductInput, StockOperationDto, StockResult, TakeStockInput,
} from './pantry.models';

interface Product {
  id: string;
  name: string;
  category_id: Id | null;
  unit: string;
  description: string;
  min_stock: number | null;
  preferred_location_id: Id | null;
  archived_at: string | null;
  version: number;
  created_at: string;
  updated_at: string;
}
interface Batch {
  id: string;
  product_id: string;
  location_id: Id | null;
  base: number;
  unit: string;
  expiry_kind: ExpiryKind;
  expiry_date: string | null;
  note: string;
  emptied: boolean;
  created_at: string;
  updated_at: string;
}
interface Movement {
  batch_id: string;
  delta: number;
  location_name: string;
  after: number;
}
interface Operation {
  id: string;
  uid: string;
  kind: OperationKind;
  product_id: string;
  by: string;
  at: string;
  manual: boolean;
  note: string;
  request_id: string | null;
  reverses: string | null;
  movements: Movement[];
}

const KIND_LABELS: Record<OperationKind, string> = {
  zugang: 'Zugang', verbrauch: 'Verbrauch', entsorgung: 'Entsorgung', korrektur: 'Bestandskorrektur', umlagerung: 'Umlagerung', storno: 'Zurückgenommen',
};
const ME = 'Sophie';

function error(status: number, body: unknown): Observable<never> {
  return throwError(() => new HttpErrorResponse({ status, error: body }));
}
function fieldError(field: string, message: string, code = 'invalid'): Observable<never> {
  return error(400, { [field]: [message], code });
}
const stamp = () => new Date().toISOString();

/**
 * Vorräte der Demo im Speicher – dieselben Regeln wie backend haushalt/pantry.py (Chargen, Bewegungen, Vorschlag nach
 * Haltbarkeit, keine negativen Bestände, request_id, Rücknahme). Nichts erreicht ein echtes Konto (AGENTS.md § 5).
 */
@Injectable()
export class DemoPantryApi extends PantryApi {
  private readonly master = inject(DemoHomeMasterData);
  private seq = 0;
  private readonly products: Product[] = [];
  private readonly batches: Batch[] = [];
  private readonly operations: Operation[] = [];

  constructor() {
    super();
    this.master.pantryUsageOf = (kind, id) => this.usage(kind, id);
    this.seed();
  }

  // ---------- Grundlagen ----------
  private next(prefix: string): string {
    return `demo-${prefix}-${++this.seq}`;
  }
  private units(): ShoppingUnit[] {
    return [
      ...SYSTEM_UNITS,
      ...this.master.units.map((u) => ({ key: `u${u.id}`, name: u.name, symbol: u.symbol, dimension: u.dimension, factor: Number(u.factor) })),
    ];
  }
  private unit(key: string): ShoppingUnit {
    return unitFor(key, this.units());
  }
  private today(): string {
    return todayIso();
  }
  private location(id: Id | null) {
    return id == null ? null : this.master.storage.find((s) => String(s.id) === String(id)) ?? null;
  }
  private open(productId: string): Batch[] {
    return this.batches.filter((b) => b.product_id === productId && !b.emptied);
  }
  private find(id: Id): Product | undefined {
    return this.products.find((p) => p.id === String(id));
  }
  private usage(kind: 'storage' | 'unit' | 'category', id: Id) {
    if (kind === 'storage') {
      return {
        products: this.products.filter((p) => String(p.preferred_location_id) === String(id)).length,
        batches: this.batches.filter((b) => String(b.location_id) === String(id)).length,
      };
    }
    if (kind === 'unit') {
      const key = `u${id}`;
      return { products: this.products.filter((p) => p.unit === key).length, batches: this.batches.filter((b) => b.unit === key).length };
    }
    return { products: this.products.filter((p) => String(p.category_id) === String(id)).length };
  }

  // ---------- Darstellung ----------
  private productDto(p: Product, detail = false): PantryProductDto {
    const unit = this.unit(p.unit);
    const today = this.today();
    const warn = this.warnDays();
    const open = this.open(p.id);
    const total = roundBase(open.reduce((s, b) => s + b.base, 0));
    const states = open.map((b) => expiryState(b.expiry_kind, b.expiry_date, today, warn));
    const dated = open.filter((b) => b.expiry_date).sort((a, b) => (a.expiry_date! < b.expiry_date! ? -1 : 1));
    const category = this.master.category(p.category_id);
    const preferred = this.location(p.preferred_location_id);
    const dto: PantryProductDto = {
      id: p.id, name: p.name, category_id: p.category_id, category_name: category?.name ?? null, unit: p.unit,
      unit_symbol: unit.symbol, dimension: unit.dimension, description: p.description,
      min_stock: p.min_stock == null ? null : plain(p.min_stock), preferred_location_id: p.preferred_location_id,
      preferred_location_name: preferred?.name ?? null, is_archived: !!p.archived_at, archived_at: p.archived_at,
      version: p.version, total: plain(fromBase(total, unit)), total_text: quantityText(total, unit),
      stock_state: stockState(total, p.min_stock == null ? null : p.min_stock * unit.factor),
      expiry_state: worstExpiry(states),
      next_expiry: dated.length ? { date: dated[0].expiry_date!, kind: dated[0].expiry_kind } : null,
      batch_count: open.length,
      locations: [...new Set(open.map((b) => this.location(b.location_id)?.name).filter((n): n is string => !!n))].sort(),
      location_ids: [...new Set(open.map((b) => b.location_id).filter((id): id is Id => id != null))],
      created_at: p.created_at, updated_at: p.updated_at,
    };
    if (detail) {
      const ordered = [...open].sort((a, b) => {
        if (!a.expiry_date !== !b.expiry_date) return a.expiry_date ? -1 : 1;
        if (a.expiry_date !== b.expiry_date) return a.expiry_date! < b.expiry_date! ? -1 : 1;
        return a.created_at < b.created_at ? -1 : 1;
      });
      dto.batches = ordered.map((b) => {
        const bu = this.unit(b.unit);
        return {
          id: b.id, product_id: p.id, location_id: b.location_id, location_name: this.location(b.location_id)?.name ?? null,
          quantity: plain(b.base), amount: plain(fromBase(b.base, bu)), unit: b.unit, unit_symbol: bu.symbol,
          amount_text: quantityText(b.base, bu), amount_in_product_unit: plain(fromBase(b.base, unit)),
          expiry_kind: b.expiry_kind, expiry_date: b.expiry_date, expiry_state: expiryState(b.expiry_kind, b.expiry_date, today, warn),
          note: b.note, is_empty: b.emptied, created_at: b.created_at, updated_at: b.updated_at,
        };
      });
      dto.suggested_batch_id = suggestionOrder(open, today)[0]?.id ?? null;
    }
    return dto;
  }
  private operationDto(op: Operation): StockOperationDto {
    const product = this.find(op.product_id)!;
    const unit = this.unit(product.unit);
    const reversed = this.operations.some((o) => o.reverses === op.id);
    const signed = (d: number) => `${d > 0 ? '+' : '−'}${quantityText(Math.abs(d), unit)}`;
    const net = roundBase(op.movements.reduce((s, m) => s + m.delta, 0));
    return {
      id: op.id, uid: op.uid, kind: op.kind, kind_label: KIND_LABELS[op.kind], product_id: op.product_id, product_name: product.name,
      created_by_name: op.by, occurred_at: op.at, manual_choice: op.manual, note: op.note, origin_type: 'manuell', origin_ref: '',
      reverses_id: op.reverses, reversed, can_reverse: op.kind !== 'storno' && !reversed, net_text: net ? signed(net) : '±0',
      movements: op.movements.map((m) => ({
        batch_id: m.batch_id, delta: plain(m.delta), delta_text: signed(m.delta), location_name: m.location_name,
        quantity_after_text: quantityText(m.after, unit),
      })),
    };
  }
  private warnDays(): number {
    return 3;
  }
  private result(op: Operation, replayed = false): Observable<StockResult> {
    return of({ operation: this.operationDto(op), replayed, product: this.productDto(this.find(op.product_id)!, true) });
  }
  private replay(requestId: string | null | undefined): Operation | undefined {
    return requestId ? this.operations.find((o) => o.request_id === requestId) : undefined;
  }
  private operation(product: Product, kind: OperationKind, requestId: string | null, extra: Partial<Operation> = {}, by = ME): Operation {
    const op: Operation = {
      id: this.next('op'), uid: this.next('uid'), kind, product_id: product.id, by, at: stamp(), manual: false, note: '',
      request_id: requestId, reverses: null, movements: [], ...extra,
    };
    this.operations.unshift(op);
    return op;
  }
  private apply(op: Operation, batch: Batch, delta: number): void {
    batch.base = roundBase(batch.base + delta);
    batch.emptied = batch.base <= 0;
    batch.updated_at = stamp();
    op.movements.push({ batch_id: batch.id, delta, location_name: this.location(batch.location_id)?.name ?? '', after: batch.base });
  }
  private checkUnit(product: Product, key: string): ShoppingUnit | string {
    const unit = this.unit(key);
    const pu = this.unit(product.unit);
    return unit.dimension === pu.dimension ? unit : incompatibleMessage(unit, pu, product.name);
  }

  // ---------- Übersicht und Produkte ----------
  override overview(archived = false): Observable<PantryOverviewDto> {
    const products = this.products.filter((p) => !!p.archived_at === archived).sort((a, b) => a.name.localeCompare(b.name, 'de')).map((p) => this.productDto(p));
    const hints = { verbrauch_ueberschritten: [] as Id[], mhd_ueberschritten: [] as Id[], bald: [] as Id[], niedrig: [] as Id[], leer: [] as Id[] };
    if (!archived) {
      for (const p of products) {
        if (p.expiry_state === 'verbrauch_ueberschritten' || p.expiry_state === 'mhd_ueberschritten' || p.expiry_state === 'bald') hints[p.expiry_state].push(p.id);
        if (p.stock_state === 'niedrig' || p.stock_state === 'leer') hints[p.stock_state].push(p.id);
      }
    }
    return of({ products, hints, warn_days: this.warnDays(), can_manage: true, today: this.today() });
  }
  override product(id: Id): Observable<PantryProductDto> {
    const p = this.find(id);
    return p ? of(this.productDto(p, true)) : error(404, { detail: 'Nicht gefunden.' });
  }
  override createProduct(input: ProductInput): Observable<PantryProductDto> {
    const name = (input.name ?? '').trim();
    if (!name) return fieldError('name', 'Bitte einen Namen eingeben.');
    if (this.products.some((p) => p.name.toLocaleLowerCase('de') === name.toLocaleLowerCase('de'))) {
      return fieldError('name', 'Ein Produkt mit diesem Namen gibt es schon (auch im Archiv).');
    }
    const min = input.min_stock == null || input.min_stock === '' ? null : parseAmount(input.min_stock);
    if (min != null && (!Number.isFinite(min) || min < 0)) return fieldError('min_stock', 'Bitte eine Zahl ab 0 mit höchstens drei Nachkommastellen angeben.');
    const product: Product = {
      id: this.next('product'), name, category_id: input.category_id ?? null, unit: input.unit || 'stueck', description: input.description ?? '',
      min_stock: min, preferred_location_id: input.preferred_location_id ?? null, archived_at: null, version: 1, created_at: stamp(), updated_at: stamp(),
    };
    this.products.push(product);
    return of(this.productDto(product, true));
  }
  override updateProduct(id: Id, input: ProductInput): Observable<PantryProductDto> {
    const p = this.find(id);
    if (!p) return error(404, { detail: 'Nicht gefunden.' });
    if (input.version === undefined) return fieldError('version', 'Bitte die Seite neu laden und noch einmal speichern.');
    if (input.version !== p.version) {
      return error(409, { detail: 'Inzwischen hat jemand dieses Produkt geändert. Prüfe den neuen Stand und speichere noch einmal.', code: 'conflict', current: this.productDto(p, true) });
    }
    if (input.name !== undefined) {
      const name = input.name.trim();
      if (!name) return fieldError('name', 'Bitte einen Namen eingeben.');
      if (this.products.some((o) => o !== p && o.name.toLocaleLowerCase('de') === name.toLocaleLowerCase('de'))) {
        return fieldError('name', 'Ein Produkt mit diesem Namen gibt es schon (auch im Archiv).');
      }
      p.name = name;
    }
    let min = input.min_stock === undefined ? p.min_stock : input.min_stock == null || input.min_stock === '' ? null : parseAmount(input.min_stock);
    if (min != null && (!Number.isFinite(min) || min < 0)) return fieldError('min_stock', 'Bitte eine Zahl ab 0 mit höchstens drei Nachkommastellen angeben.');
    if (input.unit && input.unit !== p.unit) {
      const old = this.unit(p.unit);
      const next = this.unit(input.unit);
      if (old.dimension !== next.dimension && this.batches.some((b) => b.product_id === p.id)) {
        return fieldError('unit', `${p.name} hat schon Bestand in ${old.name} – Stück, Gewicht und Volumen lassen sich nicht ineinander umrechnen. Leg dafür ein neues Produkt an.`, 'incompatible_unit');
      }
      if (old.dimension === next.dimension && min != null && input.min_stock === undefined) min = Math.round((min * old.factor / next.factor) * 1000) / 1000;
      p.unit = input.unit;
    }
    p.min_stock = min;
    if (input.category_id !== undefined) p.category_id = input.category_id;
    if (input.description !== undefined) p.description = input.description;
    if (input.preferred_location_id !== undefined) p.preferred_location_id = input.preferred_location_id;
    if (input.archived !== undefined) p.archived_at = input.archived ? p.archived_at ?? stamp() : null;
    p.version += 1;
    p.updated_at = stamp();
    return of(this.productDto(p, true));
  }
  override deleteProduct(id: Id): Observable<void> {
    const p = this.find(id);
    if (!p) return error(404, { detail: 'Nicht gefunden.' });
    const ops = this.operations.filter((o) => o.product_id === p.id).length;
    if (ops) return error(409, { detail: `„${p.name}“ hat einen Verlauf und lässt sich nur archivieren.`, code: 'in_use', usage: { operations: ops } });
    this.products.splice(this.products.indexOf(p), 1);
    return of(undefined);
  }

  // ---------- Vorgänge ----------
  override addStock(productId: Id, input: AddStockInput, by = ME): Observable<StockResult> {
    const known = this.replay(input.request_id);
    if (known) return this.result(known, true);
    const p = this.find(productId);
    if (!p) return error(404, { detail: 'Nicht gefunden.' });
    if (p.archived_at) return fieldError('product', 'Das Produkt ist archiviert. Hol es erst aus dem Archiv.');
    const unit = this.checkUnit(p, input.unit || p.unit);
    if (typeof unit === 'string') return fieldError('unit', unit, 'incompatible_unit');
    const amount = toBase(input.amount, unit);
    if (!amount.ok) return fieldError('amount', amount.error);
    if (input.expiry_kind !== 'keine' && !input.expiry_date) return fieldError('expiry_date', 'Bitte das Datum angeben (oder „unbekannt“ wählen).');
    const date = input.expiry_kind === 'keine' ? null : input.expiry_date;
    const location = this.location(input.location_id);
    if (input.location_id != null && (!location || location.is_archived)) return fieldError('location', 'Dieser Lagerort ist archiviert oder gehört nicht zum Haushalt.');
    const note = (input.note ?? '').trim();
    let target = this.open(p.id).find((b) => String(b.location_id) === String(input.location_id ?? null) && b.expiry_kind === input.expiry_kind && b.expiry_date === date && !note);
    if (!target) {
      target = { id: this.next('batch'), product_id: p.id, location_id: input.location_id ?? null, base: 0, unit: unit.key, expiry_kind: input.expiry_kind, expiry_date: date, note, emptied: false, created_at: stamp(), updated_at: stamp() };
      this.batches.push(target);
    }
    const op = this.operation(p, 'zugang', input.request_id, { note }, by);
    this.apply(op, target, amount.base);
    return this.result(op);
  }
  override takeStock(productId: Id, input: TakeStockInput): Observable<StockResult> {
    const known = this.replay(input.request_id);
    if (known) return this.result(known, true);
    const p = this.find(productId);
    if (!p) return error(404, { detail: 'Nicht gefunden.' });
    const unit = this.checkUnit(p, input.unit || p.unit);
    if (typeof unit === 'string') return fieldError('unit', unit, 'incompatible_unit');
    const amount = toBase(input.amount, unit);
    if (!amount.ok) return fieldError('amount', amount.error);
    const today = this.today();
    const open = this.open(p.id);
    if (input.batch_id != null) {
      const chosen = open.find((b) => String(b.id) === String(input.batch_id));
      if (!chosen) return fieldError('batch', 'Diese Charge ist nicht mehr vorhanden.', 'batch_gone');
      if (input.kind === 'verbrauch' && chosen.expiry_kind === 'verbrauch' && chosen.expiry_date && chosen.expiry_date < today && !input.confirm_use_by) {
        return fieldError('batch', 'Das Verbrauchsdatum ist überschritten. Nach Ablauf des Verbrauchsdatums solltest du das Lebensmittel nicht mehr essen.', 'use_by_passed');
      }
    }
    const plan = planTake(open, amount.base, input.kind, today, input.batch_id);
    if (!plan.ok) {
      const shown = input.batch_id != null ? this.unit(open.find((b) => String(b.id) === String(input.batch_id))?.unit ?? p.unit) : this.unit(p.unit);
      return fieldError('amount', `So viel ist nicht da – vorhanden: ${quantityText(plan.available, shown)}.`, 'insufficient');
    }
    const op = this.operation(p, input.kind, input.request_id, { manual: input.batch_id != null, note: (input.note ?? '').trim() });
    for (const step of plan.plan) this.apply(op, step.batch, -step.part);
    return this.result(op);
  }
  override history(productId: Id | null = null): Observable<StockOperationDto[]> {
    return of(this.operations.filter((o) => productId == null || o.product_id === String(productId)).slice(0, 200).map((o) => this.operationDto(o)));
  }
  private batch(id: Id): Batch | undefined {
    return this.batches.find((b) => b.id === String(id));
  }
  override updateBatch(batchId: Id, input: BatchInput): Observable<PantryProductDto> {
    const b = this.batch(batchId);
    if (!b) return error(404, { detail: 'Nicht gefunden.' });
    if (input.expiry_kind !== 'keine' && !input.expiry_date) return fieldError('expiry_date', 'Bitte das Datum angeben (oder „unbekannt“ wählen).');
    b.expiry_kind = input.expiry_kind;
    b.expiry_date = input.expiry_kind === 'keine' ? null : input.expiry_date;
    if (input.note !== undefined) b.note = input.note;
    b.updated_at = stamp();
    return of(this.productDto(this.find(b.product_id)!, true));
  }
  override correctStock(batchId: Id, input: CorrectStockInput): Observable<StockResult> {
    const known = this.replay(input.request_id);
    if (known) return this.result(known, true);
    const b = this.batch(batchId);
    if (!b) return error(404, { detail: 'Nicht gefunden.' });
    const p = this.find(b.product_id)!;
    const unit = this.checkUnit(p, input.unit || b.unit);
    if (typeof unit === 'string') return fieldError('unit', unit, 'incompatible_unit');
    const value = parseAmount(input.amount);
    if (!Number.isFinite(value)) return fieldError('amount', 'Bitte eine Zahl als Menge angeben.');
    if (value < 0) return fieldError('amount', 'Die Menge darf nicht negativ sein.', 'negative');
    let base = 0;
    if (value > 0) {
      const checked = toBase(value, unit);
      if (!checked.ok) return fieldError('amount', checked.error);
      base = checked.base;
    }
    if (Math.abs(b.base - parseAmount(input.expected)) > 1e-6) {
      const bu = this.unit(b.unit);
      return error(409, {
        detail: `Inzwischen hat jemand den Bestand geändert – jetzt sind es ${quantityText(b.base, bu)}. Bitte prüfe die Menge noch einmal.`,
        code: 'conflict', current: { quantity: plain(b.base), quantity_text: quantityText(b.base, bu) },
      });
    }
    const delta = roundBase(base - b.base);
    if (!delta) return fieldError('amount', 'Die Menge ist unverändert.', 'unchanged');
    const op = this.operation(p, 'korrektur', input.request_id, { note: (input.note ?? '').trim() });
    this.apply(op, b, delta);
    return this.result(op);
  }
  override moveStock(batchId: Id, input: MoveStockInput): Observable<StockResult> {
    const known = this.replay(input.request_id);
    if (known) return this.result(known, true);
    const source = this.batch(batchId);
    if (!source || source.emptied) return fieldError('batch', 'Diese Charge ist nicht mehr vorhanden.', 'batch_gone');
    const p = this.find(source.product_id)!;
    const unit = this.checkUnit(p, input.unit || source.unit);
    if (typeof unit === 'string') return fieldError('unit', unit, 'incompatible_unit');
    const amount = toBase(input.amount, unit);
    if (!amount.ok) return fieldError('amount', amount.error);
    if (String(source.location_id) === String(input.location_id ?? null)) return fieldError('location', 'Die Charge liegt schon dort.', 'same_location');
    const location = this.location(input.location_id);
    if (input.location_id != null && (!location || location.is_archived)) return fieldError('location', 'Dieser Lagerort ist archiviert oder gehört nicht zum Haushalt.');
    if (source.base < amount.base - 1e-9) return fieldError('amount', `So viel ist nicht da – vorhanden: ${quantityText(source.base, this.unit(source.unit))}.`, 'insufficient');
    let target = this.open(p.id).find((b) => b !== source && String(b.location_id) === String(input.location_id ?? null) && b.expiry_kind === source.expiry_kind && b.expiry_date === source.expiry_date && b.note === source.note);
    if (!target) {
      target = { ...source, id: this.next('batch'), location_id: input.location_id ?? null, base: 0, emptied: false, created_at: stamp(), updated_at: stamp() };
      this.batches.push(target);
    }
    const op = this.operation(p, 'umlagerung', input.request_id);
    this.apply(op, source, -amount.base);
    this.apply(op, target, amount.base);
    return this.result(op);
  }
  override reverse(operationId: Id, requestId: string): Observable<StockResult> {
    const known = this.replay(requestId);
    if (known) return this.result(known, true);
    const op = this.operations.find((o) => o.id === String(operationId));
    if (!op) return error(404, { detail: 'Nicht gefunden.' });
    if (op.kind === 'storno') return fieldError('non_field_errors', 'Eine Rücknahme lässt sich nicht zurücknehmen – erfasse den Vorgang neu.', 'not_reversible');
    if (this.operations.some((o) => o.reverses === op.id)) return error(409, { detail: 'Dieser Vorgang wurde schon zurückgenommen.', code: 'conflict', current: {} });
    if (op.movements.some((m) => this.batch(m.batch_id)!.base - m.delta < -1e-9)) {
      return error(409, { detail: 'Das lässt sich nicht mehr zurücknehmen – von dieser Charge wurde inzwischen etwas verbraucht.', code: 'conflict', current: {} });
    }
    const reversal = this.operation(this.find(op.product_id)!, 'storno', requestId, { reverses: op.id });
    for (const m of op.movements) this.apply(reversal, this.batch(m.batch_id)!, -m.delta);
    return this.result(reversal);
  }

  // ---------- Beispieldaten ----------
  private seed(): void {
    const cat = (name: string) => this.master.categories.find((c) => c.scope === 'vorrat' && c.name === name)?.id ?? null;
    const where = (name: string) => this.master.storage.find((s) => s.name === name)?.id ?? null;
    const make = (name: string, unit: string, category: string, location: string, min: number | null = null, description = '') => {
      const product: Product = {
        id: this.next('product'), name, category_id: cat(category), unit, description, min_stock: min,
        preferred_location_id: where(location), archived_at: null, version: 1, created_at: stamp(), updated_at: stamp(),
      };
      this.products.push(product);
      return product;
    };
    const stock = (p: Product, amount: string, unit: string, location: string, kind: ExpiryKind = 'keine', days: number | null = null, by = ME) => {
      this.addStock(p.id, {
        amount, unit, location_id: where(location), expiry_kind: kind, expiry_date: days == null ? null : addDaysIso(days),
        request_id: this.next('seed'),
      }, by).subscribe();
    };
    const milch = make('Milch', 'l', 'Milchprodukte', 'Kühlschrank', 1);
    stock(milch, '1', 'l', 'Kühlschrank', 'mhd', 2);
    stock(milch, '2', 'l', 'Kühlschrank', 'mhd', 9, 'Max');
    const joghurt = make('Joghurt', 'stueck', 'Milchprodukte', 'Kühlschrank');
    stock(joghurt, '3', 'stueck', 'Kühlschrank', 'mhd', -2);
    const hack = make('Hackfleisch', 'g', 'Tiefkühlkost', 'Kühlschrank', null, 'Gemischt, vom Metzger');
    stock(hack, '400', 'g', 'Kühlschrank', 'verbrauch', -1);
    const erbsen = make('Erbsen', 'g', 'Tiefkühlkost', 'Gefrierfach');
    stock(erbsen, '750', 'g', 'Gefrierfach', 'mhd', 140);
    const eier = make('Eier', 'stueck', 'Milchprodukte', 'Kühlschrank', 4);
    stock(eier, '10', 'stueck', 'Kühlschrank', 'mhd', 12);
    const mehl = make('Mehl', 'kg', 'Trockenwaren', 'Vorratsschrank', 1);
    stock(mehl, '1', 'kg', 'Vorratsschrank', 'mhd', 200);
    stock(mehl, '500', 'g', 'Vorratsschrank', 'mhd', 90, 'Max');
    const nudeln = make('Nudeln', 'g', 'Trockenwaren', 'Vorratsschrank', 500);
    stock(nudeln, '500', 'g', 'Vorratsschrank', 'mhd', 300);
    const kaffee = make('Kaffee', 'g', 'Getränke', 'Vorratsschrank', 250);
    stock(kaffee, '500', 'g', 'Vorratsschrank', 'mhd', 60);
    this.takeStock(kaffee.id, { kind: 'verbrauch', amount: '500', unit: 'g', batch_id: null, confirm_use_by: false, request_id: this.next('seed') }).subscribe();
    const tomaten = make('Tomaten (Dose)', 'stueck', 'Konserven', 'Vorratsschrank', 2);
    stock(tomaten, '4', 'stueck', 'Vorratsschrank', 'mhd', 400);
    const zahnpasta = make('Zahnpasta', 'stueck', 'Drogerie & Hygiene', 'Badezimmer', 1);
    stock(zahnpasta, '2', 'stueck', 'Badezimmer');
    const spueli = make('Spülmittel', 'ml', 'Putz- & Waschmittel', 'Vorratsschrank', 200);
    stock(spueli, '450', 'ml', 'Vorratsschrank');
    this.takeStock(milch.id, { kind: 'verbrauch', amount: '0,5', unit: 'l', batch_id: null, confirm_use_by: false, request_id: this.next('seed') }).subscribe();
  }
}
