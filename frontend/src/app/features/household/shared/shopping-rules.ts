/**
 * Einkauf, Home Phase 05 (docs/home/HOME_SHOPPING_LISTS.md): Regeln, die das Backend (haushalt/shopping.py,
 * haushalt/units.py) festlegt – hier für die Demo, das Formular und offline angelegte Einträge gespiegelt.
 */
import { SectionKey } from '../data/household-api.service';

export type UnitDimension = 'COUNT' | 'MASS' | 'VOLUME';

export interface ShoppingUnit {
  key: string;
  name: string;
  symbol: string;
  dimension: UnitDimension;
  factor: number;
}

/** Standardeinheiten (haushalt/units.py SYSTEM_UNITS). Eigene Einheiten des Haushalts haben den Schlüssel `u<id>`. */
export const SYSTEM_UNITS: readonly ShoppingUnit[] = [
  { key: 'stueck', name: 'Stück', symbol: 'Stk.', dimension: 'COUNT', factor: 1 },
  { key: 'g', name: 'Gramm', symbol: 'g', dimension: 'MASS', factor: 1 },
  { key: 'kg', name: 'Kilogramm', symbol: 'kg', dimension: 'MASS', factor: 1000 },
  { key: 'ml', name: 'Milliliter', symbol: 'ml', dimension: 'VOLUME', factor: 1 },
  { key: 'l', name: 'Liter', symbol: 'l', dimension: 'VOLUME', factor: 1000 },
];

export const MAX_AMOUNT = 1_000_000;
export const MAX_QUANTITY_TEXT = 40;
export const MAX_STORE_LENGTH = 80;
export const MAX_BACKDATE_DAYS = 365;

export interface Quantity {
  /** Decimal als Text mit drei Nachkommastellen ("1.500") – wie die API. null = freier Text ohne Zahl. */
  amount: string | null;
  unit: string;
  text: string;
}
export type QuantityResult = { ok: true; value: Quantity } | { ok: false; error: string };

/** 1.5 → „1,5“, 2 → „2“. */
export function formatAmount(value: number): string {
  return String(Math.round(value * 1000) / 1000).replace('.', ',');
}

function unitByText(text: string, units: readonly ShoppingUnit[]): ShoppingUnit | undefined {
  const lowered = text.trim().toLowerCase().replace(/\.$/, '');
  return units.find((u) => [u.symbol.toLowerCase().replace(/\.$/, ''), u.name.toLowerCase(), u.key].includes(lowered));
}

function checkAmount(value: number, unit: ShoppingUnit): string | null {
  if (!Number.isFinite(value)) return 'Bitte eine Zahl als Menge angeben.';
  if (value <= 0) return 'Die Menge muss größer als 0 sein.';
  if (value > MAX_AMOUNT) return 'Die Menge ist zu groß.';
  if (Math.round(value * 1000) !== value * 1000) return 'Bitte höchstens drei Nachkommastellen angeben.';
  if (unit.dimension === 'COUNT' && Math.round(value * unit.factor * 1000) % 1000 !== 0) {
    return `„${unit.name}“ zählt ganze Stück – bitte eine passende Menge angeben.`;
  }
  return null;
}

function parseNumber(raw: string | number): number {
  return typeof raw === 'number' ? raw : Number(String(raw).trim().replace(',', '.'));
}

/**
 * Menge prüfen und vereinheitlichen (wie backend shopping.normalize_quantity):
 * Zahl (+ Einheit, sonst „Stück“) → Text wird gebildet; nur Text → „2 l“, „500 g“, „3“ werden erkannt (Text bleibt),
 * sonst freier Text ohne Zahl.
 */
