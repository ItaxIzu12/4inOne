import { HttpErrorResponse } from '@angular/common/http';
import {
  CoverageKind,
  CoverageState,
  DocType,
  InventoryItem,
  ItemCondition,
  ItemType,
  MaintenanceMode,
  MaintenancePlanDto,
  MaintenanceState,
} from '../data/inventory.models';
import { IconName } from '../../../shared/ui/icons/app-icon';
import { formatDate, fromNow } from './contracts-logic';
import { daysUntil } from './household-logic';
import { afterCompletion, calendarDates, nextCalendar } from './recurrence-logic';

/**
 * Regeln des Inventars (Home Phase 07, docs/home/HOME_INVENTORY_MANAGEMENT.md). Die Zustände rechnet der Server; diese
 * Datei beschriftet sie, filtert die Liste und rechnet dieselben Termine für die Demo und die Vorschau im Formular.
 */

export const ITEM_TYPE_LABEL: Record<ItemType, string> = {
  moebel: 'Möbel',
  haushaltsgeraet: 'Haushaltsgerät',
  elektronik: 'Elektronik',
  sonstiges: 'Sonstiges',
};
export const ITEM_TYPE_ICON: Record<ItemType, IconName> = {
  moebel: 'sofa',
  haushaltsgeraet: 'washer',
  elektronik: 'monitor',
  sonstiges: 'package',
};
export const CONDITION_LABEL: Record<Exclude<ItemCondition, ''>, string> = {
  neu: 'Neu',
  gut: 'Gut',
  gebraucht: 'Gebrauchsspuren',
  defekt: 'Defekt',
};
export const COVERAGE_LABEL: Record<CoverageKind, string> = {
  garantie: 'Herstellergarantie',
  gewaehrleistung: 'Gesetzliche Gewährleistung',
  eigene: 'Eigene Frist',
};
export const MODE_LABEL: Record<MaintenanceMode, string> = {
  einmalig: 'Einmalig',
  kalender: 'Nach Kalender',
  erledigung: 'Nach Erledigung',
};
export const DOC_TYPE_LABEL: Record<DocType, string> = {
  rechnung: 'Rechnung',
  kaufbeleg: 'Kaufbeleg',
  anleitung: 'Bedienungsanleitung',
  garantie: 'Garantiedokument',
  wartung: 'Wartungsnachweis',
  bild: 'Produktbild',
  sonstiges: 'Sonstiges',
};

/** Fest im Text unter Garantie und Gewährleistung: Lumiknot speichert, was du einträgst – keine Rechtsauskunft. */
export const COVERAGE_NOTE =
  'Lumiknot speichert die Fristen so, wie du sie einträgst, und rechnet keine gesetzlichen Fristen aus. Ob ein Anspruch besteht, hängt von Kaufvertrag, Garantiebedingungen und Recht deines Landes ab.';

export const REMINDER_OPTIONS = [
  { value: '', label: 'Keine Erinnerung' },
  { value: '0', label: 'Am Fälligkeitstag' },
  { value: '3', label: '3 Tage vorher' },
  { value: '7', label: '7 Tage vorher' },
  { value: '14', label: '14 Tage vorher' },
  { value: '30', label: '30 Tage vorher' },
];

export const COVERAGE_WARN_DAYS = 60;
export const MAINTENANCE_WARN_DAYS = 14;
export const MAX_INTERVAL_DAYS = 730;
export const MAX_INTERVAL_MONTHS = 120;

export type IntervalUnit = 'tage' | 'wochen' | 'monate' | 'jahre';

/** Formular → Speicherform: Wochen werden Tage, Jahre werden Monate (wie Home Phase 04). */
export function toInterval(amount: number, unit: IntervalUnit): { days: number | null; months: number | null } {
  if (unit === 'tage') return { days: amount, months: null };
  if (unit === 'wochen') return { days: amount * 7, months: null };
  if (unit === 'jahre') return { days: null, months: amount * 12 };
  return { days: null, months: amount };
}

/** Speicherform → Formular: die größte glatte Einheit. */
export function fromInterval(days: number | null, months: number | null): { amount: number; unit: IntervalUnit } {
  if (months) return months % 12 === 0 ? { amount: months / 12, unit: 'jahre' } : { amount: months, unit: 'monate' };
  if (days) return days % 7 === 0 ? { amount: days / 7, unit: 'wochen' } : { amount: days, unit: 'tage' };
  return { amount: 3, unit: 'monate' };
}

