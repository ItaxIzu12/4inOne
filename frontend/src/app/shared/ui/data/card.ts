import { ChangeDetectionStrategy, Component, input } from '@angular/core';

/**
 * Karte (DESIGN.md › Karten): Radius 16, Rand `--card-border`, kein Schatten, Innenabstand 20/22 px (Handy 16).
 * Kopf mit Überschrift (h2 18 px oder h3 16 px), optionaler Unterzeile und Aktion rechts (`[cardAction]`).
 * Keine Karten in Karten: Innen gliedern Linien und Abstand.
 */
@Component({
  selector: 'app-card',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[attr.aria-labelledby]': "heading() ? headingId() : null", '[attr.role]': "heading() ? 'region' : null" },
  template: `
    @if (heading()) {
      <header class="card__head">
        <div class="card__titles">
          @if (level() === 3) {
            <h3 class="card__title" [id]="headingId()">{{ heading() }}</h3>
          } @else {
            <h2 class="card__title" [id]="headingId()">{{ heading() }}</h2>
          }
          @if (subtitle()) {
            <p class="card__subtitle">{{ subtitle() }}</p>
          }
        </div>
        <ng-content select="[cardAction]" />
      </header>
    }
    <ng-content />
  `,
  styles: `
    :host {
      display: block; min-width: 0; background: var(--card-bg); border: var(--border-width) solid var(--card-border);
      border-radius: var(--card-radius); padding: var(--space-5); box-shadow: var(--card-shadow); color: var(--text-primary);
    }
    @media (max-width: 760px) { :host { padding: var(--space-4); } }
    .card__head { display: flex; align-items: flex-start; justify-content: space-between; gap: var(--space-3); margin-bottom: var(--space-4); }
    .card__titles { min-width: 0; }
    .card__title { margin: 0; font-family: var(--font-display); font-weight: var(--fw-bold); font-size: var(--fs-subsection); line-height: var(--lk-line-snug); }
    h3.card__title { font-size: var(--fs-card-heading); }
    .card__subtitle { margin: var(--space-1) 0 0; font-size: var(--fs-secondary); color: var(--text-secondary); }
  `,
})
export class Card {
  private static next = 0;
  readonly heading = input('');
  readonly subtitle = input('');
  readonly level = input<2 | 3>(2);
  readonly headingId = input(`card-heading-${++Card.next}`);
}
