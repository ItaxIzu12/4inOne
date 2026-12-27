import { Injectable, inject } from '@angular/core';
import { Observable, catchError, forkJoin, map, of, switchMap, throwError } from 'rxjs';
import { HAUSHALT_DATA_PROVIDER } from '../../../features/household/data/household-data-provider';
import { ShoppingTripDto } from '../../../features/household/data/household-api.service';
import { InventoryApi } from '../../../features/household/data/inventory-api.service';
import { PantryApi } from '../../../features/household/data/pantry-api.service';
import { ReisenApi } from '../../../features/travel/data/travel-api.service';
import {
  FinanceBookingInput,
  FinanceLinkState,
  HistoryEntry,
  Id,
  LinkedTransaction,
  LowStockResult,
  LowStockState,
  MaintenanceEventLink,
  MaintenancePlannerState,
  PurchasePantryState,
  TakeoverLine,
  TakeoverResult,
  TripPrepChoice,
  TripPrepState,
  TripShoppingState,
  HomePreparation,
} from './home-links-api.service';

/**
 * Demo von Home Phase 08 (docs/home/HOME_CONNECTION_ENGINE.md § 9): dieselben Zustände und Regeln wie das Backend –
 * nie doppelt buchen, nie doppelt übernehmen, Automatik aus. Buchungen und Kalendertermine leben nur im Speicher
 * dieser Demo; Vorratszugänge, Listeneinträge und Haushaltsaufgaben landen in den Demo-Daten der Bereiche.
 */
const CATEGORIES = [
  { id: 9001, name: 'Lebensmittel' },
  { id: 9002, name: 'Haushalt' },
  { id: 9003, name: 'Drogerie' },
];
const TEMPLATES = [
  { key: 'muell', title: 'Müll entsorgen', description: 'Restmüll, Bio und Papier vor der Abreise rausbringen.', days_before: 1, min_days: 1 },
  { key: 'lebensmittel', title: 'Verderbliches aufbrauchen', description: 'Kühlschrank prüfen: was nicht hält, verbrauchen oder verschenken.', days_before: 2, min_days: 2 },
  { key: 'waesche', title: 'Wäsche waschen', description: 'Letzte Wäsche waschen und trocknen lassen.', days_before: 3, min_days: 1 },
  { key: 'pflanzen', title: 'Pflanzen versorgen', description: 'Gießen oder jemanden bitten, der sich kümmert.', days_before: 4, min_days: 3 },
  { key: 'fenster', title: 'Fenster schließen', description: 'Fenster und Balkontür am Abreisetag prüfen.', days_before: 0, min_days: 1 },
];

interface Booking {
  tx: LinkedTransaction;
  createdHere: boolean;
  at: string;
}

const now = () => new Date().toISOString();
const iso = (d: Date) => d.toLocaleDateString('sv-SE');
const addDays = (day: string, n: number) => {
  const d = new Date(`${day}T12:00`);
  d.setDate(d.getDate() + n);
  return iso(d);
};
const conflict = (detail: string, extra: object = {}) => throwError(() => ({ status: 409, error: { detail, ...extra } }));
const bad = (detail: string) => throwError(() => ({ status: 400, error: { detail } }));

@Injectable()
export class DemoHomeLinksApi {
  private readonly household = inject(HAUSHALT_DATA_PROVIDER);
  private readonly pantry = inject(PantryApi);
  private readonly inventory = inject(InventoryApi);
  private readonly travel = inject(ReisenApi);

  private nextTx = 70_000;
  private nextEvent = 80_000;
  private readonly purchaseBookings = new Map<string, Booking>();
  private readonly assetBookings = new Map<string, Booking>();
  private readonly history = new Map<string, HistoryEntry[]>();
  private readonly taken = new Map<string, { item: Id; product: { id: Id; name: string }; text: string; at: string }>();
  private autoList: { id: Id; name: string } | null = null;
  private readonly events = new Map<string, { link: MaintenanceEventLink; history: HistoryEntry[] }>();
  private readonly prep = new Map<string, { key: string; taskId: Id; title: string; due: string; created: string }[]>();
  /** TC5: Packlisten-Punkt → Eintrag auf der Standardliste; `checked` zuletzt gesehen (abgehakt entfernt = gekauft). */
  private readonly shopping = new Map<string, { trip: string; item: Id; checked: boolean }>();

