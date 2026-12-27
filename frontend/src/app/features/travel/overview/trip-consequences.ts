import { ChangeDetectionStrategy, Component, ElementRef, effect, inject, input, output, signal, untracked } from '@angular/core';
import { ConnectionsApi, TripConsequence } from '../../../shared/features/connections/connections-api.service';
import { homeLinkError } from '../../../shared/features/connections/home-links-api.service';
import { AppIcon } from '../../../shared/ui/icons/app-icon';
import { Trip } from '../data/travel-api.service';
import type { TripTab } from '../shared/travel-logic';

const ICONS = { HOME_TASKS: 'home', SHOPPING: 'cart', PLANNER_TASK: 'list-checks', SAVINGS_GOAL: 'piggy', FINANCE: 'coins' } as const;

/**
 * „Was hängt an dieser Reise?“ (Travel TC7, 27.12.2026, docs/travel/TRAVEL_CONNECTION_ENGINE.md § 4): nach einer Absage
 * die offenen Folgen in den anderen Bereichen, je Folge ein eigener Knopf. Ohne Klick ändert sich nichts. Das Backend
 * rechnet die Liste bei jedem Aufruf neu und liefert nur, was die Person selbst auslösen darf.
 */
@Component({
  selector: 'app-trip-consequences',
  imports: [AppIcon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './trip-consequences.html',
  styleUrls: ['../shared/trip-common.scss', './trip-consequences.scss'],
})
export class TripConsequencesCard {
  private readonly api = inject(ConnectionsApi);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  readonly trip = input.required<Trip>();
  readonly openTab = output<TripTab>();

  protected readonly icons = ICONS;
  protected readonly items = signal<TripConsequence[] | null>(null);
  protected readonly hidden = signal(false);
  protected readonly loadError = signal('');
  protected readonly error = signal('');
  protected readonly status = signal('');
  protected readonly busy = signal<string | null>(null);
  protected readonly confirming = signal<string | null>(null);

  constructor() {
    effect(() => {
      this.trip();
      untracked(() => this.load());
    });
  }

  protected load(): void {
    this.loadError.set('');
    this.api.tripConsequences(this.trip().id).subscribe({
      next: (s) => this.items.set(s.items),
      error: (e: { status?: number }) => {
        if (e?.status === 403 || e?.status === 404) this.hidden.set(true);
        else this.loadError.set(homeLinkError(e, 'Die Folgen der Absage konnten nicht geladen werden.'));
      },
    });
  }

  protected act(item: TripConsequence): void {
    if (this.busy()) return;
    if (item.action.open_tab) this.openTab.emit(item.action.open_tab);
    else if (item.action.confirm && this.confirming() !== item.key) {
      this.confirming.set(item.key);
      this.focus('[data-confirm]');
    } else this.run(item);
  }

  protected cancel(item: TripConsequence): void {
    this.confirming.set(null);
    this.focus(`[data-key="${item.key}"]`);
  }

  private run(item: TripConsequence): void {
    this.busy.set(item.key);
    this.error.set('');
    this.status.set('');
    this.api.resolveTripConsequence(this.trip().id, item.key).subscribe({
      next: (s) => {
        this.done();
        this.items.set(s.items);
        this.status.set(s.detail ?? 'Erledigt.');
        this.focus('#tcq-h'); // der gedrückte Knopf ist weg
      },
      error: (e: { status?: number }) => {
        this.done();
        this.error.set(homeLinkError(e));
        if (e?.status === 409) this.load(); // anderswo schon erledigt: Liste auffrischen
        this.focus('#tcq-h');
      },
    });
  }

  private done(): void {
    this.busy.set(null);
    this.confirming.set(null);
  }

  private focus(selector: string): void {
    setTimeout(() => this.host.nativeElement.querySelector<HTMLElement>(selector)?.focus());
  }
}
