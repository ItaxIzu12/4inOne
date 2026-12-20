import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { AppIcon } from '../../../../shared/ui/icons/app-icon';
import { LinkHints } from '../../../../shared/features/connections/link-hints';
import { ConnectedObject } from '../../../../shared/features/connections/connections-api.service';

/** Erste Zeilen eines Notiztexts ohne Markdown-Zeichen, auf `max` Zeichen gekürzt. */
export function notePreview(body: string, max = 180): string {
  const plain = body.replace(/[#*_>`~-]+/g, ' ').replace(/\s+/g, ' ').trim();
  return plain.length > max ? plain.slice(0, max - 1).trimEnd() + '…' : plain;
}

/**
 * Notizkarte (Planner Phase 03; Notizen, Übersicht). Titel (oder erste Zeile), Vorschau (3 Zeilen), unten Datum,
 * Schlagworte, Anhänge, Verknüpfungen. Angeheftet: Nadel-Symbol + Wort für Bildschirmleser, keine Farbfläche.
 * Die ganze Karte öffnet die Notiz (ein Knopf); weitere Aktionen gehören in die Detailansicht oder app-row-menu daneben.
 *
 * Zustände: normal · Hover · Fokus · angeheftet · archiviert (gedämpft, Wort „Archiviert“) · ohne Titel.
 */
@Component({
  selector: 'app-planner-note-card',
  standalone: true,
  imports: [AppIcon, LinkHints],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'planner-note-card', '[class.is-pinned]': 'pinned()', '[class.is-archived]': 'archived()' },
  template: `
    <article class="pnc">
      <h3 class="pnc__title">
        <button type="button" class="pnc__open" (click)="open.emit()">
          @if (pinned()) {
            <app-icon class="pnc__pin" name="star" aria-hidden="true" /><span class="sr-only">Angeheftet: </span>
          }
          {{ heading() }}
        </button>
      </h3>
      @if (preview()) {
        <p class="pnc__body">{{ preview() }}</p>
      }
      <p class="pnc__meta">
        @if (archived()) {
          <span>Archiviert</span>
        }
        @if (updated()) {
          <span class="num">{{ updated() }}</span>
        }
        @for (t of tags(); track t) {
          <span class="pnc__tag">#{{ t }}</span>
        }
        @if (attachments()) {
          <span class="pnc__att"><app-icon name="file-text" aria-hidden="true" />{{ attachments() }}<span class="sr-only"> {{ attachments() === 1 ? 'Anhang' : 'Anhänge' }}</span></span>
        }
      </p>
      @if (links()?.length) {
        <app-link-hints class="pnc__links" [items]="links()" [compact]="true" />
      }
    </article>
  `,
  styles: `
    :host { display: block; min-width: 0; }
    .pnc {
      position: relative; display: flex; flex-direction: column; gap: var(--space-2); height: 100%; padding: var(--planner-card-padding);
      border: var(--border-width) solid var(--card-border); border-radius: var(--card-radius); background: var(--card-bg);
      transition: border-color var(--motion-fast) var(--ease-standard);
    }
    .pnc:hover { border-color: var(--border-strong); }
    .pnc:has(.pnc__open:focus-visible) { outline: var(--focus-ring); outline-offset: 2px; }
    .pnc__title { margin: 0; font-size: var(--planner-title-size); font-weight: var(--fw-semibold); line-height: 1.3; }
    .pnc__open { display: inline; padding: 0; border: 0; background: none; color: var(--text-primary); font: inherit; text-align: left; cursor: pointer; overflow-wrap: anywhere; }
    .pnc__open::after { content: ''; position: absolute; inset: 0; border-radius: inherit; }
    .pnc__open:focus-visible { outline: none; }
    .pnc__pin { width: 14px; height: 14px; margin-right: var(--space-1); vertical-align: -2px; color: var(--organization-accent); }
    .pnc__body { margin: 0; font-size: var(--fs-secondary); line-height: 1.5; color: var(--text-secondary); display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden; overflow-wrap: anywhere; }
    .pnc__meta { display: flex; flex-wrap: wrap; align-items: center; gap: 2px var(--space-3); margin: auto 0 0; font-size: var(--planner-meta-size); color: var(--text-secondary); }
    .pnc__tag { color: var(--organization-accent); }
    .pnc__att { display: inline-flex; align-items: center; gap: 2px; }
    .pnc__att app-icon { width: 14px; height: 14px; }
    .pnc__links { position: relative; }
    :host(.is-archived) .pnc { background: var(--surface-sunken); }
    :host(.is-archived) .pnc__open { color: var(--text-secondary); }
    .sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
    @media (prefers-reduced-motion: reduce) { .pnc { transition: none; } }
  `,
})
export class PlannerNoteCard {
  readonly title = input('');
  readonly body = input('');
  readonly pinned = input(false);
  readonly archived = input(false);
  /** Fertiger Text, z. B. „Gestern“, „3. Dez.“. */
  readonly updated = input('');
  readonly tags = input<readonly string[]>([]);
  readonly attachments = input(0);
  readonly links = input<readonly ConnectedObject[] | undefined>([]);
  readonly open = output<void>();

  /** Ohne Titel steht die erste nicht leere Zeile oben, der Rest in der Vorschau (wie in org-notes). */
  private readonly firstLine = computed(() => this.body().split('\n').find((l) => l.trim()) ?? '');
  readonly heading = computed(() => this.title().trim() || notePreview(this.firstLine(), 60) || 'Ohne Titel');
  readonly preview = computed(() => {
    if (this.title().trim()) return notePreview(this.body());
    const lines = this.body().split('\n');
    return notePreview(lines.slice(lines.indexOf(this.firstLine()) + 1).join(' '));
  });
}