export function intervalError(mode: MaintenanceMode, amount: number, unit: IntervalUnit): string {
  if (mode === 'einmalig') return '';
  if (!Number.isInteger(amount) || amount < 1) return 'Bitte ein Intervall ab 1 angeben.';
  const { days, months } = toInterval(amount, unit);
  if (days && days > MAX_INTERVAL_DAYS) return `Höchstens ${MAX_INTERVAL_DAYS} Tage – für längere Abstände Monate oder Jahre wählen.`;
  if (months && months > MAX_INTERVAL_MONTHS) return 'Höchstens 10 Jahre.';
  return '';
}

/** „alle 3 Monate“, „jährlich“, „alle 2 Wochen“, „einmalig“. */
export function intervalText(plan: Pick<MaintenancePlanDto, 'mode' | 'interval_days' | 'interval_months'>): string {
  if (plan.mode === 'einmalig') return 'einmalig';
  const { amount, unit } = fromInterval(plan.interval_days, plan.interval_months);
  const one: Record<IntervalUnit, string> = { tage: 'täglich', wochen: 'wöchentlich', monate: 'monatlich', jahre: 'jährlich' };
  const many: Record<IntervalUnit, string> = { tage: 'Tage', wochen: 'Wochen', monate: 'Monate', jahre: 'Jahre' };
  return amount === 1 ? one[unit] : `alle ${amount} ${many[unit]}`;
}

/** Wie haushalt/inventory.py next_after_completion. */
export function nextAfterCompletion(
  plan: Pick<MaintenancePlanDto, 'mode' | 'interval_days' | 'interval_months' | 'start_date' | 'next_due'>,
  doneOn: string,
): string | null {
  if (plan.mode === 'einmalig') return null;
  if (plan.mode === 'erledigung') return afterCompletion(doneOn, plan.interval_days, plan.interval_months);
  const start = plan.start_date ?? plan.next_due ?? doneOn;
  const after = plan.next_due && plan.next_due > doneOn ? plan.next_due : doneOn;
  return nextCalendar(start, '', plan.interval_days, plan.interval_months, after);
}

export function previewDates(plan: Pick<MaintenancePlanDto, 'mode' | 'interval_days' | 'interval_months' | 'start_date' | 'next_due'>, count = 3): string[] {
  if (!plan.next_due) return [];
  if (plan.mode === 'einmalig') return [plan.next_due];
  if (plan.mode === 'kalender') return calendarDates(plan.start_date ?? plan.next_due, '', plan.interval_days, plan.interval_months, plan.next_due, count);
  const out = [plan.next_due];
  while (out.length < count) out.push(afterCompletion(out[out.length - 1], plan.interval_days, plan.interval_months));
  return out;
}

export function maintenanceState(nextDue: string | null, lastDone: string | null, today: Date = new Date()): MaintenanceState {
  if (!nextDue) return lastDone ? 'erledigt' : 'ohne_termin';
  const days = daysUntil(nextDue, today);
  if (days < 0) return 'ueberfaellig';
  return days <= MAINTENANCE_WARN_DAYS ? 'bald' : 'geplant';
}

export function coverageState(start: string | null, end: string, today: Date = new Date()): CoverageState {
  const days = daysUntil(end, today);
  if (days < 0) return 'abgelaufen';
  if (start && daysUntil(start, today) > 0) return 'kuenftig';
  return days <= COVERAGE_WARN_DAYS ? 'bald' : 'aktiv';
}

/** „Überfällig seit 3 Tagen“, „fällig in 5 Tagen“, „fällig am 01.03.2027“. */
export function dueText(nextDue: string | null, state: MaintenanceState, today: Date = new Date()): string {
  if (!nextDue) return state === 'erledigt' ? 'Erledigt' : 'Ohne Termin';
  if (state === 'ueberfaellig') return `Überfällig seit ${fromNow(nextDue, today).replace('vor ', '')}`;
  if (state === 'bald') return `Fällig ${fromNow(nextDue, today)}`;
  return `Fällig am ${formatDate(nextDue)}`;
}

