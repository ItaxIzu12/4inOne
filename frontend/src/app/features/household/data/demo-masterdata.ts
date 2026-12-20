import { HttpErrorResponse } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, of, throwError } from 'rxjs';
import { Id } from '../data/household-api.service';
import { ArchiveFilter, HomeMasterDataApi } from './masterdata-api.service';
import {
  CategoryInput,
  CategoryScope,
  HomeCategoryDto,
  HomeSettingsDto,
  HomeUnitDto,
  MasterDataItem,
  MasterDataUsage,
  RoomDto,
  RoomIcon,
  RoomInput,
  SettingsInput,
  StorageLocationDto,
  StorageLocationInput,
  UNIT_DIMENSIONS,
  UnitInput,
} from './masterdata.models';

/** Die früheren festen Räume — wie backend haushalt/stammdaten.py SEED_ROOMS. */
export const SEED_ROOMS: { key: string; name: string; icon: RoomIcon }[] = [
  { key: 'kueche', name: 'Küche', icon: 'utensils' },
  { key: 'bad', name: 'Badezimmer', icon: 'bath' },
  { key: 'wohnzimmer', name: 'Wohnzimmer', icon: 'sofa' },
  { key: 'schlafzimmer', name: 'Schlafzimmer', icon: 'bed' },
  { key: 'kinderzimmer', name: 'Kinderzimmer', icon: 'blocks' },
  { key: 'waschkueche', name: 'Waschküche', icon: 'washer' },
  { key: 'flur', name: 'Flur', icon: 'door' },
  { key: 'arbeitszimmer', name: 'Arbeitszimmer', icon: 'desk' },
  { key: 'aussen', name: 'Außenbereich', icon: 'tree' },
];
const SYSTEM_SYMBOLS = ['stk.', 'stück', 'g', 'gramm', 'kg', 'kilogramm', 'ml', 'milliliter', 'l', 'liter'];

const now = () => new Date().toISOString();
const base = (id: Id, name: string, sort: number) => ({
  id, name, sort_order: sort, is_archived: false, archived_at: null as string | null, created_at: now(), updated_at: now(),
  usage: {} as MasterDataUsage, in_use: false,
});

/** Fehler wie die echte API (400 Feldfehler, 404, 409 in_use), damit die Demo dieselben Meldungen zeigt. */
function apiError(status: number, body: unknown): Observable<never> {
  return throwError(() => new HttpErrorResponse({ status, error: body }));
}

/**
 * In-Memory-Stammdaten der Demo, geteilt von DemoHomeMasterDataApi und DemoHaushaltDataProvider (Aufgaben und Geräte
 * zeigen denselben Raum). Nur im Browser; nichts davon erreicht ein echtes Konto (AGENTS.md § 5).
 */
