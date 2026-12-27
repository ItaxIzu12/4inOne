import { ChangeDetectionStrategy, Component, computed, input, model, output } from '@angular/core';
import { AppIcon } from '../../../../shared/ui/icons/app-icon';
import { SearchField } from '../../../../shared/ui/data/search-field';
import { SegmentOption, Segmented } from '../../../../shared/ui/data/segmented';

export interface PlannerFilterChip {
  readonly key: string;
  readonly label: string;
}

/**
 * Filterleiste über Planner-Listen (Phase 03; Aufgaben, Notizen, Projekte & Ziele). Setzt nur globale Bausteine
 * zusammen: app-search-field (Suche) · app-segmented (eine Ansicht wählen) · Umschalt-Chips (mehrere Filter, z. B.
 * Priorität hoch, mit Verknüpfung) · „Zurücksetzen“, sobald etwas aktiv ist. Filtert nichts selbst – die Seite liest
 * `query`, `view`, `active`. Am Handy: Suche volle Breite, Ansicht darunter wischbar, Chips umbrechend.
 */
@Component({
  selector: 'app-planner-filter-bar',
  standalone: true,
  imports: [AppIcon, SearchField, Segmented],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'planner-filter-bar' },
  template: `
    <div class="pfb" role="search" [attr.aria-label]="label()">
      <app-search-field class="pfb__search" [label]="searchLabel()" [placeholder]="placeholder()" [(value)]="query" />
      @if (views().length) {
        <div class="pfb__views"><app-segmented [options]="views()" [(value)]="view" [label]="viewLabel()" /></div>
      }
    </div>
    @if (chips().length || isActive()) {
      <div class="pfb__chips">
        @for (c of chips(); track c.key) {
          <button type="button" class="pfb__chip" [attr.aria-pressed]="active().includes(c.key)" (click)="toggleChip(c.key)">
            @if (active().includes(c.key)) {
              <app-icon name="check" aria-hidden="true" />
            }
            {{ c.label }}
          </button>
        }
        @if (isActive()) {
          <button type="button" class="pfb__reset" (click)="reset()">Zurücksetzen</button>
        }
      </div>
    }
    <p class="sr-only" aria-live="polite">{{ resultText() }}</p>
  `,
  styles: `
    :host { display: grid; gap: var(--space-2); min-width: 0; }
    .pfb { display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-2) var(--space-3); }
    .pfb__search { flex: 1 1 240px; max-width: 420px; }
    .pfb__views { flex: 0 1 auto; min-width: 0; max-width: 100%; overflow-x: auto; scrollbar-width: none; }
    .pfb__chips { display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-2); }
    .pfb__chip {
      display: inline-flex; align-items: center; gap: var(--space-1); min-height: 36px; padding: 0 var(--space-3);
      border: var(--border-width) solid var(--border-control); border-radius: var(--chip-radius); background: var(--surface-card);
      color: var(--text-primary); font: inherit; font-size: var(--fs-secondary); cursor: pointer;
      transition: background-color var(--motion-fast) var(--ease-standard), border-color var(--motion-fast) var(--ease-standard);
    }
    /* 36 px sichtbar, 44 px Treffer */
    .pfb__chip { position: relative; }
    .pfb__chip::after { content: ''; position: absolute; inset: -4px 0; }
    .pfb__chip:hover { background: var(--surface-hover); }
    .pfb__chip[aria-pressed='true'] { border-color: var(--organization-accent); background: var(--organization-soft); color: var(--text-primary); font-weight: var(--fw-semibold); }
    .pfb__chip app-icon { width: 14px; height: 14px; color: var(--organization-accent); }
    .pfb__reset { min-height: 44px; padding: 0 var(--space-2); border: 0; background: none; color: var(--text-secondary); font: inherit; font-size: var(--fs-secondary); text-decoration: underline; text-underline-offset: 3px; cursor: pointer; }
    .pfb__reset:hover { color: var(--text-primary); }
    .pfb__chip:focus-visible, .pfb__reset:focus-visible { outline: var(--focus-ring); outline-offset: var(--focus-offset, 2px); }
    .sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
    @media (max-width: 760px) { .pfb__search { flex-basis: 100%; max-width: none; } }
    @media (prefers-reduced-motion: reduce) { .pfb__chip { transition: none; } }
  `,
})
export class PlannerFilterBar<V extends string = string> {
  readonly query = model('');
  readonly view = model<V>('' as V);
  readonly active = model<readonly string[]>([]);
  readonly views = input<readonly SegmentOption<V>[]>([]);
  readonly chips = input<readonly PlannerFilterChip[]>([]);
  /** Ansicht, auf die „Zurücksetzen“ springt (meist die erste). */
  readonly defaultView = input<V | null>(null);
  readonly label = input('Filter');
  readonly searchLabel = input('Suchen');
  readonly placeholder = input('Suchen …');
  readonly viewLabel = input('Ansicht');
  /** Anzahl Treffer – wird bei Änderung angesagt („4 Einträge“). */
  readonly results = input<number | null>(null);
  readonly cleared = output<void>();

  readonly isActive = computed(() => !!this.query() || this.active().length > 0 || (this.defaultView() !== null && this.view() !== this.defaultView()));
  readonly resultText = computed(() => {
    const n = this.results();
    if (n === null || !this.isActive()) return '';
    return n === 0 ? 'Keine Treffer' : `${n} Treffer`;
  });

  toggleChip(key: string): void {
    const now = this.active();
    this.active.set(now.includes(key) ? now.filter((k) => k !== key) : [...now, key]);
  }

  reset(): void {
    this.query.set('');
    this.active.set([]);
    const d = this.defaultView();
    if (d !== null) this.view.set(d);
    this.cleared.emit();
  }
}
