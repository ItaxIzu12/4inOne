import { Component, computed, inject, input, signal } from '@angular/core';
import { AppIcon } from '../../../../shared/ui/icons/app-icon';
import { Trip } from '../../data/travel-api.service';
import { TripOfflineSync } from '../trip-offline-sync';
import { canKeepOffline, localToday, offlineStand } from '../trip-offline-logic';

/**
 * „Offline auf diesem Gerät“ (Reisen V2 Stufe 7) in der Reise-Übersicht: nur für kommende und laufende Reisen, nur mit
 * Konto (nicht in der Demo). Einschalten lädt Reise, Ablauf, Buchungen, Flüge und eigene Bordkarten aufs Gerät; der Stand
 * steht dabei, mit Netz frischt die Reise ihn beim Öffnen auf. Nach der Reise und beim Abmelden wird alles gelöscht.
 */
@Component({
  selector: 'app-trip-offline-card',
  imports: [AppIcon],
  template: `
    @if (sync.available && keepable()) {
      <section class="card off" aria-labelledby="off-h">
        <span class="off__icon" aria-hidden="true"><app-icon name="download" /></span>
        <div class="off__text">
          <h2 id="off-h">Offline auf diesem Gerät</h2>
          @if (stand(); as s) {
            <p class="muted" role="status">{{ s }} · Ablauf, Buchungen, Flüge und Bordkarten sind auch ohne Netz da (Startseite ohne Netz). Nach der Reise wird die Kopie gelöscht.</p>
          } @else {
            <p class="muted">Ablauf, Buchungen, Flüge und deine Bordkarten auch ohne Netz – z. B. am Flughafen. Liegt nur auf diesem Gerät, nach der Reise und beim Abmelden gelöscht.</p>
          }
          @if (error()) {
            <p class="off__error" role="alert">{{ error() }}</p>
          }
        </div>
        @if (stand()) {
          <button type="button" class="secondary off__btn" [disabled]="busy()" (click)="remove()">Offline-Kopie entfernen</button>
        } @else {
          <button type="button" class="primary off__btn" [disabled]="busy()" (click)="save()">
            <app-icon name="download" aria-hidden="true" />{{ busy() ? 'Wird gespeichert …' : 'Offline verfügbar machen' }}
          </button>
        }
      </section>
    }
  `,
  styleUrls: ['../trip-common.scss'],
  styles: `
    .off {
      display: grid;
      grid-template-columns: 40px minmax(0, 1fr) auto;
      align-items: center;
      gap: var(--space-3);
    }
    .off__icon {
      display: grid;
      place-items: center;
      width: 40px;
      height: 40px;
      border-radius: var(--radius-md);
      background: var(--blue-soft);
      color: var(--blue-text);
    }
    .off__icon app-icon {
      width: 20px;
      height: 20px;
    }
    .off__text {
      display: grid;
      gap: var(--space-1);
      min-width: 0;
    }
    .off__error {
      color: var(--error);
      font-size: var(--fs-secondary);
    }
    .off__btn {
      min-height: 44px;
      white-space: nowrap;
    }
    @media (max-width: 640px) {
      .off {
        grid-template-columns: 40px minmax(0, 1fr);
      }
      .off__btn {
        grid-column: 1 / -1;
        justify-content: center;
      }
    }
  `,
})
export class TripOfflineCard {
  protected readonly sync = inject(TripOfflineSync);
  readonly trip = input.required<Trip>();
  protected readonly busy = signal(false);
  protected readonly error = signal('');
  protected readonly keepable = computed(() => canKeepOffline(this.trip(), localToday()));
  protected readonly stand = computed(() => {
    const saved = this.sync.trips().get(this.trip().id);
    return saved ? offlineStand(saved) : '';
  });

  constructor() {
    void this.sync.load();
  }

  async save(): Promise<void> {
    this.busy.set(true);
    this.error.set('');
    try {
      await this.sync.saveTrip(this.trip());
    } catch {
      this.error.set('Die Reise konnte nicht offline gespeichert werden. Bitte mit Netz noch einmal versuchen.');
    } finally {
      this.busy.set(false);
    }
  }

  async remove(): Promise<void> {
    this.busy.set(true);
    await this.sync.removeTrip(this.trip().id);
    this.busy.set(false);
  }
}
