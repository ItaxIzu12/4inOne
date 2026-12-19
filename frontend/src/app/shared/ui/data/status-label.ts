import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { AppIcon, IconName } from '../icons/app-icon';

export type StatusTone = 'success' | 'warning' | 'error' | 'info' | 'neutral' | 'area';

const ICON: Record<StatusTone, IconName | null> = {
  success: 'check-circle',
  warning: 'info',
  error: 'info',
  info: 'info',
  neutral: null,
  area: null,
};

/**
 * Status in Worten (BUDGETS_V1: „Im Rahmen · Bald erreicht · Überschritten“): Text + Symbol in der Statusfarbe auf
 * ihrer Tönung. Nur für echten Zustand (AGENTS § 6: keine Abzeichen ohne Status). 24 px hoch, 13 px, nicht klickbar.
 */
@Component({
  selector: 'app-status-label',
  standalone: true,
  imports: [AppIcon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'status', '[attr.data-tone]': 'tone()' },
  template: `
    @if (icon(); as name) {
      <app-icon [name]="name" aria-hidden="true" />
    }
    <span>{{ text() }}</span>
  `,
  styles: `
    :host {
      display: inline-flex; align-items: center; gap: var(--space-2); min-height: 24px; max-width: 100%; padding: 2px var(--space-2);
      border-radius: var(--radius-pill); font-size: var(--fs-meta); font-weight: var(--fw-semibold); line-height: 1.2;
      flex: none; white-space: nowrap; /* UX-Audit 29.11.: „Bald erreicht“ brach in zwei Zeilen um */
      background: var(--status-neutral-bg, var(--surface-pressed)); color: var(--status-neutral-fg, var(--text-secondary));
    }
    :host app-icon { width: 14px; height: 14px; flex: none; }
    /* Bereichs-Hooks (--status-<ton>-fg/-bg, z. B. Travel Editorial): ohne Hook gelten die globalen Statusfarben. */
    :host([data-tone='success']) { background: var(--status-success-bg, var(--success-soft)); color: var(--status-success-fg, var(--success)); }
    :host([data-tone='warning']) { background: var(--status-warning-bg, var(--warning-soft)); color: var(--status-warning-fg, var(--warning)); }
    :host([data-tone='error']) { background: var(--status-error-bg, var(--error-soft)); color: var(--status-error-fg, var(--error)); }
    :host([data-tone='info']) { background: var(--info-soft); color: var(--info); }
    :host([data-tone='area']) { background: var(--status-area-bg, var(--area-soft, var(--surface-pressed))); color: var(--status-area-fg, var(--area-accent, var(--text-primary))); }
  `,
})
export class StatusLabel {
  readonly text = input.required<string>();
  readonly tone = input<StatusTone>('neutral');
  readonly icon = computed(() => ICON[this.tone()]);
}