  private log(key: string, action: string, label: string): void {
    this.history.set(key, [{ action, label, at: now() }, ...(this.history.get(key) ?? [])].slice(0, 20));
  }

  // ------------------------------------------------------------------ Einkauf → Finanzen

  private purchase(tripId: Id): Observable<ShoppingTripDto> {
    return this.household.getPurchases(null).pipe(
      switchMap((trips) => {
        const trip = trips.find((t) => String(t.id) === String(tripId));
        return trip ? of(trip) : throwError(() => ({ status: 404, error: { detail: 'Diesen Einkauf gibt es nicht (mehr).' } }));
      }),
    );
  }

  purchaseFinance(tripId: Id): Observable<FinanceLinkState> {
    return this.purchase(tripId).pipe(map((trip) => this.purchaseState(trip)));
  }

  private purchaseState(trip: ShoppingTripDto): FinanceLinkState {
    const b = this.purchaseBookings.get(String(trip.id));
    const names = trip.items.slice(0, 5).map((i) => i.name).join(', ');
    return {
      can_book: true,
      booking: b ? { transaction: b.tx, created_here: b.createdHere, linked_at: b.at } : null,
      defaults: b ? null : {
        amount: trip.amount,
        date: trip.purchased_on ?? trip.completed_at.slice(0, 10),
        description: `Einkauf: ${names}${trip.items.length > 5 ? ' …' : ''}`.slice(0, 255),
        category_name: 'Lebensmittel',
      },
      categories: b ? [] : CATEGORIES,
      suggestions: [],
      history: this.history.get(`p${trip.id}`) ?? [],
    };
  }

  bookPurchase(tripId: Id, input: FinanceBookingInput): Observable<FinanceLinkState> {
    return this.purchase(tripId).pipe(
      switchMap((trip) => {
        if (this.purchaseBookings.has(String(trip.id))) return conflict('Dieser Einkauf ist schon in deinen Finanzen.', { code: 'already_booked' });
        const tx = this.newTx(input, `Einkauf ${trip.store || ''}`.trim(), 'Lebensmittel');
        if (!tx) return bad('Bitte einen Betrag über 0 angeben.');
        this.purchaseBookings.set(String(trip.id), { tx, createdHere: true, at: now() });
        this.log(`p${trip.id}`, 'CREATE', 'Gebucht');
        return of(this.purchaseState(trip));
      }),
    );
  }

  unbookPurchase(tripId: Id): Observable<FinanceLinkState> {
    return this.purchase(tripId).pipe(
      map((trip) => {
        const had = this.purchaseBookings.get(String(trip.id));
        this.purchaseBookings.delete(String(trip.id));
        if (had) this.log(`p${trip.id}`, 'UNLINK', had.createdHere ? 'Buchung zurückgenommen' : 'Verknüpfung gelöst');
        return this.purchaseState(trip);
      }),
    );
  }

  private newTx(input: FinanceBookingInput, fallback: string, category: string): LinkedTransaction | null {
    const amount = Number(String(input.amount ?? '').replace(',', '.'));
    if (!(amount > 0)) return null;
    const cat = CATEGORIES.find((c) => c.id === input.category)?.name ?? (input.category_name || category);
    return {
      id: this.nextTx++,
      amount: amount.toFixed(2),
      date: input.date || iso(new Date()),
      description: input.description || fallback,
      category: cat,
    };
  }

  // ------------------------------------------------------------------ Einkauf → Vorräte

  purchasePantry(tripId: Id): Observable<PurchasePantryState> {
    return forkJoin({ trip: this.purchase(tripId), overview: this.pantry.overview() }).pipe(
      map(({ trip, overview }) => {
        const items = trip.items.map((item, index) => {
          const key = `${trip.id}:${index}`;
          const done = this.taken.get(key);
          const guess = overview.products.find((p) => p.name.toLowerCase() === item.name.toLowerCase());
          return {
            item: key,
            name: item.name,
            quantity: item.quantity,
            taken: done ? { operation: key, product: done.product, at: done.at, by: 'Du', text: done.text } : null,
            reversed_count: 0,
            suggestion: done ? null : {
              product: guess?.id ?? null,
              product_name: guess?.name ?? item.name,
              amount: item.amount,
              unit: item.unit || guess?.unit || 'stueck',
              location: guess?.preferred_location_id ?? null,
            },
          };
        });
        return { trip: trip.id, items, open: items.filter((i) => !i.taken).length };
      }),
    );
  }

