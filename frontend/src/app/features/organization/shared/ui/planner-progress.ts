import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

/** Abgerundete Prozent (wie app-progress-meter): 99,6 % sind noch nicht fertig. */
export function plannerPercent(done: number, total: number): number {
  if (!total || total < 0) return 0;
  return Math.max(0, Math.min(100, Math.floor((done / total) * 100)));
}

/** Eigene Anzeige statt „erledigt/gesamt“ (Planner Phase 08, Ausbau): Gewicht, Messwert, Schätzung. `percent = null`
 *  heißt „nicht messbar“ – leerer Balken ohne Wert, nie eine erfundene Zahl. */
export interface ProgressMeasure {
  percent: number | null;
  short: string;
  spoken: string;
}

/**
 * Fortschritt eines Projekts, Ziels oder einer Aufgabe mit Unteraufgaben (Planner Phase 03). `bar` für Karten und
 * Listen, `ring` für enge Stellen (Kopfkarte, Zeile). Zählt erledigt/gesamt – kein Limit wie app-progress-meter
 * (Budget). `role="progressbar"` mit Text „3 von 5 erledigt“; ohne Gesamtzahl „Noch nichts geplant“.
 * Füllung = --planner-progress-fill (Accent, nur Grafik); Zahlen stehen immer als Text daneben.
 */
@Component({
  selector: 'app-planner-progress',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'planner-progress', '[attr.data-variant]': 'variant()', '[class.is-complete]': 'complete()' },
  template: `
    <div class="pg" role="progressbar" [attr.aria-label]="label()" aria-valuemin="0" aria-valuemax="100"
      [attr.aria-valuenow]="measured() ? percent() : null" [attr.aria-valuetext]="valueText()">
      @if (variant() === 'ring') {
        <svg class="pg__ring" viewBox="0 0 36 36" aria-hidden="true" focusable="false">
          <circle class="pg__track" cx="18" cy="18" r="15.5" />
          <circle class="pg__fill" cx="18" cy="18" r="15.5" pathLength="100" [attr.stroke-dasharray]="percent() + ' 100'" />
        </svg>
        <span class="pg__ring-text num" aria-hidden="true">{{ percent() }}<small>%</small></span>
      } @else {
        <span class="pg__track-bar" aria-hidden="true"><span class="pg__fill-bar" [style.width.%]="percent()"></span></span>
      }
    </div>
    @if (showText()) {
      <span class="pg__text num" aria-hidden="true">{{ shortText() }}</span>
    }
  `,
  styles: `
    :host { display: flex; align-items: center; gap: var(--space-2); min-width: 0; }
    .pg { flex: 1 1 auto; min-width: 0; }
    .pg__track-bar { display: block; height: 6px; border-radius: var(--radius-xs); background: var(--planner-progress-track); overflow: hidden; }
    .pg__fill-bar { display: block; height: 100%; border-radius: inherit; background: var(--planner-progress-fill); transition: width var(--motion-base) var(--ease-standard); }
    :host([data-variant='ring']) .pg { position: relative; flex: 0 0 auto; width: 44px; height: 44px; }
    .pg__ring { width: 100%; height: 100%; transform: rotate(-90deg); }
    .pg__track, .pg__fill { fill: none; stroke-width: 3.5; }
    .pg__track { stroke: var(--planner-progress-track); }
    .pg__fill { stroke: var(--planner-progress-fill); stroke-linecap: round; transition: stroke-dasharray var(--motion-base) var(--ease-standard); }
    .pg__ring-text { position: absolute; inset: 0; display: grid; place-items: center; font-size: var(--fs-caption); font-weight: var(--fw-semibold); color: var(--text-primary); }
    .pg__ring-text small { font-size: 9px; margin-left: 1px; }
    .pg__text { flex: 0 0 auto; font-size: var(--planner-meta-size); color: var(--text-secondary); white-space: nowrap; }
    :host(.is-complete) .pg__text { color: var(--success); font-weight: var(--fw-semibold); }
    @media (prefers-reduced-motion: reduce) { .pg__fill-bar, .pg__fill { transition: none; } }
    @media (forced-colors: active) { .pg__fill-bar { background: Highlight; } .pg__fill { stroke: Highlight; } }
  `,
})
export class PlannerProgress {
  readonly done = input.required<number>();
  readonly total = input.required<number>();
  /** Wofür der Fortschritt steht, z. B. „Fortschritt Umzug“. */
  readonly label = input.required<string>();
  readonly variant = input<'bar' | 'ring'>('bar');
  /** „3/5“ sichtbar neben dem Balken (beim Ring steht die Prozentzahl im Ring). */
  readonly showText = input(true);
  /** Einheit im Bildschirmleser-Text, z. B. „Meilensteinen“ → „3 von 5 Meilensteinen erledigt“. */
  readonly unit = input('');
  /** Statt done/total: fertige Prozentzahl mit eigenem Text (gewichtete Meilensteine, Messwert, selbst eingeschätzt). */
  readonly measure = input<ProgressMeasure | null>(null);

  readonly measured = computed(() => {
    const m = this.measure();
    return m ? m.percent !== null : this.total() > 0;
  });
  readonly percent = computed(() => {
    const m = this.measure();
    return m ? Math.max(0, Math.min(100, m.percent ?? 0)) : plannerPercent(this.done(), this.total());
  });
  readonly complete = computed(() => {
    const m = this.measure();
    return m ? m.percent === 100 : this.total() > 0 && this.done() >= this.total();
  });
  readonly shortText = computed(() => this.measure()?.short ?? (this.total() ? `${this.done()}/${this.total()}` : '–'));
  readonly valueText = computed(() => {
    const m = this.measure();
    if (m) return m.spoken;
    if (!this.total()) return 'Noch nichts geplant';
    const unit = this.unit() ? ` ${this.unit()}` : '';
    return `${this.done()} von ${this.total()}${unit} erledigt, ${this.percent()} Prozent`;
  });
}
