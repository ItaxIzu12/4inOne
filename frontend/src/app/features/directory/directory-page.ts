import { Component, computed, inject, signal } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { DEMO_MODE } from '../../core/demo-context';
import { AppShell } from '../../layout/app-shell';
import { DIRECTORY, DirectoryEntry, appPath } from '../../shared/features/navigation/directory';
import { FAVORITES_MAX, FavoritesService } from '../../shared/features/navigation/favorites.service';
import { AppIcon } from '../../shared/ui/icons/app-icon';

/**
 * „Alles“ (D42, V3 Stufe 1): das Verzeichnis aller Funktionen. Oben die Favoriten, darunter alles nach Tätigkeit. Mit
 * „Favoriten ändern“ werden die Zeilen zu Umschaltern – ein Ziel je Zeile statt Link und Stern nebeneinander.
 */
@Component({
  selector: 'app-directory-page',
  imports: [AppIcon, AppShell, RouterLink],
  templateUrl: './directory-page.html',
  styleUrl: './directory-page.scss',
})
export class DirectoryPage {
  protected readonly demo = inject(DEMO_MODE);
  private readonly store = inject(FavoritesService);
  protected readonly groups = DIRECTORY;
  protected readonly max = FAVORITES_MAX;
  /** „Favoriten anpassen“ auf „Heute“ öffnet die Seite gleich in der Auswahl (?favoriten=1). */
  protected readonly editing = signal(inject(ActivatedRoute).snapshot.queryParamMap.has('favoriten'));
  protected readonly full = signal(false);
  protected readonly favorites = computed(() => this.store.entries(this.demo));
  private readonly keys = computed(() => new Set(this.favorites().map((entry) => entry.key)));
  /** Eine Meldung für Speicherfehler und Obergrenze, damit nie zwei übereinander stehen. */
  protected readonly message = computed(() => this.store.error() || (this.full() ? `Höchstens ${FAVORITES_MAX} Favoriten. Entferne erst einen.` : ''));

  protected path(entry: DirectoryEntry): string {
    return appPath(entry.path, this.demo);
  }
  protected isFavorite(entry: DirectoryEntry): boolean {
    return this.keys().has(entry.key);
  }
  protected toggle(entry: DirectoryEntry): void {
    this.full.set(!this.store.toggle(entry.key, this.demo));
  }
  protected toggleEditing(): void {
    this.full.set(false);
    this.editing.update((on) => !on);
  }
}