  takeOver(tripId: Id, lines: TakeoverLine[]): Observable<PurchasePantryState & { results: TakeoverResult[] }> {
    const results: TakeoverResult[] = [];
    const run = (index: number): Observable<void> => {
      if (index >= lines.length) return of(undefined);
      const line = lines[index];
      const key = String(line.item);
      if (this.taken.has(key)) {
        results.push({ item: line.item, status: 'already' });
        return run(index + 1);
      }
      const product$ = line.product
        ? this.pantry.product(line.product)
        : this.pantry.createProduct({ name: line.new_product, unit: line.unit });
      return product$.pipe(
        switchMap((product) =>
          this.pantry.addStock(product.id, {
            amount: line.amount, unit: line.unit, location_id: line.location ?? null,
            expiry_kind: line.expiry_kind, expiry_date: line.expiry_date ?? null, request_id: line.request_id,
          }),
        ),
        map((result) => {
          const product = result.product;
          this.taken.set(key, { item: line.item, product: { id: product.id, name: product.name }, text: result.operation.net_text, at: now() });
          results.push({ item: line.item, status: 'added' });
        }),
        // Eine Zeile scheitert für sich (wie im Backend) – die anderen laufen weiter
        catchError((e: { error?: Record<string, unknown> }) => {
          const body = e?.error ?? {};
          const first = body['detail'] ?? Object.values(body)[0];
          results.push({ item: line.item, status: 'failed', error: String(Array.isArray(first) ? first[0] : first ?? 'Nicht möglich.') });
          return of(undefined);
        }),
        switchMap(() => run(index + 1)),
      );
    };
    return run(0).pipe(
      switchMap(() => this.purchasePantry(tripId)),
      map((state) => ({ ...state, results })),
    );
  }

  undoTakeOver(tripId: Id, itemId: Id): Observable<PurchasePantryState> {
    this.taken.delete(String(itemId));
    return this.purchasePantry(tripId);
  }

  // ------------------------------------------------------------------ Niedriger Vorrat → Einkaufsliste

  lowStock(): Observable<LowStockState> {
    return forkJoin({ overview: this.pantry.overview(), lists: this.household.getShoppingLists(false) }).pipe(
      switchMap(({ overview, lists }) =>
        (lists.length ? forkJoin(lists.map((l) => this.household.getShopping(l.id).pipe(map((o) => ({ list: l, items: o.items }))))) : of([])).pipe(
          map((perList) => {
            const openEntry = (name: string) => {
              for (const { list, items } of perList) {
                if (items.some((i) => !i.is_checked && i.name.toLowerCase() === name.toLowerCase())) return { id: list.id, name: list.name };
              }
              return null;
            };
            return {
              suggestions: overview.products
                .filter((p) => p.stock_state === 'niedrig' || (p.stock_state === 'leer' && p.min_stock))
                .map((p) => ({
                  product: p.id,
                  name: p.name,
                  state: p.stock_state as 'niedrig' | 'leer',
                  stock_text: p.total_text,
                  min_stock_text: p.min_stock ? `${p.min_stock.replace('.', ',')} ${p.unit_symbol}` : '',
                  suggested_amount: p.min_stock,
                  unit: p.unit,
                  on_list: openEntry(p.name),
                })),
              lists: lists.map((l) => ({ id: l.id, name: l.name })),
              auto: { list: this.autoList },
              can_configure: overview.can_manage,
            };
          }),
        ),
      ),
    );
  }

  addLowStock(listId: Id | null, products: Id[]): Observable<{ results: LowStockResult[]; suggestions: LowStockState['suggestions'] }> {
    return this.lowStock().pipe(
      switchMap((state) => {
        const results: LowStockResult[] = [];
        const adds: Observable<unknown>[] = [];
        for (const id of new Set(products.map(String))) {
          const s = state.suggestions.find((x) => String(x.product) === id);
          if (!s) results.push({ product: id, status: 'not_low' });
          else if (s.on_list) results.push({ product: id, status: 'on_list', list: s.on_list });
          else {
            results.push({ product: id, status: 'added' });
            adds.push(this.household.addItem(s.name, s.suggested_amount ? `${s.suggested_amount.replace('.', ',')}` : '', null, listId));
          }
        }
        return (adds.length ? forkJoin(adds) : of([])).pipe(
          switchMap(() => this.lowStock()),
          map((next) => ({ results, suggestions: next.suggestions })),
        );
      }),
    );
  }

