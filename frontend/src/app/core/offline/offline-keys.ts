/**
 * Offline-Einkaufsliste (22.11.2026): Schlüssel im Browser-Speicher dieses Geräts. Die Liste liegt dort nur, damit
 * sie im Laden ohne Netz lesbar und abhakbar bleibt; beim Abmelden (auch wenn die Sitzung abläuft) wird alles gelöscht
 * (AuthService.forceLogout → clearOfflineData).
 */
export const OFFLINE_SNAPSHOT_KEY = '4io-offline-einkauf';
export const OFFLINE_QUEUE_KEY = '4io-offline-einkauf-warteschlange';
/** Bordkarten (Schritt 1, docs/BORDKARTE_KONZEPT.md): damit sie am Gate auch ohne Netz da sind. */
export const OFFLINE_BOARDING_KEY = '4io-offline-bordkarten';
/** Reisen V2 Stufe 7: Offline-Kopie von Reisen und markierten Dokumenten (IndexedDB, features/travel/shared/trip-offline.ts). */
export const OFFLINE_TRAVEL_DB = 'lumiknot-reisen-offline';

export function clearOfflineData(): void {
  try {
    localStorage.removeItem(OFFLINE_SNAPSHOT_KEY);
    localStorage.removeItem(OFFLINE_QUEUE_KEY);
    localStorage.removeItem(OFFLINE_BOARDING_KEY);
  } catch {
    /* Speicher gesperrt (privates Fenster) – dann gab es auch nichts zu löschen */
  }
  try {
    // Reisen und Dokumente offline (Stufe 7): ganze Datenbank weg, auch Ausweis-Scans
    if (typeof indexedDB !== 'undefined') indexedDB.deleteDatabase(OFFLINE_TRAVEL_DB);
  } catch {
    /* kein IndexedDB – nichts gespeichert */
  }
}

/** Kam eine Anfrage wegen fehlenden Netzes nicht an (statt einer Antwort des Servers)? */
export function isNetworkError(error: unknown): boolean {
  const status = (error as { status?: number } | null)?.status;
  return status === 0 || (typeof navigator !== 'undefined' && navigator.onLine === false);
}
