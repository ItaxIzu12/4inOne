import { ChangeDetectionStrategy, Component, computed, signal, viewChild } from '@angular/core';
import { Brand } from '../../shared/ui/brand/brand';
import { StateBlock } from '../../shared/ui/data/state-block';
import { SegmentOption } from '../../shared/ui/data/segmented';
import { RowMenu } from '../../shared/ui/data/row-menu';
import { ConfirmDialog } from '../../shared/ui/confirm-dialog/confirm-dialog';
import { Modal } from '../../shared/ui/modal/modal';
import { ConnectedObject } from '../../shared/features/connections/connections-api.service';
import { todayIso, addDays } from '../../shared/ui/form/date-utils';
import { PlannerTaskRow } from '../organization/shared/ui/planner-task-row';
import { PlannerEvent } from '../organization/shared/ui/planner-event';
import { PlannerAgendaItem } from '../organization/shared/ui/planner-agenda-item';
import { PlannerPriority } from '../organization/shared/ui/planner-priority';
import { PlannerDateSelector } from '../organization/shared/ui/planner-date-selector';
import { PlannerProjectCard } from '../organization/shared/ui/planner-project-card';
import { PlannerNoteCard } from '../organization/shared/ui/planner-note-card';
import { PlannerProgress } from '../organization/shared/ui/planner-progress';
import { PlannerQuickCreate, QuickCreateSubmit } from '../organization/shared/ui/planner-quick-create';
import { PlannerFilterBar } from '../organization/shared/ui/planner-filter-bar';

type TaskView = 'open' | 'today' | 'done';

interface DemoTask {
  id: number;
  title: string;
  done: boolean;
  due: string;
  late?: boolean;
  priority: 'LOW' | 'MEDIUM' | 'HIGH';
  project?: string;
  today?: boolean;
  subtasks?: { total: number; done: number };
  links?: ConnectedObject[];
}

const TRIP: ConnectedObject = { type: 'TRIP', id: 1, title: 'Berlin Wochenende', subtitle: '', domain: 'reisen' };
const BUDGET: ConnectedObject = { type: 'BUDGET', id: 2, title: 'Umzugsbudget', subtitle: '', domain: 'finanzen' };
const CHORE: ConnectedObject = { type: 'HOUSEHOLD_TASK', id: 3, title: 'Keller ausräumen', subtitle: '', domain: 'haushalt' };

/**
 * Katalog der Planner-Bausteine (Phase 03; nur Entwicklung, Route `/designsystem/planner` fehlt im Produktions-Build).
 * Jeder Baustein in seinen Zuständen mit Daten der Demo-Besetzung (Sophie, Max, Lena, Jonas). Hell/dunkel über das
 * System-Theme. Dokumentation: docs/planner/03-design-system.md.
 */
