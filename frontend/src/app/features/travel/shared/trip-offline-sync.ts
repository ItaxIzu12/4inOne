import { Injectable, computed, inject, signal } from '@angular/core';
import { firstValueFrom, forkJoin, of } from 'rxjs';
import { catchError } from 'rxjs/operators';
import { BoardingPass } from './boarding-logic';
import { ReisenApi, TravelDocument, Trip, TripBooking, TripEvent } from '../data/travel-api.service';
import { saveOfflinePasses } from './boarding-offline';
import { OFFLINE_DOCS_LIMIT, canKeepOffline, fitsOffline, localToday, offlineBookings } from './trip-offline-logic';
import { offlineDocuments, offlineTrips, removeOfflineDocument, removeOfflineTrip, saveOfflineDocument, saveOfflineTrip } from './trip-offline';

/**
 * Offline nehmen, aktualisieren, wieder entfernen (Reisen V2 Stufe 7). Hält fest, welche Reisen und Dokumente auf
 * diesem Gerät liegen (mit Stand), und lädt beim Einschalten genau das, was offline gebraucht wird: Reise, Ablauf,
 * Buchungen samt Flügen und die eigenen Bordkarten bzw. die Datei des Dokuments. In der Demo aus (nichts Echtes
 * aufs Gerät) – `ReisenApi.cachesOffline`.
 */
@Injectable({ providedIn: 'root' })
export class TripOfflineSync {
  private readonly api = inject(ReisenApi);

  readonly available = this.api.cachesOffline && typeof indexedDB !== 'undefined';
  /** Reise-ID → Stand der Kopie (ISO) */
  readonly trips = signal<ReadonlyMap<number, string>>(new Map());
  /** Dokument-ID → belegte Bytes */
  readonly docs = signal<ReadonlyMap<number, number>>(new Map());
  readonly docsUsed = computed(() => [...this.docs().values()].reduce((sum, n) => sum + n, 0));
  readonly docsLimit = OFFLINE_DOCS_LIMIT;
  private loaded = false;

  /** Einmal pro Sitzung den Stand aus dem Gerät lesen (räumt Abgelaufenes dabei auf). */
  async load(force = false): Promise<void> {
    if (!this.available || (this.loaded && !force)) return;
    this.loaded = true;
    const [trips, docs] = await Promise.all([offlineTrips(), offlineDocuments()]);
    this.trips.set(new Map(trips.map((t) => [t.id, t.savedAt])));
    this.docs.set(new Map(docs.map((d) => [d.id, d.size])));
  }

  isTripOffline(id: number): boolean {
    return this.trips().has(id);
  }

  /** Reise offline nehmen bzw. die Kopie auffrischen. Wirft bei Netz-/Serverfehler. */
  async saveTrip(trip: Trip): Promise<void> {
    if (!this.available || !canKeepOffline(trip, localToday())) return;
    const { events, bookings, passes } = await firstValueFrom(
      forkJoin({
        events: this.api.events(trip.id),
        bookings: this.api.bookings(trip.id),
        // Bordkarten sind Zugabe – fehlen sie, geht der Rest trotzdem offline
        passes: this.api.boardingPasses(trip.id).pipe(catchError(() => of([] as BoardingPass[]))),
      }),
    );
    const savedAt = new Date().toISOString();
    await saveOfflineTrip({ id: trip.id, savedAt, trip, events, bookings: offlineBookings(bookings) });
    if (passes.length) saveOfflinePasses(trip.id, trip.title, passes, new Date(), trip.end_date);
    this.trips.update((m) => new Map(m).set(trip.id, savedAt));
  }

  /** Nach dem Laden einer Reise mit Netz: ist sie offline, die Kopie aus den frisch geladenen Daten auffrischen – ohne
   * weiteren Abruf; vorbei oder abgesagt → Kopie weg. Fehler bleiben ohne Folgen (dann gilt der alte Stand). */
  async refreshFrom(trip: Trip, events: TripEvent[], bookings: TripBooking[]): Promise<void> {
    if (!this.available) return;
    await this.load();
    if (!this.isTripOffline(trip.id)) return;
    if (!canKeepOffline(trip, localToday())) {
      await this.removeTrip(trip.id);
      return;
    }
    const savedAt = new Date().toISOString();
    try {
      await saveOfflineTrip({ id: trip.id, savedAt, trip, events, bookings: offlineBookings(bookings) });
      this.trips.update((m) => new Map(m).set(trip.id, savedAt));
    } catch {
      /* Speicher voll oder gesperrt – alter Stand bleibt */
    }
  }

  async removeTrip(id: number): Promise<void> {
    await removeOfflineTrip(id);
    this.trips.update((m) => {
      const next = new Map(m);
      next.delete(id);
      return next;
    });
  }

  isDocOffline(id: number): boolean {
    return this.docs().has(id);
  }

  /** Dokument mit Datei offline nehmen. Gibt einen Grund zurück, wenn es nicht geht, sonst ''. */
  async saveDocument(doc: TravelDocument, tripEnd: string | null): Promise<string> {
    if (!this.available || !doc.has_file) return 'Dieses Dokument hat keine Datei.';
    const others = this.docsUsed() - (this.docs().get(doc.id) ?? 0);
    if (!fitsOffline(others, doc.size)) return 'Auf diesem Gerät ist der Platz für Offline-Dokumente (50 MB) voll. Nimm zuerst ein anderes Dokument heraus.';
    const blob = await firstValueFrom(this.api.documentFile(doc.id));
    if (!fitsOffline(others, blob.size)) return 'Auf diesem Gerät ist der Platz für Offline-Dokumente (50 MB) voll. Nimm zuerst ein anderes Dokument heraus.';
    await saveOfflineDocument({ id: doc.id, savedAt: new Date().toISOString(), meta: doc, tripEnd, size: blob.size, type: blob.type || doc.content_type, blob });
    this.docs.update((m) => new Map(m).set(doc.id, blob.size));
    return '';
  }

  async removeDocument(id: number): Promise<void> {
    await removeOfflineDocument(id);
    this.docs.update((m) => {
      const next = new Map(m);
      next.delete(id);
      return next;
    });
  }
}
