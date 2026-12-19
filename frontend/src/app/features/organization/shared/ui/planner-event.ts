import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { AppIcon } from '../../../../shared/ui/icons/app-icon';
import { LinkHints } from '../../../../shared/features/connections/link-hints';
import { ConnectedObject } from '../../../../shared/features/connections/connections-api.service';

export type CalendarColorName = 'green' | 'blue' | 'amber' | 'rose' | 'violet' | 'slate';
export type PlannerEventVariant = 'block' | 'chip';

/**
 * Termin im Kalender (Planner Phase 03). `block` für Tages-/Wochenraster und Listen (Titel, Zeit, Ort), `chip` für
 * Monatszellen (eine Zeile: Punkt · Uhrzeit · Titel). Farbe = Kalender (`color` → data-color → --cal, global in
 * styles.css): Leiste links und eine leichte Tönung, Schrift bleibt Text-Farbe (≥ 5,8:1 hell und dunkel).
 *
 * Zustände: normal · Hover · Fokus · gewählt · vergangen (`past`, gedämpft) · läuft gerade (`now`, Wort „Jetzt“) ·
 * nur lesbar (`readonly`, Schloss + Bildschirmleser-Text; z. B. Abo, abgeleitet, gemeinsamer Kalender ohne Recht) ·
 * geändertes Vorkommen einer Serie (`changed`, Wort „Geändert“) · wiederkehrend (`recurring`, Symbol).
 */
