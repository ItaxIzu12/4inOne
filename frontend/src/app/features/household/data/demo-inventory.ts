import { Injectable, inject } from '@angular/core';
import { Observable, map, of, switchMap, throwError } from 'rxjs';
import { addDaysIso, addMonthsIso, todayIso } from '../shared/household-logic';
import {
  coverageState,
  maintenanceState,
  nextAfterCompletion,
  parsePrice,
  previewDates,
} from '../shared/inventory-rules';
import { FolderEntryDto, FolderEntryInput, Id } from './household-api.service';
import { HAUSHALT_DATA_PROVIDER } from './household-data-provider';
import {
  CompleteInput,
  CompleteResult,
  CoverageDto,
  CoverageInput,
  DocumentMeta,
  InventoryDocument,
  InventoryItem,
  InventoryItemInput,
  InventoryOverviewDto,
  InventorySummary,
  MaintenancePlanDto,
  MaintenancePlanInput,
  MaintenanceRecordDto,
} from './inventory.models';

const ALLOWED = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];
const MAX_SIZE = 10 * 1024 * 1024;
const MAX_DOCUMENTS = 30;

type StoredPlan = Omit<MaintenancePlanDto, 'state' | 'preview' | 'entry_name'> & { archived_at: string | null };
type StoredCoverage = Omit<CoverageDto, 'state' | 'days_left' | 'document_ids'>;
type StoredRecord = Omit<MaintenanceRecordDto, 'document_ids'> & { request_id: string; previous_next_due: string | null; previous_last_done: string | null };

function demoError(field: string, message: string): Observable<never> {
  return throwError(() => ({ status: 400, error: { [field]: [message] }, message }));
}

/**
 * Inventar der Demo (Home Phase 07): die Gegenstände sind die Geräte von DemoHaushaltDataProvider – Kaufdaten, Typ und
 * Archiv liegen dort mit im Eintrag, damit Heute, Übersicht und Räume dieselben Geräte zeigen. Fristen, Wartungspläne,
 * Historie und Dokumente hält diese Klasse; nach jeder Änderung schreibt sie wie der Server die Spiegelfelder
 * (nächste Wartung, letzte Wartung, Garantieende) zurück. Dateien nur in diesem Browser-Tab.
 */
@Injectable()
export class DemoInventoryApi {
  private readonly provider = inject(HAUSHALT_DATA_PROVIDER);
  private seq = 1;
  private plansStore: StoredPlan[] = [];
  private coveragesStore: StoredCoverage[] = [];
  private recordsStore: StoredRecord[] = [];
  private docs = new Map<Id, InventoryDocument[]>();
  private blobs = new Map<number, Blob>();
  private nextFile = 1;
  private seeded = false;

