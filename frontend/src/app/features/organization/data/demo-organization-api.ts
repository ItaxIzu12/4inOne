import { BERLIN } from '../../travel/data/demo-travel-api';
import { Injectable } from '@angular/core';
import { Observable, of, throwError } from 'rxjs';
import {
  CalendarColor,
  CalendarRole,
  CalendarSubscription,
  DailyFocusEntry,
  ProjectInput,
  SubscribedEventDto,
  DayRange,
  EventImportResult,
  EventException,
  EventExceptionInput,
  EventInput,
  EventReminder,
  OrganisationSummary,
  PersonalEvent,
  PersonalNote,
  NoteFolder,
  NoteInput,
  PersonalTask,
  PlannerDeadline,
  PlannerProject,
  ProjectKind,
  ProjectProgress,
  ProjectChanges,
  Milestone,
  MilestoneInput,
  Repeat,
  SharedCalendar,
  NoteAttachment,
  CalendarShares,
  ShareRole,
  TaskBulkRequest,
  TaskBulkResult,
  TaskCompletion,
  TaskInput,
  TaskList,
  TaskTimeBlock,
  PlannerTag,
  TodayData,
  TodayItem,
} from './organization-api.service';
import { expandEvents, localDay } from '../shared/organization-logic';
import { TASK_TRANSITIONS, isActive } from '../shared/task-logic';
import { PROJECT_TRANSITIONS, metricPercent } from '../shared/project-logic';
import { NOTE_MAX_LENGTH, noteMarkdown, noteText } from '../shared/note-format';
import { EventImportRow } from '../calendar/org-import';

// Sicherheitskritisch wie demo-private-finance-api.ts: diese Datei importiert KEINEN HttpClient. Sie ersetzt
// OrganisationApi nur für die öffentliche Demo-Route (siehe app.routes.ts) und hält ihren gesamten Zustand im
// Speicher dieser einen Instanz — ein Reload verwirft ihn, das ist im Demo-Modus korrekt. Demo-Daten gelangen nie
// in ein echtes Konto.
//
// Alles ist relativ zu HEUTE gesetzt, damit der Kalender an jedem Besuchstag etwas Plausibles zeigt.

function at(daysOffset: number, hhmm: string): string {
  const d = new Date();
  d.setDate(d.getDate() + daysOffset);
  const [h, m] = hhmm.split(':').map(Number);
  d.setHours(h, m, 0, 0);
  return d.toISOString();
}
function dateOnly(daysOffset: number): string {
  const d = new Date();
  d.setDate(d.getDate() + daysOffset);
  return localDay(d);
}
function hoursAgo(hours: number): string {
  return new Date(Date.now() - hours * 3_600_000).toISOString();
}
/** Montag dieser Woche (für das wöchentliche Teammeeting). */
function mondayOffset(): number {
  return -((new Date().getDay() + 6) % 7);
}

const STEP: Record<Repeat, [number, number]> = { daily: [1, 0], weekly: [7, 0], monthly: [0, 1], yearly: [0, 12] };

/** Feste Beispieldaten für die öffentliche Organisation-Demo (siehe app.routes.ts) — Termine, Aufgaben und Notizen nur
 * in dieser einen In-Memory-Instanz. */
const MAX = 301;
const LENA = 302;
const FAMILY_EVENT = { calendar: 1, calendar_name: 'Familie', calendar_color: 'green' as CalendarColor, created_by: '', can_edit: true };

@Injectable()
export class DemoOrganisationApi {
  private nextId = 1000;
  private eventList: PersonalEvent[] = [
    this.seedEvent(1, 'Teammeeting', at(mondayOffset(), '09:30'), at(mondayOffset(), '10:30'), 'Büro, Raum 3.2', 'arbeit', 'weekly'),
    this.seedEvent(2, 'Zahnarzt', at(0, '16:00'), at(0, '16:45'), 'Praxis Dr. Weber', 'gesundheit'),
    // Mit Max geteilt (Kalenderfreigabe, 31.10.2026) — alle anderen eigenen Termine sind privat
    { ...this.seedEvent(3, 'Badminton', at(0, '19:00'), at(0, '20:30'), 'Sporthalle Nord', 'sport'), shared_with: [MAX] },
    this.seedEvent(4, 'Mittagessen mit Lena', at(1, '12:30'), at(1, '13:30'), 'Café Rosa', 'freizeit'),
    this.seedEvent(5, 'Behördentermin', at(3, '10:00'), at(3, '10:30'), 'Bürgeramt', 'sonstiges'),
    this.seedEvent(6, 'Geburtstag Emma', at(5, '00:00'), null, '', 'familie', 'yearly', true),
    this.seedEvent(7, 'Arzttermin', at(-6, '09:00'), at(-6, '09:30'), 'Praxis Dr. Klein', 'gesundheit'),
    // Am zweiten Tag der Berlin-Reise — in der Demo mit ihr verknüpft (shared/features/connections/demo-connections-api.ts)
    this.seedEvent(8, 'Museumsinsel-Führung', at(BERLIN + 1, '11:00'), at(BERLIN + 1, '12:30'), 'Berlin, Bodestraße', 'freizeit'),
    // Gemeinsamer Kalender „Familie“ (31.10.2026): einer von Max, einer von Sophie
    { ...this.seedEvent(9, 'Abendessen bei Oma', at(2, '18:30'), at(2, '21:00'), 'Lindenstraße 4', 'familie'), ...FAMILY_EVENT, created_by: 'Max' },
    { ...this.seedEvent(10, 'Elternabend', at(6, '19:00'), at(6, '20:30'), 'Grundschule', 'familie'), ...FAMILY_EVENT },
    // Lena hat ihren Kalender für Sophie freigegeben und diesen Termin mit ihr geteilt (nur ansehen)
    { ...this.seedEvent(11, 'Lenas Umzug', at(4, '10:00'), at(4, '16:00'), 'Gartenstraße 12', 'freizeit'), created_by: 'Lena', can_edit: false, shared_by: LENA },
  ];
  // Planner Phase 06: Listen, Schlagwörter, Unteraufgaben, Projekte/Ziele, Schätzung, ein Zeitblock, Archiv
  private taskList: PersonalTask[] = [
    { ...this.task(1, 'Präsentation vorbereiten', 0, 'HIGH', ''), list_id: 1, category: 'arbeit', estimated_minutes: 120, status: 'IN_PROGRESS' },
    { ...this.task(2, 'Steuerunterlagen sortieren', -2, 'MEDIUM', 'Steuererklärung 2025'), project_id: 3, estimated_minutes: 60 },
    { ...this.task(3, 'Geschenk kaufen', 5, 'MEDIUM', ''), list_id: 2, category: 'familie', tag_ids: [2] },
    { ...this.task(4, 'Arzttermin vereinbaren', 2, 'LOW', ''), tag_ids: [1], estimated_minutes: 15 },
    { ...this.task(5, 'Wochenplanung', 0, 'MEDIUM', ''), list_id: 2, recurrence_days: 7, repeat: 'weekly', estimated_minutes: 30 },
    { ...this.task(8, 'Badmintonschuhe vergleichen', 3, 'MEDIUM', ''), category: 'sport' },
    { ...this.task(6, 'Bewerbung abschicken', null, 'HIGH', ''), list_id: 1, category: 'arbeit', subtasks: { total: 3, done: 1 } },
    { ...this.task(61, 'Lebenslauf aktualisieren', null, 'MEDIUM', ''), parent_id: 6, status: 'DONE', completed_at: hoursAgo(20) },
    { ...this.task(62, 'Anschreiben formulieren', null, 'MEDIUM', ''), parent_id: 6 },
    { ...this.task(63, 'Zeugnisse scannen', null, 'MEDIUM', ''), parent_id: 6 },
    // Kurz vor der Berlin-Reise fällig — in der Demo als Verknüpfungs-Vorschlag
    this.task(9, 'Bahn-Tickets ausdrucken', BERLIN - 2, 'MEDIUM', ''),
    { ...this.task(10, 'Umzugskartons besorgen', 4, 'MEDIUM', 'Umzug vorbereiten'), project_id: 1, estimated_minutes: 45, tag_ids: [2] },
    { ...this.task(12, 'Belege 2025 einscannen', -6, 'MEDIUM', 'Steuererklärung 2025'), project_id: 3, status: 'DONE', completed_at: hoursAgo(120) },
    { ...this.task(13, 'Elster-Zugang erneuern', 9, 'MEDIUM', 'Steuererklärung 2025'), project_id: 3 },
    { ...this.task(14, 'Kartons beschriften', 6, 'LOW', 'Umzug vorbereiten'), project_id: 1 },
    { ...this.task(7, 'Handwerker anrufen', -1, 'MEDIUM', ''), status: 'DONE', completed_at: hoursAgo(18), tag_ids: [1] },
    { ...this.task(11, 'Alte Kontoauszüge abheften', -30, 'LOW', ''), status: 'ARCHIVED', archived_at: hoursAgo(240), completed_at: hoursAgo(300) },
  ];
  private listList: TaskList[] = [
    { id: 1, name: 'Beruf', color: 'violet', position: 0, archived_at: null, open_task_count: 0, version: 1 },
    { id: 2, name: 'Zuhause', color: 'amber', position: 1, archived_at: null, open_task_count: 0, version: 1 },
  ];
  private tagList: PlannerTag[] = [
    { id: 1, name: 'telefonieren', color: 'slate' },
    { id: 2, name: 'unterwegs', color: 'slate' },
    { id: 3, name: 'schnell', color: 'slate' },
  ];
  // Präsentation heute 14:00–15:30 eingeplant
  private blockList: TaskTimeBlock[] = [
    { id: 1, task_id: 1, task: { id: 1, title: 'Präsentation vorbereiten', status: 'IN_PROGRESS', priority: 'HIGH', due_date: dateOnly(0), due_time: null, estimated_minutes: 120, category: 'arbeit' },
      starts_at: at(0, '14:00'), ends_at: at(0, '15:30'), timezone: 'Europe/Berlin', version: 1 },
  ];
  private completionList: (TaskCompletion & { task_id: number; previous: Pick<PersonalTask, 'status' | 'due_date' | 'last_done_at'> })[] = [];
  private noteList: PersonalNote[] = [
    // Planner Phase 07: Notiz 1 im neuen Format (Markdown), 2 und 3 als ältere Klartext-Notizen
    {
      id: 1, title: 'Reiseideen', body_format: 'markdown', folder_id: 1, tag_ids: [], version: 1, archived_at: null,
      body: '## Herbst\n\nWien oder **Prag** – lieber _mit dem Zug_.\n\n- [x] Unterkunft mit Küche\n- [ ] Zugverbindungen vergleichen\n\n[Fahrplan](https://www.bahn.de)',
      pinned: true, created_at: hoursAgo(80), updated_at: hoursAgo(3),
    },
    { id: 2, title: 'Fragen für Arzttermin', body: 'Blutwerte besprechen\nImpfung auffrischen?\nRezept verlängern', body_format: 'text', folder_id: null, tag_ids: [], version: 1, archived_at: null, pinned: false, created_at: hoursAgo(50), updated_at: hoursAgo(26) },
    { id: 3, title: '', body: 'Telefonnummer Hausverwaltung: 030 123456', body_format: 'text', folder_id: 2, tag_ids: [], version: 1, archived_at: null, pinned: false, created_at: hoursAgo(200), updated_at: hoursAgo(120) },
    { id: 4, title: 'Alte Einkaufsliste', body: '- Kartons\n- Klebeband', body_format: 'markdown', folder_id: 2, tag_ids: [], version: 1, archived_at: hoursAgo(300), pinned: false, created_at: hoursAgo(400), updated_at: hoursAgo(300) },
  ];
  private folderList: NoteFolder[] = [
    { id: 1, name: 'Reisen', archived_at: null, version: 1 },
    { id: 2, name: 'Zuhause', archived_at: null, version: 1 },
  ];

