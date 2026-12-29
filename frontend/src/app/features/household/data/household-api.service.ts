import { AttachmentItem } from '../../../shared/features/attachments/attachment-field';
import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { map } from 'rxjs/operators';
import { API_BASE_URL } from '../../../core/api.config';

// id ist number | string wie in finance-api.service.ts: die echte API
// liefert Zahlen, der Demo-Provider string-Präfixe ("demo-…"), damit eine
// Demo-ID nie mit einer echten kollidiert.
export type Id = number | string;
export type { PurchaseInsightDto } from '../shared/shopping-rules';
import type { PurchaseInsightDto } from '../shared/shopping-rules';
import { once } from '../../../shared/utils/idempotency';

export type SectionKey =
  | 'obst_gemuese'
  | 'backwaren'
  | 'kuehlregal'
  | 'fleisch_fisch'
  | 'tiefkuehl'
  | 'vorrat'
  | 'getraenke'
  | 'drogerie'
  | 'haushalt'
  | 'kleidung'
  | 'sonstiges';

export interface SectionDto {
  key: SectionKey;
  label: string;
}

/** Symbol einer Einkaufsliste — backend haushalt/models.py ShoppingList.Icon. */
export type ShoppingListIcon = 'wagen' | 'drogerie' | 'baumarkt' | 'getraenke' | 'party';

export interface ShoppingListDto {
  id: Id;
  name: string;
  description: string;
  icon: ShoppingListIcon;
  /** Archivierte Listen sind ausgeblendet und nie Standardliste. */
  archived: boolean;
  item_count: number;
  checked_count: number;
  created_at: string;
  updated_at: string;
  created_by_name: string | null;
}

export interface ShoppingListInput {
  name: string;
  description: string;
  icon: ShoppingListIcon;
  archived?: boolean;
}

/** Wer die Liste sieht und bearbeitet: alle im Haushalt; is_owner = hat sie angelegt. */
export interface ShoppingMemberDto {
  user_id: Id;
  name: string;
  is_owner: boolean;
}

export interface ShoppingItemDto {
  id: Id;
  shopping_list: Id;
  name: string;
  quantity: string;
  notes: string;
  section: SectionKey;
  is_checked: boolean;
  checked_at: string | null;
  checked_by_name: string | null;
  added_by_name: string | null;
  created_at: string;
  updated_at: string;
  // Home Phase 05: Menge als Zahl ("1.500") + Einheit (Schlüssel, eigene „u<id>“); quantity ist der lesbare Text.
  amount: string | null;
  unit: string;
  /** Vom Gerät vergebene ID – offline angelegte Einträge entstehen so nie doppelt. */
  client_id: string | null;
}

export interface ItemSuggestionDto {
  id: Id;
  name: string;
  section: SectionKey;
  use_count: number;
}

export interface ShoppingOverviewDto {
  list: ShoppingListDto;
  members: ShoppingMemberDto[];
  items: ShoppingItemDto[];
  suggestions: ItemSuggestionDto[];
  sections: SectionDto[];
  // Durchschnittspreis pro Artikel aus den letzten Einkäufen (haushalt/
  // services.py price_per_item) — Grundlage des Schätz-Vorschlags.
  price_per_item: string;
  price_from_history: boolean;
  // false für Kind-Konten: sie können einkaufen, aber keine Ausgabe buchen.
  can_book_expense: boolean;
  // Home Phase 05: aus der eigenen Einkaufshistorie (ohne KI), zuletzt genutzte Geschäfte, Vorlagen
  recent: PurchaseInsightDto[];
  frequent: PurchaseInsightDto[];
  due_again: PurchaseInsightDto[];
  stores: string[];
  templates: ShoppingTemplateSummaryDto[];
}

export interface ShoppingTemplateSummaryDto {
  id: Id;
  name: string;
  item_count: number;
}

export interface ShoppingTemplateItemDto {
  id?: Id;
  name: string;
  quantity: string;
  amount: string | null;
  unit: string;
  section?: SectionKey;
  notes: string;
}

export interface ShoppingTemplateDto {
  id: Id;
  name: string;
  items: ShoppingTemplateItemDto[];
  item_count: number;
  created_at: string;
  updated_at: string;
  last_used_at: string | null;
}

export interface ApplyTemplateResult {
  added: number;
  skipped: number;
  list_id: Id;
}

