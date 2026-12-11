import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { RouterLink } from '@angular/router';
import { Observable } from 'rxjs';
import { AppShell } from '../../../layout/app-shell';
import { ConfirmDialog } from '../../../shared/ui/confirm-dialog/confirm-dialog';
import { StateBlock } from '../../../shared/ui/data/state-block';
import { SegmentOption, Segmented } from '../../../shared/ui/data/segmented';
import { ErrorNoticeService } from '../../../shared/ui/error-notice/error-notice';
import { Field } from '../../../shared/ui/form/field';
import { AppSelect, SelectOption } from '../../../shared/ui/form/select';
import { AppIcon } from '../../../shared/ui/icons/app-icon';
import { SaveFeedback } from '../../../shared/ui/save-feedback/save-feedback';
import { HAUSHALT_DATA_PROVIDER } from '../data/household-data-provider';
import { ShoppingListDto } from '../data/household-api.service';
import { HomeMasterDataApi } from '../data/masterdata-api.service';
import { idFromOption, masterDataError, usageText } from '../shared/masterdata-logic';
import { RoomSelect } from '../shared/masterdata-pickers';
import {
  CATEGORY_SCOPES,
  CategoryScope,
  HomeCategoryDto,
  MasterDataItem,
  MasterDataKind,
  ROOM_ICONS,
  RoomIcon,
  UNIT_DIMENSIONS,
  UnitDimension,
} from '../data/masterdata.models';
import { HomeMasterDataStore } from '../data/masterdata.store';

type Section = MasterDataKind | 'einstellungen';

const SECTIONS: SegmentOption<Section>[] = [
  { value: 'raeume', label: 'Räume' },
  { value: 'lagerorte', label: 'Lagerorte' },
  { value: 'kategorien', label: 'Kategorien' },
  { value: 'einheiten', label: 'Einheiten' },
  { value: 'einstellungen', label: 'Einstellungen' },
];
const NOUN: Record<MasterDataKind, string> = { raeume: 'Raum', lagerorte: 'Lagerort', kategorien: 'Kategorie', einheiten: 'Einheit' };

/**
 * „Räume & Einstellungen“ (Haushalt V2, /haushalt/einrichten): Stammdaten des Haushalts anlegen, umbenennen,
 * archivieren, wiederherstellen und — solange nichts darauf verweist — löschen; dazu die Haushalt-Einstellungen.
 * Regeln und Fehler kommen vom Server (docs/home/HOME_API_CONTRACT.md); die Seite zeigt sie nur an.
 */
@Component({
  selector: 'app-masterdata-page',
  standalone: true,
  imports: [AppShell, AppIcon, AppSelect, ConfirmDialog, Field, NgTemplateOutlet, RoomSelect, RouterLink, SaveFeedback, Segmented, StateBlock],
  providers: [HomeMasterDataStore],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './masterdata-page.html',
  styleUrls: ['../shared/household-common.scss', './masterdata-page.scss'],
})
export class MasterDataPage {
  protected readonly store = inject(HomeMasterDataStore);
  private readonly api = inject(HomeMasterDataApi);
  private readonly household = inject(HAUSHALT_DATA_PROVIDER);
  private readonly notices = inject(ErrorNoticeService);

  protected readonly sections = SECTIONS;
  protected readonly roomIcons = ROOM_ICONS.map((i) => ({ value: i.value, label: i.label }));
  protected readonly scopes = CATEGORY_SCOPES;
  protected readonly scopeOptions: SelectOption[] = CATEGORY_SCOPES.map((s) => ({ value: s.value, label: s.label }));
  protected readonly dimensionOptions: SelectOption[] = UNIT_DIMENSIONS.map((d) => ({ value: d.value, label: `${d.label} (${d.base})` }));
  protected readonly usageText = usageText;

  protected readonly section = signal<Section>('raeume');
  protected readonly showArchived = signal(false);
  protected readonly busy = signal(false);
  protected readonly saveMessage = signal('');
  protected readonly saveStamp = signal(0);

  // Umbenennen in der Zeile
  protected readonly editing = signal<{ kind: MasterDataKind; id: MasterDataItem['id']; name: string } | null>(null);
  // Löschen mit Rückfrage
  protected readonly deleting = signal<{ kind: MasterDataKind; item: MasterDataItem } | null>(null);
  protected readonly deleteError = signal('');

