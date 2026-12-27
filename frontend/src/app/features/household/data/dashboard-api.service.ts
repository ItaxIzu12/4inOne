import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, catchError, forkJoin, map, of, switchMap } from 'rxjs';
import { API_BASE_URL } from '../../../core/api.config';
import { doneToday } from '../shared/home-logic';
import { daysUntil, isoDate } from '../shared/household-logic';
import {
  DashboardInventory,
  DashboardPantry,
  DashboardRoom,
  DashboardShopping,
  DashboardTasks,
  HouseholdDashboardDto,
  PantryAlert,
  Section,
} from './dashboard.models';
import { MemberLoadDto, TaskDto } from './household-api.service';
import { HAUSHALT_DATA_PROVIDER } from './household-data-provider';
import { InventoryApi } from './inventory-api.service';
import { PantryApi } from './pantry-api.service';

/** Haushalt › Übersicht (Home Phase 09): ein Aufruf für alles – GET /haushalt/dashboard/. */
@Injectable({ providedIn: 'root' })
export class HomeDashboardApi {
  private readonly http = inject(HttpClient);

  dashboard(): Observable<HouseholdDashboardDto> {
    return this.http.get<HouseholdDashboardDto>(`${API_BASE_URL}/haushalt/dashboard/`);
  }
}

const PANTRY_ORDER: PantryAlert[] = ['verbrauch_ueberschritten', 'mhd_ueberschritten', 'leer', 'bald', 'niedrig'];
const ROUTINE_DAYS = 14;
const MAINTENANCE_DAYS = 30;

function section<T>(source: Observable<T>): Observable<Section<T>> {
  return source.pipe(
    map((data) => ({ status: 'ok' as const, ...data })),
    catchError(() => of({ status: 'error' as const })),
  );
}

const byDue = (a: TaskDto, b: TaskDto) => (a.due_date ?? '9').localeCompare(b.due_date ?? '9') || (a.due_time ?? '99').localeCompare(b.due_time ?? '99') || Number(a.id) - Number(b.id);

/**
 * Demo: dieselbe Antwort, berechnet aus den Demo-Daten im Browser (gleiche Regeln wie backend haushalt/dashboard.py).
 * Jeder Abschnitt für sich – schlägt einer fehl, bleiben die anderen gültig.
 */
@Injectable()
export class DemoHomeDashboardApi extends HomeDashboardApi {
  private readonly provider = inject(HAUSHALT_DATA_PROVIDER);
  private readonly pantryApi = inject(PantryApi);
  private readonly inventoryApi = inject(InventoryApi);

  override dashboard(): Observable<HouseholdDashboardDto> {
    const now = new Date();
    const today = isoDate(now);
    const tasks$ = forkJoin({ open: this.provider.getTasks(), done: this.provider.getTasks('done') });
    return forkJoin({
      tasks: section(forkJoin({ all: tasks$, members: this.provider.getTaskLoad().pipe(catchError(() => of([]))) }).pipe(
        map(({ all, members }) => this.tasks(all.open, all.done, members, now)),
      )),
      rooms: section(tasks$.pipe(map(({ open }) => ({ rooms: this.rooms(open, now) })))),
      routines: section(tasks$.pipe(map(({ open }) => {
        const recurring = open.filter((t) => !t.is_paused && !!t.recurrence_mode);
        const upcoming = recurring.filter((t) => t.due_date && daysUntil(t.due_date, now) > 0 && daysUntil(t.due_date, now) <= ROUTINE_DAYS).sort(byDue).slice(0, 5);
        return { upcoming, total: recurring.length, days: ROUTINE_DAYS };
      }))),
      shopping: section(this.shopping()),
      pantry: section(this.pantry()),
      inventory: section(this.inventory(now)),
      contracts: section(this.provider.getOverview().pipe(map((o) => ({ running: o.summary.contracts, expiring: o.summary.contracts_expiring })))),
    }).pipe(map((sections) => ({ today, generated_at: now.toISOString(), has_household: true, is_child: false, ...sections })));
  }

  private tasks(open: TaskDto[], done: TaskDto[], members: MemberLoadDto[], now: Date): DashboardTasks {
    const active = open.filter((t) => !t.is_paused && !t.is_done);
    const dueNow = active.filter((t) => t.due_date && daysUntil(t.due_date, now) <= 0).sort(byDue);
    const overdue = dueNow.filter((t) => daysUntil(t.due_date!, now) < 0).length;
    const doneCount = doneToday([...open, ...done], now);
    return {
      due: dueNow.slice(0, 8),
      due_today: dueNow.length - overdue,
      overdue,
      done_today: doneCount,
      progress: { done: doneCount, total: doneCount + dueNow.length },
      minutes: dueNow.reduce((sum, t) => sum + (t.duration_minutes ?? 0), 0),
      members: members.map((m) => ({ user_id: m.user_id, name: m.name, count: m.count })),
    };
  }

