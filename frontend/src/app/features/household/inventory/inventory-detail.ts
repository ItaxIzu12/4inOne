import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, computed, effect, inject, input, output, signal, untracked, viewChild } from '@angular/core';
import { forkJoin } from 'rxjs';
import { ConnectionsSection } from '../../../shared/features/connections/connections-section';
import { RowMenu, RowMenuItem } from '../../../shared/ui/data/row-menu';
import { StateBlock } from '../../../shared/ui/data/state-block';
import { AppSelect, SelectOption } from '../../../shared/ui/form/select';
import { AppIcon } from '../../../shared/ui/icons/app-icon';
import { Modal } from '../../../shared/ui/modal/modal';
import { Feedback } from '../../../shared/ui/save-feedback/save-feedback';
import { Id } from '../data/household-api.service';
import { InventoryApi } from '../data/inventory-api.service';
import {
  CompleteResult,
  CoverageDto,
  DocType,
  DocumentMeta,
  InventoryDocument,
  InventoryItem,
  MaintenancePlanDto,
  MaintenanceRecordDto,
} from '../data/inventory.models';
import { formatDate } from '../shared/contracts-logic';
import {
  CONDITION_LABEL,
  COVERAGE_LABEL,
  COVERAGE_NOTE,
  DOC_TYPE_LABEL,
  ITEM_TYPE_ICON,
  ITEM_TYPE_LABEL,
  MODE_LABEL,
  coverageText,
  dueText,
  intervalText,
  inventoryErrorText,
  isImageType,
  priceText,
} from '../shared/inventory-rules';
import { InventoryCompleteDialog } from './inventory-complete-dialog';
import { HomeFinanceLink } from '../shared/home-finance-link';
import { MaintenancePlanner } from './maintenance-planner';
import { InventoryCoverageForm } from './inventory-coverage-form';
import { InventoryPlanForm } from './inventory-plan-form';

type Section = 'info' | 'garantie' | 'wartung' | 'dokumente';
const SECTIONS: { key: Section; label: string }[] = [
  { key: 'info', label: 'Überblick' },
  { key: 'garantie', label: 'Garantie' },
  { key: 'wartung', label: 'Wartung' },
  { key: 'dokumente', label: 'Dokumente' },
];
const DOC_TYPE_OPTIONS: SelectOption[] = (Object.keys(DOC_TYPE_LABEL) as DocType[]).map((key) => ({ value: key, label: DOC_TYPE_LABEL[key] }));
const MAX_SIZE = 10 * 1024 * 1024;
const ACCEPT = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];

/**
 * Detail eines Gegenstands (Home Phase 07): Überblick mit Kaufdaten, Garantie/Gewährleistung, Wartungspläne mit
 * Historie und Dokumente. Dateien kommen nur über den geschützten Endpunkt als Blob (nie per URL); Bilder werden im
 * Browser als Objekt-URL angezeigt und beim Schließen wieder freigegeben. Dialoge für Frist, Wartung und „Erledigt“
 * ersetzen das Detail kurz (`busy`), statt sich darüber zu stapeln.
 */
@Component({
  selector: 'app-inventory-detail',
  imports: [AppIcon, AppSelect, ConnectionsSection, HomeFinanceLink, InventoryCompleteDialog, InventoryCoverageForm, InventoryPlanForm, MaintenancePlanner, Modal, RowMenu, StateBlock],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './inventory-detail.html',
  styleUrls: ['../shared/household-common.scss', '../supplies/pantry-detail.scss', './inventory-detail.scss'],
})
export class InventoryDetail {
  private readonly api = inject(InventoryApi);

  readonly open = input.required<boolean>();
  readonly itemId = input.required<Id | null>();
  readonly closed = output<void>();
  readonly edit = output<InventoryItem>();
  readonly changed = output<void>();
  readonly archived = output<{ item: InventoryItem; archived: boolean }>();
  readonly busy = output<boolean>();
  readonly saved = output<Feedback>();

  protected readonly sections = SECTIONS;
  protected readonly typeLabel = ITEM_TYPE_LABEL;
  protected readonly typeIcon = ITEM_TYPE_ICON;
  protected readonly coverageLabel = COVERAGE_LABEL;
  protected readonly coverageNote = COVERAGE_NOTE;
  protected readonly docTypeLabel = DOC_TYPE_LABEL;
  protected readonly docTypeOptions = DOC_TYPE_OPTIONS;
  protected readonly modeLabel = MODE_LABEL;
  protected readonly formatDate = formatDate;
  protected readonly dueText = dueText;
  protected readonly coverageText = coverageText;
  protected readonly accept = ACCEPT.join(',');

