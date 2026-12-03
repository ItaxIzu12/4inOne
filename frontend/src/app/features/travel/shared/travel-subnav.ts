import { Component, computed, inject } from '@angular/core';
import { Router, RouterLink, RouterLinkActive } from '@angular/router';
import { AppIcon, IconName } from '../../../shared/ui/icons/app-icon';

/** Unterseiten von Reisen (Reisen V2 Stufe 3, Spezifikation § 3.1; Übersicht seit Stufe 6). */
export const TRAVEL_SUBPAGES: { label: string; path: string; icon: IconName; exact: boolean }[] = [
  { label: 'Übersicht', path: '', icon: 'home', exact: true },
  { label: 'Meine Reisen', path: 'meine-reisen', icon: 'travel', exact: false },
  { label: 'Entdecken', path: 'entdecken', icon: 'star', exact: false },
  { label: 'Flüge & Bordkarten', path: 'fluege', icon: 'ticket', exact: false },
  { label: 'Dokumente & Checklisten', path: 'dokumente', icon: 'folder', exact: false },
];

/**
 * Untermenü des Bereichs Reisen als Reiterleiste unter dem Seitentitel (Handy und Tablet; am Desktop steht es
 * zusätzlich in der Seitenleiste). Echte Links (Zurück-Taste, Lesezeichen), aktive Seite mit aria-current.
 */
@Component({
  selector: 'app-travel-subnav',
  imports: [RouterLink, RouterLinkActive, AppIcon],
  template: `
    <nav class="subnav" aria-label="Reisen">
      @for (page of pages; track page.path) {
        <a
          [routerLink]="base() + (page.path ? '/' + page.path : '')"
          routerLinkActive="is-active"
          [routerLinkActiveOptions]="{ exact: page.exact }"
          ariaCurrentWhenActive="page"
          ><app-icon [name]="page.icon" aria-hidden="true" />{{ page.label }}</a
        >
      }
    </nav>
  `,
  styles: `
    /* Am Desktop steht das Untermenü in der Seitenleiste (app-shell); hier nur Tablet und Handy */
    @media (min-width: 1101px) {
      :host {
        display: none;
      }
    }
    .subnav {
      display: flex;
      gap: 4px;
      margin: 0 0 16px;
      padding: 4px;
      border-radius: var(--radius-md);
      background: var(--surface-pressed);
      overflow-x: auto;
      scrollbar-width: none;
    }
    a {
      display: inline-flex;
      flex: none;
      align-items: center;
      gap: 6px;
      min-height: 40px;
      padding: 0 14px;
      border-radius: 10px;
      color: var(--text-secondary);
      font-size: var(--fs-secondary);
      font-weight: 600;
      text-decoration: none;
      white-space: nowrap;
    }
    a:hover {
      color: var(--text-primary);
    }
    a.is-active {
      background: var(--surface-card);
      color: var(--text-primary);
      box-shadow: var(--shadow-subtle);
    }
    a:focus-visible {
      outline: var(--focus-width, 2px) solid var(--focus-color, var(--brand-primary));
      outline-offset: 2px;
    }
    app-icon {
      width: 18px;
      height: 18px;
    }
  `,
})
export class TravelSubnav {
  private readonly router = inject(Router);
  protected readonly pages = TRAVEL_SUBPAGES;
  /** Demo und echte App: gleiche Seiten unter /demo/reisen bzw. /reisen */
  protected readonly base = computed(() => (this.router.url.startsWith('/demo') ? '/demo/reisen' : '/reisen'));
}
