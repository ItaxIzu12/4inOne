import { ChangeDetectionStrategy, Component, ElementRef, computed, inject, input, linkedSignal, output } from '@angular/core';
import { AppIcon } from '../../shared/ui/icons/app-icon';
import type { PlanDay } from './plan-logic';

/** Bei so vielen Einträgen stehen Titel in der Zelle, darüber „+3“ */
const SHOWN = 3;

/**
 * Monatsraster von „Plan“, aufgebaut wie der Monat im Kalender (organization/calendar): am Rechner Titel mit
 * Bereichssymbol, am Handy Punkte und eine Linie für Reisen. Ein Tag wählt ihn aus, seine Einträge stehen daneben.
 * Eine Tabulatorstelle: Pfeiltasten wandern durch die Tage, Eingabe wählt.
 */
@Component({
  selector: 'app-plan-month',
  imports: [AppIcon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './plan-month.scss',
  template: `
    <div class="month" role="group" aria-label="Tage im Monat" (keydown)="move($event)">
      @for (name of weekdays(); track name) { <span class="weekday" aria-hidden="true">{{ name }}</span> }
      @for (cell of cells(); track cell.day.date) {
        <button type="button" class="cell" [class.is-outside]="cell.outside" [attr.data-day]="cell.day.date" [attr.tabindex]="cell.day.date === focused() ? 0 : -1"
          [attr.aria-current]="cell.day.isToday ? 'date' : null" [attr.aria-pressed]="cell.day.date === selected()" (focus)="focused.set(cell.day.date)" (click)="pick.emit(cell.day.date)">
          <span class="number" [class.is-today]="cell.day.isToday" aria-hidden="true">{{ cell.number }}</span><span class="sr-only">{{ cell.name }}</span>
          @if (cell.day.trips.length) {
            <span class="trip" aria-hidden="true">@if (cell.trip) {<app-icon name="travel" /><span>{{ cell.trip }}</span>}</span>
          }
          <span class="entries" aria-hidden="true">
            @for (row of cell.rows; track row.key) {
              <span class="entry" [class.is-done]="row.done" [attr.data-area]="row.tone"><app-icon [name]="row.icon" /><span>{{ row.title }}</span></span>
            }
            @if (cell.more) { <span class="more">+{{ cell.more }}</span> }
          </span>
          <span class="dots" aria-hidden="true">@for (tone of cell.tones; track tone) {<i [attr.data-area]="tone"></i>}</span>
        </button>
      }
    </div>
  `,
})
export class PlanMonth {
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  readonly days = input.required<readonly PlanDay[]>();
  readonly weekdays = input.required<readonly string[]>();
  /** Ausgewählter Tag; sein Monat ist der gezeigte */
  readonly selected = input.required<string>();
  readonly pick = output<string>();
  protected readonly focused = linkedSignal(() => this.selected());

  protected readonly cells = computed(() =>
    this.days().map((day, index) => {
      const entries = day.rows.length + day.trips.length;
      return {
        day,
        number: Number(day.date.slice(8)),
        outside: day.date.slice(0, 7) !== this.selected().slice(0, 7),
        // „Heute, 14. Okt.“ nennt den Tag schon; gezählt wird, was beim Auswählen erscheint
        name: `${day.label}, ${entries === 0 ? 'nichts geplant' : entries === 1 ? '1 Eintrag' : `${entries} Einträge`}`,
        // Der Name der Reise am ersten Tag und wieder am Anfang jeder Zeile
        trip: day.trips.filter((t) => t.start_date === day.date || index % 7 === 0).map((t) => t.title).join(', '),
        rows: day.rows.slice(0, SHOWN),
        more: Math.max(0, day.rows.length - SHOWN),
        tones: [...new Set(day.rows.map((r) => r.tone))],
      };
    }),
  );

  protected move(event: KeyboardEvent): void {
    const days = this.days();
    const at = days.findIndex((d) => d.date === this.focused());
    const row = at - (at % 7);
    const to = { ArrowLeft: at - 1, ArrowRight: at + 1, ArrowUp: at - 7, ArrowDown: at + 7, Home: row, End: row + 6 }[event.key];
    if (to === undefined || event.altKey || event.ctrlKey || event.metaKey) return;
    event.preventDefault();
    if (days[to]) this.host.nativeElement.querySelector<HTMLElement>(`[data-day="${days[to].date}"]`)?.focus();
  }
}
