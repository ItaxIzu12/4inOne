/**
 * Vorräte, Home Phase 06: Regeln von backend haushalt/pantry.py, hier für die Demo und die Hinweise im Formular
 * gespiegelt (docs/home/HOME_STOCK_MOVEMENT_RULES.md, HOME_EXPIRATION_RULES.md, HOME_UNIT_HANDLING.md).
 */
import { ExpiryKind, ExpiryState, PantryBatchDto, StockState } from '../data/pantry.models';
import { formatAmount, MAX_AMOUNT, ShoppingUnit, SYSTEM_UNITS } from './shopping-rules';

export type AmountResult = { ok: true; base: number; value: number } | { ok: false; error: string };

const DAY_MS = 86_400_000;

/** „1,5“ / "1.5" → 1.5; NaN bei allem anderen. */
export function parseAmount(raw: string | number): number {
  if (typeof raw === 'number') return raw;
  const clean = raw.trim().replace(',', '.');
  return /^-?\d+(\.\d+)?$/.test(clean) ? Number(clean) : NaN;
}

/** Basiseinheiten auf sechs Nachkommastellen (wie die Datenbank). */
export function roundBase(value: number): number {
  return Math.round(value * 1e6) / 1e6;
}

/** Eine eingegebene Menge (> 0) in `unit` prüfen und in Basiseinheiten umrechnen (haushalt/units.py validate_amount). */
export function toBase(raw: string | number, unit: ShoppingUnit): AmountResult {
  const value = parseAmount(raw);
  if (!Number.isFinite(value)) return { ok: false, error: 'Bitte eine Zahl als Menge angeben.' };
  if (value <= 0) return { ok: false, error: 'Die Menge muss größer als 0 sein.' };
  if (value > MAX_AMOUNT) return { ok: false, error: 'Die Menge ist zu groß.' };
  if (Math.round(value * 1000) !== roundBase(value * 1000)) return { ok: false, error: 'Bitte höchstens drei Nachkommastellen angeben.' };
  const base = roundBase(value * unit.factor);
  if (unit.dimension === 'COUNT' && Math.abs(base - Math.round(base)) > 1e-9) {
    return { ok: false, error: `„${unit.name}“ zählt ganze Stück – bitte eine passende Menge angeben.` };
  }
  return { ok: true, base, value };
}

export function fromBase(base: number, unit: ShoppingUnit): number {
  return Math.round((base / unit.factor) * 1000) / 1000;
}

/** 1500 ml in Liter → „1,5 l“. */
export function quantityText(base: number, unit: ShoppingUnit): string {
  return `${formatAmount(fromBase(base, unit))} ${unit.symbol}`;
}

/** Decimal-Text der API ohne überflüssige Nullen ("1.5"). */
export function plain(value: number): string {
  return String(Math.round(value * 1e6) / 1e6);
}

export function unitFor(key: string, units: readonly ShoppingUnit[]): ShoppingUnit {
  return units.find((u) => u.key === key) ?? SYSTEM_UNITS[0];
}

/** Gleiche Größe? (g ↔ kg ja, Stück ↔ g nie) */
export function compatibleUnits(product: ShoppingUnit, units: readonly ShoppingUnit[]): ShoppingUnit[] {
  return units.filter((u) => u.dimension === product.dimension);
}

export function incompatibleMessage(unit: ShoppingUnit, product: ShoppingUnit, name: string): string {
  return `${unit.name} passt nicht zu ${name} (${product.name}) – Stück, Gewicht und Volumen lassen sich nicht ineinander umrechnen.`;
}

// ---------------------------------------------------------------------------
// Haltbarkeit
// ---------------------------------------------------------------------------

function dayNumber(iso: string): number {
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  return Date.UTC(y, m - 1, d) / DAY_MS;
}

export function daysBetween(fromIso: string, toIso: string): number {
  return dayNumber(toIso) - dayNumber(fromIso);
}

/** Wie backend pantry.expiry_state: der Tag des Datums zählt noch als gültig. */
export function expiryState(kind: ExpiryKind, date: string | null, today: string, warnDays: number): ExpiryState {
  if (kind === 'keine' || !date) return 'keine';
  const left = daysBetween(today, date);
  if (left < 0) return kind === 'verbrauch' ? 'verbrauch_ueberschritten' : 'mhd_ueberschritten';
  return left <= warnDays ? 'bald' : 'ok';
}

const RANK: Record<ExpiryState, number> = { verbrauch_ueberschritten: 0, mhd_ueberschritten: 1, bald: 2, ok: 3, keine: 4 };

export function worstExpiry(states: ExpiryState[]): ExpiryState {
  return states.reduce<ExpiryState>((worst, s) => (RANK[s] < RANK[worst] ? s : worst), 'keine');
}

