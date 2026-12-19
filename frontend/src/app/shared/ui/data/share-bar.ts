import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { floorPercent } from './progress-meter';

export interface ShareSegment {
  readonly id: string | number;
  readonly label: string;
  readonly amount: number;
  /** Datenfarbe (Kategorie- oder Diagrammfarbe aus Daten/Tokens), z. B. `var(--chart-1)` oder die Kategoriefarbe. */
  readonly color: string;
}

interface ShareRow extends ShareSegment {
  readonly pct: number;
  readonly width: number;
}

/**
 * Anteile eines Ganzen als gestapelter 100-%-Balken mit beschrifteter Legende („Wofür geht mein Geld?“).
 * Bewusst kein Donut: bei mehr als fünf Kategorien sind Balken und Liste genauer und barrierearm. Der Balken ist
 * Zierde (`aria-hidden`); die Legende ist eine echte Liste mit Name, Betrag und Prozent — Farbe trägt nie allein.
 * Mehr als `maxSegments` Kategorien werden zu „Weitere“ zusammengefasst.
 */
@Component({
  selector: 'app-share-bar',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (rows().length) {
      <div class="share__bar" aria-hidden="true">
        @for (row of rows(); track row.id) {
          <span class="share__seg" [style.width.%]="row.width" [style.background]="row.color"></span>
        }
      </div>
      <ul class="share__legend" [attr.aria-label]="label()">
        @for (row of rows(); track row.id) {
          <li class="share__item">
            <span class="share__dot" [style.background]="row.color" aria-hidden="true"></span>
            <span class="share__name">{{ row.label }}</span>
            <span class="share__amount num">{{ format()(row.amount) }}</span>
            <span class="share__pct num">{{ row.pct }} %</span>
          </li>
        }
      </ul>
    } @else {
      <p class="share__empty">{{ emptyText() }}</p>
    }
  `,
  styles: `
    :host { display: block; min-width: 0; }
    .share__bar { display: flex; gap: 2px; height: 12px; overflow: hidden; border-radius: var(--radius-pill); background: var(--surface-pressed); }
    .share__seg { min-width: 4px; transition: width var(--motion-base) var(--ease-standard); }
    .share__legend { list-style: none; margin: var(--space-4) 0 0; padding: 0; display: grid; gap: var(--space-2); }
    .share__item {
      display: grid; grid-template-columns: 10px minmax(0, 1fr) auto 4.5ch; align-items: center; gap: var(--space-3);
      min-height: 32px; font-size: var(--fs-secondary);
    }
    .share__dot { width: 10px; height: 10px; border-radius: var(--radius-xs); }
    .share__name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--text-primary); }
    .share__amount { font-weight: var(--fw-semibold); color: var(--text-primary); }
    .share__pct { text-align: right; color: var(--text-secondary); }
    .share__empty { margin: 0; font-size: var(--fs-secondary); color: var(--text-secondary); }
  `,
})
export class ShareBar {
  readonly segments = input.required<readonly ShareSegment[]>();
  readonly label = input.required<string>();
  readonly maxSegments = input(6);
  readonly otherColor = input('var(--text-disabled)');
  readonly emptyText = input('Noch nichts erfasst.');
  readonly format = input<(value: number) => string>((value) =>
    value.toLocaleString('de-DE', { style: 'currency', currency: 'EUR' }),
  );

  readonly rows = computed<ShareRow[]>(() => {
    const sorted = this.segments().filter((s) => s.amount > 0).sort((a, b) => b.amount - a.amount);
    const max = Math.max(2, this.maxSegments());
    const shown: ShareSegment[] =
      sorted.length > max
        ? [...sorted.slice(0, max - 1), { id: '__other', label: 'Weitere', color: this.otherColor(),
            amount: sorted.slice(max - 1).reduce((sum, s) => sum + s.amount, 0) }]
        : sorted;
    const total = shown.reduce((sum, s) => sum + s.amount, 0);
    return shown.map((s) => ({ ...s, pct: floorPercent(s.amount, total), width: total > 0 ? (s.amount / total) * 100 : 0 }));
  });
}
