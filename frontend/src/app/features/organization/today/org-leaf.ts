import { Component, ElementRef, computed, effect, input, output, signal, untracked, viewChild } from '@angular/core';
import { LinkHints } from '../../../shared/features/connections/link-hints';
import { StateBlock } from '../../../shared/ui/data/state-block';
import { DoneToggle } from '../../../shared/ui/done-toggle/done-toggle';
import { AppIcon } from '../../../shared/ui/icons/app-icon';
import type { DayRange, PersonalEvent, PersonalNote, PersonalTask, PlannerProject } from '../data/organization-api.service';
import { UpcomingItem, addDays, lateSince, nextDays, upcoming } from '../shared/org-overview-logic';
import { REPEAT_LABEL, isRecurring } from '../shared/organization-logic';
import { formatMinutes } from '../shared/task-logic';
import { PlannerTaskRow } from '../shared/ui/planner-task-row';
import { OrgToday } from './org-today';

const part = (day: string, options: Intl.DateTimeFormatOptions) => new Date(`${day}T12:00`).toLocaleDateString('de-DE', options);

/**
 * Organisation › Übersicht in der neuen Navigation (V3, Version A „Kalenderblatt“, freigegeben 01.01.2027): links der Tag
 * wie ein Blatt vom Wandkalender, rechts die Aufgaben, darunter nächste Tage, Notizen, Projekte und Ziele. Daten,
 * Tagesfokus und Speichern kommen unverändert aus `OrgToday`; hier stehen nur Darstellung und Blättern.
 */
@Component({
  selector: 'app-org-leaf',
  standalone: true,
  imports: [AppIcon, DoneToggle, LinkHints, PlannerTaskRow, StateBlock],
  templateUrl: './org-leaf.html',
  styleUrl: './org-leaf.scss',
})
export class OrgLeaf extends OrgToday {
  /** Zeitraum, für den die Termine schon da sind (null = unbekannt, dann gilt nur `loading`). */
  readonly loaded = input<DayRange | null>(null);
  /** Es wurde auf einen anderen Tag geblättert – die Seite lädt nach, was fehlt. */
  readonly dayShown = output<string>();

  // ---------- Tag ----------
  protected readonly isToday = computed(() => this.shown() === this.today());
  protected readonly dayNumber = computed(() => Number(this.shown().slice(8)));
  protected readonly weekday = computed(() => part(this.shown(), { weekday: 'long' }));
  protected readonly month = computed(() => part(this.shown(), { month: 'long', year: 'numeric' }));
  protected readonly fullDay = computed(() => part(this.shown(), { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }));
  protected readonly timed = computed(() => this.line().items.flatMap((i) => (i.kind === 'event' ? [i] : [])));
  protected readonly dayLoading = computed(() => {
    const range = this.loaded();
    return this.loading() || (!!range && (this.shown() < range.start || this.shown() > range.end));
  });

  protected turn(days: number): void {
    const day = addDays(this.shown(), days);
    this.picked.set(day === this.today() ? null : day);
    this.dayShown.emit(day);
  }
  protected backToToday(): void {
    this.picked.set(null);
    this.dayShown.emit(this.today());
  }

  /** „bis 16:45, Praxis Dr. Weber“ – dazu, wem der Termin gehört, wenn es nicht der eigene Kalender ist. */
  protected eventText(e: PersonalEvent, now = false): string {
    const end = this.eventEnd(e);
    const owner = e.block ? 'eingeplante Aufgabe' : e.calendar_name ? this.calendarOf(e) + (e.created_by ? `, von ${e.created_by}` : '') : e.shared_by ? `Kalender von ${e.created_by}` : '';
    return [e.all_day ? 'Ganztägig' : end ? `${now ? 'läuft bis' : 'bis'} ${end}` : now ? 'läuft gerade' : '', e.location, owner].filter(Boolean).join(', ');
  }
  protected taskOf(e: PersonalEvent): PersonalTask | null {
    return (e.block && this.tasks().find((t) => t.id === e.block!.task_id)) || null;
  }