export function normalizeQuantity(
  amount: string | number | null | undefined,
  unit: string,
  text: string,
  units: readonly ShoppingUnit[] = SYSTEM_UNITS,
): QuantityResult {
  const cleanText = (text ?? '').trim();
  if (amount === null || amount === undefined || String(amount).trim() === '') {
    if (unit) return { ok: false, error: 'Bitte zur Einheit auch eine Menge angeben.' };
    if (cleanText.length > MAX_QUANTITY_TEXT) return { ok: false, error: 'Die Mengenangabe ist zu lang (höchstens 40 Zeichen).' };
    const match = /^\s*(\d+(?:[.,]\d+)?)\s*([^\d\s].{0,20})?\s*$/.exec(cleanText);
    if (match) {
      const found = match[2] ? unitByText(match[2], units) : units.find((u) => u.key === 'stueck');
      const value = parseNumber(match[1]);
      if (found && checkAmount(value, found) === null) return { ok: true, value: { amount: value.toFixed(3), unit: found.key, text: cleanText } };
    }
    return { ok: true, value: { amount: null, unit: '', text: cleanText } };
  }
  const resolved = units.find((u) => u.key === (unit || 'stueck'));
  if (!resolved) return { ok: false, error: 'Diese Einheit gibt es nicht.' };
  const value = parseNumber(amount);
  const error = checkAmount(value, resolved);
  if (error) return { ok: false, error };
  return { ok: true, value: { amount: value.toFixed(3), unit: resolved.key, text: `${formatAmount(value)} ${resolved.symbol}` } };
}

/** Einkaufsdatum: nicht in der Zukunft, höchstens ein Jahr zurück (wie backend validate_purchase_date). */
export function purchaseDateError(iso: string, today: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return 'Bitte ein Datum wählen.';
  if (iso > today) return 'Das Einkaufsdatum darf nicht in der Zukunft liegen.';
  const earliest = new Date(`${today}T12:00:00`);
  earliest.setDate(earliest.getDate() - MAX_BACKDATE_DAYS);
  if (iso < earliest.toISOString().slice(0, 10)) return 'Das Einkaufsdatum darf höchstens ein Jahr zurückliegen.';
  return null;
}

// ---------------------------------------------------------------------------
// Vorschläge aus der eigenen Historie (ohne KI) – wie backend shopping.purchase_insights
// ---------------------------------------------------------------------------

export interface PurchaseInsightDto {
  name: string;
  section: SectionKey;
  /** ISO-Datum des letzten Kaufs. */
  last_bought: string;
  /** An so vielen verschiedenen Tagen gekauft. */
  times: number;
  /** Nur „wieder fällig“: üblicher Abstand und Tage seit dem letzten Kauf. */
  interval_days?: number;
  days_since?: number;
}
export interface PurchaseInsights {
  recent: PurchaseInsightDto[];
  frequent: PurchaseInsightDto[];
  due_again: PurchaseInsightDto[];
}

export const INSIGHT_LIMIT = 8;
export const DUE_MIN_PURCHASES = 3;

function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86_400_000);
}

