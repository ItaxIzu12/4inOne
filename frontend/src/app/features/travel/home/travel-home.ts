import { ProgressMeter } from '../../../shared/ui/data/progress-meter';
import { Component, DestroyRef, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Router, RouterLink } from '@angular/router';
import { catchError, forkJoin, of } from 'rxjs';
import { ConnectionsApi, TripSavingsGoal } from '../../../shared/features/connections/connections-api.service';
import { AppIcon } from '../../../shared/ui/icons/app-icon';
import { ReisenApi, TravelDocument, Trip, TripBooking, TripDraft, TripIdea } from '../data/travel-api.service';
import type { TripTab } from '../shared/overview-logic';
import { FlightCard } from '../shared/flight-card/flight-card';
import { IDEA_KIND_META, ideaCategoryLabel } from '../shared/idea-logic';
import { Attention, attentionItems, focusTrip, homeMode, homeSections, openChecklists, preparation, savedIdeas, savingsProgress, upcomingBookings } from '../shared/overview-logic';
import { formatMoney, localDay, percent, shortRange } from '../shared/travel-logic';
import { TripPass } from '../shared/trip-pass';

/**
 * Reisen › Übersicht (Reisen V2 Stufe 6, docs/travel/TRAVEL_OVERVIEW.md): die laufende bzw. nächste Reise als Bordkarte,
 * darunter nur, was jetzt wichtig ist – nach festen Regeln (shared/overview-logic.ts), nie geschätzt. Die Reihenfolge
 * der Bausteine folgt dem Reisestatus (unterwegs, bald, später, keine Reise). Lädt Flüge, eigene
 * Dokumente, Ideen sowie Buchungen und verknüpfte Sparziele der Fokus-Reise; fehlt eine dieser Zusatzangaben, bleibt
 * der Rest nutzbar. Ändert nichts – jede Karte führt an die Stelle, an der man es erledigt.
 */
@Component({
  selector: 'app-travel-home',
  imports: [AppIcon, FlightCard, ProgressMeter, RouterLink, TripPass],
  templateUrl: './travel-home.html',
  styleUrls: ['../shared/trip-common.scss', './travel-home.scss'],
})
export class TravelHome {
  private readonly api = inject(ReisenApi);
  private readonly connections = inject(ConnectionsApi);
  private readonly router = inject(Router);
  private readonly destroy = inject(DestroyRef);

  readonly trips = input.required<Trip[]>();
  readonly open = output<{ id: number; tab?: TripTab }>();
  readonly create = output<void>();

  protected readonly today = localDay(new Date());
  protected readonly base = this.router.url.startsWith('/demo') ? '/demo/reisen' : '/reisen';
  protected readonly flights = signal<TripBooking[]>([]);
  protected readonly documents = signal<TravelDocument[]>([]);
  protected readonly ideas = signal<TripIdea[]>([]);
  protected readonly bookings = signal<TripBooking[]>([]);
  protected readonly savings = signal<TripSavingsGoal[]>([]);
  protected readonly loaded = signal(false);
  protected readonly draftCount = signal(0);

  readonly focus = computed(() => focusTrip(this.trips(), this.today));
  readonly mode = computed(() => homeMode(this.focus(), this.today));
  readonly sections = computed(() => homeSections(this.mode()));
  readonly nextBookings = computed(() => upcomingBookings(this.bookings()));
  readonly attention = computed(() =>
    attentionItems({ trips: this.trips(), documents: this.documents(), bookings: this.bookings(), flights: this.flights() }, this.today),
  );
  readonly prep = computed(() => {
    const trip = this.focus();
    return trip ? preparation(trip, this.bookings().filter((b) => b.status !== 'CANCELLED').length) : [];
  });
  readonly checklists = computed(() => openChecklists(this.trips(), this.focus(), this.today));
  readonly nextFlights = computed(() => this.flights().slice(0, 2));
  readonly ideaList = computed(() => savedIdeas(this.ideas()));
  readonly saving = computed(() => savingsProgress(this.savings()));
  readonly budget = computed(() => {
    const trip = this.focus();
    const total = Number(trip?.budget_amount || 0);
    if (!trip || total <= 0) return null;
    const spent = Number(trip.budget_spent || 0);
    return { total, spent, pct: percent(spent, total), over: spent > total, currency: trip.currency };
  });

  protected readonly range = shortRange;
  protected readonly money = formatMoney;
  protected readonly ideaMeta = IDEA_KIND_META;
  protected readonly ideaCategory = ideaCategoryLabel;

  constructor() {
    // Flüge, Dokumente und Ideen einmal; Buchungen und Sparziele mit jeder neuen Fokus-Reise
    forkJoin({
      flights: this.api.flights().pipe(catchError(() => of([] as TripBooking[]))),
      documents: this.api.documents().pipe(catchError(() => of([] as TravelDocument[]))),
      ideas: this.api.ideas().pipe(catchError(() => of([] as TripIdea[]))),
      drafts: this.api.drafts().pipe(catchError(() => of([] as TripDraft[]))),
    })
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe(({ flights, documents, ideas, drafts }) => {
        this.flights.set(flights);
        this.documents.set(documents);
        this.ideas.set(ideas);
        this.draftCount.set(drafts.length);
        this.loaded.set(true);
      });
    effect(() => {
      const id = this.focus()?.id ?? null;
      untracked(() => this.loadFocus(id));
    });
  }

  private loadFocus(id: number | null): void {
    if (id === null) {
      this.bookings.set([]);
      this.savings.set([]);
      return;
    }
    // Getrennt: fehlt eine der beiden Angaben, erscheint die andere trotzdem
    this.api.bookings(id).pipe(catchError(() => of([] as TripBooking[])), takeUntilDestroyed(this.destroy)).subscribe((rows) => this.bookings.set(rows));
    this.connections
      .tripSavings(id)
      .pipe(catchError(() => of([] as TripSavingsGoal[])), takeUntilDestroyed(this.destroy))
      .subscribe((rows) => this.savings.set(rows));
  }

  go(item: Attention): void {
    if (item.target.kind === 'documents') this.nav('dokumente');
    else this.open.emit({ id: item.target.trip, tab: item.target.tab });
  }
  nav(page: 'entdecken' | 'fluege' | 'dokumente'): void {
    void this.router.navigate([this.base, page]);
  }
  openFocus(tab?: TripTab): void {
    const trip = this.focus();
    if (trip) this.open.emit({ id: trip.id, tab });
  }
  checklistText(row: { tasks: number; unpacked: number }): string {
    const parts: string[] = [];
    if (row.tasks) parts.push(row.tasks === 1 ? '1 Aufgabe offen' : `${row.tasks} Aufgaben offen`);
    if (row.unpacked) parts.push(row.unpacked === 1 ? '1 Teil ungepackt' : `${row.unpacked} Teile ungepackt`);
    return parts.join(' · ');
  }
  ideaWhere(idea: TripIdea): string {
    return [idea.place, idea.country].filter((v) => !!v).join(', ') || this.ideaCategory(idea);
  }
}
