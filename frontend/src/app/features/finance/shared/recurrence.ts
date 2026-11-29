import { RuleFrequency } from '../data/private-finance-api.service';

/**
 * Vorkommen wiederkehrender Zahlungen — dieselbe Regel wie `backend/finanzen/recurrence.py` (für das Demo-Backend und
 * Anzeigen): Ein Ankertag, den der Monat nicht hat, fällt auf dessen letzten Tag; der nächste Monat kehrt zum Ankertag
 * zurück (n-tes Vorkommen vom Anker aus). Reine Datumsrechnung auf JJJJ-MM-TT, ohne Zeitzonen.
 */
const MONTHS: Record<Exclude<RuleFrequency, 'WEEKLY' | 'ONCE'>, number> = { MONTHLY: 1, QUARTERLY: 3, HALF_YEARLY: 6, YEARLY: 12 };

function parts(iso: string): [number, number, number] {
  return [Number(iso.slice(0, 4)), Number(iso.slice(5, 7)), Number(iso.slice(8, 10))];
}
function iso(y: number, m: number, d: number): string {
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}
function daysIn(y: number, m: number): number {
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

export function addMonths(anchor: string, months: number): string {
  const [y, m, d] = parts(anchor);
  const total = m - 1 + months;
  const year = y + Math.floor(total / 12);
  const month = (((total % 12) + 12) % 12) + 1;
  return iso(year, month, Math.min(d, daysIn(year, month)));
}

export function addDays(anchor: string, days: number): string {
  const [y, m, d] = parts(anchor);
  const date = new Date(Date.UTC(y, m - 1, d + days));
  return iso(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate());
}

/** Fälligkeiten von `from` bis `to` (beide eingeschlossen), höchstens bis `end` (eingeschlossen). */
export function occurrenceDates(frequency: RuleFrequency, anchor: string, end: string | null, from: string, to: string): string[] {
  const out: string[] = [];
  if (frequency === 'ONCE') return anchor >= from && anchor <= to && (!end || anchor <= end) ? [anchor] : [];
  for (let n = 0; n < 5000; n++) {
    const day = frequency === 'WEEKLY' ? addDays(anchor, 7 * n) : addMonths(anchor, MONTHS[frequency] * n);
    if (day > to || (end && day > end)) break;
    if (day >= from) out.push(day);
  }
  return out;
}

/** Die nächste Fälligkeit ab `from` (eingeschlossen) oder null, wenn die Regel vorher endet. */
export function nextOccurrence(frequency: RuleFrequency, anchor: string, end: string | null, from: string): string | null {
  return occurrenceDates(frequency, anchor, end, from, addMonths(from, 13))[0] ?? null;
}
