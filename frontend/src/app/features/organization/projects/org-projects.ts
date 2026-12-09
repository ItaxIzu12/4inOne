import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { StateBlock } from '../../../shared/ui/data/state-block';
import { SegmentOption } from '../../../shared/ui/data/segmented';
import { OrganisationApi, PlannerProject } from '../data/organization-api.service';
import { PlannerFilterBar } from '../shared/ui/planner-filter-bar';
import { PlannerProjectCard } from '../shared/ui/planner-project-card';
import { localDay } from '../shared/organization-logic';
import { MONTH_ABBR, parse } from '../../../shared/ui/form/date-utils';

type ProjectView = 'all' | 'PROJECT' | 'GOAL';

const VIEWS: SegmentOption<ProjectView>[] = [
  { value: 'all', label: 'Alle' },
  { value: 'PROJECT', label: 'Projekte' },
  { value: 'GOAL', label: 'Ziele' },
];

/** „12. Dez. 2026“ */
export function targetText(iso: string | null): string {
  const p = iso ? parse(iso) : null;
  return p ? `${p.day}. ${MONTH_ABBR[p.month0]} ${p.year}` : '';
}

/** Sucht in Titel und Beschreibung, filtert nach Art; Abgeschlossene/Abgebrochene stehen hinten. */
export function filterProjects(list: readonly PlannerProject[], view: ProjectView, query: string): PlannerProject[] {
  const q = query.trim().toLocaleLowerCase('de');
  const rank = (p: PlannerProject) => (p.status === 'ACTIVE' ? 0 : p.status === 'PAUSED' ? 1 : 2);
  return list
    .filter((p) => view === 'all' || p.kind === view)
    .filter((p) => !q || `${p.title} ${p.description}`.toLocaleLowerCase('de').includes(q))
    .sort((a, b) => rank(a) - rank(b) || a.position - b.position);
}

/**
 * Reiter „Projekte & Ziele“ (Planner Phase 03): nur die Grundlage – Liste der Projekte und Ziele mit Fortschritt aus
 * dem Server, Filter, Laden/Leer/Fehler. Anlegen, Detailansicht und Meilensteine folgen mit der Unterseite (Phase 04+);
 * bis dahin sind die Karten nicht anklickbar statt ins Leere zu führen.
 */
@Component({
  selector: 'app-org-projects',
  standalone: true,
  imports: [StateBlock, PlannerFilterBar, PlannerProjectCard],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="org-projects" aria-labelledby="org-projects-h">
      <h2 id="org-projects-h" class="sr-only">Projekte & Ziele</h2>
      @if (state() === 'loading') {
        <app-state-block kind="loading" shape="cards" [rows]="3" title="Projekte werden geladen …" />
      } @else if (state() === 'error') {
        <app-state-block kind="error" title="Projekte konnten nicht geladen werden." text="Prüfe die Verbindung und versuche es noch einmal." (action)="load()" />
      } @else if (!projects().length) {
        <app-state-block kind="empty" title="Noch keine Projekte oder Ziele"
          text="Hier siehst du bald, woran du arbeitest: Projekte mit Meilensteinen und Ziele mit Fortschritt." />
      } @else {
        <app-planner-filter-bar label="Projekte filtern" searchLabel="Projekte durchsuchen" placeholder="Projekte durchsuchen …"
          viewLabel="Art" [views]="views" defaultView="all" [(view)]="view" [(query)]="query" [results]="visible().length" />
        @if (visible().length) {
          <ul class="org-projects__grid" role="list">
            @for (p of visible(); track p.id) {
              <li>
                <app-planner-project-card [title]="p.title" [kind]="p.kind" [status]="p.status" [description]="p.description"
                  [color]="p.color" [done]="done(p)" [total]="total(p)" [unit]="p.progress.milestone_count ? 'Meilensteinen' : 'Aufgaben'"
                  [target]="target(p)" [late]="late(p)" [interactive]="false" />
              </li>
            }
          </ul>
        } @else {
          <app-state-block kind="empty" title="Nichts gefunden" text="Kein Projekt passt zu diesem Filter." />
        }
      }
    </section>
  `,
  styles: `
    :host { display: block; }
    .org-projects { display: grid; gap: var(--space-4); }
    .org-projects__grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 280px), 1fr)); gap: var(--space-4); margin: 0; padding: 0; list-style: none; }
    .sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
  `,
})
export class OrgProjects {
  private readonly api = inject(OrganisationApi);
  private readonly destroy = inject(DestroyRef);

  readonly views = VIEWS;
  readonly projects = signal<PlannerProject[]>([]);
  readonly state = signal<'loading' | 'ready' | 'error'>('loading');
  readonly view = signal<ProjectView>('all');
  readonly query = signal('');
  readonly visible = computed(() => filterProjects(this.projects(), this.view(), this.query()));
  private readonly today = localDay(new Date());

  constructor() {
    this.load();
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
  }

  done(p: PlannerProject): number {
    return p.progress.milestone_count ? p.progress.milestones_done : p.progress.tasks_done;
  }
  total(p: PlannerProject): number {
    return p.progress.milestone_count || p.progress.task_count;
  }
  target(p: PlannerProject): string {
    return targetText(p.target_date);
  }
  late(p: PlannerProject): boolean {
    return p.status === 'ACTIVE' && !!p.target_date && p.target_date < this.today;
  }
}
