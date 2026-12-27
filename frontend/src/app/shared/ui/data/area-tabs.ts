import { ChangeDetectionStrategy, Component, ElementRef, effect, inject, input, output } from '@angular/core';
import { AppIcon, IconName } from '../icons/app-icon';
import { ScrollHint } from '../directives/scroll-hint';

export interface AreaTab<K extends string = string> {
  readonly key: K;
  readonly label: string;
  readonly icon?: IconName;
  /** Kürzere Beschriftung am Handy (bis 760 px), z. B. „Verträge“ statt „Verträge & Abos“. */
  readonly short?: string;
}

/**
 * Lokale Navigation eines Bereichs (Reiter Übersicht · Transaktionen · …) nach DESIGN.md › Reiter: 46 px, 16 px/400,
 * aktiv 600 mit Unterstrich in Bereichsfarbe (`--area-accent`), inaktiv `--text-secondary`; Handy 44 px, 13 px, nur
 * Text, wischbar. Als `tablist` mit ← → Pos1 Ende; die Seite hält Auswahl und `tabpanel`.
 * Seit 09.12.2026 nutzen alle vier Bereiche diesen Baustein (freigegeben; vorher je eine eigene Kopie der Stile).
 * Am Handy wischbar; der gewählte Reiter rückt innerhalb der Leiste ins Bild (die Seite scrollt dabei nicht).
 */
@Component({
  selector: 'app-area-tabs',
  standalone: true,
  imports: [AppIcon, ScrollHint],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'area-tabs' },
  template: `
    <div class="area-tabs__list" appScrollHint role="tablist" [attr.aria-label]="label()" (keydown)="onKeydown($event)">
      @for (t of tabs(); track t.key) {
        <button type="button" role="tab" [id]="idPrefix() + t.key" [attr.aria-controls]="panelId()"
          [attr.aria-selected]="selected() === t.key" [attr.tabindex]="selected() === t.key ? 0 : -1" (click)="select.emit(t.key)">
          @if (t.icon) {
            <app-icon [name]="t.icon" aria-hidden="true" />
          }@if (t.short) {<span class="area-tabs__full">{{ t.label }}</span><span class="area-tabs__short">{{ t.short }}</span>} @else {{{ t.label }}}
        </button>
      }
    </div>
  `,
  styles: `
    :host { display: block; min-width: 0; }
    /* Trennlinie als innerer Schatten: ein Rahmen plus margin-bottom: -1px am Reiter wurde von overflow-x unten um 1 px
       abgeschnitten (Unterstreichung 1,5 statt 2,5 px, Planner Phase 10). */
    .area-tabs__list { position: relative; display: flex; gap: var(--space-2); box-shadow: inset 0 calc(-1 * var(--border-width)) 0 var(--border-subtle); overflow-x: auto; scrollbar-width: none; }
    button {
      display: inline-flex; align-items: center; gap: var(--space-2); flex: 0 0 auto; min-height: 46px;
      padding: 0 var(--space-3); border: 0; border-bottom: 2.5px solid transparent; background: none; color: var(--text-secondary);
      font: inherit; font-size: var(--fs-body); font-weight: var(--fw-regular); white-space: nowrap; cursor: pointer;
      transition: color var(--motion-fast) var(--ease-standard), border-color var(--motion-fast) var(--ease-standard);
    }
    button:hover { color: var(--text-primary); }
    button[aria-selected='true'] { border-bottom-color: var(--area-accent, var(--text-primary)); color: var(--text-primary); font-weight: var(--fw-semibold); }
    button:focus-visible { outline: var(--focus-ring); outline-offset: -3px; border-radius: var(--radius-sm); }
    button app-icon { width: 18px; height: 18px; color: var(--area-accent, currentColor); }
    @media (max-width: 1024px) { button app-icon { display: none; } }
    .area-tabs__list::-webkit-scrollbar { display: none; }
    .area-tabs__short { display: none; }
    @media (prefers-reduced-motion: reduce) { button { transition: none; } }
    @media (max-width: 760px) {
      .area-tabs__list { gap: 0; }
      /* Füllen die Breite, wo sie passen (fünf Finanz-Reiter bei 390 px ohne Wischen); sonst wischbar */
      button { flex: 1 0 auto; justify-content: center; min-height: var(--control-height); padding: 0 var(--space-2); font-size: var(--fs-meta); }
      .area-tabs__full { display: none; }
      .area-tabs__short { display: inline; }
    }
    /* Eng, damit fünf Reiter ohne Wischen passen; Bereiche mit mehr Reitern (Reise: sechs) setzen --area-tabs-pad. */
    @media (max-width: 420px) { button { padding: 0 var(--area-tabs-pad, 2px); } }
    @media (max-width: 360px) { button { font-size: 12px; } }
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
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  constructor() {
    // Gewählten Reiter in der wischbaren Leiste sichtbar halten (nur waagerecht, kein scrollIntoView der Seite).
    effect(() => {
      const key = this.selected();
      setTimeout(() => this.reveal(key));
    });
  }

  private reveal(key: K): void {
    const list = this.host.nativeElement.querySelector<HTMLElement>('.area-tabs__list');
    const tab = list?.querySelector<HTMLElement>(`#${CSS.escape(this.idPrefix() + key)}`);
    if (!list || !tab || list.scrollWidth <= list.clientWidth) return;
    const left = tab.offsetLeft; // Leiste ist position: relative → offsetParent
    if (left < list.scrollLeft) list.scrollLeft = left - 8;
    else if (left + tab.offsetWidth > list.scrollLeft + list.clientWidth) list.scrollLeft = left + tab.offsetWidth - list.clientWidth + 8;
  }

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
