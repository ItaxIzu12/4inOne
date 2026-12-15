import { Component, DestroyRef, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { StateBlock } from '../../../shared/ui/data/state-block';
import { SearchField } from '../../../shared/ui/data/search-field';
import { AppDatePicker } from '../../../shared/ui/form/date-picker';
import { ModalForm } from '../../../shared/ui/form/modal-form';
import { AppIcon } from '../../../shared/ui/icons/app-icon';
import { Feedback } from '../../../shared/ui/save-feedback/save-feedback';
import { CALENDAR_COLORS } from '../shared/planner-colors';
import { CalendarColor, OrganisationApi, PersonalNote, PersonalTask, PlannerProject, ProjectKind } from '../data/organization-api.service';
import { localDay } from '../shared/organization-logic';
import { PROJECT_VIEWS, ProjectView, filterProjects, isLate, progressOf, projectSources, serverMessage, targetText, viewCounts } from '../shared/project-logic';
import { connectionHints } from '../../../shared/features/connections/link-hints';
import { PlannerProjectCard } from '../shared/ui/planner-project-card';
import type { TasksChanged } from '../shared/task-logic';
import { OrgProjectDetail, ProjectChange } from './org-project-detail';

export { filterProjects, targetText } from '../shared/project-logic';

/** Auftrag der Hülle: Projekt öffnen (Übersicht, Verknüpfung, Deep-Link) oder neu anlegen (Kopfknopf, Übersicht). */
export interface ProjectRequest {
  kind: 'open' | 'new';
  id?: number;
  projectKind?: ProjectKind;
  title?: string;
  stamp: number;
}

const VIEW_KEY = '4io-org-projekte-ansicht';
/** Zuletzt erledigter Auftrag: beim erneuten Öffnen des Reiters nicht noch einmal ausführen (der Baustein entsteht neu). */
let handledStamp = 0;

function storedView(): ProjectView {
  try {
    const v = localStorage.getItem(VIEW_KEY) as ProjectView | null;
    return v && PROJECT_VIEWS.some((x) => x.key === v) ? v : 'active';
  } catch {
    return 'active';
  }
}

/**
 * Reiter „Projekte & Ziele“ (Planner Phase 08, docs/planner/08-projects.md). Links die Ansichten (wie Aufgaben und
 * Notizen), rechts die Karten; ein Klick öffnet das Detail an derselben Stelle (Zurück führt zur Liste). Anlegen im
 * Dialog mit Art, Titel, Beschreibung, Zieldatum und Farbe. Fortschritt zählt der Server.
 */
@Component({
  selector: 'app-org-projects',
  standalone: true,
  imports: [AppIcon, AppDatePicker, ModalForm, OrgProjectDetail, PlannerProjectCard, SearchField, StateBlock],
  templateUrl: './org-projects.html',
  styleUrls: ['./org-projects.scss', '../shared/planner-nav.scss'],
})
export class OrgProjects {
  private readonly api = inject(OrganisationApi);
  private readonly destroy = inject(DestroyRef);

  readonly tasks = input<PersonalTask[]>([]);
  readonly notes = input<PersonalNote[]>([]);
  readonly busy = input(false);
  readonly request = input<ProjectRequest | null>(null);

  readonly openTask = output<PersonalTask>();
  readonly toggleTask = output<PersonalTask>();
  readonly tasksChanged = output<TasksChanged>();
  readonly openNote = output<PersonalNote>();
  readonly newNote = output<number>();
  readonly feedback = output<Feedback>();
  /** Detail offen? Die Hülle blendet dann den Hauptknopf „Projekt anlegen“ aus. */
  readonly detailOpen = output<boolean>();

  protected readonly views = PROJECT_VIEWS;
  protected readonly colors = CALENDAR_COLORS;
  readonly projects = signal<PlannerProject[]>([]);
  readonly archived = signal<PlannerProject[] | null>(null);
  readonly state = signal<'loading' | 'ready' | 'error'>('loading');
  readonly view = signal<ProjectView>(storedView());
  readonly query = signal('');
  readonly selectedId = signal<number | null>(null);
  private readonly today = localDay(new Date());

  readonly counts = computed(() => viewCounts(this.projects()));
  readonly visible = computed(() =>
    this.view() === 'archive' ? filterProjects(this.archived() ?? [], 'all', this.query()) : filterProjects(this.projects(), this.view(), this.query()),
  );
  /** Planner Phase 09: verknüpfte Reise/Sparziel je Karte – ein Abruf für die ganze Liste, neu nach dem Detail. */
  private readonly linkRound = signal(0);
  protected readonly links = connectionHints('PROJECT', () => (this.selectedId() === null ? this.visible().map((p) => p.id) : []), () => this.linkRound());
  protected sources(id: number) {
    return projectSources(this.links()[id]);
  }
  readonly selected = computed(() => {
    const id = this.selectedId();
    return id === null ? null : (this.projects().find((p) => p.id === id) ?? this.archived()?.find((p) => p.id === id) ?? null);
  });

  // Anlegen
  protected readonly creating = signal(false);
  protected readonly createKind = signal<ProjectKind>('PROJECT');
  protected readonly createTitle = signal('');
  protected readonly createDesc = signal('');
  protected readonly createTarget = signal('');
  protected readonly createColor = signal<CalendarColor>('violet');
  protected readonly createPlanned = signal(false);
  protected readonly createError = signal('');
  protected readonly createTitleError = signal('');
  protected readonly createBusy = signal(false);

  constructor() {
    this.load();
    effect(() => this.detailOpen.emit(this.selected() !== null));
    effect(() => {
      const r = this.request();
      if (!r || r.stamp <= handledStamp) return;
      handledStamp = r.stamp;
      untracked(() => {
        if (r.kind === 'new') this.startCreate(r.projectKind ?? 'PROJECT', r.title ?? '');
        else if (r.id) this.openById(r.id);
      });
    });
  }

  load(): void {
    this.state.set('loading');
    this.api.projects().pipe(takeUntilDestroyed(this.destroy)).subscribe({
      next: (list) => {
        this.projects.set(list);
        this.state.set('ready');
      },
      error: () => this.state.set('error'),
    });
    if (this.view() === 'archive') this.loadArchive();
  }
  private loadArchive(): void {
    this.api.archivedProjects().pipe(takeUntilDestroyed(this.destroy)).subscribe({
      next: (list) => this.archived.set(list),
      error: () => {
        this.archived.set([]);
        this.feedback.emit('Das Archiv konnte nicht geladen werden.');
      },
    });
  }

  protected setView(view: ProjectView): void {
    this.view.set(view);
    this.selectedId.set(null);
    try {
      localStorage.setItem(VIEW_KEY, view);
    } catch {
      /* privates Fenster: Ansicht nur für diesen Besuch */
    }
    if (view === 'archive' && this.archived() === null) this.loadArchive();
  }
  protected viewCount(key: ProjectView): number | null {
    return key === 'archive' ? (this.archived()?.length ?? null) : this.counts()[key];
  }

  // ------------------------------------------------------------------ Öffnen

  protected open(p: PlannerProject): void {
    this.selectedId.set(p.id);
    this.scrollTop();
  }
  private openById(id: number): void {
    if (this.projects().some((p) => p.id === id)) return this.open(this.projects().find((p) => p.id === id)!);
    this.api.project(id).pipe(takeUntilDestroyed(this.destroy)).subscribe({
      next: (p) => {
        if (p.archived_at) this.archived.update((list) => [...(list ?? []).filter((x) => x.id !== p.id), p]);
        else this.projects.update((list) => [...list.filter((x) => x.id !== p.id), p]);
        this.open(p);
      },
      error: () => this.feedback.emit('Dieses Projekt gibt es nicht mehr.'),
    });
  }
  protected close(): void {
    const id = this.selectedId();
    this.selectedId.set(null);
    this.linkRound.update((n) => n + 1); // im Detail können Verknüpfungen geändert worden sein
    // Fokus zurück auf die Karte, von der man kam
    setTimeout(() => document.querySelector<HTMLElement>(`[data-project="${id}"] .ppc__open`)?.focus());
  }
  private scrollTop(): void {
    setTimeout(() => {
      document.querySelector('app-org-project-detail .pd')?.scrollIntoView({ block: 'nearest', behavior: 'instant' as ScrollBehavior });
      document.getElementById('pd-title')?.focus({ preventScroll: true });
    });
  }

  protected detailChanged(change: ProjectChange): void {
    if (change.removed) {
      // Gelöschtes Ziel: zugeordnete Projekte bleiben, nur ohne Ziel (Server: SET_NULL)
      this.projects.update((list) => list.filter((p) => p.id !== change.removed).map((p) => (p.goal_id === change.removed ? { ...p, goal_id: null, goal_title: null } : p)));
      this.archived.update((list) => list?.filter((p) => p.id !== change.removed) ?? null);
      return;
    }
    const p = change.project;
    if (!p) return;
    if (p.archived_at) {
      this.projects.update((list) => list.filter((x) => x.id !== p.id));
      this.archived.update((list) => (list ? [...list.filter((x) => x.id !== p.id), p] : list));
    } else {
      this.archived.update((list) => list?.filter((x) => x.id !== p.id) ?? null);
      this.projects.update((list) => (list.some((x) => x.id === p.id) ? list.map((x) => (x.id === p.id ? p : x)) : [...list, p]));
    }
  }

  // ------------------------------------------------------------------ Rückgängig (lebt hier, nicht im Detail)

  protected onArchived(p: PlannerProject): void {
    this.detailChanged({ project: p });
    this.close();
    this.feedback.emit({
      message: `„${p.title}“ archiviert.`,
      actionLabel: 'Rückgängig',
      action: () => this.api.restoreProject(p.id).subscribe({
        next: (restored) => this.detailChanged({ project: restored }),
        error: () => this.feedback.emit('Das Wiederherstellen hat nicht geklappt.'),
      }),
    });
  }
  protected onCompleted(e: { project: PlannerProject; previous: PlannerProject['status']; open: number }): void {
    const { project: p, previous, open } = e;
    this.feedback.emit({
      message: `„${p.title}“ abgeschlossen${open ? ` – ${open} Meilenstein${open === 1 ? '' : 'e'} noch offen` : ''}.`,
      actionLabel: 'Rückgängig',
      action: () => {
        const current = this.projects().find((x) => x.id === p.id) ?? p;
        this.api.updateProject(p.id, { status: previous, version: current.version }).subscribe({
          next: (saved) => this.detailChanged({ project: saved }),
          error: (err) => this.feedback.emit(serverMessage(err, 'Das Rückgängigmachen hat nicht geklappt.')),
        });
      },
    });
  }
  protected onUnassigned(e: { task: PersonalTask; projectId: number }): void {
    const title = this.projects().find((x) => x.id === e.projectId)?.title ?? '';
    this.feedback.emit({
      message: `„${e.task.title}“ aus „${title}“ genommen.`,
      actionLabel: 'Rückgängig',
      action: () => this.api.saveTask({ project_id: e.projectId }, e.task.id).subscribe({
        next: (saved) => {
          this.tasksChanged.emit({ tasks: [saved], deleted: [] });
          this.api.project(e.projectId).subscribe({ next: (fresh) => this.detailChanged({ project: fresh }), error: () => undefined });
        },
        error: () => this.feedback.emit('Das Rückgängigmachen hat nicht geklappt.'),
      }),
    });
  }

  // ------------------------------------------------------------------ Karten

  protected progress = progressOf;
  protected target(p: PlannerProject): string {
    return targetText(p.target_date);
  }
  protected late(p: PlannerProject): boolean {
    return isLate(p, this.today);
  }
  protected next(p: PlannerProject): string {
    const m = p.next_milestone;
    return m ? `${m.title}${m.due_date ? ` · ${targetText(m.due_date)}` : ''}` : '';
  }

  // ------------------------------------------------------------------ Anlegen

  startCreate(kind: ProjectKind = 'PROJECT', title = ''): void {
    this.createKind.set(kind);
    this.createTitle.set(title);
    this.createDesc.set('');
    this.createTarget.set('');
    this.createPlanned.set(false);
    this.createColor.set(kind === 'GOAL' ? 'green' : 'violet');
    this.createError.set('');
    this.createTitleError.set('');
    this.creating.set(true);
    setTimeout(() => document.getElementById('pc-title')?.focus());
  }
  protected create(): void {
    const title = this.createTitle().trim();
    if (!title) {
      this.createTitleError.set('Bitte gib einen Titel ein.');
      document.getElementById('pc-title')?.focus();
      return;
    }
    if (this.createBusy()) return;
    this.createBusy.set(true);
    this.createError.set('');
    this.api
      .createProject({
        kind: this.createKind(), title, description: this.createDesc().trim(), target_date: this.createTarget() || null, color: this.createColor(),
        status: this.createPlanned() ? 'PLANNED' : 'ACTIVE',
      })
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: (created) => {
          this.createBusy.set(false);
          this.creating.set(false);
          this.projects.update((list) => [...list, created]);
          if (created.status === 'PLANNED' && (this.view() === 'active' || this.view() === 'done' || this.view() === 'archive')) this.setView('planned');
          else if (this.view() === 'archive' || this.view() === 'done' || this.view() === 'planned') this.setView('active');
          this.feedback.emit(`${created.kind === 'GOAL' ? 'Ziel' : 'Projekt'} „${created.title}“ angelegt.`);
          this.open(created);
        },
        error: (err) => {
          this.createBusy.set(false);
          this.createError.set(serverMessage(err, 'Das hat nicht geklappt. Bitte versuch es noch einmal.'));
        },
      });
  }
}
