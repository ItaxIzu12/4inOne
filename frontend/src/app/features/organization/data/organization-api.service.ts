import { IDEMPOTENCY_HEADER } from '../../../shared/utils/idempotency';
import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { API_BASE_URL } from '../../../core/api.config';
import { EventImportRow } from '../calendar/org-import';
/** Art eines Termins — backend organisation/models.py EventCategory. */
export type EventCategory = 'gesundheit' | 'sport' | 'familie' | 'arbeit' | 'freizeit' | 'sonstiges';
/** Wiederholung eines Termins oder einer Aufgabe — backend core/recurrence.py SIMPLE. */
export type Repeat = 'daily' | 'weekly' | 'monthly' | 'yearly';
export interface PersonalEvent {
  id: number;
  title: string;
  /** In der Zeitraum-Liste: Beginn dieses Vorkommens (bei Wiederholungen). */
  starts_at: string;
  ends_at: string | null;
  all_day: boolean;
  /** Seit Planner Phase 05 auch 'custom' (eigene Regel in `rrule`). */
  recurrence: Repeat | 'custom' | '';
  /** Eigene Wiederholungsregel (RFC 5545, z. B. „FREQ=WEEKLY;INTERVAL=2;BYDAY=MO“) – nur bei recurrence 'custom'. */
  rrule?: string;
  /** IANA-Zeitzone, in der die Uhrzeit des Termins gilt (Serien behalten sie über die Sommerzeit). */
  timezone?: string;
  /** Ganztägig: lokale Daten (verschieben sich in keiner Zone). */
  start_date?: string | null;
  end_date?: string | null;
  version?: number;
  /** In der Zeitraum-Liste bei Serien: Schlüssel des Vorkommens (für „nur dieser“ und „dieser und folgende“). */
  original_start?: string | null;
  /** Geändertes Vorkommen: ID der Ausnahme. */
  exception_id?: number | null;
  location: string;
  description: string;
  category?: EventCategory;
  /** Nur in der Zeitraum-Liste: Beginn der Serie (zum Bearbeiten). */
  series_starts_at?: string;
  /** Gemeinsamer Kalender (31.10.2026) — null/fehlend = privat (nur ich). */
  calendar?: number | null;
  calendar_name?: string;
  calendar_color?: CalendarColor | '';
  /** Bei gemeinsamen Terminen anderer: wer ihn eingetragen hat (Anzeigename). Leer = von mir. */
  created_by?: string;
  /** Darf ich ändern/löschen? (privat: immer; gemeinsam: Rolle „Kann bearbeiten“ oder Besitzer:in) */
  can_edit?: boolean;
  /** Kalenderfreigabe (31.10.2026): mit wem ich diesen eigenen Termin teile (Konto-IDs). Nur bei eigenen Terminen
   * gefüllt — Empfänger sehen nicht, wer ihn sonst noch sieht. Leer = niemand. */
  shared_with?: number[];
  /** Für mich freigegeben: wessen Kalender (Konto-ID). null = eigener Termin oder gemeinsamer Kalender. */
  shared_by?: number | null;
  /** Abgeleitet (Connection Engine V2): kein eigener Termin, sondern aus Vertrag/Gerät/Reise/Sparziel berechnet —
   * nur lesbar, Klick öffnet die Quelle. */
  derived?: {
    kind: string; source_type: string; source_id: number; domain: string;
    /** Planner Phase 09: stabiler Schlüssel (zum Ausblenden), Tag, Ortszone und Zusammenhang für den Herkunftsdialog */
    key?: string; date?: string; timezone?: string; context?: string;
  };
  /** O3: Termin aus einem abonnierten Kalender (nur lesbar, Änderungen nur in der Quelle). */
  subscription?: number;
  /** Planner Phase 06: eingeplante Arbeitszeit einer Aufgabe (Zeitblock) – verschiebbar, Klick öffnet die Aufgabe. */
  block?: { id: number; task_id: number; done: boolean };
  /** Planner Phase 09: Frist aus Projekte & Ziele (Zieldatum oder Meilenstein) – nur lesbar, Klick öffnet das Projekt. */
  deadline?: { kind: DeadlineKind; project_id: number; milestone_id: number | null };
}
/** O3 – abonnierter Kalender (ICS-Link, nur lesend). Der Link selbst kommt nie zurück, nur der Rechnername. */
export interface CalendarSubscription {
  id: number;
  name: string;
  color: CalendarColor;
  host: string;
  last_synced_at: string | null;
  last_error: string;
  event_count: number;
}
export interface SubscribedEventDto {
  id: number;
  title: string;
  starts_at: string;
  ends_at: string | null;
  all_day: boolean;
  location: string;
  subscription: number;
  subscription_name: string;
  color: CalendarColor;
}
export type EventInput = Omit<PersonalEvent, 'id' | 'series_starts_at' | 'calendar_name' | 'calendar_color' | 'created_by' | 'can_edit' | 'shared_by' | 'derived' | 'subscription' | 'version' | 'original_start' | 'exception_id'>;
/** Planner Phase 05: ein einzelnes Vorkommen einer Serie ändern oder absagen (backend EventException). */
export interface EventExceptionInput {
  event_id: number;
  original_start: string;
  cancelled?: boolean;
  title?: string | null;
  starts_at?: string | null;
  ends_at?: string | null;
  location?: string | null;
  description?: string | null;
}
export interface EventException extends EventExceptionInput {
  id: number;
}
/** Erinnerung an einen Termin (backend Reminder); Versand über Web Push (organisation/reminder_push.py). */
export interface EventReminder {
  id: number;
  event_id: number | null;
  task_id?: number | null;
  minutes_before: number;
  due_at: string | null;
}
export type SeriesScope = 'one' | 'following' | 'all';