@Component({
  selector: 'app-planner-catalog',
  standalone: true,
  imports: [Brand, StateBlock, RowMenu, ConfirmDialog, Modal, PlannerTaskRow, PlannerEvent, PlannerAgendaItem,
    PlannerPriority, PlannerDateSelector, PlannerProjectCard, PlannerNoteCard, PlannerProgress, PlannerQuickCreate, PlannerFilterBar],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { 'data-area': 'organization' },
  template: `
    <main id="main-content" class="catalog" tabindex="-1">
      <header class="catalog__head">
        <app-brand context="organization" />
        <h1>Planner · Bausteine</h1>
        <p>Calm Productivity – Planner-Bausteine auf dem globalen Lumiknot-System. Nur in der Entwicklung sichtbar.</p>
      </header>

      <section class="catalog__section" aria-labelledby="h-quick">
        <h2 id="h-quick" class="catalog__h">Schnell anlegen · <code>app-planner-quick-create</code></h2>
        <app-planner-quick-create #quick [busy]="quickBusy()" [error]="quickError()" (created)="create($event)" (details)="opened.set('Details: ' + ($event.title || 'leer'))" />
        <p class="catalog__note">Tipp: „fehler“ eingeben zeigt den Fehlerzustand.</p>
      </section>

      <section class="catalog__section" aria-labelledby="h-tasks">
        <h2 id="h-tasks" class="catalog__h">Aufgaben · <code>app-planner-filter-bar</code> · <code>app-planner-task-row</code> · <code>app-planner-priority</code></h2>
        <app-planner-filter-bar label="Aufgaben filtern" searchLabel="Aufgaben durchsuchen" placeholder="Aufgaben durchsuchen …" viewLabel="Ansicht"
          [views]="taskViews" defaultView="open" [chips]="taskChips" [(view)]="taskView" [(query)]="taskQuery" [(active)]="taskFilters" [results]="visibleTasks().length" />
        @if (visibleTasks().length) {
          <ul class="catalog__list" role="list">
            @for (t of visibleTasks(); track t.id) {
              <li>
                <app-planner-task-row [title]="t.title" [done]="t.done" [due]="t.due" [late]="!!t.late" [priority]="t.priority" [project]="t.project ?? ''"
                  [subtasks]="t.subtasks ?? null" [links]="t.links ?? []" [selected]="selectedTask() === t.id"
                  (toggle)="toggleTask(t.id)" (open)="selectedTask.set(t.id); opened.set('Aufgabe ' + t.title)" />
              </li>
            }
            <li><app-planner-task-row title="Kartons beschriften (Unteraufgabe)" [nested]="true" due="Sa., 13. Dez." /></li>
            <li><app-planner-task-row title="Wird gespeichert …" [busy]="true" priority="MEDIUM" /></li>
          </ul>
        } @else {
          <app-state-block kind="empty" title="Keine Aufgabe passt" text="Ändere die Suche oder setze den Filter zurück." />
        }
        <div class="catalog__row">
          <app-planner-priority level="HIGH" [label]="true" />
          <app-planner-priority level="MEDIUM" [label]="true" />
          <app-planner-priority level="LOW" [label]="true" />
        </div>
      </section>

      <div class="catalog__grid">
        <section class="catalog__section" aria-labelledby="h-day">
          <h2 id="h-day" class="catalog__h">Tag · <code>app-planner-date-selector</code> · <code>app-planner-agenda-item</code></h2>
          <app-planner-date-selector [(value)]="day" [marks]="marks" label="Tag wählen" idPrefix="cat-day-" />
          <ul class="catalog__list" role="list">
            <li><app-planner-agenda-item title="Geburtstag Emma" [allDay]="true" color="rose" meta="Familie" /></li>
            <li><app-planner-agenda-item title="Teammeeting" start="09:30" end="10:30" color="blue" meta="Büro, Raum 3.2" [past]="true" /></li>
            <li><app-planner-agenda-item title="Präsentation vorbereiten" kind="task" start="11:00" [done]="agendaDone()" (toggle)="agendaDone.set(!agendaDone())" meta="Beruf" /></li>
            <li><app-planner-agenda-item title="Zahnarzt" start="16:00" end="16:45" color="green" meta="Praxis Dr. Weber" [now]="true" /></li>
            <li><app-planner-agenda-item title="Lenas Umzug" start="17:00" end="20:00" color="violet" meta="Kalender von Lena" [readonly]="true" [links]="[trip]" /></li>
          </ul>
        </section>

        <section class="catalog__section" aria-labelledby="h-events">
          <h2 id="h-events" class="catalog__h">Termine · <code>app-planner-event</code></h2>
          <div class="catalog__events">
            <app-planner-event title="Teammeeting" time="09:30–10:30" location="Büro, Raum 3.2" color="blue" calendar="Arbeit" [recurring]="true" [past]="true" />
            <app-planner-event title="Zahnarzt" time="16:00–16:45" location="Praxis Dr. Weber" color="green" [now]="true" (open)="opened.set('Termin Zahnarzt')" />
            <app-planner-event title="Abendessen bei Oma" time="18:30–21:00" color="amber" calendar="Familie" [selected]="true" [links]="[chore]" />
            <app-planner-event title="Lenas Umzug" time="10:00–16:00" color="violet" calendar="Lena" [readonly]="true" [changed]="true" [links]="[trip, budget]" />
          </div>
          <h3 class="catalog__h">Monatszelle</h3>
          <div class="catalog__month">
            <app-planner-event variant="chip" title="Badminton" time="19:00" color="rose" />
            <app-planner-event variant="chip" title="Elternabend Grundschule" time="19:00" color="green" />
            <app-planner-event variant="chip" title="Geburtstag Emma" color="slate" />
          </div>
        </section>
      </div>

      <section class="catalog__section" aria-labelledby="h-projects">
        <h2 id="h-projects" class="catalog__h">Projekte & Ziele · <code>app-planner-project-card</code> · <code>app-planner-progress</code></h2>
        <div class="catalog__cards">
          <app-planner-project-card title="Umzug vorbereiten" description="Kartons, Ummelden, Übergabe der alten Wohnung." color="violet"
            [done]="2" [total]="5" target="29. Dez. 2026" next="Umzugswagen buchen" [links]="[budget, chore]" (open)="opened.set('Projekt Umzug')" />
          <app-planner-project-card title="Halbmarathon laufen" kind="GOAL" color="green" [done]="4" [total]="4" status="COMPLETED" target="8. März 2027" />
          <app-planner-project-card title="Steuererklärung 2025" color="amber" [done]="3" [total]="4" unit="Aufgaben" target="6. Dez. 2026" [late]="true" />
          <app-planner-project-card title="Spanisch A2" kind="GOAL" color="blue" status="PAUSED" description="Pausiert bis nach dem Umzug." [interactive]="false" />
        </div>
        <div class="catalog__row">
          <app-planner-progress variant="ring" [done]="3" [total]="8" label="Wochenziel Max" unit="Aufgaben" />
          <app-planner-progress variant="ring" [done]="5" [total]="5" label="Packliste Jonas" />
          <app-planner-progress [done]="0" [total]="0" label="Neues Projekt" />
        </div>
      </section>

      <section class="catalog__section" aria-labelledby="h-notes">
        <h2 id="h-notes" class="catalog__h">Notizen · <code>app-planner-note-card</code> · <code>app-link-hints compact</code></h2>
        <div class="catalog__cards">
          <app-planner-note-card title="Reiseideen" body="• Herbst: Wien oder Prag&#10;• Unterkunft mit Küche&#10;• Zugverbindungen vergleichen" [pinned]="true" updated="Vor 3 Std." [tags]="['reise']" [links]="[trip]" (open)="opened.set('Notiz Reiseideen')" />
          <app-planner-note-card body="Telefonnummer Hausverwaltung: 030 123456&#10;Sprechzeiten Mo–Do 9–12 Uhr" updated="5. Dez." [attachments]="2" />
          <app-planner-note-card title="Geschenkideen Max" body="Kopfhörer, Kletterkurs, Buch über Fotografie" [archived]="true" updated="12. Nov." />
        </div>
      </section>

      <div class="catalog__grid">
        <section class="catalog__section" aria-labelledby="h-states">
          <h2 id="h-states" class="catalog__h">Laden · Leer · Fehler · <code>app-state-block</code></h2>
          <app-state-block kind="loading" shape="list" [rows]="3" title="Aufgaben werden geladen …" />
          <app-state-block kind="loading" shape="cards" [rows]="2" title="Projekte werden geladen …" />
          <app-state-block kind="empty" title="Heute ist nichts geplant" text="Genieß den freien Tag – oder plane etwas für später." actionLabel="Termin hinzufügen" (action)="opened.set('Leerzustand-Aktion')" />
          <app-state-block kind="error" title="Termine konnten nicht geladen werden." text="Prüfe die Verbindung und versuche es noch einmal." (action)="opened.set('Erneut versuchen')" />
        </section>

        <section class="catalog__section" aria-labelledby="h-dialogs">
          <h2 id="h-dialogs" class="catalog__h">Rückfrage · Bottom Sheet · Zeilenmenü</h2>
          <div class="catalog__buttons">
            <button type="button" class="catalog__button catalog__button--soft" (click)="confirmOpen.set(true)">Aufgabe löschen</button>
            <button type="button" class="catalog__button" (click)="sheetOpen.set(true)">Tag ansehen</button>
            <app-row-menu label="Aktionen für Reiseideen" [items]="menuItems" (selected)="opened.set('Menü: ' + $event)" />
          </div>
        </section>
      </div>

      @if (opened()) {
        <p class="catalog__note" role="status">Geöffnet: {{ opened() }}</p>
      }

      <app-confirm-dialog [open]="confirmOpen()" title="Aufgabe löschen?" tone="danger" confirmLabel="Endgültig löschen"
        text="„Steuerunterlagen sortieren“ wird mit zwei Unteraufgaben gelöscht. Das lässt sich nicht rückgängig machen."
        (confirmed)="confirmOpen.set(false); opened.set('Gelöscht')" (closed)="confirmOpen.set(false)" />

      <app-modal [open]="sheetOpen()" labelledBy="cat-sheet-title" (closed)="sheetOpen.set(false)">
        <h2 id="cat-sheet-title" class="catalog__sheet-title">Mittwoch, 10. Dezember</h2>
        <ul class="catalog__list" role="list">
          <li><app-planner-agenda-item title="Teammeeting" start="09:30" end="10:30" color="blue" meta="Büro" /></li>
          <li><app-planner-agenda-item title="Abendessen bei Oma" start="18:30" end="21:00" color="amber" meta="Lindenstraße 4" /></li>
        </ul>
      </app-modal>
    </main>
  `,
  styles: `
    :host { display: block; background: var(--surface-app); color: var(--text-primary); min-height: 100vh; }
    .catalog { max-width: 1120px; margin: 0 auto; padding: var(--space-6) var(--content-padding-x) var(--space-9); display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--space-6); }
    .catalog__head h1 { margin: var(--space-4) 0 var(--space-1); font-family: var(--font-display); font-size: var(--fs-page); letter-spacing: -0.03em; }
    .catalog__head p, .catalog__note { margin: 0; color: var(--text-secondary); font-size: var(--fs-secondary); }
    .catalog__section { display: grid; gap: var(--space-3); min-width: 0; align-content: start; }
    .catalog__h { margin: 0; font-size: var(--fs-meta); font-weight: var(--fw-semibold); color: var(--text-secondary); }
    .catalog__grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 420px), 1fr)); gap: var(--space-6); }
    .catalog__list { display: grid; gap: 2px; margin: 0; padding: 0; list-style: none; }
    .catalog__row { display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-5); }
    .catalog__row app-planner-progress:last-child { flex: 1 1 200px; }
    .catalog__events { display: grid; gap: var(--space-2); }
    .catalog__month { display: grid; gap: 2px; max-width: 180px; padding: var(--space-2); border: var(--border-width) solid var(--border-subtle); border-radius: var(--radius-md); background: var(--surface-card); }
    .catalog__cards { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 260px), 1fr)); gap: var(--space-4); }
    .catalog__buttons { display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-3); }
    .catalog__button { min-height: var(--button-height); padding: 0 var(--space-4); border: var(--border-width) solid transparent; border-radius: var(--button-radius);
      background: var(--button-primary-bg); color: var(--button-primary-fg); font: inherit; font-weight: var(--fw-semibold); cursor: pointer; }
    .catalog__button--soft { background: var(--button-secondary-bg); color: var(--button-secondary-fg); border-color: var(--button-secondary-border); }
    .catalog__button:focus-visible { outline: var(--focus-ring); outline-offset: var(--focus-offset); }
    .catalog__sheet-title { margin: 0 0 var(--space-4); font-family: var(--font-display); font-size: var(--fs-section); }
  `,
})
export class PlannerCatalog {
  private readonly quick = viewChild.required<PlannerQuickCreate>('quick');
  readonly trip = TRIP;
  readonly budget = BUDGET;
  readonly chore = CHORE;
  readonly day = signal(todayIso());
  readonly marks: Record<string, number> = { [todayIso()]: 4, [addDays(todayIso(), 1)]: 1, [addDays(todayIso(), 3)]: 2 };
  readonly taskViews: SegmentOption<TaskView>[] = [
    { value: 'open', label: 'Offen' },
    { value: 'today', label: 'Heute' },
    { value: 'done', label: 'Erledigt' },
  ];
  readonly taskChips = [
    { key: 'high', label: 'Priorität hoch' },
    { key: 'linked', label: 'Mit Verknüpfung' },
  ];
  readonly menuItems = [
    { key: 'pin', label: 'Lösen', icon: 'star' as const },
    { key: 'archive', label: 'Archivieren', icon: 'archive' as const },
  ];

