import { ChangeDetectionStrategy, Component, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import { Router } from '@angular/router';
import { AppIcon } from '../../../shared/ui/icons/app-icon';
import {
  SuggestionAction,
  SuggestionDto,
  SuggestionsApi,
} from '../../../shared/features/connections/suggestions-api.service';
import { Trip } from '../data/travel-api.service';
import type { TripTab } from '../shared/travel-logic';

type ApiError = { status?: number; error?: { detail?: string } | Record<string, string[] | string> };

function message(err: ApiError, fallback: string): string {
  const body = err?.error as Record<string, unknown> | undefined;
  const first = body ? (body['detail'] ?? Object.values(body)[0]) : null;
  return (Array.isArray(first) ? String(first[0]) : typeof first === 'string' ? first : '') || fallback;
}

/** Ansicht öffnen statt speichern: welcher Reiter bzw. Bereich. */
const NAVIGATE_TAB: Partial<Record<SuggestionAction['action'], TripTab>> = { open_packing: 'packliste', open_budget: 'budget', open_bookings: 'buchungen' };

/**
 * „Vorschläge zur Reise“ (Travel TC2, 18.12.2026, docs/travel/TRAVEL_CONNECTION_ENGINE.md § 4): zeigt, was die
 * Connection Engine zu dieser Reise erkennt – Packliste leer, Haushaltsaufgabe fällt in die Reise, Sparziel/Budget,
 * gebuchte Kosten noch nicht erfasst, Check-in noch nicht als Aufgabe (TC3), Zuhause nicht vorbereitet (TC6). Erkennen → Erklären → Vorschlagen → die Person entscheidet: jeder Vorschlag
 * nennt seinen Grund, nichts passiert ohne Klick, „Ausblenden“ merkt sich die Ablehnung nur für mich. Das Backend
 * rechnet jeden Vorschlag bei jedem Aufruf neu und liefert nur, was ich sehen und tun darf.
 */
@Component({
  selector: 'app-trip-suggestions-card',
  imports: [AppIcon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './trip-suggestions-card.html',
  styleUrls: ['../shared/trip-common.scss', './trip-suggestions-card.scss'],
})
export class TripSuggestionsCard {
  private readonly api = inject(SuggestionsApi);
  private readonly router = inject(Router);

  readonly trip = input.required<Trip>();
  /** Ein Reiter dieser Reise öffnen (Packliste, Budget). */
  readonly openTab = output<TripTab>();
  /** Etwas wurde gespeichert (Ausgabe erfasst, Aufgabe verschoben …): die Seite lädt die Reise-Daten neu. */
  readonly changed = output<void>();
  /** TC6 „Selbst auswählen“: die Karte „Zuhause vorbereiten“ mit der Auswahl öffnen. */
  readonly openHomePrep = output<void>();

  protected readonly items = signal<SuggestionDto[]>([]);
  protected readonly loaded = signal(false);
  protected readonly loadError = signal(false);
  protected readonly busy = signal<string | null>(null);
  protected readonly error = signal('');
  protected readonly status = signal('');
  /** Vorschlag, bei dem gerade eine Person ausgewählt wird („Jemand anderes übernimmt“). */
  protected readonly choosing = signal<string | null>(null);
  protected readonly member = signal<number | null>(null);
  // Nach dem letzten Vorschlag bleibt die Karte mit der Rückmeldung stehen, bis die Seite neu geöffnet wird
  protected readonly visible = computed(() => this.loaded() && (this.items().length > 0 || this.loadError() || !!this.status() || !!this.error()));

  private readonly financeBase = this.router.url.startsWith('/demo') ? '/demo/finanzen' : '/finanzen';

  constructor() {
    effect(() => {
      const id = this.trip().id;
      untracked(() => this.load(id));
    });
  }

  load(tripId = this.trip().id): void {
    this.api.forTrip(tripId).subscribe({
      next: (rows) => {
        this.items.set(rows);
        this.loaded.set(true);
        this.loadError.set(false);
      },
      error: (err: ApiError) => {
        this.loaded.set(true);
        // Reise nicht (mehr) sichtbar: keine Karte statt Fehler
        this.loadError.set(err?.status !== 403 && err?.status !== 404);
        this.items.set([]);
      },
    });
  }

  protected icon(s: SuggestionDto): 'luggage' | 'household' | 'piggy' | 'coins' | 'ticket' | 'home' {
    switch (s.kind) {
      case 'TRIP_PACKING': return 'luggage';
      case 'TRIP_HOUSEHOLD_TASK': return 'household';
      case 'TRIP_BOOKING_COST': return 'coins';
      case 'TRIP_CHECKIN_TASK': return 'ticket';
      case 'TRIP_HOME_PREP': return 'home';
      default: return 'piggy';
    }
  }

  protected act(s: SuggestionDto, a: SuggestionAction): void {
    if (this.busy()) return;
    if (a.navigate) {
      const tab = NAVIGATE_TAB[a.action];
      if (tab) this.openTab.emit(tab);
      else if (a.action === 'open_home_prep') this.openHomePrep.emit();
      else if (a.action === 'open_finance') void this.router.navigate([this.financeBase], { queryParams: { tab: 'goals' } });
      return;
    }
    if (a.needs_member) {
      this.choosing.set(s.key);
      this.member.set(s.detail.members?.[0]?.id ?? null);
      return;
    }
    this.send(s, a.action);
  }

  protected handOver(s: SuggestionDto): void {
    const id = this.member();
    if (id == null) return;
    this.send(s, 'hand_over', id);
  }

  private send(s: SuggestionDto, action: SuggestionAction['action'], memberId?: number): void {
    this.busy.set(s.key);
    this.error.set('');
    this.status.set('');
    this.api.accept(s.key, action, memberId).subscribe({
      next: (r) => {
        this.busy.set(null);
        this.choosing.set(null);
        this.status.set(r.detail);
        this.items.update((rows) => rows.filter((x) => x.key !== s.key));
        this.changed.emit();
        this.load();
      },
      error: (err: ApiError) => {
        this.busy.set(null);
        this.error.set(message(err, 'Das hat nicht geklappt. Bitte versuche es erneut.'));
        this.load();
      },
    });
  }

  protected dismiss(s: SuggestionDto): void {
    if (this.busy()) return;
    this.busy.set(s.key);
    this.error.set('');
    this.api.dismiss(s.key).subscribe({
      next: () => {
        this.busy.set(null);
        this.items.update((rows) => rows.filter((x) => x.key !== s.key));
        this.status.set(`„${s.title}“ ausgeblendet.`);
      },
      error: (err: ApiError) => {
        this.busy.set(null);
        this.error.set(message(err, 'Der Vorschlag ließ sich nicht ausblenden.'));
      },
    });
  }
}
