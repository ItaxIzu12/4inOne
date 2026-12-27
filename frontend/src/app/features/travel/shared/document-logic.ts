import { IconName } from '../../../shared/ui/icons/app-icon';
import { DocumentCategory, TravelDocument, Trip } from '../data/travel-api.service';

/** Reisedokumente (Reisen V2 Stufe 4, Spezifikation § 4.6) – reine Logik. Gültigkeit ist ein Hinweis, keine
 * Einreiseberatung: Lumiknot kennt die Regeln der Länder nicht. */

export const DOCUMENT_META: Record<DocumentCategory, { label: string; icon: IconName }> = {
  BOOKING: { label: 'Buchungsbestätigung', icon: 'file-text' },
  FLIGHT: { label: 'Flugunterlagen', icon: 'travel' },
  HOTEL: { label: 'Hotelunterlagen', icon: 'bed' },
  TRANSPORT: { label: 'Transportbuchung', icon: 'train' },
  RESERVATION: { label: 'Reservierung', icon: 'ticket' },
  INSURANCE: { label: 'Reiseversicherung', icon: 'shield' },
  ID: { label: 'Ausweis / Reisepass', icon: 'user' },
  VISA: { label: 'Visum / Einreise', icon: 'flag' },
  HEALTH: { label: 'Gesundheit', icon: 'heart' },
  OTHER: { label: 'Sonstiges', icon: 'folder' },
};
export const DOCUMENT_ORDER: DocumentCategory[] = ['BOOKING', 'FLIGHT', 'HOTEL', 'TRANSPORT', 'RESERVATION', 'INSURANCE', 'ID', 'VISA', 'HEALTH', 'OTHER'];
/** Ausweisbezogen: Datei verschlüsselt, immer privat (D32). */
export const SENSITIVE: DocumentCategory[] = ['ID', 'VISA'];

export function documentLabel(d: Pick<TravelDocument, 'category' | 'custom_category'>): string {
  return d.custom_category.trim() || DOCUMENT_META[d.category].label;
}

function addMonths(iso: string, months: number): string {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + months);
  return d.toISOString().slice(0, 10);
}

function addDays(iso: string, days: number): string {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Wählbare Erinnerungen vor Ablauf (Tage). Das Backend erlaubt 1–365. */
export const REMIND_OPTIONS: { value: number; label: string }[] = [
  { value: 7, label: '1 Woche vorher' },
  { value: 30, label: '1 Monat vorher' },
  { value: 90, label: '3 Monate vorher' },
  { value: 180, label: '6 Monate vorher' },
];

/** Tag, an dem die Erinnerung fällig wird (ohne Datum oder Erinnerung null) – Grundlage für spätere Benachrichtigungen. */
export function reminderDate(d: Pick<TravelDocument, 'valid_until' | 'remind_days_before'>): string | null {
  return d.valid_until && d.remind_days_before ? addDays(d.valid_until, -d.remind_days_before) : null;
}

export type DocumentStatusFilter = 'all' | 'attention' | 'file' | 'nofile';
export interface DocumentFilter {
  query: string;
  category: DocumentCategory | '';
  status: DocumentStatusFilter;
}

/**
 * Suche und Filter der Dokumentbibliothek: Text in Name, Bezeichnung, Art, Reise, Notiz und Dateiname (ohne
 * Groß-/Kleinschreibung), Art, Status. `attention` = rot/bernstein laut `validity`.
 */
export function filterDocuments(
  docs: TravelDocument[],
  filter: DocumentFilter,
  today: string,
  tripOf: (d: TravelDocument) => Pick<Trip, 'end_date'> | null = () => null,
): TravelDocument[] {
  const q = filter.query.trim().toLocaleLowerCase('de');
  return docs.filter((d) => {
    if (filter.category && d.category !== filter.category) return false;
    if (filter.status === 'file' && !d.has_file) return false;
    if (filter.status === 'nofile' && d.has_file) return false;
    if (filter.status === 'attention') {
      const tone = validity(d, today, tripOf(d))?.tone;
      if (tone !== 'red' && tone !== 'amber') return false;
    }
    if (!q) return true;
    return [d.title, d.custom_category, DOCUMENT_META[d.category].label, d.trip_title ?? '', d.note, d.file_name]
      .some((v) => v.toLocaleLowerCase('de').includes(q));
  });
}

export interface Validity {
  label: string;
  tone: 'red' | 'amber' | 'gray';
  /** Längerer Hinweis (z. B. zur 3-Monats-Regel mancher Länder) */
  note?: string;
}

/**
 * Gültigkeit eines Dokuments: abgelaufen · läuft vor Reiseende ab · läuft bald ab (30 Tage) · bei Ausweisen weniger
 * als 3 Monate nach der Rückkehr (nur Hinweis) · sonst „gültig bis …“. Ohne Datum null.
 */
export function validity(d: Pick<TravelDocument, 'valid_until' | 'category' | 'remind_days_before'>, today: string, trip?: Pick<Trip, 'end_date'> | null): Validity | null {
  if (!d.valid_until) return null;
  const date = new Date(`${d.valid_until}T12:00:00Z`).toLocaleDateString('de-DE', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
  if (d.valid_until < today) return { label: `Abgelaufen am ${date}`, tone: 'red' };
  if (trip && d.valid_until < trip.end_date) return { label: `Läuft vor Reiseende ab (${date})`, tone: 'red' };
  // Eigene Erinnerung (z. B. 90 Tage vor Ablauf des Reisepasses) ersetzt die 30-Tage-Grenze
  const soon = d.remind_days_before ? addDays(d.valid_until, -d.remind_days_before) : addMonths(today, 1);
  if (d.remind_days_before ? today >= soon : d.valid_until <= soon) return { label: `Läuft bald ab (${date})`, tone: 'amber' };
  if (trip && SENSITIVE.includes(d.category) && d.valid_until < addMonths(trip.end_date, 3)) {
    return { label: `Gültig bis ${date}`, tone: 'amber', note: 'Weniger als 3 Monate nach der Rückkehr – manche Länder verlangen mehr. Bitte die Einreisebestimmungen prüfen.' };
  }
  return { label: `Gültig bis ${date}`, tone: 'gray' };
}

export function fileSize(bytes: number): string {
  if (bytes <= 0) return '0 KB';
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1).replace('.', ',')} MB`;
}