  setAutoList(listId: Id | null): Observable<{ list: { id: Id; name: string } | null }> {
    return this.household.getShoppingLists(false).pipe(
      map((lists) => {
        const list = lists.find((l) => String(l.id) === String(listId));
        this.autoList = list ? { id: list.id, name: list.name } : null;
        return { list: this.autoList };
      }),
    );
  }

  // ------------------------------------------------------------------ Anschaffung → Finanzen

  assetFinance(entryId: Id): Observable<FinanceLinkState> {
    return this.inventory.item(entryId).pipe(map((item) => this.assetState(entryId, item.name, item.purchase_price, item.purchase_date)));
  }

  private assetState(entryId: Id, name: string, price: string | null, day: string | null): FinanceLinkState {
    const b = this.assetBookings.get(String(entryId));
    const shopping = [...this.purchaseBookings.values()].filter((x) => x.tx.description.toLowerCase().includes(name.toLowerCase()));
    return {
      can_book: true,
      booking: b ? { transaction: b.tx, created_here: b.createdHere, linked_at: b.at } : null,
      defaults: b ? null : { amount: price, date: day ?? iso(new Date()), description: `Anschaffung: ${name}`.slice(0, 255), category_name: 'Haushalt' },
      categories: b ? [] : CATEGORIES,
      suggestions: b ? [] : shopping.map((x) => ({ ...x.tx, reason: 'Einkauf nennt den Gegenstand' })),
      history: this.history.get(`a${entryId}`) ?? [],
    };
  }

  bookAsset(entryId: Id, input: FinanceBookingInput): Observable<FinanceLinkState> {
    return this.inventory.item(entryId).pipe(
      switchMap((item) => {
        const state = this.assetState(entryId, item.name, item.purchase_price, item.purchase_date);
        if (state.booking) return conflict('Dieser Gegenstand ist schon mit einer Ausgabe verknüpft.', { code: 'already_booked' });
        if (input.transaction) {
          const tx = state.suggestions.find((t) => t.id === input.transaction);
          if (!tx) return throwError(() => ({ status: 404, error: { detail: 'Diese Buchung gibt es nicht.' } }));
          this.assetBookings.set(String(entryId), { tx, createdHere: false, at: now() });
          this.log(`a${entryId}`, 'LINK', 'Mit Buchung verknüpft');
        } else {
          if (state.suggestions.length && !input.confirm_new) {
            return conflict('Es gibt schon eine Ausgabe, die dazu passen könnte. Verknüpfe sie oder bestätige, dass es eine andere Zahlung war.', {
              code: 'possible_duplicate', candidates: state.suggestions,
            });
          }
          const tx = this.newTx(input, `Anschaffung: ${item.name}`, 'Haushalt');
          if (!tx) return bad('Bitte einen Betrag über 0 angeben.');
          this.assetBookings.set(String(entryId), { tx, createdHere: true, at: now() });
          this.log(`a${entryId}`, 'CREATE', 'Gebucht');
        }
        return of(this.assetState(entryId, item.name, item.purchase_price, item.purchase_date));
      }),
    );
  }

  unbookAsset(entryId: Id): Observable<FinanceLinkState> {
    const had = this.assetBookings.get(String(entryId));
    this.assetBookings.delete(String(entryId));
    if (had) this.log(`a${entryId}`, 'UNLINK', had.createdHere ? 'Buchung zurückgenommen' : 'Verknüpfung gelöst');
    return this.assetFinance(entryId);
  }

  // ------------------------------------------------------------------ Wartung → Planner

  maintenancePlanner(entryId: Id): Observable<MaintenancePlannerState> {
    return forkJoin({ item: this.inventory.item(entryId), plans: this.inventory.plans(entryId) }).pipe(
      map(({ item, plans }) => ({
        entry: entryId,
        plans: plans.map((p) => {
          const stored = this.events.get(String(p.id));
          let link = stored?.link ?? null;
          if (link && link.status === 'ACTIVE' && p.next_due && link.event?.date !== p.next_due) {
            // Demo: Wartung wurde verschoben/erledigt → Termin zieht nach (wie connections/maintenance_planner.sync_link)
            link = { ...link, event: link.event ? { ...link.event, date: p.next_due } : null, synced_due: p.next_due, updated_at: now() };
            stored!.link = link;
          }
          if (link && p.is_archived && link.status === 'ACTIVE') link = { ...link, status: 'SOURCE_ARCHIVED', status_label: 'Wartung archiviert' };
          return {
            plan: p.id,
            next_due: p.next_due,
            archived: p.is_archived,
            can_create: !link && !!p.next_due && !p.is_archived && !item.is_archived,
            link,
            history: stored?.history ?? [],
          };
        }),
      })),
    );
  }