/** Ein gekaufter Artikel eines abgeschlossenen Einkaufs – unveränderliche Momentaufnahme. */
export interface ShoppingTripItemDto {
  uid: string;
  name: string;
  quantity: string;
  amount: string | null;
  unit: string;
  /** Was auf der Liste stand, falls beim Abschluss eine andere Menge bestätigt wurde. */
  planned_quantity: string;
  section: SectionKey;
  notes: string;
}

export interface ShoppingTripDto {
  id: Id;
  /** Stabile Ursprungsreferenz (für spätere Übernahmen in Vorräte/Finanzen). */
  uid: string;
  list_id: Id | null;
  list_name: string;
  purchased_on: string | null;
  store: string;
  amount: string | null;
  item_count: number;
  completed_at: string;
  completed_by_name: string | null;
  /** Nur für die Person, die eingekauft hat (Buchung liegt in deren privaten Finanzen). */
  transaction_id: Id | null;
  booked: boolean;
  items: ShoppingTripItemDto[];
}

export interface CompleteLineInput {
  item_id: Id;
  bought: boolean;
  amount?: string | null;
  unit?: string;
  quantity?: string;
}

export interface CompletePurchaseInput {
  shopping_list: Id | null;
  lines: CompleteLineInput[];
  purchased_on: string;
  store: string;
  /** null = ohne Ausgabe abschließen. */
  amount: number | null;
  /** Schutz vor doppeltem Abschluss: gleiche ID → derselbe Einkauf. */
  request_id: string;
}

export interface NewItemInput {
  name: string;
  quantity?: string;
  amount?: string | null;
  unit?: string;
  section?: SectionKey | null;
  notes?: string;
  shopping_list?: Id | null;
  client_id?: string;
}

export interface ShoppingItemPatch {
  name?: string;
  quantity?: string;
  amount?: string | null;
  unit?: string;
  notes?: string;
  section?: SectionKey;
  is_checked?: boolean;
}

export interface CompleteShoppingResult {
  item_count: number;
  amount: string | null;
  transaction_id: Id | null;
  /** Home Phase 05: true = dieselbe Anfrage kam ein zweites Mal, nichts wurde doppelt abgeschlossen. */
  replayed?: boolean;
  trip?: ShoppingTripDto;
}

export type Effort = 1 | 2 | 3;

export type Recurrence = 'daily' | 'weekly' | 'monthly' | 'yearly';
/** Wo eine Aufgabe anfällt — backend haushalt/models.py Task.Room; '' = ohne Raum. */
export type TaskRoom =
  | ''
  | 'kueche'
  | 'bad'
  | 'wohnzimmer'
  | 'schlafzimmer'
  | 'kinderzimmer'
  | 'waschkueche'
  | 'flur'
  | 'arbeitszimmer'
  | 'aussen'
  | 'alle';
export type TaskPriority = 'niedrig' | 'mittel' | 'hoch';

/** GET /haushalt/aufgaben/woche/ — „Aufgaben im Überblick“. */
export interface TaskWeekStatsDto {
  done_this_week: number;
  done_last_week: number;
  open_total: number;
  assigned_to_me: number;
}
export type TaskStatus = 'open' | 'done';

/** GET /haushalt/aufgaben/routinen/ — Erledigungsrate der aktiven Routinen (4 Wochen). */
export interface RoutineStatsDto {
  completion_rate: number | null;
  done: number;
  expected: number;
}

