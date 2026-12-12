import { ChangeDetectionStrategy, Component } from '@angular/core';
import { RouterLink } from '@angular/router';
import { AppIcon } from '../../../shared/ui/icons/app-icon';

/**
 * Haushalt › Vorräte (Home Phase 03): die Unterseite steht fest, der Inhalt kommt in einer eigenen Phase (Entscheidung
 * vom 11.12.2026). Bewusst ohne Aktionen, Beispiele oder Zahlen – nichts darf verfügbar wirken, was es noch nicht gibt.
 * Vorbereitet sind Lagerorte und Einheiten (Räume & Einstellungen).
 */
@Component({
  selector: 'app-vorraete-tab',
  standalone: true,
  imports: [AppIcon, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="card prep" aria-labelledby="prep-h">
      <span class="prep__icon" aria-hidden="true"><app-icon name="fridge" /></span>
      <p class="prep__status">In Vorbereitung</p>
      <h2 id="prep-h">Vorräte kommen in einem der nächsten Schritte</h2>
      <p class="muted">
        Hier wirst du sehen, was zu Hause da ist, wo es steht und was bald aufgebraucht ist. Bis dahin gibt es auf dieser
        Seite nichts zu tun.
      </p>
      <p class="muted">
        Lagerorte und Einheiten kannst du schon unter
        <a routerLink="einrichten">Räume &amp; Einstellungen</a> anlegen – Vorräte werden sie später nutzen.
      </p>
    </section>
  `,
  styleUrls: ['../shared/household-common.scss'],
  styles: `
    .prep {
      display: grid;
      justify-items: start;
      gap: var(--space-2);
      max-width: 640px;
    }
    .prep__icon {
      display: grid;
      place-items: center;
      width: 44px;
      height: 44px;
      border-radius: var(--radius-md);
      background: var(--household-soft);
      color: var(--household-accent);
    }
    .prep__icon app-icon {
      width: 22px;
      height: 22px;
    }
    .prep__status {
      margin: var(--space-2) 0 0;
      padding: 2px var(--space-3);
      border-radius: var(--radius-pill);
      background: var(--surface-pressed);
      color: var(--text-secondary);
      font-size: var(--fs-meta);
      font-weight: var(--fw-semibold);
    }
    a {
      color: var(--text-link-hover);
    }
  `,
})
export class VorraeteTab {}
