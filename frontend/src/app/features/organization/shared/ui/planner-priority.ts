import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

export type PlannerPriorityLevel = 'LOW' | 'MEDIUM' | 'HIGH';

export const PRIORITY_LABEL: Record<PlannerPriorityLevel, string> = { LOW: 'Niedrig', MEDIUM: 'Mittel', HIGH: 'Hoch' };

/**
 * Prioritäts-Anzeige (Planner Phase 03): drei kleine Balken, gefüllt nach Stufe (1 · 2 · 3) – die Form trägt die
 * Bedeutung, nicht nur die Farbe. `label` zeigt das Wort daneben; ohne Wort steht es für Bildschirmleser im Text.
 * `quiet` blendet „Niedrig“ aus (Listen: nur was zählt, fällt auf).
 */
@Component({
  selector: 'app-planner-priority',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    class: 'planner-priority',
    '[attr.data-level]': 'level()',
    '[hidden]': 'hidden()',
  },
  template: `
    <span class="pp__bars" aria-hidden="true">
      @for (bar of bars; track bar) {
        <i [class.is-on]="bar <= filled()"></i>
      }
    </span>
    <span [class.sr-only]="!label()">{{ label() ? text() : 'Priorität ' + text() }}</span>
  `,
  styles: `
    :host { display: inline-flex; align-items: center; gap: var(--space-1); color: var(--pp-color); font-size: var(--planner-meta-size); font-weight: var(--fw-semibold); line-height: 1; }
    :host([hidden]) { display: none; }
    :host([data-level='HIGH']) { --pp-color: var(--planner-priority-high); }
    :host([data-level='MEDIUM']) { --pp-color: var(--planner-priority-medium); }
    :host([data-level='LOW']) { --pp-color: var(--planner-priority-low); }
    .pp__bars { display: inline-flex; align-items: flex-end; gap: 2px; height: 12px; }
    .pp__bars i { display: block; width: 3px; border-radius: var(--radius-xs); background: var(--border-strong); }
    .pp__bars i:nth-child(1) { height: 5px; }
    .pp__bars i:nth-child(2) { height: 8px; }
    .pp__bars i:nth-child(3) { height: 12px; }
    .pp__bars i.is-on { background: var(--pp-color); }
    .sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
    @media (forced-colors: active) { .pp__bars i.is-on { background: CanvasText; } }
  `,
})
export class PlannerPriority {
  readonly level = input.required<PlannerPriorityLevel>();
  /** Wort sichtbar neben den Balken. */
  readonly label = input(false);
  /** „Niedrig“ gar nicht zeigen. */
  readonly quiet = input(false);

  readonly bars = [1, 2, 3];
  readonly filled = computed(() => ({ LOW: 1, MEDIUM: 2, HIGH: 3 })[this.level()]);
  readonly text = computed(() => PRIORITY_LABEL[this.level()]);
  readonly hidden = computed(() => this.quiet() && this.level() === 'LOW');
}
