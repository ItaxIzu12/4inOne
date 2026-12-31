import { ChangeDetectionStrategy, Component, computed, input, signal } from '@angular/core';
import { euros } from '../data/private-finance-api.service';
import { axis } from '../shared/finance-tabs';
import { MONTH_ABBR } from '../../../shared/ui/form/date-utils';
import { RemainingDay } from './remaining-days';

/**
 * „Im Budget übrig“ Tag für Tag (V3-Übersicht): je Tag eine Säule, gefüllt = bisher übrig, hell mit Rand = voraussichtlich
 * übrig (Geplantes schon abgezogen), heute in Tinte. Abfahrbar wie die Ausgabenkurve: Maus, Finger, ← → Pos1 Ende
 * (role="slider"). Der Wert eines gewählten Tages steht an der Stelle der Legende: Er verdeckt keine Säule, nichts springt,
 * und in Ruhe steht der heutige Betrag nur einmal in der Karte (große Zahl).
 */
@Component({
  selector: 'app-finance-remaining',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="head">
      <ul class="key" [class.is-away]="picked() !== null">
        @if (hasPast()) { <li><i class="bar"></i>Bisher übrig</li> }
        @if (hasExpected()) { <li><i class="bar bar--expected"></i>Voraussichtlich</li> }
      </ul>
      @if (picked() !== null) { <p class="tip" aria-hidden="true"><b>{{ amount() }}</b><span>{{ when() }}</span></p> }
    </div>
    <div class="chart">
      <div class="axis" aria-hidden="true">
        @for (t of scale().ticks; track t) { <span [style.bottom.%]="(t / scale().top) * 100">{{ t.toLocaleString('de-DE') }}</span> }
      </div>
      <div class="plot" role="slider" tabindex="0" [attr.aria-label]="label()" aria-valuemin="1" [attr.aria-valuemax]="days().length"
        [attr.aria-valuenow]="active().day" [attr.aria-valuetext]="spoken()"
        (pointermove)="point($event)" (pointerdown)="point($event)" (pointerleave)="picked.set(null)" (blur)="picked.set(null)" (keydown)="key($event)">
        <div class="bars">
          @for (t of scale().ticks; track t) { <span class="grid" [style.bottom.%]="(t / scale().top) * 100"></span> }
          @for (d of days(); track d.day) {
            <span class="day"><i class="bar" [class.bar--expected]="d.expected" [class.bar--active]="d === active()" [style.height.%]="height(d)"></i></span>
          }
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
    .head { display: grid; align-items: center; min-height: 44px; margin-bottom: var(--space-3); color: var(--text-secondary); font-size: var(--fs-secondary); }
    .head > * { grid-area: 1 / 1; margin: 0; }
    .key { display: flex; flex-wrap: wrap; gap: var(--space-1) var(--space-5); padding: 0; list-style: none; }
    .key.is-away { visibility: hidden; }
    .key li { display: inline-flex; align-items: center; gap: var(--space-2); }
    .key .bar { width: 10px; height: 10px; border-radius: 3px; }
    .tip { display: grid; min-width: 0; color: var(--text-secondary); line-height: 1.4; }
    .tip > * { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .tip b { color: var(--text-primary); font-weight: var(--fw-semibold); }
    .chart { display: grid; grid-template-columns: auto minmax(0, 1fr); column-gap: var(--space-3); }
    .plot { cursor: crosshair; touch-action: pan-y; border-radius: var(--radius-xs); }
    .plot:focus-visible { outline: var(--focus-ring); outline-offset: var(--space-1); }
    .bars { position: relative; display: flex; height: 220px; }
    .day { position: relative; display: flex; flex: 1; align-items: flex-end; justify-content: center; min-width: 0; }
    .bar { display: block; box-sizing: border-box; width: 52%; border-radius: var(--radius-sm) var(--radius-sm) 2px 2px; background: var(--area-fill); }
    .bar--expected { border: 1px solid var(--area-fill); background: color-mix(in srgb, var(--area-fill) 12%, var(--surface-card)); }
    .day .bar--expected { border-bottom: 0; }
    .bar--active { border-color: var(--text-primary); background: var(--text-primary); }
    .bar--active.bar--expected { background: color-mix(in srgb, var(--text-primary) 20%, var(--surface-card)); }
    .grid { position: absolute; inset-inline: 0; height: var(--border-width); background: var(--border-subtle); }
    .axis { position: relative; min-width: 5ch; height: 220px; color: var(--text-secondary); font-size: var(--fs-meta); }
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
    }
    @media (min-width: 761px) {
      .head { margin-bottom: var(--space-5); }
      .key { justify-content: flex-end; }
      .tip { justify-items: end; }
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