// ---------- Gemeinsame Kalender (31.10.2026, backend/organisation/calendars.py) ----------
export type CalendarColor = 'amber' | 'blue' | 'green' | 'rose' | 'violet' | 'slate';
export type CalendarRole = 'OWNER' | 'EDITOR' | 'VIEWER';
export interface SharedCalendarMember {
  user_id: number;
  name: string;
  role: CalendarRole;
  is_self: boolean;
}
export interface SharedCalendar {
  id: number;
  name: string;
  color: CalendarColor;
  /** Meine Rolle in diesem Kalender. */
  role: CalendarRole;
  is_owner: boolean;
  members: SharedCalendarMember[];
  /** Nur für Besitzer:in: offene Einladungen. */
  pending?: { invitation_id: number; name: string; role: CalendarRole }[];
}
// ---------- Kalenderfreigabe wie Outlook (31.10.2026, backend/organisation/calendar_views.py) ----------
export type ShareRole = Exclude<CalendarRole, 'OWNER'>;
export interface CalendarSharePerson {
  user_id: number;
  name: string;
  role: ShareRole;
}
export interface CalendarShares {
  /** Mein Konto als Bereich für Einladungen (scope_id von MY_CALENDAR). */
  owner_id: number;
  /** Für diese Personen ist mein Kalender freigegeben. */
  given: CalendarSharePerson[];
  /** Diese Personen haben ihren Kalender für mich freigegeben. */
  received: CalendarSharePerson[];
  pending: { invitation_id: number; name: string; role: ShareRole }[];
}
/** Ergebnis von POST events/import/ — je Termin „new“, „duplicate“ oder „invalid“ (mit Grund). */
export interface EventImportResult {
  new: number;
  duplicates: number;
  invalid: number;
  created: number;
  rows: { row: number; status: 'new' | 'duplicate' | 'invalid'; message: string }[];
}
/** Status einer Aufgabe (Planner Phase 06, docs/planner/06-tasks.md › Statusmodell). */
export type TaskStatus = 'OPEN' | 'IN_PROGRESS' | 'DONE' | 'REOPENED' | 'ARCHIVED';
export type TaskPriority = 'LOW' | 'MEDIUM' | 'HIGH';
export interface PersonalTask {
  id: number;
  title: string;
  description: string;
  due_date: string | null;
  due_time: string | null;
  priority: TaskPriority;
  status: TaskStatus;
  /** Altfeld: Titel des Projekts (lesend); verknüpft wird über project_id. */
  project?: string;
  project_id?: number | null;
  list_id?: number | null;
  /** Unteraufgabe einer anderen Aufgabe (eine Ebene). */
  parent_id?: number | null;
  tag_ids?: number[];
  subtasks?: { total: number; done: number };
  position?: number;
  archived_at?: string | null;
  version?: number;
  timezone?: string;
  /** Lesend: die Wiederholung; 'custom' für ältere Intervalle. */
  repeat?: Repeat | 'custom' | null;
  recurrence_days?: number | null;
  recurrence_months?: number | null;
  last_done_at?: string | null;
  /** Wann endgültig erledigt (nur einmalige Aufgaben). */
  completed_at?: string | null;
  /** Geschätzte Dauer in Minuten (≠ eingeplante Zeit). */
  estimated_minutes?: number | null;
  /** Kategorie wie bei Terminen ('' = keine). */
  category?: EventCategory | '';
  /** Eingeplante Zeit aus den Zeitblöcken (lesend). */
  planned?: { count: number; minutes: number; next: { id: number; starts_at: string; ends_at: string } | null };
  created_at?: string;
  updated_at?: string;
}
/** Schreibend: `recurrence` setzt die Wiederholung (null = einmalig). */
export type TaskInput = Partial<Omit<PersonalTask, 'id' | 'repeat' | 'subtasks' | 'planned' | 'completed_at'>> & { recurrence?: Repeat | null };
/** Eigene Aufgabenliste (task-lists/). */
export interface TaskList {
  id: number;
  name: string;
  color: CalendarColor;
  position: number;
  archived_at: string | null;
  open_task_count: number;
  version: number;
}
/** Schlagwort für Aufgaben und Notizen (tags/). */
export interface PlannerTag {
  id: number;
  name: string;
  color: CalendarColor;
}
/** Eingeplante Arbeitszeit für eine Aufgabe (task-blocks/, Time Blocking). */
export interface TaskTimeBlock {
  id: number;
  task_id: number;
  task: Pick<PersonalTask, 'id' | 'title' | 'status' | 'priority' | 'due_date' | 'due_time' | 'estimated_minutes' | 'category'>;
  starts_at: string;
  ends_at: string;
  timezone: string;
  version: number;
}
export interface TaskCompletion {
  id: number;
  occurrence_date: string | null;
  completed_at: string;
}
export type TaskBulkAction = 'complete' | 'uncomplete' | 'reopen' | 'start' | 'archive' | 'restore' | 'delete' | 'update';
export type TaskBulkChanges = Partial<Pick<PersonalTask, 'due_date' | 'due_time' | 'priority' | 'list_id' | 'project_id' | 'category' | 'status' | 'tag_ids' | 'estimated_minutes' | 'position'>>;
export interface TaskBulkRequest {
  action: TaskBulkAction;
  ids?: number[];
  changes?: TaskBulkChanges;
  items?: { id: number; changes: TaskBulkChanges }[];
}
export interface TaskBulkResult {
  tasks: PersonalTask[];
  deleted: number[];
}
/** Anhang einer Notiz (Foto oder PDF, 31.10.2026). Inhalt nur über fileBlob() — nie als öffentlicher Link. */
export interface NoteAttachment {
  id: number;
  name: string;
  content_type: string;
  size: number;
}
export interface PersonalNote {
  id: number;
  title: string;
  /** Planner Phase 07: Lumiknot-Markdown (`body_format` 'markdown') oder Klartext älterer Notizen ('text'). */
  body: string;
  body_format?: NoteFormat;
  /** In der Oberfläche „Favorit“. */
  pinned: boolean;
  folder_id?: number | null;
  project_id?: number | null;
  tag_ids?: number[];
  archived_at?: string | null;
  version?: number;
  attachments?: NoteAttachment[];
  created_at: string;
  updated_at: string;
}
export type NoteFormat = 'text' | 'markdown';
export type NoteInput = Partial<Pick<PersonalNote, 'title' | 'body' | 'body_format' | 'pinned' | 'folder_id' | 'project_id' | 'tag_ids' | 'version'>>;
/** Ordner für Notizen (note-folders/, eine Ebene). */
export interface NoteFolder {
  id: number;
  name: string;
  archived_at?: string | null;
  version?: number;
}
/** Projekt oder Ziel (GET /organisation/projects/, Planner Phase 02). Fortschritt zählt der Server: Meilensteine,
 * sonst Hauptaufgaben; `progress` ist null, solange nichts geplant ist. */
