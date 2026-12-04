import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { AppIcon, IconName } from '../../../../shared/ui/icons/app-icon';

/**
 * Bildfläche im Reise-Inhalt (docs/travel/TRAVEL_IMAGE_GUIDELINES.md): zeigt ein **eigenes** Foto der Person (Ideenbild,
 * später Titelbild der Reise) oder – ohne Foto – eine ruhige typografische Fläche in Deep Ocean mit Symbol und Ort.
 * Nie Stock- oder KI-Bilder, nie Seitenhintergrund, kein Text auf dem Foto (Text steht neben/unter der Fläche).
 * Das Foto ist Schmuck neben dem Titel der Karte → `alt=""`; wer etwas beschreiben will, setzt `alt`.
 */
@Component({
  selector: 'app-travel-media',
  standalone: true,
  imports: [AppIcon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[class.has-photo]': '!!src()', '[style.aspect-ratio]': 'ratio()' },
  template: `
    @if (src(); as photo) {
      <img [src]="photo" [alt]="alt()" loading="lazy" decoding="async" />
    } @else {
      <span class="media__placeholder" aria-hidden="true">
        <app-icon [name]="icon()" />
        @if (label()) {
          <b>{{ label() }}</b>
        }
      </span>
    }
  `,
  styles: `
    :host { display: block; overflow: hidden; background: var(--travel-surface-inverse, var(--travel-fill)); }
    img { display: block; width: 100%; height: 100%; object-fit: cover; }
    .media__placeholder {
      display: grid; align-content: end; gap: var(--space-2); height: 100%; box-sizing: border-box;
      padding: var(--space-4) 18px; color: var(--travel-text-inverse, var(--travel-on));
    }
    .media__placeholder app-icon { width: 22px; height: 22px; opacity: 0.85; }
    .media__placeholder b {
      font-family: var(--font-display); font-size: var(--media-label-size, 1.5rem); font-weight: var(--fw-bold);
      line-height: 1.1; overflow-wrap: anywhere;
    }
  `,
})
export class TravelMedia {
  /** Objekt-URL eines eigenen Fotos (über den geschützten Endpunkt geladen) – leer: Platzhalter. */
  readonly src = input<string | null | undefined>(null);
  readonly alt = input('');
  /** Platzhalter: Symbol und Ort (z. B. „Lissabon“), steht nur auf der Fläche, nie auf einem Foto. */
  readonly icon = input<IconName>('map-pin');
  readonly label = input('');
  readonly ratio = input('16 / 10');
}