  addMaintenanceEvent(planId: Id): Observable<MaintenancePlannerState> {
    return this.inventory.overview().pipe(
      switchMap(() => this.planById(planId)),
      switchMap(({ plan, entryId, entryName }) => {
        if (!plan.next_due) return bad('Diese Wartung hat keinen nächsten Termin.');
        const existing = this.events.get(String(planId));
        if (!existing || existing.link.status === 'EVENT_DELETED' || existing.link.status === 'FAILED') {
          const link: MaintenanceEventLink = {
            status: 'ACTIVE', status_label: 'Im Kalender',
            event: { id: this.nextEvent++, title: `Wartung: ${entryName} – ${plan.title}`, date: plan.next_due },
            synced_due: plan.next_due, created_at: now(), updated_at: now(), can_align: false, can_recreate: false,
          };
          this.events.set(String(planId), { link, history: [{ action: 'CREATE', label: 'Termin angelegt', at: now() }, ...(existing?.history ?? [])] });
        }
        return this.maintenancePlanner(entryId);
      }),
    );
  }

  alignMaintenanceEvent(planId: Id): Observable<MaintenancePlannerState> {
    return this.planById(planId).pipe(
      switchMap(({ plan, entryId }) => {
        const stored = this.events.get(String(planId));
        if (stored?.link.event && plan.next_due) {
          stored.link = { ...stored.link, status: 'ACTIVE', status_label: 'Im Kalender', event: { ...stored.link.event, date: plan.next_due }, can_align: false, updated_at: now() };
          stored.history.unshift({ action: 'UPDATE', label: 'Termin angeglichen', at: now() });
        }
        return this.maintenancePlanner(entryId);
      }),
    );
  }

  unlinkMaintenanceEvent(planId: Id, _deleteEvent: boolean): Observable<MaintenancePlannerState> {
    return this.planById(planId).pipe(
      switchMap(({ entryId }) => {
        this.events.delete(String(planId));
        return this.maintenancePlanner(entryId);
      }),
    );
  }

  private planById(planId: Id) {
    return this.inventory.overview().pipe(
      switchMap((o) => {
        const hit = (o.maintenance ?? []).find((m) => String(m.id) === String(planId));
        if (!hit) return throwError(() => ({ status: 404, error: { detail: 'Diese Wartung gibt es nicht (mehr).' } }));
        return this.inventory.plans(hit.entry_id).pipe(
          map((plans) => ({ plan: plans.find((p) => String(p.id) === String(planId))!, entryId: hit.entry_id, entryName: hit.entry_name })),
        );
      }),
    );
  }

  // ------------------------------------------------------------------ Reise → Haushaltsvorbereitung

  preparations(): Observable<{ trips: HomePreparation[] }> {
    if (!this.prep.size) return of({ trips: [] });
    return forkJoin({ trips: this.travel.trips(), open: this.household.getTasks(), done: this.household.getTasks('done') }).pipe(
      map(({ trips, open: openTasks, done: doneTasks }) => {
        const tasks = [...openTasks, ...doneTasks];
        const today = iso(new Date());
        const rows: HomePreparation[] = [];
        for (const [tripId, records] of this.prep) {
          const trip = trips.find((t) => String(t.id) === tripId);
          if (!trip || trip.status === 'CANCELLED' || (trip.end_date ?? trip.start_date ?? '') < today) continue;
          const own = records.map((r) => tasks.find((t) => String(t.id) === String(r.taskId))).filter((t) => !!t);
          if (!own.length) continue;
          const open = own.filter((t) => !t.is_done).sort((a, b) => (a.due_date ?? '9').localeCompare(b.due_date ?? '9'));
          rows.push({ trip_id: trip.id, title: trip.title, start_date: trip.start_date, open: open.length, done: own.length - open.length,
            next_due: open[0]?.due_date ?? null, next_title: open[0]?.title ?? null });
        }
        return { trips: rows.sort((a, b) => (a.start_date ?? '9').localeCompare(b.start_date ?? '9')).slice(0, 3) };
      }),
    );
  }

