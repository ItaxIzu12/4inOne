import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

const LINES = 14;
const STEPS = 48;

/**
 * Höhenlinien eines Sparziels (V3): die Linien leuchten von unten bis zum erreichten Anteil, der Rest bleibt matt. Zeigt
 * also denselben Wert wie Betrag und Balken daneben und ist deshalb für Bildschirmleser ausgeblendet. Die Form hängt nur
 * an der ID des Ziels, sie bleibt bei jedem Öffnen gleich.
 */
@Component({
  selector: 'app-goal-ridge',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { 'aria-hidden': 'true' },
  template: `
    <svg viewBox="0 0 480 160" preserveAspectRatio="none">
      @for (l of lines(); track $index) { <path [attr.d]="l.d" [class.is-reached]="l.reached" /> }
    </svg>
  `,
  styles: `
    :host { display: block; height: 128px; overflow: hidden; }
    svg { display: block; width: 100%; height: 100%; }
    path { fill: var(--ridge-bg, var(--surface-card)); stroke: var(--border-strong); stroke-width: 1px; vector-effect: non-scaling-stroke; }
    path.is-reached { stroke: var(--area-fill); stroke-width: 1.5px; }
  `,
})
export class GoalRidge {
  readonly seed = input.required<number>();
  readonly percent = input.required<number>();
  protected readonly lines = computed(() => {
    const reached = Math.round((this.percent() / 100) * LINES);
    let state = this.seed() * 7919 + 17;
    const random = () => (state = (state * 16807) % 2147483647) / 2147483647;
    return Array.from({ length: LINES }, (_, i) => {
      const base = 50 + (i / (LINES - 1)) * 106;
      const points = Array.from({ length: STEPS + 1 }, (_, s) => {
        const x = s / STEPS;
        const hill = Math.exp(-(((x - 0.5) / 0.24) ** 2)); // hoch in der Mitte, ruhig am Rand
        return `${(x * 480).toFixed(1)} ${(base - random() * (4 + hill * 42)).toFixed(1)}`;
      });
      return { d: `M-2 170L-2 ${base.toFixed(1)}L${points.join('L')}L482 170`, reached: LINES - i <= reached };
    });
  });
}