  private seed(): void {
    if (this.seeded) return;
    this.seeded = true;
    const at = (id: string) => `demo-folder-${id}`;
    const meta: Record<string, Partial<InventoryItem>> = {
      '2': { item_type: 'haushaltsgeraet', condition: 'gut', retailer: 'Beispiel Haustechnik' },
      '3': { item_type: 'haushaltsgeraet', condition: 'gut', purchase_price: '649.00', purchase_currency: 'EUR', retailer: 'Beispiel Elektromarkt' },
      '4': { item_type: 'haushaltsgeraet', condition: 'neu', purchase_price: '1199.00', purchase_currency: 'EUR', retailer: 'Beispiel Elektromarkt' },
      '5': { item_type: 'haushaltsgeraet', condition: 'defekt', purchase_price: '529.00', purchase_currency: 'EUR' },
      '6': { item_type: 'haushaltsgeraet', condition: 'gut', purchase_price: '699.00', purchase_currency: 'EUR', retailer: 'Online-Shop' },
      '7': { item_type: 'haushaltsgeraet', condition: 'gut', purchase_price: '589.00', purchase_currency: 'EUR' },
      '8': { item_type: 'haushaltsgeraet', condition: 'gebraucht', purchase_price: '349.00', purchase_currency: 'EUR' },
      '14': { item_type: 'haushaltsgeraet', condition: 'defekt', archived_at: addDaysIso(-40), is_archived: true },
    };
    const plan = (entry: string, title: string, mode: StoredPlan['mode'], months: number | null, next: string | null, last: string | null, reminder: number | null, notes = '') =>
      this.plansStore.push({ id: `demo-plan-${this.seq++}`, entry_id: at(entry), title, mode, interval_days: null, interval_months: months, start_date: mode === 'kalender' ? next : null,
        next_due: next, last_done: last, reminder_days: reminder, notes, is_archived: false, archived_at: null, version: 1 });
    plan('2', 'Heizungswartung', 'erledigung', 12, addDaysIso(21), addDaysIso(21 - 365), 14, 'Termin mit Beispiel GmbH vereinbaren.');
    plan('3', 'Dichtung und Trommel pflegen', 'erledigung', 12, addMonthsIso(todayIso(), 5), addMonthsIso(todayIso(), -7), null);
    plan('3', 'Entkalken', 'kalender', 6, addMonthsIso(todayIso(), 8), null, 7);
    plan('4', 'Wasserfilter tauschen', 'erledigung', 12, addMonthsIso(todayIso(), 6), null, 7);
    plan('5', 'Sieb und Filter reinigen', 'erledigung', 6, addDaysIso(12), addDaysIso(12 - 182), 3);
    plan('6', 'Filter auswaschen', 'erledigung', 6, addMonthsIso(todayIso(), 4), addMonthsIso(todayIso(), -2), null);
    plan('8', 'Entkalken', 'erledigung', 3, addDaysIso(48), addDaysIso(48 - 91), 3);
    const cover = (entry: string, kind: StoredCoverage['kind'], end: string, start: string | null, provider: string, terms = '', title = '') =>
      this.coveragesStore.push({ id: `demo-coverage-${this.seq++}`, entry_id: at(entry), kind, title, provider, start_date: start, end_date: end, terms });
    cover('3', 'garantie', addMonthsIso(todayIso(), 10), addMonthsIso(todayIso(), -14), 'Bosch', 'Nur mit Registrierung beim Hersteller und Kaufbeleg.');
    cover('3', 'gewaehrleistung', addMonthsIso(todayIso(), 10), addMonthsIso(todayIso(), -14), 'Beispiel Elektromarkt');
    cover('4', 'garantie', addMonthsIso(todayIso(), 16), addMonthsIso(todayIso(), -8), 'Samsung', '10 Jahre auf den Kompressor laut Garantiekarte.');
    cover('6', 'garantie', addMonthsIso(todayIso(), 13), addMonthsIso(todayIso(), -11), 'Dyson');
    cover('7', 'garantie', addMonthsIso(todayIso(), 14), addMonthsIso(todayIso(), -10), 'AEG');
    cover('8', 'garantie', addDaysIso(55), addMonthsIso(todayIso(), -22), "De'Longhi");
    cover('8', 'eigene', addDaysIso(-200), addMonthsIso(todayIso(), -22), 'Online-Shop', '', 'Rückgabe');
    cover('14', 'garantie', '2016-03-01', '2014-03-01', 'Miele');
    const heating = this.recordsStore.length;
    this.recordsStore.push({
      id: `demo-record-${this.seq++}`, uid: 'demo-uid-1', entry_id: at('2'), plan_id: this.plansStore[0].id, plan_title: 'Heizungswartung',
      done_on: addDaysIso(21 - 365), due_date: addDaysIso(21 - 365 - 6), cost: '129.00', cost_visible: true, currency: 'EUR', performed_by: 'Beispiel GmbH',
      note: 'Brenner gereinigt, Druck geprüft.', created_by_name: 'Sophie', created_at: new Date().toISOString(), request_id: 'seed-1',
      previous_next_due: addDaysIso(21 - 365 - 6), previous_last_done: null,
    });
    this.addDoc(at('2'), 'Wartungsprotokoll.pdf', 'wartung', null, this.recordsStore[heating].id);
    this.addDoc(at('3'), 'Rechnung Waschmaschine.pdf', 'rechnung', null, null);
    this.addDoc(at('3'), 'Garantiekarte Bosch.pdf', 'garantie', this.coveragesStore[0].id, null);
    this.addDoc(at('3'), 'Bedienungsanleitung.pdf', 'anleitung', null, null);
    this.addDoc(at('4'), 'Kaufbeleg Kühlschrank.pdf', 'kaufbeleg', null, null);
    this.provider.getFolder().subscribe((entries) => {
      for (const entry of entries.filter((e) => e.kind === 'geraet')) {
        const key = String(entry.id).replace('demo-folder-', '');
        this.store(entry.id, { item_type: 'haushaltsgeraet', purchase_currency: '', retailer: '', condition: '', purchase_price: null, is_archived: false, archived_at: null, ...meta[key] })
          .pipe(switchMap(() => this.sync(entry.id)))
          .subscribe();
      }
    });
  }

