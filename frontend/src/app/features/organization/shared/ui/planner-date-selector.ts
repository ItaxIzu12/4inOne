import { ChangeDetectionStrategy, Component, Injector, afterNextRender, computed, inject, input, model } from '@angular/core';
import { AppIcon } from '../../../../shared/ui/icons/app-icon';
import { MONTH_NAMES, WEEKDAYS, addDays, parse, todayIso, weekdayMon0 } from '../../../../shared/ui/form/date-utils';

interface StripDay {
  iso: string;
  weekday: string;
  day: number;
  today: boolean;
  count: number;
  label: string;
}

const LONG_WEEKDAYS = ['Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag', 'Sonntag'];

/** Montag der Woche von `iso`. */
export function mondayOf(iso: string): string {
  const p = parse(iso)!;
  return addDays(iso, -weekdayMon0(p.year, p.month0, p.day));
}

/**
 * Datumsauswahl als Wochenleiste (Planner Phase 03; Übersicht, Tagesansicht, Aufgaben nach Tag): Monat, „Heute“,
 * vorige/nächste Woche und die sieben Tage. Gewählter Tag gefüllt (Planner-Füllung, Weiß darauf 6,9:1), heute in
 * Planner-Schrift mit Strich, Tage mit Einträgen mit Punkt (und Anzahl im Bildschirmleser-Text).
 * Tastatur: ← → Tag, Pos1/Ende Wochenanfang/-ende, Bild ↑/↓ Woche – die Woche blättert mit. Für ein beliebiges
 * Datum bleibt app-date-picker zuständig (keine zweite Kalenderauswahl).
 */
@Component({
  selector: 'app-planner-date-selector',
  standalone: true,
  imports: [AppIcon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'planner-date-selector' },
  template: `
    <div class="pds__head">
      <p class="pds__month" aria-live="polite">{{ monthLabel() }}</p>
      <div class="pds__nav">
        <button type="button" class="pds__today" [disabled]="isToday()" (click)="value.set(today())">Heute</button>
        <button type="button" class="pds__arrow" aria-label="Vorige Woche" (click)="shift(-7)"><app-icon name="chevron-left" aria-hidden="true" /></button>
        <button type="button" class="pds__arrow pds__arrow--next" aria-label="Nächste Woche" (click)="shift(7)"><app-icon name="chevron-left" aria-hidden="true" /></button>
      </div>
    </div>
    <div class="pds__strip" role="group" [attr.aria-label]="label()" (keydown)="onKeydown($event)">
      @for (d of days(); track d.iso) {
        <button type="button" class="pds__day" [id]="idPrefix() + d.iso" [attr.aria-pressed]="d.iso === value()"
          [attr.aria-current]="d.today ? 'date' : null" [attr.tabindex]="d.iso === value() ? 0 : -1"
          [class.is-today]="d.today" (click)="value.set(d.iso)">
          <span class="pds__wd" aria-hidden="true">{{ d.weekday }}</span>
          <span class="pds__num num" aria-hidden="true">{{ d.day }}</span>
          <span class="pds__mark" [class.is-on]="d.count > 0" aria-hidden="true"></span>
          <span class="sr-only">{{ d.label }}</span>
        </button>
      }
    </div>
  `,
  styles: `
    :host { display: block; }
    .pds__head { display: flex; align-items: center; justify-content: space-between; gap: var(--space-3); margin-bottom: var(--space-2); }
    .pds__month { margin: 0; font-family: var(--font-display); font-size: var(--fs-card-heading); font-weight: var(--fw-semibold); color: var(--text-primary); }
    .pds__nav { display: flex; align-items: center; gap: var(--space-1); }
    .pds__today, .pds__arrow {
      display: inline-grid; place-items: center; min-width: var(--control-height); min-height: var(--control-height); padding: 0 var(--space-3);
      border: var(--border-width) solid var(--border-subtle); border-radius: var(--radius-md); background: var(--surface-card);
      color: var(--text-primary); font: inherit; font-size: var(--fs-secondary); font-weight: var(--fw-semibold); cursor: pointer;
    }
    .pds__arrow { padding: 0; }
    .pds__arrow app-icon { width: 18px; height: 18px; }
    .pds__arrow--next app-icon { transform: scaleX(-1); }
    .pds__today:hover:not(:disabled), .pds__arrow:hover { background: var(--surface-hover); }
    .pds__today:disabled { color: var(--text-secondary); cursor: default; }
    .pds__today:focus-visible, .pds__arrow:focus-visible, .pds__day:focus-visible { outline: var(--focus-ring); outline-offset: var(--focus-offset, 2px); }
    .pds__strip { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); gap: var(--space-1); }
    .pds__day {
      display: flex; flex-direction: column; align-items: center; gap: 2px; min-height: 64px; padding: var(--space-2) 0 var(--space-1);
      border: 0; border-radius: var(--radius-md); background: none; color: var(--text-primary); font: inherit; cursor: pointer;
      transition: background-color var(--motion-fast) var(--ease-standard);
    }
    .pds__day:hover { background: var(--surface-hover); }
    .pds__wd { font-size: var(--fs-caption); color: var(--text-secondary); text-transform: uppercase; letter-spacing: 0.04em; }
    .pds__num { font-size: var(--fs-card-heading); font-weight: var(--fw-semibold); line-height: 1.2; }
    .pds__mark { width: 5px; height: 5px; border-radius: 50%; background: transparent; }
    .pds__mark.is-on { background: var(--text-secondary); }
    .pds__day.is-today .pds__num { color: var(--planner-today-fg); text-decoration: underline 2px; text-underline-offset: 4px; }
    .pds__day[aria-pressed='true'] { background: var(--planner-selected-bg); color: var(--planner-selected-fg); }
    .pds__day[aria-pressed='true'] .pds__wd, .pds__day[aria-pressed='true'].is-today .pds__num { color: var(--planner-selected-fg); }
    .pds__day[aria-pressed='true'] .pds__mark.is-on { background: var(--planner-selected-fg); }
    .sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
    .pds__day { position: relative; }
    @media (max-width: 480px) { .pds__day { min-height: 56px; } .pds__today { padding: 0 var(--space-2); } }
    @media (prefers-reduced-motion: reduce) { .pds__day { transition: none; } }
    @media (forced-colors: active) { .pds__day[aria-pressed='true'] { outline: 2px solid Highlight; } }
  `,
})
export class PlannerDateSelector {
  private readonly injector = inject(Injector);
  /** Gewählter Tag (JJJJ-MM-TT). */
  readonly value = model<string>(todayIso());
  /** Anzahl Einträge je Tag (Punkt unter der Zahl). */
  readonly marks = input<Readonly<Record<string, number>>>({});
  readonly label = input('Tag wählen');
  readonly idPrefix = input('pds-');
  /** Für Tests feststellbar; sonst der heutige Tag. */
  readonly today = input<string>(todayIso());

