import { AttachmentItem } from '../../../shared/features/attachments/attachment-field';
import { FolderEntryDto, FolderEntryInput, Id } from './household-api.service';

/** Home Phase 07 (docs/home/HOME_INVENTORY_MANAGEMENT.md): Gegenstände sind Geräte des Haushaltsordners (kind „geraet“). */
export type ItemType = 'moebel' | 'haushaltsgeraet' | 'elektronik' | 'sonstiges';
export type ItemCondition = '' | 'neu' | 'gut' | 'gebraucht' | 'defekt';
export type CoverageKind = 'garantie' | 'gewaehrleistung' | 'eigene';
export type CoverageState = 'aktiv' | 'bald' | 'abgelaufen' | 'kuenftig';
export type MaintenanceMode = 'einmalig' | 'kalender' | 'erledigung';
export type MaintenanceState = 'ueberfaellig' | 'bald' | 'geplant' | 'erledigt' | 'ohne_termin';
export type DocType = 'rechnung' | 'kaufbeleg' | 'anleitung' | 'garantie' | 'wartung' | 'bild' | 'sonstiges';

export interface InventoryDocument extends AttachmentItem {
  doc_type: DocType;
  coverage_id: Id | null;
  record_id: Id | null;
  created_at: string | null;
}

/** Kurzfassung je Gegenstand (Liste und Detail), vom Server berechnet. */
export interface InventorySummary {
  next_maintenance: { id: Id; title: string; date: string; state: MaintenanceState } | null;
  maintenance_count: number;
  coverage: { kind: CoverageKind; end_date: string; state: CoverageState } | null;
  coverage_count: number;
  document_count: number;
}

export interface InventoryItem extends FolderEntryDto {
  item_type: ItemType;
  /** Privat wie alle Beträge im Ordner: null, wenn jemand anderes ihn erfasst hat (`cost_visible` false). */
  purchase_price: string | null;
  purchase_currency: string;
  retailer: string;
  condition: ItemCondition;
  is_archived: boolean;
  archived_at: string | null;
  cover_id: number | null;
  inventory: InventorySummary;
  attachments?: InventoryDocument[];
}

export interface InventoryItemInput extends Partial<FolderEntryInput> {
  kind: 'geraet';
  name: string;
  item_type?: ItemType;
  purchase_price?: string | null;
  purchase_currency?: string;
  retailer?: string;
  condition?: ItemCondition;
  archived?: boolean;
  cover_id?: number | null;
}

export interface CoverageDto {
  id: Id;
  entry_id: Id;
  kind: CoverageKind;
  title: string;
  provider: string;
  start_date: string | null;
  end_date: string;
  terms: string;
  state: CoverageState;
  days_left: number;
  document_ids: number[];
}

export interface CoverageInput {
  entry_id?: Id;
  kind: CoverageKind;
  title: string;
  provider: string;
  start_date: string | null;
  end_date: string;
  terms: string;
}

export interface MaintenancePlanDto {
  id: Id;
  entry_id: Id;
  entry_name: string;
  title: string;
  mode: MaintenanceMode;
  interval_days: number | null;
  interval_months: number | null;
  start_date: string | null;
  next_due: string | null;
  last_done: string | null;
  /** Push so viele Tage vorher (Thema „Haushalt“); null = keine Erinnerung */
  reminder_days: number | null;
  notes: string;
  is_archived: boolean;
  version: number;
  state: MaintenanceState;
  preview: string[];
}

export interface MaintenancePlanInput {
  entry_id?: Id;
  title: string;
  mode: MaintenanceMode;
  interval_days: number | null;
  interval_months: number | null;
  next_due: string | null;
  last_done?: string | null;
  reminder_days: number | null;
  notes: string;
  archived?: boolean;
  version?: number;
}

export interface MaintenanceRecordDto {
  id: Id;
  uid: string;
  entry_id: Id;
  plan_id: Id | null;
  plan_title: string;
  done_on: string;
  due_date: string | null;
  cost: string | null;
  cost_visible: boolean;
  currency: string;
  performed_by: string;
  note: string;
  created_by_name: string;
  created_at: string;
  document_ids: number[];
}

export interface CompleteInput {
  done_on: string;
  cost: string | null;
  currency: string;
  performed_by: string;
  note: string;
  request_id: string;
}

export interface CompleteResult {
  record: MaintenanceRecordDto;
  plan: MaintenancePlanDto;
  replayed: boolean;
}

export interface InventoryOverviewDto {
  maintenance: { id: Id; entry_id: Id; entry_name: string; title: string; next_due: string; state: MaintenanceState }[];
  coverages: { id: Id; entry_id: Id; entry_name: string; kind: CoverageKind; title: string; end_date: string; days_left: number }[];
  today: string;
}

export interface DocumentMeta {
  doc_type: DocType;
  coverage_id?: Id | null;
  record_id?: Id | null;
  name?: string;
}
