import { Injectable, computed, inject, signal } from '@angular/core';
import { Observable, forkJoin, tap } from 'rxjs';
import { Id } from '../data/household-api.service';
import { HomeMasterDataApi } from './masterdata-api.service';
import { masterDataError } from '../shared/masterdata-logic';
import { HomeCategoryDto, HomeSettingsDto, HomeUnitDto, RoomDto, StorageLocationDto } from './masterdata.models';

/**
 * Stammdaten des Haushalts als Signale — geladen einmal je Seite (Räume, Lagerorte, Kategorien inkl. archivierter,
 * damit an Objekten hängende archivierte Einträge ihren Namen behalten). Bereitgestellt von der Seite (`providers`),
 * wie TripStore: jeder Seitenbesuch beginnt frisch. Auswahlkomponenten lesen hieraus; die Verwaltung schreibt über
 * `run`, das die Liste danach neu lädt.
 */
@Injectable()
export class HomeMasterDataStore {
  private readonly api = inject(HomeMasterDataApi);

  readonly rooms = signal<RoomDto[]>([]);
  readonly storage = signal<StorageLocationDto[]>([]);
  readonly categories = signal<HomeCategoryDto[]>([]);
  readonly units = signal<HomeUnitDto[]>([]);
  readonly settings = signal<HomeSettingsDto | null>(null);
  readonly loading = signal(false);
  readonly loaded = signal(false);
  readonly error = signal('');

  readonly activeRooms = computed(() => this.rooms().filter((r) => !r.is_archived));

  /** Lädt alles (nur beim ersten Aufruf, außer `force`). Fehler bleiben in `error`, die Seite zeigt „Erneut versuchen“. */
  load(force = false): void {
    if (this.loading() || (this.loaded() && !force)) return;
    this.loading.set(true);
    this.error.set('');
    forkJoin({
      rooms: this.api.rooms('alle'),
      storage: this.api.storageLocations('alle'),
      categories: this.api.categories('alle'),
      units: this.api.units('alle'),
      settings: this.api.settings(),
    }).subscribe({
      next: (data) => {
        this.rooms.set(data.rooms);
        this.storage.set(data.storage);
        this.categories.set(data.categories);
        this.units.set(data.units);
        this.settings.set(data.settings);
        this.loaded.set(true);
        this.loading.set(false);
      },
      error: (error) => {
        this.error.set(masterDataError(error, 'Räume und Einstellungen konnten nicht geladen werden.'));
        this.loading.set(false);
      },
    });
  }

  /** Eine Änderung ausführen und danach still neu laden (Verwendungszahlen, Reihenfolge). */
  run<T>(request: Observable<T>): Observable<T> {
    return request.pipe(tap(() => this.reload()));
  }

  reload(): void {
    this.loaded.set(false);
    this.load(true);
  }

  room(id: Id | null | undefined): RoomDto | null {
    return id == null ? null : this.rooms().find((r) => String(r.id) === String(id)) ?? null;
  }

  category(id: Id | null | undefined): HomeCategoryDto | null {
    return id == null ? null : this.categories().find((c) => String(c.id) === String(id)) ?? null;
  }
}
