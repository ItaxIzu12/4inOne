import { ChangeDetectionStrategy, Component, ElementRef, input, model, viewChild } from '@angular/core';
import { AppIcon } from '../icons/app-icon';

/**
 * Suchfeld für Listen (Transaktionen, Aufgaben …): sichtbares Lupen-Symbol, Beschriftung für Bildschirmleser,
 * Löschen-Knopf mit 44-px-Klickfläche, Escape leert. Filtert selbst nichts — der Wert geht per `model` an die Liste.
 */
@Component({
  selector: 'app-search-field',
  standalone: true,
  imports: [AppIcon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <label class="search">
      <span class="sr-only">{{ label() }}</span>
      <app-icon class="search__icon" name="search" aria-hidden="true" />
      <input #field type="search" class="search__input" [placeholder]="placeholder()" [value]="value()" autocomplete="off"
        enterkeyhint="search" (input)="value.set(field.value)" (keydown.escape)="clear()" />
      @if (value()) {
        <button type="button" class="search__clear" [attr.aria-label]="'Suche leeren'" (click)="clear()">
          <app-icon name="close" aria-hidden="true" />
        </button>
      }
    </label>
  `,
  styles: `
    :host { display: block; min-width: 0; }
    .search {
      position: relative; display: flex; align-items: center; height: var(--control-height);
      border: var(--border-width) solid var(--field-border, var(--border-control)); border-radius: var(--field-radius, var(--radius-md));
      background: var(--field-bg, var(--surface-card));
    }
    .search:focus-within { outline: var(--focus-ring); outline-offset: var(--focus-offset); }
    .search__icon { width: 18px; height: 18px; margin: 0 var(--space-2) 0 var(--space-3); color: var(--text-secondary); flex: none; }
    .search__input {
      flex: 1; min-width: 0; height: 100%; border: 0; background: transparent; color: var(--text-primary);
      font: inherit; font-size: 15px; outline: none;
    }
    .search__input::-webkit-search-cancel-button { display: none; }
    .search__input::placeholder { color: var(--field-placeholder, var(--text-secondary)); }
    @media (max-width: 760px), (pointer: coarse) { .search__input { font-size: 16px; } }
    .search__clear {
      display: grid; place-items: center; width: var(--control-height); height: var(--control-height); flex: none;
      border: 0; background: transparent; color: var(--text-secondary); cursor: pointer; border-radius: var(--radius-md);
    }
    .search__clear:hover { color: var(--text-primary); }
    .search__clear:focus-visible { outline: var(--focus-ring); outline-offset: -4px; }
    .search__clear app-icon { width: 16px; height: 16px; }
  `,
})
export class SearchField {
  private readonly field = viewChild.required<ElementRef<HTMLInputElement>>('field');
  readonly value = model('');
  readonly label = input.required<string>();
  readonly placeholder = input('Suchen …');

  clear() {
    this.value.set('');
    this.field().nativeElement.focus();
  }
}
