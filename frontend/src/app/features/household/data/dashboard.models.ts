import { Id, MemberLoadDto, ShoppingListIcon, TaskDto } from './household-api.service';
import { CoverageKind, MaintenanceState } from './inventory.models';
import { ExpiryKind } from './pantry.models';

/**
 * GET /haushalt/dashboard/ (Home Phase 09, docs/home/HOME_DASHBOARD_DATA_SOURCES.md): die ganze Haushaltsübersicht in
 * einer Antwort. Jeder Abschnitt trägt `status` – 'ok', 'error' (nur dieser Abschnitt fehlgeschlagen) oder 'hidden'
 * (Kind-Konten: Inventar und Verträge).
 */
export type SectionStatus = 'ok' | 'error' | 'hidden';
export type Section<T> = ({ status: 'ok' } & T) | { status: 'error' } | { status: 'hidden' };

export interface DashboardTasks {
  due: TaskDto[];
  due_today: number;
  overdue: number;
  done_today: number;
  /** Tagesfortschritt: erledigt / (erledigt + heute fällig + überfällig); total 0 = heute nichts. */
  progress: { done: number; total: number };
  minutes: number;
  /** Mitglieder mit „diesen Monat erledigt“ (Verteilung ab zwei Personen; Zuständige im Aufgabenformular). */
  members: Pick<MemberLoadDto, 'user_id' | 'name' | 'count'>[];
}

/** Ein Raum mit offenen Aufgaben (Träger für tasks-logic.room()). */
export interface DashboardRoom {
  room: string;
  room_id: Id | null;
  room_name: string | null;
  room_icon: string | null;
  open: number;
  overdue: number;
  due_today: number;
  next_in_days: number | null;
}

export interface DashboardRoutines {
  upcoming: TaskDto[];
  total: number;
  days: number;
}

export interface DashboardList {
  id: Id;
  name: string;
  icon: ShoppingListIcon;
  open_items: number;
  updated_at: string | null;
}

export interface DashboardShopping {
  /** Alle aktiven Listen, zuletzt verwendete zuerst (die Karte zeigt vier, der Schnelldialog alle). */
  lists: DashboardList[];
  list_count: number;
  open_items: number;
  last_used_id: Id | null;
  last_used_preview: string[];
  default_list_id: Id | null;
}

export type PantryAlert = 'verbrauch_ueberschritten' | 'mhd_ueberschritten' | 'leer' | 'bald' | 'niedrig';

export interface DashboardPantryItem {
  id: Id;
  name: string;
  states: PantryAlert[];
  total_text: string;
  next_expiry: { date: string; kind: ExpiryKind } | null;
  locations: string[];
  on_list: boolean;
}

export interface DashboardPantry {
  counts: Record<PantryAlert, number>;
  items: DashboardPantryItem[];
  flagged: number;
  products: number;
  warn_days: number;
  can_manage: boolean;
}

export interface DashboardInventory {
  maintenance: { id: Id; entry_id: Id; entry_name: string; title: string; next_due: string; state: MaintenanceState; days: number }[];
  overdue: number;
  upcoming: number;
  coverages: { id: Id; entry_id: Id; entry_name: string; kind: CoverageKind; title: string; end_date: string; days_left: number }[];
  coverage_count: number;
  items: number;
  maintenance_days: number;
  coverage_days: number;
}

export interface DashboardContracts {
  running: number;
  expiring: number;
}

export interface HouseholdDashboardDto {
  today: string;
  generated_at: string;
  has_household: boolean;
  is_child: boolean;
  tasks?: Section<DashboardTasks>;
  rooms?: Section<{ rooms: DashboardRoom[] }>;
  routines?: Section<DashboardRoutines>;
  shopping?: Section<DashboardShopping>;
  pantry?: Section<DashboardPantry>;
  inventory?: Section<DashboardInventory>;
  contracts?: Section<DashboardContracts>;
}

/** Abschnitt nur, wenn er gültig geladen ist – sonst null (Fehler oder ausgeblendet). */
export function ok<T>(section: Section<T> | undefined): ({ status: 'ok' } & T) | null {
  return section && section.status === 'ok' ? section : null;
}
