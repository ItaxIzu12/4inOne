import { Component, DestroyRef, effect, inject, input, output, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ModalForm } from '../../../shared/ui/form/modal-form';
import { ReisenApi, Trip } from '../data/travel-api.service';
import { localDay } from '../shared/travel-logic';
import { canArchive } from './trip-list-logic';

/**
 * Reise aus Meine Reisen löschen – immer mit Rückfrage, bei einer vergangenen Reise mit dem Tipp „archivieren“
 * (aus travel.ts gelöst, O3 Teil 2, 08.12.2026 – unverändert). Archivieren übernimmt die Seite.
 */
@Component({
  selector: 'app-trip-delete-dialog',
  imports: [ModalForm],
  templateUrl: './trip-delete-dialog.html',
  styleUrls: ['../shared/trip-dialog-base.scss', '../trip-dialogs.scss', '../shared/trip-editor-fields.scss'],
})
export class TripDeleteDialog {
  private readonly api = inject(ReisenApi);
  private readonly destroy = inject(DestroyRef);

  /** null = geschlossen */
  readonly trip = input<Trip | null>(null);
  readonly deleted = output<Trip>();
  readonly archive = output<Trip>();
  readonly closed = output<void>();

  readonly saving = signal(false);
  readonly error = signal('');

  constructor() {
    effect(() => {
      if (this.trip()) this.error.set('');
    });
  }

  canArchive(trip: Trip): boolean {
    return canArchive(trip, localDay(new Date()));
  }
  confirm(): void {
    const trip = this.trip();
    if (!trip || this.saving()) return;
    this.saving.set(true);
    this.api.removeTrip(trip.id).pipe(takeUntilDestroyed(this.destroy)).subscribe({
      next: () => {
        this.saving.set(false);
        this.deleted.emit(trip);
      },
      error: () => {
        this.saving.set(false);
        this.error.set('Die Reise konnte nicht gelöscht werden. Bitte versuche es erneut.');
      },
    });
  }
}
