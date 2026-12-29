import { Component, ElementRef, Injector, afterNextRender, computed, inject, signal } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { DEMO_MODE } from '../../core/demo-context';
import { AppShell } from '../../layout/app-shell';
import { DirectoryEntry, appPath, directoryFor, findEntries } from '../../shared/features/navigation/directory';
import { FavoriteTiles } from '../../shared/features/navigation/favorite-tiles';
import { FAVORITES_MAX, FavoritesService } from '../../shared/features/navigation/favorites.service';
import { SearchField } from '../../shared/ui/data/search-field';
import { AppIcon } from '../../shared/ui/icons/app-icon';

/**
 * „Alles“ (D42, V3): das Verzeichnis aller Funktionen mit Suche. Oben die Favoriten, darunter alles nach Tätigkeit. Mit
 * „Favoriten ändern“ werden die Zeilen zu Umschaltern und die Favoriten zur sortierbaren Liste. Ausgeblendet wird hier
 * nichts; was jemand darf, entscheidet weiter der Server auf der jeweiligen Seite.
 */
@Component({
  selector: 'app-directory-page',
  imports: [AppIcon, AppShell, FavoriteTiles, RouterLink, SearchField],
  templateUrl: './directory-page.html',
  styleUrl: './directory-page.scss',
})
export class DirectoryPage {
  protected readonly demo = inject(DEMO_MODE);
  private readonly store = inject(FavoritesService);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);
  protected readonly max = FAVORITES_MAX;
  protected readonly query = signal('');
  protected readonly searching = computed(() => this.query().trim() !== '');
  protected readonly groups = computed(() => {
    const all = directoryFor(this.demo);
    if (!this.searching()) return all;
    const hits = new Set(findEntries(this.query(), this.demo).map((entry) => entry.key));
    return all.map((group) => ({ ...group, entries: group.entries.filter((entry) => hits.has(entry.key)) })).filter((group) => group.entries.length);
  });
  protected readonly found = computed(() => {
    if (!this.searching()) return '';
    const count = this.groups().reduce((sum, group) => sum + group.entries.length, 0);
    return count === 1 ? '1 Funktion gefunden' : `${count || 'Keine'} Funktionen gefunden`;
  });
  /** „Favoriten anpassen“ auf „Heute“ öffnet die Seite gleich in der Auswahl (?favoriten=1). */
  protected readonly editing = signal(inject(ActivatedRoute).snapshot.queryParamMap.has('favoriten'));
  private readonly note = signal('');
  protected readonly favorites = computed(() => this.store.entries(this.demo));
  private readonly keys = computed(() => new Set(this.favorites().map((entry) => entry.key)));
  /** Eine Meldung für Speicherfehler, Obergrenze und neuen Platz, damit nie zwei übereinander stehen. */
  protected readonly message = computed(() => this.store.error() || this.note());

  protected path(entry: DirectoryEntry): string {
    return appPath(entry.path, this.demo);
  }
  protected isFavorite(entry: DirectoryEntry): boolean {
    return this.keys().has(entry.key);
  }
  protected toggle(entry: DirectoryEntry): void {
    this.note.set(this.store.toggle(entry.key, this.demo) ? '' : `Höchstens ${FAVORITES_MAX} Favoriten. Entferne erst einen.`);
  }
  protected move(entry: DirectoryEntry, step: -1 | 1): void {
    const place = this.store.move(entry.key, step, this.demo);
    if (place === null) return;
    this.note.set(`${entry.label} steht jetzt auf Platz ${place} von ${this.favorites().length}.`);
    // Beim Umsortieren kann die Zeile im Dokument wandern und dabei den Fokus verlieren
    afterNextRender(() => this.host.nativeElement.querySelector<HTMLElement>(`[data-key="${entry.key}"] [data-step="${step}"]`)?.focus(), { injector: this.injector });
  }
  protected toggleEditing(): void {
    this.note.set('');
    this.editing.update((on) => !on);
  }
}