@Injectable({ providedIn: 'root' })
export class DemoHomeMasterData {
  private seq = 0;
  rooms: RoomDto[] = SEED_ROOMS.map((r, i) => ({ ...base(`demo-room-${r.key}`, r.name, i), icon: r.icon, legacy_key: r.key }));
  storage: StorageLocationDto[] = [
    { ...base('demo-storage-1', 'Vorratsschrank', 0), room_id: 'demo-room-kueche', room_name: 'Küche' },
    { ...base('demo-storage-2', 'Kellerregal', 1), room_id: null, room_name: null },
    // Home Phase 06: Start-Lagerorte (wie backend stammdaten.SEED_STORAGE)
    { ...base('demo-storage-kuehlschrank', 'Kühlschrank', 2), room_id: 'demo-room-kueche', room_name: 'Küche' },
    { ...base('demo-storage-gefrierfach', 'Gefrierfach', 3), room_id: 'demo-room-kueche', room_name: 'Küche' },
    { ...base('demo-storage-bad', 'Badezimmer', 4), room_id: 'demo-room-bad', room_name: 'Badezimmer' },
  ];
  categories: HomeCategoryDto[] = [
    { ...base('demo-cat-1', 'Energie', 0), scope: 'vertrag' },
    { ...base('demo-cat-2', 'Telekommunikation', 1), scope: 'vertrag' },
    { ...base('demo-cat-3', 'Versicherung', 2), scope: 'vertrag' },
    { ...base('demo-cat-4', 'Haushaltsgeräte', 0), scope: 'geraet' },
    // Home Phase 04: Startkategorien für Aufgaben (wie backend stammdaten.SEED_TASK_CATEGORIES)
    { ...base('demo-cat-reinigung', 'Reinigung', 0), scope: 'aufgabe' },
    { ...base('demo-cat-waesche', 'Wäsche', 1), scope: 'aufgabe' },
    { ...base('demo-cat-orga', 'Haushaltsorganisation', 2), scope: 'aufgabe' },
    // Home Phase 06: Vorratskategorien (wie backend stammdaten.SEED_SUPPLY_CATEGORIES)
    ...['Milchprodukte', 'Obst & Gemüse', 'Trockenwaren', 'Konserven', 'Getränke', 'Tiefkühlkost', 'Drogerie & Hygiene', 'Putz- & Waschmittel'].map(
      (name, i) => ({ ...base(`demo-cat-vorrat-${i}`, name, i), scope: 'vorrat' as const }),
    ),
  ];
  units: HomeUnitDto[] = [{ ...base('demo-unit-1', 'Kiste', 0), symbol: 'Ki', dimension: 'COUNT', factor: '6.000', base_symbol: 'Stk.' }];
  settings: Omit<HomeSettingsDto, 'system_units' | 'reminder_lead_choices'> = { default_reminder_lead_days: 14, default_shopping_list_id: null };
  /** Vom Demo-Haushalt gesetzt: wie oft ein Raum / eine Kategorie verwendet wird. */
  usageOf: (kind: 'room' | 'category', id: Id) => MasterDataUsage = () => ({});
  /** Home Phase 06: vom Demo-Vorrat gesetzt – wie oft ein Lagerort / eine Einheit / eine Kategorie verwendet wird. */
  pantryUsageOf: (kind: 'storage' | 'unit' | 'category', id: Id) => MasterDataUsage = () => ({});

  nextId(prefix: string): string {
    return `demo-${prefix}-new-${++this.seq}`;
  }
  room(id: Id | null | undefined): RoomDto | null {
    return id == null ? null : this.rooms.find((r) => String(r.id) === String(id)) ?? null;
  }
  roomByKey(key: string): RoomDto | null {
    return this.rooms.find((r) => r.legacy_key === key) ?? null;
  }
  category(id: Id | null | undefined): HomeCategoryDto | null {
    return id == null ? null : this.categories.find((c) => String(c.id) === String(id)) ?? null;
  }
  /** Freitext → Kategorie dieses Bereichs (gleiche Schreibweise ohne Groß-/Kleinschreibung), neu falls nötig. */
  categoryByName(scope: CategoryScope, name: string): HomeCategoryDto | null {
    const clean = name.trim();
    if (!clean) return null;
    const found = this.categories.find((c) => c.scope === scope && c.name.toLocaleLowerCase('de') === clean.toLocaleLowerCase('de'));
    if (found) return found;
    const created: HomeCategoryDto = { ...base(this.nextId('cat'), clean, this.categories.length), scope };
    this.categories.push(created);
    return created;
  }
}

type UsageKind = 'room' | 'category' | 'storage' | 'unit';

/** Demo-Ersatz für HomeMasterDataApi — dieselben Regeln wie backend haushalt/stammdaten.py. */
@Injectable()
export class DemoHomeMasterDataApi extends HomeMasterDataApi {
  private readonly store = inject(DemoHomeMasterData);

