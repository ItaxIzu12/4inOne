import { IconName } from '../../../shared/ui/icons/app-icon';
import { calendarWeek } from '../../../shared/utils/dates/calendar-week';
import { Id, TaskDto, TaskPriority, TaskRoom } from '../data/household-api.service';
import { addDaysIso, daysUntil, isoDate } from './household-logic';

/**
 * Anzeigeregeln des Aufgaben-Reiters — reine Funktionen, damit sie einzeln
 * testbar sind. Räume und Prioritäten spiegeln backend haushalt/models.py.
 */

export const ROOMS: { value: Exclude<TaskRoom, ''>; label: string; icon: IconName }[] = [
  { value: 'kueche', label: 'Küche', icon: 'utensils' },
  { value: 'bad', label: 'Badezimmer', icon: 'bath' },
  { value: 'wohnzimmer', label: 'Wohnzimmer', icon: 'sofa' },
  { value: 'schlafzimmer', label: 'Schlafzimmer', icon: 'bed' },
  { value: 'kinderzimmer', label: 'Kinderzimmer', icon: 'blocks' },
  { value: 'waschkueche', label: 'Waschküche', icon: 'washer' },
  { value: 'flur', label: 'Flur', icon: 'door' },
  { value: 'arbeitszimmer', label: 'Arbeitszimmer', icon: 'desk' },
  { value: 'aussen', label: 'Außenbereich', icon: 'tree' },
  { value: 'alle', label: 'Alle Räume', icon: 'household' },
];

/** Was eine Aufgabe oder ein Gerät über seinen Raum mitbringt (Haushalt V2: Verweis plus Textspiegel). */
export interface RoomCarrier {
  room: TaskRoom | string;
  room_id?: Id | null;
  room_name?: string | null;
  room_icon?: string | null;
}
export interface RoomInfo {
  /** Stabiler Schlüssel für Gruppen und Filter: `id:<Raum-Id>`, sonst der alte Schlüssel ('alle' = alle Räume). */
  key: string;
  label: string;
  icon: IconName;
  /** Vorbelegte Räume in ihrer bekannten Reihenfolge, eigene danach. */
  order: number;
}
const ROOM_ICON_NAMES = new Set<string>(ROOMS.map((r) => r.icon));

export function roomKey(id: Id): string {
  return `id:${id}`;
}

/** Raum einer Aufgabe/eines Geräts — der Stammdaten-Raum (`room_id`) zählt, der alte Schlüssel nur als Rückfall. */
export function room(item: RoomCarrier | null | undefined): RoomInfo | null {
  if (!item) return null;
  const legacyIndex = ROOMS.findIndex((r) => r.value === item.room);
  const legacy = legacyIndex >= 0 ? ROOMS[legacyIndex] : null;
  if (item.room_id != null) {
    const icon = item.room_icon && ROOM_ICON_NAMES.has(item.room_icon) ? (item.room_icon as IconName) : (legacy?.icon ?? 'household');
    return { key: roomKey(item.room_id), label: item.room_name ?? legacy?.label ?? 'Raum', icon, order: legacy ? legacyIndex : ROOMS.length };
  }
  // „Alle Räume“ steht hinter allen einzelnen Räumen.
  return legacy ? { key: legacy.value, label: legacy.label, icon: legacy.icon, order: legacy.value === 'alle' ? 1000 : legacyIndex } : null;
}

export const PRIORITIES: { value: TaskPriority; label: string }[] = [
  { value: 'hoch', label: 'Hoch' },
  { value: 'mittel', label: 'Normal' },
  { value: 'niedrig', label: 'Niedrig' },
];
export const PRIORITY_LABEL: Record<TaskPriority, string> = { hoch: 'Hoch', mittel: 'Normal', niedrig: 'Niedrig' };

const SHORT = new Intl.DateTimeFormat('de-DE', { day: 'numeric', month: 'long' });
const WITH_DAY = new Intl.DateTimeFormat('de-DE', { weekday: 'short', day: 'numeric', month: 'short' });

function parse(iso: string): Date {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d);
}

