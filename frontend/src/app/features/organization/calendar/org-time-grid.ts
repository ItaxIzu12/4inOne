import { AfterViewInit, Component, ElementRef, computed, input, output, signal, viewChild } from '@angular/core';
import { PersonalEvent } from '../data/organization-api.service';
import { AppIcon } from '../../../shared/ui/icons/app-icon';
import { TimedBlock, allDayOn, canDrag, clock, layoutDay, snapMinutes } from '../shared/calendar-logic';
import { dayWord, localDay, longDay, timeRange } from '../shared/organization-logic';

const HOUR = 48; // px je Stunde
const SHORT_WEEKDAY = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];

export interface EventMove {
  event: PersonalEvent;
  starts_at: string;
  ends_at: string | null;
}

/**
 * Zeitraster für Tag und Woche am Rechner (Planner Phase 05): klare Zeitachse, ganztägige Termine in einer Leiste
 * darüber, Überschneidungen nebeneinander (calendar-logic.ts layoutDay), Linie „jetzt“ am heutigen Tag.
 *
 * Bedienung:
 * - Klick auf eine freie Stelle legt einen Termin zur angeklickten Viertelstunde an (`add`).
 * - Eigene Einzeltermine lassen sich mit der Maus/dem Finger verschieben (15-Minuten-Raster, auch in einen anderen Tag
 *   der Woche). Serien, abgeleitete, abonnierte und fremde Termine nicht – dort und mit der Tastatur geht es über das
 *   Formular (Enter öffnet den Termin). Ziehen ist eine Abkürzung, nie der einzige Weg.
 */
@Component({
  selector: 'app-org-time-grid',
  standalone: true,
  imports: [AppIcon],
  templateUrl: './org-time-grid.html',
  styleUrls: ['../shared/org-common.scss', './org-time-grid.scss'],
})
export class OrgTimeGrid implements AfterViewInit {
  readonly days = input.required<string[]>();
  readonly events = input<PersonalEvent[]>([]);
  readonly selectedDay = input('');
  /** Aktuelle Zeit (für die Linie „jetzt“), von außen getaktet. */
  readonly now = input(new Date());
  readonly openEvent = output<PersonalEvent>();
  readonly pickDay = output<string>();
  readonly add = output<{ day: string; time: string }>();
  readonly move = output<EventMove>();

  protected readonly hours = Array.from({ length: 24 }, (_, h) => h);
  protected readonly hourPx = HOUR;
  protected readonly scroller = viewChild<ElementRef<HTMLElement>>('scroller');
  protected readonly todayKey = computed(() => localDay(this.now()));
  protected readonly columns = computed(() =>
    this.days().map((day) => ({ day, allDay: allDayOn(this.events(), day), blocks: layoutDay(this.events(), day) })),
  );
  protected readonly hasAllDay = computed(() => this.columns().some((c) => c.allDay.length));
  protected readonly nowTop = computed(() => {
    const n = this.now();
    return ((n.getHours() * 60 + n.getMinutes()) / 60) * HOUR;
  });
  /** Laufendes Ziehen: Termin, Versatz in Minuten und Tagen. */
  protected readonly drag = signal<{ id: string; minutes: number; days: number } | null>(null);
  protected readonly timeRange = timeRange;
  protected readonly canDrag = canDrag;

  ngAfterViewInit(): void {
    // Start bei 7 Uhr bzw. eine halbe Stunde vor dem frühesten Termin des Zeitraums
    const earliest = Math.min(7 * 60, ...this.columns().flatMap((c) => c.blocks.map((b) => b.start)));
    const el = this.scroller()?.nativeElement;
    if (el) el.scrollTop = Math.max(0, ((earliest - 30) / 60) * HOUR);
  }