export interface TaskDto {
  id: Id;
  title: string;
  description: string;
  status: TaskStatus;
  assigned_to: Id | null;
  assigned_to_name: string | null;
  due_date: string | null;
  due_time: string | null;
  recurrence: Recurrence | null;
  recurrence_days: number | null;
  recurrence_months: number | null;
  effort: Effort;
  /** Textspiegel des Raums (früherer fester Schlüssel, 'alle' oder ''); maßgeblich ist `room_id` (Haushalt V2). */
  room: TaskRoom;
  /** Raum aus den Stammdaten (docs/home/HOME_API_CONTRACT.md); null = ohne Raum oder „alle Räume“. */
  room_id?: Id | null;
  room_name?: string | null;
  room_icon?: string | null;
  room_archived?: boolean;
  duration_minutes: number | null;
  priority: TaskPriority;
  rotate: boolean;
  rotation_member_ids: Id[];
  /** Pausierte Routinen erscheinen nicht unter „Heute“ und lassen sich nicht abhaken. */
  is_paused: boolean;
  /** Serie im Rhythmus der Routine (Tage/Wochen/Monate in Folge); null bei einmaligen Aufgaben. */
  streak: number | null;
  is_done: boolean;
  is_overdue: boolean;
  last_done_at: string | null;
  last_done_by_name: string | null;
  updated_at?: string;
  // Home Phase 04 (docs/home/HOME_TASKS_AND_ROUTINES.md) – optional, damit ältere Testdaten gültig bleiben
  /** '' = einmalig · kalender = feste Termine · erledigung = Abstand ab dem letzten Erledigen. */
  recurrence_mode?: RecurrenceMode;
  /** Eigene Kalenderregel (RFC 5545, z. B. FREQ=WEEKLY;INTERVAL=2;BYDAY=SA); '' = einfaches Intervall. */
  rrule?: string;
  recurrence_start?: string | null;
  /** Regulärer Termin des aktuellen Vorkommens (Kalender); weicht vom due_date ab, wenn verschoben. */
  series_date?: string | null;
  is_postponed?: boolean;
  /** Die nächsten Termine (höchstens fünf) – vom Server berechnet. */
  next_dates?: string[];
  category_id?: Id | null;
  category_name?: string | null;
  category_archived?: boolean;
  is_archived?: boolean;
  archived_at?: string | null;
  /** Minuten vor der Fälligkeit (Uhrzeit, sonst 09:00); null = keine Erinnerung. */
  reminder_offset_minutes?: number | null;
  /** Jüngster Verlaufseintrag – das nimmt „Rückgängig“ zurück. */
  last_entry?: TaskEntryRef | null;
}

export type RecurrenceMode = '' | 'kalender' | 'erledigung';
export type TaskEntryKind = 'erledigt' | 'uebersprungen';
export interface TaskEntryRef {
  id: Id;
  kind: TaskEntryKind;
  done_at: string;
  occurrence_date: string | null;
}
/** GET /haushalt/aufgaben/{id}/verlauf/ */
export interface TaskHistoryEntryDto extends TaskEntryRef {
  done_by_name: string | null;
  resulting_due_date: string | null;
  effort: Effort;
}
/** Liste: offen (Standard), erledigte einmalige, archivierte. */
export type TaskListStatus = 'open' | 'done' | 'archived';

export interface TaskInput {
  title: string;
  description: string;
  assigned_to: Id | null;
  due_date: string | null;
  due_time: string | null;
  /** Einfache Wiederholung; für „alle X Tage/Wochen“ stattdessen recurrence_days (ohne recurrence). */
  recurrence?: Recurrence | null;
  recurrence_days?: number | null;
  recurrence_months?: number | null;
  recurrence_mode?: RecurrenceMode;
  rrule?: string;
  category_id?: Id | null;
  reminder_offset_minutes?: number | null;
  effort: Effort;
  /** 'alle' zusammen mit `room_id: null` = alle Räume. */
  room: TaskRoom;
  /** Mitgeschickt = maßgeblich (Haushalt V2); archivierte Räume nur, wenn sie schon gesetzt waren. */
  room_id?: Id | null;
  duration_minutes: number | null;
  priority: TaskPriority;
  rotate: boolean;
  rotation_member_ids: Id[];
}

/** GET /haushalt/uebersicht/ — Gerät in der Übersicht (ohne außer Betrieb gesetzte). */
export interface OverviewDeviceDto {
  id: Id;
  name: string;
  provider: string;
  status: DeviceStatus;
  maintenance_due_date: string | null;
  warranty_end_date: string | null;
}

/** Vertrag in der Übersicht — die nächste Kündigungsfrist zuerst; nie mit Vertragsnummer. */
export interface OverviewContractDto {
  id: Id;
  name: string;
  provider: string;
  cost: string | null;
  billing_cycle: BillingCycle;
  cancellation_deadline: string | null;
  term_outdated?: boolean;
  effective_status: ContractStatus;
}

/** „Demnächst“: Wartung, Garantieende, Kündigungsfrist in den nächsten 30 Tagen (backend services.UPCOMING_DAYS). */
export interface UpcomingDeadlineDto {
  entry_id: Id;
  kind: FolderKind;
  art: DeadlineDto['art'];
  title: string;
  name: string;
  date: string;
  days: number;
}

