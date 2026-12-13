import { DashboardPantryItem, DashboardRoom } from '../data/dashboard.models';
import { RoomLevel, RoomState } from '../shared/home-logic';
import { expiryText } from '../shared/pantry-rules';
import { room } from '../shared/tasks-logic';

/**
 * Reine Rechnungen der Haushaltsübersicht (Home Phase 09, docs/home/HOME_DASHBOARD.md § 4) – nur aus den gezählten
 * Werten des Dashboards, nichts geschätzt.
 */

/** Räume mit offenen Aufgaben (aus dem Aggregat des Backends), dringendste zuerst – gleiche Stufen wie home-logic. */
export function dashboardRooms(rows: readonly DashboardRoom[]): RoomState[] {
  const result: RoomState[] = [];
  for (const row of rows) {
    const info = room({ room: row.room as never, room_id: row.room_id, room_name: row.room_name, room_icon: row.room_icon });
    if (!info || info.key === 'alle') continue;
    const soon = row.next_in_days;
    const level: RoomLevel = row.overdue ? 3 : row.due_today ? 2 : soon !== null && soon <= 3 ? 1 : 0;
    const text = row.overdue
      ? `${row.overdue} überfällig`
      : row.due_today
        ? `${row.due_today} heute`
        : soon === 1
          ? 'morgen'
          : soon !== null
            ? `in ${soon} Tagen`
            : 'nichts fällig';
    result.push({ room: info.key, label: info.label, icon: info.icon, open: row.open, level, text });
  }
  return result.sort((a, b) => b.level - a.level || a.label.localeCompare(b.label, 'de'));
}

/** Tagesfortschritt in Prozent (gerundet) – null, wenn heute nichts anstand und nichts erledigt wurde. */
export function progressPercent(progress: { done: number; total: number } | undefined): number | null {
  if (!progress || progress.total <= 0) return null;
  return Math.round((Math.min(progress.done, progress.total) / progress.total) * 100);
}

/** Eine Zeile Text zum Vorrat (der Zustand steht immer in Worten, nie nur als Farbe): überschrittene/bald endende
 * Haltbarkeit, sonst aufgebraucht oder wenig da mit Menge. */
export function pantryLine(item: DashboardPantryItem, today: string): string {
  const expiry = item.next_expiry;
  const dated = expiry && item.states.some((s) => s === 'verbrauch_ueberschritten' || s === 'mhd_ueberschritten' || s === 'bald');
  const where = item.locations.length ? ` · ${item.locations.join(', ')}` : '';
  if (dated) return `${expiryText(expiry.kind, expiry.date, today)}${where}`;
  if (item.states.includes('leer')) return `Aufgebraucht${where}`;
  return `Wenig da – noch ${item.total_text}${where}`;
}
