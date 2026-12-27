import { Component, DestroyRef, computed, effect, inject, input, model, output, signal, untracked } from '@angular/core';
import { AppIcon } from '../../../shared/ui/icons/app-icon';
import { AppDatePicker } from '../../../shared/ui/form/date-picker';
import { LinkHints, connectionHints } from '../../../shared/features/connections/link-hints';
import { DayRange, PersonalEvent } from '../data/organization-api.service';
import { DerivedCalendarItem } from '../../../shared/features/connections/auto-links-api.service';
import {
  AREA_INFO, AreaDomain, CalendarFilters, EventOrigin, NO_FILTERS, ORIGIN_OPTIONS, WeekStart, applyFilters, deadlinesLast, describeRule, filterCount, monthDays,
  areaOf, weekDays, weekdayLabels,
} from '../shared/calendar-logic';
import { CalendarDay, EVENT_CATEGORIES, SpanPart, spanPart, dayWord, endTime, eventCategory, eventsOn, localDay, longDay, startTime, timeRange } from '../shared/organization-logic';
import { EventMove, OrgTimeGrid } from './org-time-grid';

/** Ab so vielen Terminen zeigt die Agenda zunächst nur einen Teil. */
const AGENDA_LIMIT = 10;
/** Agenda-Ansicht: so viele Tage ab dem gewählten Tag. */
export const AGENDA_DAYS = 30;
const MOBILE = '(max-width: 760px)';

export type CalendarView = 'day' | 'week' | 'month' | 'agenda';

const SHORT_WEEKDAY = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];

/**
 * Kalender: Tag · Woche · Monat auf denselben Termindaten und einem gemeinsamen Bezugsdatum. Rechts (am Handy
 * darunter) die Agenda des gewählten Tags. Am Handy zeigt die Woche einen
 * Tagesstreifen statt sieben schmaler Spalten, der Monat nur Punkte. Der
 * Kalender meldet den sichtbaren Zeitraum (rangeChange) — die Hülle lädt nur
 * diesen, nie Jahre.
 */
@Component({
  selector: 'app-org-calendar',
  standalone: true,
  imports: [AppIcon, LinkHints, AppDatePicker, OrgTimeGrid],
  templateUrl: './org-calendar.html',
  styleUrls: ['../shared/org-common.scss', './org-calendar.scss', './org-calendar-late.scss'],
})
export class OrgCalendar {
  readonly events = input<PersonalEvent[]>([]);
  readonly loading = input(false);
  /** Planner Phase 05: erster Wochentag (Einstellung im Profil; 1 = Montag, 6 = Samstag, 7 = Sonntag). */
  readonly weekStart = input<WeekStart>(1);
  readonly selectedDay = model(localDay(new Date()));
  /** Handy: die Tagesagenda ist die Startansicht (Wochenstreifen darüber); am Rechner der Monat. */
  readonly view = model<CalendarView>(typeof matchMedia === 'function' && matchMedia(MOBILE).matches ? 'day' : 'month');
  /** Filter nach Kategorie und Herkunft (ausgeblendete Werte). */
  readonly filters = model<CalendarFilters>(NO_FILTERS);
  readonly openEvent = output<PersonalEvent>();
  /** Planner Phase 09: ausgeblendete Einträge aus Bereichen im geladenen Zeitraum (Filter › Ausgeblendet). */
  readonly hiddenItems = input<DerivedCalendarItem[]>([]);
  readonly unhide = output<string>();
  readonly addEvent = output<string>();
  /** Monatsansicht: Klick auf einen Tag legt direkt einen Termin an diesem Tag an. */
  readonly addEventOnDay = output<string>();
  /** Zeitraster: Klick in eine freie Viertelstunde. */
  readonly addEventAt = output<{ day: string; time: string }>();
  /** Zeitraster: ein eigener Einzeltermin wurde verschoben. */
  readonly moveEvent = output<EventMove>();
  readonly rangeChange = output<DayRange>();

