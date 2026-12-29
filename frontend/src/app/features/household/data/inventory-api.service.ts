import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { API_BASE_URL } from '../../../core/api.config';
import { Id } from './household-api.service';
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
  MaintenancePlanDto,
  MaintenancePlanInput,
  MaintenanceRecordDto,
} from './inventory.models';
import { once } from '../../../shared/utils/idempotency';

/**
 * Inventar — Gegenstände und Dokumente unter /api/v1/haushalt/ordner/, Fristen und Wartung unter …/inventar/ (Home Phase
 * 07, docs/home/HOME_INVENTORY_MANAGEMENT.md). Dateien kommen nur über den geschützten Endpunkt (Blob), nie per URL.
 * Unter /demo ersetzt DemoInventoryApi diese Klasse (demo.routes.ts).
 */
@Injectable({ providedIn: 'root' })
export class InventoryApi {
  private readonly http = inject(HttpClient);
  private readonly base = `${API_BASE_URL}/haushalt`;

  items(archived = false): Observable<InventoryItem[]> {
    return this.http.get<InventoryItem[]>(`${this.base}/ordner/`, { params: archived ? { archiviert: '1' } : {} });
  }
  item(id: Id): Observable<InventoryItem> {
    return this.http.get<InventoryItem>(`${this.base}/ordner/${id}/`);
  }
  createItem(input: InventoryItemInput, idempotencyKey?: string): Observable<InventoryItem> {
    return this.http.post<InventoryItem>(`${this.base}/ordner/`, input, once(idempotencyKey));
  }
  updateItem(id: Id, input: Partial<InventoryItemInput>): Observable<InventoryItem> {
    return this.http.patch<InventoryItem>(`${this.base}/ordner/${id}/`, input);
  }
  deleteItem(id: Id): Observable<void> {
    return this.http.delete<void>(`${this.base}/ordner/${id}/`);
  }
  overview(): Observable<InventoryOverviewDto> {
    return this.http.get<InventoryOverviewDto>(`${this.base}/inventar/`);
  }

  coverages(entryId: Id): Observable<CoverageDto[]> {
    return this.http.get<CoverageDto[]>(`${this.base}/inventar/fristen/`, { params: { gegenstand: String(entryId) } });
  }
  createCoverage(input: CoverageInput): Observable<CoverageDto> {
    return this.http.post<CoverageDto>(`${this.base}/inventar/fristen/`, input);
  }
  updateCoverage(id: Id, input: CoverageInput): Observable<CoverageDto> {
    return this.http.patch<CoverageDto>(`${this.base}/inventar/fristen/${id}/`, input);
  }
  deleteCoverage(id: Id): Observable<void> {
    return this.http.delete<void>(`${this.base}/inventar/fristen/${id}/`);
  }

  plans(entryId: Id): Observable<MaintenancePlanDto[]> {
    return this.http.get<MaintenancePlanDto[]>(`${this.base}/inventar/wartungen/`, { params: { gegenstand: String(entryId) } });
  }
  createPlan(input: MaintenancePlanInput): Observable<MaintenancePlanDto> {
    return this.http.post<MaintenancePlanDto>(`${this.base}/inventar/wartungen/`, input);
  }
  updatePlan(id: Id, input: Partial<MaintenancePlanInput>): Observable<MaintenancePlanDto> {
    return this.http.patch<MaintenancePlanDto>(`${this.base}/inventar/wartungen/${id}/`, input);
  }
  deletePlan(id: Id): Observable<void> {
    return this.http.delete<void>(`${this.base}/inventar/wartungen/${id}/`);
  }
  complete(planId: Id, input: CompleteInput): Observable<CompleteResult> {
    return this.http.post<CompleteResult>(`${this.base}/inventar/wartungen/${planId}/erledigt/`, input);
  }
  records(entryId: Id): Observable<MaintenanceRecordDto[]> {
    return this.http.get<MaintenanceRecordDto[]>(`${this.base}/inventar/wartungsnachweise/`, { params: { gegenstand: String(entryId) } });
  }
  undoRecord(id: Id): Observable<void> {
    return this.http.delete<void>(`${this.base}/inventar/wartungsnachweise/${id}/`);
  }

  uploadDocument(entryId: Id, file: File, meta: DocumentMeta): Observable<InventoryDocument> {
    const body = new FormData();
    body.append('file', file);
    body.append('doc_type', meta.doc_type);
    if (meta.coverage_id != null) body.append('coverage_id', String(meta.coverage_id));
    if (meta.record_id != null) body.append('record_id', String(meta.record_id));
    return this.http.post<InventoryDocument>(`${this.base}/ordner/${entryId}/anhaenge/`, body);
  }
  updateDocument(entryId: Id, fileId: number, meta: Partial<DocumentMeta>): Observable<InventoryDocument> {
    return this.http.patch<InventoryDocument>(`${this.base}/ordner/${entryId}/anhaenge/${fileId}/`, meta);
  }
  documentBlob(entryId: Id, fileId: number): Observable<Blob> {
    return this.http.get(`${this.base}/ordner/${entryId}/anhaenge/${fileId}/`, { responseType: 'blob' });
  }
  removeDocument(entryId: Id, fileId: number): Observable<void> {
    return this.http.delete<void>(`${this.base}/ordner/${entryId}/anhaenge/${fileId}/`);
  }
}
