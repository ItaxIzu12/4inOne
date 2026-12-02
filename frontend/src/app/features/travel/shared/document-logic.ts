import { IconName } from '../../../shared/ui/icons/app-icon';
import { DocumentCategory, TravelDocument, Trip } from '../data/travel-api.service';

/** Reisedokumente (Reisen V2 Stufe 4, Spezifikation § 4.6) – reine Logik. Gültigkeit ist ein Hinweis, keine
 * Einreiseberatung: Lumiknot kennt die Regeln der Länder nicht. */

export const DOCUMENT_META: Record<DocumentCategory, { label: string; icon: IconName }> = {
  BOOKING: { label: 'Buchungsbestätigung', icon: 'file-text' },
  FLIGHT: { label: 'Flugunterlagen', icon: 'travel' },
  HOTEL: { label: 'Hotelunterlagen', icon: 'bed' },
  INSURANCE: { label: 'Reiseversicherung', icon: 'shield' },
  ID: { label: 'Ausweis / Reisepass', icon: 'user' },
  VISA: { label: 'Visum / Einreise', icon: 'flag' },
  HEALTH: { label: 'Gesundheit', icon: 'heart' },
  OTHER: { label: 'Sonstiges', icon: 'folder' },
};
export const DOCUMENT_ORDER: DocumentCategory[] = ['BOOKING', 'FLIGHT', 'HOTEL', 'INSURANCE', 'ID', 'VISA', 'HEALTH', 'OTHER'];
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
export function validity(d: Pick<TravelDocument, 'valid_until' | 'category'>, today: string, trip?: Pick<Trip, 'end_date'> | null): Validity | null {
  if (!d.valid_until) return null;
  const date = new Date(`${d.valid_until}T12:00:00Z`).toLocaleDateString('de-DE', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
  if (d.valid_until < today) return { label: `Abgelaufen am ${date}`, tone: 'red' };
  if (trip && d.valid_until < trip.end_date) return { label: `Läuft vor Reiseende ab (${date})`, tone: 'red' };
  if (d.valid_until <= addMonths(today, 1)) return { label: `Läuft bald ab (${date})`, tone: 'amber' };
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