  protected readonly views: { key: CalendarView; label: string }[] = [
    { key: 'day', label: 'Tag' },
    { key: 'week', label: 'Woche' },
    { key: 'month', label: 'Monat' },
    { key: 'agenda', label: 'Agenda' },
  ];
  protected readonly weekdays = computed(() => weekdayLabels(this.weekStart()));
  protected readonly todayKey = localDay(new Date());
  /** Breiter Bildschirm: Tag und Woche als Zeitraster; schmal: Wochenstreifen und Agenda. */
  protected readonly wide = signal(typeof matchMedia !== 'function' || !matchMedia(MOBILE).matches);
  protected readonly now = signal(new Date());
  /** Sichtbare Termine nach Kategorie- und Herkunftsfilter. */
  protected readonly shown = computed(() => applyFilters(this.events(), this.filters()));
  protected readonly filterOpen = signal(false);
  protected readonly activeFilters = computed(() => filterCount(this.filters()));
  protected readonly categories = EVENT_CATEGORIES;
  protected readonly origins = ORIGIN_OPTIONS;

  protected readonly month = computed(() => {
    const d = new Date(`${this.selectedDay()}T12:00`);
    return new Date(d.getFullYear(), d.getMonth(), 1);
  });
  protected readonly weekKeys = computed(() => weekDays(this.selectedDay(), this.weekStart()));
  protected readonly agendaKeys = computed(() => Array.from({ length: AGENDA_DAYS }, (_, i) => shiftDay(this.selectedDay(), i)));
  /** Zeitraum, der geladen sein muss: Monatsraster (6 Wochen), die Woche des Tags oder die nächsten 30 Tage. */
  protected readonly range = computed<DayRange>(() => {
    if (this.view() === 'month') {
      const days = monthDays(this.month(), this.weekStart());
      return { start: days[0], end: days[41] };
    }
    if (this.view() === 'agenda') return { start: this.agendaKeys()[0], end: this.agendaKeys()[AGENDA_DAYS - 1] };
    const days = this.weekKeys();
    return { start: days[0], end: days[6] };
  });
  protected readonly grid = computed<CalendarDay[]>(() => {
    const month = this.month().getMonth();
    return monthDays(this.month(), this.weekStart()).map((key) => ({
      key, number: +key.slice(8, 10), outside: +key.slice(5, 7) - 1 !== month, today: key === this.todayKey, events: deadlinesLast(eventsOn(this.shown(), key)),
    }));
  });
  protected readonly week = computed(() => this.weekKeys().map((day) => ({ day, events: eventsOn(this.shown(), day) })));
  /** Legende: nur die Kategorien, die im sichtbaren Zeitraum vorkommen — in fester Reihenfolge. */
  protected readonly legend = computed(() => {
    const used = new Set(this.agendaDays().flatMap((g) => g.events.map((e) => e.category ?? 'sonstiges')));
    return used.size > 1 ? EVENT_CATEGORIES.filter((c) => used.has(c.value)) : [];
  });
  /** Wohin Termine gehören („✈ Berlin Wochenende“) — ein Abruf für alle Termine des Zeitraums. */
  protected readonly links = connectionHints('CALENDAR_EVENT', () => this.agendaDays().flatMap((g) => g.events.map((e) => e.id)));
  /** Punkte unter einem Tag (Streifen, Monat am Handy): je Kategorie einer, höchstens drei. */
  protected dots(events: readonly PersonalEvent[], day?: string): string[] {
    // Monat am Handy: der mehrtägige Termin, der schon als Linie läuft, bekommt keinen zusätzlichen Punkt
    const bar = day ? events.find((e) => spanPart(e, day)) : undefined;
    return [...new Set(events.filter((e) => e !== bar).map((e) => e.category ?? 'sonstiges'))].slice(0, 3);
  }
  protected readonly title = computed(() => {
    const day = new Date(`${this.selectedDay()}T12:00`);
    if (this.view() === 'month') return day.toLocaleDateString('de-DE', { month: 'long', year: 'numeric' });
    if (this.view() === 'week' || this.view() === 'agenda') {
      const days = this.view() === 'week' ? this.weekKeys() : this.agendaKeys();
      const [a, b] = [new Date(`${days[0]}T12:00`), new Date(`${days[days.length - 1]}T12:00`)];
      const left = a.toLocaleDateString('de-DE', { day: 'numeric', month: a.getMonth() === b.getMonth() ? undefined : 'short' });
      return `${left} – ${b.toLocaleDateString('de-DE', { day: 'numeric', month: 'short', year: 'numeric' })}`;
    }
    return day.toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long' });
  });
  /** Agenda des Zeitraums: Heute = der Tag, Woche = alle Tage der Woche, Monat = alle Tage des Monats —
   * nach Tagen gruppiert, nur Tage mit Terminen (Heute zeigt den Tag auch leer). */
  protected readonly agendaDays = computed(() => {
    const view = this.view();
    if (view === 'day') return [{ day: this.selectedDay(), events: eventsOn(this.shown(), this.selectedDay()) }];
    const days =
      view === 'week' ? this.weekKeys() : view === 'agenda' ? this.agendaKeys() : this.grid().filter((d) => !d.outside).map((d) => d.key);
    return days.map((day) => ({ day, events: eventsOn(this.shown(), day) })).filter((g) => g.events.length);
  });
  /** Im laufenden Monat sind vergangene Tage zunächst eingeklappt. */
  protected readonly showPast = signal(false);
  protected readonly showAll = signal(false);
  protected readonly pastDays = computed(() =>
    this.view() === 'month' && this.selectedDay().slice(0, 7) === this.todayKey.slice(0, 7)
      ? this.agendaDays().filter((g) => g.day < this.todayKey)
      : [],
  );
  protected readonly pastCount = computed(() => this.pastDays().reduce((n, g) => n + g.events.length, 0));
  /** Sichtbare Gruppen: ohne eingeklappte Vergangenheit, gekürzt auf AGENDA_LIMIT Termine (ganze Tage). */
  protected readonly shownDays = computed(() => {
    const groups = this.showPast() ? this.agendaDays() : this.agendaDays().filter((g) => !this.pastDays().includes(g));
    if (this.showAll() || this.view() === 'day' || this.view() === 'agenda') return groups;
    const shown: typeof groups = [];
    let count = 0;
    for (const g of groups) {
      if (count >= AGENDA_LIMIT) break;
      shown.push(g);
      count += g.events.length;
    }
    return shown;
  });
  protected readonly hiddenCount = computed(() => {
    const visible = this.showPast() ? this.agendaDays() : this.agendaDays().filter((g) => !this.pastDays().includes(g));
    const total = visible.reduce((n, g) => n + g.events.length, 0);
    return total - this.shownDays().reduce((n, g) => n + g.events.length, 0);
  });
  protected readonly agendaHeading = computed(() => {
    if (this.view() === 'day') return this.dayHeading();
    if (this.view() === 'week') return weekDays(this.todayKey, this.weekStart()).includes(this.selectedDay()) ? 'Termine dieser Woche' : `Termine ${this.title()}`;
    if (this.view() === 'agenda') return this.selectedDay() === this.todayKey ? 'Die nächsten 30 Tage' : `30 Tage ab ${longDay(this.selectedDay())}`;
    return `Termine im ${this.month().toLocaleDateString('de-DE', { month: 'long', year: 'numeric' })}`;
  });
  protected readonly emptyPeriod = computed(() =>
    this.view() === 'week' ? 'Keine Termine in dieser Woche.' : this.view() === 'month' ? 'Keine Termine in diesem Monat.' : this.view() === 'agenda' ? 'Keine Termine in den nächsten 30 Tagen.' : 'Keine Termine an diesem Tag.',
  );
  protected readonly dayHeading = computed(() => {
    const word = dayWord(this.selectedDay());
    return word === 'Heute' || word === 'Morgen' ? `${word}, ${longDay(this.selectedDay())}` : longDay(this.selectedDay());
  });
  /** Zurück zum aktuellen Zeitraum der Ansicht — nur, wenn man ihn verlassen hat:
   * „Aktueller Tag“, „Aktuelle Woche“ (Mo–So) oder „Aktueller Monat“. */
  protected readonly jumpLabel = computed(() => {
    const day = this.selectedDay();
    if (this.view() === 'day') return day !== this.todayKey ? 'Aktueller Tag' : '';
    if (this.view() === 'week') return weekDays(this.todayKey, this.weekStart()).includes(day) ? '' : 'Aktuelle Woche';
    if (this.view() === 'agenda') return day !== this.todayKey ? 'Ab heute' : '';
    return day.slice(0, 7) !== this.todayKey.slice(0, 7) ? 'Aktueller Monat' : '';
  });
  protected readonly empty = computed(() => !this.loading() && this.events().length === 0);
  /** Alles ausgefiltert: anders als „noch keine Termine“ – mit Weg zurück. */
  protected readonly filteredAway = computed(() => !this.loading() && this.events().length > 0 && this.shown().length === 0 && this.activeFilters() > 0);