  tripPreparation(tripId: Id): Observable<TripPrepState> {
    return this.travel.trips().pipe(
      switchMap((trips) => {
        const trip = trips.find((t) => String(t.id) === String(tripId));
        if (!trip) return throwError(() => ({ status: 404, error: { detail: 'Diese Reise gibt es nicht.' } }));
        return this.household.getTasks().pipe(
          map((tasks) => {
            const today = iso(new Date());
            const start = trip.start_date;
            const days = start && trip.end_date ? Math.round((+new Date(trip.end_date) - +new Date(start)) / 86_400_000) + 1 : 0;
            const records = this.prep.get(String(tripId)) ?? [];
            const problem = trip.status === 'CANCELLED' ? 'Die Reise ist abgesagt.' : !start ? 'Die Reise hat noch kein Startdatum.' : start < today ? 'Die Reise hat schon begonnen.' : '';
            const templates = TEMPLATES.map((t) => {
              const rec = records.find((r) => r.key === t.key);
              const task = rec ? tasks.find((x) => String(x.id) === String(rec.taskId)) : undefined;
              const due = start ? (addDays(start, -t.days_before) < today ? today : addDays(start, -t.days_before)) : null;
              return {
                key: t.key, title: t.title, description: t.description, days_before: t.days_before, recommended: days >= t.min_days, due,
                task: rec ? {
                  id: rec.taskId, title: task?.title ?? rec.title, due_date: task?.due_date ?? rec.due, is_done: task?.is_done ?? false,
                  archived: !task, moved_by_hand: !!task && task.due_date !== rec.due, created_at: rec.created,
                } : null,
              };
            });
            return {
              trip: trip.id, available: !problem && trip.my_role !== 'VIEWER', problem, cancelled: trip.status === 'CANCELLED',
              templates, open_tasks: templates.filter((t) => t.task && !t.task.is_done && !t.task.archived).length,
              history: this.history.get(`t${tripId}`) ?? [],
            };
          }),
        );
      }),
    );
  }

  createTripPreparation(tripId: Id, choices: TripPrepChoice[]): Observable<TripPrepState> {
    return this.tripPreparation(tripId).pipe(
      switchMap((state) => {
        if (!state.available) return bad(state.problem || 'Für diese Reise geht das nicht.');
        const records = this.prep.get(String(tripId)) ?? [];
        const results: NonNullable<TripPrepState['results']> = [];
        const creates: Observable<unknown>[] = [];
        for (const c of choices) {
          const t = state.templates.find((x) => x.key === c.key);
          if (!t) return bad('Unbekannte Vorlage.');
          if (records.some((r) => r.key === c.key)) {
            results.push({ key: c.key, status: 'exists' });
            continue;
          }
          const due = c.due_date || t.due || iso(new Date());
          creates.push(
            this.household.createTask({
              title: c.title || t.title, description: t.description, assigned_to: null, due_date: due, due_time: null,
              effort: 1, room: '', duration_minutes: null, priority: 'mittel', rotate: false, rotation_member_ids: [],
            }).pipe(map((task) => {
              records.push({ key: c.key, taskId: task.id, title: task.title, due, created: now() });
              results.push({ key: c.key, status: 'created', task: task.id });
            })),
          );
        }
        this.prep.set(String(tripId), records);
        return (creates.length ? forkJoin(creates) : of([])).pipe(
          switchMap(() => {
            if (results.some((r) => r.status === 'created')) this.log(`t${tripId}`, 'CREATE', 'Aufgaben angelegt');
            return this.tripPreparation(tripId);
          }),
          map((next) => ({ ...next, results })),
        );
      }),
    );
  }

  removeTripPreparation(tripId: Id, key: string | null): Observable<TripPrepState> {
    const records = this.prep.get(String(tripId)) ?? [];
    const gone = records.filter((r) => key === null || r.key === key);
    this.prep.set(String(tripId), records.filter((r) => !gone.includes(r)));
    const removals = gone.map((r) => this.household.deleteTask(r.taskId));
    if (gone.length) this.log(`t${tripId}`, 'UNLINK', 'Aufgaben entfernt');
    return (removals.length ? forkJoin(removals) : of([])).pipe(switchMap(() => this.tripPreparation(tripId)));
  }

  // ------------------------------------------------------------------ Packliste → Einkaufsliste (Travel TC5)

