import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { API_BASE_URL } from '../../../core/api.config';

/**
 * Home Phase 08 – Lumiknot Home in der Connection Engine (docs/home/HOME_CONNECTION_ENGINE.md).
 * Sechs freiwillige Verbindungen; Erfolg zeigt die Oberfläche erst, wenn das Backend geantwortet hat.
 */
export type Id = number | string;

export interface HistoryEntry {
  action: string;
  label: string;
  at: string;
}

export interface LinkedTransaction {
  id: number;
  amount: string;
  date: string;
  description: string;
  category: string;
  source?: string;
  /** Nur bei Anschaffungen: warum die Buchung schon dieselbe sein könnte. */
  reason?: string;
}

export interface FinanceBooking {
  transaction: LinkedTransaction;
  created_here: boolean;
  linked_at: string | null;
}

export interface FinanceDefaults {
  amount: string | null;
  date: string;
  description: string;
  category_name: string;
}

export interface FinanceLinkState {
  can_book: boolean;
  booking: FinanceBooking | null;
  defaults: FinanceDefaults | null;
  categories: { id: number; name: string }[];
  /** Einkauf: passende vorhandene Ausgaben · Anschaffung: mögliche Duplikate (409 ohne Bestätigung). */
  suggestions: LinkedTransaction[];
  history: HistoryEntry[];
}

export interface FinanceBookingInput {
  amount?: string;
  date?: string;
  description?: string;
  category?: number | null;
  category_name?: string;
  transaction?: number;
  confirm_new?: boolean;
}

/** 409 bei Anschaffungen: es gibt schon eine Ausgabe, die dieselbe sein könnte. */
export interface DuplicateError {
  detail: string;
  code: 'possible_duplicate';
  candidates: LinkedTransaction[];
}

// --------------------------------------------------------------------------- Einkauf → Vorräte

export interface PurchaseTakeover {
  operation: Id;
  product: { id: Id; name: string };
  at: string;
  by: string;
  text: string;
}

export interface PurchaseSuggestion {
  product: Id | null;
  product_name: string;
  amount: string | null;
  unit: string;
  location: Id | null;
}

export interface PurchasePantryItem {
  item: Id;
  name: string;
  quantity: string;
  taken: PurchaseTakeover | null;
  reversed_count: number;
  suggestion: PurchaseSuggestion | null;
}

export interface PurchasePantryState {
  trip: Id;
  items: PurchasePantryItem[];
  open: number;
}

export interface TakeoverLine {
  item: Id;
  product?: Id | null;
  new_product?: string;
  amount: string;
  unit: string;
  location?: Id | null;
  expiry_kind: 'mhd' | 'verbrauch' | 'keine';
  expiry_date?: string | null;
  request_id: string;
}

export interface TakeoverResult {
  item: Id;
  status: 'added' | 'already' | 'failed';
  error?: string;
  field?: string | null;
}

// --------------------------------------------------------------------------- Niedriger Vorrat → Einkaufsliste

export interface LowStockSuggestion {
  product: Id;
  name: string;
  state: 'niedrig' | 'leer';
  stock_text: string;
  min_stock_text: string;
  suggested_amount: string | null;
  unit: string;
  on_list: { id: Id; name: string } | null;
}

export interface LowStockState {
  suggestions: LowStockSuggestion[];
  lists: { id: Id; name: string }[];
  auto: { list: { id: Id; name: string } | null };
  can_configure: boolean;
}

export interface LowStockResult {
  product: Id;
  status: 'added' | 'on_list' | 'not_low' | 'not_found' | 'failed';
  list?: { id: Id; name: string };
}

// --------------------------------------------------------------------------- Wartung → Planner

export type MaintenanceEventStatus = 'ACTIVE' | 'DIVERGED' | 'DONE' | 'SOURCE_ARCHIVED' | 'EVENT_DELETED' | 'FAILED';

export interface MaintenanceEventLink {
  status: MaintenanceEventStatus;
  status_label: string;
  event: { id: Id; title: string; date: string | null } | null;
  synced_due: string | null;
  created_at: string;
  updated_at: string;
  can_align: boolean;
  can_recreate: boolean;
}

export interface MaintenancePlannerRow {
  plan: Id;
  next_due: string | null;
  archived: boolean;
  can_create: boolean;
  link: MaintenanceEventLink | null;
  history: HistoryEntry[];
}