function median(values: number[]): number {
  const sorted = [...values].sort((x, y) => x - y);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

/** Python round() rundet .5 zur geraden Zahl – gleich halten, damit Demo und Backend dieselben Abstände zeigen. */
function bankersRound(value: number): number {
  const floor = Math.floor(value);
  const diff = value - floor;
  if (diff > 0.5) return floor + 1;
  if (diff < 0.5) return floor;
  return floor % 2 === 0 ? floor : floor + 1;
}

/** `rows`: gekaufte Zeilen, neueste zuerst (Name, Bereich, Einkaufsdatum). */
export function purchaseInsights(
  rows: readonly { name: string; section: SectionKey; purchased_on: string }[],
  openNames: ReadonlySet<string>,
  today: string,
): PurchaseInsights {
  const stats = new Map<string, { name: string; section: SectionKey; days: Set<string> }>();
  for (const row of rows) {
    const key = row.name.trim().toLowerCase();
    const entry = stats.get(key) ?? { name: row.name, section: row.section, days: new Set<string>() };
    entry.days.add(row.purchased_on);
    stats.set(key, entry);
  }
  const candidates = [...stats.entries()].filter(([key]) => !openNames.has(key)).map(([, entry]) => entry);
  const last = (e: { days: Set<string> }) => [...e.days].sort().at(-1)!;
  const shape = (e: { name: string; section: SectionKey; days: Set<string> }, extra = {}): PurchaseInsightDto => ({
    name: e.name, section: e.section, last_bought: last(e), times: e.days.size, ...extra,
  });
  const recent = [...candidates].sort((a, b) => last(b).localeCompare(last(a))).slice(0, INSIGHT_LIMIT);
  const frequent = candidates
    .filter((e) => e.days.size >= 2)
    .sort((a, b) => b.days.size - a.days.size || last(b).localeCompare(last(a)))
    .slice(0, INSIGHT_LIMIT);
  const due: [number, PurchaseInsightDto][] = [];
  for (const entry of candidates) {
    const days = [...entry.days].sort();
    if (days.length < DUE_MIN_PURCHASES) continue;
    const gaps = days.slice(1).map((d, i) => daysBetween(days[i], d));
    const interval = bankersRound(median(gaps));
    if (interval < 1) continue;
    const since = daysBetween(days.at(-1)!, today);
    if (since >= interval) due.push([since / interval, shape(entry, { interval_days: interval, days_since: since })]);
  }
  due.sort((a, b) => b[0] - a[0]);
  return { recent: recent.map((e) => shape(e)), frequent: frequent.map((e) => shape(e)), due_again: due.slice(0, INSIGHT_LIMIT).map(([, d]) => d) };
}

/** Lesbarer Hinweis für „wieder fällig“: „etwa alle 7 Tage · zuletzt vor 8 Tagen“. */
export function dueLabel(entry: PurchaseInsightDto): string {
  if (!entry.interval_days) return '';
  const every = entry.interval_days === 1 ? 'täglich' : entry.interval_days === 7 ? 'etwa wöchentlich' : `etwa alle ${entry.interval_days} Tage`;
  const since = entry.days_since === 1 ? 'gestern' : `vor ${entry.days_since} Tagen`;
  return `${every} · zuletzt ${since}`;
}

/**
 * Schnelleingabe ohne zusätzliche Felder: „2 l Milch“, „Milch 2 l“, „3 Äpfel“, „Brötchen 6“ → Name + Menge.
 * Getrennt wird nur, wenn die Einheit bekannt ist (oder fehlt = Stück) – „Dübel 6 mm“ oder „Glühbirne E27“ bleiben
 * ganz der Name.
 */
export function splitQuickEntry(raw: string, units: readonly ShoppingUnit[] = SYSTEM_UNITS): { name: string; quantity: string } {
  const text = raw.trim().replace(/\s+/g, ' ');
  const known = (unit: string | undefined) => !unit || unitByText(unit, units) !== undefined;
  const leading = /^(\d+(?:[.,]\d+)?)\s*([^\d\s]{1,12})?\s+(.+)$/.exec(text);
  if (leading && known(leading[2]) && /\p{L}/u.test(leading[3])) {
    return { name: leading[3], quantity: leading[2] ? `${leading[1]} ${leading[2]}` : leading[1] };
  }
  const leadingNoUnit = /^(\d+(?:[.,]\d+)?)\s+(.+)$/.exec(text);
  if (leadingNoUnit && /\p{L}/u.test(leadingNoUnit[2])) return { name: leadingNoUnit[2], quantity: leadingNoUnit[1] };
  const trailing = /^(.*\p{L}.*?)\s+(\d+(?:[.,]\d+)?)\s*([^\d\s]{1,12})?$/u.exec(text);
  if (trailing && known(trailing[3])) return { name: trailing[1], quantity: trailing[3] ? `${trailing[2]} ${trailing[3]}` : trailing[2] };
  return { name: text, quantity: '' };
}