  protected readonly timeRange = timeRange;
  protected readonly startTime = startTime;
  protected readonly endTime = endTime;
  protected readonly category = eventCategory;
  protected readonly longDay = longDay;

  constructor() {
    const destroy = inject(DestroyRef);
    if (typeof matchMedia === 'function') {
      const query = matchMedia(MOBILE);
      const update = () => this.wide.set(!query.matches);
      query.addEventListener?.('change', update);
      destroy.onDestroy(() => query.removeEventListener?.('change', update));
    }
    // Linie „jetzt“ im Zeitraster: einmal je Minute
    const tick = setInterval(() => this.now.set(new Date()), 60_000);
    destroy.onDestroy(() => clearInterval(tick));
    // Neuer Zeitraum: Liste wieder kurz und Vergangenheit eingeklappt.
    effect(() => {
      this.view();
      this.month();
      untracked(() => {
        this.showPast.set(false);
        this.showAll.set(false);
      });
    });
    let last = '';
    effect(() => {
      const range = this.range();
      const key = `${range.start}/${range.end}`;
      if (key === last) return;
      last = key;
      untracked(() => this.rangeChange.emit(range));
    });
  }

  /** Ansicht wechseln: Tag, Woche und Monat teilen sich EIN Bezugsdatum (selectedDay) — man zoomt nur
   * hinein oder heraus und bleibt, wo man ist. Zurück zu heute führt „Aktueller …“. */
  protected setView(view: CalendarView): void {
    this.view.set(view);
  }

