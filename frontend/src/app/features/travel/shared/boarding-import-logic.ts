/**
 * Original-Import von Bordkarten (docs/travel/TRAVEL_BOARDING_PASS_IMPORT.md): Typen der Vorschau und kleine Helfer.
 * Eigene Datei, damit der beim Start geladene Offline-Abgleich (boarding-offline.ts → boarding-logic.ts) sie nicht
 * mitschleppt.
 */
import { BarcodeFormat, BoardingPass } from './boarding-logic';

/** Felder, die die Vorschau zeigt und die man korrigieren kann – Reihenfolge wie im Dialog. */
export const IMPORT_FIELDS = [
  ['passenger_name', 'Name'],
  ['flight_number', 'Flugnummer'],
  ['airline_name', 'Fluggesellschaft'],
  ['from_code', 'Von (IATA)'],
  ['to_code', 'Nach (IATA)'],
  ['flight_date', 'Flugtag'],
  ['departure_time', 'Abflug'],
  ['boarding_time', 'Boarding'],
  ['gate', 'Gate'],
  ['seat', 'Sitz'],
  ['group', 'Gruppe'],
] as const;
export type ImportField = (typeof IMPORT_FIELDS)[number][0];
/** Herkunft einer Angabe: aus dem Code, aus der Wallet-Datei, abgeleitet (Jahr ergänzt) oder fehlt. */
export type FieldSource = 'code' | 'wallet' | 'derived' | 'missing';

export interface ImportPreviewSegment {
  leg: number;
  fields: Record<ImportField, { value: string; source: FieldSource; uncertain: boolean }>;
  pnr_hint: string;
  from_name: string;
  to_name: string;
  suggested_booking: number | null;
  ambiguous: boolean;
  duplicate_of: number | null;
  replaceable: number[];
  suggestion?: BoardingPass['suggestion'];
}

export interface ImportPreview {
  kind: 'boarding_pass' | 'unreadable';
  file: { name: string; content_type: string; size: number };
  format: BarcodeFormat | '';
  duplicate_file: boolean;
  duplicate_passes: number[];
  segments: ImportPreviewSegment[];
  notes: string[];
  flights: { id: number; from_place: string; to_place: string; start_date: string | null; start_time: string; flight_number: string; title: string }[];
}

export interface ImportSegmentChoice {
  leg: number;
  add: boolean;
  booking: number | null;
  replaces: number | null;
  fields: Partial<Record<ImportField, string>>;
}

/** Kurzer Text zur Herkunft – sichtbar neben dem Feld, nicht nur als Farbe. */
export function sourceLabel(source: FieldSource, uncertain: boolean): string {
  if (source === 'missing') return uncertain ? 'Fehlt – bitte ergänzen' : 'Nicht enthalten';
  if (source === 'code') return 'Aus dem Code';
  if (source === 'derived') return uncertain ? 'Jahr ergänzt – bitte prüfen' : 'Jahr ergänzt';
  return uncertain ? 'Aus der Wallet-Datei – bitte prüfen' : 'Aus der Wallet-Datei';
}

/** PDF oder Wallet-Datei → Original-Import mit Vorschau; Bilder gehen den bisherigen Weg (nur der Code). */
export function isOriginalFile(file: { name: string; type: string }): boolean {
  return /\.(pdf|pkpass)$/i.test(file.name) || ['application/pdf', 'application/vnd.apple.pkpass'].includes(file.type);
}

/** Aktuelle (nicht ersetzte) Karten zuerst; ersetzte bleiben zum Nachvollziehen sichtbar. */
export function isCurrent(p: BoardingPass): boolean {
  return !p.superseded_by;
}

/** „1,2 MB“ */
export function fileSize(bytes: number): string {
  return bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toLocaleString('de-DE', { maximumFractionDigits: 1 })} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}