/** „Gestern“ / „Heute“ / „Morgen“ / „Do, 14. März“ (diese Woche, Monat kurz) / „12. März“. */
export function dueLabel(task: TaskDto, today: Date = new Date()): { text: string; tone: 'late' | 'today' | 'plain' } {
  if (!task.due_date) return { text: 'Ohne Datum', tone: 'plain' };
  const days = daysUntil(task.due_date, today);
  const date = parse(task.due_date);
  if (days === -1) return { text: 'Gestern', tone: 'late' };
  if (days < 0) return { text: SHORT.format(date), tone: 'late' };
  if (days === 0) return { text: 'Heute', tone: 'today' };
  if (days === 1) return { text: 'Morgen', tone: 'plain' };
  // „Mi, 7. Okt.“ — kurz genug für die Handy-Zeile
  if (days <= 7) return { text: WITH_DAY.format(date).replace('.,', ','), tone: 'plain' };
  return { text: SHORT.format(date), tone: 'plain' };
}

/** „5 Min.“ / „1 Std.“ / „1 Std. 30 Min.“ */
export function durationLabel(minutes: number | null): string {
  if (!minutes) return '';
  if (minutes < 60) return `${minutes} Min.`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest ? `${hours} Std. ${rest} Min.` : `${hours} Std.`;
}

/** „Jonas Schneider“ → „JS“, „Anna“ → „AN“. */
export function initials(name: string | null): string {
  if (!name) return '';
  const parts = name.trim().split(/\s+/);
  return (parts.length > 1 ? parts[0][0] + parts[parts.length - 1][0] : parts[0].slice(0, 2)).toUpperCase();
}

/** Farbe eines Personenkreises: abwechselnd blau oder coral, stabil pro Name. */
export function avatarTone(name: string | null): 'blue' | 'rose' {
  if (!name) return 'blue';
  let sum = 0;
  for (const char of name) sum += char.charCodeAt(0);
  return sum % 2 === 0 ? 'blue' : 'rose';
}

export interface TaskFilters {
  status: '' | 'overdue' | 'today' | 'week' | 'done';
  /** '' = alle, 'none' = ohne Raum, sonst RoomInfo.key. */
  room: string;
  person: '' | 'none' | string;
  priority: '' | TaskPriority;
}
export const NO_FILTERS: TaskFilters = { status: '', room: '', person: '', priority: '' };

/** Raum, Person und Priorität filtern; „Status“ wählt die Fälligkeitsgruppe (Erledigt lädt der Reiter selbst). */
export function filterTasks(tasks: TaskDto[], filters: TaskFilters, today: Date = new Date()): TaskDto[] {
  return tasks.filter((t) => {
    if (filters.room === 'none' ? room(t) !== null : filters.room && room(t)?.key !== filters.room) return false;
    if (filters.person === 'none' ? t.assigned_to !== null : filters.person && String(t.assigned_to) !== filters.person)
      return false;
    if (filters.priority && t.priority !== filters.priority) return false;
    if (filters.status && filters.status !== 'done') {
      const days = t.due_date ? daysUntil(t.due_date, today) : null;
      if (filters.status === 'overdue' && !(days !== null && days < 0)) return false;
      if (filters.status === 'today' && days !== 0) return false;
      if (filters.status === 'week' && !(days !== null && days >= 0 && t.due_date! <= calendarWeek(isoDate(today)).end)) return false;
    }
    return true;
  });
}

/** Abstand einer Wiederholung in Tagen (ungefähr bei Monaten); null = einmalige Aufgabe. */
function intervalDays(task: Pick<TaskDto, 'recurrence' | 'recurrence_days' | 'recurrence_months'>): number | null {
  if (task.recurrence_days) return task.recurrence_days;
  if (task.recurrence_months) return task.recurrence_months * 30;
  const simple: Record<string, number> = { daily: 1, weekly: 7, monthly: 30, yearly: 365 };
  return task.recurrence ? (simple[task.recurrence] ?? null) : null;
}
/** So viele Tage vor dem Termin darf eine Routine schon abgehakt werden. */
export const EARLY_DAYS = 2;
/**
 * H1 – Vorzeitig abhaken: Einmalige Aufgaben jederzeit. Routinen bis zu zwei Tage vor dem Termin, aber nie so früh,
 * dass derselbe Termin nach dem Abhaken schon wieder abhakbar wäre (tägliche Routine: nur am Tag selbst) – so kann
 * man sich keine Erledigungen „vorarbeiten“.
 */
export function notYetCompletable(task: Pick<TaskDto, 'due_date' | 'recurrence' | 'recurrence_days' | 'recurrence_months'>, today: Date = new Date()): boolean {
  if (!task.due_date) return false;
  const interval = intervalDays(task);
  if (interval === null) return false;
  const early = Math.max(0, Math.min(EARLY_DAYS, interval - 1));
  return task.due_date > addDaysIso(early, today);
}