/** Zählwerte für „Heute“ und die Dashboard-Karte — nur der eigene Haushalt. */
export interface HaushaltSummaryDto {
  open_tasks: number;
  due_today: number;
  overdue_tasks: number;
  recurring_tasks: number;
  done_this_week: number;
  open_shopping_items: number;
  active_lists: number;
  devices: number;
  devices_in_repair: number;
  contracts: number;
  contracts_expiring: number;
  upcoming: number;
}

export interface HaushaltOverviewDto {
  summary: HaushaltSummaryDto;
  open_tasks: number;
  overdue_tasks: number;
  /** Überfällig oder heute fällig (höchstens 5). */
  today: TaskDto[];
  /** Später fällig oder ohne Datum. */
  upcoming: TaskDto[];
  deadlines: UpcomingDeadlineDto[];
  /** Offener Einkauf: Anzahl, einige Artikel, Standardliste. */
  shopping: { open_items: number; preview: string[]; list_id: Id | null };
  open_shopping_items: number;
  devices: number;
  device_list: OverviewDeviceDto[];
  /** Kind-Konten: 0 / leer (Vertragskosten sind Finanzdaten). */
  contracts: number;
  contracts_monthly: string;
  contract_list: OverviewContractDto[];
}

export interface MemberLoadDto {
  user_id: Id;
  name: string;
  points: number;
  count: number;
}

export type FolderKind = 'vertrag' | 'geraet';

export interface DeadlineDto {
  /** laufzeit: automatisch verlängerter Vertrag nach dem eingetragenen Ende — neues Laufzeitende eintragen. */
  art: 'kuendigung' | 'garantie' | 'wartung' | 'laufzeit';
  datum: string;
  titel: string;
}

export type DeviceStatus = 'ACTIVE' | 'REPAIR' | 'RETIRED';
/** EXPIRING wird berechnet (effective_status), nie gespeichert. */
export type ContractStatus = 'ACTIVE' | 'EXPIRING' | 'CANCELLED' | 'ENDED';
export type BillingCycle = 'MONTHLY' | 'QUARTERLY' | 'YEARLY' | 'ONE_TIME';

export interface FolderEntryDto {
  id: Id;
  /** Beträge sind privat: false = von jemand anderem erfasst, `cost`/`monthly_equivalent` kommen dann als null. */
  cost_visible?: boolean;
  kind: FolderKind;
  name: string;
  /** Vertrag: Anbieter; Gerät: Hersteller. */
  provider: string;
  category: string;
  /** Gespeicherter Status (Vertrag: ACTIVE/CANCELLED/ENDED, Gerät: ACTIVE/REPAIR/RETIRED). */
  status: Exclude<ContractStatus, 'EXPIRING'> | DeviceStatus;
  effective_status: ContractStatus | DeviceStatus;
  notes: string;
  // Kosten eines Vertrags — gehören dem Haushalt, werden nicht in Finanzen übertragen.
  cost: string | null;
  billing_cycle: BillingCycle;
  monthly_equivalent: string | null;
  start_date: string | null;
  end_date: string | null;
  notice_period_days: number | null;
  /** Frist in Monaten (kalendarisch); gesetzt ist höchstens eins von beiden. */
  notice_period_months?: number | null;
  cancellation_deadline: string | null;
  /** Automatisch verlängert, eingetragenes Ende vorbei: Kündigungsfrist unbekannt, neues Ende eintragen. */
  term_outdated?: boolean;
  auto_renewal: boolean;
  /** Sensibel: nur in der Detailantwort (getFolderEntry), nie in Listen. */
  contract_number?: string;
  /** Kündigungshinweis so viele Tage vor der Frist (0/7/14/30; 0 = nur am Fristtag). */
  reminder_lead_days?: number;
  /** Angekündigter Preis ab `next_cost_from` — privat wie `cost`. */
  next_cost?: string | null;
  next_cost_from?: string | null;
  /** Gerät, sensibel: nur in der Detailantwort. */
  serial_number?: string;
  purchase_date: string | null;
  warranty_end_date: string | null;
  maintenance_interval_months: number | null;
  maintenance_due_date: string | null;
  last_maintenance: string | null;
  model: string;
  room: TaskRoom;
  /** Haushalt V2: Raum (nur Geräte) und Kategorie als Verweis; `room`/`category` bleiben als Textspiegel. */
  room_id?: Id | null;
  room_name?: string | null;
  room_icon?: string | null;
  room_archived?: boolean;
  category_id?: Id | null;
  category_archived?: boolean;
  deadlines: DeadlineDto[];
  /** Fotos/PDF (31.10.2026): Typenschild, Kassenbon, Vertragsseite. `can_delete` = hochgeladen von mir oder ich bin Admin. */
  attachments?: AttachmentItem[];
  created_at?: string;
  updated_at?: string;
}