  // Projekte & Ziele (Planner Phase 08): Fortschritt wird wie im Server gezählt – genau eine Quelle je Vorhaben
  // (`progress_mode`); seit dem Ausbau mit Messwert, Schätzung, Gewicht, „Geplant“ und Projekt → Ziel
  private projectList: PlannerProject[] = [
    { ...this.seedProject(1, 'PROJECT', 'Umzug vorbereiten', 'Kartons, Ummelden, Übergabe der alten Wohnung.', 'violet', dateOnly(20)), start_date: dateOnly(-14) },
    {
      ...this.seedProject(2, 'GOAL', 'Halbmarathon laufen', 'Dreimal pro Woche trainieren, im Frühjahr starten.', 'green', dateOnly(90)),
      motivation: 'Fitter werden und einmal mit Jonas über die Ziellinie laufen.', success_criteria: '21,1 km am Stück in unter 2:15 Stunden.',
    },
    { ...this.seedProject(3, 'PROJECT', 'Steuererklärung 2025', '', 'amber', dateOnly(-3)), progress_mode: 'TASKS' },
    {
      ...this.seedProject(4, 'GOAL', 'Spanisch A2', 'Pausiert bis nach dem Umzug.', 'blue', null), status: 'PAUSED',
      progress_mode: 'MANUAL', manual_progress: 40, manual_progress_at: hoursAgo(240),
    },
    { ...this.seedProject(5, 'PROJECT', 'Fahrrad verkaufen', '', 'slate', null), archived_at: hoursAgo(200) },
    {
      ...this.seedProject(6, 'GOAL', 'Notgroschen aufbauen', 'Drei Monatsausgaben als Rücklage.', 'rose', dateOnly(240)),
      progress_mode: 'METRIC', metric_unit: '€', metric_start: 0, metric_target: 6000, metric_current: 2250,
      motivation: 'Ruhig bleiben, wenn die Waschmaschine kaputtgeht.', success_criteria: '6.000 € auf dem Tagesgeldkonto.',
    },
    { ...this.seedProject(7, 'PROJECT', 'Laufschuhe aussuchen', 'Zwei Paar anprobieren, beim Lauftreff fragen.', 'green', null), status: 'PLANNED', goal_id: 2, goal_title: 'Halbmarathon laufen' },
  ];
  private milestoneList: Milestone[] = [
    this.milestone(1, 1, 'Wohnung gefunden', 0, null, true),
    this.milestone(2, 1, 'Alte Wohnung gekündigt', 1, null, true),
    this.milestone(3, 1, 'Umzugsfirma gebucht', 2, dateOnly(5)),
    this.milestone(4, 1, 'Ummelden beim Bürgeramt', 3, dateOnly(24)),
    this.milestone(5, 1, 'Übergabe der alten Wohnung', 4, dateOnly(30)),
    this.milestone(6, 2, '10 km am Stück', 0, null, true),
    this.milestone(7, 2, '15 km am Stück', 1, dateOnly(40)),
    this.milestone(8, 2, 'Anmeldung zum Lauf', 2, dateOnly(50)),
    this.milestone(9, 2, '21 km im Training', 3, dateOnly(80)),
  ];
  private milestone(id: number, project: number, title: string, position: number, due: string | null, done = false): Milestone {
    return { id, project_id: project, title, due_date: due, done, done_at: done ? hoursAgo(100 - id) : null, weight: 1, position, version: 1 };
  }

  // Tagesfokus (Planner Phase 04): heute zwei von drei Plätzen belegt – wie im Server höchstens drei je Tag
  private focusList: { id: number; day: string; taskId: number; position: number }[] = [
    { id: 1, day: dateOnly(0), taskId: 1, position: 0 },
    { id: 2, day: dateOnly(0), taskId: 6, position: 1 },
  ];

