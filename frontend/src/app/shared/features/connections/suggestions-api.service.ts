import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';
import { API_BASE_URL } from '../../../core/api.config';

/** Die Arten von Vorschlägen — backend/connections/suggestions.py. */
export type SuggestionKind =
  | 'TRIP_SAVINGS_GOAL'
  | 'TRIP_SAVINGS_GOAL_MANUAL'
  | 'TRIP_BUDGET'
  | 'TRIP_HOUSEHOLD_TASK'
  | 'TRIP_PACKING'
  // Travel TC2 (18.12.2026): gebuchter Flug/gebuchte Unterkunft mit Preis, noch keine Reiseausgabe
  | 'TRIP_BOOKING_COST'
  // Travel TC3 (18.12.2026): Flug mit Check-in-Zeit, noch keine Check-in-Aufgabe
  | 'TRIP_CHECKIN_TASK'
  // Travel TC6 (18.12.2026): sieben Tage vor der Abreise, Zuhause noch nicht vorbereitet
  | 'TRIP_HOME_PREP';

export type SuggestionActionKey =
  | 'create_goal'
  | 'postpone'
  | 'hand_over'
  | 'link'
  | 'open_packing'
  | 'open_budget'
  | 'open_finance'
  | 'create_expense'
  | 'create_task'
  | 'open_bookings'
  | 'create_home_prep'
  | 'open_home_prep';

export interface SuggestionAction {
  action: SuggestionActionKey;
  label: string;
  /** Öffnet nur eine Ansicht, speichert nichts. */
  navigate?: boolean;
  /** Braucht die Auswahl einer Person aus dem Haushalt. */
  needs_member?: boolean;
}

export interface SuggestionMember {
  id: number;
  name: string;
}

/**
 * Ein Vorschlag: erkannt, erklärt, vorgeschlagen — entschieden wird hier
 * (D-009). Das Backend berechnet ihn bei jedem Aufruf neu und liefert nur,
 * was die Person sehen darf.
 */
export interface SuggestionDto {
  key: string;
  kind: SuggestionKind;
  title: string;
  reason: string;
  trip: { id: number; title: string };
  actions: SuggestionAction[];
  detail: {
    members?: SuggestionMember[];
    [key: string]: unknown;
  };
}

export interface SuggestionResult {
  detail: string;
  /** TRIP_BOOKING_COST: die neu erfasste Reiseausgabe */
  expense_id?: number;
  /** TRIP_CHECKIN_TASK: die neue Reiseaufgabe */
  trip_task_id?: number;
  /** TRIP_HOME_PREP: die neuen Haushaltsaufgaben */
  household_task_ids?: number[];
}

@Injectable({ providedIn: 'root' })
export class SuggestionsApi {
  private readonly http = inject(HttpClient);
  private readonly base = `${API_BASE_URL}/connections/suggestions`;

  forTrip(tripId: number): Observable<SuggestionDto[]> {
    return this.http.get<SuggestionDto[]>(`${this.base}/`, { params: { trip: tripId } });
  }

  accept(key: string, action: SuggestionActionKey, memberId?: number): Observable<SuggestionResult> {
    return this.http.post<SuggestionResult>(`${this.base}/accept/`, {
      key,
      action,
      ...(memberId !== undefined ? { member_id: memberId } : {}),
    });
  }

  dismiss(key: string): Observable<void> {
    return this.http.post<void>(`${this.base}/dismiss/`, { key });
  }
}