  readonly isToday = computed(() => this.value() === this.today());
  readonly days = computed<StripDay[]>(() => {
    const monday = mondayOf(this.value());
    return Array.from({ length: 7 }, (_, i) => {
      const iso = addDays(monday, i);
      const p = parse(iso)!;
      const count = this.marks()[iso] ?? 0;
      const today = iso === this.today();
      const label = `${LONG_WEEKDAYS[i]}, ${p.day}. ${MONTH_NAMES[p.month0]}${today ? ', heute' : ''}${count ? `, ${count} ${count === 1 ? 'Eintrag' : 'Einträge'}` : ''}`;
      return { iso, weekday: WEEKDAYS[i], day: p.day, today, count, label };
    });
  });
  readonly monthLabel = computed(() => {
    const days = this.days();
    const first = parse(days[0].iso)!;
    const last = parse(days[6].iso)!;
    if (first.month0 === last.month0) return `${MONTH_NAMES[first.month0]} ${first.year}`;
    return `${MONTH_NAMES[first.month0]}${first.year === last.year ? '' : ' ' + first.year} – ${MONTH_NAMES[last.month0]} ${last.year}`;
  });

  shift(days: number): void {
    this.value.set(addDays(this.value(), days));
  }

  onKeydown(event: KeyboardEvent): void {
    const index = this.days().findIndex((d) => d.iso === this.value());
    const step =
      event.key === 'ArrowRight' ? 1
      : event.key === 'ArrowLeft' ? -1
      : event.key === 'PageDown' ? 7
      : event.key === 'PageUp' ? -7
      : event.key === 'Home' ? -index
      : event.key === 'End' ? 6 - index
      : null;
    if (step === null) return;
    event.preventDefault();
    const next = addDays(this.value(), step);
    this.value.set(next);
    // Erst nach dem Rendern fokussieren: bei Wochenwechsel (PageUp/PageDown, Pfeil über den Rand) gibt es den Knopf
    // des neuen Tags vorher noch nicht, der Fokus fiele sonst auf die Seite (Planner Phase 10).
    afterNextRender(() => document.getElementById(this.idPrefix() + next)?.focus(), { injector: this.injector });
  }
}
