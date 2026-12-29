import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { API_BASE_URL } from '../../../core/api.config';
import { Id } from './household-api.service';
import {
  AddStockInput,
  BatchInput,
  CorrectStockInput,
  MoveStockInput,
  PantryOverviewDto,
  PantryProductDto,
  ProductInput,
  StockOperationDto,
  StockResult,
  TakeStockInput,
} from './pantry.models';
import { once } from '../../../shared/utils/idempotency';

/**
 * Vorräte — /api/v1/haushalt/vorraete/ (Home Phase 06, docs/home/HOME_PANTRY_MANAGEMENT.md). Unter /demo ersetzt
 * DemoPantryApi diese Klasse (demo.routes.ts), wie bei den Stammdaten.
 */
@Injectable({ providedIn: 'root' })
export class PantryApi {
  private readonly http = inject(HttpClient);
  private readonly base = `${API_BASE_URL}/haushalt/vorraete`;

  overview(archived = false): Observable<PantryOverviewDto> {
    return this.http.get<PantryOverviewDto>(`${this.base}/`, { params: archived ? { archiviert: '1' } : {} });
  }
  product(id: Id): Observable<PantryProductDto> {
    return this.http.get<PantryProductDto>(`${this.base}/produkte/${id}/`);
  }
  createProduct(input: ProductInput, idempotencyKey?: string): Observable<PantryProductDto> {
    return this.http.post<PantryProductDto>(`${this.base}/produkte/`, input, once(idempotencyKey));
  }
  updateProduct(id: Id, input: ProductInput): Observable<PantryProductDto> {
    return this.http.patch<PantryProductDto>(`${this.base}/produkte/${id}/`, input);
  }
  deleteProduct(id: Id): Observable<void> {
    return this.http.delete<void>(`${this.base}/produkte/${id}/`);
  }
  addStock(productId: Id, input: AddStockInput): Observable<StockResult> {
    return this.http.post<StockResult>(`${this.base}/produkte/${productId}/zugang/`, input);
  }
  takeStock(productId: Id, input: TakeStockInput): Observable<StockResult> {
    return this.http.post<StockResult>(`${this.base}/produkte/${productId}/entnehmen/`, input);
  }
  history(productId: Id | null = null): Observable<StockOperationDto[]> {
    return this.http.get<StockOperationDto[]>(`${this.base}/vorgaenge/`, { params: productId == null ? {} : { produkt: String(productId) } });
  }
  updateBatch(batchId: Id, input: BatchInput): Observable<PantryProductDto> {
    return this.http.patch<PantryProductDto>(`${this.base}/chargen/${batchId}/`, input);
  }
  correctStock(batchId: Id, input: CorrectStockInput): Observable<StockResult> {
    return this.http.post<StockResult>(`${this.base}/chargen/${batchId}/korrigieren/`, input);
  }
  moveStock(batchId: Id, input: MoveStockInput): Observable<StockResult> {
    return this.http.post<StockResult>(`${this.base}/chargen/${batchId}/umlagern/`, input);
  }
  reverse(operationId: Id, requestId: string): Observable<StockResult> {
    return this.http.post<StockResult>(`${this.base}/vorgaenge/${operationId}/zuruecknehmen/`, { request_id: requestId });
  }
}
