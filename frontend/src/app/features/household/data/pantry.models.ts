import { Id } from './household-api.service';
import { UnitDimension } from '../shared/shopping-rules';

/**
 * Vorräte, Home Phase 06 (docs/home/HOME_PANTRY_MANAGEMENT.md § 4). Dieselben Felder wie backend
 * haushalt/pantry_api.py. Mengen sind Decimal-Texte ohne Exponent ("1.5"); `quantity` einer Charge steht in
 * Basiseinheiten (Stück, g, ml) und ist der Stand, den eine Korrektur als `expected` zurückschickt.
 */

export type ExpiryKind = 'mhd' | 'verbrauch' | 'keine';
export type ExpiryState = 'verbrauch_ueberschritten' | 'mhd_ueberschritten' | 'bald' | 'ok' | 'keine';
export type StockState = 'leer' | 'niedrig' | 'ok';
export type OperationKind = 'zugang' | 'verbrauch' | 'entsorgung' | 'korrektur' | 'umlagerung' | 'storno';
export type TakeKind = 'verbrauch' | 'entsorgung';

export const EXPIRY_KINDS: { value: ExpiryKind; label: string; short: string }[] = [
  { value: 'mhd', label: 'Mindesthaltbarkeitsdatum (MHD)', short: 'MHD' },
  { value: 'verbrauch', label: 'Verbrauchsdatum („zu verbrauchen bis“)', short: 'Verbrauchen bis' },
  { value: 'keine', label: 'Unbekannt oder nicht relevant', short: '' },
];

export interface PantryBatchDto {
  id: Id;
  product_id: Id;
  location_id: Id | null;
  location_name: string | null;
  /** Basiseinheiten (Stück, g, ml) – für die Korrektur als `expected`. */
  quantity: string;
  amount: string;
  unit: string;
  unit_symbol: string;
  amount_text: string;
  amount_in_product_unit: string;
  expiry_kind: ExpiryKind;
  expiry_date: string | null;
  expiry_state: ExpiryState;
  note: string;
  is_empty: boolean;
  created_at: string;
  updated_at: string;
}

export interface PantryProductDto {
  id: Id;
  name: string;
  category_id: Id | null;
  category_name: string | null;
  unit: string;
  unit_symbol: string;
  dimension: UnitDimension;
  description: string;
  min_stock: string | null;
  preferred_location_id: Id | null;
  preferred_location_name: string | null;
  is_archived: boolean;
  archived_at: string | null;
  version: number;
  total: string;
  total_text: string;
  stock_state: StockState;
  expiry_state: ExpiryState;
  next_expiry: { date: string; kind: ExpiryKind } | null;
  batch_count: number;
  locations: string[];
  location_ids: Id[];
  created_at: string;
  updated_at: string;
  /** Nur in der Einzelansicht */
  batches?: PantryBatchDto[];
  suggested_batch_id?: Id | null;
}

export interface PantryHints {
  verbrauch_ueberschritten: Id[];
  mhd_ueberschritten: Id[];
  bald: Id[];
  niedrig: Id[];
  leer: Id[];
}

export interface PantryOverviewDto {
  products: PantryProductDto[];
  hints: PantryHints;
  warn_days: number;
  can_manage: boolean;
  today: string;
}

export interface StockMovementDto {
  batch_id: Id;
  delta: string;
  delta_text: string;
  location_name: string;
  quantity_after_text: string;
}

export interface StockOperationDto {
  id: Id;
  uid: string;
  kind: OperationKind;
  kind_label: string;
  product_id: Id;
  product_name: string;
  created_by_name: string;
  occurred_at: string;
  manual_choice: boolean;
  note: string;
  origin_type: 'manuell' | 'einkauf';
  origin_ref: string;
  reverses_id: Id | null;
  reversed: boolean;
  can_reverse: boolean;
  net_text: string;
  movements: StockMovementDto[];
}

export interface StockResult {
  operation: StockOperationDto;
  replayed: boolean;
  product: PantryProductDto;
}

export interface ProductInput {
  name?: string;
  category_id?: Id | null;
  unit?: string;
  description?: string;
  min_stock?: string | null;
  preferred_location_id?: Id | null;
  archived?: boolean;
  version?: number;
}

export interface AddStockInput {
  amount: string;
  unit: string;
  location_id: Id | null;
  expiry_kind: ExpiryKind;
  expiry_date: string | null;
  note?: string;
  request_id: string;
}

export interface TakeStockInput {
  kind: TakeKind;
  amount: string;
  unit: string;
  batch_id: Id | null;
  confirm_use_by: boolean;
  note?: string;
  request_id: string;
}

export interface CorrectStockInput {
  amount: string;
  unit: string;
  expected: string;
  note?: string;
  request_id: string;
}

export interface MoveStockInput {
  amount: string;
  unit: string;
  location_id: Id | null;
  request_id: string;
}

export interface BatchInput {
  expiry_kind: ExpiryKind;
  expiry_date: string | null;
  note?: string;
}