export interface MaintenancePlannerState {
  entry: Id;
  plans: MaintenancePlannerRow[];
}

// --------------------------------------------------------------------------- Reise → Haushaltsvorbereitung

export interface TripPrepTemplate {
  key: string;
  title: string;
  description: string;
  days_before: number;
  recommended: boolean;
  due: string | null;
  task: {
    id: Id;
    title: string;
    due_date: string | null;
    is_done: boolean;
    archived: boolean;
    moved_by_hand: boolean;
    created_at: string;
  } | null;
}

export interface TripPrepState {
  trip: Id;
  available: boolean;
  problem: string;
  cancelled: boolean;
  templates: TripPrepTemplate[];
  open_tasks: number;
  history: HistoryEntry[];
  results?: { key: string; status: 'created' | 'exists' | 'failed'; task?: Id | null }[];
}

export interface TripPrepChoice {
  key: string;
  title?: string;
  due_date?: string;
}

/** Eine Reise mit Vorbereitungsaufgaben im eigenen Haushalt (GET connections/home/vorbereitung/). */
export interface HomePreparation {
  trip_id: Id;
  title: string;
  start_date: string | null;
  open: number;
  done: number;
  next_due: string | null;
  next_title: string | null;
}

// --------------------------------------------------------------------------- Packliste → Einkaufsliste (Travel TC5)

export type TripShoppingStatus = 'on_list' | 'bought';

export interface TripShoppingState {
  trip: Id;
  available: boolean;
  problem: string;
  /** Markierte Punkte („muss ich kaufen“), die noch nicht auf einer Einkaufsliste stehen. */
  to_buy_open: number;
  /** Name der Liste nur für den eigenen Haushalt, sonst leer. */
  items: { packing_item: Id; status: TripShoppingStatus; list_name: string }[];
  results?: { packing_item: Id; status: 'created' | 'exists' }[];
}

@Injectable({ providedIn: 'root' })
export class HomeLinksApi {
  private readonly http = inject(HttpClient);
  private readonly engine = `${API_BASE_URL}/connections/home`;
  private readonly home = `${API_BASE_URL}/haushalt`;

  // 1. Einkauf → Finanzen
  purchaseFinance(tripId: Id): Observable<FinanceLinkState> {
    return this.http.get<FinanceLinkState>(`${this.engine}/einkaeufe/${tripId}/finanzen/`);
  }
  bookPurchase(tripId: Id, input: FinanceBookingInput): Observable<FinanceLinkState> {
    return this.http.post<FinanceLinkState>(`${this.engine}/einkaeufe/${tripId}/finanzen/`, input);
  }
  unbookPurchase(tripId: Id): Observable<FinanceLinkState> {
    return this.http.delete<FinanceLinkState>(`${this.engine}/einkaeufe/${tripId}/finanzen/`);
  }

  // 2. Einkauf → Vorräte
  purchasePantry(tripId: Id): Observable<PurchasePantryState> {
    return this.http.get<PurchasePantryState>(`${this.home}/einkauf/einkaeufe/${tripId}/vorraete/`);
  }
  takeOver(tripId: Id, lines: TakeoverLine[]): Observable<PurchasePantryState & { results: TakeoverResult[] }> {
    return this.http.post<PurchasePantryState & { results: TakeoverResult[] }>(`${this.home}/einkauf/einkaeufe/${tripId}/vorraete/`, { lines });
  }
  undoTakeOver(tripId: Id, itemId: Id): Observable<PurchasePantryState> {
    return this.http.delete<PurchasePantryState>(`${this.home}/einkauf/einkaeufe/${tripId}/vorraete/${itemId}/`);
  }

  // 3. Niedriger Vorrat → Einkaufsliste
  lowStock(): Observable<LowStockState> {
    return this.http.get<LowStockState>(`${this.home}/vorraete/einkaufsvorschlaege/`);
  }
  /** Ohne Liste (`null`) nimmt der Server die Standardliste und legt „Wocheneinkauf“ an, wenn es noch keine gibt. */
  addLowStock(listId: Id | null, products: Id[]): Observable<{ results: LowStockResult[]; suggestions: LowStockSuggestion[] }> {
    return this.http.post<{ results: LowStockResult[]; suggestions: LowStockSuggestion[] }>(`${this.home}/vorraete/einkaufsvorschlaege/`, { list: listId, products });
  }
  setAutoList(listId: Id | null): Observable<{ list: { id: Id; name: string } | null }> {
    return this.http.put<{ list: { id: Id; name: string } | null }>(`${this.home}/vorraete/einkaufsautomatik/`, { list: listId });
  }

