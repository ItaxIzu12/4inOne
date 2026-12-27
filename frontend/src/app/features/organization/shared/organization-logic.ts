import { noteText } from './note-format';
import { IconName } from '../../../shared/ui/icons/app-icon';
import { calendarWeek } from '../../../shared/utils/dates/calendar-week';
import { EventCategory, PersonalEvent, PersonalNote, PersonalTask } from '../data/organization-api.service';

/**
 * Anzeigeregeln der Organisation (Kalender, Aufgaben, Notizen) — reine
 * Funktionen, einzeln testbar. Tage sind „JJJJ-MM-TT“ in
 * lokaler Zeit; Termine tragen ISO-Zeitpunkte.
 */

export function localDay(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

const parseDay = (day: string) => new Date(`${day}T12:00`);
const WEEKDAY_SHORT = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];
const MONTH_SHORT = ['Jan.', 'Feb.', 'März', 'Apr.', 'Mai', 'Juni', 'Juli', 'Aug.', 'Sep.', 'Okt.', 'Nov.', 'Dez.'];

// ---------------------------------------------------------------------------
// Termin-Kategorien
// ---------------------------------------------------------------------------

export const EVENT_CATEGORIES: { value: EventCategory; label: string; icon: IconName }[] = [
  { value: 'gesundheit', label: 'Gesundheit', icon: 'heart' },
  { value: 'sport', label: 'Sport', icon: 'dumbbell' },
  { value: 'familie', label: 'Familie', icon: 'people' },
  { value: 'arbeit', label: 'Arbeit', icon: 'desk' },
  { value: 'freizeit', label: 'Freizeit', icon: 'sun' },
  { value: 'sonstiges', label: 'Sonstiges', icon: 'calendar' },
];

export function eventCategory(value: EventCategory | undefined) {
  return EVENT_CATEGORIES.find((c) => c.value === value) ?? EVENT_CATEGORIES[EVENT_CATEGORIES.length - 1];
}

// ---------------------------------------------------------------------------
// Kalender
// ---------------------------------------------------------------------------

/** Liegt der Termin (auch mehrtägig) an diesem Tag? */
export function onDay(e: PersonalEvent, day: string): boolean {
  const start = new Date(`${day}T00:00`);
  const end = new Date(start);
  end.setDate(end.getDate() + 1);
  const begins = new Date(e.starts_at);
  if (begins >= end) return false;
  if (begins >= start) return true;
  if (!e.ends_at) return false;
  const until = new Date(e.ends_at);
  // Ganztägig speichert Lumiknot den letzten Tag als Mitternacht (wie das Backend, organisation/services.py: ends_at >=
  // Tagesbeginn) – dieser Tag gehört noch dazu. Ein Termin mit Uhrzeit, der um 00:00 endet, dagegen nicht.
  return e.all_day ? until >= start : until > start;
}

/** Teil eines mehrtägigen Termins an diesem Tag: Anfang, Mitte oder Ende – null für eintägige Termine. So zieht der
 *  Kalender eine durchgehende Linie über alle Tage (z. B. eine Reise vom 24. bis 26.). */
export type SpanPart = 'start' | 'mid' | 'end';
export function spanPart(e: PersonalEvent, day: string): SpanPart | null {
  if (!onDay(e, day)) return null;
  const d = parseDay(day);
  const prev = new Date(d.getFullYear(), d.getMonth(), d.getDate() - 1);
  const next = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1);
  const before = onDay(e, localDay(prev));
  const after = onDay(e, localDay(next));
  if (!before && !after) return null;
  return before && after ? 'mid' : before ? 'end' : 'start';
}

export function eventsOn(events: PersonalEvent[], day: string): PersonalEvent[] {
  // Bei gleichem Beginn zuerst der längere Termin – so liegt ein mehrtägiger Balken an jedem seiner Tage in derselben Zeile
  const length = (e: PersonalEvent) => (e.ends_at ? new Date(e.ends_at).getTime() - new Date(e.starts_at).getTime() : 0);
  return events.filter((e) => onDay(e, day)).sort((a, b) => a.starts_at.localeCompare(b.starts_at) || length(b) - length(a));
}

export interface CalendarDay {
  key: string;
  number: number;
  outside: boolean;
  today: boolean;
  events: PersonalEvent[];
}

/** Sechs Wochen ab dem Montag vor dem Monatsersten. */
export function monthGrid(month: Date, events: PersonalEvent[], today: Date = new Date()): CalendarDay[] {
  const start = new Date(month.getFullYear(), month.getMonth(), 1);
  start.setDate(start.getDate() - ((start.getDay() + 6) % 7));
  const todayKey = localDay(today);
  return Array.from({ length: 42 }, (_, i) => {
    const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
    const key = localDay(d);
    return { key, number: d.getDate(), outside: d.getMonth() !== month.getMonth(), today: key === todayKey, events: eventsOn(events, key) };
  });
}