  readonly tasks = signal<DemoTask[]>([
    { id: 1, title: 'Präsentation vorbereiten', done: false, due: 'Heute, 11:00', priority: 'HIGH', project: 'Beruf', today: true, subtasks: { total: 3, done: 1 } },
    { id: 2, title: 'Steuerunterlagen sortieren', done: false, due: 'Sa., 6. Dez.', late: true, priority: 'MEDIUM', project: 'Finanzen', links: [BUDGET] },
    { id: 3, title: 'Bahn-Tickets ausdrucken', done: false, due: 'Do., 11. Dez.', priority: 'MEDIUM', links: [TRIP] },
    { id: 4, title: 'Geschenk für Max kaufen', done: false, due: 'Heute', priority: 'LOW', project: 'Familie', today: true },
    { id: 5, title: 'Handwerker anrufen', done: true, due: 'Gestern', priority: 'MEDIUM' },
  ]);
  readonly taskView = signal<TaskView>('open');
  readonly taskQuery = signal('');
  readonly taskFilters = signal<readonly string[]>([]);
  readonly selectedTask = signal<number | null>(null);
  readonly visibleTasks = computed(() => {
    const q = this.taskQuery().trim().toLowerCase();
    const f = this.taskFilters();
    return this.tasks()
      .filter((t) => (this.taskView() === 'done' ? t.done : !t.done && (this.taskView() !== 'today' || t.today)))
      .filter((t) => !q || t.title.toLowerCase().includes(q))
      .filter((t) => !f.includes('high') || t.priority === 'HIGH')
      .filter((t) => !f.includes('linked') || !!t.links?.length);
  });

  readonly agendaDone = signal(false);
  readonly quickBusy = signal(false);
  readonly quickError = signal('');
  readonly confirmOpen = signal(false);
  readonly sheetOpen = signal(false);
  readonly opened = signal('');

  toggleTask(id: number): void {
    this.tasks.update((list) => list.map((t) => (t.id === id ? { ...t, done: !t.done } : t)));
  }

  create(entry: QuickCreateSubmit): void {
    this.quickError.set('');
    if (entry.title.toLowerCase() === 'fehler') {
      this.quickError.set('Das hat nicht geklappt. Bitte versuche es noch einmal.');
      return;
    }
    if (entry.kind === 'task') {
      this.tasks.update((list) => [{ id: Date.now(), title: entry.title, done: false, due: '', priority: 'MEDIUM' as const }, ...list]);
    }
    this.opened.set(`${entry.kind === 'task' ? 'Aufgabe' : entry.kind === 'event' ? 'Termin' : 'Notiz'} „${entry.title}“ angelegt`);
    this.quick().done();
  }
}