  private addDoc(entryId: Id, name: string, docType: InventoryDocument['doc_type'], coverageId: Id | null, recordId: Id | null): void {
    const blob = new Blob([`%PDF-1.4\n% Beispieldokument der Demo: ${name}\n`], { type: 'application/pdf' });
    const doc: InventoryDocument = { id: this.nextFile++, name, content_type: 'application/pdf', size: blob.size, can_delete: true, doc_type: docType,
      coverage_id: coverageId, record_id: recordId, created_at: new Date().toISOString() };
    this.blobs.set(doc.id, blob);
    this.docs.set(entryId, [...(this.docs.get(entryId) ?? []), doc]);
  }

  /** Eintrag im Geräte-Speicher der Demo mit geänderten Feldern zurückschreiben. */
  private store(id: Id, changes: Partial<InventoryItem> & Partial<FolderEntryInput>): Observable<FolderEntryDto> {
    return this.provider.getFolderEntry(id).pipe(switchMap((current) => this.provider.updateFolderEntry(id, { ...current, ...changes } as unknown as FolderEntryInput)));
  }

  private stored(entry: FolderEntryDto): InventoryItem {
    return entry as InventoryItem;
  }

  /** Wie inventory.sync_mirrors: früheste Wartung, letzte Wartung, späteste Herstellergarantie – archiviert: keine Fristen. */
  private sync(entryId: Id): Observable<FolderEntryDto> {
    return this.provider.getFolderEntry(entryId).pipe(
      switchMap((entry) => {
        const archived = (entry as InventoryItem).is_archived;
        const plans = this.plansStore.filter((p) => p.entry_id === entryId && !p.archived_at);
        const due = plans.map((p) => p.next_due).filter((d): d is string => !!d).sort()[0] ?? null;
        const last = plans.map((p) => p.last_done).filter((d): d is string => !!d).sort().pop() ?? null;
        const warranty = this.coveragesStore.filter((c) => c.entry_id === entryId && c.kind === 'garantie').map((c) => c.end_date).sort().pop() ?? null;
        return this.provider.updateFolderEntry(entryId, {
          ...entry,
          maintenance_interval_months: null,
          maintenance_due_date: archived ? null : due,
          last_maintenance: last,
          warranty_end_date: archived ? null : warranty,
        } as unknown as FolderEntryInput);
      }),
    );
  }

  private summary(item: FolderEntryDto): InventorySummary {
    const plans = this.plansStore.filter((p) => p.entry_id === item.id && !p.archived_at && p.next_due).sort((a, b) => (a.next_due! < b.next_due! ? -1 : 1));
    const covs = this.coveragesStore.filter((c) => c.entry_id === item.id).sort((a, b) => (a.end_date < b.end_date ? -1 : 1));
    const running = covs.filter((c) => c.end_date >= todayIso());
    const first = plans[0];
    const latest = covs[covs.length - 1];
    return {
      next_maintenance: first ? { id: first.id, title: first.title, date: first.next_due!, state: maintenanceState(first.next_due, first.last_done) } : null,
      maintenance_count: plans.length,
      coverage: running[0]
        ? { kind: running[0].kind, end_date: running[0].end_date, state: coverageState(running[0].start_date, running[0].end_date) }
        : latest ? { kind: latest.kind, end_date: latest.end_date, state: 'abgelaufen' } : null,
      coverage_count: covs.length,
      document_count: (this.docs.get(item.id) ?? []).length,
    };
  }

  private planDto(p: StoredPlan): MaintenancePlanDto {
    return { ...p, entry_name: '', state: maintenanceState(p.next_due, p.last_done), preview: previewDates(p), is_archived: !!p.archived_at };
  }

  private coverageDto(c: StoredCoverage): CoverageDto {
    const days = Math.round((Date.parse(c.end_date) - Date.parse(todayIso())) / 86_400_000);
    return { ...c, state: coverageState(c.start_date, c.end_date), days_left: days, document_ids: [...this.docs.values()].flat().filter((d) => d.coverage_id === c.id).map((d) => d.id) };
  }

