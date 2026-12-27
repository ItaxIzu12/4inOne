import { ScrollHint } from '../../../shared/ui/directives/scroll-hint';
import { afterNextRender, Component, computed, ElementRef, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, RouterLink } from '@angular/router';
import { filter, map } from 'rxjs';
import { AppIcon, IconName } from '../../../shared/ui/icons/app-icon';

/** Pfad einer Reisen-Unterseite unter /reisen bzw. /demo/reisen ('' = Übersicht). */
export type TravelSection = '' | 'meine-reisen' | 'entdecken' | 'fluege' | 'dokumente';

/**
 * Die fünf globalen Unterseiten von Reisen – verbindlich, keine weiteren (docs/travel/TRAVEL_NAVIGATION_MAP.md).
 * Unterkünfte, Aktivitäten, Transport, Notizen und Budget gehören in eine einzelne Reise (Reiter), nicht hierher.
 */
export const TRAVEL_SUBPAGES: { label: string; path: TravelSection; icon: IconName }[] = [
  { label: 'Übersicht', path: '', icon: 'home' },
  { label: 'Meine Reisen', path: 'meine-reisen', icon: 'travel' },
  { label: 'Entdecken', path: 'entdecken', icon: 'star' },
  { label: 'Flüge & Bordkarten', path: 'fluege', icon: 'ticket' },
  { label: 'Dokumente & Checklisten', path: 'dokumente', icon: 'folder' },
];

/**
 * Welche Unterseite ist aktiv? Eine geöffnete Reise (`?trip=`) gehört immer zu „Meine Reisen“ – auch wenn sie aus der
 * Übersicht (`/reisen?trip=5`) geöffnet wurde. `null` außerhalb von Reisen oder bei unbekannten Pfaden.
 */
export function travelSectionFor(url: string): TravelSection | null {
  const [pathPart, query = ''] = url.split('#')[0].split('?');
  const path = pathPart.replace(/^\/demo(?=\/)/, '').replace(/\/+$/, '');
  if (path !== '/reisen' && !path.startsWith('/reisen/')) return null;
  const rest = path.slice('/reisen'.length).replace(/^\//, '');
  const page = TRAVEL_SUBPAGES.find((p) => p.path === rest);
  if (!page) return null;
  if (page.path === '' && new URLSearchParams(query).has('trip')) return 'meine-reisen';
  return page.path;
}

/**
 * Untermenü des Bereichs Reisen als Reiterleiste unter dem Seitentitel (Handy, Tablet, schmale Seitenleiste; bei
 * breiter Seitenleiste steht es dort). Echte Links (Zurück-Taste, Lesezeichen), aktive Seite mit aria-current.
 */
@Component({
  selector: 'app-travel-subnav',
  imports: [RouterLink, AppIcon, ScrollHint],
  template: `
    <nav class="subnav" appScrollHint aria-label="Reisen">
      @for (page of pages; track page.path) {
        <a
          [routerLink]="base() + (page.path ? '/' + page.path : '')"
          [class.is-active]="active() === page.path"
          [attr.aria-current]="active() === page.path ? 'page' : null"
          ><app-icon [name]="page.icon" aria-hidden="true" />{{ page.label }}</a
        >
      }
    </nav>
  `,
  styles: `
    /* Bei breiter Seitenleiste steht das Untermenü dort eingerückt (app-shell); hier sonst – Handy, Tablet und
       schmale Leiste am Laptop (18.12.2026), wie die Reiter der anderen Bereiche */
    @media (min-width: 1101px) {
      :host-context(.shell.is-wide) {
        display: none;
      }
    }
    .subnav {
      display: flex;
      gap: var(--space-1);
      margin: 0 0 var(--space-4);
      padding: var(--space-1);
      border-radius: var(--radius-md);
      background: var(--surface-pressed);
      overflow-x: auto;
      scrollbar-width: none;
    }
    a {
      display: inline-flex;
      flex: none;
      align-items: center;
      gap: var(--space-2);
      min-height: 44px; /* Touch-Ziel ≥ 44 px (WCAG 2.5.5) */
      padding: 0 var(--space-3);
      border-radius: var(--radius-sm);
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
  private readonly url = toSignal(
    this.router.events.pipe(
      filter((event): event is NavigationEnd => event instanceof NavigationEnd),
      map((event) => event.urlAfterRedirects),
    ),
    { initialValue: this.router.url },
  );
  protected readonly active = computed(() => travelSectionFor(this.url()));
  /** Demo und echte App: gleiche Seiten unter /demo/reisen bzw. /reisen */
  protected readonly base = computed(() => (this.url().startsWith('/demo') ? '/demo/reisen' : '/reisen'));

  constructor() {
    // Am Handy ist die Leiste wischbar: die aktive Seite (z. B. „Dokumente & Checklisten“ ganz rechts) ins Bild holen.
    const host = inject<ElementRef<HTMLElement>>(ElementRef);
    afterNextRender(() => {
      const nav = host.nativeElement.querySelector<HTMLElement>('.subnav');
      const current = nav?.querySelector<HTMLElement>('a.is-active');
      if (nav && current && nav.scrollWidth > nav.clientWidth) {
        nav.scrollLeft = current.offsetLeft - (nav.clientWidth - current.offsetWidth) / 2;
      }
    });
  }
}
