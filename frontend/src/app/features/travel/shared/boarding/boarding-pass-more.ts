import { Component, DestroyRef, computed, inject, input, output, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { AppIcon } from '../../../../shared/ui/icons/app-icon';
import { ReisenApi, TripBooking } from '../../data/travel-api.service';
import { BoardingPass, passDate } from '../boarding-logic';
import { IMPORT_FIELDS, fileSize } from '../boarding-import-logic';

/**
 * Unter der Bordkarte im Vollbild (docs/travel/TRAVEL_BOARDING_PASS_IMPORT.md § 7): das Original der Airline öffnen,
 * was die Person beim Import korrigiert hat, und die Zuordnung zum Flug ändern. Nur mit Netz (auf /offline aus).
 */
@Component({
  selector: 'app-boarding-pass-more',
  imports: [AppIcon],
  templateUrl: './boarding-pass-more.html',
  styleUrl: './boarding-pass-more.scss',
})
export class BoardingPassMore {
  readonly pass = input.required<BoardingPass>();
  /** Zuordnung ändern erlaubt (eigene Liste, nicht ersetzt) */
  readonly canAssign = input(true);
  readonly assign = output<{ pass: BoardingPass; booking: number | null }>();

  private readonly api = inject(ReisenApi);
  private readonly destroyRef = inject(DestroyRef);
  readonly originalBusy = signal(false);
  readonly originalError = signal('');
  /** Flüge der Reise für „Zuordnung ändern“ – erst beim Aufklappen geladen */
  readonly flights = signal<TripBooking[] | null>(null);
  readonly flight = computed(() => this.flights()?.find((f) => f.id === this.pass().booking) ?? null);
  readonly corrected = computed(() =>
    (this.pass().corrected_fields ?? []).map((name) => IMPORT_FIELDS.find(([key]) => key === name)?.[1] ?? name).join(', '),
  );
  protected readonly fileSize = fileSize;

  /** Original in einem neuen Tab (PDF: Betrachter des Geräts, zoombar) bzw. als Datei (Wallet → Apple Wallet). Das
   * Fenster wird sofort geöffnet, sonst blockiert der Browser es nach dem Laden als Pop-up. */
  openOriginal(): void {
    const pass = this.pass();
    if (!pass.original || this.originalBusy()) return;
    const isPdf = pass.original.content_type === 'application/pdf';
    const tab = isPdf ? window.open('', '_blank') : null;
    this.originalBusy.set(true);
    this.originalError.set('');
    this.api
      .boardingPassOriginal(pass.id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (blob) => {
          this.originalBusy.set(false);
          const url = URL.createObjectURL(new Blob([blob], { type: pass.original!.content_type }));
          if (tab) {
            tab.location.href = url;
          } else {
            const link = document.createElement('a');
            link.href = url;
            if (isPdf) link.target = '_blank';
            else link.download = pass.original!.name || 'bordkarte.pkpass';
            link.rel = 'noopener';
            link.click();
          }
          setTimeout(() => URL.revokeObjectURL(url), 60_000);
        },
        error: (error: { status?: number }) => {
          tab?.close();
          this.originalBusy.set(false);
          this.originalError.set(
            error?.status === 0 ? 'Ohne Netz lässt sich das Original nicht öffnen. Der Code oben funktioniert auch offline.' : 'Das Original ließ sich nicht öffnen.',
          );
        },
      });
  }

  /** Flüge der Reise laden (für die Auswahl), sobald „Flug zuordnen“ aufgeklappt wird. */
  loadFlights(open: boolean): void {
    if (!open || this.flights() !== null) return;
    this.api
      .bookings(this.pass().trip)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({ next: (rows) => this.flights.set(rows.filter((b) => b.kind === 'FLIGHT' && b.status !== 'CANCELLED')), error: () => this.flights.set([]) });
  }
  flightLabel(f: TripBooking): string {
    return [`${f.from_place || '?'} → ${f.to_place || '?'}`, f.flight_number, passDate(f.start_date)].filter(Boolean).join(' · ');
  }
  choose(value: string): void {
    this.assign.emit({ pass: this.pass(), booking: value ? Number(value) : null });
  }

}