export type ProjectKind = 'PROJECT' | 'GOAL';
export type ProjectStatus = 'PLANNED' | 'ACTIVE' | 'PAUSED' | 'COMPLETED' | 'CANCELLED';
/** Woraus der Fortschritt kommt – immer genau eine Quelle (Planner Phase 08, Ausbau; services.project_progress). */
export type ProgressMode = 'MILESTONES' | 'WEIGHTED' | 'METRIC' | 'TASKS' | 'MANUAL';
export interface ProjectProgress {
  /** Fortschrittsart, nach der gezählt wurde (ältere Server-Stände ohne Feld: Meilensteine). */
  basis?: ProgressMode;
  milestone_count: number;
  milestones_done: number;
  weight_total?: number;
  weight_done?: number;
  task_count: number;
  tasks_done: number;
  /** null = ohne passende Grundlage nicht messbar – nie eine erfundene Zahl. */
  progress: number | null;
  /** Nur bei MANUAL: wann der Wert zuletzt selbst eingeschätzt wurde. */
  manual_at?: string | null;
}
export interface PlannerProject {
  id: number;
  kind: ProjectKind;
  title: string;
  description: string;
  status: ProjectStatus;
  start_date: string | null;
  target_date: string | null;
  completed_at: string | null;
  color: CalendarColor;
  position: number;
  archived_at: string | null;
  /** Planner Phase 08 (Ausbau): Ziele mit Motivation, Erfolgskriterien und Messwert; Projekte dienen optional einem Ziel. */
  motivation?: string;
  success_criteria?: string;
  goal_id?: number | null;
  goal_title?: string | null;
  progress_mode?: ProgressMode;
  metric_unit?: string;
  metric_start?: number | null;
  metric_target?: number | null;
  metric_current?: number | null;
  manual_progress?: number | null;
  manual_progress_at?: string | null;
  progress: ProjectProgress;
  /** Planner Phase 08: erster offener Meilenstein in der gespeicherten Reihenfolge, sonst null. */
  next_milestone?: { id: number; title: string; due_date: string | null } | null;
  version: number;
  created_at: string;
  updated_at: string;
}
/** Frist aus Projekten & Zielen (Planner Phase 09, GET deadlines/): Zieldatum eines laufenden Projekts/Ziels oder
 *  offener Meilenstein darin. Nur berechnet, nie als Termin gespeichert. */
