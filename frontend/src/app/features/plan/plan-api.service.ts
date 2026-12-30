import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, map } from 'rxjs';
import { API_BASE_URL } from '../../core/api.config';
import { HAUSHALT_DATA_PROVIDER } from '../household/data/household-data-provider';
import { OrganisationApi, organisationTimezone } from '../organization/data/organization-api.service';
import { ReisenApi } from '../travel/data/travel-api.service';

export type PlanDomain = 'organisation' | 'haushalt' | 'reisen' | 'finanzen';

/** Sieht den Eintrag außer mir noch jemand? `shared_label` sagt mit wem: Kalender, Haushalt, „Mitreisende“, „Von Max“. */
export interface PlanSharing {
  shared?: boolean;
  shared_label?: string;
}

/** Ein Eintrag im Zeitraum. `date`/`time` stehen in meiner Zeit, bei `local` in der des Ortes. */
export interface PlanItem extends PlanSharing {
  domain: PlanDomain;
  kind: 'event' | 'subscribed' | 'booking' | 'reminder' | 'deadline';
  id: number | string;
  title: string;
  /** Ort, Name des Abos oder der Reise */
  context: string;
  date: string;
  /** Letzter Tag, wenn mehrtägig */
  end_date: string | null;
  time: string | null;
  trip_id?: number;
  local?: boolean;
  source_type?: string;
  source_id?: number;
}

export interface PlanTask extends PlanSharing {
  domain: 'organisation' | 'haushalt' | 'reisen';
  /** Text nur in der Demo (Haushalt: „demo-task-7“) */
  id: number | string;
  title: string;
  context: string;
  due_date: string | null;
  due_time: string | null;
  /** false: im Bereich nur ansehen erlaubt */
  can_complete: boolean;
  trip_id?: number;
  recurrence_days?: number | null;
  recurrence_months?: number | null;
}

/** Zuletzt von mir erledigt. Reiseaufgaben merken sich den Tag nicht. */
export interface PlanDone extends PlanTask {
  done_on: string | null;
}

export interface PlanTrip extends PlanSharing {
  id: number;
  title: string;
  destination: string;
  start_date: string;
  end_date: string;
}

/** Antwort von backend/connections/plan.py: Termine und Reisen im Zeitraum, dazu alle offenen Aufgaben. */
export interface PlanOverview {
  items: PlanItem[];
  tasks: PlanTask[];
  trips: PlanTrip[];
  /** Nur auf Wunsch: in den letzten 30 Tagen erledigt */
  done?: PlanDone[];
  /** Sehr viele Aufgaben: die Liste ist gekürzt */
  truncated: boolean;
  /** Bereiche, die der Server gerade nicht lesen konnte */
  failed: string[];
}

@Injectable({ providedIn: 'root' })
export class PlanApi {
  private readonly http = inject(HttpClient);

  overview(start: string, end: string, done = false): Observable<PlanOverview> {
    return this.http.get<PlanOverview>(`${API_BASE_URL}/plan/`, { params: { start, end, timezone: organisationTimezone(), ...(done ? { done: 1 } : {}) } });
  }
}

/**
 * Abhaken im Bereich, dem die Aufgabe gehört – Plan speichert nichts (D42). Liefert, wie sich genau dieses Abhaken
 * zurücknehmen lässt. In der Demo greifen dieselben Aufrufe auf die Demo-Daten. Gehört zur Seite, nicht ins ganze
 * Programm: die Datenquelle des Haushalts gibt es nur innerhalb der App- und Demo-Routen.
 */
@Injectable()
export class PlanCompletion {
  private readonly organisation = inject(OrganisationApi);
  private readonly household = inject(HAUSHALT_DATA_PROVIDER);
  private readonly travel = inject(ReisenApi);

  complete(task: PlanTask): Observable<() => Observable<unknown>> {
    if (task.domain === 'haushalt') {
      return this.household.completeTask(task.id, task.due_date).pipe(
        map((saved) => () => this.household.undoTask(task.id, saved.last_entry?.id ?? null)),
      );
    }
    const id = Number(task.id);
    if (task.domain === 'reisen') {
      return this.travel.saveTask({ status: 'DONE' }, id).pipe(map(() => () => this.travel.saveTask({ status: 'OPEN' }, id)));
    }
    return this.organisation.bulkTasks({ action: 'complete', ids: [id] }).pipe(
      map(() => () => this.organisation.bulkTasks({ action: 'uncomplete', ids: [id] })),
    );
  }
}
