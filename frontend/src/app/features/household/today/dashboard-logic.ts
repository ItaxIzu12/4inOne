import { IconName } from '../../../shared/ui/icons/app-icon';
import { HomePreparation } from '../../../shared/features/connections/home-links-api.service';
import { DashboardContracts, DashboardInventory, DashboardPantryItem, DashboardRoom } from '../data/dashboard.models';
import { Id } from '../data/household-api.service';
import { fromNow } from '../shared/contracts-logic';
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

/** Eine Zeile „Im Blick“ (V3): was demnächst Aufmerksamkeit braucht, mit genau einem Ziel. */
export type AttentionRow = { key: string; icon: IconName; title: string; text: string; late: boolean } & (
  | { kind: 'pantry'; item: DashboardPantryItem }
  | { kind: 'item'; entryId: Id }
  | { kind: 'contracts' }
  | { kind: 'trip'; tripId: Id }
);

/** Kurzform von pantryLine: „Verbrauchsdatum war gestern · Kühlschrank“, „MHD in 2 Tagen · Kühlschrank“. */
function pantryShort(item: DashboardPantryItem, today: string): string {
  const expiry = item.next_expiry;
  const [y, m, d] = today.split('-').map(Number);
  const where = item.locations.length ? ` · ${item.locations.join(', ')}` : '';
  if (!expiry || !item.states.some((s) => s === 'verbrauch_ueberschritten' || s === 'mhd_ueberschritten' || s === 'bald')) return pantryLine(item, today);
  return `${expiry.kind === 'verbrauch' ? 'Verbrauchsdatum' : 'MHD'} ${expiry.date < today ? 'war ' : ''}${fromNow(expiry.date, new Date(y, m - 1, d))}${where}`;
}

/**
 * „Im Blick“ (V3): Vorräte, Wartung, Garantien, Kündigungsfristen und Reisevorbereitung in einer Reihenfolge nach
 * Dringlichkeit. Nur was das Dashboard schon meldet; hier wird nichts nachgerechnet.
 */
export function attentionRows(
  source: { pantry: DashboardPantryItem[]; inventory: DashboardInventory | null; contracts: DashboardContracts | null; trips: readonly HomePreparation[] },
  today: string,
): AttentionRow[] {
  const rows: { rank: number; row: AttentionRow }[] = [];
  const pantryRank: Record<string, number> = { verbrauch_ueberschritten: 0, mhd_ueberschritten: 2, bald: 3, leer: 6, niedrig: 7 };
  for (const item of source.pantry) {
    const rank = Math.min(...item.states.map((s) => pantryRank[s]));
    if (rank >= 6 && item.on_list) continue; // steht schon auf dem Einkaufszettel
    rows.push({ rank, row: { key: `v${item.id}`, kind: 'pantry', item, icon: 'fridge', title: item.name, text: pantryShort(item, today), late: rank === 0 } });
  }
  for (const m of source.inventory?.maintenance ?? []) {
    rows.push({ rank: m.days < 0 ? 1 : m.days <= 14 ? 4 : 8, row: { key: `w${m.id}`, kind: 'item', entryId: m.entry_id, icon: 'wrench', title: m.title, text: `${m.entry_name} · ${m.days < 0 ? 'Überfällig' : fromNow(m.next_due)}`, late: m.days < 0 } });
  }
  for (const c of source.inventory?.coverages ?? []) {
    const what = c.kind === 'garantie' ? 'Garantie' : c.kind === 'gewaehrleistung' ? 'Gewährleistung' : c.title || 'Frist';
    rows.push({ rank: c.days_left <= 14 ? 5 : 9, row: { key: `g${c.id}`, kind: 'item', entryId: c.entry_id, icon: 'package', title: c.entry_name, text: `${what} endet ${fromNow(c.end_date)}`, late: false } });
  }
  const expiring = source.contracts?.expiring ?? 0;
  if (expiring) {
    rows.push({ rank: 3.5, row: { key: 'vertraege', kind: 'contracts', icon: 'finance', title: expiring === 1 ? '1 Vertrag bald kündbar' : `${expiring} Verträge bald kündbar`, text: 'Frist in den nächsten 30 Tagen', late: false } });
  }
  for (const t of source.trips) {
    if (t.open) rows.push({ rank: 4.5, row: { key: `r${t.trip_id}`, kind: 'trip', tripId: t.trip_id, icon: 'travel', title: t.title, text: `Reisevorbereitung · ${t.open === 1 ? '1 Aufgabe' : `${t.open} Aufgaben`} offen`, late: false } });
  }
  rows.sort((a, b) => a.rank - b.rank);
  // Überfälliges zuerst, danach aus jedem Bereich das Dringendste: fünf Vorräte sollen den Vertrag nicht verdrängen
  const seen = new Set<string>();
  const first = rows.filter(({ rank, row }) => {
    const fresh = !seen.has(row.kind);
    seen.add(row.kind);
    return rank <= 1 || fresh;
  });
  return [...first, ...rows.filter((r) => !first.includes(r))].map((r) => r.row);
}