/** Termine im Zeitraum, wiederkehrende einmal pro Vorkommen — dieselben Regeln wie backend
 * organisation/services.py events_between (für die Demo; die echte API liefert das fertig). */
/** Demo und Vorschau: Serien im Zeitraum einmal pro Vorkommen (wie das Backend, nur ohne Zeitzonen-Feinheiten). Einfache
 *  Rhythmen und – seit Planner Phase 05 – eigene Regeln (FREQ, INTERVAL, BYDAY bei WEEKLY, COUNT, UNTIL). Ausnahmen
 *  (`exceptions`, Schlüssel = ursprünglicher Beginn als ISO) sagen ein Vorkommen ab oder ändern es. */
export function expandEvents(
  events: PersonalEvent[],
  start: string,
  end: string,
  exceptions: ReadonlyMap<string, { id: number; cancelled?: boolean; title?: string | null; starts_at?: string | null; ends_at?: string | null; location?: string | null }> = new Map(),
): PersonalEvent[] {
  const lower = new Date(`${start}T00:00`);
  const upper = new Date(`${end}T00:00`);
  upper.setDate(upper.getDate() + 1);
  const touches = (from: Date, to: Date | null) => from < upper && (from >= lower || (!!to && to >= lower));
  const rows: PersonalEvent[] = [];
  for (const e of events) {
    const first = new Date(e.starts_at);
    const length = e.ends_at ? new Date(e.ends_at).getTime() - first.getTime() : null;
    if (!e.recurrence) {
      if (touches(first, e.ends_at ? new Date(e.ends_at) : null)) rows.push(e);
      continue;
    }
    for (const at of seriesStarts(e, first, upper)) {
      const key = at.toISOString();
      const ex = exceptions.get(`${e.id}|${key}`);
      if (ex?.cancelled) continue;
      const begin = ex?.starts_at ? new Date(ex.starts_at) : at;
      const until = ex?.ends_at ? new Date(ex.ends_at) : length !== null ? new Date(begin.getTime() + length) : null;
      if (touches(begin, until)) {
        rows.push({
          ...e, starts_at: begin.toISOString(), ends_at: until ? until.toISOString() : null, series_starts_at: e.starts_at,
          original_start: key, exception_id: ex?.id ?? null,
          ...(ex?.title ? { title: ex.title } : {}), ...(ex?.location != null ? { location: ex.location } : {}),
        });
      }
    }
  }
  return rows.sort((a, b) => a.starts_at.localeCompare(b.starts_at) || a.id - b.id);
}

const BYDAY = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];

/** Beginne einer Serie bis `upper` (höchstens 800 Schritte, nie unbegrenzt). */
function seriesStarts(e: PersonalEvent, first: Date, upper: Date): Date[] {
  let freq: 'DAILY' | 'WEEKLY' | 'MONTHLY' | 'YEARLY' = 'DAILY';
  let interval = 1;
  let days: string[] = [];
  let count = Infinity;
  let until: Date | null = null;
  if (e.recurrence === 'custom') {
    const map = new Map((e.rrule ?? '').split(';').filter(Boolean).map((p) => p.split('=') as [string, string]));
    freq = (map.get('FREQ') as typeof freq) ?? 'DAILY';
    interval = Number(map.get('INTERVAL') ?? 1);
    days = map.get('BYDAY')?.split(',') ?? [];
    count = map.has('COUNT') ? Number(map.get('COUNT')) : Infinity;
    const u = map.get('UNTIL');
    until = u ? new Date(`${u.slice(0, 4)}-${u.slice(4, 6)}-${u.slice(6, 8)}T23:59:59Z`) : null;
  } else if (e.recurrence) {
    freq = ({ daily: 'DAILY', weekly: 'WEEKLY', monthly: 'MONTHLY', yearly: 'YEARLY' } as const)[e.recurrence];
  }
  const out: Date[] = [];
  const push = (at: Date) => {
    if (at < first || out.length >= count || (until && at > until)) return false;
    out.push(at);
    return true;
  };
  for (let i = 0; i < 800; i++) {
    const at = new Date(first);
    if (freq === 'DAILY') at.setDate(first.getDate() + interval * i);
    else if (freq === 'WEEKLY') {
      at.setDate(first.getDate() + 7 * interval * i);
      if (days.length) {
        // Woche ab Montag; alle gewählten Tage dieser Woche
        const monday = new Date(at);
        monday.setDate(at.getDate() - ((at.getDay() + 6) % 7));
        if (monday >= upper) break;
        for (let k = 0; k < 7; k++) {
          const d = new Date(monday);
          d.setDate(monday.getDate() + k);
          if (days.includes(BYDAY[d.getDay()]) && d < upper) push(d);
        }
        if (out.length >= count || (until && at > until)) break;
        continue;
      }
    } else {
      const day = first.getDate();
      at.setDate(1);
      at.setMonth(first.getMonth() + (freq === 'YEARLY' ? 12 : 1) * interval * i);
      at.setDate(Math.min(day, new Date(at.getFullYear(), at.getMonth() + 1, 0).getDate()));
    }
    if (at >= upper || out.length >= count || (until && at > until)) break;
    push(at);
  }
  return out;
}