  private focusEntry(f: { id: number; day: string; taskId: number; position: number }): DailyFocusEntry | null {
    const t = this.taskList.find((task) => task.id === f.taskId);
    if (!t) return null;
    return {
      id: f.id, day: f.day, position: f.position, created_at: hoursAgo(1),
      task: { id: t.id, title: t.title, status: t.status, priority: t.priority, due_date: t.due_date, due_time: t.due_time, project: t.project },
    };
  }
  focus(day: string): Observable<DailyFocusEntry[]> {
    return of(this.focusList.filter((f) => f.day === day).sort((a, b) => a.position - b.position).flatMap((f) => this.focusEntry(f) ?? []));
  }
  addFocus(day: string, taskId: number): Observable<DailyFocusEntry> {
    const sameDay = this.focusList.filter((f) => f.day === day);
    const task = this.taskList.find((t) => t.id === taskId);
    if (!task) return throwError(() => ({ status: 400, error: { task_id: ['Nicht gefunden.'] } }));
    if (!isActive(task)) return throwError(() => ({ status: 400, error: { task_id: ['Erledigte Aufgaben kommen nicht in den Tagesfokus.'] } }));
    if (sameDay.some((f) => f.taskId === taskId)) return throwError(() => ({ status: 400, error: { task_id: ['Diese Aufgabe ist schon im Tagesfokus.'] } }));
    if (sameDay.length >= 3) return throwError(() => ({ status: 400, error: { task_id: ['Höchstens 3 Aufgaben im Tagesfokus.'] } }));
    const entry = { id: this.nextId++, day, taskId, position: Math.max(-1, ...sameDay.map((f) => f.position)) + 1 };
    this.focusList.push(entry);
    return of(this.focusEntry(entry)!);
  }
  removeFocus(id: number): Observable<void> {
    this.focusList = this.focusList.filter((f) => f.id !== id);
    return of(undefined);
  }
  createProject(data: ProjectInput): Observable<PlannerProject> {
    const title = data.title.trim();
    if (!title) return throwError(() => ({ status: 400, error: { title: ['Dieses Feld darf nicht leer sein.'] } }));
    const project: PlannerProject = {
      ...this.seedProject(this.nextId++, data.kind, title, data.description ?? '', data.color ?? 'violet', data.target_date ?? null),
      status: data.status === 'PLANNED' ? 'PLANNED' : 'ACTIVE',
      position: Math.max(0, ...this.projectList.map((p) => p.position)) + 1,
      created_at: new Date().toISOString(), updated_at: new Date().toISOString(),
    };
    this.projectList = [...this.projectList, project];
    return of(this.projectOut(project));
  }
  project(id: number): Observable<PlannerProject> {
    const found = this.projectList.find((p) => p.id === id);
    return found ? of(this.projectOut(found)) : throwError(() => ({ status: 404 }));
  }
  private seedProject(id: number, kind: ProjectKind, title: string, description: string, color: CalendarColor, target: string | null): PlannerProject {
    return {
      id, kind, title, description, status: 'ACTIVE', start_date: null, target_date: target, completed_at: null, color,
      position: id, archived_at: null, motivation: '', success_criteria: '', goal_id: null, goal_title: null, progress_mode: 'MILESTONES',
      metric_unit: '', metric_start: null, metric_target: null, metric_current: null, manual_progress: null, manual_progress_at: null,
      progress: { basis: 'MILESTONES', milestone_count: 0, milestones_done: 0, task_count: 0, tasks_done: 0, progress: null },
      next_milestone: null, version: 1, created_at: hoursAgo(300 - id), updated_at: hoursAgo(id * 5),
    };
  }
  /** Fortschritt und nächster Schritt wie services.project_progress im Server – gezählt, nie gespeichert. */
  private projectOut(p: PlannerProject): PlannerProject {
    const milestones = this.milestoneList.filter((m) => m.project_id === p.id).sort((a, b) => a.position - b.position || a.id - b.id);
    const tasks = this.taskList.filter((t) => t.project_id === p.id && !t.parent_id && !t.archived_at);
    const milestonesDone = milestones.filter((m) => m.done).length;
    const tasksDone = tasks.filter((t) => t.status === 'DONE').length;
    const weightTotal = milestones.reduce((sum, m) => sum + (m.weight ?? 1), 0);
    const weightDone = milestones.filter((m) => m.done).reduce((sum, m) => sum + (m.weight ?? 1), 0);
    const pct = (d: number, t: number): number | null => (t ? Math.round((d * 100) / t) : null);
    const basis = p.progress_mode ?? 'MILESTONES';
    const progress = basis === 'WEIGHTED' ? pct(weightDone, weightTotal)
      : basis === 'METRIC' ? metricPercent(p)
      : basis === 'TASKS' ? pct(tasksDone, tasks.length)
      : basis === 'MANUAL' ? p.manual_progress ?? null
      : pct(milestonesDone, milestones.length);
    const next = milestones.find((m) => !m.done);
    const goal = p.goal_id ? this.projectList.find((x) => x.id === p.goal_id) : undefined;
    return {
      ...p,
      goal_title: goal?.title ?? null,
      progress: {
        basis, milestone_count: milestones.length, milestones_done: milestonesDone, weight_total: weightTotal, weight_done: weightDone,
        task_count: tasks.length, tasks_done: tasksDone, progress, manual_at: basis === 'MANUAL' ? p.manual_progress_at ?? null : null,
      },
      next_milestone: next ? { id: next.id, title: next.title, due_date: next.due_date } : null,
    };
  }
  archivedProjects(): Observable<PlannerProject[]> {
    return of(this.projectList.filter((p) => p.archived_at).map((p) => this.projectOut(p)));
  }
  updateProject(id: number, data: ProjectChanges): Observable<PlannerProject> {
    const index = this.projectList.findIndex((p) => p.id === id);
    if (index < 0) return throwError(() => ({ status: 404 }));
    const current = this.projectList[index];
    if (current.archived_at) return throwError(() => ({ status: 400, error: { detail: 'Archivierte Projekte lassen sich nur wiederherstellen, nicht bearbeiten.' } }));
    if (data.version !== undefined && data.version !== current.version) return throwError(() => ({ status: 409, error: { detail: 'Inzwischen woanders geändert.', current_version: current.version } }));
    const { version: _v, ...changes } = data;
    if ('title' in changes && !changes.title?.trim()) return throwError(() => ({ status: 400, error: { title: ['Dieses Feld darf nicht leer sein.'] } }));
    const next = { ...current, ...changes, version: current.version + 1, updated_at: new Date().toISOString() };
    if (next.start_date && next.target_date && next.target_date < next.start_date) return throwError(() => ({ status: 400, error: { target_date: ['Das Zieldatum liegt vor dem Start.'] } }));
    // Wie planner_serializers.ProjectSerializer: Ziel-Zuordnung, Messwert, Schätzung (Planner Phase 08, Ausbau)
    if (next.goal_id) {
      const goal = this.projectList.find((x) => x.id === next.goal_id && !x.archived_at);
      if (next.kind !== 'PROJECT') return throwError(() => ({ status: 400, error: { goal_id: ['Nur ein Projekt kann einem Ziel dienen.'] } }));
      if (!goal || goal.kind !== 'GOAL' || goal.id === id) return throwError(() => ({ status: 400, error: { goal_id: ['Zuordnen lässt sich nur ein Ziel.'] } }));
    }
    if (current.kind === 'GOAL' && next.kind === 'PROJECT' && this.projectList.some((x) => x.goal_id === id)) {
      return throwError(() => ({ status: 400, error: { kind: ['Diesem Ziel sind Projekte zugeordnet. Löse sie zuerst.'] } }));
    }
    if ('manual_progress' in changes) {
      if (changes.manual_progress !== null && changes.manual_progress !== undefined && (changes.manual_progress < 0 || changes.manual_progress > 100)) {
        return throwError(() => ({ status: 400, error: { manual_progress: ['Höchstens 100 %.'] } }));
      }
      next.manual_progress_at = changes.manual_progress === null ? null : new Date().toISOString();
    }
    if (next.metric_target !== null && next.metric_target !== undefined && next.metric_start !== null && next.metric_start !== undefined && Number(next.metric_target) === Number(next.metric_start)) {
      return throwError(() => ({ status: 400, error: { metric_target: ['Zielwert und Startwert sind gleich – so lässt sich kein Fortschritt messen.'] } }));
    }
    if (changes.status && changes.status !== current.status) {
      if (!PROJECT_TRANSITIONS[current.status].includes(changes.status)) return throwError(() => ({ status: 400, error: { status: ['Dieser Statuswechsel geht nicht direkt.'] } }));
      next.completed_at = changes.status === 'COMPLETED' ? new Date().toISOString() : null;
    }
    this.projectList = this.projectList.map((p) => (p.id === id ? next : p));
    this.syncTaskProjectTitles(id, next.title);
    return of(this.projectOut(next));
  }
  private syncTaskProjectTitles(id: number, title: string) {
    this.taskList = this.taskList.map((t) => (t.project_id === id ? { ...t, project: title.slice(0, 60) } : t));
  }
  archiveProject(id: number): Observable<PlannerProject> {
    return this.setProjectArchive(id, new Date().toISOString());
  }
  restoreProject(id: number): Observable<PlannerProject> {
    return this.setProjectArchive(id, null);
  }
  private setProjectArchive(id: number, at: string | null): Observable<PlannerProject> {
    const found = this.projectList.find((p) => p.id === id);
    if (!found) return throwError(() => ({ status: 404 }));
    const next = { ...found, archived_at: at, version: found.version + 1 };
    this.projectList = this.projectList.map((p) => (p.id === id ? next : p));
    return of(this.projectOut(next));
  }
  deleteProject(id: number): Observable<void> {
    // wie im Server: Meilensteine gehen mit, Aufgaben und Notizen bleiben ohne Projekt
    this.projectList = this.projectList.filter((p) => p.id !== id).map((p) => (p.goal_id === id ? { ...p, goal_id: null, goal_title: null } : p));
    this.milestoneList = this.milestoneList.filter((m) => m.project_id !== id);
    this.taskList = this.taskList.map((t) => (t.project_id === id ? { ...t, project_id: null, project: '' } : t));
    this.noteList = this.noteList.map((n) => (n.project_id === id ? { ...n, project_id: null } : n));
    return of(undefined);
  }
  milestones(projectId: number): Observable<Milestone[]> {
    return of(this.milestoneList.filter((m) => m.project_id === projectId).sort((a, b) => a.position - b.position || a.id - b.id).map((m) => ({ ...m })));
  }
  private archivedProjectError(projectId: number) {
    return this.projectList.find((p) => p.id === projectId)?.archived_at
      ? throwError(() => ({ status: 400, error: { project_id: ['Das Projekt ist archiviert. Stell es zuerst wieder her.'] } }))
      : null;
  }
  saveMilestone(data: MilestoneInput, id?: number): Observable<Milestone> {
    if (id) {
      const current = this.milestoneList.find((m) => m.id === id);
      if (!current) return throwError(() => ({ status: 404 }));
      const blocked = this.archivedProjectError(current.project_id);
      if (blocked) return blocked;
      if (data.version !== undefined && data.version !== current.version) return throwError(() => ({ status: 409, error: { detail: 'Inzwischen woanders geändert.', current_version: current.version } }));
      if ('title' in data && !data.title?.trim()) return throwError(() => ({ status: 400, error: { title: ['Dieses Feld darf nicht leer sein.'] } }));
      if (data.weight !== undefined && (data.weight < 1 || data.weight > 10)) return throwError(() => ({ status: 400, error: { weight: ['Gewicht von 1 bis 10.'] } }));
      const { version: _v, ...changes } = data;
      const next: Milestone = { ...current, ...changes, version: current.version + 1 };
      if ('done' in data) next.done_at = data.done ? current.done_at ?? new Date().toISOString() : null;
      this.milestoneList = this.milestoneList.map((m) => (m.id === id ? next : m));
      return of({ ...next });
    }
    const projectId = data.project_id ?? 0;
    if (!this.projectList.some((p) => p.id === projectId)) return throwError(() => ({ status: 400, error: { project_id: ['Nicht gefunden.'] } }));
    const blocked = this.archivedProjectError(projectId);
    if (blocked) return blocked;
    if (!data.title?.trim()) return throwError(() => ({ status: 400, error: { title: ['Dieses Feld darf nicht leer sein.'] } }));
    const siblings = this.milestoneList.filter((m) => m.project_id === projectId);
    const created: Milestone = {
      id: this.nextId++, project_id: projectId, title: data.title.trim(), due_date: data.due_date ?? null, done: !!data.done,
      done_at: data.done ? new Date().toISOString() : null, position: data.position ?? Math.max(-1, ...siblings.map((m) => m.position)) + 1, version: 1,
    };
    this.milestoneList.push(created);
    return of({ ...created });
  }
  deleteMilestone(id: number): Observable<void> {
    const current = this.milestoneList.find((m) => m.id === id);
    if (current) {
      const blocked = this.archivedProjectError(current.project_id);
      if (blocked) return blocked as Observable<never>;
    }
    this.milestoneList = this.milestoneList.filter((m) => m.id !== id);
    return of(undefined);
  }
  reorderMilestones(projectId: number, ids: number[]): Observable<Milestone[]> {
    const blocked = this.archivedProjectError(projectId);
    if (blocked) return blocked as Observable<never>;
    const own = this.milestoneList.filter((m) => m.project_id === projectId);
    if (ids.length !== own.length || own.some((m) => !ids.includes(m.id))) return throwError(() => ({ status: 400, error: { ids: ['Die Liste muss genau die Meilensteine dieses Projekts enthalten.'] } }));
    this.milestoneList = this.milestoneList.map((m) => {
      const position = ids.indexOf(m.id);
      return position < 0 || m.position === position ? m : { ...m, position, version: m.version + 1 };
    });
    return this.milestones(projectId);
  }

