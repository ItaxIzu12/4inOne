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
      display: inline-flex; align-items: center; gap: 6px; min-height: 24px; max-width: 100%; padding: 2px 10px;
      border-radius: var(--radius-pill); font-size: var(--fs-meta); font-weight: var(--fw-semibold); line-height: 1.2;
      flex: none; white-space: nowrap; /* UX-Audit 29.11.: „Bald erreicht“ brach in zwei Zeilen um */
      background: var(--surface-pressed); color: var(--text-secondary);
    }
    :host app-icon { width: 14px; height: 14px; flex: none; }
    :host([data-tone='success']) { background: var(--success-soft); color: var(--success); }
    :host([data-tone='warning']) { background: var(--warning-soft); color: var(--warning); }
    :host([data-tone='error']) { background: var(--error-soft); color: var(--error); }
    :host([data-tone='info']) { background: var(--info-soft); color: var(--info); }
    :host([data-tone='area']) { background: var(--area-soft, var(--surface-pressed)); color: var(--area-accent, var(--text-primary)); }
  `,
})
export class StatusLabel {
  readonly text = input.required<string>();
  readonly tone = input<StatusTone>('neutral');
  readonly icon = computed(() => ICON[this.tone()]);
}
