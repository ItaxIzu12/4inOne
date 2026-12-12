import { StayType, TripBooking, TripEvent } from '../data/travel-api.service';
import { dayDiff } from './trip-time';

/**
 * Planung, Unterkünfte, Transport (05.12.2026, docs/travel/TRAVEL_PLANNING_SYSTEM.md, TRAVEL_ACCOMMODATION_SYSTEM.md,
 * TRAVEL_TRANSPORT_SYSTEM.md) – reine Logik ohne Angular: Nächte, Dauer, Überschneidungen, Reihenfolge.
 */

export const STAY_TYPE_LABELS: Record<StayType, string> = {
  HOTEL: 'Hotel',
  APARTMENT: 'Ferienwohnung',
  HOSTEL: 'Hostel',
  RYOKAN: 'Ryokan',
  PRIVATE: 'Privat',
  OTHER: 'Sonstige',
};

/** Nächte einer Unterkunft aus Check-in- und Check-out-Tag (Ortszeit) – nachvollziehbar, nie geschätzt; null ohne Ende. */
export function stayNights(b: Pick<TripBooking, 'start_date' | 'end_date'>): number | null {
  if (!b.end_date) return null;
  return Math.max(0, dayDiff(b.start_date, b.end_date));
}

/** „3 Nächte (Mo., 11. Aug. – Do., 14. Aug.)“ */
export function stayNightsText(b: Pick<TripBooking, 'start_date' | 'end_date'>): string {
  const n = stayNights(b);
  if (n === null) return '';
  const day = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString('de-DE', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
  const count = n === 0 ? 'Tagesaufenthalt' : n === 1 ? '1 Nacht' : `${n} Nächte`;
  return `${count} (${day(b.start_date)} – ${day(b.end_date!)})`;
}

/** Dauer als Text: „45 Min.“, „2 Std. 5 Min.“, „1 Tag 3 Std.“ – aus echten Zeitpunkten, Zeitzonen sind darin enthalten. */
export function durationText(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return '';
  const minutes = Math.round(ms / 60_000);
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor((minutes % 1440) / 60);
  const mins = minutes % 60;
  const parts: string[] = [];
  if (days) parts.push(days === 1 ? '1 Tag' : `${days} Tage`);
  if (hours) parts.push(`${hours} Std.`);
  if (mins && !days) parts.push(`${mins} Min.`);
  return parts.join(' ');
}

/** Dauer eines Programmpunkts mit Ende (nicht bei „ohne Uhrzeit“). */
export function eventDuration(e: Pick<TripEvent, 'starts_at' | 'ends_at' | 'untimed'>): string {
  if (e.untimed || !e.ends_at) return '';
  return durationText(new Date(e.ends_at).getTime() - new Date(e.starts_at).getTime());
}

/** Reisedauer einer Fahrt (Abfahrt → Ankunft, beide mit Uhrzeit), über Zeitzonen hinweg korrekt. */
export function travelDuration(b: Pick<TripBooking, 'starts_at' | 'ends_at' | 'start_time' | 'end_time'>): string {
  if (!b.start_time || !b.end_time || !b.ends_at) return '';
  return durationText(new Date(b.ends_at).getTime() - new Date(b.starts_at).getTime());
}

/** Ein Zeitraum im Ablauf, der sich mit anderen überschneiden kann. */
export interface Span {
  key: string;
  title: string;
  start: number;
  end: number;
}

/**
 * Überschneidungen als Hinweis, nie als Sperre: zwei Zeiträume überschneiden sich, wenn einer beginnt, bevor der andere
 * endet. Ein Zeitpunkt ohne Ende zählt, wenn er in einem anderen Zeitraum liegt. Gleiche Grenzen (Ende 12:00, Beginn
 * 12:00) sind keine Überschneidung. Ergebnis: je Schlüssel die Titel der anderen Einträge.
 */
export function overlaps(spans: Span[]): Map<string, string[]> {
  const out = new Map<string, string[]>();
  const add = (a: Span, b: Span) => out.set(a.key, [...(out.get(a.key) ?? []), b.title]);
  const sorted = [...spans].sort((a, b) => a.start - b.start || a.end - b.end);
  for (let i = 0; i < sorted.length; i++) {
    for (let j = i + 1; j < sorted.length; j++) {
      const a = sorted[i];
      const b = sorted[j];
      if (b.start >= Math.max(a.end, a.start + 1)) break;
      const aPoint = a.end <= a.start;
      const bPoint = b.end <= b.start;
      if (aPoint && bPoint) continue; // zwei Zeitpunkte zur selben Minute: legitim (Treffpunkt und Abfahrt)
      const hit = aPoint ? b.start <= a.start && a.start < b.end : bPoint ? a.start <= b.start && b.start < a.end : b.start < a.end;
      if (hit) {
        add(a, b);
        add(b, a);
      }
    }
  }
  return out;
}

/**
 * Einträge ohne Uhrzeit an einem Tag verschieben (nach oben/unten): neue Positionen 0…n−1 in der gewünschten
 * Reihenfolge; zurück kommen nur die geänderten (zum Speichern).
 */
export function moveUntimed(dayEvents: TripEvent[], id: number, direction: -1 | 1): { id: number; position: number }[] {
  const list = dayEvents.filter((e) => e.untimed).sort((a, b) => (a.position ?? 0) - (b.position ?? 0) || a.id - b.id);
  const index = list.findIndex((e) => e.id === id);
  const target = index + direction;
  if (index < 0 || target < 0 || target >= list.length) return [];
  [list[index], list[target]] = [list[target], list[index]];
  return list.map((e, position) => ({ id: e.id, position, before: e.position ?? 0 })).filter((p) => p.before !== p.position)
    .map(({ id: changed, position }) => ({ id: changed, position }));
}