  // 4. Anschaffung → Finanzen
  assetFinance(entryId: Id): Observable<FinanceLinkState> {
    return this.http.get<FinanceLinkState>(`${this.engine}/inventar/${entryId}/finanzen/`);
  }
  bookAsset(entryId: Id, input: FinanceBookingInput): Observable<FinanceLinkState> {
    return this.http.post<FinanceLinkState>(`${this.engine}/inventar/${entryId}/finanzen/`, input);
  }
  unbookAsset(entryId: Id): Observable<FinanceLinkState> {
    return this.http.delete<FinanceLinkState>(`${this.engine}/inventar/${entryId}/finanzen/`);
  }

  // 5. Wartung → Planner
  maintenancePlanner(entryId: Id): Observable<MaintenancePlannerState> {
    return this.http.get<MaintenancePlannerState>(`${this.engine}/inventar/${entryId}/planner/`);
  }
  addMaintenanceEvent(planId: Id): Observable<MaintenancePlannerState> {
    return this.http.post<MaintenancePlannerState>(`${this.engine}/wartungen/${planId}/planner/`, {});
  }
  alignMaintenanceEvent(planId: Id): Observable<MaintenancePlannerState> {
    return this.http.patch<MaintenancePlannerState>(`${this.engine}/wartungen/${planId}/planner/`, { action: 'align' });
  }
  unlinkMaintenanceEvent(planId: Id, deleteEvent: boolean): Observable<MaintenancePlannerState> {
    return this.http.delete<MaintenancePlannerState>(`${this.engine}/wartungen/${planId}/planner/`, {
      params: deleteEvent ? { termin_loeschen: '1' } : {},
    });
  }

  // 6. Reise → Haushaltsvorbereitung
  /** Haushalt › Übersicht (Home Phase 09): Reisevorbereitungen des eigenen Haushalts mit Aufgaben. */
  preparations(): Observable<{ trips: HomePreparation[] }> {
    return this.http.get<{ trips: HomePreparation[] }>(`${this.engine}/vorbereitung/`);
  }
  tripPreparation(tripId: Id): Observable<TripPrepState> {
    return this.http.get<TripPrepState>(`${this.engine}/reisen/${tripId}/vorbereitung/`);
  }
  createTripPreparation(tripId: Id, templates: TripPrepChoice[]): Observable<TripPrepState> {
    return this.http.post<TripPrepState>(`${this.engine}/reisen/${tripId}/vorbereitung/`, { templates });
  }
  removeTripPreparation(tripId: Id, key: string | null): Observable<TripPrepState> {
    return this.http.delete<TripPrepState>(`${this.engine}/reisen/${tripId}/vorbereitung/`, { params: key ? { vorlage: key } : {} });
  }

  // 7. Packliste → Einkaufsliste (Travel TC5)
  tripShopping(tripId: Id): Observable<TripShoppingState> {
    return this.http.get<TripShoppingState>(`${this.engine}/reisen/${tripId}/einkauf/`);
  }
  /** Ohne Auswahl alle markierten Punkte, die noch auf keiner Liste stehen. */
  addTripShopping(tripId: Id, packingItems?: Id[]): Observable<TripShoppingState> {
    return this.http.post<TripShoppingState>(`${this.engine}/reisen/${tripId}/einkauf/`, packingItems ? { packing_items: packingItems } : {});
  }
}

/** Server-Fehler als Satz für Menschen – nie die rohe Antwort. */
export function homeLinkError(error: unknown, fallback = 'Das hat nicht geklappt. Bitte versuch es noch einmal.'): string {
  const e = error as { status?: number; error?: { detail?: unknown } | null };
  if (e?.status === 0) return 'Keine Verbindung. Bitte prüf das Netz und versuch es noch einmal.';
  if (e?.status === 429) return 'Zu viele Anfragen – bitte einen Moment warten.';
  const detail = e?.error?.detail;
  if (typeof detail === 'string' && detail.length < 300) return detail;
  if (e?.status === 404) return 'Das gibt es nicht (mehr). Bitte neu laden.';
  if (e?.status === 403) return 'Dafür fehlt dir die Berechtigung.';
  return fallback;
}

export function newRequestId(): string {
  return globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(16).slice(2)}`;
}
