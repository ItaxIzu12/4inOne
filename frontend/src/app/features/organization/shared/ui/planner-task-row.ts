import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { AppIcon } from '../../../../shared/ui/icons/app-icon';
import { DoneToggle } from '../../../../shared/ui/done-toggle/done-toggle';
import { LinkHints } from '../../../../shared/features/connections/link-hints';
import { ConnectedObject } from '../../../../shared/features/connections/connections-api.service';
import { PlannerPriority, PlannerPriorityLevel } from './planner-priority';

/**
 * Aufgabenzeile (Planner Phase 03). Aufbau nach DESIGN_SYSTEM › Listen-Zeile: Abhaken · Titel + Metadaten · rechts
 * Priorität/Unteraufgaben. Die ganze Fläche rechts vom Haken öffnet die Aufgabe (ein Knopf, mindestens 56 px hoch),
 * der Haken ist ein eigener Knopf (app-done-toggle, 44 px) – nie verschachtelt.
 *
 * Zustände: normal · Hover (Fläche) · Fokus (Ring am Knopf) · gewählt (`selected`, Lavendel) · erledigt
 * (durchgestrichen, gedämpft) · überfällig (`late`, Wort „Überfällig“ in Fehlerfarbe, nicht nur Farbe) · gesperrt
 * (`busy`, Haken inaktiv) · Unteraufgabe (`nested`, eingerückt, ohne Projekt).
 */
