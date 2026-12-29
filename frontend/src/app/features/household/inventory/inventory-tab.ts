import { ChangeDetectionStrategy, Component, DestroyRef, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { StateBlock } from '../../../shared/ui/data/state-block';
import { SearchField } from '../../../shared/ui/data/search-field';
import { AppSelect, SelectOption } from '../../../shared/ui/form/select';
import { AppIcon } from '../../../shared/ui/icons/app-icon';
import { Feedback } from '../../../shared/ui/save-feedback/save-feedback';
import { Id } from '../data/household-api.service';
import { InventoryApi } from '../data/inventory-api.service';
import { InventoryItem, InventoryOverviewDto, ItemType } from '../data/inventory.models';
import { HomeMasterDataStore } from '../data/masterdata.store';
import { formatDate } from '../shared/contracts-logic';
import {
  COVERAGE_LABEL,
  ITEM_TYPE_ICON,
  ITEM_TYPE_LABEL,
  InventoryView,
  coverageText,
  dueText,
  filterItems,
  inventoryErrorText,
  sortItems,
} from '../shared/inventory-rules';
import { InventoryDetail } from './inventory-detail';
import { InventoryItemForm } from '../shared/inventory-item-form';

/**
 * Haushalt › Inventar (Home Phase 07, docs/home/HOME_INVENTORY_MANAGEMENT.md): langlebige Gegenstände mit Kaufdaten,
 * Garantie/Gewährleistung, Wartung und Dokumenten. Zustände (fällig, läuft ab) kommen vom Server; die Seite filtert
 * nur. Kind-Konten erreichen das Inventar nicht (Kaufpreise sind Finanzdaten) – der Server antwortet mit 403.
 */
@Component({
  selector: 'app-inventar-tab',
  imports: [AppIcon, AppSelect, InventoryDetail, InventoryItemForm, SearchField, StateBlock],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './inventory-tab.html',
  styleUrls: ['../shared/household-common.scss', '../supplies/supplies-tab.scss', './inventory-tab.scss'],
})
export class InventarTab {
  private readonly api = inject(InventoryApi);
  private readonly masterData = inject(HomeMasterDataStore, { optional: true });
  private readonly route = inject(ActivatedRoute, { optional: true });

  /** Hochzählen = „Gegenstand hinzufügen“ aus dem Seitenkopf */
  readonly newRequest = input(0);
  readonly saved = output<Feedback>();

  protected readonly typeLabel = ITEM_TYPE_LABEL;
  protected readonly typeIcon = ITEM_TYPE_ICON;
  protected readonly items = signal<InventoryItem[] | null>(null);
  protected readonly overview = signal<InventoryOverviewDto | null>(null);
  protected readonly loadError = signal<'' | 'forbidden' | 'error'>('');
  protected readonly actionError = signal('');
  protected readonly view = signal<InventoryView>('alle');
  protected readonly search = signal('');
  protected readonly type = signal<ItemType | ''>('');
  protected readonly room = signal('');
  protected readonly detailId = signal<Id | null>(null);
  protected readonly formOpen = signal(false);
  protected readonly formItem = signal<InventoryItem | null>(null);
  /** Dialoge im Detail (Frist, Wartung, Erledigt) verdecken das Detail, statt zu stapeln */
  protected readonly detailBusy = signal(false);

  constructor() {
    this.masterData?.load();
    this.load();
    effect(() => {
      if (this.newRequest() > 0) untracked(() => this.openNew());
    });
    // Aus Push-Erinnerung oder Übersicht (?gegenstand=<id>) oder aus der Suche (?entry=<id>): öffnet das Detail
    const sub = this.route?.queryParamMap.subscribe((params) => {
      const id = params.get('gegenstand') ?? params.get('entry');
      if (id) this.detailId.set(id);
    });
    inject(DestroyRef).onDestroy(() => sub?.unsubscribe());
  }

  protected load(): void {
    this.loadError.set('');
    this.api.items(this.view() === 'archiv').subscribe({
      next: (items) => this.items.set(items),
      error: (e: { status?: number }) => this.loadError.set(e?.status === 403 ? 'forbidden' : 'error'),
    });
    this.api.overview().subscribe({ next: (o) => this.overview.set(o), error: () => this.overview.set(null) });
  }

  protected readonly views = computed(() => {
    const all = this.items() ?? [];
    const due = filterItems(all, { view: 'wartung', search: '', type: '', room: '' }).length;
    const ending = filterItems(all, { view: 'garantie', search: '', type: '', room: '' }).length;
    return [
      { key: 'alle' as InventoryView, label: 'Alle', count: 0 },
      { key: 'wartung' as InventoryView, label: 'Wartung fällig', count: due },
      { key: 'garantie' as InventoryView, label: 'Garantie läuft ab', count: ending },
      { key: 'archiv' as InventoryView, label: 'Archiv', count: 0 },
    ];
  });

  protected setView(view: InventoryView): void {
    const reload = (view === 'archiv') !== (this.view() === 'archiv');
    this.view.set(view);
    if (reload) {
      this.items.set(null);
      this.load();
    }
  }

  protected readonly typeOptions = computed<SelectOption[]>(() => [
    { value: '', label: 'Alle Arten' },
    ...(Object.keys(ITEM_TYPE_LABEL) as ItemType[]).map((key) => ({ value: key, label: ITEM_TYPE_LABEL[key] })),
  ]);
  protected readonly roomOptions = computed<SelectOption[]>(() => [
    { value: '', label: 'Alle Räume' },
    ...(this.masterData?.rooms() ?? []).filter((r) => !r.is_archived).map((r) => ({ value: String(r.id), label: r.name })),
  ]);

  protected readonly shown = computed(() =>
    sortItems(filterItems(this.items() ?? [], { view: this.view(), search: this.search(), type: this.type(), room: this.room() })),
  );
  protected readonly filtered = computed(() => !!(this.search().trim() || this.type() || this.room()));
  protected clearFilters(): void {
    this.search.set('');
    this.type.set('');
    this.room.set('');
  }

  /** „Im Blick behalten“: überfällige und bald fällige Wartungen, bald endende Fristen (Server, 30/60 Tage). */
  protected readonly hints = computed(() => {
    const o = this.overview();
    if (!o || this.view() === 'archiv') return [];
    return [
      ...o.maintenance.map((m) => ({ key: `m${m.id}`, entryId: m.entry_id, tone: m.state === 'ueberfaellig' ? 'danger' : 'warn', label: `${m.title} · ${m.entry_name}`, when: dueText(m.next_due, m.state) })),
      ...o.coverages.map((c) => ({ key: `c${c.id}`, entryId: c.entry_id, tone: 'warn', label: `${c.kind === 'eigene' && c.title ? c.title : COVERAGE_LABEL[c.kind]} · ${c.entry_name}`, when: coverageText(c.end_date, 'bald') })),
    ].slice(0, 6);
  });

  protected meta(item: InventoryItem): string[] {
    return [item.provider, item.model, item.room_name ?? ''].filter(Boolean);
  }
  protected maintenanceBadge(item: InventoryItem): { text: string; tone: string } | null {
    const next = item.inventory?.next_maintenance;
    if (!next || !['ueberfaellig', 'bald'].includes(next.state)) return null;
    return { text: `${next.title}: ${dueText(next.date, next.state)}`, tone: next.state === 'ueberfaellig' ? 'danger' : 'warn' };
  }
  protected coverageBadge(item: InventoryItem): string {
    const c = item.inventory?.coverage;
    return c?.state === 'bald' ? `${COVERAGE_LABEL[c.kind]} endet am ${formatDate(c.end_date)}` : '';
  }
  protected statusBadge(item: InventoryItem): string {
    if (item.status === 'REPAIR') return 'In Reparatur';
    if (item.status === 'RETIRED') return 'Außer Betrieb';
    return '';
  }

  // ---------- Detail und Formular ----------
  protected openDetail(item: InventoryItem): void {
    this.actionError.set('');
    this.detailId.set(item.id);
  }
  protected closeDetail(): void {
    this.detailId.set(null);
    this.detailBusy.set(false);
  }
  protected openNew(): void {
    this.formItem.set(null);
    this.formOpen.set(true);
  }
  protected openEdit(item: InventoryItem): void {
    this.formItem.set(item);
    this.formOpen.set(true);
  }
  protected formSaved(item: InventoryItem): void {
    const wasNew = !this.formItem();
    this.formOpen.set(false);
    this.saved.emit(wasNew ? `„${item.name}“ angelegt` : 'Gespeichert');
    this.changed();
    if (wasNew) this.detailId.set(item.id);
  }
  protected formDeleted(item: InventoryItem): void {
    this.formOpen.set(false);
    this.detailId.set(null);
    this.saved.emit(`„${item.name}“ gelöscht`);
    this.changed();
  }
  /** Etwas am Gegenstand hat sich geändert: Liste und Hinweise frisch vom Server. */
  protected changed(): void {
    this.api.items(this.view() === 'archiv').subscribe({ next: (items) => this.items.set(items), error: (e: unknown) => this.actionError.set(inventoryErrorText(e)) });
    this.api.overview().subscribe({ next: (o) => this.overview.set(o), error: () => undefined });
  }
  protected archived(event: { item: InventoryItem; archived: boolean }): void {
    this.detailId.set(null);
    this.saved.emit(event.archived ? `„${event.item.name}“ archiviert` : `„${event.item.name}“ wiederhergestellt`);
    this.changed();
  }
}
