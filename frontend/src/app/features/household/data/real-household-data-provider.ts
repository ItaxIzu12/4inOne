import { AttachmentItem } from '../../../shared/features/attachments/attachment-field';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import {
  ApplyTemplateResult,
  CompletePurchaseInput,
  NewItemInput,
  ShoppingTemplateDto,
  ShoppingTemplateItemDto,
  ShoppingTripDto,
  CompleteShoppingResult,
  FolderEntryDto,
  FolderEntryInput,
  HaushaltApiService,
  HaushaltOverviewDto,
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
import { HaushaltDataProvider } from './household-data-provider';

/** Dünner Adapter auf die echten Endpunkte, für /app registriert. */
@Injectable()
export class RealHaushaltDataProvider implements HaushaltDataProvider {
  private readonly api = inject(HaushaltApiService);

  getShopping(listId: Id | null = null): Observable<ShoppingOverviewDto> {
    return this.api.getShopping(listId);
  }
  getShoppingLists(archived = false): Observable<ShoppingListDto[]> {
    return this.api.getShoppingLists(archived);
  }
  createShoppingList(input: ShoppingListInput, idempotencyKey?: string): Observable<ShoppingListDto> {
    return this.api.createShoppingList(input, idempotencyKey);
  }
  updateShoppingList(id: Id, input: Partial<ShoppingListInput>): Observable<ShoppingListDto> {
    return this.api.updateShoppingList(id, input);
  }
  deleteShoppingList(id: Id): Observable<void> {
    return this.api.deleteShoppingList(id);
  }
  addItem(name: string, quantity: string, section: SectionKey | null, listId: Id | null = null, notes = ''): Observable<ShoppingItemDto> {
    return this.api.addItem(name, quantity, section, listId, notes);
  }
  updateItem(id: Id, patch: ShoppingItemPatch): Observable<ShoppingItemDto> {
    return this.api.updateItem(id, patch);
  }
  deleteItem(id: Id): Observable<void> {
    return this.api.deleteItem(id);
  }
  completeShopping(amount: number | null, listId: Id | null = null): Observable<CompleteShoppingResult> {
    return this.api.completeShopping(amount, listId);
  }

  createItem(input: NewItemInput): Observable<ShoppingItemDto> {
    return this.api.createItem(input);
  }

  duplicateShoppingList(id: Id): Observable<ShoppingListDto> {
    return this.api.duplicateShoppingList(id);
  }

  completePurchase(input: CompletePurchaseInput): Observable<CompleteShoppingResult> {
    return this.api.completePurchase(input);
  }

  getTemplates(): Observable<ShoppingTemplateDto[]> {
    return this.api.getTemplates();
  }

  createTemplate(name: string, items: ShoppingTemplateItemDto[]): Observable<ShoppingTemplateDto> {
    return this.api.createTemplate(name, items);
  }

  updateTemplate(id: Id, patch: { name?: string; items?: ShoppingTemplateItemDto[] }): Observable<ShoppingTemplateDto> {
    return this.api.updateTemplate(id, patch);
  }

  deleteTemplate(id: Id): Observable<void> {
    return this.api.deleteTemplate(id);
  }

  templateFromList(listId: Id, name: string): Observable<ShoppingTemplateDto> {
    return this.api.templateFromList(listId, name);
  }

  applyTemplate(id: Id, listId: Id): Observable<ApplyTemplateResult> {
    return this.api.applyTemplate(id, listId);
  }

  getPurchases(listId: Id | null = null): Observable<ShoppingTripDto[]> {
    return this.api.getPurchases(listId);
  }

  getOverview(): Observable<HaushaltOverviewDto> {
    return this.api.getOverview();
  }
  getTasks(status: TaskListStatus = 'open'): Observable<TaskDto[]> {
    return this.api.getTasks(status);
  }
  getTaskLoad(): Observable<MemberLoadDto[]> {
    return this.api.getTaskLoad();
  }
  getTaskWeek(): Observable<TaskWeekStatsDto> {
    return this.api.getTaskWeek();
  }
  getRoutineStats(): Observable<RoutineStatsDto> {
    return this.api.getRoutineStats();
  }
  setTaskPaused(id: Id, paused: boolean): Observable<TaskDto> {
    return this.api.setTaskPaused(id, paused);
  }
  createTask(input: TaskInput, idempotencyKey?: string): Observable<TaskDto> {
    return this.api.createTask(input, idempotencyKey);
  }
  updateTask(id: Id, input: TaskInput): Observable<TaskDto> {
    return this.api.updateTask(id, input);
  }
  deleteTask(id: Id): Observable<void> {
    return this.api.deleteTask(id);
  }
  completeTask(id: Id, dueDate?: string | null): Observable<TaskDto> {
    return this.api.completeTask(id, dueDate);
  }
  reopenTask(id: Id): Observable<TaskDto> {
    return this.api.reopenTask(id);
  }
  skipTask(id: Id, dueDate?: string | null): Observable<TaskDto> {
    return this.api.skipTask(id, dueDate);
  }
  postponeTask(id: Id, dueDate: string): Observable<TaskDto> {
    return this.api.postponeTask(id, dueDate);
  }
  undoTask(id: Id, entryId?: Id | null): Observable<TaskDto> {
    return this.api.undoTask(id, entryId);
  }
  getTaskHistory(id: Id): Observable<TaskHistoryEntryDto[]> {
    return this.api.getTaskHistory(id);
  }
  setTaskArchived(id: Id, archived: boolean): Observable<TaskDto> {
    return this.api.setTaskArchived(id, archived);
  }

  getFolder(): Observable<FolderEntryDto[]> {
    return this.api.getFolder();
  }
  getFolderEntry(id: Id): Observable<FolderEntryDto> {
    return this.api.getFolderEntry(id);
  }
  updateFolderStatus(id: Id, status: FolderEntryDto['status']): Observable<FolderEntryDto> {
    return this.api.updateFolderStatus(id, status);
  }
  createFolderEntry(input: FolderEntryInput, idempotencyKey?: string): Observable<FolderEntryDto> {
    return this.api.createFolderEntry(input, idempotencyKey);
  }
  updateFolderEntry(id: Id, input: FolderEntryInput): Observable<FolderEntryDto> {
    return this.api.updateFolderEntry(id, input);
  }
  deleteFolderEntry(id: Id): Observable<void> {
    return this.api.deleteFolderEntry(id);
  }
  completeMaintenance(id: Id): Observable<FolderEntryDto> {
    return this.api.completeMaintenance(id);
  }
  uploadFolderFile(entryId: Id, file: File): Observable<AttachmentItem> {
    return this.api.uploadFolderFile(entryId, file);
  }
  folderFileBlob(entryId: Id, fileId: number): Observable<Blob> {
    return this.api.folderFileBlob(entryId, fileId);
  }
  removeFolderFile(entryId: Id, fileId: number): Observable<void> {
    return this.api.removeFolderFile(entryId, fileId);
  }
}
