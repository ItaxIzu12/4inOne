import { AttachmentItem } from '../../../shared/features/attachments/attachment-field';
import { InjectionToken } from '@angular/core';
import { Observable } from 'rxjs';
import {
  ApplyTemplateResult,
  CompletePurchaseInput,
  CompleteShoppingResult,
  NewItemInput,
  ShoppingTemplateDto,
  ShoppingTemplateItemDto,
  ShoppingTripDto,
  HaushaltOverviewDto,
  FolderEntryDto,
  FolderEntryInput,
  Id,
  MemberLoadDto,
  SectionKey,
  ShoppingItemDto,
  ShoppingItemPatch,
  ShoppingOverviewDto,
  ShoppingListDto,
  ShoppingListInput,
  RoutineStatsDto,
  TaskDto,
  TaskInput,
  TaskWeekStatsDto,
  TaskHistoryEntryDto,
  TaskListStatus,
} from './household-api.service';

/**
 * Dasselbe Muster wie FinanzenDataProvider (finance-data-provider.ts): die
 * Haushalt-Komponenten kennen nur dieses Interface, welche Implementierung
 * greift, entscheidet die Route (app.routes.ts) — öffentliche Demo mit
 * In-Memory-Daten auf /haushalt, echte API auf /app/haushalt.
 */
export interface HaushaltDataProvider {
  // listId null = Standardliste des Haushalts (Übersicht, Dashboard).
  getShopping(listId?: Id | null): Observable<ShoppingOverviewDto>;
  getShoppingLists(archived?: boolean): Observable<ShoppingListDto[]>;
  createShoppingList(input: ShoppingListInput, idempotencyKey?: string): Observable<ShoppingListDto>;
  updateShoppingList(id: Id, input: Partial<ShoppingListInput>): Observable<ShoppingListDto>;
  deleteShoppingList(id: Id): Observable<void>;
  addItem(name: string, quantity: string, section: SectionKey | null, listId?: Id | null, notes?: string): Observable<ShoppingItemDto>;
  updateItem(id: Id, patch: ShoppingItemPatch): Observable<ShoppingItemDto>;
  deleteItem(id: Id): Observable<void>;
  // amount null = Einkauf ohne Ausgabe abschließen.
  completeShopping(amount: number | null, listId?: Id | null): Observable<CompleteShoppingResult>;
  // Home Phase 05 (docs/home/HOME_SHOPPING_LISTS.md, HOME_SHOPPING_WORKFLOW.md)
  createItem(input: NewItemInput): Observable<ShoppingItemDto>;
  duplicateShoppingList(id: Id): Observable<ShoppingListDto>;
  /** Ausdrücklicher Einkaufsabschluss; gleiche request_id → derselbe Einkauf (replayed). */
  completePurchase(input: CompletePurchaseInput): Observable<CompleteShoppingResult>;
  getTemplates(): Observable<ShoppingTemplateDto[]>;
  createTemplate(name: string, items: ShoppingTemplateItemDto[]): Observable<ShoppingTemplateDto>;
  updateTemplate(id: Id, patch: { name?: string; items?: ShoppingTemplateItemDto[] }): Observable<ShoppingTemplateDto>;
  deleteTemplate(id: Id): Observable<void>;
  templateFromList(listId: Id, name: string): Observable<ShoppingTemplateDto>;
  applyTemplate(id: Id, listId: Id): Observable<ApplyTemplateResult>;
  getPurchases(listId?: Id | null): Observable<ShoppingTripDto[]>;

  getOverview(): Observable<HaushaltOverviewDto>;
  getTasks(status?: TaskListStatus): Observable<TaskDto[]>;
  getTaskLoad(): Observable<MemberLoadDto[]>;
  getTaskWeek(): Observable<TaskWeekStatsDto>;
  getRoutineStats(): Observable<RoutineStatsDto>;
  setTaskPaused(id: Id, paused: boolean): Observable<TaskDto>;
  createTask(input: TaskInput, idempotencyKey?: string): Observable<TaskDto>;
  updateTask(id: Id, input: TaskInput): Observable<TaskDto>;
  deleteTask(id: Id): Observable<void>;
  completeTask(id: Id, dueDate?: string | null): Observable<TaskDto>;
  reopenTask(id: Id): Observable<TaskDto>;
  // Home Phase 04 (docs/home/HOME_TASKS_AND_ROUTINES.md)
  /** Ein Vorkommen einer Routine auslassen; `dueDate` = der Termin, der übersprungen wird (Idempotenz). */
  skipTask(id: Id, dueDate?: string | null): Observable<TaskDto>;
  /** Nur dieses Vorkommen auf einen anderen Tag legen (Kalender-Rhythmus bleibt). */
  postponeTask(id: Id, dueDate: string): Observable<TaskDto>;
  /** Letztes Erledigen/Überspringen zurücknehmen; `entryId` = der gemeinte Eintrag (sonst 409). */
  undoTask(id: Id, entryId?: Id | null): Observable<TaskDto>;
  getTaskHistory(id: Id): Observable<TaskHistoryEntryDto[]>;
  setTaskArchived(id: Id, archived: boolean): Observable<TaskDto>;

  getFolder(): Observable<FolderEntryDto[]>;
  getFolderEntry(id: Id): Observable<FolderEntryDto>;
  updateFolderStatus(id: Id, status: FolderEntryDto['status']): Observable<FolderEntryDto>;
  createFolderEntry(input: FolderEntryInput, idempotencyKey?: string): Observable<FolderEntryDto>;
  updateFolderEntry(id: Id, input: FolderEntryInput): Observable<FolderEntryDto>;
  deleteFolderEntry(id: Id): Observable<void>;
  completeMaintenance(id: Id): Observable<FolderEntryDto>;
  uploadFolderFile(entryId: Id, file: File): Observable<AttachmentItem>;
  folderFileBlob(entryId: Id, fileId: number): Observable<Blob>;
  removeFolderFile(entryId: Id, fileId: number): Observable<void>;
}

export const HAUSHALT_DATA_PROVIDER = new InjectionToken<HaushaltDataProvider>('HaushaltDataProvider');