  // ---------- Zu tun ----------
  /** Heute eingeplante Aufgaben stehen links auf dem Kalenderblatt und deshalb nicht noch einmal rechts. */
  private readonly plannedIds = computed(() => new Set(this.isToday() ? this.dayEvents().flatMap((e) => (e.block ? [e.block.task_id] : [])) : []));
  protected override placedIds(): ReadonlySet<number> {
    return new Set([...this.focusIds(), ...this.plannedIds()]);
  }
  protected readonly first = computed(() => this.focusList().filter((r) => !this.plannedIds().has(r.task.id)));
  protected readonly summary = computed(() => {
    const focus = this.first().filter((r) => r.task.status !== 'DONE');
    const open = focus.length + this.taskTotal();
    if (!open) return this.plannedIds().size ? 'Alles Weitere ist schon eingeplant' : 'Für heute ist nichts offen';
    const late = this.lateCount() + focus.filter((r) => this.late(r.task)).length;
    const text = open === 1 ? '1 Aufgabe offen' : `${open} Aufgaben offen`;
    return !late ? text : open === 1 ? `${text}, sie ist überfällig` : late === 1 ? `${text}, eine ist überfällig` : `${text}, ${late} sind überfällig`;
  });
  protected lateText(t: Pick<PersonalTask, 'due_date'>): string {
    return t.due_date ? lateSince(t.due_date, this.today()) : '';
  }
  protected detail(t: PersonalTask | null): string[] {
    if (!t) return [];
    return [
      t.due_date === this.today() && t.due_time ? `${t.due_time.slice(0, 5)} Uhr` : '',
      t.due_date && t.due_date > this.today() ? this.due(t) : '',
      isRecurring(t) ? (REPEAT_LABEL[t.repeat ?? 'custom'] ?? 'Wiederkehrend') : '',
      t.estimated_minutes ? `etwa ${formatMinutes(t.estimated_minutes)}` : '',
      t.priority === 'HIGH' ? 'Wichtig' : '',
    ].filter(Boolean);
  }

  // ---------- Aufgabe hinzufügen ----------
  private readonly field = viewChild<ElementRef<HTMLInputElement>>('newTask');
  protected readonly adding = signal(false);
  protected readonly draft = signal('');
  private readonly added = effect(() => {
    if (this.quickDone()) untracked(() => this.draft.set(''));
  });
  protected startAdding(): void {
    this.adding.set(true);
    setTimeout(() => this.field()?.nativeElement.focus());
  }
  protected saveTask(event: Event): void {
    event.preventDefault();
    const title = this.draft().trim();
    if (title) this.quick({ kind: 'task', title });
  }
  protected withDetails(): void {
    this.compose.emit({ kind: 'task', title: this.draft().trim() });
    this.adding.set(false);
    this.draft.set('');
  }

  // ---------- Nächste Tage, Notizen, Projekte ----------
  protected readonly ahead = computed(() => nextDays(this.events(), upcoming(this.tasks(), this.deadlines(), this.derived(), this.today(), 50), this.today()));
  protected shortDate(day: string): string {
    return `${part(day, { weekday: 'short' }).replace('.', '')} ${Number(day.slice(8))}.`;
  }
  protected aheadText(item: UpcomingItem): string {
    const e = item.event;
    if (!e) return item.origin;
    const time = e.all_day ? 'Ganztägig' : this.clockOf(e);
    return [time, e.location, e.calendar_name ? this.calendarOf(e) : e.shared_by ? `Kalender von ${e.created_by}` : e.location ? '' : (REPEAT_LABEL[e.recurrence ?? ''] ?? '')].filter(Boolean).join(', ');
  }
  protected openAhead(item: UpcomingItem): void {
    if (item.event) this.openEvent.emit(item.event);
    else this.openUpcoming(item);
  }
  protected noteText(n: PersonalNote): string {
    const edited = this.edited(n);
    return n.pinned ? `Angeheftet, ${edited} bearbeitet` : edited.charAt(0).toUpperCase() + edited.slice(1);
  }
  protected projectText(p: PlannerProject): { text: string; late: boolean } {
    const kind = p.kind === 'GOAL' ? 'Ziel' : 'Projekt';
    if (!p.target_date) return { text: kind, late: false };
    const day = part(p.target_date, { day: 'numeric', month: 'long' });
    return p.target_date < this.today() ? { text: `Sollte am ${day} fertig sein`, late: true } : { text: `${kind} bis ${day}`, late: false };
  }
  /** Gemeinsamer Kalender: „Kalender Familie“. Abos und Einträge aus anderen Bereichen nennen ihre Herkunft schon selbst. */
  private calendarOf(e: PersonalEvent): string {
    return e.calendar ? `Kalender ${e.calendar_name}` : (e.calendar_name ?? '');
  }
  private clockOf(e: PersonalEvent): string {
    return new Date(e.starts_at).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
  }
}
