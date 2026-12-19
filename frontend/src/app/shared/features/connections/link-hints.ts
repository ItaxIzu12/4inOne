import { Component, DestroyRef, Signal, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { AuthService } from '../../../core/auth/auth.service';
import { DEMO_MODE } from '../../../core/demo-context';
import { AppIcon, IconName } from '../../ui/icons/app-icon';
import { ConnectedObject, ConnectionObjectType, ConnectionsApi } from './connections-api.service';

/** Höchstens so viele IDs je Abruf (wie SUMMARY_MAX_IDS im Backend). */
const MAX_IDS = 200;

const ICON: Record<ConnectionObjectType, IconName> = {
  TASK: 'check',
  CALENDAR_EVENT: 'calendar',
  SAVINGS_GOAL: 'finance',
  HOUSEHOLD_TASK: 'household',
  TRIP: 'travel',
  DEVICE: 'device',
  CONTRACT: 'file-text',
  BUDGET: 'finance',
  TRANSACTION: 'finance',
  PAYMENT_RULE: 'finance',
  PROJECT: 'flag',
  NOTE: 'file-text',
};

/**
 * Verknüpfungen sichtbar machen (31.10.2026): lädt für eine Liste von Objekten einer Art in EINEM Abruf, womit sie
 * verknüpft sind (GET /connections/summary/), und liefert sie als Signal `{ id: [Gegenstücke] }`. Nur für echte
 * Konten und die Demo; Fehler bleiben still — die Hinweise sind ein Zusatz, nie Voraussetzung.
 *
 * Im Injektionskontext einer Komponente aufrufen (Feld-Initialisierer), damit in der Demo der Demo-Dienst greift.
 * `refresh` (Planner Phase 09): ändert sich der Wert, wird neu geladen – z. B. nach dem Schließen eines Details, in dem
 * Verknüpfungen geändert worden sein können.
 */
export function connectionHints(
  type: ConnectionObjectType,
  ids: () => readonly (number | string)[],
  refresh: () => number = () => 0,
): Signal<Record<string, ConnectedObject[]>> {
  const api = inject(ConnectionsApi);
  const auth = inject(AuthService);
  const demo = inject(DEMO_MODE);
  const destroyed = inject(DestroyRef);
  const result = signal<Record<string, ConnectedObject[]>>({});
  let lastKey = '';
  let token = 0;
  let current: { unsubscribe(): void } | null = null;
  destroyed.onDestroy(() => current?.unsubscribe());
  effect(() => {
    const list = [...new Set(ids().map(String))].sort().slice(0, MAX_IDS);
    const enabled = demo || auth.isAuthenticated();
    const round = refresh();
    untracked(() => {
      const key = enabled && list.length ? `${list.join(',')}#${round}` : '';
      if (key === lastKey) return;
      lastKey = key;
      const mine = ++token;
      current?.unsubscribe();
      current = null;
      if (!key) {
        result.set({});
        return;
      }
      current = api.summary(type, list).subscribe({
        next: (map) => mine === token && result.set(map ?? {}),
        error: () => mine === token && result.set({}),
      });
    });
  });
  return result.asReadonly();
}

/**
 * Kleine Marken „✈ Berlin Wochenende“ an einem Eintrag: wohin er gehört. Nicht klickbar (sitzt oft in einem Knopf),
 * Farbe und Symbol des Bereichs; Text für Screenreader „verknüpft mit …“.
 *
 * `compact` (Planner Phase 03, 09.12.2026): nur die Bereichssymbole (je Bereich eins, höchstens drei) und bei mehr als
 * einer Verknüpfung die Zahl – für enge Stellen wie Termine im Kalender und Zeilen am Handy. Die Titel stehen dann
 * vollständig im Bildschirmleser-Text und im Tooltip.
 */
@Component({
  selector: 'app-link-hints',
  standalone: true,
  imports: [AppIcon],
  host: { '[class.is-compact]': 'compact()', '[attr.title]': 'compact() ? summary() : null' },
  template: `
    @if (compact()) {
      @if (visible().length) {
        <span class="hint hint--compact">
          @for (d of domains(); track d.domain) {
            <span [class]="'hint__dot dom-' + d.domain"><app-icon [name]="d.icon" aria-hidden="true" /></span>
          }
          @if (visible().length > 1) {
            <span class="hint__n num" aria-hidden="true">{{ visible().length }}</span>
          }
          <span class="sr-only">{{ summary() }}</span>
        </span>
      }
    } @else {
    @for (o of shown(); track o.type + o.id) {
      <span class="hint" [class]="'hint dom-' + o.domain"><app-icon [name]="icon(o.type)" aria-hidden="true" /><span class="sr-only">verknüpft mit </span><span class="hint__t">{{ o.title }}</span></span>
    }
    @if (more()) {
      <span class="hint hint--more">+{{ more() }}</span>
    }
    }
  `,
  styles: `
    :host {
      display: inline-flex;
      flex-wrap: wrap;
      gap: var(--space-1) var(--space-2);
      min-width: 0;
      max-width: 100%;
      vertical-align: middle;
    }
    .hint {
      display: inline-flex;
      align-items: center;
      gap: var(--space-1);
      max-width: 100%;
      min-height: 24px;
      padding: var(--space-1) var(--space-2);
      border-radius: var(--radius-md);
      background: var(--hint-soft);
      color: var(--hint-text);
      font-size: var(--fs-meta, 13px);
      font-weight: 600;
      line-height: 1.2;
    }
    /* Langer Titel bricht um statt abgeschnitten zu werden — man soll lesen können, wohin der Eintrag gehört */
    .hint__t {
      min-width: 0;
      overflow-wrap: break-word; /* erst an Leerzeichen, nur notfalls im Wort (vorher „Wochenend-e“) */
      hyphens: auto;
    }
    .hint app-icon {
      flex: 0 0 13px;
      width: 13px;
      height: 13px;
    }
    .dom-reisen { --hint-soft: var(--travel-soft, #e8f5fc); --hint-text: var(--travel-accent, #126f9c); }
    .dom-finanzen { --hint-soft: var(--finance-soft, #e3f4ee); --hint-text: var(--finance-accent, #0e7957); }
    .dom-haushalt { --hint-soft: var(--household-soft, #fff0e3); --hint-text: var(--household-accent, #a85212); }
    .dom-organisation { --hint-soft: var(--organization-soft, #f0edff); --hint-text: var(--organization-accent, #5843c6); }
    .hint--compact { gap: 2px; padding: 2px 6px 2px 2px; background: var(--surface-hover); color: var(--text-secondary); }
    .hint__dot { display: inline-grid; place-items: center; width: 20px; height: 20px; border-radius: 50%; background: var(--hint-soft); color: var(--hint-text); }
    .hint__dot app-icon { width: 12px; height: 12px; flex: 0 0 12px; }
    .hint__n { padding-left: 2px; font-size: var(--fs-caption, 12px); }
    .hint--more { --hint-soft: var(--surface-hover, #f2f1ec); --hint-text: var(--text-secondary, #4f5965); }
    .sr-only {
      position: absolute;
      width: 1px;
      height: 1px;
      overflow: hidden;
      clip: rect(0 0 0 0);
      white-space: nowrap;
    }
  `,
})
export class LinkHints {
  readonly items = input<readonly ConnectedObject[] | undefined>([]);
  /** Diese Art nicht zeigen (z. B. in der Reise selbst keine Reise-Marke). */
  readonly exclude = input<ConnectionObjectType | null>(null);
  readonly max = input(2);
  /** Nur Symbole und Zahl (siehe oben). */
  readonly compact = input(false);
  protected readonly visible = computed(() => (this.items() ?? []).filter((o) => o.type !== this.exclude()));
  protected readonly shown = computed(() => this.visible().slice(0, this.max()));
  protected readonly more = computed(() => Math.max(0, this.visible().length - this.max()));
  /** Je Bereich ein Symbol (Reihenfolge des ersten Auftretens), höchstens drei. */
  protected readonly domains = computed(() => {
    const seen = new Map<string, { domain: string; icon: IconName }>();
    for (const o of this.visible()) if (!seen.has(o.domain)) seen.set(o.domain, { domain: o.domain, icon: this.icon(o.type) });
    return [...seen.values()].slice(0, 3);
  });
  protected readonly summary = computed(() => {
    const titles = this.visible().map((o) => o.title);
    return titles.length ? `Verknüpft mit ${titles.join(', ')}` : '';
  });
  protected icon(type: ConnectionObjectType): IconName {
    return ICON[type] ?? 'link';
  }
}