/** „läuft noch 2 Monate“, „endet in 12 Tagen“, „abgelaufen am …“. */
export function coverageText(end: string, state: CoverageState, today: Date = new Date()): string {
  if (state === 'abgelaufen') return `Abgelaufen am ${formatDate(end)}`;
  if (state === 'kuenftig') return 'Beginnt später';
  if (state === 'bald') return `Endet ${fromNow(end, today)}`;
  return `Bis ${formatDate(end)}`;
}

export type InventoryView = 'alle' | 'wartung' | 'garantie' | 'archiv';

export interface InventoryFilter {
  view: InventoryView;
  search: string;
  type: ItemType | '';
  room: string;
}

/** Suche über Name, Hersteller, Modell, Händler und Kategorie; Ansicht „Wartung fällig“ = überfällig oder in 14 Tagen,
 * „Garantie läuft ab“ = eine Frist endet in 60 Tagen. */
export function filterItems(items: readonly InventoryItem[], f: InventoryFilter): InventoryItem[] {
  const q = f.search.trim().toLocaleLowerCase('de');
  return items.filter((item) => {
    if (f.view === 'archiv' ? !item.is_archived : item.is_archived) return false;
    if (f.view === 'wartung' && !['ueberfaellig', 'bald'].includes(item.inventory?.next_maintenance?.state ?? '')) return false;
    if (f.view === 'garantie' && item.inventory?.coverage?.state !== 'bald') return false;
    if (f.type && item.item_type !== f.type) return false;
    if (f.room && String(item.room_id ?? '') !== f.room) return false;
    if (!q) return true;
    return [item.name, item.provider, item.model, item.retailer, item.category, item.room_name ?? '']
      .some((text) => (text ?? '').toLocaleLowerCase('de').includes(q));
  });
}

/** Zuerst, was Aufmerksamkeit braucht (überfällig, bald fällig, Frist endet), dann nach Name. */
export function sortItems(items: readonly InventoryItem[]): InventoryItem[] {
  const rank = (item: InventoryItem) => {
    const m = item.inventory?.next_maintenance?.state;
    if (m === 'ueberfaellig') return 0;
    if (m === 'bald') return 1;
    if (item.inventory?.coverage?.state === 'bald') return 2;
    return 3;
  };
  return [...items].sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name, 'de'));
}

/** „1.299,00 €“ – Kaufpreis in seiner Währung. */
export function priceText(amount: string | null, currency: string): string {
  if (amount == null) return '';
  return new Intl.NumberFormat('de-DE', { style: 'currency', currency: currency || 'EUR' }).format(Number(amount));
}

/** Komma oder Punkt, höchstens zwei Nachkommastellen, nicht negativ → Speicherform „12.50“ oder null bei Fehler. */
export function parsePrice(raw: string): string | null | undefined {
  const text = raw.trim().replace(/\s/g, '');
  if (!text) return null;
  const normalized = text.includes(',') ? text.replace(/\./g, '').replace(',', '.') : text;
  if (!/^\d{1,8}(\.\d{1,2})?$/.test(normalized)) return undefined;
  return Number(normalized).toFixed(2);
}

export function isImageType(contentType: string): boolean {
  return contentType.startsWith('image/');
}

/** Server- und Demo-Fehler lesbar machen: erste Feldmeldung, sonst eine allgemeine Meldung je Status. */
export function inventoryErrorText(error: unknown): string {
  const status = error instanceof HttpErrorResponse ? error.status : (error as { status?: number } | null)?.status;
  const body = (error instanceof HttpErrorResponse ? error.error : (error as { error?: unknown } | null)?.error) as Record<string, unknown> | null | undefined;
  if (status === 0) return 'Keine Verbindung. Bitte später noch einmal versuchen.';
  if (status === 403) return 'Dafür fehlt dir die Berechtigung.';
  if (status === 404) return 'Den Eintrag gibt es nicht mehr. Lade die Seite neu.';
  if (body && typeof body === 'object') {
    if (typeof body['detail'] === 'string') return body['detail'];
    for (const [key, value] of Object.entries(body)) {
      if (key === 'code' || key === 'current') continue;
      if (Array.isArray(value) && typeof value[0] === 'string') return value[0];
      if (typeof value === 'string') return value;
    }
  }
  if (status === undefined && error instanceof Error) return error.message;
  return 'Das hat nicht geklappt. Bitte noch einmal versuchen.';
}
