/** Unterbereich in Haushalt › Zuhause (Reiter-übergreifend genutzt: Heute verlinkt dorthin). */
export type ZuhauseSection = 'geraete' | 'vertraege';

import { IconName } from '../../../shared/ui/icons/app-icon';
import { DeadlineDto, FolderEntryDto, MemberLoadDto, TaskDto } from '../data/household-api.service';
import { ROOMS, RoomInfo, durationLabel, room } from './tasks-logic';
import { daysUntil, isoDate } from './household-logic';

/**
 * „Dein Zuhause, Raum für Raum“ (Haushalt › Heute und Aufgaben): reine Rechnungen aus den echten Aufgaben —
 * nichts geschätzt. Räume kommen aus den Stammdaten (room_id, Haushalt V2); ohne Raum oder „Alle Räume“ zählt eine
 * Aufgabe zu keinem Raum.
 */

/** Wie dringend ein Raum gerade ist — 3 überfällig · 2 heute fällig · 1 bald (≤ 3 Tage) · 0 nichts Dringendes. */
export type RoomLevel = 0 | 1 | 2 | 3;

export interface RoomState {
  /** RoomInfo.key — für den Filter im Aufgaben-Reiter. */
  room: string;
  label: string;
  icon: IconName;
  /** Offene Aufgaben in diesem Raum (ohne pausierte). */
  open: number;
  level: RoomLevel;
  /** In Worten, nie nur über Farbe: „1 überfällig“, „2 heute“, „in 3 Tagen“, „nichts fällig“. */
  text: string;
}

/** Räume mit offenen Aufgaben, dringendste zuerst (bei Gleichstand nach Name). */
export function roomStates(tasks: readonly TaskDto[], today: Date = new Date()): RoomState[] {
  const result: RoomState[] = [];
  const rooms = new Map<string, { info: RoomInfo; tasks: TaskDto[] }>();
  for (const t of tasks) {
    const info = room(t);
    if (!info || info.key === 'alle' || t.is_done || t.is_paused) continue;
    if (!rooms.has(info.key)) rooms.set(info.key, { info, tasks: [] });
    rooms.get(info.key)!.tasks.push(t);
  }
  for (const { info: r, tasks: inRoom } of rooms.values()) {
    const days = inRoom.filter((t) => t.due_date).map((t) => daysUntil(t.due_date!, today));
    const overdue = days.filter((d) => d < 0).length;
    const dueToday = days.filter((d) => d === 0).length;
    const soon = days.filter((d) => d > 0).sort((a, b) => a - b)[0];
    const level: RoomLevel = overdue ? 3 : dueToday ? 2 : soon !== undefined && soon <= 3 ? 1 : 0;
    const text = overdue
      ? `${overdue} überfällig`
      : dueToday
        ? `${dueToday} heute`
        : soon === 1
          ? 'morgen'
          : soon !== undefined
            ? `in ${soon} Tagen`
            : 'nichts fällig';
    result.push({ room: r.key, label: r.label, icon: r.icon, open: inRoom.length, level, text });
  }
  return result.sort((a, b) => b.level - a.level || a.label.localeCompare(b.label, 'de'));
}

/** Aufgaben, die heute anstehen (überfällig oder heute fällig, nicht pausiert). */
export function dueNow(tasks: readonly TaskDto[], today: Date = new Date()): TaskDto[] {
  return tasks.filter((t) => !t.is_done && !t.is_paused && !!t.due_date && daysUntil(t.due_date, today) <= 0);
}

/** Geschätzte Zeit für das, was heute ansteht — nur aus eingetragenen Dauern; „“ wenn keine eingetragen ist. */
export function minutesLabel(tasks: readonly TaskDto[]): string {
  const total = tasks.reduce((sum, t) => sum + (t.duration_minutes ?? 0), 0);
  return total ? `ca. ${durationLabel(total)}` : '';
}

/** Heute schon Erledigtes: einmalige erledigte Aufgaben und Serien, die heute abgehakt wurden (last_done_at).
 * last_done_at ist ein Zeitstempel (UTC) — verglichen wird der lokale Kalendertag, sonst fiele eine Erledigung
 * kurz nach Mitternacht auf „gestern“. */
export function doneToday(tasks: readonly TaskDto[], today: Date = new Date()): number {
  const day = isoDate(today);
  const localDay = (stamp: string) => {
    const date = new Date(stamp);
    return Number.isNaN(date.getTime()) ? '' : isoDate(date);
  };
  return new Set(tasks.filter((t) => t.last_done_at && localDay(t.last_done_at) === day).map((t) => t.id)).size;
}

/** Wer hat diesen Monat wie viel erledigt — nur bei mehreren Personen, sonst null (allein kein Familien-Ton). */
export function fairness(members: readonly MemberLoadDto[]): { text: string; parts: { name: string; count: number; share: number }[] } | null {
  if (members.length < 2) return null;
  const total = members.reduce((sum, m) => sum + m.count, 0);
  if (!total) return null;
  const parts = members.map((m) => ({ name: m.name, count: m.count, share: Math.round((m.count / total) * 100) }));
  return { text: parts.map((p) => `${p.name} ${p.count}`).join(' · '), parts };
}