export interface FolderEntryInput {
  kind: FolderKind;
  name: string;
  provider: string;
  category: string;
  status: FolderEntryDto['status'];
  notes: string;
  /** Weglassen = unverändert (z. B. Betrag eines fremden Vertrags, den man nicht sehen darf). */
  cost?: string | null;
  billing_cycle: BillingCycle;
  start_date: string | null;
  end_date: string | null;
  notice_period_days: number | null;
  /** Frist in Monaten (kalendarisch); gesetzt ist höchstens eins von beiden. */
  notice_period_months?: number | null;
  auto_renewal: boolean;
  contract_number: string;
  reminder_lead_days?: number;
  /** Weglassen = unverändert (wie `cost`). */
  next_cost?: string | null;
  next_cost_from?: string | null;
  serial_number?: string;
  purchase_date: string | null;
  warranty_end_date: string | null;
  maintenance_interval_months: number | null;
  maintenance_due_date: string | null;
  last_maintenance: string | null;
  model: string;
  room: TaskRoom;
  /** Mitgeschickt = maßgeblich (statt `room`/`category`). */
  room_id?: Id | null;
  category_id?: Id | null;
}

/** Die echten /api/v1/haushalt/-Endpunkte (backend/haushalt/urls.py). */
@Injectable({ providedIn: 'root' })
export class HaushaltApiService {
  private readonly http = inject(HttpClient);
  private readonly base = `${API_BASE_URL}/haushalt`;

  /** Ohne listId die Standardliste des Haushalts. */
  getShopping(listId: Id | null = null): Observable<ShoppingOverviewDto> {
    const params: Record<string, string> = listId === null ? {} : { liste: String(listId) };
    return this.http.get<ShoppingOverviewDto>(`${this.base}/einkauf/`, { params });
  }

  /** archived = true: nur die archivierten Listen. */
  getShoppingLists(archived = false): Observable<ShoppingListDto[]> {
    const params: Record<string, string> = archived ? { archiviert: '1' } : {};
    return this.http.get<ShoppingListDto[]>(`${this.base}/einkauf/listen/`, { params });
  }

  createShoppingList(input: ShoppingListInput, idempotencyKey?: string): Observable<ShoppingListDto> {
    return this.http.post<ShoppingListDto>(`${this.base}/einkauf/listen/`, input, once(idempotencyKey));
  }

  updateShoppingList(id: Id, input: Partial<ShoppingListInput>): Observable<ShoppingListDto> {
    return this.http.patch<ShoppingListDto>(`${this.base}/einkauf/listen/${id}/`, input);
  }

  deleteShoppingList(id: Id): Observable<void> {
    return this.http.delete<void>(`${this.base}/einkauf/listen/${id}/`);
  }

  addItem(
    name: string,
    quantity: string,
    section: SectionKey | null,
    listId: Id | null = null,
    notes = '',
  ): Observable<ShoppingItemDto> {
    const body: Record<string, string | Id> = { name, quantity };
    if (notes) body['notes'] = notes;
    if (section) body['section'] = section;
    if (listId !== null) body['shopping_list'] = listId;
    return this.http.post<ShoppingItemDto>(`${this.base}/einkauf/eintraege/`, body);
  }

  updateItem(id: Id, patch: ShoppingItemPatch): Observable<ShoppingItemDto> {
    return this.http.patch<ShoppingItemDto>(`${this.base}/einkauf/eintraege/${id}/`, patch);
  }

  deleteItem(id: Id): Observable<void> {
    return this.http.delete<void>(`${this.base}/einkauf/eintraege/${id}/`);
  }

  completeShopping(amount: number | null, listId: Id | null = null): Observable<CompleteShoppingResult> {
    const body: Record<string, string | Id | null> = { amount: amount === null ? null : amount.toFixed(2) };
    if (listId !== null) body['shopping_list'] = listId;
    return this.http.post<CompleteShoppingResult>(`${this.base}/einkauf/eintraege/abschliessen/`, body);
  }