  private list<T extends MasterDataItem>(items: T[], filter: ArchiveFilter, kind?: UsageKind): Observable<T[]> {
    const shown = items
      .filter((i) => (filter === 'alle' ? true : filter === 'archiviert' ? i.is_archived : !i.is_archived))
      .map((i) => this.withUsage(i, kind))
      .sort((a, b) => a.sort_order - b.sort_order);
    return of(shown.map((i) => ({ ...i })));
  }
  private withUsage<T extends MasterDataItem>(item: T, kind?: UsageKind): T {
    const usage: MasterDataUsage = kind === 'room' || kind === 'category' ? { ...this.store.usageOf(kind, item.id) } : {};
    if (kind === 'storage' || kind === 'unit' || kind === 'category') {
      for (const [key, n] of Object.entries(this.store.pantryUsageOf(kind, item.id))) {
        if (n) usage[key as keyof MasterDataUsage] = n;
      }
    }
    if (kind === 'room') usage.storage_locations = this.store.storage.filter((s) => String(s.room_id) === String(item.id)).length;
    return { ...item, usage, in_use: Object.values(usage).some((n) => !!n) };
  }
  private duplicate(items: MasterDataItem[], name: string, self?: Id, sameScope?: (i: MasterDataItem) => boolean): boolean {
    const n = name.trim().toLocaleLowerCase('de');
    return items.some((i) => String(i.id) !== String(self) && (!sameScope || sameScope(i)) && i.name.toLocaleLowerCase('de') === n);
  }
  private applyCommon<T extends MasterDataItem>(item: T, input: { name?: string; sort_order?: number; archived?: boolean }): T {
    if (input.name !== undefined) item.name = input.name.trim();
    if (input.sort_order !== undefined) item.sort_order = input.sort_order;
    if (input.archived !== undefined) {
      item.is_archived = input.archived;
      item.archived_at = input.archived ? item.archived_at ?? now() : null;
    }
    item.updated_at = now();
    return item;
  }
  private remove<T extends MasterDataItem>(items: T[], id: Id, kind?: UsageKind): Observable<void> {
    const item = items.find((i) => String(i.id) === String(id));
    if (!item) return apiError(404, { detail: 'Nicht gefunden.' });
    const withUsage = this.withUsage(item, kind);
    if (withUsage.in_use) {
      return apiError(409, { detail: `„${item.name}“ wird noch verwendet. Archiviere den Eintrag oder entferne zuerst die Zuordnungen.`, code: 'in_use', usage: withUsage.usage });
    }
    items.splice(items.indexOf(item), 1);
    return of(undefined);
  }

  override rooms(filter: ArchiveFilter = 'aktiv'): Observable<RoomDto[]> {
    return this.list(this.store.rooms, filter, 'room');
  }
  override createRoom(input: RoomInput): Observable<RoomDto> {
    if (!input.name?.trim()) return apiError(400, { name: ['Bitte einen Namen eingeben.'] });
    if (this.duplicate(this.store.rooms, input.name)) return apiError(400, { name: ['Einen Raum mit diesem Namen gibt es schon (auch archiviert).'] });
    const room: RoomDto = { ...base(this.store.nextId('room'), input.name.trim(), this.store.rooms.length), icon: input.icon ?? 'household', legacy_key: '' };
    this.store.rooms.push(this.applyCommon(room, { archived: input.archived }));
    return of(this.withUsage(room, 'room'));
  }
  override updateRoom(id: Id, input: RoomInput): Observable<RoomDto> {
    const room = this.store.room(id);
    if (!room) return apiError(404, { detail: 'Nicht gefunden.' });
    if (input.name !== undefined && (!input.name.trim() || this.duplicate(this.store.rooms, input.name, id))) {
      return apiError(400, { name: [input.name.trim() ? 'Einen Raum mit diesem Namen gibt es schon (auch archiviert).' : 'Bitte einen Namen eingeben.'] });
    }
    if (input.icon) room.icon = input.icon;
    this.applyCommon(room, input);
    for (const s of this.store.storage) if (String(s.room_id) === String(id)) s.room_name = room.name;
    return of(this.withUsage(room, 'room'));
  }
  override deleteRoom(id: Id): Observable<void> {
    return this.remove(this.store.rooms, id, 'room');
  }

