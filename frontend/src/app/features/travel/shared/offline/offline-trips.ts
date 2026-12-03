import { Component, DestroyRef, inject, signal } from '@angular/core';
import { AppIcon } from '../../../../shared/ui/icons/app-icon';
import { DOCUMENT_META, documentLabel, fileSize } from '../document-logic';
import { ItineraryDay, itinerary, shortRange } from '../travel-logic';
import { OfflineDocument, OfflineTrip, localToday, offlineStand } from '../trip-offline-logic';
import { offlineDocuments, offlineTrips } from '../trip-offline';

interface OfflineTripView {
  copy: OfflineTrip;
  range: string;
  stand: string;
  days: ItineraryDay[];
  stays: { id: number; title: string; address: string }[];
}

/**
 * Reisen ohne Netz (Reisen V2 Stufe 7) auf der Seite /offline: was die Person ausdrücklich offline genommen hat – Reise,
 * Ablauf Tag für Tag (mit Flügen und Unterkünften aus den Buchungen), Adressen der Unterkünfte zum Kopieren und die
 * offline markierten Dokumente. Liest nur aus IndexedDB (keine Sitzung, kein Netz nötig) und zeigt immer den Stand.
 */
@Component({
  selector: 'app-offline-trips',
  imports: [AppIcon],
  templateUrl: './offline-trips.html',
  styleUrl: './offline-trips.scss',
})
export class OfflineTrips {
  readonly trips = signal<OfflineTripView[]>([]);
  readonly docs = signal<OfflineDocument[]>([]);
  readonly message = signal('');
  readonly copied = signal<number | null>(null);
  protected readonly meta = DOCUMENT_META;
  protected readonly label = documentLabel;
  protected readonly size = fileSize;
  private readonly urls: string[] = [];

  constructor() {
    void this.load();
    inject(DestroyRef).onDestroy(() => this.urls.forEach((u) => URL.revokeObjectURL(u)));
  }

  private async load(): Promise<void> {
    const today = localToday();
    const [trips, docs] = await Promise.all([offlineTrips(today), offlineDocuments(today)]);
    const now = new Date();
    this.trips.set(
      trips.map((copy) => ({
        copy,
        range: shortRange(copy.trip),
        stand: offlineStand(copy.savedAt, now),
        days: itinerary(copy.trip, copy.events, today, copy.bookings).filter((d) => d.entries.length),
        stays: copy.bookings.filter((b) => b.kind === 'STAY' && b.address.trim()).map((b) => ({ id: b.id, title: b.title, address: b.address })),
      })),
    );
    this.docs.set(docs);
  }

  openDoc(d: OfflineDocument): void {
    this.message.set('');
    const url = URL.createObjectURL(d.blob);
    this.urls.push(url);
    const target = window.open(url, '_blank');
    if (!target) window.location.assign(url);
  }

  async copy(id: number, address: string): Promise<void> {
    try {
      await navigator.clipboard.writeText(address);
      this.copied.set(id);
      setTimeout(() => this.copied.set(null), 2500);
    } catch {
      this.message.set('Kopieren hat nicht geklappt – die Adresse steht oben zum Abschreiben.');
    }
  }
}
