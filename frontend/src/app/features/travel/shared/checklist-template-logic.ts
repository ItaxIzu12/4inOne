import { ChecklistTemplate, ChecklistTemplateItem, PackingCategory } from '../data/travel-api.service';

/**
 * Checklisten und Vorlagen – reine Logik (docs/travel/TRAVEL_CHECKLIST_SYSTEM.md, TRAVEL_CHECKLIST_TEMPLATES.md).
 * Vorlagen sind getrennt von den Listen einer Reise: Beim Anwenden entstehen Kopien, spätere Änderungen an der
 * Vorlage ändern keine Reise.
 */

export const MAX_TEMPLATE_ITEMS = 300;
export const MAX_QUANTITY = 99;
export const MAX_DAYS_BEFORE = 365;

export interface Progress {
  done: number;
  total: number;
  /** 0–100, ganzzahlig; ohne Einträge 0 */
  percent: number;
  complete: boolean;
}

/** Fortschritt einer Liste: erledigte/gepackte Einträge von allen. Leere Liste ist nicht „fertig“. */
export function progressOf<T>(items: T[], isDone: (item: T) => boolean): Progress {
  const total = items.length;
  const done = items.filter(isDone).length;
  return { done, total, percent: total ? Math.round((done / total) * 100) : 0, complete: total > 0 && done === total };
}

/** Fälligkeit einer Aufgabe aus „Tage vor Reisebeginn“; ohne Startdatum oder Angabe null. */
export function dueFromDaysBefore(startDate: string | null | undefined, daysBefore: number | undefined): string | null {
  if (!startDate || daysBefore === undefined || daysBefore === null) return null;
  const d = new Date(`${startDate}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - daysBefore);
  return d.toISOString().slice(0, 10);
}

export function daysBeforeLabel(days: number | undefined): string {
  if (days === undefined || days === null) return 'ohne Termin';
  if (days === 0) return 'am Reisetag';
  if (days === 1) return '1 Tag vorher';
  if (days % 7 === 0 && days < 60) return days === 7 ? '1 Woche vorher' : `${days / 7} Wochen vorher`;
  return `${days} Tage vorher`;
}

/** Bearbeitbare Zeile im Vorlagen-Editor (Texte, damit leere Felder möglich sind). */
export interface TemplateRow {
  title: string;
  category: PackingCategory;
  quantity: string;
  daysBefore: string;
}

export function rowsOf(template: Pick<ChecklistTemplate, 'items'>): TemplateRow[] {
  return template.items.map((i) => ({
    title: i.title,
    category: i.category ?? 'SONSTIGES',
    quantity: i.quantity && i.quantity > 1 ? String(i.quantity) : '',
    daysBefore: i.days_before === undefined || i.days_before === null ? '' : String(i.days_before),
  }));
}

/**
 * Zeilen des Editors zu Einträgen für die API: leere Titel fallen weg, Dubletten (gleicher Titel, ohne
 * Groß-/Kleinschreibung) nur einmal, Menge 1–99 (1 wird weggelassen), Tage 0–365. Gleiche Regeln wie das Backend.
 */
export function itemsOf(kind: ChecklistTemplate['kind'], rows: TemplateRow[]): { items: ChecklistTemplateItem[]; error: string } {
  const seen = new Set<string>();
  const items: ChecklistTemplateItem[] = [];
  for (const row of rows) {
    const title = row.title.trim().slice(0, 120);
    const key = title.toLocaleLowerCase('de');
    if (!title || seen.has(key)) continue;
    seen.add(key);
    if (kind === 'PACKING') {
      const quantity = row.quantity.trim() ? Number(row.quantity) : 1;
      if (!Number.isInteger(quantity) || quantity < 1 || quantity > MAX_QUANTITY) return { items: [], error: `Menge bei „${title}“: bitte 1 bis ${MAX_QUANTITY}.` };
      items.push(quantity > 1 ? { title, category: row.category, quantity } : { title, category: row.category });
    } else {
      const raw = row.daysBefore.trim();
      if (!raw) {
        items.push({ title });
        continue;
      }
      const days = Number(raw);
      if (!Number.isInteger(days) || days < 0 || days > MAX_DAYS_BEFORE) return { items: [], error: `Termin bei „${title}“: bitte 0 bis ${MAX_DAYS_BEFORE} Tage vor Reisebeginn.` };
      items.push({ title, days_before: days });
    }
  }
  if (!items.length) return { items, error: 'Die Vorlage braucht mindestens einen Eintrag.' };
  if (items.length > MAX_TEMPLATE_ITEMS) return { items: [], error: `Höchstens ${MAX_TEMPLATE_ITEMS} Einträge je Vorlage.` };
  return { items, error: '' };
}
