import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { AppIcon } from '../icons/app-icon';
import { ORBIT_ELEMENTS, orbitViewBox } from '../brand/orbit';

export type StateKind = 'loading' | 'empty' | 'error';

/**
 * Laden · Leer · Fehler in einem Baustein (DESIGN.md › „Laden: Skelette; Fehler bereichsbezogen mit ‚Erneut
 * versuchen'; Leerzustände ruhig mit einer Aktion“).
 *
 * - loading: Skelettzeilen in der Form des Inhalts, `role="status"` + `aria-busy`, ohne Dauerbewegung bei
 *   reduzierter Bewegung (globale Regel in styles.css).
 * - empty: dezente Orbit-Linie (Logo-Geometrie aus `shared/ui/brand/orbit.ts`, einfarbig, 30 % — die erlaubte flache
 *   Markenform für Leerzustände), Titel, ein Satz, höchstens eine Aktion.
 * - error: `role="alert"`, Klartext und „Erneut versuchen“.
 */
@Component({
  selector: 'app-state-block',
  standalone: true,
  imports: [AppIcon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[attr.data-kind]': 'kind()' },
  template: `
    @switch (kind()) {
      @case ('loading') {
        <div class="state__skeleton" [attr.data-shape]="shape()" role="status" aria-busy="true" [attr.aria-label]="title() || 'Wird geladen …'">
          @switch (shape()) {
            @case ('list') {
              @for (row of rowList(); track $index) {
                <span class="state__row"><span class="state__dot"></span><span class="state__lines"><span class="state__bar" [style.width.%]="row"></span><span class="state__bar state__bar--meta"></span></span></span>
              }
            }
            @case ('cards') {
              @for (row of rowList(); track $index) {
                <span class="state__card"><span class="state__bar" [style.width.%]="row"></span><span class="state__bar"></span><span class="state__bar state__bar--meta"></span></span>
              }
            }
            @default {
              @for (row of rowList(); track $index) {
                <span class="state__bar" [style.width.%]="row"></span>
              }
            }
          }
        </div>
      }
      @case ('error') {
        <div class="state__box" role="alert">
          <app-icon class="state__icon state__icon--error" name="info" aria-hidden="true" />
          <p class="state__title">{{ title() || 'Das konnte nicht geladen werden.' }}</p>
          @if (text()) {
            <p class="state__text">{{ text() }}</p>
          }
          <button type="button" class="state__action state__action--secondary" (click)="action.emit()">{{ actionLabel() || 'Erneut versuchen' }}</button>
        </div>
      }
      @default {
        <div class="state__box">
          <svg class="state__orbit" [attr.viewBox]="viewBox" aria-hidden="true" focusable="false">
            @for (el of orbit; track el.section) {
              <path [attr.d]="el.d" [attr.transform]="'rotate(' + el.rotate + ')'" />
            }
          </svg>
          <p class="state__title">{{ title() }}</p>
          @if (text()) {
            <p class="state__text">{{ text() }}</p>
          }
          @if (actionLabel()) {
            <button type="button" class="state__action" (click)="action.emit()">{{ actionLabel() }}</button>
          }
        </div>
      }
    }
  `,
  styles: `
    :host { display: block; }
    .state__box { display: flex; flex-direction: column; align-items: center; text-align: center; gap: var(--space-2); padding: var(--space-6) var(--space-4); }
    .state__orbit { width: 56px; height: 56px; margin-bottom: var(--space-2); fill: none; stroke: var(--area-accent, var(--text-secondary)); stroke-width: 26; opacity: 0.3; }
    .state__icon { width: 28px; height: 28px; }
    .state__icon--error { color: var(--error); }
    .state__title { margin: 0; font-weight: var(--fw-semibold); font-size: var(--fs-body); color: var(--text-primary); }
    .state__text { margin: 0; max-width: 42ch; font-size: var(--fs-secondary); color: var(--text-secondary); line-height: var(--lk-line-normal); }
    .state__action {
      margin-top: var(--space-3); min-height: var(--button-height); padding: 0 var(--space-4); border-radius: var(--button-radius);
      border: var(--border-width) solid transparent; background: var(--button-primary-bg); color: var(--button-primary-fg);
      font: inherit; font-size: var(--fs-button); font-weight: var(--fw-semibold); cursor: pointer;
    }
    .state__action:hover { background: var(--button-primary-bg-hover); }
    .state__action--secondary { background: var(--button-secondary-bg); color: var(--button-secondary-fg); border-color: var(--button-secondary-border); }
    .state__action--secondary:hover { background: var(--button-secondary-bg-hover); }
    .state__action:focus-visible { outline: var(--focus-ring); outline-offset: var(--focus-offset); }
    .state__skeleton { display: grid; gap: var(--space-3); padding: var(--space-2) 0; }
    .state__bar {
      display: block; height: 14px; border-radius: var(--radius-sm); background: var(--surface-pressed);
      animation: state-pulse 1.4s var(--ease-standard) infinite alternate;
    }
    .state__skeleton[data-shape='lines'] > .state__bar:first-child { height: 28px; }
    /* Liste (Aufgaben, Termine): Kreis wie der Haken + Titel + Metazeile, Zeilenhöhe wie die echte Zeile */
    .state__row { display: grid; grid-template-columns: 22px minmax(0, 1fr); align-items: center; gap: var(--space-3); min-height: 44px; padding: 0 var(--space-3); }
    .state__dot { width: 20px; height: 20px; border-radius: 50%; background: var(--surface-pressed); animation: state-pulse 1.4s var(--ease-standard) infinite alternate; }
    .state__lines { display: grid; gap: var(--space-2); }
    .state__bar--meta { width: 30% !important; height: 10px; }
    /* Karten (Projekte, Notizen): Raster wie die echten Karten */
    .state__skeleton[data-shape='cards'] { grid-template-columns: repeat(auto-fill, minmax(min(100%, 240px), 1fr)); }
    .state__card { display: grid; gap: var(--space-3); padding: var(--space-4); border: var(--border-width) solid var(--border-subtle); border-radius: var(--card-radius); }
    @keyframes state-pulse { from { opacity: 1; } to { opacity: 0.55; } }
  `,
})
export class StateBlock {
  readonly kind = input<StateKind>('empty');
  readonly title = input('');
  readonly text = input('');
  readonly actionLabel = input('');
  /** Anzahl Skelettzeilen (Form des erwarteten Inhalts). */
  readonly rows = input(3);
  /** Form des Skeletts: Zeilen (Standard), Liste mit Haken-Kreis, Kartenraster (Planner Phase 03). */
  readonly shape = input<'lines' | 'list' | 'cards'>('lines');
  readonly action = output<void>();

  readonly orbit = ORBIT_ELEMENTS;
  readonly viewBox = orbitViewBox();
  readonly rowList = computed(() => Array.from({ length: Math.max(1, this.rows()) }, (_, i) => (i === 0 ? 45 : 100 - ((i * 17) % 35))));
}