@Component({
  selector: 'app-planner-task-row',
  standalone: true,
  imports: [AppIcon, DoneToggle, LinkHints, PlannerPriority],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    class: 'planner-task-row',
    '[class.is-done]': 'done()',
    '[class.is-late]': 'late() && !done()',
    '[class.is-selected]': 'selected()',
    '[class.is-nested]': 'nested()',
    '[class.is-selectable]': 'selectable()',
  },
  template: `
    @if (selectable()) {
      <label class="ptr__select">
        <input type="checkbox" [checked]="selected()" (change)="selectedChange.emit($any($event.target).checked)" />
        <span class="sr-only">{{ title() }} auswählen</span>
      </label>
    }
    <app-done-toggle class="ptr__check" [done]="done()" [disabled]="busy()"
      [label]="done() ? title() + ' wieder öffnen' : title() + ' erledigen'" (toggle)="toggle.emit()" />
    <button type="button" class="ptr__main" [attr.aria-current]="selected() ? 'true' : null" (click)="open.emit()">
      <span class="ptr__title">{{ title() }}</span>
      @if (late() && !done() || due() || project() || links()?.length || extra().length || status()) {
        <span class="ptr__meta">
          @if (status()) {
            <span class="ptr__status">{{ status() }}</span>
          }
          @if (late() && !done()) {
            <span class="ptr__late"><app-icon name="clock" aria-hidden="true" />{{ lateText() }}</span>
          }
          @if (due()) {
            <span class="num">{{ due() }}</span>
          }
          @if (project() && !nested()) {
            <span class="ptr__project"><app-icon name="flag" aria-hidden="true" /><span class="sr-only">Projekt </span>{{ project() }}</span>
          }
          @for (part of extra(); track part) {
            <span>{{ part }}</span>
          }
          @if (links()?.length) {
            <app-link-hints [items]="links()" [compact]="true" />
          }
        </span>
      }
    </button>
    <span class="ptr__side">
      @if (subtasks(); as s) {
        @if (s.total) {
          <span class="ptr__subtasks num" [attr.aria-label]="s.done + ' von ' + s.total + ' Unteraufgaben erledigt'">
            <app-icon name="list" aria-hidden="true" />{{ s.done }}/{{ s.total }}
          </span>
        }
      }
      @if (priority(); as p) {
        <app-planner-priority [level]="p" [quiet]="true" />
      }
    </span>
    <span class="ptr__actions"><ng-content select="[ptrActions]" /></span>
  `,
  styles: `
    :host {
      position: relative; display: grid; grid-template-columns: 44px minmax(0, 1fr) auto auto; align-items: center;
      column-gap: var(--space-1); min-height: var(--planner-row-min-height); padding-right: var(--space-3);
      border-radius: var(--radius-md); transition: background-color var(--motion-fast) var(--ease-standard);
    }
    :host(:hover) { background: var(--planner-row-hover); }
    :host(.is-selected) { background: var(--planner-row-selected); }
    :host(.is-nested) { margin-left: var(--space-6); }
    :host(.is-selectable) { grid-template-columns: 44px minmax(0, 1fr) auto auto; }
    :host(.is-selectable) .ptr__check { display: none; }
    .ptr__select { display: grid; place-items: center; width: 44px; height: 44px; cursor: pointer; }
    .ptr__select input { appearance: auto; width: 18px; height: 18px; margin: 0; border-radius: var(--radius-xs); accent-color: var(--organization-accent); cursor: pointer; }
    .ptr__status { font-weight: var(--fw-semibold); color: var(--organization-accent); }
    .ptr__actions { position: relative; display: inline-flex; align-items: center; }
    .ptr__actions:empty { display: none; }
    .ptr__check { justify-self: center; }
    .ptr__main {
      display: flex; flex-direction: column; justify-content: center; gap: 2px; min-width: 0; min-height: var(--planner-row-min-height);
      padding: var(--space-2) 0; border: 0; background: none; color: inherit; font: inherit; text-align: left; cursor: pointer;
    }
    /* Die ganze Zeile reagiert, der Fokusring liegt um die Zeile, nicht um den Text */
    .ptr__main::after { content: ''; position: absolute; inset: 0 0 0 44px; border-radius: var(--radius-md); }
    :host(.is-selectable) .ptr__main::after { inset: 0 0 0 44px; }
    .ptr__main:focus-visible { outline: none; }
    .ptr__main:focus-visible::after { outline: var(--focus-ring); outline-offset: -2px; }
    .ptr__title { font-size: var(--planner-title-size); font-weight: var(--fw-medium); color: var(--text-primary); line-height: var(--lk-line-tight, 1.3); overflow-wrap: anywhere; }
    .ptr__meta { display: flex; flex-wrap: wrap; align-items: center; gap: 2px var(--space-3); font-size: var(--planner-meta-size); color: var(--text-secondary); }
    .ptr__meta app-icon { width: 14px; height: 14px; }
    .ptr__late { display: inline-flex; align-items: center; gap: var(--space-1); color: var(--error); font-weight: var(--fw-semibold); }
    .ptr__project { display: inline-flex; align-items: center; gap: var(--space-1); min-width: 0; overflow-wrap: anywhere; }
    .ptr__project app-icon { color: var(--organization-accent); }
    .ptr__side { position: relative; display: inline-flex; align-items: center; gap: var(--space-3); pointer-events: none; }
    .ptr__subtasks { display: inline-flex; align-items: center; gap: var(--space-1); font-size: var(--planner-meta-size); color: var(--text-secondary); }
    .ptr__subtasks app-icon { width: 14px; height: 14px; }
    app-link-hints { position: relative; }
    :host(.is-done) .ptr__title { color: var(--text-secondary); text-decoration: line-through; text-decoration-color: var(--border-strong); }
    :host(.is-done) .ptr__side { opacity: 0.6; }
    .sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
    @media (prefers-reduced-motion: reduce) { :host { transition: none; } }
  `,
})
export class PlannerTaskRow {
  readonly title = input.required<string>();
  readonly done = input(false);
  /** Fälligkeit als fertiger Text („Heute, 14:00“, „Fr., 12. Dez.“) – die Seite formatiert. */
  readonly due = input('');
  readonly late = input(false);
  /** Wortlaut bei `late` („Seit 2 Tagen überfällig“). */
  readonly lateText = input('Überfällig');
  readonly priority = input<PlannerPriorityLevel | null>(null);
  readonly project = input('');
  readonly subtasks = input<{ total: number; done: number } | null>(null);
  readonly links = input<readonly ConnectedObject[] | undefined>([]);
  readonly selected = input(false);
  readonly busy = input(false);
  readonly nested = input(false);
  /** Planner Phase 06: weitere Angaben in der zweiten Zeile (Liste, Schlagwörter, Zeit) und ein Status-Wort. */
  readonly extra = input<readonly string[]>([]);
  readonly status = input('');
  /** Mehrfachauswahl: Kästchen vor dem Haken; `selected` zeigt die Wahl. */
  readonly selectable = input(false);
  readonly toggle = output<void>();
  readonly open = output<void>();
  readonly selectedChange = output<boolean>();

  /** Für Tests und Seiten: hat die Zeile eine zweite Zeile? */
  readonly hasMeta = computed(
    () => (this.late() && !this.done()) || !!this.due() || !!this.project() || !!this.links()?.length || this.extra().length > 0 || !!this.status(),
  );
}
