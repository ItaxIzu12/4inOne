import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { AppIcon } from '../../../../shared/ui/icons/app-icon';
import { DoneToggle } from '../../../../shared/ui/done-toggle/done-toggle';
import { LinkHints } from '../../../../shared/features/connections/link-hints';
import { ConnectedObject } from '../../../../shared/features/connections/connections-api.service';

/**
 * Eintrag im Tagesablauf (Planner Phase 03; Übersicht, Tagesblatt, Agenda): links die Zeit in fester Spalte, dann
 * Kalenderfarbe als Leiste, Titel und eine Zeile Metadaten. `kind="task"` setzt statt der Leiste einen Haken, der
 * eigenständig bedienbar ist (Aufgabe mit Uhrzeit im Ablauf). `now` markiert den laufenden Eintrag mit „Jetzt“.
 *
 * Zustände: normal · Hover · Fokus · läuft gerade · vergangen (gedämpft) · erledigt (nur Aufgabe) · nur lesbar.
 */
@Component({
  selector: 'app-planner-agenda-item',
  standalone: true,
  imports: [AppIcon, DoneToggle, LinkHints],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    class: 'planner-agenda-item',
    '[attr.data-color]': 'kind() === "event" ? color() : null',
    '[class.is-now]': 'now()',
    '[class.is-past]': 'past() && !now()',
    '[class.is-done]': 'done()',
  },
  template: `
    <span class="pa__time num">
      @if (allDay()) {
        <span class="pa__allday">Ganz&shy;tägig</span>
      } @else {
        <span>{{ start() }}</span>
        @if (end()) {
          <small><span class="sr-only">bis </span>{{ end() }}</small>
        }
      }
    </span>
    @if (kind() === 'task') {
      <app-done-toggle class="pa__check" [done]="done()" [label]="done() ? title() + ' wieder öffnen' : title() + ' erledigen'" (toggle)="toggle.emit()" />
    } @else {
      <span class="pa__bar" aria-hidden="true"></span>
    }
    <button type="button" class="pa__main" (click)="open.emit()">
      <span class="pa__title">
        @if (now()) {
          <span class="pa__now">Jetzt<span class="sr-only">:</span></span>
        }
        {{ title() }}
        @if (readonly()) {
          <app-icon class="pa__lock" name="lock" aria-hidden="true" /><span class="sr-only">, nur lesbar</span>
        }
      </span>
      @if (meta() || links()?.length) {
        <span class="pa__meta">
          @if (meta()) {
            <span>{{ meta() }}</span>
          }
          @if (links()?.length) {
            <app-link-hints [items]="links()" [compact]="true" />
          }
        </span>
      }
    </button>
  `,
  styles: `
    :host {
      position: relative; display: grid; grid-template-columns: 64px 24px minmax(0, 1fr); align-items: stretch; column-gap: var(--space-3);
      min-height: var(--planner-row-min-height); padding: var(--space-1) var(--space-2) var(--space-1) 0; border-radius: var(--radius-md);
      transition: background-color var(--motion-fast) var(--ease-standard);
    }
    :host(:hover) { background: var(--planner-row-hover); }
    .pa__time { display: flex; flex-direction: column; justify-content: center; align-items: flex-end; font-size: var(--fs-secondary); font-weight: var(--fw-semibold); color: var(--text-primary); }
    .pa__allday { max-width: 100%; text-align: right; font-size: var(--fs-caption); hyphens: manual; }
    .pa__time small { font-size: var(--fs-caption); font-weight: var(--fw-regular); color: var(--text-secondary); }
    .pa__bar { justify-self: center; width: 4px; margin: var(--space-2) 0; border-radius: var(--radius-xs); background: var(--cal); }
    .pa__check { align-self: center; justify-self: center; margin: 0 -10px; }
    .pa__main { display: flex; flex-direction: column; justify-content: center; gap: 2px; min-width: 0; padding: var(--space-2) 0; border: 0; background: none; color: inherit; font: inherit; text-align: left; cursor: pointer; }
    .pa__main::after { content: ''; position: absolute; inset: 0 0 0 calc(64px + 24px + 2 * var(--space-3)); border-radius: var(--radius-md); }
    .pa__main:focus-visible { outline: none; }
    .pa__main:focus-visible::after { outline: var(--focus-ring); outline-offset: -2px; }
    .pa__title { font-size: var(--planner-title-size); font-weight: var(--fw-medium); color: var(--text-primary); overflow-wrap: anywhere; }
    .pa__now { margin-right: var(--space-2); color: var(--planner-today-fg); font-size: var(--planner-meta-size); font-weight: var(--fw-semibold); }
    .pa__lock { width: 14px; height: 14px; margin-left: var(--space-1); vertical-align: -2px; color: var(--text-secondary); }
    .pa__meta { display: flex; flex-wrap: wrap; align-items: center; gap: 2px var(--space-3); font-size: var(--planner-meta-size); color: var(--text-secondary); }
    app-link-hints { position: relative; }
    :host(.is-now) { background: var(--planner-today-bg); }
    :host(.is-past) .pa__title, :host(.is-past) .pa__time { color: var(--text-secondary); }
    :host(.is-done) .pa__title { color: var(--text-secondary); text-decoration: line-through; }
    .sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
    @media (max-width: 480px) { :host { grid-template-columns: 52px 24px minmax(0, 1fr); column-gap: var(--space-2); } .pa__main::after { left: calc(52px + 24px + 2 * var(--space-2)); } }
    @media (prefers-reduced-motion: reduce) { :host { transition: none; } }
  `,
})
export class PlannerAgendaItem {
  readonly title = input.required<string>();
  readonly kind = input<'event' | 'task'>('event');
  /** „09:00“ */
  readonly start = input('');
  readonly end = input('');
  readonly allDay = input(false);
  readonly meta = input('');
  readonly color = input('slate');
  readonly now = input(false);
  readonly past = input(false);
  readonly done = input(false);
  readonly readonly = input(false);
  readonly links = input<readonly ConnectedObject[] | undefined>([]);
  readonly open = output<void>();
  readonly toggle = output<void>();
}
