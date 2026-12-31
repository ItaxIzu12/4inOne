import { NewItemInput, ShoppingItemDto, ShoppingOverviewDto } from '../data/household-api.service';
import { guessSectionDemo } from './household-logic';
import { ShoppingUnit, normalizeQuantity } from './shopping-rules';

/** Vorläufige Zeile für einen ohne Netz angelegten Artikel (Einkauf und Übersicht). ID und Geräte-ID setzt OfflineShopping. */
export function offlineDraft(request: NewItemInput, data: ShoppingOverviewDto, units: readonly ShoppingUnit[]): ShoppingItemDto {
  const quantity = normalizeQuantity(null, '', request.quantity ?? '', units);
  const q = quantity.ok ? quantity.value : { amount: null, unit: '', text: request.quantity ?? '' };
  const now = new Date().toISOString();
  return {
    id: '', shopping_list: data.list.id, name: request.name, quantity: q.text, amount: q.amount, unit: q.unit,
    // Bereich wie online: aus dem Gedächtnis (Vorschläge) oder geraten; das Backend sortiert beim Übertragen endgültig
    section: request.section ?? data.suggestions.find((m) => m.name.toLowerCase() === request.name.toLowerCase())?.section ?? guessSectionDemo(request.name),
    notes: '', is_checked: false, checked_at: null, checked_by_name: null,
    added_by_name: null, created_at: now, updated_at: now, client_id: null,
  } as ShoppingItemDto;
}
