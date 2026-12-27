import { DestroyRef, Injectable, computed, effect, inject, signal, untracked } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { forkJoin } from 'rxjs';
import { TripOfflineSync } from '../shared/trip-offline-sync';
import {
  PackingItem,
  ReisenApi,
  TravelDocument,
  Trip,
  TripBooking,
  TripBudgetCategory,
  TripEvent,
  TripExpense,
  TripTask,
} from './travel-api.service';

/**
 * Reise-Zustand der Seite Reisen (O3 Teil 3, 08.12.2026, vorher in travel.ts – Verhalten unverändert): alle sichtbaren
 * Reisen, die geöffnete Reise (aus ?trip=) und ihre Listen. Lädt die Liste einmal und leise neu, lädt die Listen einer
 * Reise, sobald sie geöffnet wird, und verwirft Antworten einer inzwischen anderen Reise. Bereitgestellt von der Seite
 * (`providers` in travel.ts), nicht global: jeder Seitenbesuch beginnt frisch.
 *
 * Die Listen bleiben beschreibbare Signale – Reiter und Dialoge übernehmen gespeicherte Einträge direkt, ohne neu zu laden.
 */
@Injectable()
export class TripStore {
  private readonly api = inject(ReisenApi);
  private readonly destroy = inject(DestroyRef);
  private readonly offline = inject(TripOfflineSync);

  // ---------- Reisen ----------
  readonly trips = signal<Trip[]>([]);
  readonly loading = signal(true);
  readonly error = signal('');
  /** Laden scheiterte ohne Netz (Status 0 bzw. Gerät offline): Hinweis auf die Offline-Kopien (/offline). */
  readonly noConnection = signal(false);

  // ---------- Geöffnete Reise ----------
  /** Aus ?trip= — null zeigt die Liste bzw. die Übersicht. */
  readonly selectedTripId = signal<number | null>(null);
  readonly selectedTrip = computed(() => this.trips().find((t) => t.id === this.selectedTripId()) ?? null);
  /** ?trip= zeigt auf eine Reise, die es nicht (mehr) gibt oder die man nicht sehen darf — gleiche Meldung für beides. */
  readonly missingTrip = computed(() => !this.loading() && !this.error() && this.selectedTripId() !== null && !this.selectedTrip());

  // ---------- Inhalte der geöffneten Reise ----------
  readonly packing = signal<PackingItem[]>([]);
  readonly tasks = signal<TripTask[]>([]);
  readonly events = signal<TripEvent[]>([]);
  /** Buchungen der Reise (Reisen V2 Stufe 2) – sichtbare: für Mitreisende plus die eigenen „Nur ich“. */
  readonly bookings = signal<TripBooking[]>([]);
  /** Dokumente der Reise (Reisen V2 Stufe 4) – eigene und für Mitreisende geteilte. */
  readonly documents = signal<TravelDocument[]>([]);
  readonly expenses = signal<TripExpense[]>([]);
  readonly budgetCategories = signal<TripBudgetCategory[]>([]);
  readonly detailLoading = signal(false);
  readonly detailError = signal('');
  /** Reise, deren Listen gerade geladen sind oder werden. */
  private detailFor: number | null = null;

  constructor() {
    // Geöffnete Reise wechselt (oder ist nach dem Laden der Liste endlich bekannt): ihre Listen laden, sonst leeren.
    effect(() => {
      const id = this.selectedTrip()?.id ?? null;
      untracked(() => {
        if (id !== null) this.loadDetail(id);
        else this.clearDetail();
      });
    });
  }

  /** Liste mit Ladezustand; `loaded` läuft nach Erfolg (z. B. Schnellerfassung ?neu=reise). */
  load(loaded?: (trips: Trip[]) => void): void {
    this.loading.set(true);
    this.error.set('');
    this.noConnection.set(false);
    this.api
      .trips()
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: (trips) => {
          this.trips.set(trips);
          this.loading.set(false);
          loaded?.(trips);
          void this.offline.dropMissing(trips);
        },
        error: (e: { status?: number } | null) => {
          this.loading.set(false);
          const offline = e?.status === 0 || (typeof navigator !== 'undefined' && navigator.onLine === false);
          this.noConnection.set(offline);
          this.error.set(
            offline
              ? 'Keine Verbindung. Deine Reisen lassen sich gerade nicht laden.'
              : 'Deine Reisen konnten nicht geladen werden. Bitte versuche es erneut.',
          );
        },
      });
  }
  /** Zähler auf den Karten leise aktualisieren — ohne Ladezustand, damit nichts springt. */
  refresh(): void {
    this.api
      .trips()
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({ next: (trips) => this.trips.set(trips), error: () => undefined });
  }

  // ---------- Liste ändern, ohne neu zu laden ----------
  /** Neue Reise anhängen (oder eine vorhandene mit derselben ID ersetzen, z. B. ein Entwurf mit Zeitraum). */
  add(trip: Trip): void {
    this.trips.update((list) => [...list.filter((t) => t.id !== trip.id), trip]);
  }
  /** Gespeicherte Felder in die vorhandene Reise übernehmen (Zähler aus der Liste bleiben). */
  merge(saved: Trip): void {
    this.trips.update((list) => list.map((t) => (t.id === saved.id ? { ...t, ...saved } : t)));
  }
  remove(id: number): void {
    this.trips.update((list) => list.filter((t) => t.id !== id));
  }

  // ---------- Listen der geöffneten Reise ----------
  /** Listen erneut laden – nach einem Fehler („Erneut versuchen“) oder nach Vorschlägen/Vorlagen. */
  reloadDetail(tripId = this.selectedTripId()): void {
    if (tripId !== null) this.loadDetail(tripId, true);
  }
  private clearDetail(): void {
    this.detailFor = null;
    this.packing.set([]);
    this.tasks.set([]);
    this.expenses.set([]);
    this.budgetCategories.set([]);
    this.bookings.set([]);
    this.documents.set([]);
  }
  private loadDetail(tripId: number, force = false): void {
    // Dieselbe Reise nach refresh() nicht neu laden — die Listen sind schon aktuell.
    if (!force && this.detailFor === tripId) return;
    this.detailFor = tripId;
    this.detailLoading.set(true);
    this.detailError.set('');
    forkJoin({
      packing: this.api.packingItems(tripId),
      tasks: this.api.tasks(tripId),
      events: this.api.events(tripId),
      bookings: this.api.bookings(tripId),
      documents: this.api.documents(tripId),
      expenses: this.api.expenses(tripId),
      budgetCategories: this.api.budgetCategories(tripId),
    })
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: (r) => {
          if (this.detailFor !== tripId) return;
          this.packing.set(r.packing);
          this.tasks.set(r.tasks);
          this.events.set(r.events);
          this.bookings.set(r.bookings);
          this.documents.set(r.documents);
          this.expenses.set(r.expenses);
          this.budgetCategories.set(r.budgetCategories);
          this.detailLoading.set(false);
          // Stufe 7: liegt die Reise offline auf diesem Gerät, die Kopie gleich mit auffrischen
          const loaded = this.selectedTrip();
          if (loaded?.id === tripId) void this.offline.refreshFrom(loaded, r.events, r.bookings);
        },
        error: () => {
          this.detailLoading.set(false);
          this.detailError.set('Diese Reise konnte nicht geladen werden.');
        },
      });
  }
}
