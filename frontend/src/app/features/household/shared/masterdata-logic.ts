import { HttpErrorResponse } from '@angular/common/http';
import { SelectOption } from '../../../shared/ui/form/select';
import { Id } from '../data/household-api.service';
import { HomeCategoryDto, MasterDataUsage, RoomDto, StorageLocationDto } from '../data/masterdata.models';

/**
 * Reine Regeln der Stammdaten-Oberfläche (einzeln testbar): Auswahllisten, Verwendungstexte und Fehlermeldungen.
 */

const USAGE_WORDS: Record<keyof MasterDataUsage, [string, string]> = {
  tasks: ['Aufgabe', 'Aufgaben'],
  devices: ['Gerät', 'Geräte'],
  contracts: ['Vertrag', 'Verträge'],
  storage_locations: ['Lagerort', 'Lagerorte'],
  products: ['Vorratsprodukt', 'Vorratsprodukte'],
  batches: ['Vorratscharge', 'Vorratschargen'],
};

/** „2 Aufgaben · 1 Gerät“; leer, wenn nichts darauf verweist. */
export function usageText(usage: MasterDataUsage | null | undefined): string {
  return Object.entries(usage ?? {})
    .filter(([, n]) => !!n)
    .map(([key, n]) => `${n} ${USAGE_WORDS[key as keyof MasterDataUsage][n === 1 ? 0 : 1]}`)
    .join(' · ');
}

/**
 * Auswahl für einen Verweis: aktive Einträge in ihrer Reihenfolge; ein archivierter Eintrag erscheint nur, wenn er
 * gerade gewählt ist (er bleibt am Objekt, wird aber nicht neu angeboten — backend stammdaten.check_assignable).
 */
export function pickerOptions<T extends { id: Id; name: string; is_archived: boolean }>(
  items: readonly T[],
  current: Id | null | undefined,
  emptyLabel: string | null,
  label: (item: T) => string = (item) => item.name,
): SelectOption[] {
  const options: SelectOption[] = emptyLabel === null ? [] : [{ value: '', label: emptyLabel }];
  for (const item of items) {
    const selected = current != null && String(item.id) === String(current);
    if (item.is_archived && !selected) continue;
    options.push({ value: String(item.id), label: item.is_archived ? `${label(item)} (archiviert)` : label(item) });
  }
  return options;
}

export function roomOptions(rooms: readonly RoomDto[], current: Id | null | undefined, emptyLabel: string | null = 'Ohne Raum'): SelectOption[] {
  return pickerOptions(rooms, current, emptyLabel);
}

export function categoryOptions(categories: readonly HomeCategoryDto[], scope: HomeCategoryDto['scope'], current: Id | null | undefined): SelectOption[] {
  return pickerOptions(categories.filter((c) => c.scope === scope), current, 'Ohne Kategorie');
}

export function storageOptions(locations: readonly StorageLocationDto[], current: Id | null | undefined): SelectOption[] {
  return pickerOptions(locations, current, 'Ohne Lagerort', (s) => (s.room_name ? `${s.name} · ${s.room_name}` : s.name));
}

/** Auswahlwert ('' = keiner) → Id für die API. Zahlen bleiben Zahlen (echte API), Demo-IDs Texte. */
export function idFromOption(value: string): Id | null {
  if (!value) return null;
  return /^\d+$/.test(value) ? Number(value) : value;
}

/**
 * Lesbare Fehlermeldung aus einer API-Antwort: Feldfehler (400), „wird noch verwendet“ (409), fehlende Rechte (403),
 * nicht gefunden (404), kein Netz (0); sonst `fallback`.
 */
export function masterDataError(error: unknown, fallback: string): string {
  if (!(error instanceof HttpErrorResponse)) return fallback;
  if (error.status === 0) return 'Keine Verbindung. Bitte prüfe dein Netz und versuche es noch einmal.';
  const body = error.error as Record<string, unknown> | null;
  if (error.status === 409 && body?.['code'] === 'in_use') {
    const used = usageText(body['usage'] as MasterDataUsage);
    return `${String(body['detail'] ?? 'Wird noch verwendet.')}${used ? ` (${used})` : ''}`;
  }
  if (error.status === 403) return 'Das dürfen nur Erwachsene im Haushalt ändern.';
  if (error.status === 404) return 'Diesen Eintrag gibt es nicht mehr. Lade die Seite neu.';
  if (body && typeof body === 'object') {
    if (typeof body['detail'] === 'string') return body['detail'];
    for (const value of Object.values(body)) {
      if (typeof value === 'string') return value;
      if (Array.isArray(value) && typeof value[0] === 'string') return value[0];
    }
  }
  return fallback;
}
