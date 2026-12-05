import { ChangeDetectionStrategy, Component, DestroyRef, effect, inject, input, signal } from '@angular/core';
import { ReisenApi } from '../data/travel-api.service';
import { TravelMedia } from '../shared/travel-media/travel-media';

/**
 * Eigenes Titelbild einer Reise (docs/travel/TRAVEL_MY_TRIPS.md § 5): lädt die Datei über den geschützten Endpunkt
 * (`/trips/<id>/cover/`) und zeigt sie in `app-travel-media`. Ohne Bild oder wenn es nicht lädt, steht nichts –
 * die Karte funktioniert ohne Foto, es gibt keinen Ersatz aus Stock oder KI (TRAVEL_IMAGE_GUIDELINES.md).
 * `version` (z. B. `updated_at`) lädt nach einem Wechsel neu.
 */
@Component({
  selector: 'app-trip-cover-image',
  imports: [TravelMedia],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[hidden]': '!url()' },
  template: `
    @if (url(); as src) {
      <app-travel-media [src]="src" [ratio]="ratio()" />
    }
  `,
  styles: `
    :host {
      display: block;
    }
  `,
})
export class TripCoverImage {
  private readonly api = inject(ReisenApi);
  readonly tripId = input.required<number>();
  readonly hasCover = input(false);
  readonly version = input('');
  readonly ratio = input('16 / 9');
  readonly url = signal<string | null>(null);

  constructor() {
    let current: string | null = null;
    const release = () => {
      if (current) URL.revokeObjectURL(current);
      current = null;
    };
    effect((onCleanup) => {
      const id = this.tripId();
      void this.version();
      this.url.set(null);
      release();
      if (!this.hasCover()) return;
      const sub = this.api.tripCover(id).subscribe({
        next: (blob) => {
          current = URL.createObjectURL(blob);
          this.url.set(current);
        },
        error: () => this.url.set(null),
      });
      onCleanup(() => sub.unsubscribe());
    });
    inject(DestroyRef).onDestroy(release);
  }
}