/** Gruppen der Aufgabenliste „nach Tag“. */
export type DayGroupKey = 'overdue' | 'today' | 'tomorrow' | 'week' | 'later' | 'none';
const DAY_LABEL: Record<DayGroupKey, string> = {
  overdue: 'Überfällig',
  today: 'Heute',
  tomorrow: 'Morgen',
  week: 'Diese Woche',
  later: 'Später',
  none: 'Ohne Datum',
};
export function dayGroupKey(task: TaskDto, today: Date = new Date()): DayGroupKey {
  if (!task.due_date) return 'none';
  const days = daysUntil(task.due_date, today);
  if (days < 0) return 'overdue';
  if (days === 0) return 'today';
  if (days === 1) return 'tomorrow';
  // bis einschließlich Sonntag dieser Woche
  const toSunday = (7 - ((today.getDay() + 6) % 7)) - 1;
  return days <= toSunday ? 'week' : 'later';
}

export interface TaskGroup {
  key: string;
  label: string;
  icon?: IconName;
  tasks: TaskDto[];
}

/** Gruppiert die (schon sortierte) Liste; leere Gruppen fallen weg, Reihenfolge fest. */
export function groupTasks(tasks: readonly TaskDto[], by: 'tag' | 'raum' | 'person', today: Date = new Date()): TaskGroup[] {
  const groups = new Map<string, TaskGroup>();
  const order = new Map<string, number>();
  const add = (key: string, label: string, task: TaskDto, icon?: IconName) => {
    if (!groups.has(key)) groups.set(key, { key, label, icon, tasks: [] });
    groups.get(key)!.tasks.push(task);
  };
  for (const t of tasks) {
    if (by === 'tag') {
      const key = dayGroupKey(t, today);
      add(key, DAY_LABEL[key], t);
    } else if (by === 'raum') {
      const r = room(t);
      add(r ? r.key : 'ohne', r ? r.label : 'Ohne Raum', t, r?.icon);
      if (r) order.set(r.key, r.order);
    } else {
      add(t.assigned_to_name ? `p-${t.assigned_to ?? t.assigned_to_name}` : 'p-offen', t.assigned_to_name ?? 'Noch niemand zuständig', t);
    }
  }
  const list = [...groups.values()];
  if (by === 'tag') {
    const days: string[] = ['overdue', 'today', 'tomorrow', 'week', 'later', 'none'] satisfies DayGroupKey[];
    return list.sort((a, b) => days.indexOf(a.key) - days.indexOf(b.key));
  }
  if (by === 'raum') return sortRoomGroups(list, order);
  // Personen alphabetisch, „Noch niemand zuständig“ zuletzt
  return list.sort((a, b) => (a.key === 'p-offen' ? 1 : b.key === 'p-offen' ? -1 : a.label.localeCompare(b.label, 'de')));
}

// ---------------------------------------------------------------------------
// Zuhause (Geräte und Verträge)
// ---------------------------------------------------------------------------

export interface NextDeadline {
  entry: FolderEntryDto;
  art: DeadlineDto['art'];
  date: string;
  /** „Wartung“, „Garantie endet“, „Kündigen bis“ */
  label: string;
  days: number;
}
const DEADLINE_WORD: Record<DeadlineDto['art'], string> = {
  wartung: 'Wartung',
  garantie: 'Garantie endet',
  kuendigung: 'Kündigen bis',
  laufzeit: 'Laufzeitende eintragen',
};

/** „Als Nächstes“: die nächsten Fristen (heute oder später) der laufenden Einträge, früheste zuerst. */
export function nextDeadlines(entries: readonly FolderEntryDto[], limit = 4, today: Date = new Date()): NextDeadline[] {
  const list: NextDeadline[] = [];
  for (const entry of entries) {
    if (entry.status === 'RETIRED' || entry.effective_status === 'ENDED' || entry.effective_status === 'CANCELLED') continue;
    for (const d of entry.deadlines ?? []) {
      const days = daysUntil(d.datum, today);
      if (days >= 0) list.push({ entry, art: d.art, date: d.datum, label: DEADLINE_WORD[d.art], days });
    }
  }
  return list.sort((a, b) => a.date.localeCompare(b.date) || a.entry.name.localeCompare(b.entry.name, 'de')).slice(0, limit);
}

/** Raumgruppen: vorbelegte Räume in bekannter Reihenfolge, eigene alphabetisch, „Alle Räume“, dann „Ohne Raum“ und
 * „Außer Betrieb“. */
function sortRoomGroups<T extends { key: string; label: string }>(list: T[], order: ReadonlyMap<string, number>): T[] {
  const rank = (g: T) => (g.key === 'retired' ? 1e6 + 1 : g.key === 'ohne' ? 1e6 : (order.get(g.key) ?? ROOMS.length));
  return list.sort((a, b) => rank(a) - rank(b) || a.label.localeCompare(b.label, 'de'));
}

/** Geräte nach Raum gruppiert (Reihenfolge wie ROOMS, dann „Ohne Raum“); außer Betrieb gesetzte stehen wie bisher
 * am Ende — in einer eigenen Gruppe „Außer Betrieb“. Nur sinnvoll ab zwei Gruppen. */
export function devicesByRoom(devices: readonly FolderEntryDto[]): { key: string; label: string; icon?: IconName; items: FolderEntryDto[] }[] {
  const groups = new Map<string, { key: string; label: string; icon?: IconName; items: FolderEntryDto[] }>();
  const order = new Map<string, number>();
  for (const d of devices) {
    const info = d.status === 'RETIRED' ? null : room(d);
    const r = info && info.key !== 'alle' ? info : undefined;
    if (r) order.set(r.key, r.order);
    const key = d.status === 'RETIRED' ? 'retired' : r ? r.key : 'ohne';
    const label = d.status === 'RETIRED' ? 'Außer Betrieb' : r ? r.label : 'Ohne Raum';
    if (!groups.has(key)) groups.set(key, { key, label, icon: r?.icon, items: [] });
    groups.get(key)!.items.push(d);
  }
  return sortRoomGroups([...groups.values()], order);
}