  // ---------- Home Phase 05 ----------

  /** Offline-sicheres Anlegen (mit client_id) und Menge als Zahl + Einheit. */
  createItem(input: NewItemInput): Observable<ShoppingItemDto> {
    const body: Record<string, unknown> = { name: input.name };
    for (const key of ['quantity', 'amount', 'unit', 'section', 'notes', 'shopping_list', 'client_id'] as const) {
      const value = input[key];
      if (value !== undefined && value !== null && value !== '') body[key] = value;
    }
    return this.http.post<ShoppingItemDto>(`${this.base}/einkauf/eintraege/`, body);
  }

  duplicateShoppingList(id: Id): Observable<ShoppingListDto> {
    return this.http.post<ShoppingListDto>(`${this.base}/einkauf/listen/${id}/duplizieren/`, {});
  }

  completePurchase(input: CompletePurchaseInput): Observable<CompleteShoppingResult> {
    const body: Record<string, unknown> = {
      lines: input.lines,
      purchased_on: input.purchased_on,
      store: input.store,
      amount: input.amount === null ? null : input.amount.toFixed(2),
      request_id: input.request_id,
    };
    if (input.shopping_list !== null) body['shopping_list'] = input.shopping_list;
    return this.http.post<CompleteShoppingResult>(`${this.base}/einkauf/eintraege/abschliessen/`, body);
  }

  getTemplates(): Observable<ShoppingTemplateDto[]> {
    return this.http.get<ShoppingTemplateDto[]>(`${this.base}/einkauf/vorlagen/`);
  }

  createTemplate(name: string, items: ShoppingTemplateItemDto[]): Observable<ShoppingTemplateDto> {
    return this.http.post<ShoppingTemplateDto>(`${this.base}/einkauf/vorlagen/`, { name, items });
  }

  updateTemplate(id: Id, patch: { name?: string; items?: ShoppingTemplateItemDto[] }): Observable<ShoppingTemplateDto> {
    return this.http.patch<ShoppingTemplateDto>(`${this.base}/einkauf/vorlagen/${id}/`, patch);
  }

  deleteTemplate(id: Id): Observable<void> {
    return this.http.delete<void>(`${this.base}/einkauf/vorlagen/${id}/`);
  }

  templateFromList(listId: Id, name: string): Observable<ShoppingTemplateDto> {
    return this.http.post<ShoppingTemplateDto>(`${this.base}/einkauf/vorlagen/aus-liste/`, { shopping_list: listId, name });
  }

  applyTemplate(id: Id, listId: Id): Observable<ApplyTemplateResult> {
    return this.http.post<ApplyTemplateResult>(`${this.base}/einkauf/vorlagen/${id}/anwenden/`, { shopping_list: listId });
  }

  getPurchases(listId: Id | null = null): Observable<ShoppingTripDto[]> {
    const params: Record<string, string> = listId === null ? {} : { liste: String(listId) };
    return this.http.get<ShoppingTripDto[]>(`${this.base}/einkauf/einkaeufe/`, { params });
  }

  getTasks(status: TaskListStatus | 'all' = 'open'): Observable<TaskDto[]> {
    return this.http.get<TaskDto[]>(`${this.base}/aufgaben/`, { params: { status } });
  }

  getOverview(): Observable<HaushaltOverviewDto> {
    return this.http.get<HaushaltOverviewDto>(`${this.base}/uebersicht/`);
  }

  reopenTask(id: Id): Observable<TaskDto> {
    return this.http.post<TaskDto>(`${this.base}/aufgaben/${id}/wieder-oeffnen/`, {});
  }

  getTaskWeek(): Observable<TaskWeekStatsDto> {
    return this.http.get<TaskWeekStatsDto>(`${this.base}/aufgaben/woche/`);
  }

  getRoutineStats(): Observable<RoutineStatsDto> {
    return this.http.get<RoutineStatsDto>(`${this.base}/aufgaben/routinen/`);
  }

  setTaskPaused(id: Id, paused: boolean): Observable<TaskDto> {
    return this.http.patch<TaskDto>(`${this.base}/aufgaben/${id}/`, { is_paused: paused });
  }

  getTaskLoad(): Observable<MemberLoadDto[]> {
    return this.http
      .get<{ members: MemberLoadDto[] }>(`${this.base}/aufgaben/verteilung/`)
      .pipe(map((response) => response.members ?? []));
  }

