import { DatePipe, DecimalPipe } from '@angular/common';
import { Component, effect, inject, input, output, signal, untracked } from '@angular/core';
import { AppIcon } from '../../../shared/ui/icons/app-icon';
import { StateBlock } from '../../../shared/ui/data/state-block';
import { Modal } from '../../../shared/ui/modal/modal';
import { Id, ShoppingTripDto } from '../data/household-api.service';
import { HAUSHALT_DATA_PROVIDER } from '../data/household-data-provider';
import { HomeFinanceLink } from '../shared/home-finance-link';
import { PurchasePantry } from './purchase-pantry';

/**
 * Einkaufshistorie (Home Phase 05): abgeschlossene Einkäufe als unveränderliche Momentaufnahme – Name, Menge, Datum,
 * Geschäft bleiben, auch wenn die Liste später umbenannt, geleert oder gelöscht wird. Den Betrag sieht der Haushalt;
 * ob und wo gebucht wurde, gehört zu den privaten Finanzen der Person, die eingekauft hat. Home Phase 08: je Einkauf
 * „In Vorräte“ (Übernahme je Artikel) und „In Finanzen“ (nur für die Person, die eingekauft hat).
 */
@Component({
  selector: 'app-shopping-history',
  imports: [AppIcon, DatePipe, DecimalPipe, HomeFinanceLink, Modal, PurchasePantry, StateBlock],
  templateUrl: './shopping-history.html',
  styleUrls: ['../shared/household-common.scss', './shopping-history.scss'],
})
export class ShoppingHistory {
  private readonly provider = inject(HAUSHALT_DATA_PROVIDER);
  readonly open = input.required<boolean>();
  /** null = alle Listen. */
  readonly listId = input<Id | null>(null);
  readonly listName = input('');
  readonly closed = output<void>();

  protected readonly trips = signal<ShoppingTripDto[] | null>(null);
  protected readonly error = signal(false);
  protected readonly expanded = signal<Id | null>(null);
  protected readonly allLists = signal(false);

  constructor() {
    effect(() => {
      if (!this.open()) return;
      this.listId();
      untracked(() => {
        this.allLists.set(false);
        this.load();
      });
    });
  }

  protected load(): void {
    this.trips.set(null);
    this.error.set(false);
    this.provider.getPurchases(this.allLists() ? null : this.listId()).subscribe({
      next: (trips) => {
        this.trips.set(trips);
        this.expanded.set(trips[0]?.id ?? null);
      },
      error: () => this.error.set(true),
    });
  }

  protected showAll(all: boolean): void {
    this.allLists.set(all);
    this.load();
  }

  protected toggle(id: Id): void {
    this.expanded.update((current) => (current === id ? null : id));
  }
}
