import { ChangeDetectionStrategy, Component, ElementRef, inject, input, model } from '@angular/core';
import { AppIcon, IconName } from '../icons/app-icon';
import { ScrollHint } from '../directives/scroll-hint';

export interface SegmentOption<T extends string = string> {
  readonly value: T;
  readonly label: string;
  readonly icon?: IconName;
}

/**
 * Segment-Umschalter (DESIGN.md › Finanzen „Sage-Spur, gewähltes Feld weiß“): Filter (Alle · Ausgaben · Einnahmen ·
 * Geplant), Zeitraum, Art einer Transaktion. Als `radiogroup`: Pfeiltasten wechseln, Pos1/Ende springen; die Wahl
 * zeigt sich über Fläche, Gewicht und `aria-checked`, nicht nur über Farbe. 44 px hoch.
 */
@Component({
  selector: 'app-segmented',
  hostDirectives: [ScrollHint],
  standalone: true,
  imports: [AppIcon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { role: 'radiogroup', '[attr.aria-label]': 'label()', '[class.is-full]': 'fullWidth()', '[class.has-selection-indicator]': 'highlightSelection()', '(keydown)': 'onKeydown($event)' },
  template: `
    @for (option of options(); track option.value) {
      <button type="button" role="radio" class="seg__option" [attr.aria-checked]="option.value === value()"
        [attr.tabindex]="option.value === value() ? 0 : -1" (click)="value.set(option.value)">
        @if (option.icon) {
          <app-icon [name]="option.icon" aria-hidden="true" />
        }
        @if (highlightSelection() && option.value === value()) {
          <app-icon class="seg__check" name="check" aria-hidden="true" />
        }
        <span>{{ option.label }}</span>
      </button>
    }
  `,
  styles: `
    :host {
      display: inline-flex; gap: 2px; padding: 3px; min-height: var(--control-height); min-width: 0; max-width: 100%;
      border-radius: var(--radius-md); background: var(--surface-pressed); overflow-x: auto; scrollbar-width: none;
    }
    :host(.is-full) { display: flex; width: 100%; }
    :host(.is-full) .seg__option { flex: 1 1 0; }
    .seg__option {
      position: relative; display: inline-flex; align-items: center; justify-content: center; gap: var(--space-2); min-height: 38px; padding: 0 var(--space-3);
      border: 0; border-radius: var(--radius-sm); background: transparent; color: var(--text-secondary); font: inherit;
      font-size: var(--fs-secondary); font-weight: var(--fw-medium); white-space: nowrap; cursor: pointer;
      transition: background var(--motion-fast) var(--ease-standard), color var(--motion-fast) var(--ease-standard);
    }
    /* Optisch 38 px in der 44-px-Spur, Klickfläche über den Innenabstand auf 44 px (O16, 18.12.2026) */
    .seg__option::before { content: ''; position: absolute; inset: -3px 0; }
    /* 10 px statt --space-2: so bleibt auch „Alle“ mindestens 44 px breit (Touch-Ziel, reisen-a11y.spec.ts) */
    @media (max-width: 480px) { .seg__option { padding: 0 10px; } }
    .seg__option:hover { color: var(--text-primary); }
    .seg__option[aria-checked='true'] {
      background: var(--state-selected-bg, var(--surface-card)); color: var(--text-primary); font-weight: var(--fw-semibold);
      box-shadow: var(--elevation-1);
    }
    :host(.has-selection-indicator) .seg__option {
      min-width: 0;
      white-space: normal;
      overflow-wrap: anywhere;
    }
    :host(.has-selection-indicator) .seg__option[aria-checked='true'] {
      background: var(--area-fill);
      color: var(--area-on);
      font-weight: var(--fw-bold);
    }
    .seg__option:focus-visible { outline: var(--focus-ring); outline-offset: -2px; }
    :host(.has-selection-indicator) .seg__option[aria-checked='true']:focus-visible { outline-color: var(--area-on); }
    .seg__option app-icon { width: 16px; height: 16px; }
    .seg__check { flex: none; }
  `,
})
export class Segmented<T extends string = string> {
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  readonly options = input.required<readonly SegmentOption<T>[]>();
  readonly value = model.required<T>();
  readonly label = input.required<string>();
  readonly fullWidth = input(false);
  /** Hervorgehobene Auswahl für Segmentfelder in Formularen. */
  readonly highlightSelection = input(false);

  onKeydown(event: KeyboardEvent) {
    const list = this.options();
    const index = list.findIndex((o) => o.value === this.value());
    const target =
      event.key === 'ArrowRight' || event.key === 'ArrowDown' ? (index + 1) % list.length
      : event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? (index - 1 + list.length) % list.length
      : event.key === 'Home' ? 0
      : event.key === 'End' ? list.length - 1
      : -1;
    if (target < 0) return;
    event.preventDefault();
    this.value.set(list[target].value);
    queueMicrotask(() => this.host.nativeElement.querySelectorAll<HTMLButtonElement>('.seg__option')[target]?.focus());
  }
}
