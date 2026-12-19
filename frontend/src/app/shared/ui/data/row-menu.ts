import { Component, DestroyRef, ElementRef, computed, inject, input, output, signal, viewChild } from '@angular/core';
import { AppIcon, IconName } from '../icons/app-icon';
import { closeOnOutsideScroll, hidePanel, positionPanel, revealPanel, showPanel } from '../form/popover';

export interface RowMenuItem {
  key: string;
  label: string;
  icon?: IconName;
  disabled?: boolean;
  danger?: boolean;
}

/**
 * „…“-Knopf mit kleinem Aktionsmenü für Zeilen und Karten (Haushalt-Reiter: Routinen,
 * Verträge, Einkaufslisten; Reisen: Meine Reisen). Das Panel liegt per Popover-API in der Top Layer
 * (shared/ui/form/popover.ts) und wird weder von Tabellen noch von Karten
 * abgeschnitten. Pfeiltasten wandern durch die Einträge, Escape schließt und
 * gibt den Fokus an den Knopf zurück.
 */
@Component({
  selector: 'app-row-menu',
  standalone: true,
  imports: [AppIcon],
  template: `
    <button
      #trigger
      type="button"
      class="trigger"
      [class.trigger--text]="!!text()"
      aria-haspopup="menu"
      [attr.aria-expanded]="open()"
      [attr.aria-label]="text() ? null : label()"
      (click)="toggle()"
    >
      <app-icon [name]="triggerIcon()" aria-hidden="true" />
      @if (text()) {
        <span>{{ text() }}</span><span class="sr-only">: {{ label() }}</span>
      }
    </button>
    <div
      #panel
      class="panel"
      popover="manual"
      role="menu"
      [attr.aria-label]="label()"
      [hidden]="!open()"
      (keydown)="onKeydown($event)"
      (focusout)="onFocusOut($event)"
    >
      @for (item of items(); track item.key) {
        <button
          type="button"
          role="menuitem"
          class="item"
          [class.item--danger]="item.danger"
          [disabled]="item.disabled"
          (click)="choose(item)"
        >
          @if (item.icon) {
            <app-icon [name]="item.icon" />
          }
          {{ item.label }}
        </button>
      }
    </div>
  `,
  styles: `
    :host {
      display: inline-flex;
    }
    .trigger {
      display: grid;
      place-items: center;
      width: 44px;
      height: 44px;
      border: 0;
      border-radius: var(--radius-sm);
      background: none;
      color: var(--text-muted);
      cursor: pointer;
    }
    .trigger:hover,
    .trigger[aria-expanded='true'] {
      background: var(--surface-pressed);
      color: var(--text);
    }
    .trigger app-icon {
      width: 20px;
      height: 20px;
    }
    /* Mit sichtbarer Beschriftung (z. B. in einer Aktionsleiste): Knopf statt Punkte */
    .trigger--text {
      display: inline-flex;
      gap: var(--space-2);
      width: auto;
      min-height: 40px;
      height: auto;
      padding: 0 var(--space-3);
      border: var(--border-width) solid var(--border-subtle);
      border-radius: var(--radius-md);
      background: var(--surface-card);
      color: var(--text-primary);
      font: inherit;
      font-size: var(--fs-secondary);
    }
    .trigger--text app-icon {
      width: 16px;
      height: 16px;
    }
    .sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
    .panel {
      position: fixed;
      inset: auto;
      margin: 0;
      min-width: 200px;
      padding: var(--space-2);
      border: var(--border-width) solid var(--border);
      border-radius: var(--radius-md);
      background: var(--surface);
      box-shadow: 0 12px 32px #1a1d2b24;
      color: var(--text);
    }
    .panel[hidden] {
      display: none;
    }
    .item {
      display: flex;
      align-items: center;
      gap: var(--space-2);
      width: 100%;
      min-height: 40px;
      padding: var(--space-2) var(--space-3);
      border: 0;
      border-radius: var(--radius-sm);
      background: none;
      color: inherit;
      font: inherit;
      font-size: 14px;
      text-align: left;
      cursor: pointer;
    }
    .item:hover:not(:disabled),
    .item:focus-visible {
      background: var(--accent-soft);
      outline: none;
    }
    .item:disabled {
      opacity: 0.5;
      cursor: not-allowed;
    }
    .item app-icon {
      width: 18px;
      height: 18px;
      color: var(--text-muted);
    }
    .item--danger,
    .item--danger app-icon {
      color: var(--danger);
    }
    .trigger:focus-visible {
      outline: 3px solid var(--accent);
      outline-offset: 2px;
    }
  `,
})
export class RowMenu {
  readonly items = input.required<RowMenuItem[]>();
  /** Zugänglicher Name, z. B. „Aktionen für Waschmaschine“. */
  readonly label = input.required<string>();
  /** Optional sichtbare Beschriftung mit Symbol (z. B. „Fällig“ in einer Aktionsleiste); sonst nur „⋯“. */
  readonly text = input('');
  readonly icon = input<IconName | null>(null);
  protected readonly triggerIcon = computed<IconName>(() => this.icon() ?? 'more');
  readonly selected = output<string>();