@Component({
  selector: 'app-planner-event',
  standalone: true,
  imports: [AppIcon, LinkHints],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    class: 'planner-event',
    '[attr.data-color]': 'color()',
    '[attr.data-variant]': 'variant()',
    '[class.is-past]': 'past()',
    '[class.is-now]': 'now()',
    '[class.is-selected]': 'selected()',
  },
  template: `
    <button type="button" class="pe" [attr.aria-current]="selected() ? 'true' : null" (click)="open.emit()">
      @if (variant() === 'chip') {
        <span class="pe__dot" aria-hidden="true"></span>
        @if (time()) {
          <span class="pe__time num" aria-hidden="true">{{ time() }}</span>
        }
        <span class="pe__title" aria-hidden="true">{{ title() }}</span>
      } @else {
        <span class="pe__head" aria-hidden="true">
          <span class="pe__title">{{ title() }}</span>
          @if (readonly()) {
            <app-icon class="pe__icon" name="lock" />
          }
          @if (recurring()) {
            <app-icon class="pe__icon" name="repeat" />
          }
        </span>
        <span class="pe__meta" aria-hidden="true">
          @if (now()) {
            <span class="pe__now">Jetzt</span>
          }
          @if (time()) {
            <span class="num">{{ time() }}</span>
          }
          @if (changed()) {
            <span>Geändert</span>
          }
          @if (location()) {
            <span class="pe__loc"><app-icon name="map-pin" />{{ location() }}</span>
          }
        </span>
        @if (links()?.length) {
          <app-link-hints [items]="links()" [compact]="true" aria-hidden="true" />
        }
      }
      <span class="sr-only">{{ ariaLabel() }}</span>
    </button>
  `,
  styles: `
    :host { display: block; min-width: 0; }
    .pe {
      position: relative; display: flex; flex-direction: column; gap: 2px; width: 100%; min-height: var(--control-height); height: 100%;
      padding: var(--space-2) var(--space-2) var(--space-2) calc(var(--space-2) + var(--space-1)); overflow: hidden;
      border: var(--border-width) solid color-mix(in srgb, var(--cal) 28%, transparent); border-radius: var(--planner-event-radius);
      background: color-mix(in srgb, var(--cal) var(--planner-event-tint), var(--surface-card));
      color: var(--text-primary); font: inherit; text-align: left; cursor: pointer;
      transition: background-color var(--motion-fast) var(--ease-standard), border-color var(--motion-fast) var(--ease-standard);
    }
    .pe::before { content: ''; position: absolute; inset: 0 auto 0 0; width: 4px; background: var(--cal); }
    .pe:hover { background: color-mix(in srgb, var(--cal) 20%, var(--surface-card)); }
    .pe:focus-visible { outline: var(--focus-ring); outline-offset: 1px; }
    :host(.is-selected) .pe { border-color: var(--cal); box-shadow: inset 0 0 0 1px var(--cal); }
    :host(.is-past) .pe { background: var(--surface-card); border-color: var(--border-subtle); }
    :host(.is-past) .pe__title { color: var(--text-secondary); }
    .pe__head { display: flex; align-items: flex-start; gap: var(--space-1); min-width: 0; }
    .pe__title { min-width: 0; font-size: var(--fs-secondary); font-weight: var(--fw-semibold); line-height: 1.3; overflow-wrap: anywhere; }
    .pe__icon { flex: 0 0 14px; width: 14px; height: 14px; margin-top: 2px; color: var(--text-secondary); }
    .pe__meta { display: flex; flex-wrap: wrap; gap: 0 var(--space-2); font-size: var(--fs-caption); color: var(--text-secondary); }
    .pe__now { color: var(--planner-today-fg); font-weight: var(--fw-semibold); }
    .pe__loc { display: inline-flex; align-items: center; gap: 2px; min-width: 0; }
    .pe__loc app-icon { width: 12px; height: 12px; }
    app-link-hints { margin-top: 2px; }
    /* Monatszelle: eine Zeile, keine Fläche, nur Punkt */
    :host([data-variant='chip']) .pe {
      flex-direction: row; align-items: center; gap: var(--space-1); min-height: 28px; padding: 2px var(--space-1);
      border-color: transparent; background: transparent;
    }
    :host([data-variant='chip']) .pe::before { display: none; }
    :host([data-variant='chip']) .pe:hover { background: var(--planner-row-hover); }
    :host([data-variant='chip']) .pe__title { flex: 1 1 auto; font-weight: var(--fw-medium); font-size: var(--fs-caption); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .pe__dot { flex: 0 0 8px; width: 8px; height: 8px; border-radius: 50%; background: var(--cal); }
    .pe__time { flex: 0 0 auto; font-size: var(--fs-caption); color: var(--text-secondary); }
    .sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
    @media (prefers-reduced-motion: reduce) { .pe { transition: none; } }
    @media (forced-colors: active) { .pe::before, .pe__dot { background: CanvasText; } }
  `,
})
export class PlannerEvent {
  readonly title = input.required<string>();
  /** Fertiger Zeittext: „09:00–10:30“, „Ganztägig“, „ab 14:00“. */
  readonly time = input('');
  readonly location = input('');
  readonly color = input<CalendarColorName | string>('slate');
  /** Name des Kalenders, nur für Bildschirmleser („Kalender Familie“). */
  readonly calendar = input('');
  readonly variant = input<PlannerEventVariant>('block');
  readonly past = input(false);
  readonly now = input(false);
  readonly readonly = input(false);
  readonly recurring = input(false);
  readonly changed = input(false);
  readonly selected = input(false);
  readonly links = input<readonly ConnectedObject[] | undefined>([]);
  readonly open = output<void>();

  /** Ein zusammenhängender Satz statt vieler Einzelteile – Bildschirmleser lesen den Knopf am Stück (als Text im
   *  Knopf, nicht als aria-label: sichtbare Teile sind aria-hidden, WCAG 2.5.3 bleibt erfüllt). */
  readonly ariaLabel = computed(() => {
    const parts = [this.title()];
    if (this.now()) parts.push('läuft gerade');
    if (this.time()) parts.push(this.time());
    if (this.location()) parts.push(this.location());
    if (this.calendar()) parts.push(`Kalender ${this.calendar()}`);
    if (this.recurring()) parts.push('wiederkehrend');
    if (this.changed()) parts.push('geändert');
    if (this.readonly()) parts.push('nur lesbar');
    const titles = (this.links() ?? []).map((l) => l.title);
    if (titles.length) parts.push(`verknüpft mit ${titles.join(', ')}`);
    return parts.join(', ');
  });
}