/** 'leer' · 'niedrig' (Mindestbestand erreicht oder unterschritten) · 'ok'. */
export function stockState(totalBase: number, minBase: number | null): StockState {
  if (totalBase <= 0) return 'leer';
  if (minBase != null && minBase > 0 && totalBase <= minBase) return 'niedrig';
  return 'ok';
}

type BatchLike = Pick<PantryBatchDto, 'id' | 'expiry_kind' | 'expiry_date' | 'created_at'> & { base: number };

function byExpiry<T extends BatchLike>(a: T, b: T): number {
  if (!a.expiry_date !== !b.expiry_date) return a.expiry_date ? -1 : 1;
  if (a.expiry_date && b.expiry_date && a.expiry_date !== b.expiry_date) return a.expiry_date < b.expiry_date ? -1 : 1;
  return a.created_at < b.created_at ? -1 : a.created_at > b.created_at ? 1 : 0;
}

/** Vorschlag: früheste Haltbarkeit zuerst, ohne Datum zuletzt; überschrittene Verbrauchsdaten nie. */
export function suggestionOrder<T extends BatchLike>(batches: T[], today: string): T[] {
  return batches
    .filter((b) => b.base > 0 && !(b.expiry_kind === 'verbrauch' && b.expiry_date && b.expiry_date < today))
    .sort(byExpiry);
}

/** Entnahme planen (wie backend pantry.take): mit Charge genau diese, sonst nach Vorschlag über mehrere Chargen. */
export function planTake<T extends BatchLike>(batches: T[], base: number, kind: 'verbrauch' | 'entsorgung', today: string,
  batchId: string | number | null): { ok: true; plan: { batch: T; part: number }[] } | { ok: false; available: number; useBy?: T } {
  if (batchId != null) {
    const chosen = batches.find((b) => String(b.id) === String(batchId));
    if (!chosen) return { ok: false, available: 0 };
    if (chosen.base < base - 1e-9) return { ok: false, available: chosen.base };
    return { ok: true, plan: [{ batch: chosen, part: base }] };
  }
  const order = kind === 'verbrauch' ? suggestionOrder(batches, today) : batches.filter((b) => b.base > 0).sort(byExpiry);
  const available = roundBase(order.reduce((sum, b) => sum + b.base, 0));
  if (available < base - 1e-9) return { ok: false, available };
  const plan: { batch: T; part: number }[] = [];
  let rest = base;
  for (const b of order) {
    if (rest <= 1e-9) break;
    const part = Math.min(b.base, rest);
    plan.push({ batch: b, part: roundBase(part) });
    rest = roundBase(rest - part);
  }
  return { ok: true, plan };
}

// ---------------------------------------------------------------------------
// Texte
// ---------------------------------------------------------------------------

function dateText(iso: string): string {
  const [y, m, d] = iso.split('-');
  return `${d}.${m}.${y}`;
}

function inDays(days: number): string {
  if (days === 0) return 'heute';
  if (days === 1) return 'morgen';
  return `in ${days} Tagen`;
}

/** Kurzer Haltbarkeitstext je Charge – sagt nie, dass etwas sicher ist. */
export function expiryText(kind: ExpiryKind, date: string | null, today: string): string {
  if (kind === 'keine' || !date) return 'Haltbarkeit unbekannt';
  const left = daysBetween(today, date);
  const label = kind === 'mhd' ? 'MHD' : 'Verbrauchen bis';
  if (left < 0) {
    const ago = -left === 1 ? 'gestern' : `vor ${-left} Tagen`;
    return kind === 'mhd' ? `MHD ${dateText(date)} überschritten (${ago})` : `Verbrauchsdatum ${dateText(date)} überschritten (${ago})`;
  }
  return `${label} ${dateText(date)} (${inDays(left)})`;
}

/** Hinweis zu einem Zustand – ein überschrittenes MHD heißt nicht verdorben; nach dem Verbrauchsdatum: nicht mehr essen. */
export const EXPIRY_ADVICE: Record<'verbrauch_ueberschritten' | 'mhd_ueberschritten' | 'bald', string> = {
  verbrauch_ueberschritten: 'Verbrauchsdatum überschritten – nicht mehr essen, sondern entsorgen.',
  mhd_ueberschritten: 'MHD überschritten – oft noch gut. Prüfe Aussehen, Geruch und Geschmack, bevor du es isst.',
  bald: 'Läuft bald ab – am besten zuerst aufbrauchen.',
};

export const DISCLAIMER = 'Die Hinweise beruhen auf den eingetragenen Daten. Ob ein Lebensmittel noch gut ist, kann Lumiknot nicht beurteilen.';

export function newRequestId(): string {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`;
}