  private recordDto(r: StoredRecord): MaintenanceRecordDto {
    return { ...r, document_ids: [...this.docs.values()].flat().filter((d) => d.record_id === r.id).map((d) => d.id) };
  }

  // ---------- Gegenstände

  items(archived = false): Observable<InventoryItem[]> {
    this.seed();
    return this.provider.getFolder().pipe(
      map((entries) => entries.filter((e) => e.kind === 'geraet').map((e) => this.build(e)).filter((i) => archived || !i.is_archived)),
    );
  }
  item(id: Id): Observable<InventoryItem> {
    this.seed();
    return this.provider.getFolderEntry(id).pipe(map((e) => this.build(e)));
  }
  private build(entry: FolderEntryDto): InventoryItem {
    const base = this.stored(entry);
    return {
      ...base,
      item_type: base.item_type ?? 'haushaltsgeraet',
      purchase_price: base.purchase_price ?? null,
      purchase_currency: base.purchase_currency ?? '',
      retailer: base.retailer ?? '',
      condition: base.condition ?? '',
      is_archived: !!base.is_archived,
      archived_at: base.archived_at ?? null,
      cover_id: base.cover_id ?? null,
      cost_visible: true,
      inventory: this.summary(entry),
      attachments: this.docs.get(entry.id) ?? [],
      deadlines: base.is_archived ? [] : base.deadlines,
    };
  }

  private validateItem(input: Partial<InventoryItemInput>): Observable<never> | null {
    if (input.purchase_price != null && parsePrice(String(input.purchase_price)) === undefined) return demoError('purchase_price', 'Bitte einen Betrag ab 0 mit höchstens zwei Nachkommastellen angeben.');
    if (input.purchase_date && input.purchase_date > todayIso()) return demoError('purchase_date', 'Das Kaufdatum darf nicht in der Zukunft liegen.');
    return null;
  }

  createItem(input: InventoryItemInput): Observable<InventoryItem> {
    this.seed();
    const invalid = this.validateItem(input);
    if (invalid) return invalid;
    const full = { status: 'ACTIVE', notes: '', provider: '', category: '', model: '', room: '', billing_cycle: 'MONTHLY', start_date: null, end_date: null,
      notice_period_days: null, auto_renewal: false, contract_number: '', purchase_date: null, warranty_end_date: null, maintenance_interval_months: null,
      maintenance_due_date: null, last_maintenance: null, item_type: 'haushaltsgeraet', condition: '', retailer: '', purchase_price: null, is_archived: false,
      archived_at: null, ...input, purchase_currency: input.purchase_price ? (input.purchase_currency || 'EUR') : (input.purchase_currency ?? '') };
    return this.provider.createFolderEntry(full as unknown as FolderEntryInput).pipe(map((e) => this.build(e)));
  }
  updateItem(id: Id, input: Partial<InventoryItemInput>): Observable<InventoryItem> {
    this.seed();
    const invalid = this.validateItem(input);
    if (invalid) return invalid;
    const changes: Partial<InventoryItem> = { ...(input as Partial<InventoryItem>) };
    if (input.archived !== undefined) {
      changes.is_archived = input.archived;
      changes.archived_at = input.archived ? new Date().toISOString() : null;
      delete (changes as { archived?: boolean }).archived;
    }
    if (input.purchase_price && !input.purchase_currency) changes.purchase_currency = 'EUR';
    return this.store(id, changes).pipe(switchMap(() => this.sync(id)), map((e) => this.build(e)));
  }
  deleteItem(id: Id): Observable<void> {
    for (const doc of this.docs.get(id) ?? []) this.blobs.delete(doc.id);
    this.docs.delete(id);
    this.plansStore = this.plansStore.filter((p) => p.entry_id !== id);
    this.coveragesStore = this.coveragesStore.filter((c) => c.entry_id !== id);
    this.recordsStore = this.recordsStore.filter((r) => r.entry_id !== id);
    return this.provider.deleteFolderEntry(id);
  }
  overview(): Observable<InventoryOverviewDto> {
    return this.items().pipe(
      map((items) => {
        const active = new Map(items.filter((i) => i.status !== 'RETIRED').map((i) => [String(i.id), i.name]));
        const limit = addDaysIso(30);
        return {
          maintenance: this.plansStore
            .filter((p) => active.has(String(p.entry_id)) && !p.archived_at && p.next_due && p.next_due <= limit)
            .sort((a, b) => (a.next_due! < b.next_due! ? -1 : 1))
            .map((p) => ({ id: p.id, entry_id: p.entry_id, entry_name: active.get(String(p.entry_id))!, title: p.title, next_due: p.next_due!, state: maintenanceState(p.next_due, p.last_done) })),
          coverages: this.coveragesStore
            .filter((c) => active.has(String(c.entry_id)) && c.end_date >= todayIso() && c.end_date <= addDaysIso(60))
            .map((c) => ({ id: c.id, entry_id: c.entry_id, entry_name: active.get(String(c.entry_id))!, kind: c.kind, title: c.title, end_date: c.end_date, days_left: this.coverageDto(c).days_left })),
          today: todayIso(),
        };
      }),
    );
  }