export type DeadlineKind = 'PROJECT_TARGET' | 'MILESTONE';
export interface PlannerDeadline {
  key: string;
  kind: DeadlineKind;
  date: string;
  title: string;
  milestone_id: number | null;
  project_id: number;
  project_title: string;
  project_kind: ProjectKind;
  project_color: CalendarColor;
}
/** Meilenstein eines Projekts oder Ziels (Planner Phase 08). `done` beim Schreiben, `done_at` vom Server. */
export interface Milestone {
  id: number;
  project_id: number;
  title: string;
  due_date: string | null;
  done: boolean;
  done_at: string | null;
  /** Gewicht 1–10; zählt nur bei der Fortschrittsart „Gewichtete Meilensteine“. */
  weight?: number;
  position: number;
  version: number;
}
export type MilestoneInput = Partial<Pick<Milestone, 'project_id' | 'title' | 'due_date' | 'done' | 'weight' | 'position' | 'version'>>;
/** Bearbeiten im Projekt-Detail (Planner Phase 08); `version` schützt vor Überschreiben. */
export type ProjectChanges = Partial<Pick<PlannerProject, 'kind' | 'title' | 'description' | 'status' | 'start_date' | 'target_date' | 'color' | 'position' | 'version'
  | 'motivation' | 'success_criteria' | 'goal_id' | 'progress_mode' | 'metric_unit' | 'metric_start' | 'metric_target' | 'metric_current' | 'manual_progress'>>;
/** Tagesfokus (Planner Phase 04): höchstens drei Aufgaben je Tag – nur ein Verweis, Status kommt aus der Aufgabe. */
export interface DailyFocusEntry {
  id: number;
  day: string;
  task: Pick<PersonalTask, 'id' | 'title' | 'status' | 'priority' | 'due_date' | 'due_time' | 'project'> & { archived_at?: string | null };
  position: number;
  created_at: string;
}
/** Neues Projekt oder Ziel aus „Schnell anlegen“: Titel reicht, alles Weitere später im Reiter Projekte & Ziele. */
export type ProjectInput = Pick<PlannerProject, 'kind' | 'title'> & Partial<Pick<PlannerProject, 'description' | 'target_date' | 'color' | 'status' | 'motivation' | 'goal_id' | 'progress_mode'>>;
export interface TodayItem {
  kind: 'event' | 'task';
  id: number;
  title: string;
  at: string;
  overdue: boolean;
  all_day?: boolean;
  location?: string;
  status?: PersonalTask['status'];
}
export interface TodayData {
  date: string;
  timezone: string;
  items: TodayItem[];
  event_count: number;
  open_task_count: number;
  overdue_count: number;
}
/** GET /organisation/summary/ — Kennzahlen für das Dashboard. */
export interface OrganisationSummary {
  date: string;
  events_today: number;
  tasks_today: number;
  overdue_tasks: number;
}
export interface DayRange {
  start: string;
  end: string;
}
export const organisationTimezone = () =>
  Intl.DateTimeFormat().resolvedOptions().timeZone || 'Europe/Berlin';
