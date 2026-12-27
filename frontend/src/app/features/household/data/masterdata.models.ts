import { IconName } from '../../../shared/ui/icons/app-icon';
import { Id } from '../data/household-api.service';

/**
 * Haushalt V2 – Stammdaten (docs/home/HOME_API_CONTRACT.md). Dieselben Felder wie backend
 * haushalt/stammdaten_api.py. Alles gehört dem Haushalt; Kind-Konten lesen nur.
 */

/** Wer auf einen Eintrag verweist — Schlüssel wie die API (`usage`). */
export type MasterDataUsage = Partial<Record<'tasks' | 'devices' | 'contracts' | 'storage_locations' | 'products' | 'batches', number>>;

interface MasterDataBase {
  id: Id;
  name: string;
  sort_order: number;
  is_archived: boolean;
  archived_at: string | null;
  created_at: string;
  updated_at: string;
  usage: MasterDataUsage;
  in_use: boolean;
}

/** Symbole für Räume — backend HouseholdRoom.Icon. */
export const ROOM_ICONS: { value: RoomIcon; label: string }[] = [
  { value: 'utensils', label: 'Küche' },
  { value: 'bath', label: 'Bad' },
  { value: 'sofa', label: 'Wohnen' },
  { value: 'bed', label: 'Schlafen' },
  { value: 'blocks', label: 'Kinder' },
  { value: 'washer', label: 'Wäsche' },
  { value: 'door', label: 'Flur' },
  { value: 'desk', label: 'Arbeiten' },
  { value: 'tree', label: 'Draußen' },
  { value: 'household', label: 'Allgemein' },
];
export type RoomIcon = Extract<IconName, 'utensils' | 'bath' | 'sofa' | 'bed' | 'blocks' | 'washer' | 'door' | 'desk' | 'tree' | 'household'>;

export interface RoomDto extends MasterDataBase {
  icon: RoomIcon;
  /** Schlüssel eines vorbelegten Raums (früher feste Auswahl), leer bei eigenen Räumen. */
  legacy_key: string;
}

export interface StorageLocationDto extends MasterDataBase {
  room_id: Id | null;
  room_name: string | null;
}

export type CategoryScope = 'vertrag' | 'geraet' | 'vorrat' | 'inventar' | 'aufgabe';
export const CATEGORY_SCOPES: { value: CategoryScope; label: string }[] = [
  { value: 'vertrag', label: 'Verträge' },
  { value: 'geraet', label: 'Geräte' },
  { value: 'vorrat', label: 'Vorräte' },
  { value: 'inventar', label: 'Inventar' },
  { value: 'aufgabe', label: 'Aufgaben' },
];

export interface HomeCategoryDto extends MasterDataBase {
  scope: CategoryScope;
}

export type UnitDimension = 'COUNT' | 'MASS' | 'VOLUME';
export const UNIT_DIMENSIONS: { value: UnitDimension; label: string; base: string }[] = [
  { value: 'COUNT', label: 'Anzahl', base: 'Stk.' },
  { value: 'MASS', label: 'Gewicht', base: 'g' },
  { value: 'VOLUME', label: 'Volumen', base: 'ml' },
];

export interface HomeUnitDto extends MasterDataBase {
  symbol: string;
  dimension: UnitDimension;
  /** Decimal als Text (z. B. "500.000"): so viele Basiseinheiten. */
  factor: string;
  base_symbol: string;
}

export interface SystemUnitDto {
  key: string;
  name: string;
  symbol: string;
  dimension: UnitDimension;
  factor: string;
}

export interface HomeSettingsDto {
  default_reminder_lead_days: number;
  default_shopping_list_id: Id | null;
  updated_at?: string;
  system_units: SystemUnitDto[];
  reminder_lead_choices: number[];
}

export interface RoomInput { name?: string; icon?: RoomIcon; sort_order?: number; archived?: boolean }
export interface StorageLocationInput { name?: string; room_id?: Id | null; sort_order?: number; archived?: boolean }
export interface CategoryInput { name?: string; scope?: CategoryScope; sort_order?: number; archived?: boolean }
export interface UnitInput { name?: string; symbol?: string; dimension?: UnitDimension; factor?: string; archived?: boolean }
export interface SettingsInput { default_reminder_lead_days?: number; default_shopping_list_id?: Id | null }

/** Welche Stammdatenart — für Verwaltung, Fehlertexte und den Demo-Speicher. */
export type MasterDataKind = 'raeume' | 'lagerorte' | 'kategorien' | 'einheiten';
export type MasterDataItem = RoomDto | StorageLocationDto | HomeCategoryDto | HomeUnitDto;