  tripShopping(tripId: Id): Observable<TripShoppingState> {
    return forkJoin({ trips: this.travel.trips(), packing: this.travel.packingItems(Number(tripId)), list: this.household.getShopping(null) }).pipe(
      switchMap(({ trips, packing, list }) => {
        const trip = trips.find((t) => String(t.id) === String(tripId));
        if (!trip) return throwError(() => ({ status: 404, error: { detail: 'Diese Reise gibt es nicht.' } }));
        const items: TripShoppingState['items'] = [];
        for (const [packingId, rec] of [...this.shopping]) {
          if (rec.trip !== String(tripId)) continue;
          if (!packing.some((p) => String(p.id) === packingId)) {
            this.shopping.delete(packingId);
            continue;
          }
          const entry = list.items.find((i) => String(i.id) === String(rec.item));
          if (entry) rec.checked = entry.is_checked;
          else if (!rec.checked) {
            this.shopping.delete(packingId); // offen gelöscht: Punkt lässt sich wieder hinzufügen
            continue;
          }
          items.push({ packing_item: Number(packingId), status: rec.checked ? 'bought' : 'on_list', list_name: entry ? list.list.name : '' });
        }
        const editable = trip.my_role !== 'VIEWER';
        return of({
          trip: trip.id, available: editable, problem: editable ? '' : 'Nur wer die Reise bearbeiten darf, kann Sachen auf die Einkaufsliste setzen.',
          to_buy_open: packing.filter((p) => p.to_buy && !this.shopping.has(String(p.id))).length, items,
        });
      }),
    );
  }

  addTripShopping(tripId: Id, packingItems?: Id[]): Observable<TripShoppingState> {
    return forkJoin({ state: this.tripShopping(tripId), packing: this.travel.packingItems(Number(tripId)), trips: this.travel.trips() }).pipe(
      switchMap(({ state, packing, trips }) => {
        const tripTitle = trips.find((t) => String(t.id) === String(tripId))?.title ?? '';
        if (!state.available) return throwError(() => ({ status: 403, error: { detail: state.problem } }));
        const chosen = packingItems ? packing.filter((p) => packingItems.map(String).includes(String(p.id))) : packing.filter((p) => p.to_buy && !this.shopping.has(String(p.id)));
        if (!chosen.length) return bad('Markiere erst, was du noch kaufen musst.');
        const results: NonNullable<TripShoppingState['results']> = [];
        const adds = chosen.map((p) => {
          if (this.shopping.has(String(p.id))) {
            results.push({ packing_item: p.id, status: 'exists' });
            return of(null);
          }
          this.shopping.set(String(p.id), { trip: String(tripId), item: -1, checked: false }); // gleich belegt: nie doppelt
          return this.household.addItem(p.title, p.quantity > 1 ? String(p.quantity) : '', null, null, `Für die Reise „${tripTitle}“`).pipe(
            switchMap((item) => {
              this.shopping.set(String(p.id), { trip: String(tripId), item: item.id, checked: false });
              results.push({ packing_item: p.id, status: 'created' });
              return p.to_buy ? of(null) : this.travel.savePackingItem({ to_buy: true }, p.id);
            }),
          );
        });
        return forkJoin(adds).pipe(
          switchMap(() => this.tripShopping(tripId)),
          map((next) => ({ ...next, results })),
        );
      }),
    );
  }

  /** TC7 „Von der Liste löschen“: nur offene Einträge aus dieser Reise; Gekauftes bleibt (wie backend trip_cancel.py). */
  openTripShopping(tripId: Id): Observable<{ packing: string; item: Id; name: string }[]> {
    return forkJoin({ state: this.tripShopping(tripId), list: this.household.getShopping(null) }).pipe(
      map(({ state, list }) =>
        state.items.filter((i) => i.status === 'on_list').flatMap((i) => {
          const rec = this.shopping.get(String(i.packing_item));
          const entry = list.items.find((x) => String(x.id) === String(rec?.item));
          return entry ? [{ packing: String(i.packing_item), item: entry.id, name: entry.name }] : [];
        }),
      ),
    );
  }
  removeTripShopping(tripId: Id): Observable<unknown> {
    return this.openTripShopping(tripId).pipe(
      switchMap((rows) => (rows.length ? forkJoin(rows.map((r) => this.household.deleteItem(r.item).pipe(map(() => this.shopping.delete(r.packing))))) : of([]))),
    );
  }
}