  protected readonly open = signal(false);
  private readonly trigger = viewChild.required<ElementRef<HTMLButtonElement>>('trigger');
  private readonly panel = viewChild.required<ElementRef<HTMLElement>>('panel');
  private stopScrollWatch: (() => void) | null = null;

  constructor() {
    const onDocClick = (event: MouseEvent) => {
      if (!this.open()) return;
      const target = event.target as Node;
      if (this.trigger().nativeElement.contains(target) || this.panel().nativeElement.contains(target)) return;
      this.close(false);
    };
    document.addEventListener('click', onDocClick, true);
    inject(DestroyRef).onDestroy(() => {
      document.removeEventListener('click', onDocClick, true);
      this.stopScrollWatch?.();
    });
  }

  protected toggle(): void {
    if (this.open()) this.close(true);
    else this.show();
  }

  private show(): void {
    const panel = this.panel().nativeElement;
    this.open.set(true);
    // Erst sichtbar machen, dann messen und platzieren.
    queueMicrotask(() => {
      panel.hidden = false;
      showPanel(panel);
      positionPanel(this.trigger().nativeElement, panel, 200);
      revealPanel(panel);
      // ohne Scrollen: das Panel liegt fest neben dem Knopf; sanftes Scrollen schloss es sonst sofort wieder
      // (closeOnOutsideScroll), der Fokus fiel auf die Seite (Travel-A11y-Audit 18.12.2026)
      this.items$()[0]?.focus({ preventScroll: true });
      this.stopScrollWatch = closeOnOutsideScroll(panel, () => this.close(false));
    });
  }

  private close(focusTrigger: boolean): void {
    this.open.set(false);
    hidePanel(this.panel().nativeElement);
    this.stopScrollWatch?.();
    this.stopScrollWatch = null;
    if (focusTrigger) this.trigger().nativeElement.focus();
  }

  protected choose(item: RowMenuItem): void {
    if (item.disabled) return;
    this.close(true);
    this.selected.emit(item.key);
  }

  private items$(): HTMLButtonElement[] {
    return Array.from(this.panel().nativeElement.querySelectorAll<HTMLButtonElement>('.item:not(:disabled)'));
  }

  protected onKeydown(event: KeyboardEvent): void {
    if (event.key === 'Escape') {
      event.preventDefault();
      this.close(true);
      return;
    }
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp' && event.key !== 'Home' && event.key !== 'End') return;
    event.preventDefault();
    const items = this.items$();
    if (!items.length) return;
    const index = items.indexOf(document.activeElement as HTMLButtonElement);
    const next =
      event.key === 'Home' ? 0
      : event.key === 'End' ? items.length - 1
      : event.key === 'ArrowDown' ? (index + 1) % items.length
      : (index - 1 + items.length) % items.length;
    items[next].focus({ preventScroll: true });
  }

  protected onFocusOut(event: FocusEvent): void {
    const next = event.relatedTarget as Node | null;
    if (next && (this.panel().nativeElement.contains(next) || this.trigger().nativeElement.contains(next))) return;
    if (next) this.close(false);
  }
}