/** Erster und letzter Tag des sichtbaren Monatsrasters (sechs Wochen ab Montag). */
export function gridRange(month: Date): { start: string; end: string } {
  const grid = monthGrid(month, []);
  return { start: grid[0].key, end: grid[grid.length - 1].key };
}

/** Die sieben Tage (Mo–So) der Woche, in der `day` liegt. */
export function weekOf(day: string): string[] {
  const monday = parseDay(calendarWeek(day).start);
  return Array.from({ length: 7 }, (_, i) => localDay(new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + i)));
}

const hhmm = (iso: string) => {
  const d = new Date(iso);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};

/** „16:00 – 16:45“, „16:00“ oder „Ganztägig“. */
export function timeRange(e: PersonalEvent): string {
  if (e.all_day) return 'Ganztägig';
  return e.ends_at ? `${hhmm(e.starts_at)} – ${hhmm(e.ends_at)}` : hhmm(e.starts_at);
}

export function startTime(e: PersonalEvent): string {
  return e.all_day ? 'Ganztägig' : hhmm(e.starts_at);
}

export function endTime(e: PersonalEvent): string {
  return e.ends_at ? hhmm(e.ends_at) : '';
}

/** „Mittwoch, 12. März 2025“. */
export function longDay(day: string): string {
  return parseDay(day).toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
}

/** „Do, 13.03.“ */
export function shortDay(day: string): string {
  const d = parseDay(day);
  return `${WEEKDAY_SHORT[d.getDay()]}, ${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}.`;
}

/** „Mi, 14. Mai“. */
export function weekdayDay(day: string): string {
  const d = parseDay(day);
  return `${WEEKDAY_SHORT[d.getDay()]}, ${d.getDate()}. ${MONTH_SHORT[d.getMonth()]}`;
}

/** „Heute“ / „Morgen“ / „Do, 13.03.“ für Listen. */
export function dayWord(day: string, now: Date = new Date()): string {
  const today = localDay(now);
  const tomorrow = localDay(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1));
  if (day === today) return 'Heute';
  if (day === tomorrow) return 'Morgen';
  return shortDay(day);
}

// ---------------------------------------------------------------------------
// Aufgaben
// ---------------------------------------------------------------------------

const daysUntil = (day: string, now: Date) =>
  Math.round((parseDay(day).getTime() - parseDay(localDay(now)).getTime()) / 86_400_000);

/** Ansichten im Reiter Aufgaben. */
export type TaskView = 'all' | 'today' | 'overdue' | 'recurring' | 'done';
export const TASK_VIEWS: { key: TaskView; label: string }[] = [
  { key: 'all', label: 'Alle' },
  { key: 'today', label: 'Heute' },
  { key: 'overdue', label: 'Überfällig' },
  { key: 'recurring', label: 'Wiederkehrend' },
  { key: 'done', label: 'Erledigt' },
];

export const isRecurring = (t: PersonalTask) => !!(t.recurrence_days || t.recurrence_months);

/** Aufgaben einer Ansicht, nach Fälligkeit sortiert (ohne Datum zuletzt). „Alle“ = alle offenen. */
export function filterTasks(tasks: PersonalTask[], view: TaskView, now: Date = new Date()): PersonalTask[] {
  const today = localDay(now);
  const open = (t: PersonalTask) => t.status !== 'DONE';
  const pick: Record<TaskView, (t: PersonalTask) => boolean> = {
    all: open,
    today: (t) => open(t) && t.due_date === today,
    overdue: (t) => open(t) && !!t.due_date && t.due_date < today,
    recurring: (t) => open(t) && isRecurring(t),
    done: (t) => !open(t),
  };
  const list = tasks.filter(pick[view]);
  if (view === 'done') return list.sort((a, b) => (b.updated_at ?? '').localeCompare(a.updated_at ?? ''));
  return list.sort(
    (a, b) =>
      (a.due_date ?? '9999').localeCompare(b.due_date ?? '9999') ||
      (a.due_time ?? '99').localeCompare(b.due_time ?? '99') ||
      a.id - b.id,
  );
}

