import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { AppIcon, IconName } from '../icons/app-icon';

export interface AreaTab<K extends string = string> {
  readonly key: K;
  readonly label: string;
  readonly icon?: IconName;
}

/**
 * Lokale Navigation eines Bereichs (Reiter Übersicht · Transaktionen · …) nach DESIGN.md › Reiter: 46 px, 16 px/400,
 * aktiv 600 mit Unterstrich in Bereichsfarbe (`--area-accent`), inaktiv `--text-secondary`; Handy 44 px, 13 px, nur
 * Text, wischbar. Als `tablist` mit ← → Pos1 Ende; die Seite hält Auswahl und `tabpanel`.
 * Die vier Bereiche tragen heute je eine eigene Kopie dieser Stile (z. B. `features/finance/shared/finance-blocks.scss`);
 * ihre Umstellung auf diesen Baustein ist ein eigener, freizugebender Schritt.
 */
@Component({
  selector: 'app-area-tabs',
  standalone: true,
  imports: [AppIcon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'area-tabs' },
  template: `
    <div class="area-tabs__list" role="tablist" [attr.aria-label]="label()" (keydown)="onKeydown($event)">
      @for (t of tabs(); track t.key) {
        <button type="button" role="tab" [id]="idPrefix() + t.key" [attr.aria-controls]="panelId()"
          [attr.aria-selected]="selected() === t.key" [attr.tabindex]="selected() === t.key ? 0 : -1" (click)="select.emit(t.key)">
          @if (t.icon) {
            <app-icon [name]="t.icon" aria-hidden="true" />
          }{{ t.label }}
        </button>
      }
    </div>
  `,
  styles: `
    :host { display: block; min-width: 0; }
    .area-tabs__list { display: flex; gap: 6px; border-bottom: var(--border-width) solid var(--border-subtle); overflow-x: auto; scrollbar-width: none; }
    button {
      display: inline-flex; align-items: center; gap: var(--space-2); flex: 0 0 auto; min-height: 46px; margin-bottom: -1px;
      padding: 0 14px; border: 0; border-bottom: 2.5px solid transparent; background: none; color: var(--text-secondary);
      font: inherit; font-size: var(--fs-body); font-weight: var(--fw-regular); white-space: nowrap; cursor: pointer;
      transition: color var(--motion-fast) var(--ease-standard), border-color var(--motion-fast) var(--ease-standard);
    }
    button:hover { color: var(--text-primary); }
    button[aria-selected='true'] { border-bottom-color: var(--area-accent, var(--text-primary)); color: var(--text-primary); font-weight: var(--fw-semibold); }
    button:focus-visible { outline: var(--focus-ring); outline-offset: -3px; border-radius: var(--radius-sm); }
    button app-icon { width: 18px; height: 18px; color: var(--area-accent, currentColor); }
    @media (max-width: 1024px) { button app-icon { display: none; } }
    @media (max-width: 760px) { button { min-height: var(--control-height); padding: 0 10px; font-size: var(--fs-meta); } }
  `,
})
export class AreaTabs<K extends string = string> {
  readonly tabs = input.required<readonly AreaTab<K>[]>();
  readonly selected = input.required<K>();
  readonly label = input.required<string>();
  /** Präfix der Reiter-IDs (`fin-tab-` → `fin-tab-overview`), damit das tabpanel `aria-labelledby` setzen kann. */
  readonly idPrefix = input.required<string>();
  readonly panelId = input.required<string>();
  readonly select = output<K>();

  onKeydown(event: KeyboardEvent) {
    const keys = this.tabs().map((t) => t.key);
    const index = keys.indexOf(this.selected());
    const target =
      event.key === 'ArrowRight' ? (index + 1) % keys.length
      : event.key === 'ArrowLeft' ? (index - 1 + keys.length) % keys.length
      : event.key === 'Home' ? 0
      : event.key === 'End' ? keys.length - 1
      : -1;
    if (target < 0) return;
    event.preventDefault();
    this.select.emit(keys[target]);
    queueMicrotask(() => document.getElementById(this.idPrefix() + keys[target])?.focus());
  }
}
