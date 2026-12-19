import { Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { forkJoin } from 'rxjs';
import { AppShell } from '../../../layout/app-shell';
import { AppIcon } from '../../../shared/ui/icons/app-icon';
import { ChecklistTemplate, ReisenApi, TravelDocument, Trip } from '../data/travel-api.service';
import { DocumentEditor, DocumentEditorRequest } from '../shared/document-editor/document-editor';
import { DocumentList } from '../shared/document-list/document-list';
import { DOCUMENT_META, DOCUMENT_ORDER, DocumentStatusFilter, fileSize, filterDocuments, validity } from '../shared/document-logic';
import { TemplateEditor, TemplateEditorRequest } from '../shared/template-editor/template-editor';
import { daysBeforeLabel } from '../shared/checklist-template-logic';
import { AppSelect, SelectOption } from '../../../shared/ui/form/select';
import { DocumentCategory } from '../data/travel-api.service';
import { TravelEditorialTheme } from '../shared/travel-editorial-theme';
import { TravelPageHeader } from '../shared/travel-page-header';
import { MobileAction } from '../../../shared/ui/mobile-action/mobile-action';
import { localDay } from '../shared/travel-logic';

/**
 * Reisen › Dokumente & Checklisten (Reisen V2 Stufe 4, Spezifikation § 4.6): alle eigenen Reisedokumente – zuerst was
 * bald abläuft oder abgelaufen ist, dann reiseunabhängige (Reisepass, Jahrespolice) und je Reise –, der belegte
 * Speicher (250 MB, D32) und die eigenen Vorlagen für Packliste und Reisevorbereitung (umbenennen, löschen).
 */
@Component({
  selector: 'app-documents-page',
  imports: [AppShell, AppIcon, AppSelect, DocumentEditor, DocumentList, TemplateEditor, TravelEditorialTheme, TravelPageHeader, MobileAction],
  templateUrl: './documents-page.html',
  styleUrls: ['../shared/trip-common.scss', './documents-page.scss'],
})
export class DocumentsPage {
  private readonly api = inject(ReisenApi);
  private readonly destroy = inject(DestroyRef);

  readonly documents = signal<TravelDocument[]>([]);
  readonly trips = signal<Trip[]>([]);
  readonly templates = signal<ChecklistTemplate[]>([]);
  readonly usage = signal<{ used: number; quota: number } | null>(null);
  readonly loading = signal(true);
  readonly error = signal('');
  readonly request = signal<DocumentEditorRequest | null>(null);
  readonly templateRequest = signal<TemplateEditorRequest | null>(null);
  readonly templateMessage = signal('');
  // Suche und Filter (docs/travel/TRAVEL_DOCUMENT_MANAGEMENT.md § 5)
  readonly query = signal('');
  readonly categoryFilter = signal<DocumentCategory | ''>('');
  readonly statusFilter = signal<DocumentStatusFilter>('all');
  readonly categoryOptions: SelectOption[] = [{ value: '', label: 'Alle Arten' }, ...DOCUMENT_ORDER.map((c) => ({ value: c, label: DOCUMENT_META[c].label }))];
  readonly statusOptions: { value: DocumentStatusFilter; label: string }[] = [
    { value: 'all', label: 'Alle' },
    { value: 'attention', label: 'Bitte prüfen' },
    { value: 'file', label: 'Mit Datei' },
    { value: 'nofile', label: 'Ohne Datei' },
  ];
  readonly filtering = computed(() => !!this.query().trim() || !!this.categoryFilter() || this.statusFilter() !== 'all');
  readonly visible = computed(() =>
    filterDocuments(this.documents(), { query: this.query(), category: this.categoryFilter(), status: this.statusFilter() }, this.today, (d) => this.tripOf(d)),
  );
  protected readonly daysLabel = daysBeforeLabel;
  readonly today = localDay(new Date());
  protected readonly size = fileSize;

  private tripOf(d: TravelDocument): Trip | null {
    return this.trips().find((t) => t.id === d.trip) ?? null;
  }
  /** Rot oder bernstein: abgelaufen, vor Reiseende, bald */
  readonly attention = computed(() =>
    this.visible().filter((d) => {
      const tone = validity(d, this.today, this.tripOf(d))?.tone;
      return tone === 'red' || tone === 'amber';
    }),
  );
  readonly general = computed(() => this.visible().filter((d) => !d.trip && !this.attention().includes(d)));
  readonly byTrip = computed(() => {
    const groups = new Map<number, { title: string; items: TravelDocument[] }>();
    for (const d of this.visible()) {
      if (!d.trip || this.attention().includes(d)) continue;
      const group = groups.get(d.trip) ?? { title: d.trip_title || this.tripOf(d)?.title || 'Reise', items: [] };
      group.items.push(d);
      groups.set(d.trip, group);
    }
    return [...groups.values()];
  });
  readonly packingTemplates = computed(() => this.templates().filter((t) => t.kind === 'PACKING'));
  readonly taskTemplates = computed(() => this.templates().filter((t) => t.kind === 'TASKS'));
  readonly usagePercent = computed(() => {
    const u = this.usage();
    return u && u.quota ? Math.min(100, Math.round((u.used / u.quota) * 100)) : 0;
  });

  constructor() {
    this.load();
  }

  load(): void {
    this.loading.set(true);
    this.error.set('');
    forkJoin({ documents: this.api.documents(), trips: this.api.trips(), templates: this.api.templates(), usage: this.api.documentUsage() })
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: (r) => {
          this.documents.set(r.documents);
          this.trips.set(r.trips);
          this.templates.set(r.templates);
          this.usage.set(r.usage);
          this.loading.set(false);
        },
        error: () => {
          this.loading.set(false);
          this.error.set('Deine Dokumente konnten nicht geladen werden.');
        },
      });
  }

  saved(doc: TravelDocument): void {
    const trip = this.trips().find((t) => t.id === doc.trip);
    const row = { ...doc, trip_title: trip?.title ?? '' };
    const exists = this.documents().some((d) => d.id === doc.id);
    this.documents.update((list) => (exists ? list.map((d) => (d.id === doc.id ? row : d)) : [...list, row]));
    this.request.set(null);
    this.api.documentUsage().pipe(takeUntilDestroyed(this.destroy)).subscribe({ next: (u) => this.usage.set(u), error: () => undefined });
  }
  removed(id: number): void {
    this.documents.update((list) => list.filter((d) => d.id !== id));
    this.request.set(null);
  }

  setCategoryFilter(value: string): void {
    this.categoryFilter.set(value as DocumentCategory | '');
  }
  resetFilter(): void {
    this.query.set('');
    this.categoryFilter.set('');
    this.statusFilter.set('all');
  }

  templateSaved(t: ChecklistTemplate): void {
    const exists = this.templates().some((x) => x.id === t.id);
    this.templates.update((list) => (exists ? list.map((x) => (x.id === t.id ? t : x)) : [...list, t]));
    this.templateRequest.set(null);
    this.templateMessage.set(`Vorlage „${t.title}“ gespeichert.`);
  }
  templateRemoved(id: number): void {
    const t = this.templates().find((x) => x.id === id);
    this.templates.update((list) => list.filter((x) => x.id !== id));
    this.templateRequest.set(null);
    this.templateMessage.set(`Vorlage „${t?.title ?? ''}“ gelöscht.`);
  }
  duplicate(t: ChecklistTemplate): void {
    this.api
      .duplicateTemplate(t.id)
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: (copy) => {
          this.templates.update((list) => [...list, copy]);
          this.templateMessage.set(`Kopie „${copy.title}“ angelegt.`);
        },
        error: (err: { error?: { detail?: string | string[] } }) => {
          const detail = err?.error?.detail;
          this.templateMessage.set((Array.isArray(detail) ? detail[0] : detail) || 'Die Vorlage konnte nicht dupliziert werden.');
        },
      });
  }
  /** Kurzinfo je Vorlage: Anzahl, bei Vorbereitung der früheste Termin */
  templateInfo(t: ChecklistTemplate): string {
    const count = `${t.items.length} ${t.items.length === 1 ? 'Eintrag' : 'Einträge'}`;
    const days = t.items.map((i) => i.days_before).filter((d): d is number => d !== undefined && d !== null);
    return t.kind === 'TASKS' && days.length ? `${count} · ab ${this.daysLabel(Math.max(...days))}` : count;
  }
  removeTemplate(t: ChecklistTemplate): void {
    this.api
      .removeTemplate(t.id)
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: () => {
          this.templates.update((list) => list.filter((x) => x.id !== t.id));
          this.templateMessage.set(`Vorlage „${t.title}“ gelöscht.`);
        },
        error: () => this.templateMessage.set('Die Vorlage konnte nicht gelöscht werden.'),
      });
  }
}
