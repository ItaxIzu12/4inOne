import { ScrollHint } from '../../../shared/ui/directives/scroll-hint';
import { ProgressMeter } from '../../../shared/ui/data/progress-meter';
import { Component, DestroyRef, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { Observable, catchError, forkJoin, map, of } from 'rxjs';
import { ConnectionsApi, TripSavingsGoal } from '../../../shared/features/connections/connections-api.service';
import { AppIcon } from '../../../shared/ui/icons/app-icon';
import { ReisenApi, TravelDocument, Trip, TripBooking, TripDraft, TripEvent, TripIdea } from '../data/travel-api.service';
import type { TripTab } from '../shared/overview-logic';
import { BoardingPasses } from '../shared/boarding/boarding-passes';
import { FlightCard } from '../shared/flight-card/flight-card';
import { IDEA_KIND_META, ideaCategoryLabel } from '../shared/idea-logic';
import {
  Attention,
  actualCosts,
  attentionItems,
  completedTrips,
  draftRows,
  focusChoices,
  focusTrip,
  homeMode,
  homeSections,
  openChecklists,
  preparation,
  savedIdeas,
  savingsProgress,
  upcomingBookings,
} from '../shared/overview-logic';
import { formatMoney, itinerary, localDay, percent, shortRange } from '../shared/travel-logic';
import { TripPass } from '../shared/trip-pass';
import { TripCoverImage } from '../shared/trip-cover-image';

/** Was nicht geladen werden konnte – in Worten für den Hinweis „Nicht alles ließ sich laden“. */
type Part = 'Flüge' | 'Dokumente' | 'Ideen' | 'Entwürfe' | 'Buchungen' | 'Sparziele' | 'Ablauf' | 'Notiz';

/**
 * Reisen › Übersicht als persönlicher Travel Hub (docs/travel/TRAVEL_DASHBOARD.md): die laufende bzw. nächste Reise als
 * Bordkarte, darunter nur, was jetzt wichtig ist – nach festen Regeln (shared/overview-logic.ts,
 * TRAVEL_DASHBOARD_PRIORITY_RULES.md), nie geschätzt. Die Reihenfolge folgt dem Zustand (unterwegs, bald, später,
 * Entwurf, abgeschlossen, keine Reise). Bei mehreren Reisen wählt man den Fokus (Query `fokus`).
 *
 * Laden: einmal Flüge, Dokumente, Ideen, Entwürfe (parallel); je Fokus-Reise Buchungen und Sparziele, unterwegs dazu der
 * Ablauf; im Rückblick die eigene Notiz der zuletzt beendeten Reise. Reisen kommen von der Elternseite (keine zweite
 * Abfrage). Fehlt etwas, bleibt der Rest nutzbar und ein Hinweis nennt, was fehlt („Erneut versuchen“).
 */
@Component({
  selector: 'app-travel-home',
  imports: [AppIcon, ScrollHint, BoardingPasses, FlightCard, ProgressMeter, RouterLink, TripCoverImage, TripPass],
  templateUrl: './travel-home.html',
  styleUrls: ['../shared/trip-common.scss', './travel-home.scss'],
})
export class TravelHome {
  private readonly api = inject(ReisenApi);
  private readonly connections = inject(ConnectionsApi);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly destroy = inject(DestroyRef);

  readonly trips = input.required<Trip[]>();
  readonly open = output<{ id: number; tab?: TripTab }>();
  readonly create = output<void>();

  protected readonly today = localDay(new Date());
  protected readonly base = this.router.url.startsWith('/demo') ? '/demo/reisen' : '/reisen';
  protected readonly flights = signal<TripBooking[]>([]);
  protected readonly documents = signal<TravelDocument[]>([]);
  protected readonly ideas = signal<TripIdea[]>([]);
  protected readonly drafts = signal<TripDraft[]>([]);
  protected readonly bookings = signal<TripBooking[]>([]);
  protected readonly savings = signal<TripSavingsGoal[]>([]);
  protected readonly events = signal<TripEvent[]>([]);
  protected readonly reviewNote = signal<string | null>(null);
  protected readonly loaded = signal(false);
  /** Was beim letzten Laden fehlte – Basisdaten und Daten der Fokus-Reise getrennt, damit ein Neuladen nur das Nötige holt */
  private readonly baseFailed = signal<Part[]>([]);
  private readonly focusFailed = signal<Part[]>([]);
  readonly failed = computed(() => [...this.baseFailed(), ...this.focusFailed()]);
  readonly draftCount = computed(() => this.drafts().length);

  /** Ausgewählte Reise aus der Adresse (`?fokus=`); gilt nur, solange sie laufend oder kommend ist */
  private readonly chosen = toSignal(this.route.queryParamMap.pipe(map((q) => Number(q.get('fokus')) || null)), { initialValue: null });
  readonly choices = computed(() => focusChoices(this.trips(), this.today));
  readonly focus = computed(() => focusTrip(this.trips(), this.today, this.chosen()));
  /** Selbst gewählt und nicht die Reise, die die Regel nähme – dann heißt die Bordkarte „Ausgewählt“ statt „Als Nächstes“ */
  readonly picked = computed(() => {
    const auto = this.choices()[0]?.trip.id;
    return auto !== undefined && this.focus()?.id !== auto;
  });
  readonly history = computed(() => completedTrips(this.trips(), this.today));
  readonly mode = computed(() => homeMode(this.focus(), this.today, { drafts: this.draftCount(), completed: this.history().length }));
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
  readonly draftList = computed(() => draftRows(this.drafts(), formatMoney));
  /** Rückblick: die zuletzt beendete Reise groß, davor beendete als Historie */
  readonly review = computed(() => this.history()[0] ?? null);
  readonly reviewCosts = computed(() => {
    const trip = this.review();
    return trip ? actualCosts(trip) : null;
  });
  readonly showReview = computed(() => this.sections().includes('review') && !!this.review());

  // ---------- Unterwegs: heute ----------
  readonly todayEntries = computed(() => {
    const trip = this.focus();
    if (!trip || this.mode() !== 'ongoing') return [];
    return itinerary(trip, this.events(), this.today, this.bookings()).find((d) => d.today)?.entries ?? [];
  });
  /** Unterkunft heute Nacht: Buchung, die heute einschließt (nicht storniert), sonst die Kurzangabe der Reise */
  readonly tonightStay = computed(() => {
    const trip = this.focus();
    if (!trip) return '';
    const stay = this.bookings().find(
      (b) => b.kind === 'STAY' && b.status !== 'CANCELLED' && b.start_date <= this.today && (b.end_date ?? b.start_date) > this.today,
    );
    return stay?.title || stay?.provider || trip.accommodation.trim();
  });
  /** Bordkarten nur bei Flugreisen bzw. Reisen mit Flug – sonst wäre die Karte nur ein leerer Import-Hinweis */
  readonly showPasses = computed(() => {
    const trip = this.focus();
    return !!trip && (trip.transport_type === 'FLIGHT' || this.bookings().some((b) => b.kind === 'FLIGHT' && b.status !== 'CANCELLED'));
  });

  protected readonly range = shortRange;
  protected readonly money = formatMoney;
  protected readonly ideaMeta = IDEA_KIND_META;
  protected readonly ideaCategory = ideaCategoryLabel;

  constructor() {
    this.loadBase();
    // Daten der Fokus-Reise: neu bei anderer Reise oder anderem Zustand (unterwegs braucht den Ablauf)
    effect(() => {
      const id = this.focus()?.id ?? null;
      const ongoing = this.mode() === 'ongoing';
      untracked(() => this.loadFocus(id, ongoing));
    });
    effect(() => {
      const id = this.showReview() ? (this.review()?.id ?? null) : null;
      untracked(() => this.loadReviewNote(id));
    });
  }

  /** Erneut versuchen: nur, was gefehlt hat */
  retry(): void {
    if (this.baseFailed().length) this.loadBase();
    if (this.focusFailed().length) this.loadFocus(this.focus()?.id ?? null, this.mode() === 'ongoing');
    if (this.focusFailed().includes('Notiz')) this.loadReviewNote(this.review()?.id ?? null);
  }

  /** Eine Abfrage, die bei Fehler leer zurückkommt und ihren Namen in `failed` einträgt. */
  private soft<T>(source: Observable<T[]>, part: Part, failed: Part[]): Observable<T[]> {
    return source.pipe(
      catchError(() => {
        failed.push(part);
        return of([] as T[]);
      }),
    );
  }

  private loadBase(): void {
    const failed: Part[] = [];
    forkJoin({
      flights: this.soft(this.api.flights(), 'Flüge', failed),
      documents: this.soft(this.api.documents(), 'Dokumente', failed),
      ideas: this.soft(this.api.ideas(), 'Ideen', failed),
      drafts: this.soft(this.api.drafts(), 'Entwürfe', failed),
    })
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe(({ flights, documents, ideas, drafts }) => {
        this.flights.set(flights);
        this.documents.set(documents);
        this.ideas.set(ideas);
        this.drafts.set(drafts);
        this.baseFailed.set(failed);
        this.loaded.set(true);
      });
  }

  private loadFocus(id: number | null, ongoing: boolean): void {
    if (id === null) {
      this.bookings.set([]);
      this.savings.set([]);
      this.events.set([]);
      this.focusFailed.update((parts) => parts.filter((p) => p === 'Notiz'));
      return;
    }
    // Eine Anfrage je Angabe, gemeinsam abgewartet: fehlt eine, erscheinen die anderen trotzdem
    const failed: Part[] = [];
    forkJoin({
      bookings: this.soft(this.api.bookings(id), 'Buchungen', failed),
      savings: this.soft(this.connections.tripSavings(id), 'Sparziele', failed),
      events: ongoing ? this.soft(this.api.events(id), 'Ablauf', failed) : of([] as TripEvent[]),
    })
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe(({ bookings, savings, events }) => {
        if (this.focus()?.id !== id) return; // inzwischen andere Reise gewählt
        this.bookings.set(bookings);
        this.savings.set(savings);
        this.events.set(events);
        this.focusFailed.update((parts) => [...parts.filter((p) => p === 'Notiz'), ...failed]);
      });
  }

  private loadReviewNote(id: number | null): void {
    this.reviewNote.set(null);
    this.focusFailed.update((parts) => parts.filter((p) => p !== 'Notiz'));
    if (id === null) return;
    this.api
      .myNote(id)
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: (note) => this.reviewNote.set(note.text ?? ''),
        error: () => this.focusFailed.update((parts) => [...parts, 'Notiz']),
      });
  }

  /** Fokus wählen: in der Adresse, damit Zurück und Neuladen dieselbe Reise zeigen; die automatische Wahl ohne Parameter */
  choose(id: number, auto: boolean): void {
    void this.router.navigate([], { relativeTo: this.route, queryParams: { fokus: auto ? null : id }, queryParamsHandling: 'merge', replaceUrl: true });
  }

  go(item: Attention): void {
    if (item.target.kind === 'documents') this.nav('dokumente');
    else this.open.emit({ id: item.target.trip, tab: item.target.tab });
  }
  openDrafts(): void {
    void this.router.navigate([this.base, 'meine-reisen']);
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