  // Neu anlegen
  protected readonly newName = signal('');
  protected readonly newIcon = signal<RoomIcon>('household');
  protected readonly newRoomId = signal<MasterDataItem['id'] | null>(null);
  protected readonly newScope = signal<CategoryScope>('vertrag');
  protected readonly newSymbol = signal('');
  protected readonly newDimension = signal<UnitDimension>('COUNT');
  protected readonly newFactor = signal('');
  protected readonly formError = signal('');

  // Einstellungen
  protected readonly lists = signal<ShoppingListDto[]>([]);
  protected readonly listOptions = computed<SelectOption[]>(() => [
    { value: '', label: 'Älteste aktive Liste' },
    ...this.lists().map((l) => ({ value: String(l.id), label: l.name })),
  ]);
  protected readonly leadOptions = computed<SelectOption[]>(() =>
    (this.store.settings()?.reminder_lead_choices ?? [0, 7, 14, 30]).map((d) => ({ value: String(d), label: d ? `${d} Tage vorher` : 'Am Fristtag' })),
  );

  protected readonly items = computed<MasterDataItem[]>(() => {
    const all = this.itemsOf(this.section());
    return this.showArchived() ? all : all.filter((i) => !i.is_archived);
  });
  protected readonly archivedCount = computed(() => this.itemsOf(this.section()).filter((i) => i.is_archived).length);
  protected readonly categoryGroups = computed(() =>
    CATEGORY_SCOPES.map((scope) => ({ ...scope, items: this.items().filter((c) => (c as HomeCategoryDto).scope === scope.value) })),
  );

  constructor() {
    this.store.load();
    this.household.getShoppingLists().subscribe({ next: (lists) => this.lists.set(lists), error: () => this.lists.set([]) });
  }

  private itemsOf(section: Section): MasterDataItem[] {
    switch (section) {
      case 'raeume': return this.store.rooms();
      case 'lagerorte': return this.store.storage();
      case 'kategorien': return this.store.categories();
      case 'einheiten': return this.store.units();
      default: return [];
    }
  }

  protected noun(kind: MasterDataKind): string {
    return NOUN[kind];
  }
  protected kind(): MasterDataKind {
    return this.section() as MasterDataKind;
  }
  protected asCategory(item: MasterDataItem): HomeCategoryDto {
    return item as HomeCategoryDto;
  }
  protected meta(item: MasterDataItem): string {
    const parts: string[] = [];
    if ('room_name' in item && item.room_name) parts.push(item.room_name);
    if ('symbol' in item) parts.push(`${item.symbol} = ${Number(item.factor).toLocaleString('de-DE')} ${item.base_symbol}`);
    const used = usageText(item.usage);
    parts.push(used ? `verwendet: ${used}` : 'nicht verwendet');
    return parts.join(' · ');
  }

  protected changeSection(section: Section): void {
    this.section.set(section);
    this.editing.set(null);
    this.formError.set('');
    this.newName.set('');
  }

  private done(message: string): void {
    this.busy.set(false);
    this.saveMessage.set(message);
    this.saveStamp.update((n) => n + 1);
  }
  private fail(error: unknown, fallback: string): void {
    this.busy.set(false);
    this.notices.show(masterDataError(error, fallback), this);
  }
  private save<T>(request: Observable<T>, message: string, fallback: string, after?: () => void): void {
    this.busy.set(true);
    this.store.run(request).subscribe({
      next: () => {
        after?.();
        this.done(message);
      },
      error: (error) => this.fail(error, fallback),
    });
  }