  private rooms(open: TaskDto[], now: Date): DashboardRoom[] {
    const rows = new Map<string, DashboardRoom>();
    for (const t of open) {
      if (t.is_paused || t.is_done || (t.room_id == null && (!t.room || t.room === 'alle'))) continue;
      const key = `${t.room}|${t.room_id ?? ''}`;
      const row = rows.get(key) ?? { room: t.room, room_id: t.room_id ?? null, room_name: t.room_name ?? null, room_icon: t.room_icon ?? null,
        open: 0, overdue: 0, due_today: 0, next_in_days: null };
      row.open += 1;
      if (t.due_date) {
        const d = daysUntil(t.due_date, now);
        if (d < 0) row.overdue += 1;
        else if (d === 0) row.due_today += 1;
        else if (row.next_in_days === null || d < row.next_in_days) row.next_in_days = d;
      }
      rows.set(key, row);
    }
    return [...rows.values()];
  }

  private shopping(): Observable<DashboardShopping> {
    return this.provider.getShoppingLists().pipe(
      switchMap((all) => {
        const lists = all.filter((l) => !l.archived).sort((a, b) => b.updated_at.localeCompare(a.updated_at) || Number(a.id) - Number(b.id));
        const last = lists[0] ?? null;
        const base: DashboardShopping = {
          lists: lists.map((l) => ({ id: l.id, name: l.name, icon: l.icon, open_items: l.item_count - l.checked_count, updated_at: l.updated_at })),
          list_count: lists.length,
          open_items: lists.reduce((sum, l) => sum + l.item_count - l.checked_count, 0),
          last_used_id: last?.id ?? null,
          last_used_preview: [],
          default_list_id: [...lists].sort((a, b) => Number(a.id) - Number(b.id))[0]?.id ?? null,
        };
        if (!last || last.item_count === last.checked_count) return of(base);
        return this.provider.getShopping(last.id).pipe(
          map((data) => ({ ...base, last_used_preview: data.items.filter((i) => !i.is_checked).slice(-4).reverse().map((i) => i.name) })),
        );
      }),
    );
  }

  private pantry(): Observable<DashboardPantry> {
    return forkJoin({ overview: this.pantryApi.overview(), lists: this.provider.getShoppingLists() }).pipe(
      switchMap(({ overview, lists }) => {
        const counts = Object.fromEntries(PANTRY_ORDER.map((k) => [k, 0])) as Record<PantryAlert, number>;
        const flagged = overview.products
          .filter((p) => !p.is_archived)
          .map((p) => ({ p, states: [p.expiry_state, p.stock_state].filter((s): s is PantryAlert => PANTRY_ORDER.includes(s as PantryAlert)) }))
          .filter((row) => row.states.length);
        for (const row of flagged) for (const s of row.states) counts[s] += 1;
        flagged.sort((a, b) => Math.min(...a.states.map((s) => PANTRY_ORDER.indexOf(s))) - Math.min(...b.states.map((s) => PANTRY_ORDER.indexOf(s)))
          || (a.p.next_expiry?.date ?? '9999').localeCompare(b.p.next_expiry?.date ?? '9999') || a.p.name.localeCompare(b.p.name, 'de'));
        const active = lists.filter((l) => !l.archived);
        const onList$ = active.length ? forkJoin(active.map((l) => this.provider.getShopping(l.id).pipe(catchError(() => of(null))))) : of([]);
        return onList$.pipe(map((all) => {
          const open = new Set(all.flatMap((d) => (d?.items ?? []).filter((i) => !i.is_checked).map((i) => i.name.toLocaleLowerCase('de'))));
          return {
            counts,
            items: flagged.slice(0, 6).map(({ p, states }) => ({ id: p.id, name: p.name, states, total_text: p.total_text, next_expiry: p.next_expiry,
              locations: p.locations, on_list: open.has(p.name.toLocaleLowerCase('de')) })),
            flagged: flagged.length,
            products: overview.products.filter((p) => !p.is_archived).length,
            warn_days: overview.warn_days,
            can_manage: overview.can_manage,
          };
        }));
      }),
    );
  }

  private inventory(now: Date): Observable<DashboardInventory> {
    return forkJoin({ overview: this.inventoryApi.overview(), items: this.inventoryApi.items() }).pipe(
      map(({ overview, items }) => {
        const plans = overview.maintenance.filter((m) => daysUntil(m.next_due, now) <= MAINTENANCE_DAYS);
        return {
          maintenance: plans.slice(0, 5).map((m) => ({ ...m, days: daysUntil(m.next_due, now) })),
          overdue: plans.filter((m) => daysUntil(m.next_due, now) < 0).length,
          upcoming: plans.filter((m) => daysUntil(m.next_due, now) >= 0).length,
          coverages: overview.coverages.slice(0, 5),
          coverage_count: overview.coverages.length,
          items: items.length,
          maintenance_days: MAINTENANCE_DAYS,
          coverage_days: 60,
        };
      }),
    );
  }
}