const once = (key?: string) => (key ? { headers: { [IDEMPOTENCY_HEADER]: key } } : {});

@Injectable({ providedIn: 'root' })
export class OrganisationApi {
  private http = inject(HttpClient);
  private base = `${API_BASE_URL}/organisation`;
  /** Termine des Zeitraums (Tage einschließlich), wiederkehrende einmal pro Vorkommen. */
  events(range: DayRange) {
    return this.http.get<PersonalEvent[]>(`${this.base}/events/`, {
      params: { start: range.start, end: range.end, timezone: organisationTimezone() },
    });
  }
  event(id: number) {
    return this.http.get<PersonalEvent>(`${this.base}/events/${id}/`);
  }
  // ---------- O3: Kalender-Abo ----------
  subscriptions() {
    return this.http.get<CalendarSubscription[]>(`${this.base}/abos/`);
  }
  subscribe(data: { name: string; url: string }) {
    return this.http.post<CalendarSubscription>(`${this.base}/abos/`, data);
  }
  refreshSubscription(id: number) {
    return this.http.post<CalendarSubscription>(`${this.base}/abos/${id}/aktualisieren/`, {});
  }
  unsubscribe(id: number) {
    return this.http.delete<void>(`${this.base}/abos/${id}/`);
  }
  subscribedEvents(range: DayRange) {
    return this.http.get<SubscribedEventDto[]>(`${this.base}/abos/termine/`, {
      params: { start: range.start, end: range.end, timezone: organisationTimezone() },
    });
  }
  /** Kalenderdatei übernehmen (Termine aus org-import.ts); dryRun = nur prüfen für die Vorschau. */
  importEvents(rows: EventImportRow[], dryRun: boolean) {
    return this.http.post<EventImportResult>(`${this.base}/events/import/`, { rows, dry_run: dryRun });
  }
  summary() {
    return this.http.get<OrganisationSummary>(`${this.base}/summary/`, { params: { timezone: organisationTimezone() } });
  }
  tasks() {
    return this.http.get<PersonalTask[]>(`${this.base}/tasks/`);
  }
  /** Projekte und Ziele (ohne archivierte), Reihenfolge wie gespeichert. */
  projects() {
    return this.http.get<PlannerProject[]>(`${this.base}/projects/`);
  }
  /** Tagesfokus eines Tages (JJJJ-MM-TT, lokal). */
  focus(day: string) {
    return this.http.get<DailyFocusEntry[]>(`${this.base}/focus/`, { params: { day } });
  }
  addFocus(day: string, taskId: number) {
    return this.http.post<DailyFocusEntry>(`${this.base}/focus/`, { day, task_id: taskId });
  }
  removeFocus(id: number) {
    return this.http.delete<void>(`${this.base}/focus/${id}/`);
  }
  createProject(data: ProjectInput) {
    return this.http.post<PlannerProject>(`${this.base}/projects/`, data);
  }
  // ---- Projekte & Ziele (Planner Phase 08) ----
  project(id: number) {
    return this.http.get<PlannerProject>(`${this.base}/projects/${id}/`);
  }
  archivedProjects() {
    return this.http.get<PlannerProject[]>(`${this.base}/projects/`, { params: { archived: '1' } });
  }
  updateProject(id: number, data: ProjectChanges) {
    return this.http.patch<PlannerProject>(`${this.base}/projects/${id}/`, data);
  }
  archiveProject(id: number) {
    return this.http.post<PlannerProject>(`${this.base}/projects/${id}/archive/`, {});
  }
  restoreProject(id: number) {
    return this.http.post<PlannerProject>(`${this.base}/projects/${id}/restore/`, {});
  }
  deleteProject(id: number) {
    return this.http.delete<void>(`${this.base}/projects/${id}/`);
  }
  milestones(projectId: number) {
    return this.http.get<Milestone[]>(`${this.base}/milestones/`, { params: { project: projectId } });
  }
  saveMilestone(data: MilestoneInput, id?: number) {
    return id ? this.http.patch<Milestone>(`${this.base}/milestones/${id}/`, data) : this.http.post<Milestone>(`${this.base}/milestones/`, data);
  }
  deleteMilestone(id: number) {
    return this.http.delete<void>(`${this.base}/milestones/${id}/`);
  }
  reorderMilestones(projectId: number, ids: number[]) {
    return this.http.post<Milestone[]>(`${this.base}/milestones/reorder/`, { project_id: projectId, ids });
  }
  /** Planner Phase 09: Zieldaten und offene Meilensteine laufender Projekte im Zeitraum (höchstens 400 Tage). */
  deadlines(range: DayRange) {
    return this.http.get<PlannerDeadline[]>(`${this.base}/deadlines/`, { params: { start: range.start, end: range.end } });
  }
  today() {
    return this.http.get<TodayData>(`${this.base}/today/`, {
      params: { timezone: organisationTimezone() },
    });
  }
  /** `idempotencyKey` beim Anlegen: dieselbe Absendung zweimal ergibt nur einen Eintrag (shared/utils/idempotency.ts). */
  saveEvent(data: EventInput, id?: number, idempotencyKey?: string) {
    return id
      ? this.http.patch<PersonalEvent>(`${this.base}/events/${id}/`, data)
      : this.http.post<PersonalEvent>(`${this.base}/events/`, data, once(idempotencyKey));
  }
  saveTask(data: TaskInput, id?: number, idempotencyKey?: string) {
    return id
      ? this.http.patch<PersonalTask>(`${this.base}/tasks/${id}/`, data)
      : this.http.post<PersonalTask>(`${this.base}/tasks/`, data, { ...once(idempotencyKey), params: { timezone: organisationTimezone() } });
  }
  // ---------- Planner Phase 06: Aufgaben ----------
  /** Archivierte Aufgaben (das normale tasks() liefert nur aktive und erledigte). */
  archivedTasks() {
    return this.http.get<PersonalTask[]>(`${this.base}/tasks/`, { params: { archived: '1' } });
  }
  archiveTask(id: number) {
    return this.http.post<PersonalTask>(`${this.base}/tasks/${id}/archive/`, {});
  }
  restoreTask(id: number) {
    return this.http.post<PersonalTask>(`${this.base}/tasks/${id}/restore/`, {});
  }
  /** Rückgängig für die letzte Erledigung (auch das Weiterrücken einer wiederkehrenden Aufgabe). */
  uncompleteTask(id: number) {
    return this.http.post<PersonalTask>(`${this.base}/tasks/${id}/uncomplete/`, {});
  }
  taskCompletions(id: number) {
    return this.http.get<TaskCompletion[]>(`${this.base}/tasks/${id}/completions/`);
  }
  bulkTasks(request: TaskBulkRequest) {
    return this.http.post<TaskBulkResult>(`${this.base}/tasks/bulk/`, request);
  }
  taskLists() {
    return this.http.get<TaskList[]>(`${this.base}/task-lists/`);
  }
  saveTaskList(data: Partial<Pick<TaskList, 'name' | 'color'>>, id?: number) {
    return id ? this.http.patch<TaskList>(`${this.base}/task-lists/${id}/`, data) : this.http.post<TaskList>(`${this.base}/task-lists/`, data);
  }
  /** Liste löschen: ihre Aufgaben bleiben (ohne Liste). */
  deleteTaskList(id: number) {
    return this.http.delete<void>(`${this.base}/task-lists/${id}/`);
  }
  tags() {
    return this.http.get<PlannerTag[]>(`${this.base}/tags/`);
  }
  createTag(name: string) {
    return this.http.post<PlannerTag>(`${this.base}/tags/`, { name });
  }
  /** Zeitblöcke im Zeitraum (Tage JJJJ-MM-TT in der Zone der Person). */
  timeBlocks(range: DayRange) {
    return this.http.get<TaskTimeBlock[]>(`${this.base}/task-blocks/`, { params: { start: range.start, end: range.end, timezone: organisationTimezone() } });
  }
  taskBlocks(taskId: number) {
    return this.http.get<TaskTimeBlock[]>(`${this.base}/task-blocks/`, { params: { task: taskId } });
  }
  saveTimeBlock(data: { task_id?: number; starts_at: string; ends_at: string; version?: number }, id?: number) {
    return id
      ? this.http.patch<TaskTimeBlock>(`${this.base}/task-blocks/${id}/`, data)
      : this.http.post<TaskTimeBlock>(`${this.base}/task-blocks/`, data, { params: { timezone: organisationTimezone() } });
  }
  /** Nur den Block löschen – die Aufgabe bleibt. */
  deleteTimeBlock(id: number) {
    return this.http.delete<void>(`${this.base}/task-blocks/${id}/`);
  }
  taskReminders(taskId: number) {
    return this.http.get<EventReminder[]>(`${this.base}/reminders/`, { params: { task: taskId } });
  }
  addTaskReminder(taskId: number, minutesBefore: number) {
    return this.http.post<EventReminder>(`${this.base}/reminders/`, { task_id: taskId, minutes_before: minutesBefore });
  }
  // ---------- Planner Phase 05: Serien, Ausnahmen, Erinnerungen, Export ----------
  /** Nur Beginn/Ende ändern (Verschieben im Zeitraster); mit version gegen gleichzeitige Änderungen (409). */
  patchEvent(id: number, data: Pick<EventInput, 'starts_at' | 'ends_at'> & { version?: number }) {
    return this.http.patch<PersonalEvent>(`${this.base}/events/${id}/`, data);
  }
  saveException(data: EventExceptionInput, id?: number | null) {
    return id
      ? this.http.patch<EventException>(`${this.base}/event-exceptions/${id}/`, data)
      : this.http.post<EventException>(`${this.base}/event-exceptions/`, data);
  }
  deleteException(id: number) {
    return this.http.delete<void>(`${this.base}/event-exceptions/${id}/`);
  }
  /** „Dieser und alle folgenden“: alte Serie endet vor dem Vorkommen, neue beginnt dort mit den Änderungen. */
  splitEvent(id: number, originalStart: string, changes: Partial<EventInput>) {
    return this.http.post<PersonalEvent>(`${this.base}/events/${id}/split/`, { ...changes, original_start: originalStart });
  }
  reminders(eventId: number) {
    return this.http.get<EventReminder[]>(`${this.base}/reminders/`, { params: { event: eventId } });
  }
  addReminder(eventId: number, minutesBefore: number) {
    return this.http.post<EventReminder>(`${this.base}/reminders/`, { event_id: eventId, minutes_before: minutesBefore });
  }
  deleteReminder(id: number) {
    return this.http.delete<void>(`${this.base}/reminders/${id}/`);
  }
  /** Ob Termin-Erinnerungen ankommen können: Push auf dem Server, ein Gerät und das Thema „Kalender“ an. */
  pushStatus() {
    return this.http.get<{ enabled: boolean; preferences: Record<string, boolean>; devices: unknown[] }>(`${API_BASE_URL}/push/`);
  }
  /** Eigene Termine als ICS-Datei (nur selbst angelegte). */
  exportEvents() {
    return this.http.get(`${this.base}/events/export/`, { responseType: 'blob' });
  }
  remove(kind: 'event' | 'task', id: number) {
    return this.http.delete<void>(`${this.base}/${kind === 'event' ? 'events' : 'tasks'}/${id}/`);
  }