  // ---------- Anlegen ----------
  protected create(event: Event): void {
    event.preventDefault();
    const name = this.newName().trim();
    if (!name) {
      this.formError.set('Bitte einen Namen eingeben.');
      return;
    }
    const kind = this.kind();
    let request: Observable<unknown>;
    if (kind === 'raeume') request = this.api.createRoom({ name, icon: this.newIcon() });
    else if (kind === 'lagerorte') request = this.api.createStorageLocation({ name, room_id: this.newRoomId() });
    else if (kind === 'kategorien') request = this.api.createCategory({ name, scope: this.newScope() });
    else {
      const symbol = this.newSymbol().trim();
      const factor = this.newFactor().trim().replace(',', '.');
      if (!symbol || !factor) {
        this.formError.set('Bitte Kürzel und Umrechnungswert eingeben.');
        return;
      }
      request = this.api.createUnit({ name, symbol, dimension: this.newDimension(), factor });
    }
    this.formError.set('');
    this.busy.set(true);
    this.store.run(request).subscribe({
      next: () => {
        this.newName.set('');
        this.newSymbol.set('');
        this.newFactor.set('');
        this.done(`${NOUN[kind]} „${name}“ angelegt.`);
      },
      error: (error) => {
        this.busy.set(false);
        this.formError.set(masterDataError(error, 'Das konnte nicht gespeichert werden.'));
      },
    });
  }

  // ---------- Umbenennen ----------
  protected startRename(item: MasterDataItem): void {
    this.editing.set({ kind: this.kind(), id: item.id, name: item.name });
  }
  protected setEditName(name: string): void {
    const current = this.editing();
    if (current) this.editing.set({ ...current, name });
  }
  protected rename(event: Event): void {
    event.preventDefault();
    const edit = this.editing();
    if (!edit) return;
    const name = edit.name.trim();
    if (!name) {
      this.notices.show('Bitte einen Namen eingeben.', this);
      return;
    }
    this.save(this.update(edit.kind, edit.id, { name }), `Umbenannt in „${name}“.`, 'Das konnte nicht umbenannt werden.', () => this.editing.set(null));
  }

  // ---------- Archivieren ----------
  protected setArchived(item: MasterDataItem, archived: boolean): void {
    const kind = this.kind();
    this.save(
      this.update(kind, item.id, { archived }),
      archived ? `„${item.name}“ archiviert. Bestehende Zuordnungen bleiben.` : `„${item.name}“ wiederhergestellt.`,
      'Das konnte nicht geändert werden.',
    );
  }

  private update(kind: MasterDataKind, id: MasterDataItem['id'], input: { name?: string; archived?: boolean }): Observable<unknown> {
    switch (kind) {
      case 'raeume': return this.api.updateRoom(id, input);
      case 'lagerorte': return this.api.updateStorageLocation(id, input);
      case 'kategorien': return this.api.updateCategory(id, input);
      default: return this.api.updateUnit(id, input);
    }
  }

  // ---------- Löschen ----------
  protected askDelete(item: MasterDataItem): void {
    this.deleteError.set('');
    this.deleting.set({ kind: this.kind(), item });
  }
  protected confirmDelete(): void {
    const target = this.deleting();
    if (!target) return;
    const { kind, item } = target;
    const request =
      kind === 'raeume' ? this.api.deleteRoom(item.id)
      : kind === 'lagerorte' ? this.api.deleteStorageLocation(item.id)
      : kind === 'kategorien' ? this.api.deleteCategory(item.id)
      : this.api.deleteUnit(item.id);
    this.busy.set(true);
    this.store.run(request).subscribe({
      next: () => {
        this.deleting.set(null);
        this.done(`„${item.name}“ gelöscht.`);
      },
      error: (error) => {
        this.busy.set(false);
        this.deleteError.set(masterDataError(error, 'Das konnte nicht gelöscht werden.'));
      },
    });
  }

  // ---------- Einstellungen ----------
  protected setLead(value: string): void {
    this.save(this.api.updateSettings({ default_reminder_lead_days: Number(value) }), 'Erinnerung für neue Verträge gespeichert.', 'Die Einstellung konnte nicht gespeichert werden.');
  }
  protected setDefaultList(value: string): void {
    this.save(this.api.updateSettings({ default_shopping_list_id: idFromOption(value) }), 'Standardliste gespeichert.', 'Die Einstellung konnte nicht gespeichert werden.');
  }
  protected settingValue(key: 'lead' | 'list'): string {
    const settings = this.store.settings();
    if (!settings) return '';
    return key === 'lead' ? String(settings.default_reminder_lead_days) : settings.default_shopping_list_id == null ? '' : String(settings.default_shopping_list_id);
  }
}
