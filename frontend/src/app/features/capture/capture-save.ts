import { Injectable, inject } from '@angular/core';
import { Observable, catchError, concatMap, from, last, map, of, throwError, toArray } from 'rxjs';
import { newClientId, SubmissionKey } from '../../shared/utils/idempotency';
import type { QuickAddItem } from '../../shared/features/navigation/quick-add';
import { FinanceTransaction, PrivateFinanceApi, euros } from '../finance/data/private-finance-api.service';
import { HaushaltApiService, Id, ShoppingItemDto, ShoppingListDto, ShoppingOverviewDto, TaskInput } from '../household/data/household-api.service';
import { HAUSHALT_DATA_PROVIDER } from '../household/data/household-data-provider';
import { OrganisationApi } from '../organization/data/organization-api.service';
import { browserTimezone } from '../organization/shared/calendar-logic';
import { eventTimes, isTimesError } from '../organization/shared/event-form-logic';
import { escapeMarkdown } from '../organization/shared/note-format';
import { addDays } from '../organization/shared/org-overview-logic';
import { ReisenApi, Trip } from '../travel/data/travel-api.service';
import { CaptureDraft } from './capture-logic';

/** Wohin eine Aufgabe gehört. Ohne Auswahl bleibt sie persönlich – geteilt wird nur ausdrücklich. */
export type TaskPlace = { kind: 'me' } | { kind: 'household' } | { kind: 'trip'; trip: Pick<Trip, 'id' | 'title'> | null };
interface SaveContext {
  category: number;
  shopping: ShoppingOverviewDto | null;
  place: TaskPlace;
}

export interface Saved {
  area: QuickAddItem['tone'];
  message: string;
  /** Nimmt genau das zurück, was dieses Erfassen geändert hat. */
  undo: () => Observable<unknown>;
}

/** Anfang des Textes für die Meldung, wenn die Notiz keinen Titel hat */
const excerpt = (text: string): string => {
  const line = text.trim().split('\n')[0].trim();
  return line.length > 40 ? `${line.slice(0, 40).trimEnd()} …` : line;
};
/** Schon weg (woanders gelöscht) zählt als zurückgenommen. */
const gone = (request: Observable<unknown>): Observable<unknown> =>
  request.pipe(catchError((e) => ((e as { status?: number } | null)?.status === 404 ? of(null) : throwError(() => e))));

/**
 * Speichert, was die Schnellerfassung erkannt hat, über die vorhandene Schnittstelle des Bereichs (D42) – mit dessen
 * Rechten und Prüfungen. Dieselbe Absendung noch einmal, etwa nach einem Verbindungsfehler, ergibt nur einen Eintrag.
 * Gehört zum Dialog, damit in der Demo die Demo-Daten greifen.
 */
@Injectable()
export class CaptureSave {
  private readonly finance = inject(PrivateFinanceApi);
  private readonly organisation = inject(OrganisationApi);
  // Einstellungen und Profil liegen außerhalb der Bereichs-Routen und haben nur die echte Schnittstelle
  private readonly household = inject(HAUSHALT_DATA_PROVIDER, { optional: true }) ?? inject(HaushaltApiService);
  private readonly travel = inject(ReisenApi);
  private readonly submission = new SubmissionKey();
  private clientIds = new Map<string, string>();

  /** Ohne Angabe die Standardliste */
  shopping(list: Id | null = null): Observable<ShoppingOverviewDto> {
    return this.household.getShopping(list);
  }
  lists(): Observable<ShoppingListDto[]> {
    return this.household.getShoppingLists();
  }

  /** Laufende und kommende Reisen, deren Inhalt ich ändern darf (wie reisen/access.py). */
  trips(): Observable<Trip[]> {
    return this.travel.trips('upcoming').pipe(map((trips) => trips.filter((t) => t.my_role === 'OWNER' || t.my_role === 'EDITOR')));
  }

  save(draft: CaptureDraft, context: SaveContext): Observable<Saved> {
    return this.request(draft, context).pipe(
      map((saved) => {
        this.submission.reset();
        this.clientIds.clear();
        return saved;
      }),
    );
  }

