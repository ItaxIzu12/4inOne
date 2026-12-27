import { Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { forkJoin } from 'rxjs';
import { AppShell } from '../../../layout/app-shell';
import { AppIcon } from '../../../shared/ui/icons/app-icon';
import { AppSelect, SelectOption } from '../../../shared/ui/form/select';
import { ReisenApi, Trip, TripBooking } from '../data/travel-api.service';
import { BoardingPass } from '../shared/boarding-logic';
import { BoardingPasses, boardingError } from '../shared/boarding/boarding-passes';
import { BoardingPassView } from '../shared/boarding/boarding-pass-view';
import { FlightCard } from '../shared/flight-card/flight-card';
import { TravelEditorialTheme } from '../shared/travel-editorial-theme';
import { TravelPageHeader } from '../shared/travel-page-header';
import { BookingEditor, BookingEditorRequest } from '../shared/booking-editor/booking-editor';
import { bookingSpan, bookingTitle } from '../shared/booking-logic';
import { shortRange } from '../shared/travel-logic';
import { FLIGHT_LEG, archiveStats, durationLabel, flightJourneys, journeyTitle } from '../shared/flight-logic';

/**
 * Reisen › Flüge & Bordkarten (Reisen V2 Stufe 3, Spezifikation § 4.4; Figma 9:329): kommende Flüge aller Reisen als
 * Flugkarten, Bordkarten der gewählten Reise (derselbe Baustein wie in der Reise), Flug erfassen, Flugarchiv. Nur
 * selbst eingetragene Daten – kein Live-Status, keine erzeugten Bordkarten.
 */
@Component({
  selector: 'app-flights-page',
  imports: [AppShell, AppIcon, AppSelect, BoardingPasses, BoardingPassView, FlightCard, TravelEditorialTheme, TravelPageHeader, BookingEditor],
  templateUrl: './flights-page.html',
  styleUrls: ['../shared/trip-common.scss', './flights-page.scss'],
})
export class FlightsPage {
  private readonly api = inject(ReisenApi);
  private readonly destroy = inject(DestroyRef);

  readonly flights = signal<TripBooking[]>([]);
  readonly passes = signal<BoardingPass[]>([]);
  readonly trips = signal<Trip[]>([]);
  readonly loading = signal(true);
  readonly error = signal('');
  /** Löschen/Zuordnen einer Bordkarte gescheitert – steht in der Vollbild-Ansicht. */
  readonly passError = signal('');
  readonly tripId = signal<number | null>(null);
  readonly openPassId = signal<number | null>(null);
  readonly openPass = computed(() => this.passes().find((p) => p.id === this.openPassId()) ?? null);
  readonly bookingRequest = signal<BookingEditorRequest | null>(null);
  readonly archive = signal<TripBooking[] | null>(null);
  readonly archiveError = signal('');

  /** Kommende Reisen, in denen ich Flüge eintragen darf (Besitzer:in oder Bearbeiter:in). */
  readonly editableTrips = computed(() => this.trips().filter((t) => t.my_role === 'OWNER' || t.my_role === 'EDITOR'));
  readonly tripOptions = computed<SelectOption[]>(() => this.trips().map((t) => ({ value: String(t.id), label: `${t.title} · ${shortRange(t)}` })));
  readonly selectedTrip = computed(() => this.trips().find((t) => t.id === this.tripId()) ?? null);
  readonly canEditSelected = computed(() => {
    const role = this.selectedTrip()?.my_role;
    return role === 'OWNER' || role === 'EDITOR';
  });
  readonly archiveByYear = computed(() => {
    const groups = new Map<string, TripBooking[]>();
    for (const f of this.archive() ?? []) groups.set(f.start_date.slice(0, 4), [...(groups.get(f.start_date.slice(0, 4)) ?? []), f]);
    return [...groups].map(([year, items]) => ({ year, items }));
  });

  /** Kommende Flüge als Verbindungen (Anschlüsse aus den Segmenten abgeleitet, TRAVEL_FLIGHT_SYSTEM.md § 3). */
  readonly journeys = computed(() => flightJourneys(this.flights()));
  readonly stats = computed(() => archiveStats(this.archive() ?? []));
  readonly checkinError = signal('');

  protected readonly title = bookingTitle;
  protected readonly journeyTitle = journeyTitle;
  protected readonly duration = durationLabel;
  protected readonly legs = FLIGHT_LEG;
  protected readonly span = bookingSpan;

  constructor() {
    this.load();
  }

  load(): void {
    this.loading.set(true);
    this.error.set('');
    forkJoin({ flights: this.api.flights(), passes: this.api.allBoardingPasses(), trips: this.api.trips('upcoming') })
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: ({ flights, passes, trips }) => {
          this.flights.set(flights);
          this.passes.set(passes);
          this.trips.set(trips);
          // Standard: die Reise des nächsten Flugs, sonst die nächste Reise
          if (this.tripId() === null || !trips.some((t) => t.id === this.tripId())) {
            const next = flights.find((f) => trips.some((t) => t.id === f.trip));
            this.tripId.set(next?.trip ?? trips[0]?.id ?? null);
          }
          this.loading.set(false);
        },
        error: () => {
          this.loading.set(false);
          this.error.set('Deine Flüge konnten nicht geladen werden.');
        },
      });
  }

  /** Nur die Liste der Flüge und Bordkarten neu laden (nach Speichern oder neuer Bordkarte). */
  refresh(): void {
    forkJoin({ flights: this.api.flights(), passes: this.api.allBoardingPasses() })
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({ next: ({ flights, passes }) => (this.flights.set(flights), this.passes.set(passes)), error: () => undefined });
  }

  passFor(f: TripBooking): BoardingPass | null {
    const id = f.boarding_passes?.[0];
    return id ? (this.passes().find((p) => p.id === id) ?? null) : null;
  }
  canEdit(f: TripBooking): boolean {
    const trip = this.trips().find((t) => t.id === f.trip);
    return !!trip && (trip.my_role === 'OWNER' || trip.my_role === 'EDITOR') && (f.mine || f.visibility === 'TRIP');
  }
  tripOf(f: TripBooking): Trip | null {
    return this.trips().find((t) => t.id === f.trip) ?? null;
  }

  addFlight(): void {
    if (this.selectedTrip()) this.bookingRequest.set({ kind: 'FLIGHT' });
  }
  edit(f: TripBooking): void {
    const trip = this.tripOf(f);
    if (!trip) return;
    this.tripId.set(trip.id);
    this.bookingRequest.set({ booking: f });
  }
  saved(): void {
    this.bookingRequest.set(null);
    this.refresh();
  }

  /** „Als eingecheckt markieren“ / zurücknehmen – den Zeitpunkt setzt das Backend. */
  setCheckedIn(f: TripBooking, done: boolean): void {
    this.checkinError.set('');
    this.api
      .saveBooking({ checked_in: done }, f.id)
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: (saved) => this.flights.update((rows) => rows.map((r) => (r.id === saved.id ? { ...r, ...saved, boarding_passes: r.boarding_passes, trip_title: r.trip_title } : r))),
        error: () => this.checkinError.set('Der Check-in-Status konnte nicht gespeichert werden.'),
      });
  }

  /** Flug einer Bordkarte bestätigen oder lösen (Original-Import, docs/travel/TRAVEL_BOARDING_PASS_IMPORT.md). */
  assignPass(event: { pass: BoardingPass; booking: number | null }): void {
    this.passError.set('');
    this.api
      .assignBoardingPass(event.pass.id, event.booking)
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({ next: () => this.refresh(), error: (error) => this.passError.set(boardingError(error, 'Die Zuordnung ließ sich nicht speichern.')) });
  }

  removePass(pass: BoardingPass): void {
    this.passError.set('');
    this.api
      .deleteBoardingPass(pass.id)
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: () => (this.openPassId.set(null), this.refresh()),
        error: (error) => this.passError.set(boardingError(error, 'Die Bordkarte ließ sich nicht löschen.')),
      });
  }

  loadArchive(open: boolean): void {
    if (!open || this.archive() !== null) return;
    this.archiveError.set('');
    this.api
      .flights(true)
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({ next: (rows) => this.archive.set(rows), error: () => this.archiveError.set('Das Flugarchiv konnte nicht geladen werden.') });
  }
  archiveLine(f: TripBooking): string {
    const day = new Date(`${f.start_date}T12:00:00Z`).toLocaleDateString('de-DE', { day: 'numeric', month: 'short', timeZone: 'UTC' });
    return [day, f.flight_number, f.airline].filter((v) => !!v).join(' · ');
  }
}
