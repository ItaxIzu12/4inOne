import { Component, input } from '@angular/core';
import { AppIcon, IconName } from '../../../shared/ui/icons/app-icon';
import { TravelSubnav } from './travel-subnav';

/**
 * Einheitlicher Kopf der fünf Reisen-Unterseiten (docs/travel/TRAVEL_APP_SHELL.md § 3): Bereichssymbol, Titel,
 * Untertitel, Schnellaktion und darunter das Untermenü. Die Schnellaktion kommt als `[headerAction]` von der Seite
 * (behält deren Knopf-Stil); am Handy blendet der Kopf sie aus – dort steht derselbe Befehl als `app-mobile-action`
 * unten über der Navigation (globale Regel, shared/styles/domain-layout.scss).
 *
 *   <app-travel-page-header title="Entdecken" icon="star" subtitle="…">
 *     <button headerAction class="primary" (click)="…">…</button>
 *   </app-travel-page-header>
 */
@Component({
  selector: 'app-travel-page-header',
  imports: [AppIcon, TravelSubnav],
  template: `
    <header class="page-heading domain-heading">
      <div class="heading-copy">
        <span class="heading-icon" aria-hidden="true"><app-icon [name]="icon()" /></span>
        <div class="heading-text">
          <h1>{{ title() }}</h1>
          @if (subtitle()) {
            <p class="subtitle">{{ subtitle() }}</p>
          }
        </div>
      </div>
      <div class="head-actions"><ng-content select="[headerAction]" /></div>
    </header>
    <app-travel-subnav />
  `,
  styles: `
    :host {
      display: block;
    }
    .page-heading {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: var(--space-4);
      margin-bottom: var(--space-4);
    }
    .heading-copy {
      display: flex;
      align-items: center;
      gap: var(--space-4);
      min-width: 0;
    }
    .heading-icon {
      display: grid;
      flex: none;
      place-items: center;
      width: 60px;
      height: 60px;
      border-radius: var(--radius-lg);
      background: var(--travel-soft);
      color: var(--travel-accent);
    }
    .heading-icon app-icon {
      width: 32px;
      height: 32px;
    }
    h1 {
      margin: 0;
      color: var(--text-primary);
      font-size: var(--fs-page);
      font-weight: var(--fw-bold);
      line-height: 1.2;
      letter-spacing: -0.025em;
      overflow-wrap: anywhere;
    }
    .subtitle {
      margin: var(--space-1) 0 0;
      color: var(--text-secondary);
      font-size: var(--fs-body);
      line-height: 1.6;
    }
    .head-actions {
      display: flex;
      flex: none;
      gap: var(--space-2);
    }
    .head-actions:empty {
      display: none;
    }
    @media (max-width: 760px) {
      .page-heading {
        min-height: 44px;
        margin-bottom: var(--space-3);
      }
      .heading-copy {
        gap: var(--space-2);
      }
      .heading-icon {
        width: 44px;
        height: 44px;
        border-radius: var(--radius-md);
      }
      .heading-icon app-icon {
        width: 28px;
        height: 28px;
      }
      h1 {
        font-size: 24px;
        line-height: 1.25;
        letter-spacing: -0.5px;
      }
      .subtitle,
      .head-actions {
        display: none;
      }
    }
  `,
})
export class TravelPageHeader {
  readonly title = input.required<string>();
  readonly icon = input<IconName>('travel');
  readonly subtitle = input('');
}
