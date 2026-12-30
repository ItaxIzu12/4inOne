import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

/** FCS § 6.3: ganze Prozent, abgerundet — „100 %“ erst, wenn wirklich ausgeschöpft; über 100 % wird gezeigt, nicht gekappt. */
export function floorPercent(value: number, max: number): number {
  if (!(max > 0) || !Number.isFinite(value)) return 0;
  return Math.floor((value / max) * 100 + 1e-9);
}

/**
 * Fortschritt gegen ein Limit (Budget, Sparziel, Packliste): Balken in der Bereichsfarbe, optional ein heller
 * Abschnitt „geplant“ dahinter. Über dem Limit füllt sich der Balken in der Fehlerfarbe — die Bedeutung nennt
 * zusätzlich `valueText` (z. B. „120 € über dem Budget“), denn Farbe allein trägt nie Bedeutung.
 * Barrierefrei als `role="progressbar"` mit `aria-valuetext`.
 */
@Component({
  selector: 'app-progress-meter',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="meter__track" role="progressbar" [attr.aria-label]="label()" aria-valuemin="0" [attr.aria-valuemax]="100"
      [attr.aria-valuenow]="clampedPercent()" [attr.aria-valuetext]="valueText() || percent() + ' %'" [class.is-over]="over()" [class.is-warning]="tone() === 'warning'">
      <span class="meter__used" [style.width.%]="usedWidth()"></span>
      @if (plannedWidth() > 0) {
        <span class="meter__planned" [style.width.%]="plannedWidth()"></span>
      }
    </div>
    @if (showPercent()) {
      <span class="meter__percent num" aria-hidden="true">{{ percent() }} %</span>
    }
  `,
  styles: `
    :host { display: flex; align-items: center; gap: var(--space-3); min-width: 0; }
    .meter__track {
      position: relative; flex: 1; display: flex; height: var(--meter-height, 8px); overflow: hidden;
      border-radius: var(--radius-pill); background: var(--surface-pressed);
    }
    .meter__used { background: var(--area-fill, var(--brand-primary)); border-radius: inherit; transition: width var(--motion-base) var(--ease-standard); }
    .meter__planned {
      background: color-mix(in srgb, var(--area-fill, var(--brand-primary)) 38%, var(--surface-card));
      transition: width var(--motion-base) var(--ease-standard);
    }
    .is-warning { --area-fill: var(--warning); }
    .is-over .meter__used { background: var(--error); }
    .meter__percent { min-width: 3.5ch; text-align: right; font-size: var(--fs-secondary); font-weight: var(--fw-semibold); color: var(--text-secondary); }
  `,
})
export class ProgressMeter {
  readonly value = input.required<number>();
  readonly max = input.required<number>();
  /** Zusätzlich geplanter Anteil (z. B. geplante Zahlungen), heller hinter dem Verbrauchten. */
  readonly planned = input(0);
  readonly label = input.required<string>();
  readonly valueText = input('');
  readonly showPercent = input(true);
  /** `warning`: fast ausgeschöpft. Farbe allein genügt nicht – das Wort dazu steht beim Aufrufer. */
  readonly tone = input<'area' | 'warning'>('area');

  readonly percent = computed(() => floorPercent(this.value() + this.planned(), this.max()));
  readonly clampedPercent = computed(() => Math.min(100, this.percent()));
  readonly over = computed(() => this.max() > 0 && this.value() + this.planned() > this.max());
  readonly usedWidth = computed(() => (this.max() > 0 ? Math.min(100, (Math.max(0, this.value()) / this.max()) * 100) : 0));
  readonly plannedWidth = computed(() =>
    this.max() > 0 && !this.over() ? Math.min(100 - this.usedWidth(), (Math.max(0, this.planned()) / this.max()) * 100) : 0,
  );
}