  protected key(b: TimedBlock): string {
    return `${b.event.id}|${b.event.starts_at}`;
  }
  protected top(b: TimedBlock): number {
    const d = this.drag();
    return (b.start / 60) * HOUR + (d && d.id === this.key(b) ? (d.minutes / 60) * HOUR : 0);
  }
  protected height(b: TimedBlock): number {
    return Math.max(22, ((b.end - b.start) / 60) * HOUR - 2);
  }
  protected shift(b: TimedBlock): number {
    const d = this.drag();
    return d && d.id === this.key(b) ? d.days : 0;
  }
  protected weekday(day: string): string {
    return SHORT_WEEKDAY[new Date(`${day}T12:00`).getDay()];
  }
  protected dayName(day: string): string {
    const word = dayWord(day);
    return word === 'Heute' || word === 'Morgen' ? `${word}, ${longDay(day)}` : longDay(day);
  }
  /** Was nach dem sichtbaren Text vorgelesen wird (WCAG 2.5.3: der Name beginnt mit dem sichtbaren Text). */
  protected labelRest(b: TimedBlock): string {
    const parts = this.height(b) > 34 ? [] : [timeRange(b.event)];
    if (b.columns > 1) parts.push('überschneidet sich mit einem anderen Termin');
    if (b.event.block) parts.push('eingeplante Aufgabe', 'Aufgabe öffnen');
    else parts.push(b.event.derived || b.event.subscription ? 'Quelle öffnen' : 'bearbeiten');
    return `, ${parts.join(', ')}`;
  }

  /** Klick in eine freie Stelle einer Spalte: neuer Termin zur Viertelstunde (Zeit aus der Klickhöhe). */
  protected addAt(day: string, event: MouseEvent): void {
    const target = event.currentTarget as HTMLElement;
    const y = event.clientY - target.getBoundingClientRect().top;
    this.add.emit({ day, time: clock(snapMinutes((y / HOUR) * 60, 30)) });
  }

  // ---- Ziehen (Pointer Events: Maus, Stift, Finger) ----
  private start: { x: number; y: number; width: number; block: TimedBlock; moved: boolean } | null = null;

  protected down(event: PointerEvent, block: TimedBlock): void {
    if (!canDrag(block.event) || event.button !== 0) return;
    const column = (event.currentTarget as HTMLElement).closest('.tg__col') as HTMLElement | null;
    this.start = { x: event.clientX, y: event.clientY, width: column?.getBoundingClientRect().width ?? 1, block, moved: false };
    (event.currentTarget as HTMLElement).setPointerCapture?.(event.pointerId);
  }

  protected moveTo(event: PointerEvent): void {
    const s = this.start;
    if (!s) return;
    const dy = event.clientY - s.y;
    const dx = event.clientX - s.x;
    if (!s.moved && Math.abs(dy) < 6 && Math.abs(dx) < 6) return;
    s.moved = true;
    const index = this.days().indexOf(this.dayOf(s.block));
    const days = this.days().length > 1 ? Math.max(-index, Math.min(this.days().length - 1 - index, Math.round(dx / s.width))) : 0;
    const minutes = snapMinutes(s.block.start + (dy / HOUR) * 60) - s.block.start;
    this.drag.set({ id: this.key(s.block), minutes, days });
  }

  protected up(block: TimedBlock): void {
    const s = this.start;
    this.start = null;
    const d = this.drag();
    this.drag.set(null);
    if (!s || !s.moved) {
      this.openEvent.emit(block.event);
      return;
    }
    if (!d || (d.minutes === 0 && d.days === 0)) return;
    const begin = new Date(block.event.starts_at);
    const length = block.event.ends_at ? new Date(block.event.ends_at).getTime() - begin.getTime() : null;
    const next = new Date(begin);
    next.setDate(next.getDate() + d.days);
    next.setMinutes(next.getMinutes() + d.minutes);
    this.move.emit({
      event: block.event,
      starts_at: next.toISOString(),
      ends_at: length !== null ? new Date(next.getTime() + length).toISOString() : null,
    });
  }

  protected cancel(): void {
    this.start = null;
    this.drag.set(null);
  }

  /** Klick mit der Tastatur (Enter/Leertaste) auf einen Termin: öffnen. Maus-Klicks laufen über up(). */
  protected keyOpen(event: MouseEvent, block: TimedBlock): void {
    if (event.detail === 0) this.openEvent.emit(block.event);
  }

  private dayOf(block: TimedBlock): string {
    return this.columns().find((c) => c.blocks.includes(block))?.day ?? this.days()[0];
  }
}