  override storageLocations(filter: ArchiveFilter = 'aktiv'): Observable<StorageLocationDto[]> {
    return this.list(this.store.storage, filter, 'storage');
  }
  private checkRoom(roomId: Id | null | undefined, current?: Id | null): Observable<never> | null {
    if (roomId == null) return null;
    const room = this.store.room(roomId);
    if (!room) return apiError(400, { room_id: ['Ungültiger Raum.'] });
    if (room.is_archived && String(current) !== String(roomId)) return apiError(400, { room_id: [`„${room.name}“ ist archiviert und kann nicht neu zugeordnet werden.`] });
    return null;
  }
  override createStorageLocation(input: StorageLocationInput): Observable<StorageLocationDto> {
    if (!input.name?.trim()) return apiError(400, { name: ['Bitte einen Namen eingeben.'] });
    if (this.duplicate(this.store.storage, input.name)) return apiError(400, { name: ['Einen Lagerort mit diesem Namen gibt es schon (auch archiviert).'] });
    const bad = this.checkRoom(input.room_id);
    if (bad) return bad;
    const room = this.store.room(input.room_id);
    const item: StorageLocationDto = { ...base(this.store.nextId('storage'), input.name.trim(), this.store.storage.length), room_id: room?.id ?? null, room_name: room?.name ?? null };
    this.store.storage.push(item);
    return of({ ...item });
  }
  override updateStorageLocation(id: Id, input: StorageLocationInput): Observable<StorageLocationDto> {
    const item = this.store.storage.find((s) => String(s.id) === String(id));
    if (!item) return apiError(404, { detail: 'Nicht gefunden.' });
    if (input.name !== undefined && (!input.name.trim() || this.duplicate(this.store.storage, input.name, id))) {
      return apiError(400, { name: ['Einen Lagerort mit diesem Namen gibt es schon (auch archiviert).'] });
    }
    if (input.room_id !== undefined) {
      const bad = this.checkRoom(input.room_id, item.room_id);
      if (bad) return bad;
      const room = this.store.room(input.room_id);
      item.room_id = room?.id ?? null;
      item.room_name = room?.name ?? null;
    }
    return of({ ...this.applyCommon(item, input) });
  }
  override deleteStorageLocation(id: Id): Observable<void> {
    return this.remove(this.store.storage, id, 'storage');
  }

  override categories(filter: ArchiveFilter = 'aktiv', scope?: CategoryScope): Observable<HomeCategoryDto[]> {
    return this.list(this.store.categories.filter((c) => !scope || c.scope === scope), filter, 'category');
  }
  override createCategory(input: CategoryInput): Observable<HomeCategoryDto> {
    if (!input.name?.trim()) return apiError(400, { name: ['Bitte einen Namen eingeben.'] });
    if (!input.scope) return apiError(400, { scope: ['Bitte einen Bereich wählen.'] });
    if (this.duplicate(this.store.categories, input.name, undefined, (c) => (c as HomeCategoryDto).scope === input.scope)) {
      return apiError(400, { name: ['Eine Kategorie mit diesem Namen gibt es in diesem Bereich schon (auch archiviert).'] });
    }
    const item: HomeCategoryDto = { ...base(this.store.nextId('cat'), input.name.trim(), this.store.categories.length), scope: input.scope };
    this.store.categories.push(item);
    return of(this.withUsage(item, 'category'));
  }
  override updateCategory(id: Id, input: CategoryInput): Observable<HomeCategoryDto> {
    const item = this.store.category(id);
    if (!item) return apiError(404, { detail: 'Nicht gefunden.' });
    if (input.scope && input.scope !== item.scope) return apiError(400, { scope: ['Der Bereich einer Kategorie kann nicht geändert werden.'] });
    if (input.name !== undefined && (!input.name.trim() || this.duplicate(this.store.categories, input.name, id, (c) => (c as HomeCategoryDto).scope === item.scope))) {
      return apiError(400, { name: ['Eine Kategorie mit diesem Namen gibt es in diesem Bereich schon (auch archiviert).'] });
    }
    return of(this.withUsage(this.applyCommon(item, input), 'category'));
  }
  override deleteCategory(id: Id): Observable<void> {
    return this.remove(this.store.categories, id, 'category');
  }