  // ---------- Fristen

  coverages(entryId: Id): Observable<CoverageDto[]> {
    this.seed();
    return of(this.coveragesStore.filter((c) => c.entry_id === entryId).sort((a, b) => (a.end_date < b.end_date ? -1 : 1)).map((c) => this.coverageDto(c)));
  }
  private checkCoverage(input: CoverageInput): Observable<never> | null {
    if (!input.end_date) return demoError('end_date', 'Bitte das Enddatum angeben.');
    if (input.start_date && input.end_date < input.start_date) return demoError('end_date', 'Das Ende darf nicht vor dem Beginn liegen.');
    if (input.kind === 'eigene' && !input.title.trim()) return demoError('title', 'Bitte der Frist einen Namen geben.');
    return null;
  }
  createCoverage(input: CoverageInput): Observable<CoverageDto> {
    const invalid = this.checkCoverage(input);
    if (invalid) return invalid;
    const stored: StoredCoverage = { id: `demo-coverage-${this.seq++}`, entry_id: input.entry_id!, kind: input.kind, title: input.title.trim(), provider: input.provider.trim(),
      start_date: input.start_date, end_date: input.end_date, terms: input.terms.trim() };
    this.coveragesStore.push(stored);
    return this.sync(stored.entry_id).pipe(map(() => this.coverageDto(stored)));
  }
  updateCoverage(id: Id, input: CoverageInput): Observable<CoverageDto> {
    const found = this.coveragesStore.find((c) => c.id === id);
    if (!found) return throwError(() => ({ status: 404 }));
    const invalid = this.checkCoverage(input);
    if (invalid) return invalid;
    Object.assign(found, { kind: input.kind, title: input.title.trim(), provider: input.provider.trim(), start_date: input.start_date, end_date: input.end_date, terms: input.terms.trim() });
    return this.sync(found.entry_id).pipe(map(() => this.coverageDto(found)));
  }
  deleteCoverage(id: Id): Observable<void> {
    const found = this.coveragesStore.find((c) => c.id === id);
    if (!found) return of(undefined);
    this.coveragesStore = this.coveragesStore.filter((c) => c.id !== id);
    for (const doc of this.docs.get(found.entry_id) ?? []) if (doc.coverage_id === id) doc.coverage_id = null;
    return this.sync(found.entry_id).pipe(map(() => undefined));
  }

  // ---------- Wartung

