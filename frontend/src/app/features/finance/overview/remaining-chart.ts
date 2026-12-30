import { ChangeDetectionStrategy, Component, computed, input, signal } from '@angular/core';
import { euros } from '../data/private-finance-api.service';
import { axis } from '../shared/finance-tabs';
import { MONTH_ABBR } from '../../../shared/ui/form/date-utils';
import { RemainingDay } from './remaining-days';

/**
 * „Im Budget übrig“ Tag für Tag (V3-Übersicht): je Tag drei Striche, voll = noch übrig, gestrichelt = voraussichtlich übrig
 * (Geplantes schon abgezogen), heute in Tinte. Abfahrbar wie die Ausgabenkurve: Maus, Finger, ← → Pos1 Ende
 * (role="slider"). Die Anzeige steht in einer eigenen Zeile über den Säulen und verdeckt deshalb nie eine.
 */
@Component({
  selector: 'app-finance-remaining',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ul class="key">
      @if (hasPast()) { <li><svg viewBox="0 0 14 12" aria-hidden="true"><path class="bar" d="M2 0V12M7 0V12M12 0V12" /></svg>Noch übrig</li> }
      @if (hasExpected()) { <li><svg viewBox="0 0 14 12" aria-hidden="true"><path class="bar bar--expected" d="M2 12V0M7 12V0M12 12V0" /></svg>Voraussichtlich übrig</li> }
    </ul>
    <div class="chart">
      <div class="axis" aria-hidden="true">
        @for (t of scale().ticks; track t) { <span [style.bottom.%]="(t / scale().top) * 100">{{ t.toLocaleString('de-DE') }}</span> }
      </div>
      <div class="plot" role="slider" tabindex="0" [attr.aria-label]="label()" aria-valuemin="1" [attr.aria-valuemax]="days().length"
        [attr.aria-valuenow]="active().day" [attr.aria-valuetext]="spoken()"
        (pointermove)="point($event)" (pointerdown)="point($event)" (pointerleave)="picked.set(null)" (blur)="picked.set(null)" (keydown)="key($event)">
        <p class="tip" aria-hidden="true" [style.--x]="center() + '%'"><b>{{ amount() }}</b><span>{{ when() }}</span></p>
        <div class="bars">
          @for (t of scale().ticks; track t) { <span class="grid" [style.bottom.%]="(t / scale().top) * 100"></span> }
          <svg [attr.viewBox]="'0 0 ' + days().length * 4 + ' 100'" preserveAspectRatio="none" aria-hidden="true">
            <path class="bar" [attr.d]="paths().left" />
            <path class="bar bar--expected" [attr.d]="paths().expected" />
            <path class="bar bar--active" [class.bar--expected]="active().expected" [attr.d]="paths().active" />
          </svg>
          <span class="guide" [style.left.%]="center()" [style.bottom.%]="height(active())"></span>
        </div>
      </div>
      <p class="days" aria-hidden="true">
        @for (d of marks(); track d.day) {
          <span [class.is-today]="d.today" [class.is-first]="d.day === 1" [class.is-last]="d.day === days().length" [style.left.%]="d.x">{{ d.text }}</span>
        }
      </p>
    </div>
  `,
  styles: `
    :host { display: block; min-width: 0; }
    .key { display: flex; flex-wrap: wrap; gap: var(--space-1) var(--space-5); margin: 0 0 var(--space-3); padding: 0; list-style: none; color: var(--text-secondary); font-size: var(--fs-secondary); }
    .key li { display: inline-flex; align-items: center; gap: var(--space-2); }
    .key svg { width: 14px; height: 12px; }
    .chart { display: grid; grid-template-columns: auto minmax(0, 1fr); column-gap: var(--space-3); }
    .plot { cursor: crosshair; touch-action: pan-y; border-radius: var(--radius-xs); }
    .plot:focus-visible { outline: var(--focus-ring); outline-offset: var(--space-1); }
    .tip {
      --half: 104px;
      position: relative; left: clamp(var(--half), var(--x), 100% - var(--half)); display: grid; width: max-content; max-width: calc(2 * var(--half));
      height: 56px; box-sizing: border-box; align-content: center; margin: 0; padding: 0 var(--space-3); transform: translateX(-50%);
      border-radius: var(--radius-md); background: var(--surface-pressed); font-size: var(--fs-meta); color: var(--text-secondary);
    }
    .tip > * { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .tip b { color: var(--text-primary); font-size: var(--fs-secondary); font-weight: var(--fw-semibold); }
    .bars { position: relative; height: 220px; }
    .bars svg { position: absolute; inset: 0; width: 100%; height: 100%; }
    .bar { fill: none; stroke: var(--area-fill); stroke-width: 2.5px; vector-effect: non-scaling-stroke; }
    .bar--expected { stroke-dasharray: 3 2; }
    .bar--active { stroke: var(--text-primary); }
    .grid { position: absolute; inset-inline: 0; height: var(--border-width); background: var(--border-subtle); }
    .guide { position: absolute; top: 0; width: var(--border-width); background: var(--border-strong); }
    .axis { position: relative; min-width: 5ch; height: 220px; margin-top: 56px; color: var(--text-secondary); font-size: var(--fs-meta); }
    .axis span { position: absolute; left: 0; transform: translateY(50%); }
    .days { position: relative; grid-column: 2; height: 20px; margin: var(--space-2) 0 0; color: var(--text-secondary); font-size: var(--fs-meta); }
    .days span { position: absolute; transform: translateX(-50%); white-space: nowrap; }
    .days .is-first { transform: none; }
    .days .is-last { transform: translateX(-100%); }
    .days .is-today { color: var(--text-primary); font-weight: var(--fw-semibold); }
    @media (max-width: 760px) {
      .chart { grid-template-columns: minmax(0, 1fr); }
      .axis { display: none; }
      .days { grid-column: 1; }
      .bars { height: 150px; }
      .plot .bar { stroke-width: 1.5px; }
    }
  `,
})
export class FinanceRemainingChart {
  readonly days = input.required<RemainingDay[]>();
  readonly month = input.required<string>();
  readonly label = input.required<string>();
  protected readonly picked = signal<number | null>(null);

  protected readonly hasPast = computed(() => this.days().some((d) => !d.expected));
  protected readonly hasExpected = computed(() => this.days().some((d) => d.expected));
  /** Heute; im künftigen Monat der 1., im vergangenen der letzte Tag. */
  private readonly start = computed(() => Math.max(0, this.days().filter((d) => !d.expected).length - 1));
  private readonly running = computed(() => this.hasPast() && this.hasExpected());
  protected readonly active = computed(() => this.days()[Math.min(this.picked() ?? this.start(), this.days().length - 1)]);
  protected readonly scale = computed(() => {
    const { top, ticks } = axis(Math.max(0, ...this.days().map((d) => d.left)));
    return { top, ticks: ticks.filter((t) => t > 0) };
  });
  protected readonly center = computed(() => ((this.active().day - 0.5) / this.days().length) * 100);
  protected readonly paths = computed(() => {
    const draw = (rows: RemainingDay[]) =>
      rows.filter((d) => d.left > 0).map((d) => [0.8, 2, 3.2].map((x) => `M${(d.day - 1) * 4 + x} 100V${(100 - this.height(d)).toFixed(2)}`).join('')).join('');
    const rest = this.days().filter((d) => d !== this.active());
    return { left: draw(rest.filter((d) => !d.expected)), expected: draw(rest.filter((d) => d.expected)), active: draw([this.active()]) };
  });
  protected readonly amount = computed(() => {
    const { left, expected } = this.active();
    return `${expected ? 'Voraussichtlich ' : ''}${euros(Math.abs(left).toFixed(2))} ${left < 0 ? 'drüber' : 'übrig'}`;
  });
  protected readonly when = computed(() => {
    const { day, note } = this.active();
    const date = this.running() && day === this.start() + 1 ? 'Heute' : this.date(day);
    return note ? `${date} · ${note}` : date;
  });
  protected readonly spoken = computed(() => `${this.when()}: ${this.amount()}`);
  /** Erster und letzter Tag, dazu heute; was sich überlagern würde, weicht heute. */
  protected readonly marks = computed(() => {
    const last = this.days().length;
    const today = this.running() ? this.start() + 1 : 0;
    return [...new Set([1, today, last])]
      .filter((d) => d > 0 && (d === today || !today || Math.abs(d - today) > 5))
      .map((day) => ({ day, today: day === today, text: day === today ? 'Heute' : this.date(day), x: day === 1 ? 0 : day === last ? 100 : ((day - 0.5) / last) * 100 }));
  });

  protected height(d: RemainingDay): number {
    return Math.max(0, (d.left / this.scale().top) * 100);
  }
  protected point(event: PointerEvent) {
    const box = (event.currentTarget as HTMLElement).getBoundingClientRect();
    const index = Math.floor(((event.clientX - box.left) / box.width) * this.days().length);
    this.picked.set(Math.max(0, Math.min(this.days().length - 1, index)));
  }
  protected key(event: KeyboardEvent) {
    const last = this.days().length - 1;
    const now = this.picked() ?? this.start();
    const next = { ArrowLeft: now - 1, ArrowDown: now - 1, ArrowRight: now + 1, ArrowUp: now + 1, Home: 0, End: last }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    this.picked.set(Math.max(0, Math.min(last, next)));
  }
  private date(day: number): string {
    return `${day}. ${MONTH_ABBR[Number(this.month().slice(5, 7)) - 1]}`;
  }
}