  override units(filter: ArchiveFilter = 'aktiv'): Observable<HomeUnitDto[]> {
    return this.list(this.store.units, filter, 'unit');
  }
  override createUnit(input: UnitInput): Observable<HomeUnitDto> {
    if (!input.name?.trim()) return apiError(400, { name: ['Bitte einen Namen eingeben.'] });
    if (!input.symbol?.trim()) return apiError(400, { symbol: ['Bitte ein Kürzel eingeben.'] });
    if (SYSTEM_SYMBOLS.includes(input.symbol.trim().toLowerCase())) return apiError(400, { symbol: ['Dieses Kürzel ist eine Standardeinheit.'] });
    const factor = Number(String(input.factor ?? '').replace(',', '.'));
    if (!input.dimension || !Number.isFinite(factor) || factor < 0.001 || factor > 1_000_000) {
      return apiError(400, { factor: ['Der Umrechnungswert muss zwischen 0,001 und 1.000.000 liegen.'] });
    }
    if (this.duplicate(this.store.units, input.name) || this.store.units.some((u) => u.symbol.toLowerCase() === input.symbol!.trim().toLowerCase())) {
      return apiError(400, { name: ['Eine Einheit mit diesem Namen oder Kürzel gibt es schon.'] });
    }
    const base_symbol = UNIT_DIMENSIONS.find((d) => d.value === input.dimension)!.base;
    const item: HomeUnitDto = { ...base(this.store.nextId('unit'), input.name.trim(), this.store.units.length), symbol: input.symbol.trim(), dimension: input.dimension, factor: factor.toFixed(3), base_symbol };
    this.store.units.push(item);
    return of({ ...item });
  }
  override updateUnit(id: Id, input: UnitInput): Observable<HomeUnitDto> {
    const item = this.store.units.find((u) => String(u.id) === String(id));
    if (!item) return apiError(404, { detail: 'Nicht gefunden.' });
    if (input.dimension && input.dimension !== item.dimension) return apiError(400, { dimension: ['Die Größe einer Einheit kann nach dem Anlegen nicht geändert werden.'] });
    if (input.factor !== undefined && Number(input.factor) !== Number(item.factor)) return apiError(400, { factor: ['Der Umrechnungswert einer Einheit kann nach dem Anlegen nicht geändert werden.'] });
    if (input.symbol !== undefined) item.symbol = input.symbol.trim();
    return of({ ...this.applyCommon(item, input) });
  }
  override deleteUnit(id: Id): Observable<void> {
    return this.remove(this.store.units, id, 'unit');
  }

  override settings(): Observable<HomeSettingsDto> {
    return of({
      ...this.store.settings,
      reminder_lead_choices: [0, 7, 14, 30],
      system_units: [
        { key: 'stueck', name: 'Stück', symbol: 'Stk.', dimension: 'COUNT', factor: '1' },
        { key: 'g', name: 'Gramm', symbol: 'g', dimension: 'MASS', factor: '1' },
        { key: 'kg', name: 'Kilogramm', symbol: 'kg', dimension: 'MASS', factor: '1000' },
        { key: 'ml', name: 'Milliliter', symbol: 'ml', dimension: 'VOLUME', factor: '1' },
        { key: 'l', name: 'Liter', symbol: 'l', dimension: 'VOLUME', factor: '1000' },
      ],
    });
  }
  override updateSettings(input: SettingsInput): Observable<HomeSettingsDto> {
    if (input.default_reminder_lead_days !== undefined && ![0, 7, 14, 30].includes(input.default_reminder_lead_days)) {
      return apiError(400, { default_reminder_lead_days: ['Die Erinnerung geht am Fristtag oder 7, 14 bzw. 30 Tage vorher.'] });
    }
    Object.assign(this.store.settings, input);
    return this.settings();
  }
}