  plans(entryId: Id): Observable<MaintenancePlanDto[]> {
    this.seed();
    return of(this.plansStore.filter((p) => p.entry_id === entryId).sort((a, b) => (a.next_due ?? '9') < (b.next_due ?? '9') ? -1 : 1).map((p) => this.planDto(p)));
  }
  private planFields(input: Partial<MaintenancePlanInput>, current: StoredPlan | null): Partial<StoredPlan> | Observable<never> {
    const mode = input.mode ?? current?.mode ?? 'erledigung';
    const days = mode === 'einmalig' ? null : (input.interval_days !== undefined ? input.interval_days : current?.interval_days ?? null);
    const months = mode === 'einmalig' ? null : (input.interval_months !== undefined ? input.interval_months : current?.interval_months ?? null);
    if (mode !== 'einmalig' && !!days === !!months) return demoError('interval', 'Bitte genau ein Intervall angeben (Tage oder Monate).');
    if (input.title !== undefined && !input.title.trim()) return demoError('title', 'Bitte der Wartung einen Namen geben.');
    if (input.last_done && input.last_done > todayIso()) return demoError('last_done', 'Die letzte Wartung darf nicht in der Zukunft liegen.');
    let next = input.next_due !== undefined ? input.next_due : current?.next_due ?? null;
    if (!next && mode !== 'einmalig') next = nextAfterCompletion({ mode: 'erledigung', interval_days: days, interval_months: months, start_date: null, next_due: null }, input.last_done ?? current?.last_done ?? todayIso());
    if (!next && mode === 'einmalig' && !current) return demoError('next_due', 'Bitte den Termin der Wartung angeben.');
    return {
      ...(input.title !== undefined ? { title: input.title.trim() } : {}),
      ...(input.notes !== undefined ? { notes: input.notes.trim() } : {}),
      ...(input.reminder_days !== undefined ? { reminder_days: input.reminder_days } : {}),
      ...(input.last_done !== undefined ? { last_done: input.last_done } : {}),
      ...(input.archived !== undefined ? { archived_at: input.archived ? new Date().toISOString() : null } : {}),
      mode, interval_days: days, interval_months: months, next_due: next, start_date: mode === 'kalender' ? next : null,
    };
  }
  createPlan(input: MaintenancePlanInput): Observable<MaintenancePlanDto> {
    const fields = this.planFields(input, null);
    if (fields instanceof Observable) return fields;
    const stored = { id: `demo-plan-${this.seq++}`, entry_id: input.entry_id!, title: '', notes: '', reminder_days: null, last_done: null, archived_at: null, is_archived: false, version: 1, ...fields } as StoredPlan;
    this.plansStore.push(stored);
    return this.sync(stored.entry_id).pipe(map(() => this.planDto(stored)));
  }
  updatePlan(id: Id, input: Partial<MaintenancePlanInput>): Observable<MaintenancePlanDto> {
    const found = this.plansStore.find((p) => p.id === id);
    if (!found) return throwError(() => ({ status: 404 }));
    if (input.version !== undefined && input.version !== found.version) {
      return throwError(() => ({ status: 409, error: { detail: 'Inzwischen hat jemand diese Wartung geändert. Prüfe den neuen Stand.', current: this.planDto(found) } }));
    }
    const fields = this.planFields(input, found);
    if (fields instanceof Observable) return fields;
    Object.assign(found, fields, { version: found.version + 1 });
    return this.sync(found.entry_id).pipe(map(() => this.planDto(found)));
  }
  deletePlan(id: Id): Observable<void> {
    const found = this.plansStore.find((p) => p.id === id);
    if (!found) return of(undefined);
    if (this.recordsStore.some((r) => r.plan_id === id)) {
      return throwError(() => ({ status: 409, error: { detail: 'Diese Wartung hat schon eine Historie. Archiviere sie stattdessen.' } }));
    }
    this.plansStore = this.plansStore.filter((p) => p.id !== id);
    return this.sync(found.entry_id).pipe(map(() => undefined));
  }
  complete(planId: Id, input: CompleteInput): Observable<CompleteResult> {
    const plan = this.plansStore.find((p) => p.id === planId);
    if (!plan) return throwError(() => ({ status: 404 }));
    const known = this.recordsStore.find((r) => r.request_id === input.request_id);
    if (known) return of({ record: this.recordDto(known), plan: this.planDto(plan), replayed: true });
    if (input.done_on > todayIso()) return demoError('done_on', 'Das Datum darf nicht in der Zukunft liegen.');
    if (input.cost != null && parsePrice(input.cost) === undefined) return demoError('cost', 'Bitte einen Betrag ab 0 mit höchstens zwei Nachkommastellen angeben.');
    const record: StoredRecord = {
      id: `demo-record-${this.seq++}`, uid: `demo-uid-${this.seq}`, entry_id: plan.entry_id, plan_id: plan.id, plan_title: plan.title, done_on: input.done_on,
      due_date: plan.next_due, cost: input.cost != null ? parsePrice(input.cost)! : null, cost_visible: true, currency: input.cost != null ? input.currency || 'EUR' : '',
      performed_by: input.performed_by.trim(), note: input.note.trim(), created_by_name: 'Sophie', created_at: new Date().toISOString(), request_id: input.request_id,
      previous_next_due: plan.next_due, previous_last_done: plan.last_done,
    };
    this.recordsStore.unshift(record);
    plan.last_done = plan.last_done && plan.last_done > input.done_on ? plan.last_done : input.done_on;
    plan.next_due = nextAfterCompletion(plan, input.done_on);
    plan.version += 1;
    return this.sync(plan.entry_id).pipe(map(() => ({ record: this.recordDto(record), plan: this.planDto(plan), replayed: false })));
  }
  records(entryId: Id): Observable<MaintenanceRecordDto[]> {
    this.seed();
    return of(this.recordsStore.filter((r) => r.entry_id === entryId).sort((a, b) => (a.done_on < b.done_on ? 1 : -1)).map((r) => this.recordDto(r)));
  }
  undoRecord(id: Id): Observable<void> {
    const record = this.recordsStore.find((r) => r.id === id);
    if (!record) return of(undefined);
    const latest = this.recordsStore.find((r) => r.plan_id === record.plan_id);
    this.recordsStore = this.recordsStore.filter((r) => r.id !== id);
    const plan = this.plansStore.find((p) => p.id === record.plan_id);
    if (plan && latest?.id === id) {
      plan.next_due = record.previous_next_due;
      plan.last_done = record.previous_last_done;
      plan.version += 1;
    }
    for (const doc of this.docs.get(record.entry_id) ?? []) if (doc.record_id === id) doc.record_id = null;
    return this.sync(record.entry_id).pipe(map(() => undefined));
  }

