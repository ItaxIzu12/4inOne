import { Injectable, computed, inject, signal } from '@angular/core';
import { AuthService } from '../../../core/auth/auth.service';
import { DEFAULT_FAVORITES, DirectoryEntry, directoryEntry } from './directory';

/** Wie FAVORITES_MAX in backend/core/auth_views.py. */
export const FAVORITES_MAX = 8;

/**
 * Favoriten der Navigation (D42): im Konto (`UserPreference.favorites`), in der Demo nur bis zum Neuladen. Änderungen
 * gelten sofort; schlägt das Speichern fehl, gilt wieder der Stand des Kontos und `error` sagt es.
 */
@Injectable({ providedIn: 'root' })
export class FavoritesService {
  private readonly auth = inject(AuthService);
  private readonly demoKeys = signal<readonly string[] | null>(null);
  /** Gewünschter Stand, solange noch gespeichert wird. */
  private readonly wanted = signal<readonly string[] | null>(null);
  private saving = false;
  readonly error = signal('');

  private readonly demoEntries = computed(() => resolve(this.demoKeys()));
  private readonly accountEntries = computed(() => resolve(this.wanted() ?? this.auth.currentUser()?.favorites ?? null));

  entries(demo: boolean): DirectoryEntry[] {
    return demo ? this.demoEntries() : this.accountEntries();
  }

  /** Hinzufügen oder entfernen. `false`: es sind schon FAVORITES_MAX. */
  toggle(key: string, demo: boolean): boolean {
    const keys = this.entries(demo).map((entry) => entry.key);
    const next = keys.includes(key) ? keys.filter((k) => k !== key) : [...keys, key];
    if (next.length > FAVORITES_MAX) return false;
    this.apply(next, demo);
    return true;
  }

  /** Einen Platz nach vorn (-1) oder hinten (1). Liefert den neuen Platz ab 1, am Rand oder ohne Favorit `null`. */
  move(key: string, step: -1 | 1, demo: boolean): number | null {
    const keys = this.entries(demo).map((entry) => entry.key);
    const from = keys.indexOf(key);
    const to = from + step;
    if (from < 0 || to < 0 || to >= keys.length) return null;
    [keys[from], keys[to]] = [keys[to], keys[from]];
    this.apply(keys, demo);
    return to + 1;
  }

  private apply(next: readonly string[], demo: boolean): void {
    this.error.set('');
    if (demo) this.demoKeys.set(next);
    else {
      this.wanted.set(next);
      this.save();
    }
  }

  /** Immer nur eine Anfrage: schnelle Klicks könnten sich sonst auf dem Weg überholen und den älteren Stand speichern. */
  private save(): void {
    const next = this.wanted();
    if (this.saving || !next) return;
    this.saving = true;
    this.auth.updateProfile({ favorites: [...next] }).subscribe({
      next: () => {
        this.saving = false;
        if (this.wanted() === next) this.wanted.set(null);
        else this.save();
      },
      error: () => {
        this.saving = false;
        this.wanted.set(null);
        this.error.set('Die Favoriten konnten nicht gespeichert werden. Bitte versuche es noch einmal.');
      },
    });
  }
}

function resolve(keys: readonly string[] | null): DirectoryEntry[] {
  return (keys ?? DEFAULT_FAVORITES).map(directoryEntry).filter((entry): entry is DirectoryEntry => entry !== undefined);
}