  protected readonly item = signal<InventoryItem | null>(null);
  protected readonly coverages = signal<CoverageDto[]>([]);
  protected readonly plans = signal<MaintenancePlanDto[]>([]);
  protected readonly records = signal<MaintenanceRecordDto[]>([]);
  protected readonly loadError = signal('');
  protected readonly actionError = signal('');
  protected readonly section = signal<Section>('info');
  protected readonly coverUrl = signal('');
  protected readonly uploadType = signal<DocType>('rechnung');
  protected readonly uploading = signal(false);
  protected readonly showArchivedPlans = signal(false);

  // Unterdialoge
  protected readonly coverageOpen = signal(false);
  protected readonly coverageEdit = signal<CoverageDto | null>(null);
  protected readonly planOpen = signal(false);
  protected readonly planEdit = signal<MaintenancePlanDto | null>(null);
  protected readonly completeOpen = signal(false);
  protected readonly completePlan = signal<MaintenancePlanDto | null>(null);

  private readonly fileInput = viewChild<ElementRef<HTMLInputElement>>('fileInput');
  /** Zuordnung des nächsten Uploads (Nachweis zu einem Historieneintrag, Dokument zu einer Frist) */
  private pendingMeta: DocumentMeta | null = null;
  private urls: string[] = [];

  constructor() {
    effect(() => {
      const id = this.itemId();
      untracked(() => {
        this.reset();
        if (id != null) this.load(id);
      });
    });
    inject(DestroyRef).onDestroy(() => this.revoke());
  }

  private reset(): void {
    this.item.set(null);
    this.coverages.set([]);
    this.plans.set([]);
    this.records.set([]);
    this.loadError.set('');
    this.actionError.set('');
    this.section.set('info');
    this.showArchivedPlans.set(false);
    this.revoke();
  }

  private revoke(): void {
    this.urls.forEach((url) => URL.revokeObjectURL(url));
    this.urls = [];
    this.coverUrl.set('');
  }

  protected load(id: Id = this.itemId()!): void {
    forkJoin({ item: this.api.item(id), coverages: this.api.coverages(id), plans: this.api.plans(id), records: this.api.records(id) }).subscribe({
      next: ({ item, coverages, plans, records }) => {
        this.item.set(item);
        this.coverages.set(coverages);
        this.plans.set(plans);
        this.records.set(records);
        this.loadCover(item);
      },
      error: (e: unknown) => this.loadError.set(inventoryErrorText(e)),
    });
  }

  private loadCover(item: InventoryItem): void {
    const coverId = item.cover_id;
    if (!coverId) return this.coverUrl.set('');
    this.api.documentBlob(item.id, coverId).subscribe({
      next: (blob) => {
        const url = URL.createObjectURL(blob);
        this.urls.push(url);
        this.coverUrl.set(url);
      },
      error: () => this.coverUrl.set(''),
    });
  }

  /** Nach einer Änderung: Detail neu laden und der Liste Bescheid geben. */
  private refresh(message?: Feedback): void {
    this.load();
    this.changed.emit();
    if (message) this.saved.emit(message);
  }