  // ---------- Gemeinsame Kalender ----------
  calendars() {
    return this.http.get<SharedCalendar[]>(`${this.base}/calendars/`);
  }
  createCalendar(name: string, color: CalendarColor) {
    return this.http.post<SharedCalendar>(`${this.base}/calendars/`, { name, color });
  }
  updateCalendar(id: number, data: Partial<Pick<SharedCalendar, 'name' | 'color'>>) {
    return this.http.patch<SharedCalendar>(`${this.base}/calendars/${id}/`, data);
  }
  deleteCalendar(id: number) {
    return this.http.delete<void>(`${this.base}/calendars/${id}/`);
  }
  /** Mitglied entfernen (Besitzer:in) oder selbst austreten (eigene user_id). */
  removeCalendarMember(id: number, userId: number) {
    return this.http.delete<void>(`${this.base}/calendars/${id}/members/${userId}/`);
  }
  changeCalendarRole(id: number, userId: number, role: Exclude<CalendarRole, 'OWNER'>) {
    return this.http.patch<SharedCalendar>(`${this.base}/calendars/${id}/members/${userId}/`, { role });
  }
  /** Einladen geht über die gemeinsame Einladungs-API — nur Personen aus den eigenen Kontakten. */
  inviteToCalendar(id: number, contactId: number, role: Exclude<CalendarRole, 'OWNER'>) {
    return this.http.post<unknown>(`${API_BASE_URL}/invitations/`, { contact_id: contactId, scope_type: 'CALENDAR', scope_id: id, role });
  }

