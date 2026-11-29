import { ChangeDetectionStrategy, Component, input } from '@angular/core';

export type MetricSize = 'hero' | 'default' | 'compact';
export type MetricTone = 'default' | 'area' | 'negative';

/**
 * Kennzahl: Beschriftung, eine große Zahl, eine ruhige Zeile darunter (docs/DESIGN_SYSTEM.md › Daten-Bausteine).
 *
 * - Eine `hero`-Zahl je Ansicht (SECTION_IDENTITY: „eine große Zahl pro Ansicht“), sonst `default`/`compact`.
 * - Beträge kommen fertig formatiert (`value`), tabellarische Ziffern sorgen für ruhige Spalten.
 * - `tone` färbt nur die Zahl; die Bedeutung steht immer zusätzlich im Text (`caption`), nie nur in der Farbe.
 */
@Component({
  selector: 'app-metric',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'metric', '[class.metric--hero]': "size() === 'hero'", '[class.metric--compact]': "size() === 'compact'" },
  template: `
    <span class="metric__label" [id]="labelId()">{{ label() }}</span>
    <strong class="metric__value num" [class.is-area]="tone() === 'area'" [class.is-negative]="tone() === 'negative'"
      [attr.aria-describedby]="labelId()">{{ value() }}</strong>
    @if (caption()) {
      <span class="metric__caption">{{ caption() }}</span>
    }
    <ng-content />
  `,
  styles: `
    :host { display: flex; flex-direction: column; gap: var(--space-1); min-width: 0; }
    .metric__label { font-size: var(--fs-secondary); font-weight: var(--fw-semibold); color: var(--text-secondary); }
    .metric__value {
      font-family: var(--font-display); font-weight: var(--fw-bold); font-size: var(--fs-metric);
      line-height: var(--lk-line-tight); letter-spacing: -0.02em; color: var(--text-primary);
      font-variant-numeric: var(--font-numeric-tabular); overflow-wrap: anywhere;
    }
    :host(.metric--hero) .metric__value { font-size: clamp(2.25rem, 1.6rem + 2.4vw, 2.75rem); letter-spacing: -0.03em; }
    :host(.metric--compact) .metric__value { font-size: var(--fs-subsection); }
    .metric__value.is-area { color: var(--area-accent, var(--text-primary)); }
    .metric__value.is-negative { color: var(--error); }
    .metric__caption { font-size: var(--fs-secondary); color: var(--text-secondary); line-height: var(--lk-line-normal); }
  `,
})
export class Metric {
  private static next = 0;
  readonly label = input.required<string>();
  readonly value = input.required<string>();
  readonly caption = input('');
  readonly size = input<MetricSize>('default');
  readonly tone = input<MetricTone>('default');
  readonly labelId = input(`metric-label-${++Metric.next}`);
}