  private seedEvent(
    id: number, title: string, starts: string, ends: string | null, location: string,
    category: PersonalEvent['category'], recurrence: Repeat | '' = '', allDay = false,
  ): PersonalEvent {
    return { id, title, starts_at: starts, ends_at: ends, all_day: allDay, recurrence, location, description: '', category };
  }
  private task(id: number, title: string, day: number | null, priority: PersonalTask['priority'], project: string): PersonalTask {
    return {
      id, title, description: '', due_date: day === null ? null : dateOnly(day), due_time: null, priority, status: 'OPEN',
      project, repeat: null, recurrence_days: null, recurrence_months: null, last_done_at: null, updated_at: hoursAgo(id),
      list_id: null, project_id: null, parent_id: null, tag_ids: [], position: id, archived_at: null, version: 1, completed_at: null,
      estimated_minutes: null, category: '', subtasks: { total: 0, done: 0 }, planned: { count: 0, minutes: 0, next: null },
    };
  }

  // Kopien statt der Live-Referenz: sonst hält Angular ein signal.set() derselben Array-Referenz fälschlich für
  // unverändert (Object.is-Vergleich).
  events(range: DayRange): Observable<PersonalEvent[]> {
    return of(expandEvents(this.eventList, range.start, range.end, this.exceptionMap()));
  }
  // ---------- O3: Kalender-Abo (Demo: ein festes Beispiel mit gesetzlichen Feiertagen, kein echter Abruf) ----------
  private readonly demoSubscription: CalendarSubscription = {
    id: 1, name: 'Feiertage Deutschland', color: 'slate', host: 'Beispieldaten', last_synced_at: new Date().toISOString(), last_error: '', event_count: 0,
  };
  private demoHolidays(): SubscribedEventDto[] {
    const year = new Date().getFullYear();
    const fixed: [string, string][] = [['01-01', 'Neujahr'], ['05-01', 'Tag der Arbeit'], ['10-03', 'Tag der Deutschen Einheit'], ['12-25', '1. Weihnachtstag'], ['12-26', '2. Weihnachtstag']];
    return [year, year + 1].flatMap((y) =>
      fixed.map(([md, title], i) => ({
        id: y * 10 + i, title, starts_at: new Date(`${y}-${md}T00:00`).toISOString(), ends_at: null, all_day: true, location: '',
        subscription: 1, subscription_name: this.demoSubscription.name, color: 'slate' as CalendarColor,
      })),
    );
  }
  subscriptions(): Observable<CalendarSubscription[]> {
    return of([{ ...this.demoSubscription, event_count: this.demoHolidays().length }]);
  }
  subscribe(): Observable<CalendarSubscription> {
    return throwError(() => ({ status: 400, error: { url: ['In der Demo lässt sich kein echter Kalender abonnieren – das geht in deinem Konto.'] } }));
  }
  refreshSubscription(): Observable<CalendarSubscription> {
    return of({ ...this.demoSubscription, last_synced_at: new Date().toISOString(), event_count: this.demoHolidays().length });
  }
  unsubscribe(): Observable<void> {
    return throwError(() => ({ status: 400, error: { detail: 'Das Beispiel-Abo bleibt in der Demo bestehen.' } }));
  }
  subscribedEvents(range: DayRange): Observable<SubscribedEventDto[]> {
    return of(this.demoHolidays().filter((e) => localDay(new Date(e.starts_at)) >= range.start && localDay(new Date(e.starts_at)) <= range.end));
  }
  event(id: number): Observable<PersonalEvent> {
    const found = this.eventList.find((e) => e.id === id);
    return found ? of({ ...found }) : throwError(() => ({ status: 404 }));
  }
  tasks(): Observable<PersonalTask[]> {
    return of(this.taskList.filter((t) => !t.archived_at).map((t) => this.decorate(t)));
  }
  /** Planner Phase 09: wie services.project_deadlines – nur laufende, nicht archivierte Projekte, offene Meilensteine. */
  deadlines(range: DayRange): Observable<PlannerDeadline[]> {
    const rows: PlannerDeadline[] = [];
    const inRange = (day: string | null): day is string => !!day && range.start <= day && day <= range.end;
    for (const p of this.projectList) {
      if (p.status !== 'ACTIVE' || p.archived_at) continue;
      const head = { project_id: p.id, project_title: p.title, project_kind: p.kind, project_color: p.color };
      if (inRange(p.target_date)) rows.push({ key: `p${p.id}`, kind: 'PROJECT_TARGET', date: p.target_date, title: p.title, milestone_id: null, ...head });
      for (const m of this.milestoneList.filter((x) => x.project_id === p.id && !x.done && inRange(x.due_date)).sort((a, b) => a.position - b.position || a.id - b.id)) {
        rows.push({ key: `m${m.id}`, kind: 'MILESTONE', date: m.due_date!, title: m.title, milestone_id: m.id, ...head });
      }
    }
    return of(rows.sort((a, b) => a.date.localeCompare(b.date) || Number(a.kind !== 'PROJECT_TARGET') - Number(b.kind !== 'PROJECT_TARGET') || a.project_id - b.project_id));
  }
  projects(): Observable<PlannerProject[]> {
    return of(this.projectList.filter((p) => !p.archived_at).map((p) => this.projectOut(p)));
  }
  notes(): Observable<PersonalNote[]> {
    return of([...this.noteList].filter((n) => !n.archived_at).sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.updated_at.localeCompare(a.updated_at)));
  }
  summary(): Observable<OrganisationSummary> {
    const today = dateOnly(0);
    const open = this.taskList.filter((t) => isActive(t) && !t.parent_id);
    return of({
      date: today,
      events_today: expandEvents(this.eventList, today, today).length,
      tasks_today: open.filter((t) => t.due_date === today).length,
      overdue_tasks: open.filter((t) => !!t.due_date && t.due_date < today).length,
    });
  }
  /** Wie das Backend (organisation/views.py today_data). */
  today(): Observable<TodayData> {
    const today = dateOnly(0);
    const todaysEvents = expandEvents(this.eventList, today, today);
    const openTasks = this.taskList.filter((t) => isActive(t) && !t.parent_id);
    const dueTasks = openTasks.filter((t): t is PersonalTask & { due_date: string } => t.due_date !== null && t.due_date <= today);
    const items: TodayItem[] = [
      ...todaysEvents.map((e) => ({ kind: 'event' as const, id: e.id, title: e.title, at: e.starts_at, overdue: false, location: e.location, all_day: e.all_day })),
      ...dueTasks.map((t) => ({
        kind: 'task' as const,
        id: t.id,
        title: t.title,
        at: t.due_time ? `${t.due_date}T${t.due_time}:00` : `${t.due_date}T00:00:00`,
        overdue: t.due_date < today,
        all_day: !t.due_time,
        status: t.status,
      })),
    ];
    items.sort((a, b) => a.at.localeCompare(b.at) || a.kind.localeCompare(b.kind) || a.id - b.id);
    return of({
      date: today,
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'Europe/Berlin',
      items,
      event_count: todaysEvents.length,
      open_task_count: openTasks.length,
      overdue_count: dueTasks.filter((t) => t.due_date < today).length,
    });
  }
  saveEvent(data: EventInput, id?: number): Observable<PersonalEvent> {
    if (data.ends_at && data.ends_at < data.starts_at) {
      return throwError(() => ({ status: 400, error: { ends_at: ['Das Ende liegt vor dem Beginn.'] } }));
    }
    const calendar = data.calendar ? this.calendarList.find((c) => c.id === data.calendar) : undefined;
    if (data.calendar && (!calendar || calendar.role === 'VIEWER')) return throwError(() => ({ status: 403 }));
    const shared = calendar
      ? { calendar: calendar.id, calendar_name: calendar.name, calendar_color: calendar.color }
      : { calendar: null, calendar_name: '', calendar_color: '' as const };
    // Wie organisation/calendars.py set_audience: nur Personen mit Freigabe
    const allowed = new Set(this.shareState.given.map((g) => g.user_id));
    if (data.shared_with?.some((u) => !allowed.has(u))) {
      return throwError(() => ({ status: 400, error: { shared_with: ['Mit dieser Person ist dein Kalender nicht geteilt.'] } }));
    }
    if (id) {
      const index = this.eventList.findIndex((e) => e.id === id);
      if (index === -1) return throwError(() => ({ status: 404 }));
      if (this.eventList[index].can_edit === false) return throwError(() => ({ status: 403 }));
      if (this.eventList[index].created_by && data.shared_with) return throwError(() => ({ status: 403 }));
      this.eventList[index] = { ...this.eventList[index], ...data, ...shared };
      return of(this.eventList[index]);
    }
    const created: PersonalEvent = { id: this.nextId++, category: 'sonstiges', shared_with: [], ...data, ...shared, created_by: '', can_edit: true, shared_by: null };
    this.eventList.push(created);
    return of(created);
  }
  /** Wie backend organisation/views.py import_events: Dubletten (Titel + Beginn) überspringen, sonst anlegen. */
  importEvents(rows: EventImportRow[], dryRun: boolean): Observable<EventImportResult> {
    const seen = new Set<string>();
    const result: EventImportResult = { new: 0, duplicates: 0, invalid: 0, created: 0, rows: [] };
    const fresh: EventImportRow[] = [];
    rows.forEach((row, i) => {
      const at = new Date(row.starts_at).getTime();
      if (!row.title.trim() || Number.isNaN(at) || (row.ends_at && new Date(row.ends_at).getTime() < at)) {
        result.invalid++;
        result.rows.push({ row: i + 1, status: 'invalid', message: !row.title.trim() ? 'Titel: Bitte einen Titel eingeben.' : 'Ende: Das Ende liegt vor dem Beginn.' });
        return;
      }
      const key = `${row.title.trim().toLocaleLowerCase('de')}|${at}`;
      const exists = this.eventList.some((e) => `${e.title.trim().toLocaleLowerCase('de')}|${new Date(e.starts_at).getTime()}` === key);
      if (seen.has(key) || exists) {
        result.duplicates++;
        result.rows.push({ row: i + 1, status: 'duplicate', message: 'Schon im Kalender' });
        return;
      }
      seen.add(key);
      result.new++;
      result.rows.push({ row: i + 1, status: 'new', message: '' });
      fresh.push(row);
    });
    if (dryRun || !fresh.length) return of(result);
    for (const row of fresh) this.eventList.push({ id: this.nextId++, category: 'sonstiges', ...row, title: row.title.trim() });
    return of({ ...result, created: fresh.length });
  }
  /** Wie backend organisation/views.py TaskViewSet: Statusübergänge prüfen, Erledigen merkt den Stand davor,
   * wiederkehrende Aufgaben rücken weiter (Unteraufgaben wieder offen), Archivieren nimmt Unteraufgaben mit. */
  saveTask(input: TaskInput, id?: number): Observable<PersonalTask> {
    const { recurrence, ...data } = input;
    const interval =
      recurrence === undefined
        ? {}
        : { recurrence_days: recurrence ? STEP[recurrence][0] || null : null, recurrence_months: recurrence ? STEP[recurrence][1] || null : null, repeat: recurrence ?? null };
    if (id) {
      const index = this.taskList.findIndex((t) => t.id === id);
      if (index === -1) return throwError(() => ({ status: 404 }));
      const result = this.applyTask(this.taskList[index], { ...data, ...interval });
      return 'error' in result ? throwError(() => result.error) : of(this.decorate(result.task));
    }
    if (data.status && data.status !== 'OPEN' && data.status !== 'IN_PROGRESS') {
      return throwError(() => ({ status: 400, error: { status: ['Neue Aufgaben beginnen offen oder in Bearbeitung.'] } }));
    }
    const created: PersonalTask = {
      ...this.task(this.nextId++, '', null, 'MEDIUM', ''),
      due_date: null,
      ...data,
      ...interval,
      project: this.projectList.find((p) => p.id === data.project_id)?.title ?? '',
      position: this.nextId,
      updated_at: new Date().toISOString(),
    };
    this.taskList.push(created);
    return of(this.decorate(created));
  }
  /** Eine Änderung an einer Aufgabe wie im Server (für saveTask und die Mehrfachauswahl). */
  private applyTask(current: PersonalTask, data: Partial<PersonalTask>): { task: PersonalTask } | { error: unknown } {
    let status = data.status;
    if (current.status === 'DONE' && status === 'OPEN') status = 'REOPENED';
    if (status && status !== current.status && !TASK_TRANSITIONS[current.status].includes(status)) {
      return { error: { status: 400, error: { status: [`Dieser Statuswechsel ist nicht möglich.`] } } };
    }
    const now = new Date().toISOString();
    const index = this.taskList.findIndex((t) => t.id === current.id);
    const next: PersonalTask = { ...current, ...data, status: status ?? current.status, updated_at: now, version: (current.version ?? 1) + 1 };
    if ('project_id' in data) next.project = this.projectList.find((p) => p.id === data.project_id)?.title ?? '';
    if (status === 'REOPENED') next.completed_at = null;
    this.taskList[index] = next;
    if (status === 'DONE' && current.status !== 'DONE') this.complete(next);
    if (status === 'ARCHIVED' && current.status !== 'ARCHIVED') this.archive(next);
    return { task: this.taskList[index] };
  }
  private complete(task: PersonalTask): void {
    const index = this.taskList.findIndex((t) => t.id === task.id);
    const now = new Date().toISOString();
    const before = index >= 0 ? this.taskList[index] : task;
    this.completionList.unshift({
      id: this.nextId++, task_id: task.id, occurrence_date: before.due_date, completed_at: now,
      previous: { status: before.status === 'DONE' ? 'OPEN' : before.status, due_date: before.due_date, last_done_at: before.last_done_at ?? null },
    });
    const next: PersonalTask = { ...task, last_done_at: now };
    if (next.recurrence_days || next.recurrence_months) {
      next.status = 'OPEN';
      next.completed_at = null;
      next.due_date = this.nextDue(next);
      this.taskList = this.taskList.map((t) => (t.parent_id === task.id && t.status === 'DONE' ? { ...t, status: 'OPEN', completed_at: null } : t));
    } else {
      next.status = 'DONE';
      next.completed_at = now;
    }
    this.taskList[this.taskList.findIndex((t) => t.id === task.id)] = next;
  }
  private archive(task: PersonalTask): void {
    const now = new Date().toISOString();
    this.taskList = this.taskList.map((t) => (t.id === task.id || (t.parent_id === task.id && !t.archived_at) ? { ...t, status: 'ARCHIVED', archived_at: now } : t));
  }
  private restore(task: PersonalTask): void {
    const when = task.archived_at;
    this.taskList = this.taskList.map((t) =>
      t.id === task.id || (t.parent_id === task.id && t.archived_at === when) ? { ...t, status: t.completed_at ? 'DONE' : 'OPEN', archived_at: null } : t,
    );
  }
  private uncomplete(task: PersonalTask): string | null {
    const recurring = !!(task.recurrence_days || task.recurrence_months);
    if (!recurring && task.status !== 'DONE') return 'Die Aufgabe ist nicht erledigt.';
    const last = this.completionList.find((c) => c.task_id === task.id);
    if (!last) return 'Es gibt keine Erledigung zum Rückgängigmachen.';
    this.completionList = this.completionList.filter((c) => c !== last);
    const index = this.taskList.findIndex((t) => t.id === task.id);
    this.taskList[index] = { ...this.taskList[index], status: last.previous.status, due_date: last.previous.due_date, last_done_at: last.previous.last_done_at, completed_at: null };
    return null;
  }
  /** Zähler wie der Server (Unteraufgaben, eingeplante Zeit). */
  private decorate(t: PersonalTask): PersonalTask {
    const children = this.taskList.filter((c) => c.parent_id === t.id && !c.archived_at);
    const blocks = this.blockList.filter((b) => b.task_id === t.id);
    const upcoming = blocks.filter((b) => b.ends_at > new Date().toISOString()).sort((a, b) => a.starts_at.localeCompare(b.starts_at));
    return {
      ...t,
      subtasks: { total: children.length, done: children.filter((c) => c.status === 'DONE').length },
      planned: {
        count: blocks.length,
        minutes: blocks.reduce((sum, b) => sum + Math.round((Date.parse(b.ends_at) - Date.parse(b.starts_at)) / 60_000), 0),
        next: upcoming[0] ? { id: upcoming[0].id, starts_at: upcoming[0].starts_at, ends_at: upcoming[0].ends_at } : null,
      },
    };
  }
  // ---------- Planner Phase 06 (Demo, nur im Speicher) ----------
  archivedTasks(): Observable<PersonalTask[]> {
    return of(this.taskList.filter((t) => !!t.archived_at).map((t) => this.decorate(t)));
  }
  archiveTask(id: number): Observable<PersonalTask> {
    const task = this.taskList.find((t) => t.id === id);
    if (!task) return throwError(() => ({ status: 404 }));
    if (!task.archived_at) this.archive(task);
    return of(this.decorate(this.taskList.find((t) => t.id === id)!));
  }
  restoreTask(id: number): Observable<PersonalTask> {
    const task = this.taskList.find((t) => t.id === id);
    if (!task) return throwError(() => ({ status: 404 }));
    const parent = this.taskList.find((t) => t.id === task.parent_id);
    if (parent?.archived_at) return throwError(() => ({ status: 400, error: { parent_id: ['Erst die Hauptaufgabe wiederherstellen.'] } }));
    if (task.archived_at) this.restore(task);
    return of(this.decorate(this.taskList.find((t) => t.id === id)!));
  }
  uncompleteTask(id: number): Observable<PersonalTask> {
    const task = this.taskList.find((t) => t.id === id);
    if (!task) return throwError(() => ({ status: 404 }));
    const problem = this.uncomplete(task);
    return problem ? throwError(() => ({ status: 400, error: { status: [problem] } })) : of(this.decorate(this.taskList.find((t) => t.id === id)!));
  }
  taskCompletions(id: number): Observable<TaskCompletion[]> {
    return of(this.completionList.filter((c) => c.task_id === id).map(({ id: cid, occurrence_date, completed_at }) => ({ id: cid, occurrence_date, completed_at })));
  }
  bulkTasks(request: TaskBulkRequest): Observable<TaskBulkResult> {
    const ids = request.items ? request.items.map((i) => i.id) : (request.ids ?? []);
    if (!ids.length) return throwError(() => ({ status: 400, error: { ids: ['Keine Aufgaben gewählt.'] } }));
    if (ids.some((id) => !this.taskList.some((t) => t.id === id))) return throwError(() => ({ status: 404 }));
    const backup = this.taskList.map((t) => ({ ...t }));
    const completions = [...this.completionList];
    const fail = (error: unknown) => {
      this.taskList = backup; // alles oder nichts
      this.completionList = completions;
      return throwError(() => error);
    };
    if (request.action === 'delete') {
      this.taskList = this.taskList.filter((t) => !ids.includes(t.id) && !ids.includes(t.parent_id ?? -1));
      this.blockList = this.blockList.filter((b) => this.taskList.some((t) => t.id === b.task_id));
      return of({ tasks: [], deleted: ids });
    }
    for (const id of ids) {
      const task = this.taskList.find((t) => t.id === id)!;
      if (request.action === 'complete' && isActive(task)) this.complete(task);
      else if (request.action === 'uncomplete') {
        const problem = this.uncomplete(task);
        if (problem) return fail({ status: 400, error: { status: [problem] } });
      } else if (request.action === 'archive' && !task.archived_at) this.archive(task);
      else if (request.action === 'restore' && task.archived_at) this.restore(task);
      else if (request.action === 'start' || request.action === 'reopen') {
        const target = request.action === 'start' ? 'IN_PROGRESS' : 'REOPENED';
        const result = this.applyTask(task, { status: target });
        if ('error' in result) return fail(result.error);
      } else if (request.action === 'update') {
        const changes = request.items?.find((i) => i.id === id)?.changes ?? request.changes ?? {};
        const result = this.applyTask(task, changes);
        if ('error' in result) return fail(result.error);
      }
    }
    return of({ tasks: ids.map((id) => this.decorate(this.taskList.find((t) => t.id === id)!)), deleted: [] });
  }
  taskLists(): Observable<TaskList[]> {
    return of(this.listList.map((l) => ({ ...l, open_task_count: this.taskList.filter((t) => t.list_id === l.id && !t.parent_id && isActive(t)).length })));
  }
  saveTaskList(data: Partial<Pick<TaskList, 'name' | 'color'>>, id?: number): Observable<TaskList> {
    const name = (data.name ?? '').trim();
    if (data.name !== undefined && !name) return throwError(() => ({ status: 400, error: { name: ['Bitte einen Namen angeben.'] } }));
    if (name && this.listList.some((l) => l.id !== id && l.name.toLocaleLowerCase('de') === name.toLocaleLowerCase('de'))) {
      return throwError(() => ({ status: 400, error: { name: ['Eine Liste mit diesem Namen gibt es schon.'] } }));
    }
    if (id) {
      const index = this.listList.findIndex((l) => l.id === id);
      if (index === -1) return throwError(() => ({ status: 404 }));
      this.listList[index] = { ...this.listList[index], ...data, ...(name ? { name } : {}) };
      return of({ ...this.listList[index] });
    }
    const created: TaskList = { id: this.nextId++, name, color: data.color ?? 'violet', position: this.listList.length, archived_at: null, open_task_count: 0, version: 1 };
    this.listList.push(created);
    return of({ ...created });
  }
  deleteTaskList(id: number): Observable<void> {
    this.listList = this.listList.filter((l) => l.id !== id);
    this.taskList = this.taskList.map((t) => (t.list_id === id ? { ...t, list_id: null } : t));
    return of(undefined);
  }
  tags(): Observable<PlannerTag[]> {
    return of(this.tagList.map((t) => ({ ...t })));
  }
  createTag(name: string): Observable<PlannerTag> {
    const clean = name.trim().replace(/^#/, '');
    const existing = this.tagList.find((t) => t.name.toLocaleLowerCase('de') === clean.toLocaleLowerCase('de'));
    if (existing) return throwError(() => ({ status: 400, error: { name: ['Dieses Schlagwort gibt es schon.'] } }));
    const created: PlannerTag = { id: this.nextId++, name: clean, color: 'slate' };
    this.tagList.push(created);
    return of({ ...created });
  }
  timeBlocks(range: DayRange): Observable<TaskTimeBlock[]> {
    const lower = new Date(`${range.start}T00:00:00`).toISOString();
    const upper = new Date(`${range.end}T23:59:59`).toISOString();
    return of(
      this.blockList
        .filter((b) => b.starts_at <= upper && b.ends_at > lower && this.taskList.some((t) => t.id === b.task_id && !t.archived_at))
        .map((b) => this.blockWithTask(b)),
    );
  }
  taskBlocks(taskId: number): Observable<TaskTimeBlock[]> {
    return of(this.blockList.filter((b) => b.task_id === taskId).map((b) => this.blockWithTask(b)));
  }
  saveTimeBlock(data: { task_id?: number; starts_at: string; ends_at: string }, id?: number): Observable<TaskTimeBlock> {
    if (data.ends_at <= data.starts_at) return throwError(() => ({ status: 400, error: { ends_at: ['Das Ende liegt vor dem Beginn.'] } }));
    if (Date.parse(data.ends_at) - Date.parse(data.starts_at) > 24 * 3_600_000) {
      return throwError(() => ({ status: 400, error: { ends_at: ['Ein Zeitblock dauert höchstens 24 Stunden.'] } }));
    }
    if (id) {
      const index = this.blockList.findIndex((b) => b.id === id);
      if (index === -1) return throwError(() => ({ status: 404 }));
      this.blockList[index] = { ...this.blockList[index], starts_at: data.starts_at, ends_at: data.ends_at, version: this.blockList[index].version + 1 };
      return of(this.blockWithTask(this.blockList[index]));
    }
    const task = this.taskList.find((t) => t.id === data.task_id && !t.archived_at);
    if (!task) return throwError(() => ({ status: 400, error: { task_id: ['Nicht gefunden.'] } }));
    const created = { id: this.nextId++, task_id: task.id, starts_at: data.starts_at, ends_at: data.ends_at, timezone: 'Europe/Berlin', version: 1 } as TaskTimeBlock;
    this.blockList.push(created);
    return of(this.blockWithTask(created));
  }
  deleteTimeBlock(id: number): Observable<void> {
    this.blockList = this.blockList.filter((b) => b.id !== id);
    return of(undefined);
  }
  private blockWithTask(b: TaskTimeBlock): TaskTimeBlock {
    const t = this.taskList.find((task) => task.id === b.task_id)!;
    return { ...b, task: { id: t.id, title: t.title, status: t.status, priority: t.priority, due_date: t.due_date, due_time: t.due_time, estimated_minutes: t.estimated_minutes ?? null, category: t.category ?? '' } };
  }
  taskReminders(taskId: number): Observable<EventReminder[]> {
    return of(this.reminderList.filter((r) => r.task_id === taskId));
  }
  addTaskReminder(taskId: number, minutesBefore: number): Observable<EventReminder> {
    if (this.reminderList.some((r) => r.task_id === taskId && r.minutes_before === minutesBefore)) {
      return throwError(() => ({ status: 400, error: { minutes_before: ['Diese Erinnerung gibt es schon.'] } }));
    }
    const created: EventReminder = { id: this.nextId++, event_id: null, task_id: taskId, minutes_before: minutesBefore, due_at: null };
    this.reminderList.push(created);
    return of(created);
  }
  private nextDue(task: PersonalTask): string {
    const today = dateOnly(0);
    const base = new Date(`${task.due_date ?? today}T12:00`);
    for (let step = 1; ; step++) {
      const d = new Date(base);
      if (task.recurrence_days) d.setDate(base.getDate() + task.recurrence_days * step);
      else {
        d.setDate(1);
        d.setMonth(base.getMonth() + (task.recurrence_months ?? 1) * step);
        d.setDate(Math.min(base.getDate(), new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()));
      }
      if (localDay(d) > today) return localDay(d);
    }
  }
  // ---------- Planner Phase 05 (Demo, nur im Speicher): Ausnahmen, Teilen einer Serie, Erinnerungen, Export ----------
  patchEvent(id: number, data: Pick<EventInput, 'starts_at' | 'ends_at'>): Observable<PersonalEvent> {
    const index = this.eventList.findIndex((e) => e.id === id);
    if (index === -1) return throwError(() => ({ status: 404 }));
    if (this.eventList[index].can_edit === false) return throwError(() => ({ status: 403 }));
    if (data.ends_at && data.ends_at < data.starts_at) return throwError(() => ({ status: 400, error: { ends_at: ['Das Ende liegt vor dem Beginn.'] } }));
    this.eventList[index] = { ...this.eventList[index], starts_at: data.starts_at, ends_at: data.ends_at };
    return of(this.eventList[index]);
  }
  private exceptionList: EventException[] = [];
  private reminderList: EventReminder[] = [];
  private exceptionMap() {
    return new Map(this.exceptionList.map((x) => [`${x.event_id}|${new Date(x.original_start).toISOString()}`, x]));
  }
  saveException(data: EventExceptionInput, id?: number | null): Observable<EventException> {
    if (data.starts_at && data.ends_at && data.ends_at < data.starts_at) {
      return throwError(() => ({ status: 400, error: { ends_at: ['Das Ende liegt vor dem Beginn.'] } }));
    }
    const event = this.eventList.find((e) => e.id === data.event_id);
    if (!event) return throwError(() => ({ status: 404 }));
    if (event.can_edit === false) return throwError(() => ({ status: 403 }));
    if (id) {
      const index = this.exceptionList.findIndex((x) => x.id === id);
      if (index === -1) return throwError(() => ({ status: 404 }));
      this.exceptionList[index] = { ...this.exceptionList[index], ...data };
      return of(this.exceptionList[index]);
    }
    const created: EventException = { id: this.nextId++, ...data };
    this.exceptionList.push(created);
    return of(created);
  }
  deleteException(id: number): Observable<void> {
    this.exceptionList = this.exceptionList.filter((x) => x.id !== id);
    return of(undefined);
  }
  splitEvent(id: number, originalStart: string, changes: Partial<EventInput>): Observable<PersonalEvent> {
    const index = this.eventList.findIndex((e) => e.id === id);
    if (index === -1) return throwError(() => ({ status: 404 }));
    const old = this.eventList[index];
    if (!old.recurrence) return throwError(() => ({ status: 400, error: { original_start: ['Der Termin wiederholt sich nicht.'] } }));
    // Demo vereinfacht: die alte Serie endet am Vortag des Vorkommens (das Backend rechnet sekundengenau)
    const prev = new Date(originalStart);
    prev.setDate(prev.getDate() - 1);
    const rule = old.recurrence === 'custom' ? (old.rrule ?? '') : `FREQ=${old.recurrence.toUpperCase()}`;
    const keep = rule.split(';').filter((p) => p && !p.startsWith('UNTIL=') && !p.startsWith('COUNT='));
    this.eventList[index] = { ...old, recurrence: 'custom', rrule: [...keep, `UNTIL=${localDay(prev).replace(/-/g, '')}T235959Z`].join(';') };
    const length = old.ends_at ? new Date(old.ends_at).getTime() - new Date(old.starts_at).getTime() : null;
    const successor: PersonalEvent = {
      ...old, id: this.nextId++, recurrence: 'custom', rrule: rule.split(';').filter((p) => p && !p.startsWith('UNTIL=')).join(';'),
      starts_at: originalStart, ends_at: length !== null ? new Date(new Date(originalStart).getTime() + length).toISOString() : null,
      ...changes,
    } as PersonalEvent;
    if (changes.recurrence && changes.recurrence !== 'custom') successor.rrule = '';
    this.eventList.push(successor);
    this.reminderList.push(...this.reminderList.filter((r) => r.event_id === id).map((r) => ({ ...r, id: this.nextId++, event_id: successor.id })));
    return of(successor);
  }
  reminders(eventId: number): Observable<EventReminder[]> {
    return of(this.reminderList.filter((r) => r.event_id === eventId));
  }
  addReminder(eventId: number, minutesBefore: number): Observable<EventReminder> {
    if (this.reminderList.some((r) => r.event_id === eventId && r.minutes_before === minutesBefore)) {
      return throwError(() => ({ status: 400, error: { minutes_before: ['Diese Erinnerung gibt es schon.'] } }));
    }
    const created: EventReminder = { id: this.nextId++, event_id: eventId, minutes_before: minutesBefore, due_at: null };
    this.reminderList.push(created);
    return of(created);
  }
  deleteReminder(id: number): Observable<void> {
    this.reminderList = this.reminderList.filter((r) => r.id !== id);
    return of(undefined);
  }
  pushStatus() {
    return of({ enabled: true, preferences: { calendar: true, tasks: true }, devices: [], demo: true });
  }
  exportEvents(): Observable<Blob> {
    return throwError(() => ({ status: 400, error: { detail: 'In der Demo gibt es keinen Export – das geht in deinem Konto.' } }));
  }
  remove(kind: 'event' | 'task', id: number): Observable<void> {
    const list = kind === 'event' ? this.eventList : this.taskList;
    const index = list.findIndex((row) => row.id === id);
    if (index === -1) return throwError(() => ({ status: 404 }));
    list.splice(index, 1);
    if (kind === 'task') {
      // Unteraufgaben und Zeitblöcke gehen mit (wie CASCADE im Server)
      this.taskList = this.taskList.filter((t) => t.parent_id !== id);
      this.blockList = this.blockList.filter((b) => b.task_id !== id);
    }
    return of(undefined);
  }
  saveNote(data: NoteInput, id?: number): Observable<PersonalNote> {
    const now = new Date().toISOString();
    const { version, ...changes } = data;
    if (changes.body !== undefined && changes.body.length > NOTE_MAX_LENGTH) return throwError(() => ({ status: 400, error: { body: ['Die Notiz ist zu lang.'] } }));
    if (id) {
      const index = this.noteList.findIndex((n) => n.id === id);
      if (index < 0) return throwError(() => ({ status: 404 }));
      const current = this.noteList[index];
      // wie der Server: mitgeschickte Version muss die aktuelle sein, sonst 409
      if (version !== undefined && version !== current.version) return throwError(() => ({ status: 409, error: { detail: 'Der Eintrag wurde inzwischen geändert. Bitte lade ihn neu.', current_version: current.version } }));
      if (current.archived_at && Object.keys(changes).some((k) => k !== 'pinned')) return throwError(() => ({ status: 400, error: { detail: 'Archivierte Notizen erst wiederherstellen, dann bearbeiten.' } }));
      this.noteList[index] = { ...current, ...changes, version: (current.version ?? 1) + 1, updated_at: now };
      return of({ ...this.noteList[index] });
    }
    if (!(changes.title ?? '').trim() && !(changes.body ?? '').trim()) return throwError(() => ({ status: 400, error: { body: ['Bitte schreib etwas in die Notiz.'] } }));
    const created: PersonalNote = {
      id: this.nextId++, title: '', body: '', pinned: false, body_format: 'markdown', folder_id: null, project_id: null, tag_ids: [],
      archived_at: null, ...changes, version: 1, created_at: now, updated_at: now,
    };
    this.noteList.push(created);
    return of({ ...created });
  }
  note(id: number): Observable<PersonalNote> {
    const note = this.noteList.find((n) => n.id === id);
    return note ? of({ ...note }) : throwError(() => ({ status: 404 }));
  }
  archivedNotes(): Observable<PersonalNote[]> {
    return of(this.noteList.filter((n) => n.archived_at).map((n) => ({ ...n })));
  }
  archiveNote(id: number): Observable<PersonalNote> {
    return this.setNoteArchived(id, new Date().toISOString());
  }
  restoreNote(id: number): Observable<PersonalNote> {
    const note = this.noteList.find((n) => n.id === id);
    if (note?.folder_id && !this.folderList.some((f) => f.id === note.folder_id && !f.archived_at)) note.folder_id = null;
    return this.setNoteArchived(id, null);
  }
  private setNoteArchived(id: number, at: string | null): Observable<PersonalNote> {
    const index = this.noteList.findIndex((n) => n.id === id);
    if (index < 0) return throwError(() => ({ status: 404 }));
    this.noteList[index] = { ...this.noteList[index], archived_at: at, version: (this.noteList[index].version ?? 1) + 1, updated_at: new Date().toISOString() };
    return of({ ...this.noteList[index] });
  }
  exportNote(id: number, format: 'md' | 'txt'): Observable<Blob> {
    const note = this.noteList.find((n) => n.id === id);
    if (!note) return throwError(() => ({ status: 404 }));
    const body = format === 'md' ? noteMarkdown(note.body, note.body_format) : noteText(note.body, note.body_format);
    const head = note.title ? (format === 'md' ? `# ${note.title.replace(/([\\*_[\]])/g, '\\$1')}\n\n` : `${note.title}\n\n`) : '';
    return of(new Blob([`${head}${body}\n`], { type: format === 'md' ? 'text/markdown' : 'text/plain' }));
  }
  noteFolders(): Observable<NoteFolder[]> {
    return of(this.folderList.filter((f) => !f.archived_at).map((f) => ({ ...f })));
  }
  saveNoteFolder(data: { name: string }, id?: number): Observable<NoteFolder> {
    const name = data.name.trim();
    if (!name) return throwError(() => ({ status: 400, error: { name: ['Bitte gib einen Namen ein.'] } }));
    if (this.folderList.some((f) => f.id !== id && !f.archived_at && f.name.toLocaleLowerCase('de') === name.toLocaleLowerCase('de')))
      return throwError(() => ({ status: 400, error: { name: ['Einen Ordner mit diesem Namen gibt es schon.'] } }));
    if (id) {
      const folder = this.folderList.find((f) => f.id === id);
      if (!folder) return throwError(() => ({ status: 404 }));
      Object.assign(folder, { name, version: (folder.version ?? 1) + 1 });
      return of({ ...folder });
    }
    const created: NoteFolder = { id: this.nextId++, name, archived_at: null, version: 1 };
    this.folderList.push(created);
    return of({ ...created });
  }
  deleteNoteFolder(id: number): Observable<void> {
    const index = this.folderList.findIndex((f) => f.id === id);
    if (index < 0) return throwError(() => ({ status: 404 }));
    this.folderList.splice(index, 1);
    this.noteList = this.noteList.map((n) => (n.folder_id === id ? { ...n, folder_id: null } : n));
    return of(undefined);
  }
  removeNote(id: number): Observable<void> {
    const index = this.noteList.findIndex((n) => n.id === id);
    if (index === -1) return throwError(() => ({ status: 404 }));
    for (const file of this.noteList[index].attachments ?? []) this.blobs.delete(file.id);
    this.noteList.splice(index, 1);
    return of(undefined);
  }

  // ---------- Gemeinsame Kalender (Demo, nur im Speicher) ----------
  private calendarList: SharedCalendar[] = [
    {
      id: 1, name: 'Familie', color: 'green', role: 'OWNER', is_owner: true,
      members: [
        { user_id: 1, name: 'Sophie', role: 'OWNER', is_self: true },
        { user_id: 301, name: 'Max', role: 'EDITOR', is_self: false },
      ],
      pending: [],
    },
  ];
  private copyCalendars(): SharedCalendar[] {
    return this.calendarList.map((c) => ({ ...c, members: c.members.map((m) => ({ ...m })), pending: [...(c.pending ?? [])] }));
  }
  calendars(): Observable<SharedCalendar[]> {
    return of(this.copyCalendars());
  }
  createCalendar(name: string, color: CalendarColor): Observable<SharedCalendar> {
    const created: SharedCalendar = { id: this.nextId++, name, color, role: 'OWNER', is_owner: true, members: [{ user_id: 1, name: 'Sophie', role: 'OWNER', is_self: true }], pending: [] };
    this.calendarList.push(created);
    return of({ ...created });
  }
  updateCalendar(id: number, data: Partial<Pick<SharedCalendar, 'name' | 'color'>>): Observable<SharedCalendar> {
    const calendar = this.calendarList.find((c) => c.id === id);
    if (!calendar) return throwError(() => ({ status: 404 }));
    Object.assign(calendar, data);
    this.eventList = this.eventList.map((e) => (e.calendar === id ? { ...e, calendar_name: calendar.name, calendar_color: calendar.color } : e));
    return of({ ...calendar });
  }
  /** Wie im Backend: Termine werden wieder privat (in der Demo: Sophies eigene bleiben, fremde verschwinden). */
  deleteCalendar(id: number): Observable<void> {
    this.calendarList = this.calendarList.filter((c) => c.id !== id);
    this.eventList = this.eventList
      .filter((e) => e.calendar !== id || !e.created_by)
      .map((e) => (e.calendar === id ? { ...e, calendar: null, calendar_name: '', calendar_color: '' as const } : e));
    return of(undefined);
  }
  removeCalendarMember(id: number, userId: number): Observable<void> {
    const calendar = this.calendarList.find((c) => c.id === id);
    if (calendar) calendar.members = calendar.members.filter((m) => m.user_id !== userId || m.role === 'OWNER');
    return of(undefined);
  }
  changeCalendarRole(id: number, userId: number, role: Exclude<CalendarRole, 'OWNER'>): Observable<SharedCalendar> {
    const calendar = this.calendarList.find((c) => c.id === id)!;
    calendar.members = calendar.members.map((m) => (m.user_id === userId ? { ...m, role } : m));
    return of({ ...calendar });
  }
  /** Demo: die Einladung erscheint als „offen“ — angenommen wird in der Demo nicht. */
  inviteToCalendar(id: number, contactId: number, role: Exclude<CalendarRole, 'OWNER'>): Observable<unknown> {
    const calendar = this.calendarList.find((c) => c.id === id);
    if (!calendar) return throwError(() => ({ status: 404 }));
    const name = contactId === 1 ? 'Max' : contactId === 2 ? 'Lena' : 'Person';
    if (calendar.members.some((m) => m.name === name) || calendar.pending?.some((p) => p.name === name)) return of(null);
    calendar.pending = [...(calendar.pending ?? []), { invitation_id: this.nextId++, name, role }];
    return of(null);
  }

  // ---------- Kalenderfreigabe (Demo, nur im Speicher) ----------
  private shareState: CalendarShares = {
    owner_id: 1,
    given: [{ user_id: MAX, name: 'Max', role: 'VIEWER' }],
    received: [{ user_id: LENA, name: 'Lena', role: 'VIEWER' }],
    pending: [],
  };
  private copyShares(): CalendarShares {
    const s = this.shareState;
    return { owner_id: s.owner_id, given: s.given.map((g) => ({ ...g })), received: s.received.map((r) => ({ ...r })), pending: [...s.pending] };
  }
  shares(): Observable<CalendarShares> {
    return of(this.copyShares());
  }
  /** Demo: die Einladung erscheint als „offen“ — angenommen wird in der Demo nicht. */
  shareMyCalendar(_ownerId: number, contactId: number, role: ShareRole): Observable<unknown> {
    const name = contactId === 1 ? 'Max' : contactId === 2 ? 'Lena' : 'Person';
    if (this.shareState.given.some((g) => g.name === name) || this.shareState.pending.some((p) => p.name === name)) return of(null);
    this.shareState.pending = [...this.shareState.pending, { invitation_id: this.nextId++, name, role }];
    return of(null);
  }
  changeShareRole(userId: number, role: ShareRole): Observable<CalendarShares> {
    if (!this.shareState.given.some((g) => g.user_id === userId)) return throwError(() => ({ status: 404 }));
    this.shareState.given = this.shareState.given.map((g) => (g.user_id === userId ? { ...g, role } : g));
    return of(this.copyShares());
  }
  endShare(userId: number): Observable<void> {
    this.shareState.given = this.shareState.given.filter((g) => g.user_id !== userId);
    this.eventList = this.eventList.map((e) => (e.shared_with?.includes(userId) ? { ...e, shared_with: e.shared_with.filter((u) => u !== userId) } : e));
    return of(undefined);
  }
  leaveShare(ownerId: number): Observable<void> {
    this.shareState.received = this.shareState.received.filter((r) => r.user_id !== ownerId);
    this.eventList = this.eventList.filter((e) => e.shared_by !== ownerId);
    return of(undefined);
  }

  // ---------- Abgleich mit „Personen & Gruppen“ (Demo) ----------
  /** Kalender-Bereiche einer Person, so wie contacts/ sie im Backend liefert (core/contact_views._shared_by_person). */
  demoLinksFor(user: number, name: string): {
    shared: { kind: 'CALENDAR' | 'MY_CALENDAR'; id: number; title: string }[];
    canAdd: { kind: 'CALENDAR' | 'MY_CALENDAR'; id: number; title: string }[];
    invited: { kind: 'CALENDAR' | 'MY_CALENDAR'; id: number; title: string; invitation_id: number }[];
  } {
    const shared: ReturnType<DemoOrganisationApi['demoLinksFor']>['shared'] = [];
    const canAdd: ReturnType<DemoOrganisationApi['demoLinksFor']>['canAdd'] = [];
    const invited: ReturnType<DemoOrganisationApi['demoLinksFor']>['invited'] = [];
    for (const c of this.calendarList) {
      const area = { kind: 'CALENDAR' as const, id: c.id, title: c.name };
      const invite = c.pending?.find((p) => p.name === name);
      if (c.members.some((m) => m.user_id === user)) shared.push(area);
      else if (invite) invited.push({ ...area, invitation_id: invite.invitation_id });
      else if (c.is_owner) canAdd.push(area);
    }
    const mine = { kind: 'MY_CALENDAR' as const, id: this.shareState.owner_id, title: 'Dein Kalender' };
    const myInvite = this.shareState.pending.find((p) => p.name === name);
    if (this.shareState.given.some((g) => g.user_id === user)) shared.push(mine);
    else if (myInvite) invited.push({ ...mine, invitation_id: myInvite.invitation_id });
    else canAdd.push(mine);
    if (this.shareState.received.some((r) => r.user_id === user)) shared.push({ kind: 'MY_CALENDAR', id: user, title: `Kalender von ${name}` });
    return { shared, canAdd, invited };
  }
  /** Einladen aus „Personen & Gruppen“ (contactId wie dort: Max 1, Lena 2). */
  demoInviteArea(kind: 'CALENDAR' | 'MY_CALENDAR', areaId: number, contactId: number): void {
    const request = kind === 'CALENDAR' ? this.inviteToCalendar(areaId, contactId, 'VIEWER') : this.shareMyCalendar(areaId, contactId, 'VIEWER');
    request.subscribe({ error: () => undefined });
  }
  /** Für „Personen & Gruppen“: true, wenn die Einladung hier lag und angenommen wurde. */
  demoAcceptNow(invitationId: number): boolean {
    let ok = false;
    this.demoAccept(invitationId).subscribe({ next: () => (ok = true), error: () => undefined });
    return ok;
  }

  /** Nur Demo: eine offene Einladung so behandeln, als hätte die Person angenommen (es gibt hier niemanden, der es tut). */
  demoAccept(invitationId: number): Observable<void> {
    const ids: Record<string, number> = { Max: MAX, Lena: LENA };
    for (const calendar of this.calendarList) {
      const invite = calendar.pending?.find((p) => p.invitation_id === invitationId);
      if (invite) {
        calendar.pending = calendar.pending!.filter((p) => p !== invite);
        calendar.members = [...calendar.members, { user_id: ids[invite.name] ?? this.nextId++, name: invite.name, role: invite.role, is_self: false }];
        return of(undefined);
      }
    }
    const share = this.shareState.pending.find((p) => p.invitation_id === invitationId);
    if (!share) return throwError(() => ({ status: 404 }));
    this.shareState.pending = this.shareState.pending.filter((p) => p !== share);
    this.shareState.given = [...this.shareState.given, { user_id: ids[share.name] ?? this.nextId++, name: share.name, role: share.role }];
    return of(undefined);
  }

  // ---------- Anhänge (Demo: Dateien bleiben nur in diesem Browser-Tab) ----------
  private blobs = new Map<number, Blob>();
  uploadNoteFile(noteId: number, file: File): Observable<NoteAttachment> {
    const note = this.noteList.find((n) => n.id === noteId);
    if (!note) return throwError(() => ({ status: 404 }));
    if (!['image/jpeg', 'image/png', 'image/webp', 'application/pdf'].includes(file.type)) {
      return throwError(() => ({ status: 400, error: { file: ['An Notizen lassen sich Fotos (JPG, PNG, WebP) und PDF anhängen.'] } }));
    }
    if (file.size > 10 * 1024 * 1024) return throwError(() => ({ status: 400, error: { file: ['Die Datei ist größer als 10 MB.'] } }));
    if ((note.attachments?.length ?? 0) >= 10) return throwError(() => ({ status: 400, error: { file: ['An eine Notiz passen höchstens 10 Dateien.'] } }));
    const attachment: NoteAttachment = { id: this.nextId++, name: file.name, content_type: file.type, size: file.size };
    this.blobs.set(attachment.id, file);
    this.noteList = this.noteList.map((n) => (n.id === noteId ? { ...n, attachments: [...(n.attachments ?? []), attachment] } : n));
    return of(attachment);
  }
  fileBlob(id: number): Observable<Blob> {
    const blob = this.blobs.get(id);
    return blob ? of(blob) : throwError(() => ({ status: 404 }));
  }
  removeFile(id: number): Observable<void> {
    this.blobs.delete(id);
    this.noteList = this.noteList.map((n) => (n.attachments?.some((a) => a.id === id) ? { ...n, attachments: n.attachments.filter((a) => a.id !== id) } : n));
    return of(undefined);
  }
}