  /** Tag wählen; in Woche und Monat springt die Agenda zu diesem Tag (und klappt ihn bei Bedarf auf). */
  protected select(day: string): void {
    this.selectedDay.set(day);
    if (this.view() === 'day') return;
    if (day < this.todayKey) this.showPast.set(true);
    if (!this.shownDays().some((g) => g.day === day)) this.showAll.set(true);
    setTimeout(() => document.getElementById(`agenda-${day}`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }));
  }

  /** Monat: Tag wählen und gleich einen Termin für ihn anlegen. */
  protected pickDay(day: string): void {
    this.select(day);
    this.addEventOnDay.emit(day);
  }

  protected groupLabel(day: string): string {
    const word = dayWord(day);
    const date = new Date(`${day}T12:00`).toLocaleDateString('de-DE', { weekday: 'short', day: 'numeric', month: 'short' });
    return word === 'Heute' || word === 'Morgen' ? `${word} · ${date}` : date;
  }

  /** Pfeile: Tag, Woche oder Monat weiter — je nach Ansicht. */
  protected step(delta: number): void {
    const d = new Date(`${this.selectedDay()}T12:00`);
    if (this.view() === 'month') {
      // im laufenden Monat landet man bei heute, sonst beim 1.
      const next = localDay(new Date(d.getFullYear(), d.getMonth() + delta, 1));
      this.selectedDay.set(next.slice(0, 7) === this.todayKey.slice(0, 7) ? this.todayKey : next);
      return;
    }
    d.setDate(d.getDate() + delta * (this.view() === 'week' ? 7 : this.view() === 'agenda' ? AGENDA_DAYS : 1));
    this.selectedDay.set(localDay(d));
  }

  protected goToday(): void {
    this.selectedDay.set(this.todayKey);
  }

  /** Datumsauswahl in der Werkzeugleiste: springt zum Tag (Ansicht bleibt). */
  protected jump(day: string): void {
    if (day) this.select(day);
  }

  // ---- Filter ----
  protected categoryHidden(value: string): boolean {
    return this.filters().hiddenCategories.includes(value);
  }
  protected originHidden(value: EventOrigin): boolean {
    return this.filters().hiddenOrigins.includes(value);
  }
  protected toggleCategory(value: string): void {
    const f = this.filters();
    const hidden = f.hiddenCategories.includes(value) ? f.hiddenCategories.filter((c) => c !== value) : [...f.hiddenCategories, value];
    this.filters.set({ ...f, hiddenCategories: hidden });
  }
  protected toggleOrigin(value: EventOrigin): void {
    const f = this.filters();
    const hidden = f.hiddenOrigins.includes(value) ? f.hiddenOrigins.filter((o) => o !== value) : [...f.hiddenOrigins, value];
    this.filters.set({ ...f, hiddenOrigins: hidden });
  }
  protected resetFilters(): void {
    this.filters.set(NO_FILTERS);
  }

  /** Planner Phase 09: Frist aus Projekte & Ziele – Fahnen-Symbol, Klick öffnet das Projekt. */
  protected isDeadline(e: PersonalEvent): boolean {
    return !!e.deadline;
  }
  protected readonly areaInfo = AREA_INFO;
  /** Planner Phase 09: Bereich eines verknüpften Eintrags (Finanzen, Haushalt, Reisen) – Farbe UND Symbol. */
  protected area(e: PersonalEvent): AreaDomain | null {
    return areaOf(e);
  }
  protected areaClass(e: PersonalEvent): string {
    const a = areaOf(e);
    return a ? this.areaClassOf(a) : '';
  }
  protected areaClassOf(a: AreaDomain): string {
    return a === 'reisen' ? ' is-trip' : ` is-area-${a}`;
  }
  protected hiddenDate(day: string): string {
    const [y, m, d] = day.split('-').map(Number);
    return new Date(y, m - 1, d).toLocaleDateString('de-DE', { weekday: 'short', day: 'numeric', month: 'short' });
  }
  /** Gehört zu einer Reise (Zeitraum oder Programm) – Reisefarbe und Reise-Symbol. */
  protected isTrip(e: PersonalEvent): boolean {
    return e.derived?.kind === 'TRIP_CALENDAR' || e.derived?.kind === 'TRIP_ITINERARY';
  }
  /** Mehrtägig: Anfang, Mitte oder Ende des Balkens an diesem Tag (null = eintägig). */
  protected span(e: PersonalEvent, day: string): SpanPart | null {
    return spanPart(e, day);
  }
  /** Der Titel steht am Anfang des Balkens und am Montag jeder neuen Kalenderzeile, sonst läuft nur die Linie weiter. */
  protected spanLabel(e: PersonalEvent, day: string): boolean {
    const part = spanPart(e, day);
    return !part || part === 'start' || new Date(`${day}T12:00`).getDay() === this.weekStart() % 7;
  }
  /** Wie viele Tage der Balken ab hier in dieser Kalenderzeile noch läuft (bis Sonntag oder zum Ende) – so breit darf
   *  der Titel werden, statt nach einem Tag abzubrechen. */
  protected spanDays(e: PersonalEvent, day: string): number {
    const d = new Date(`${day}T12:00`);
    let n = 1;
    const last = (this.weekStart() + 6) % 7; // letzter Tag der Kalenderzeile (JS: 0 = Sonntag)
    while (d.getDay() !== last) {
      d.setDate(d.getDate() + 1);
      const next = spanPart(e, localDay(d));
      if (next !== 'mid' && next !== 'end') break;
      n++;
    }
    return n;
  }
  /** Handy (Monat zeigt nur Punkte): der erste mehrtägige Termin des Tages als durchgehende Linie unter der Zahl. */
  protected spanBar(events: PersonalEvent[], day: string): { part: SpanPart; category: string; trip: boolean } | null {
    for (const e of events) {
      const part = spanPart(e, day);
      if (part) return { part, category: e.category ?? 'sonstiges', trip: this.isTrip(e) };
    }
    return null;
  }
  protected weekday(day: string): string {
    return SHORT_WEEKDAY[new Date(`${day}T12:00`).getDay()];
  }

  /** Name für Screenreader: „Dienstag, 6. Oktober 2026, 2 Termine“. */
  /** Was nach der sichtbaren Tageszahl vorgelesen wird: „. Oktober 2026 (Montag), 1 Termin“ — so beginnt der
   * vorgelesene Name mit dem sichtbaren Text (WCAG 2.5.3 „Label in Name“). */
  protected dayRest(day: string, count: number): string {
    const d = new Date(`${day}T12:00`);
    const month = d.toLocaleDateString('de-DE', { month: 'long' });
    const weekday = d.toLocaleDateString('de-DE', { weekday: 'long' });
    return `. ${month} ${d.getFullYear()} (${weekday}), ${count ? `${count} ${count === 1 ? 'Termin' : 'Termine'}` : 'keine Termine'}`;
  }
  protected dayLabel(day: string, count: number): string {
    return `${longDay(day)}${count ? `, ${count} ${count === 1 ? 'Termin' : 'Termine'}` : ', keine Termine'}`;
  }

  protected repeatHint(e: PersonalEvent): string {
    return describeRule(e.recurrence, e.rrule);
  }
}

function shiftDay(day: string, n: number): string {
  const d = new Date(`${day}T12:00`);
  return localDay(new Date(d.getFullYear(), d.getMonth(), d.getDate() + n));
}