  // ---------- Kalenderfreigabe ----------
  shares() {
    return this.http.get<CalendarShares>(`${this.base}/shares/`);
  }
  /** Freigeben = einladen; erst nach dem Annehmen sieht die Person Termine, die ich mit ihr teile. */
  shareMyCalendar(ownerId: number, contactId: number, role: ShareRole) {
    return this.http.post<unknown>(`${API_BASE_URL}/invitations/`, { contact_id: contactId, scope_type: 'MY_CALENDAR', scope_id: ownerId, role });
  }
  changeShareRole(userId: number, role: ShareRole) {
    return this.http.patch<CalendarShares>(`${this.base}/shares/given/${userId}/`, { role });
  }
  /** Freigabe für diese Person beenden — mit ihr geteilte Termine verschwinden sofort bei ihr. */
  endShare(userId: number) {
    return this.http.delete<void>(`${this.base}/shares/given/${userId}/`);
  }
  /** Den Kalender dieser Person nicht mehr sehen. */
  leaveShare(ownerId: number) {
    return this.http.delete<void>(`${this.base}/shares/received/${ownerId}/`);
  }

  // ---------- Notizen ----------
  notes() {
    return this.http.get<PersonalNote[]>(`${this.base}/notes/`);
  }
  saveNote(data: NoteInput, id?: number, idempotencyKey?: string) {
    return id
      ? this.http.patch<PersonalNote>(`${this.base}/notes/${id}/`, data)
      : this.http.post<PersonalNote>(`${this.base}/notes/`, data, once(idempotencyKey));
  }
  removeNote(id: number) {
    return this.http.delete<void>(`${this.base}/notes/${id}/`);
  }
  // Planner Phase 07
  note(id: number) {
    return this.http.get<PersonalNote>(`${this.base}/notes/${id}/`);
  }
  archivedNotes() {
    return this.http.get<PersonalNote[]>(`${this.base}/notes/`, { params: { archived: '1' } });
  }
  archiveNote(id: number) {
    return this.http.post<PersonalNote>(`${this.base}/notes/${id}/archive/`, {});
  }
  restoreNote(id: number) {
    return this.http.post<PersonalNote>(`${this.base}/notes/${id}/restore/`, {});
  }
  /** Export als Markdown oder Klartext (Datei vom Server, mit Anmeldung geladen). */
  exportNote(id: number, format: 'md' | 'txt') {
    return this.http.get(`${this.base}/notes/${id}/export/`, { params: { as: format }, responseType: 'blob' });
  }
  noteFolders() {
    return this.http.get<NoteFolder[]>(`${this.base}/note-folders/`);
  }
  saveNoteFolder(data: { name: string }, id?: number) {
    return id ? this.http.patch<NoteFolder>(`${this.base}/note-folders/${id}/`, data) : this.http.post<NoteFolder>(`${this.base}/note-folders/`, data);
  }
  deleteNoteFolder(id: number) {
    return this.http.delete<void>(`${this.base}/note-folders/${id}/`);
  }

  // ---------- Anhänge (Fotos/PDF an Notizen) ----------
  /** Hochladen an eine eigene Notiz. Der Server prüft den Typ am Inhalt und entfernt Standort-/Kameradaten aus Fotos. */
  uploadNoteFile(noteId: number, file: File) {
    const body = new FormData();
    body.append('file', file, file.name);
    body.append('note', String(noteId));
    return this.http.post<NoteAttachment>(`${this.base}/files/`, body);
  }
  /** Inhalt als Blob (mit Anmeldung) — für Vorschau/Öffnen per Objekt-URL. */
  fileBlob(id: number) {
    return this.http.get(`${this.base}/files/${id}/inhalt/`, { responseType: 'blob' });
  }
  removeFile(id: number) {
    return this.http.delete<void>(`${this.base}/files/${id}/`);
  }
}