/** Gliederung der Aufgabenliste: nach Fälligkeit (Überfällig · Heute · Morgen · Nächste 7 Tage · Später · Ohne
 * Datum) oder nach Projekt (ohne Projekt zuletzt). Leere Gruppen fallen weg; die Reihenfolge in einer Gruppe bleibt. */
export type TaskGrouping = 'day' | 'project';
export function groupTaskList(
  tasks: readonly PersonalTask[],
  by: TaskGrouping,
  now: Date = new Date(),
): { key: string; label: string; late: boolean; tasks: PersonalTask[] }[] {
  const groups = new Map<string, { key: string; label: string; late: boolean; tasks: PersonalTask[] }>();
  const add = (key: string, label: string, t: PersonalTask, late = false) => {
    if (!groups.has(key)) groups.set(key, { key, label, late, tasks: [] });
    groups.get(key)!.tasks.push(t);
  };
  if (by === 'project') {
    for (const t of tasks) {
      const name = t.project?.trim();
      add(name ? `p:${name.toLocaleLowerCase('de')}` : 'none', name || 'Ohne Projekt', t);
    }
    return [...groups.values()].sort((a, b) => Number(a.key === 'none') - Number(b.key === 'none') || a.label.localeCompare(b.label, 'de'));
  }
  const order = ['late', 'today', 'tomorrow', 'week', 'later', 'none'];
  for (const t of tasks) {
    if (!t.due_date) add('none', 'Ohne Datum', t);
    else {
      const d = daysUntil(t.due_date, now);
      if (d < 0 && t.status !== 'DONE') add('late', 'Überfällig', t, true);
      else if (d <= 0) add('today', 'Heute', t);
      else if (d === 1) add('tomorrow', 'Morgen', t);
      else if (d <= 7) add('week', 'Nächste 7 Tage', t);
      else add('later', 'Später', t);
    }
  }
  return [...groups.values()].sort((a, b) => order.indexOf(a.key) - order.indexOf(b.key));
}

export const REPEAT_LABEL: Record<string, string> = {
  daily: 'Täglich',
  weekly: 'Wöchentlich',
  monthly: 'Monatlich',
  yearly: 'Jährlich',
  custom: 'Wiederkehrend',
};

/** „Heute, 16:00“, „Morgen“, „Fr., 25. Apr.“, „12. Apr.“ (überfällig), „Ohne Datum“. */
export function taskDue(task: PersonalTask, now: Date = new Date()): { text: string; late: boolean } {
  if (!task.due_date) return { text: 'Ohne Datum', late: false };
  const days = daysUntil(task.due_date, now);
  const d = parseDay(task.due_date);
  const time = task.due_time ? `, ${task.due_time.slice(0, 5)}` : '';
  const late = days < 0 && task.status !== 'DONE';
  if (days === 0) return { text: `Heute${time}`, late };
  if (days === 1) return { text: `Morgen${time}`, late };
  if (days > 1 && days <= 7) return { text: `${WEEKDAY_SHORT[d.getDay()]}., ${d.getDate()}. ${MONTH_SHORT[d.getMonth()]}`, late };
  return { text: `${d.getDate()}. ${MONTH_SHORT[d.getMonth()]}`, late };
}

// ---------------------------------------------------------------------------
// Notizen
// ---------------------------------------------------------------------------

/** Die ersten Zeilen einer Notiz als Vorschau – als Klartext, ohne Markdown-Zeichen (Planner Phase 07). */
export function noteLines(note: Pick<PersonalNote, 'body' | 'body_format'>, max = 3): string[] {
  return noteText(note.body ?? '', note.body_format).split('\n').map((l) => l.trim()).filter(Boolean).slice(0, max);
}

/** Titel einer Notiz — ohne Titel die erste Zeile des Inhalts. */
export function noteTitle(note: Pick<PersonalNote, 'title' | 'body' | 'body_format'>): string {
  return note.title.trim() || noteLines(note, 1)[0]?.replace(/^(\[[ x]\]|•|\d+\.) /, '') || 'Ohne Titel';
}

/** „Heute“, „Gestern“, „02.10.2026“ — zuletzt bearbeitet. */
export function noteEdited(iso: string, now: Date = new Date()): string {
  const day = localDay(new Date(iso));
  if (day === localDay(now)) return 'Heute';
  if (day === localDay(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1))) return 'Gestern';
  const [y, m, d] = day.split('-');
  return `${d}.${m}.${y}`;
}

/** „Heute, 09:14“, „Gestern, 16:42“, „Sa, 10. Mai“. */
export function editedAt(iso: string, now: Date = new Date()): string {
  const d = new Date(iso);
  const day = localDay(d);
  const time = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  if (day === localDay(now)) return `Heute, ${time}`;
  if (day === localDay(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1))) return `Gestern, ${time}`;
  return weekdayDay(day);
}