  // ---------- Anzeige ----------
  protected readonly documents = computed<InventoryDocument[]>(() => this.item()?.attachments ?? []);
  protected readonly activePlans = computed(() => this.plans().filter((p) => !p.is_archived));
  protected readonly archivedPlans = computed(() => this.plans().filter((p) => p.is_archived));
  protected readonly counts = computed<Record<Section, number>>(() => ({
    info: 0,
    garantie: this.coverages().length,
    wartung: this.activePlans().length,
    dokumente: this.documents().length,
  }));
  protected readonly facts = computed(() => {
    const i = this.item();
    if (!i) return [];
    const price = i.cost_visible === false ? 'nur für die Person sichtbar, die ihn eingetragen hat' : priceText(i.purchase_price, i.purchase_currency);
    return [
      ['Art', ITEM_TYPE_LABEL[i.item_type]],
      ['Raum', i.room_name ?? ''],
      ['Kategorie', i.category ?? ''],
      ['Hersteller', i.provider],
      ['Modell', i.model],
      ['Seriennummer', i.serial_number ?? ''],
      ['Kaufdatum', formatDate(i.purchase_date)],
      ['Kaufpreis', price],
      ['Händler', i.retailer],
      ['Zustand', i.condition ? CONDITION_LABEL[i.condition] : ''],
    ].filter(([, value]) => !!value) as [string, string][];
  });
  protected statusText(item: InventoryItem): string {
    return item.status === 'REPAIR' ? 'In Reparatur' : item.status === 'RETIRED' ? 'Außer Betrieb' : '';
  }
  protected coverageWhen(c: CoverageDto): string {
    return coverageText(c.end_date, c.state);
  }
  /** „13.10.2025 – 13.10.2027“ oder „bis 13.10.2027“ */
  protected coverageRange(c: CoverageDto): string {
    return c.start_date ? `${formatDate(c.start_date)} – ${formatDate(c.end_date)}` : `bis ${formatDate(c.end_date)}`;
  }
  protected coverageTitle(c: CoverageDto): string {
    return c.kind === 'eigene' && c.title ? c.title : COVERAGE_LABEL[c.kind];
  }
  protected planWhen(p: MaintenancePlanDto): string {
    return dueText(p.next_due, p.state);
  }
  protected planMeta(p: MaintenancePlanDto): string {
    const parts = [intervalText(p)];
    if (p.last_done) parts.push(`zuletzt ${formatDate(p.last_done)}`);
    if (p.reminder_days != null) parts.push(p.reminder_days ? `Erinnerung ${p.reminder_days} Tage vorher` : 'Erinnerung am Tag');
    return parts.join(' · ');
  }
  protected recordCost(r: MaintenanceRecordDto): string {
    return r.cost_visible && r.cost != null ? priceText(r.cost, r.currency) : '';
  }
  protected docsFor(ids: number[]): InventoryDocument[] {
    return this.documents().filter((d) => ids.includes(d.id));
  }
  protected sizeText(bytes: number): string {
    return bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1).replace('.', ',')} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
  }
  protected readonly planMenu = (p: MaintenancePlanDto): RowMenuItem[] =>
    p.is_archived
      ? [{ key: 'restore', label: 'Wiederherstellen', icon: 'repeat' }]
      : [
          { key: 'edit', label: 'Bearbeiten', icon: 'edit' },
          { key: 'archive', label: 'Archivieren', icon: 'archive' },
        ];
  protected readonly recordMenu: RowMenuItem[] = [
    { key: 'proof', label: 'Nachweis anhängen', icon: 'upload' },
    { key: 'undo', label: 'Eintrag entfernen', icon: 'trash', danger: true },
  ];
  protected docMenu(d: InventoryDocument): RowMenuItem[] {
    return [
      { key: 'download', label: 'Herunterladen', icon: 'download' },
      ...(isImageType(d.content_type) && this.item()?.cover_id !== d.id ? [{ key: 'cover', label: 'Als Produktbild', icon: 'image' as const }] : []),
      ...(d.can_delete !== false ? [{ key: 'delete', label: 'Löschen', icon: 'trash' as const, danger: true }] : []),
    ];
  }

  // ---------- Gegenstand ----------
  protected setArchived(item: InventoryItem, archived: boolean): void {
    this.api.updateItem(item.id, { archived }).subscribe({
      next: () => this.archived.emit({ item, archived }),
      error: (e: unknown) => this.actionError.set(inventoryErrorText(e)),
    });
  }

  // ---------- Fristen ----------
  protected openCoverage(c: CoverageDto | null): void {
    this.coverageEdit.set(c);
    this.coverageOpen.set(true);
    this.busy.emit(true);
  }
  protected coverageClosed(message?: Feedback): void {
    this.coverageOpen.set(false);
    this.busy.emit(false);
    if (message) this.refresh(message);
  }

  // ---------- Wartung ----------
  protected openPlan(p: MaintenancePlanDto | null): void {
    this.planEdit.set(p);
    this.planOpen.set(true);
    this.busy.emit(true);
  }
  protected planClosed(message?: Feedback): void {
    this.planOpen.set(false);
    this.busy.emit(false);
    if (message) this.refresh(message);
  }
  protected onPlan(p: MaintenancePlanDto, key: string): void {
    if (key === 'edit') return this.openPlan(p);
    const archived = key === 'archive';
    this.api.updatePlan(p.id, { archived, version: p.version }).subscribe({
      next: () => this.refresh(archived ? `„${p.title}“ archiviert` : `„${p.title}“ wiederhergestellt`),
      error: (e: unknown) => this.actionError.set(inventoryErrorText(e)),
    });
  }
  protected openComplete(p: MaintenancePlanDto): void {
    this.completePlan.set(p);
    this.completeOpen.set(true);
    this.busy.emit(true);
  }
  protected completed(result: CompleteResult): void {
    this.completeOpen.set(false);
    this.busy.emit(false);
    this.section.set('wartung');
    this.refresh({ message: `„${result.plan.title}“ erledigt`, actionLabel: 'Rückgängig', action: () => this.undo(result.record) });
  }
  protected completeClosed(): void {
    this.completeOpen.set(false);
    this.busy.emit(false);
  }
  protected onRecord(r: MaintenanceRecordDto, key: string): void {
    if (key === 'proof') return this.pickFile({ doc_type: 'wartung', record_id: r.id });
    if (key === 'undo') this.undo(r);
  }
  private undo(r: MaintenanceRecordDto): void {
    this.api.undoRecord(r.id).subscribe({
      next: () => this.refresh('Eintrag entfernt'),
      error: (e: unknown) => this.actionError.set(inventoryErrorText(e)),
    });
  }

  // ---------- Dokumente ----------
  protected pickFile(meta: DocumentMeta | null = null): void {
    this.pendingMeta = meta;
    this.fileInput()?.nativeElement.click();
  }
  protected uploadPicked(event: Event): void {
    const target = event.target as HTMLInputElement;
    const file = target.files?.[0];
    target.value = '';
    const item = this.item();
    const meta = this.pendingMeta ?? { doc_type: this.uploadType() };
    this.pendingMeta = null;
    if (!file || !item) return;
    // Vorab prüfen spart den Upload – der Server prüft Inhalt und Größe trotzdem selbst
    if (!ACCEPT.includes(file.type)) return this.actionError.set('Nur Fotos (JPG, PNG, WebP) und PDF.');
    if (file.size > MAX_SIZE) return this.actionError.set('Die Datei ist größer als 10 MB.');
    this.actionError.set('');
    this.uploading.set(true);
    this.api.uploadDocument(item.id, file, meta).subscribe({
      next: (doc) => {
        this.uploading.set(false);
        this.refresh(`„${doc.name}“ hinzugefügt`);
      },
      error: (e: unknown) => {
        this.uploading.set(false);
        this.actionError.set(inventoryErrorText(e));
      },
    });
  }
  protected view(d: InventoryDocument): void {
    const item = this.item();
    if (!item) return;
    const target = window.open('', '_blank');
    this.api.documentBlob(item.id, d.id).subscribe({
      next: (blob) => {
        const url = URL.createObjectURL(blob);
        this.urls.push(url);
        if (target) target.location.href = url;
      },
      error: (e: unknown) => {
        target?.close();
        this.actionError.set(inventoryErrorText(e));
      },
    });
  }
  protected onDoc(d: InventoryDocument, key: string): void {
    const item = this.item();
    if (!item) return;
    if (key === 'download') {
      this.api.documentBlob(item.id, d.id).subscribe({
        next: (blob) => {
          const url = URL.createObjectURL(blob);
          this.urls.push(url);
          const link = document.createElement('a');
          link.href = url;
          link.download = d.name;
          link.click();
        },
        error: (e: unknown) => this.actionError.set(inventoryErrorText(e)),
      });
    } else if (key === 'cover') {
      this.api.updateItem(item.id, { cover_id: d.id }).subscribe({ next: () => this.refresh('Produktbild gesetzt'), error: (e: unknown) => this.actionError.set(inventoryErrorText(e)) });
    } else if (key === 'delete') {
      this.api.removeDocument(item.id, d.id).subscribe({ next: () => this.refresh(`„${d.name}“ gelöscht`), error: (e: unknown) => this.actionError.set(inventoryErrorText(e)) });
    }
  }
  protected changeType(d: InventoryDocument, docType: string): void {
    const item = this.item();
    if (!item || docType === d.doc_type) return;
    this.api.updateDocument(item.id, d.id, { doc_type: docType as DocType }).subscribe({
      next: () => this.refresh(),
      error: (e: unknown) => this.actionError.set(inventoryErrorText(e)),
    });
  }
}
