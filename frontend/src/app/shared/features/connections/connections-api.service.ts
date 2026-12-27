import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';
import { API_BASE_URL } from '../../../core/api.config';

/** Fachliche Objektarten — die Werte entsprechen backend/connections/models.py ObjectType. */
export type ConnectionObjectType =
  | 'TASK'
  | 'CALENDAR_EVENT'
  | 'SAVINGS_GOAL'
  | 'HOUSEHOLD_TASK'
  | 'TRIP'
  | 'DEVICE'
  | 'CONTRACT'
  | 'TRANSACTION'
  | 'PAYMENT_RULE'
  | 'PROJECT'
  | 'NOTE'
  | 'BUDGET';

export type ConnectionDomain = 'finanzen' | 'haushalt' | 'organisation' | 'reisen';

/** Eine Seite einer Verknüpfung — enthält nur, was der Nutzer sehen darf. */
export interface ConnectedObject {
  type: ConnectionObjectType;
  id: number;
  title: string;
  subtitle: string;
  domain: ConnectionDomain;
  /** Nur in der Auswahl (candidates): passt erkennbar zum Objekt (Reisebezug, gleiches Stichwort, Datum in der Reise) */
  fits?: boolean;
}

export interface ConnectionDto {
  id: number;
  /** Server-Entscheidung: angelegt von mir oder beide Seiten bearbeitbar. Lesende sehen die Verbindung nur. */
  can_delete: boolean;
  relation_type: string;
  relation_label: string;
  origin: 'MANUAL' | 'SUGGESTED' | 'AUTOMATED';
  created_at: string;
  source: ConnectedObject;
  target: ConnectedObject;
  /** Nur in der Liste: die Seite, die NICHT das abgefragte Objekt ist. */
  other?: ConnectedObject;
}

/** Ein Verknüpfungs-Vorschlag: nur Dinge, die der Nutzer ohnehin sehen und bearbeiten darf. */
export interface LinkSuggestionDto {
  /** Kennung für Annehmen/Ablehnen — der Server prüft beim Annehmen alles neu. */
  key: string;
  reason_code: string;
  /** Satz mit beiden Namen (für Übersichten ohne Bezugsobjekt). */
  headline: string;
  /** Warum: verständliche Begründung, nie eine Prozentzahl. */
  reason: string;
  relation_label: string;
  source: ConnectedObject;
  target: ConnectedObject;
  /** Nur bei Abruf zu einem Objekt: die jeweils andere Seite. */
  other?: ConnectedObject;
}

export interface TripSavingsGoal {
  id: number;
  title: string;
  current_amount: string;
  target_amount: string;
}

export interface ConnectionOption {
  type: ConnectionObjectType;
  label: string;
  domain: ConnectionDomain;
  relation_type: string;
}

/** Reisen V2 E11: eine Buchung in den EIGENEN Finanzen (backend connections/trip_finance.py). */
export interface FinanceBookingTx {
  id: number;
  amount: string;
  date: string;
  description: string;
  category: string;
  /** Art in Finanzen (Travel TC1): eine Reise-Erstattung wird eine Erstattung, nie eine Ausgabe */
  type?: 'EXPENSE' | 'REFUND';
}
export interface TripExpenseBookingState {
  can_book: boolean;
  booking: { transaction: FinanceBookingTx; created_here: boolean } | null;
}
/** Vorschlag in Euro: EUR = schon Euro, SNAPSHOT = Kurs beim Erfassen, CURRENT = heutiger Kurs, NONE = selbst eintragen */
export type EuroSource = 'EUR' | 'SNAPSHOT' | 'CURRENT' | 'NONE';
export interface TripExpenseFinance extends TripExpenseBookingState {
  expense: number;
  /** Buchungsart in Finanzen (Travel TC1) */
  kind: 'EXPENSE' | 'REFUND';
  /** Bei einer Erstattung: meine Buchung der erstatteten Reiseausgabe, auf die sie sich bezieht (sonst null) */
  refund_of: FinanceBookingTx | null;
  amount_eur: string | null;
  amount_source: EuroSource;
  date: string;
  description: string;
  /** Vorhandene eigene Buchungen derselben Art, die dieselbe Zahlung sein könnten (gleicher Betrag ±3 %, ±3 Tage) */
  suggestions: FinanceBookingTx[];
}

/** Travel TC7: eine Folge einer abgesagten Reise (backend connections/trip_cancel.py) – nur, was ich selbst auslösen darf. */
export interface TripConsequence {
  key: string;
  kind: 'HOME_TASKS' | 'SHOPPING' | 'PLANNER_TASK' | 'SAVINGS_GOAL' | 'FINANCE';
  area: ConnectionDomain;
  title: string;
  reason: string;
  /** Höchstens fünf Beispiele (Aufgaben, Artikel, Buchungen) */
  entries: string[];
  /** `confirm`: Rückfrage vor dem Ausführen · `open_tab`: der Knopf öffnet nur diesen Reiter der Reise */
  action: { label: string; confirm: string; open_tab: 'budget' | null };
}
export interface TripConsequences {
  trip: number;
  cancelled: boolean;
  items: TripConsequence[];
  /** Nur nach dem Ausführen: was passiert ist */
  detail?: string;
}

