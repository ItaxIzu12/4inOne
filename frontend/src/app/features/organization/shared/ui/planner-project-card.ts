import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { AppIcon } from '../../../../shared/ui/icons/app-icon';
import { StatusLabel } from '../../../../shared/ui/data/status-label';
import { LinkHints } from '../../../../shared/features/connections/link-hints';
import { ConnectedObject } from '../../../../shared/features/connections/connections-api.service';
import { PlannerProgress, ProgressMeasure } from './planner-progress';

export type PlannerProjectKind = 'PROJECT' | 'GOAL';
export type PlannerProjectStatus = 'PLANNED' | 'ACTIVE' | 'PAUSED' | 'COMPLETED' | 'CANCELLED';

const STATUS: Record<PlannerProjectStatus, { text: string; tone: 'neutral' | 'success' | 'warning' | 'info' }> = {
  PLANNED: { text: 'Geplant', tone: 'neutral' },
  ACTIVE: { text: 'Aktiv', tone: 'info' },
  PAUSED: { text: 'Pausiert', tone: 'warning' },
  COMPLETED: { text: 'Abgeschlossen', tone: 'success' },
  CANCELLED: { text: 'Abgebrochen', tone: 'neutral' },
};

/**
 * Projekt- oder Zielkarte (Planner Phase 03; Projekte & Ziele, Übersicht). Kopf: Art + Status, Titel als Knopf über
 * die ganze Karte (eine Aktion je Karte), darunter Fortschritt (Meilensteine, sonst Aufgaben), Zieldatum und nächster
 * Schritt, unten Verknüpfungen. Farbe des Projekts nur als schmale Leiste oben – keine bunte Fläche.
 *
 * Zustände: normal · Hover (Rand) · Fokus (Ring um die Karte) · überfällig (`late`: Zieldatum mit Wort „Überfällig“)
 * · pausiert/abgebrochen (gedämpft) · abgeschlossen (Fortschritt grün, Status).
 */
@Component({
  selector: 'app-planner-project-card',
  standalone: true,
  imports: [AppIcon, StatusLabel, LinkHints, PlannerProgress],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'planner-project-card', '[attr.data-color]': 'color()', '[class.is-muted]': 'muted()', '[class.is-static]': '!interactive()' },
  template: `
    <article class="ppc">
      <p class="ppc__kind">
        <app-icon [name]="kind() === 'GOAL' ? 'flag' : 'folder'" aria-hidden="true" />{{ kind() === 'GOAL' ? 'Ziel' : 'Projekt' }}
        <app-status-label class="ppc__status" [text]="statusInfo().text" [tone]="statusInfo().tone" />
      </p>
      <h3 class="ppc__title">
        @if (interactive()) {
          <button type="button" class="ppc__open" (click)="open.emit()">{{ title() }}</button>
        } @else {
          <span class="ppc__open">{{ title() }}</span>
        }
      </h3>
      @if (description()) {
        <p class="ppc__desc">{{ description() }}</p>
      }
      <app-planner-progress [done]="done()" [total]="total()" [label]="'Fortschritt ' + title()" [unit]="unit()" [measure]="measure()" />
      @if (target() || next() || goal()) {
        <dl class="ppc__facts">
          @if (target()) {
            <div [class.is-late]="late()"><dt>Ziel</dt><dd class="num">@if (late()) {<strong>Überfällig · </strong>}{{ target() }}</dd></div>
          }
          @if (next()) {
            <div><dt>Nächster Schritt</dt><dd>{{ next() }}</dd></div>
          }
          @if (goal()) {
            <div><dt>Für Ziel</dt><dd>{{ goal() }}</dd></div>
          }
        </dl>
      }
      @if (links()?.length) {
        <app-link-hints class="ppc__links" [items]="links()" [max]="2" />
      }
    </article>
  `,
  styles: `
    :host { display: block; min-width: 0; }
    .ppc {
      position: relative; display: flex; flex-direction: column; gap: var(--space-3); height: 100%; padding: var(--planner-card-padding);
      border: var(--border-width) solid var(--card-border); border-radius: var(--card-radius); background: var(--card-bg); overflow: hidden;
      transition: border-color var(--motion-fast) var(--ease-standard);
    }
    .ppc::before { content: ''; position: absolute; inset: 0 0 auto; height: 3px; background: var(--cal, var(--organization-graphic)); }
    .ppc:hover { border-color: var(--border-strong); }
    .ppc:has(.ppc__open:focus-visible) { outline: var(--focus-ring); outline-offset: 2px; }
    .ppc__kind { display: flex; align-items: center; gap: var(--space-1); margin: 0; font-size: var(--planner-meta-size); color: var(--text-secondary); }
    .ppc__kind app-icon { width: 14px; height: 14px; color: var(--organization-accent); }
    .ppc__status { margin-left: auto; }
    .ppc__title { margin: 0; font-family: var(--font-display); font-size: var(--fs-card-heading); font-weight: var(--fw-semibold); line-height: 1.3; }
    .ppc__open { padding: 0; border: 0; background: none; color: var(--text-primary); font: inherit; text-align: left; overflow-wrap: anywhere; }
    button.ppc__open { cursor: pointer; }
    button.ppc__open::after { content: ''; position: absolute; inset: 0; }
    :host(.is-static) .ppc:hover { border-color: var(--card-border); }
    .ppc__open:focus-visible { outline: none; }
    .ppc__desc { margin: 0; font-size: var(--fs-secondary); color: var(--text-secondary); display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
    .ppc__facts { display: grid; gap: var(--space-1); margin: 0; font-size: var(--planner-meta-size); }
    .ppc__facts div { display: flex; gap: var(--space-2); min-width: 0; }
    .ppc__facts dt { flex: 0 0 auto; color: var(--text-secondary); }
    .ppc__facts dd { margin: 0; min-width: 0; color: var(--text-primary); overflow-wrap: anywhere; }
    .ppc__facts .is-late dd strong { color: var(--error); font-weight: var(--fw-semibold); }
    .ppc__links { position: relative; margin-top: auto; }
    :host(.is-muted) .ppc__open, :host(.is-muted) .ppc__desc { color: var(--text-secondary); }
    @media (prefers-reduced-motion: reduce) { .ppc { transition: none; } }
  `,
})
export class PlannerProjectCard {
  readonly title = input.required<string>();
  readonly kind = input<PlannerProjectKind>('PROJECT');
  readonly status = input<PlannerProjectStatus>('ACTIVE');
  readonly description = input('');
  readonly color = input('violet');
  readonly done = input(0);
  readonly total = input(0);
  /** „Meilensteinen“ oder „Aufgaben“ – woraus der Fortschritt zählt. */
  readonly unit = input('Meilensteinen');
  /** Eigene Fortschrittsanzeige (Gewicht, Messwert, Schätzung); null = Zählung done/total. */
  readonly measure = input<ProgressMeasure | null>(null);
  /** Titel des Ziels, dem das Projekt dient. */
  readonly goal = input('');
  /** Zieldatum als fertiger Text. */
  readonly target = input('');
  readonly late = input(false);
  readonly next = input('');
  readonly links = input<readonly ConnectedObject[] | undefined>([]);
  /** false: Karte nur zum Lesen (kein Knopf), solange es keine Detailansicht gibt. */
  readonly interactive = input(true);
  readonly open = output<void>();

  readonly statusInfo = computed(() => STATUS[this.status()]);
  readonly muted = computed(() => this.status() === 'PAUSED' || this.status() === 'CANCELLED');
}
