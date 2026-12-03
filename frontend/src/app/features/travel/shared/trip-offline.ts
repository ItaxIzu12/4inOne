import { OFFLINE_TRAVEL_DB } from '../../../core/offline/offline-keys';
import { OfflineDocument, OfflineTrip, docCopyExpired, localToday, tripCopyExpired } from './trip-offline-logic';

/**
 * Offline-Kopie auf diesem Gerät (Reisen V2 Stufe 7): IndexedDB mit zwei Ablagen – „trips“ (Reise, Ablauf, Buchungen)
 * und „docs“ (markierte Dokumente mit Datei). Bewusst kein HTTP-Cache der API (Spezifikation § 7): nur, was die Person
 * ausdrücklich offline nimmt. Abgelaufenes wird beim Lesen entfernt (auch auf /offline ohne Netz); beim Abmelden löscht
 * clearOfflineData() die ganze Datenbank. Ohne IndexedDB (privates Fenster) liefern alle Lesezugriffe leere Ergebnisse.
 */
const VERSION = 1;

function openDb(): Promise<IDBDatabase | null> {
  return new Promise((resolve) => {
    if (typeof indexedDB === 'undefined') return resolve(null);
    try {
      const request = indexedDB.open(OFFLINE_TRAVEL_DB, VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains('trips')) db.createObjectStore('trips', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('docs')) db.createObjectStore('docs', { keyPath: 'id' });
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
      request.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function run<T>(store: 'trips' | 'docs', mode: IDBTransactionMode, work: (s: IDBObjectStore) => IDBRequest<T> | void): Promise<T | null> {
  const db = await openDb();
  if (!db) return null;
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, mode);
    const request = work(tx.objectStore(store));
    let result: T | null = null;
    if (request) request.onsuccess = () => (result = request.result);
    tx.oncomplete = () => {
      db.close();
      resolve(result);
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error);
    };
    tx.onabort = () => {
      db.close();
      reject(tx.error);
    };
  });
}

// ---------------------------------------------------------------- Reisen
export async function saveOfflineTrip(copy: OfflineTrip): Promise<void> {
  await run('trips', 'readwrite', (s) => s.put(copy));
}
export async function removeOfflineTrip(id: number): Promise<void> {
  await run('trips', 'readwrite', (s) => s.delete(id));
}
/** Alle noch gültigen Reisen; Abgelaufenes wird dabei gelöscht. Früheste Abreise zuerst. */
export async function offlineTrips(today = localToday()): Promise<OfflineTrip[]> {
  const all = ((await run<OfflineTrip[]>('trips', 'readonly', (s) => s.getAll())) ?? []) as OfflineTrip[];
  const expired = all.filter((t) => tripCopyExpired(t, today));
  for (const t of expired) await removeOfflineTrip(t.id);
  return all.filter((t) => !expired.includes(t)).sort((a, b) => a.trip.start_date.localeCompare(b.trip.start_date) || a.id - b.id);
}
export async function offlineTrip(id: number): Promise<OfflineTrip | null> {
  return (await offlineTrips()).find((t) => t.id === id) ?? null;
}

// ---------------------------------------------------------------- Dokumente
export async function saveOfflineDocument(copy: OfflineDocument): Promise<void> {
  await run('docs', 'readwrite', (s) => s.put(copy));
}
export async function removeOfflineDocument(id: number): Promise<void> {
  await run('docs', 'readwrite', (s) => s.delete(id));
}
export async function offlineDocuments(today = localToday()): Promise<OfflineDocument[]> {
  const all = ((await run<OfflineDocument[]>('docs', 'readonly', (s) => s.getAll())) ?? []) as OfflineDocument[];
  const expired = all.filter((d) => docCopyExpired(d, today));
  for (const d of expired) await removeOfflineDocument(d.id);
  return all.filter((d) => !expired.includes(d)).sort((a, b) => a.meta.title.localeCompare(b.meta.title, 'de') || a.id - b.id);
}