  createTask(input: TaskInput, idempotencyKey?: string): Observable<TaskDto> {
    return this.http.post<TaskDto>(`${this.base}/aufgaben/`, input, once(idempotencyKey));
  }

  updateTask(id: Id, input: TaskInput): Observable<TaskDto> {
    return this.http.patch<TaskDto>(`${this.base}/aufgaben/${id}/`, input);
  }

  deleteTask(id: Id): Observable<void> {
    return this.http.delete<void>(`${this.base}/aufgaben/${id}/`);
  }

  /** `dueDate`: der Termin, der gerade abgehakt wird — eine doppelt ankommende Anfrage (Doppelklick, Wiederholung)
   * zählt dann nicht ein zweites Mal und lässt die Serie keinen Termin überspringen. */
  completeTask(id: Id, dueDate?: string | null): Observable<TaskDto> {
    return this.http.post<TaskDto>(`${this.base}/aufgaben/${id}/erledigt/`, dueDate ? { due_date: dueDate } : {});
  }

  skipTask(id: Id, dueDate?: string | null): Observable<TaskDto> {
    return this.http.post<TaskDto>(`${this.base}/aufgaben/${id}/ueberspringen/`, dueDate ? { due_date: dueDate } : {});
  }

  postponeTask(id: Id, dueDate: string): Observable<TaskDto> {
    return this.http.post<TaskDto>(`${this.base}/aufgaben/${id}/verschieben/`, { due_date: dueDate });
  }

  undoTask(id: Id, entryId?: Id | null): Observable<TaskDto> {
    return this.http.post<TaskDto>(`${this.base}/aufgaben/${id}/rueckgaengig/`, entryId != null ? { completion_id: entryId } : {});
  }

  getTaskHistory(id: Id): Observable<TaskHistoryEntryDto[]> {
    return this.http.get<TaskHistoryEntryDto[]>(`${this.base}/aufgaben/${id}/verlauf/`);
  }

  setTaskArchived(id: Id, archived: boolean): Observable<TaskDto> {
    return this.http.patch<TaskDto>(`${this.base}/aufgaben/${id}/`, { archived });
  }

  getFolder(): Observable<FolderEntryDto[]> {
    return this.http.get<FolderEntryDto[]>(`${this.base}/ordner/`);
  }

  /** Detail mit Vertragsnummer. */
  getFolderEntry(id: Id): Observable<FolderEntryDto> {
    return this.http.get<FolderEntryDto>(`${this.base}/ordner/${id}/`);
  }

  updateFolderStatus(id: Id, status: FolderEntryDto['status']): Observable<FolderEntryDto> {
    return this.http.patch<FolderEntryDto>(`${this.base}/ordner/${id}/`, { status });
  }

  createFolderEntry(input: FolderEntryInput, idempotencyKey?: string): Observable<FolderEntryDto> {
    return this.http.post<FolderEntryDto>(`${this.base}/ordner/`, input, once(idempotencyKey));
  }

  updateFolderEntry(id: Id, input: FolderEntryInput): Observable<FolderEntryDto> {
    return this.http.patch<FolderEntryDto>(`${this.base}/ordner/${id}/`, input);
  }

  deleteFolderEntry(id: Id): Observable<void> {
    return this.http.delete<void>(`${this.base}/ordner/${id}/`);
  }

  /** Foto oder PDF an Gerät/Vertrag hängen — der Server prüft den Typ am Inhalt und entfernt Fotodaten. */
  uploadFolderFile(entryId: Id, file: File): Observable<AttachmentItem> {
    const body = new FormData();
    body.append('file', file, file.name);
    return this.http.post<AttachmentItem>(`${this.base}/ordner/${entryId}/anhaenge/`, body);
  }
  folderFileBlob(entryId: Id, fileId: number): Observable<Blob> {
    return this.http.get(`${this.base}/ordner/${entryId}/anhaenge/${fileId}/`, { responseType: 'blob' });
  }
  removeFolderFile(entryId: Id, fileId: number): Observable<void> {
    return this.http.delete<void>(`${this.base}/ordner/${entryId}/anhaenge/${fileId}/`);
  }

  completeMaintenance(id: Id): Observable<FolderEntryDto> {
    return this.http.post<FolderEntryDto>(`${this.base}/ordner/${id}/wartung-erledigt/`, {});
  }
}
