import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { API_BASE_URL } from '../../core/api.config';
import { SuggestionDto } from '../../shared/features/connections/suggestions-api.service';
import { LinkSuggestionDto } from '../../shared/features/connections/connections-api.service';
import { TodayData, organisationTimezone } from '../organization/data/organization-api.service';

export interface TodayHouseholdTask {
  id: number;
  title: string;
  due_date: string;
  due_time: string | null;
  overdue: boolean;
  mine: boolean;
  can_complete?: boolean;
  recurrence_days?: number | null;
  recurrence_months?: number | null;
}

/** Reisedokument, das in den nächsten 30 Tagen abläuft oder seit höchstens 30 Tagen abgelaufen ist (nur eigene). */
export interface TodayDocument {
  id: number;
  title: string;
  valid_until: string;
  expired: boolean;
}

export interface TodayDeadline {
  entry_id: number;
  art: 'kuendigung' | 'garantie' | 'wartung' | 'laufzeit';
  title: string;
  date: string;
  days: number;
}

export interface TodayTrip {
  id: number;
  title: string;
  destination: string;
  start_date: string;
  end_date: string;
  days_until: number;
}

export interface TodayTripEvent {
  id: number;
  trip_id: number;
  trip_title: string;
  title: string;
  at: string;
  /** Uhrzeit am Ort der Reise („20:00“); null = nur der Tag zählt. `at` ist der Zeitpunkt selbst. */
  time?: string | null;
  /** Die Uhrzeit gilt in einer anderen Zeitzone als deiner. */
  local?: boolean;
  location: string;
  /** Buchungsmoment (Abflug, Check-in …) statt Programmpunkt */
  booking?: boolean;
  /** Travel R6: eigene Erinnerung (R5) mit Zeitpunkt heute – nur meine, ohne Notiz */
  reminder?: boolean;
}

/** Termin aus einem abonnierten Kalender (nur eigene Abos); `context` ist der Name des Abos. */
export interface TodaySubscribed {
  id: number;
  title: string;
  context: string;
  at: string;
  time: string | null;
}

/** Fällige Reiseaufgabe (heute oder überfällig): mir zugeteilt, oder niemandem und ich darf die Reise bearbeiten
 * (Travel R6, dieselbe Regel wie die Erinnerung – backend/reisen/due_rules.py). */
export interface TodayTripTask {
  id: number;
  trip_id: number;
  trip_title: string;
  title: string;
  due_date: string;
  due_time: string | null;
  overdue: boolean;
  /** false: Reise nur ansehen erlaubt */
  can_complete?: boolean;
}

/** Eine Zeile des morgigen Tages (nur mit `tomorrow=1`), schon nach Uhrzeit sortiert. */
export interface TomorrowItem {
  domain: 'organisation' | 'haushalt' | 'reisen';
  kind: 'event' | 'subscribed' | 'task' | 'deadline' | 'reminder';
  /** Text nur in der Demo (Haushalt: „demo-task-7“) */
  id: number | string;
  trip_id?: number;
  art?: TodayDeadline['art'];
  title: string;
  /** Ort bzw. Name der Reise */
  context: string;
  time: string | null;
  local?: boolean;
}

/**
 * „Heute“ aus allen Bereichen — backend/connections/today.py. Jeder Abschnitt
 * enthält nur, was die Person in der jeweiligen Domain sehen darf; `haushalt`
 * ist null ohne Haushalt.
 */
export interface TodayOverview {
  date: string;
  timezone: string;
  organisation: TodayData;
  subscribed?: TodaySubscribed[];
  haushalt: {
    tasks: TodayHouseholdTask[];
    task_count: number;
    deadlines: TodayDeadline[];
    shopping_open: number;
    /** Nächste Aufgabe nach morgen, in höchstens 14 Tagen, für mich oder niemanden (nur mit `tomorrow=1`). */
    next_task?: Omit<TodayHouseholdTask, 'overdue'> | null;
  } | null;
  reisen: { current: TodayTrip | null; upcoming: TodayTrip | null; events: TodayTripEvent[]; tasks?: TodayTripTask[]; documents?: TodayDocument[] } | null;
  finanzen: { month: string; budget: string | null; expenses: string; available: string | null; spent_today: string } | null;
  suggestions: SuggestionDto[];
  /** Höchstens ein starker Verknüpfungs-Vorschlag — oder null. */
  link_suggestion?: LinkSuggestionDto | null;
  tomorrow?: { date: string; items: TomorrowItem[]; count: number };
  /** Bereiche, die der Server gerade nicht lesen konnte – der Rest der Antwort stimmt. */
  failed?: string[];
}

@Injectable({ providedIn: 'root' })
export class TodayApi {
  private readonly http = inject(HttpClient);

  overview(tomorrow = false): Observable<TodayOverview> {
    const params = { timezone: organisationTimezone(), ...(tomorrow ? { tomorrow: '1' } : {}) };
    return this.http.get<TodayOverview>(`${API_BASE_URL}/today/`, { params });
  }
}