  // ---------- Dokumente

  uploadDocument(entryId: Id, file: File, meta: DocumentMeta): Observable<InventoryDocument> {
    this.seed();
    if (!ALLOWED.includes(file.type)) return demoError('file', 'Nur Fotos (JPG, PNG, WebP) und PDF.');
    if (file.size > MAX_SIZE) return demoError('file', 'Die Datei ist größer als 10 MB.');
    const list = this.docs.get(entryId) ?? [];
    if (list.length >= MAX_DOCUMENTS) return demoError('file', `An einen Eintrag passen höchstens ${MAX_DOCUMENTS} Dateien.`);
    const doc: InventoryDocument = { id: this.nextFile++, name: file.name.replace(/[/\\]/g, '_').slice(0, 160), content_type: file.type, size: file.size, can_delete: true,
      doc_type: meta.doc_type, coverage_id: meta.coverage_id ?? null, record_id: meta.record_id ?? null, created_at: new Date().toISOString() };
    this.blobs.set(doc.id, file);
    this.docs.set(entryId, [...list, doc]);
    if (doc.doc_type === 'bild' && file.type.startsWith('image/')) {
      return this.provider.getFolderEntry(entryId).pipe(
        switchMap((e) => ((e as InventoryItem).cover_id ? of(doc) : this.store(entryId, { cover_id: doc.id }).pipe(map(() => doc)))),
      );
    }
    return of(doc);
  }
  updateDocument(entryId: Id, fileId: number, meta: Partial<DocumentMeta>): Observable<InventoryDocument> {
    const doc = (this.docs.get(entryId) ?? []).find((d) => d.id === fileId);
    if (!doc) return throwError(() => ({ status: 404 }));
    if (meta.doc_type !== undefined) doc.doc_type = meta.doc_type;
    if (meta.coverage_id !== undefined) doc.coverage_id = meta.coverage_id;
    if (meta.record_id !== undefined) doc.record_id = meta.record_id;
    if (meta.name !== undefined && meta.name.trim()) doc.name = meta.name.trim().replace(/[/\\]/g, '_').slice(0, 160);
    return of({ ...doc });
  }
  documentBlob(_entryId: Id, fileId: number): Observable<Blob> {
    const blob = this.blobs.get(fileId);
    return blob ? of(blob) : throwError(() => new Error('Datei nicht gefunden.'));
  }
  removeDocument(entryId: Id, fileId: number): Observable<void> {
    this.blobs.delete(fileId);
    this.docs.set(entryId, (this.docs.get(entryId) ?? []).filter((d) => d.id !== fileId));
    return this.provider.getFolderEntry(entryId).pipe(
      switchMap((e) => ((e as InventoryItem).cover_id === fileId ? this.store(entryId, { cover_id: null }) : of(e))),
      map(() => undefined),
    );
  }
}
