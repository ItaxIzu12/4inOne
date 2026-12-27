import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { API_BASE_URL } from '../../../core/api.config';
import { Id } from '../data/household-api.service';
import {
  CategoryInput,
  CategoryScope,
  HomeCategoryDto,
  HomeSettingsDto,
  HomeUnitDto,
  RoomDto,
  RoomInput,
  SettingsInput,
  StorageLocationDto,
  StorageLocationInput,
  UnitInput,
} from './masterdata.models';

/** `?archiviert=`: aktive (Standard), nur archivierte oder alle. */
export type ArchiveFilter = 'aktiv' | 'archiviert' | 'alle';

/**
 * Stammdaten des Haushalts — /api/v1/haushalt/stammdaten/ (docs/home/HOME_API_CONTRACT.md). Die Demo ersetzt diese
 * Klasse unter /demo durch DemoHomeMasterDataApi (demo.routes.ts), wie PrivateFinanceApi/DemoPrivateFinanceApi.
 */
@Injectable({ providedIn: 'root' })
export class HomeMasterDataApi {
  private readonly http = inject(HttpClient);
  private readonly base = `${API_BASE_URL}/haushalt/stammdaten`;

  private params(filter: ArchiveFilter, extra: Record<string, string> = {}): Record<string, string> {
    const archive: Record<string, string> = filter === 'alle' ? { archiviert: 'alle' } : filter === 'archiviert' ? { archiviert: '1' } : {};
    return { ...archive, ...extra };
  }

  rooms(filter: ArchiveFilter = 'aktiv'): Observable<RoomDto[]> {
    return this.http.get<RoomDto[]>(`${this.base}/raeume/`, { params: this.params(filter) });
  }
  createRoom(input: RoomInput): Observable<RoomDto> {
    return this.http.post<RoomDto>(`${this.base}/raeume/`, input);
  }
  updateRoom(id: Id, input: RoomInput): Observable<RoomDto> {
    return this.http.patch<RoomDto>(`${this.base}/raeume/${id}/`, input);
  }
  deleteRoom(id: Id): Observable<void> {
    return this.http.delete<void>(`${this.base}/raeume/${id}/`);
  }

  storageLocations(filter: ArchiveFilter = 'aktiv'): Observable<StorageLocationDto[]> {
    return this.http.get<StorageLocationDto[]>(`${this.base}/lagerorte/`, { params: this.params(filter) });
  }
  createStorageLocation(input: StorageLocationInput): Observable<StorageLocationDto> {
    return this.http.post<StorageLocationDto>(`${this.base}/lagerorte/`, input);
  }
  updateStorageLocation(id: Id, input: StorageLocationInput): Observable<StorageLocationDto> {
    return this.http.patch<StorageLocationDto>(`${this.base}/lagerorte/${id}/`, input);
  }
  deleteStorageLocation(id: Id): Observable<void> {
    return this.http.delete<void>(`${this.base}/lagerorte/${id}/`);
  }

  categories(filter: ArchiveFilter = 'aktiv', scope?: CategoryScope): Observable<HomeCategoryDto[]> {
    return this.http.get<HomeCategoryDto[]>(`${this.base}/kategorien/`, { params: this.params(filter, scope ? { bereich: scope } : {}) });
  }
  createCategory(input: CategoryInput): Observable<HomeCategoryDto> {
    return this.http.post<HomeCategoryDto>(`${this.base}/kategorien/`, input);
  }
  updateCategory(id: Id, input: CategoryInput): Observable<HomeCategoryDto> {
    return this.http.patch<HomeCategoryDto>(`${this.base}/kategorien/${id}/`, input);
  }
  deleteCategory(id: Id): Observable<void> {
    return this.http.delete<void>(`${this.base}/kategorien/${id}/`);
  }

  units(filter: ArchiveFilter = 'aktiv'): Observable<HomeUnitDto[]> {
    return this.http.get<HomeUnitDto[]>(`${this.base}/einheiten/`, { params: this.params(filter) });
  }
  createUnit(input: UnitInput): Observable<HomeUnitDto> {
    return this.http.post<HomeUnitDto>(`${this.base}/einheiten/`, input);
  }
  updateUnit(id: Id, input: UnitInput): Observable<HomeUnitDto> {
    return this.http.patch<HomeUnitDto>(`${this.base}/einheiten/${id}/`, input);
  }
  deleteUnit(id: Id): Observable<void> {
    return this.http.delete<void>(`${this.base}/einheiten/${id}/`);
  }

  settings(): Observable<HomeSettingsDto> {
    return this.http.get<HomeSettingsDto>(`${this.base}/einstellungen/`);
  }
  updateSettings(input: SettingsInput): Observable<HomeSettingsDto> {
    return this.http.patch<HomeSettingsDto>(`${this.base}/einstellungen/`, input);
  }
}