  private request(draft: CaptureDraft, context: SaveContext): Observable<Saved> {
    const title = draft.title;
    switch (draft.kind) {
      case 'expense':
      case 'income': {
        const type = draft.kind === 'income' ? 'INCOME' : 'EXPENSE';
        const payload = { amount: draft.amount, type, category: context.category, refund_of: null, date: draft.date, note: title, currency: 'EUR', recurring: false };
        return this.finance.save('transactions', payload, undefined, this.submission.for(payload)).pipe(
          map((created) => ({
            area: 'finance' as const,
            message: `${type === 'INCOME' ? 'Einnahme' : 'Ausgabe'} eingetragen: ${title ? `${title}, ` : ''}${euros(draft.amount)}.`,
            undo: () => gone(this.finance.delete('transactions', (created as FinanceTransaction).id)),
          })),
        );
      }
      case 'event': {
        const zone = browserTimezone();
        const day = draft.date!;
        // „22–1 Uhr“ endet am nächsten Tag
        const end = draft.endTime && draft.time && draft.endTime <= draft.time ? addDays(day, 1) : '';
        const times = eventTimes({ date: day, all_day: !draft.time, start_time: draft.time ?? '', end_date: end, end_time: draft.endTime ?? '', timezone: zone });
        if (isTimesError(times)) return throwError(() => new Error(times.message));
        const payload = { title, description: '', location: '', category: 'sonstiges' as const, ...times, timezone: zone, recurrence: '' as const, calendar: null, shared_with: [] };
        return this.organisation.saveEvent(payload, undefined, this.submission.for(payload)).pipe(
          map(({ id }) => ({ area: 'organisation' as const, message: `Termin eingetragen: ${title}.`, undo: () => gone(this.organisation.remove('event', id)) })),
        );
      }
      case 'task': {
        if (context.place.kind !== 'me') return this.sharedTask(draft, context.place);
        const payload = { title, due_date: draft.date, due_time: draft.time };
        return this.organisation.saveTask(payload, undefined, this.submission.for(payload)).pipe(
          map(({ id }) => ({ area: 'organisation' as const, message: `Aufgabe eingetragen: ${title}.`, undo: () => gone(this.organisation.remove('task', id)) })),
        );
      }
      case 'note': {
        const payload = { title, body: escapeMarkdown(draft.body ?? '') };
        return this.organisation.saveNote(payload, undefined, this.submission.for(payload)).pipe(
          map(({ id }) => ({ area: 'organisation' as const, message: `Notiz eingetragen: ${title || excerpt(draft.body ?? '')}.`, undo: () => gone(this.organisation.removeNote(id)) })),
        );
      }
      case 'shopping':
        return this.addToList(draft, context.shopping!);
    }
  }

  /** Haushalt und Reise legen ihre Aufgaben selbst an, mit ihren Rechten; zuständig ist zuerst niemand. */
  private sharedTask(draft: CaptureDraft, place: Exclude<TaskPlace, { kind: 'me' }>): Observable<Saved> {
    const base = { title: draft.title, due_date: draft.date, due_time: draft.time };
    if (place.kind === 'trip') {
      const payload = { ...base, trip: place.trip!.id };
      return this.travel.saveTask(payload, undefined, this.submission.for(payload)).pipe(
        map(({ id }) => ({ area: 'travel' as const, message: `Aufgabe für „${place.trip!.title}“ eingetragen: ${draft.title}.`, undo: () => gone(this.travel.removeTask(id)) })),
      );
    }
    const payload: TaskInput = { ...base, description: '', assigned_to: null, effort: 1, room: '', duration_minutes: null, priority: 'mittel', rotate: false, rotation_member_ids: [] };
    return this.household.createTask(payload, this.submission.for(payload)).pipe(
      map(({ id }) => ({ area: 'household' as const, message: `Aufgabe im Haushalt eingetragen: ${draft.title}.`, undo: () => gone(this.household.deleteTask(id)) })),
    );
  }

  /** Steht ein Artikel schon offen auf der Liste, übernimmt der Haushalt nur die Menge. Rückgängig darf ihn dann nicht löschen. */
  private addToList(draft: CaptureDraft, overview: ShoppingOverviewDto): Observable<Saved> {
    const before = new Map(overview.items.map((item) => [item.id, item]));
    return from(draft.items).pipe(
      concatMap((item, index) => {
        const key = `${overview.list.id}|${index}|${item.name}|${item.quantity}`;
        const clientId = this.clientIds.get(key) ?? newClientId();
        this.clientIds.set(key, clientId);
        return this.household
          .createItem({ name: item.name, quantity: item.quantity, section: null, shopping_list: overview.list.id, client_id: clientId })
          .pipe(map((saved) => ({ saved, isNew: saved.client_id === clientId })));
      }),
      toArray(),
      map((results) => {
        const added = results.filter((r) => r.isNew).map((r) => r.saved);
        const changed = results.filter((r) => !r.isNew).flatMap((r) => before.get(r.saved.id) ?? []).filter((old) => results.some((r) => r.saved.id === old.id && r.saved.quantity !== old.quantity));
        const names = (added.length ? added : results.map((r) => r.saved)).map((i) => i.name).join(', ');
        return {
          area: 'household' as const,
          message: added.length ? `Auf „${overview.list.name}“: ${names}.` : `${names}: steht schon auf „${overview.list.name}“${changed.length ? ', Menge geändert' : ''}.`,
          undo: () => this.takeBack(added, changed),
        };
      }),
    );
  }

  private takeBack(added: ShoppingItemDto[], changed: ShoppingItemDto[]): Observable<unknown> {
    const steps = [
      ...added.map((item) => () => gone(this.household.deleteItem(item.id))),
      ...changed.map((old) => () => gone(this.household.updateItem(old.id, { quantity: old.quantity, amount: old.amount, unit: old.unit }))),
    ];
    return from(steps).pipe(concatMap((step) => step()), last(null, null));
  }
}
