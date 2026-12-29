import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { DEMO_MODE } from '../../core/demo-context';
import { appPath } from '../../shared/features/navigation/directory';
import { FavoritesService } from '../../shared/features/navigation/favorites.service';
import { AppIcon } from '../../shared/ui/icons/app-icon';

/** Kurze Namen nur auf den Kacheln; „Alles“ und die Seiten selbst behalten ihre Namen. */
const TILE_LABEL: Readonly<Record<string, string>> = { 'household-einkaufen': 'Einkauf', 'finance-transactions': 'Ausgaben' };

/** „Heute“ (V3, Konzept B) › Favoriten aus „Alles“: direkter Weg zu dem, was man oft braucht. Ohne Favoriten nichts. */
@Component({
  selector: 'app-today-favorites',
  imports: [AppIcon, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (entries().length) {
      <nav aria-label="Favoriten">
        <ul>
          @for (entry of entries(); track entry.key) {
            <li>
              <a [routerLink]="entry.path" [queryParams]="entry.query" [attr.data-tone]="entry.area">
                <span class="mark" aria-hidden="true"><app-icon [name]="entry.icon" /></span><span>{{ entry.label }}</span>
              </a>
            </li>
          }
        </ul>
      </nav>
    }
  `,
  styles: `
    ul { display: grid; grid-template-columns: repeat(auto-fit, minmax(136px, 1fr)); gap: var(--space-3); margin: 0 0 var(--space-5); padding: 0; list-style: none; }
    a {
      display: flex; align-items: center; gap: var(--space-3); box-sizing: border-box; height: 100%; min-height: 56px; padding: var(--space-2);
      border: var(--border-width) solid var(--border-subtle); border-radius: var(--radius-md); background: var(--surface-card);
      color: var(--text-primary); font-size: var(--fs-secondary); font-weight: 500; line-height: 1.3; text-decoration: none; overflow-wrap: anywhere; hyphens: auto;
    }
    a:hover { border-color: var(--border-strong); }
    a:focus-visible { outline: var(--focus-ring); outline-offset: 2px; }
    .mark { display: grid; flex: none; place-items: center; width: 40px; height: 40px; border-radius: var(--radius-sm); background: var(--tone-soft, var(--surface-sunken)); color: var(--tone, var(--text-secondary)); }
    app-icon { width: 20px; height: 20px; }
    [data-tone='finance'] { --tone: var(--finance-accent); --tone-soft: var(--finance-soft); }
    [data-tone='household'] { --tone: var(--household-accent); --tone-soft: var(--household-soft); }
    [data-tone='organization'] { --tone: var(--organization-accent); --tone-soft: var(--organization-soft); }
    [data-tone='travel'] { --tone: var(--travel-accent); --tone-soft: var(--travel-soft); }
    @media (max-width: 760px) {
      ul { grid-template-columns: repeat(4, minmax(0, 1fr)); gap: var(--space-1); margin-bottom: var(--space-4); }
      /* Genau fünf stehen in einer Reihe, sonst bliebe eine Kachel allein */
      ul:has(> li:nth-child(5):last-child) { grid-template-columns: repeat(5, minmax(0, 1fr)); column-gap: 0; margin-inline: calc(var(--space-2) * -1); }
      a { flex-direction: column; gap: var(--space-1); padding: var(--space-2) 0; border-color: transparent; background: none; font-size: var(--fs-meta); text-align: center; }
      a > span:last-child { max-width: 100%; }
      .mark { width: 48px; height: 48px; border-radius: var(--radius-md); }
      app-icon { width: 22px; height: 22px; }
    }
    /* Sehr schmal: Luft für etwas breitere Schriftdarstellung (Linux, Android), sonst bräche „Ausgaben“ um */
    @media (max-width: 359px) { a { font-size: var(--fs-caption); } }
  `,
})
export class TodayFavorites {
  private readonly demo = inject(DEMO_MODE);
  private readonly store = inject(FavoritesService);
  protected readonly entries = computed(() => this.store.entries(this.demo).map((entry) => ({ ...entry, label: TILE_LABEL[entry.key] ?? entry.label, path: appPath(entry.path, this.demo) })));
}