@Injectable({ providedIn: 'root' })
export class ConnectionsApi {
  private readonly http = inject(HttpClient);
  private readonly base = `${API_BASE_URL}/connections`;

  /** Reisen V2 Stufe 6: nur die EIGENEN, mit der Reise verknüpften Sparziele (backend connections/trip_overview.savings). */
  tripSavings(tripId: number): Observable<TripSavingsGoal[]> {
    return this.http.get<TripSavingsGoal[]>(`${this.base}/reisen/${tripId}/sparziel/`);
  }

  /** Travel TC7: was an einer abgesagten Reise noch hängt; bei jedem Aufruf neu berechnet. */
  tripConsequences(tripId: number): Observable<TripConsequences> {
    return this.http.get<TripConsequences>(`${this.base}/reisen/${tripId}/folgen/`);
  }
  /** Genau eine Folge ausführen; 409, wenn es sie nicht mehr gibt. */
  resolveTripConsequence(tripId: number, key: string): Observable<TripConsequences> {
    return this.http.post<TripConsequences>(`${this.base}/reisen/${tripId}/folgen/`, { key });
  }

  /** E11: je Ausgabe der Reise, ob ich sie übernehmen darf und ob sie schon in meinen Finanzen steht. */
  tripFinanceStates(tripId: number): Observable<{ expenses: Record<string, TripExpenseBookingState> }> {
    return this.http.get<{ expenses: Record<string, TripExpenseBookingState> }>(`${this.base}/reisen/${tripId}/finanzen/`);
  }
  tripExpenseFinance(expenseId: number): Observable<TripExpenseFinance> {
    return this.http.get<TripExpenseFinance>(`${this.base}/reisen/ausgaben/${expenseId}/finanzen/`);
  }
  /** Neu buchen ({amount, date, description}) oder mit vorhandener Buchung verknüpfen ({transaction}). */
  bookTripExpense(expenseId: number, body: { amount: string; date: string; description?: string } | { transaction: number }): Observable<TripExpenseBookingState> {
    return this.http.post<TripExpenseBookingState>(`${this.base}/reisen/ausgaben/${expenseId}/finanzen/`, body);
  }
  unbookTripExpense(expenseId: number): Observable<void> {
    return this.http.delete<void>(`${this.base}/reisen/ausgaben/${expenseId}/finanzen/`);
  }

  list(type: ConnectionObjectType, id: number): Observable<ConnectionDto[]> {
    return this.http.get<ConnectionDto[]>(`${this.base}/`, { params: { object_type: type, object_id: id } });
  }

  /** Mit `id` prüft das Backend vorab, ob dieses Objekt verknüpft werden darf (403, wenn nur lesbar). */
  options(type: ConnectionObjectType, id?: number): Observable<ConnectionOption[]> {
    const params: Record<string, string | number> = { object_type: type };
    if (id !== undefined) params['object_id'] = id;
    return this.http.get<ConnectionOption[]>(`${this.base}/options/`, { params });
  }

  candidates(
    type: ConnectionObjectType,
    id: number,
    targetType: ConnectionObjectType,
    query = '',
  ): Observable<ConnectedObject[]> {
    return this.http.get<ConnectedObject[]>(`${this.base}/candidates/`, {
      params: { object_type: type, object_id: id, target_type: targetType, ...(query ? { q: query } : {}) },
    });
  }

  /** Die Richtung legt das Backend pro Typpaar fest; hier zählt nur „diese zwei gehören zusammen“. */
  create(
    type: ConnectionObjectType,
    id: number,
    otherType: ConnectionObjectType,
    otherId: number,
  ): Observable<ConnectionDto> {
    return this.http.post<ConnectionDto>(`${this.base}/`, {
      source_type: type,
      source_id: id,
      target_type: otherType,
      target_id: otherId,
    });
  }

  /** Für Hinweise in Listen: je sichtbarem Objekt die sichtbaren Gegenstücke (Schlüssel = ID als Text). Fehlende
   * Objekte haben keine sichtbare Verknüpfung — der Server unterscheidet das bewusst nicht von „nicht vorhanden“. */
  summary(type: ConnectionObjectType, ids: readonly (number | string)[]): Observable<Record<string, ConnectedObject[]>> {
    return this.http.get<Record<string, ConnectedObject[]>>(`${this.base}/summary/`, { params: { object_type: type, ids: ids.join(',') } });
  }

  remove(id: number): Observable<void> {
    return this.http.delete<void>(`${this.base}/${id}/`);
  }

  suggestions(type: ConnectionObjectType, id: number): Observable<LinkSuggestionDto[]> {
    return this.http.get<LinkSuggestionDto[]>(`${this.base}/link-suggestions/`, {
      params: { object_type: type, object_id: id },
    });
  }

  /** „Verknüpfen“: nur die Kennung — Typen und IDs leitet der Server ab. */
  acceptSuggestion(key: string): Observable<ConnectionDto> {
    return this.http.post<ConnectionDto>(`${this.base}/link-suggestions/accept/`, { key });
  }

  /** „Nicht relevant“: dieses Paar wird nicht mehr vorgeschlagen. */
  dismissSuggestion(key: string): Observable<void> {
    return this.http.post<void>(`${this.base}/link-suggestions/dismiss/`, { key });
  }
}
