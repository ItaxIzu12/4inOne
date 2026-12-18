import { Injectable, inject } from '@angular/core';
import { Observable, of, throwError } from 'rxjs';
import { ReisenApi } from '../../../features/travel/data/travel-api.service';
import type { BudgetCategory, Trip, TripBooking } from '../../../features/travel/data/travel-api.service';
import { bookingTitle } from '../../../features/travel/shared/booking-logic';
import { SuggestionActionKey, SuggestionDto, SuggestionResult } from './suggestions-api.service';

/** Wie backend connections/suggestions.py PACKING_LEAD_DAYS. */
const PACKING_LEAD_DAYS = 7;
const COST_KINDS: Partial<Record<TripBooking['kind'], BudgetCategory>> = { FLIGHT: 'FLUEGE', STAY: 'UNTERKUNFT' };

function today(): string {
  return new Date().toLocaleDateString('sv-SE');
}
function money(amount: string, currency: string): string {
  return `${Number(amount).toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${currency}`;
}

/**
 * Vorschläge zur Reise in der Demo (Travel TC2, 18.12.2026): dieselben Regeln wie das Backend für Packliste und
 * gebuchte Kosten, berechnet aus den Demo-Reisedaten, nur im Browser. Haushalt und Sparziel schlägt die Demo nicht vor
 * (die Regeln brauchen echte Monatsbudgets und Haushaltsmitglieder). „Ausblenden“ gilt bis zum Neuladen.
 */
@Injectable()
export class DemoSuggestionsApi {
  private readonly reisen = inject(ReisenApi);
  private readonly dismissed = new Set<string>();

  private sync<T>(source: Observable<T>, fallback: T): T {
    let value = fallback;
    source.subscribe({ next: (v) => (value = v), error: () => undefined });
    return value;
  }

  private trip(id: number): Trip | undefined {
    return this.sync(this.reisen.trips(), [] as Trip[]).find((t) => t.id === id);
  }

  private compute(trip: Trip): SuggestionDto[] {
    if (trip.status === 'DONE' || trip.status === 'CANCELLED' || !trip.start_date) return [];
    if (trip.my_role !== 'OWNER' && trip.my_role !== 'EDITOR') return [];
    const ref = { id: trip.id, title: trip.title };
    const out: SuggestionDto[] = [];
    const days = Math.round((Date.parse(`${trip.start_date}T12:00`) - Date.parse(`${today()}T12:00`)) / 86_400_000);
    if (days >= 0 && days <= PACKING_LEAD_DAYS && !this.sync(this.reisen.packingItems(trip.id), []).length) {
      const when = days === 0 ? 'heute' : days === 1 ? 'morgen' : `in ${days} Tagen`;
      out.push({ key: `trip:${trip.id}:packing`, kind: 'TRIP_PACKING', title: 'Packliste anlegen', trip: ref, detail: {},
        reason: `„${trip.title}“ beginnt ${when}, und die Packliste ist noch leer.`,
        actions: [{ action: 'open_packing', label: 'Packliste öffnen', navigate: true }] });
    }
    const captured = new Set(this.sync(this.reisen.expenses(trip.id), []).map((e) => e.booking).filter((id) => id != null));
    for (const b of this.sync(this.reisen.bookings(trip.id), [])) {
      const category = COST_KINDS[b.kind];
      if (!category || (b.status !== 'BOOKED' && b.status !== 'CONFIRMED') || !b.cost_currency || !(Number(b.cost_amount) > 0)) continue;
      if (captured.has(b.id) || (b.visibility === 'PRIVATE' && !b.mine)) continue;
      const label = bookingTitle(b);
      out.push({
        key: `trip:${trip.id}:bookingcost:${b.id}`, kind: 'TRIP_BOOKING_COST', trip: ref,
        title: `„${label}“ als Ausgabe erfassen`,
        reason: `${b.kind === 'FLIGHT' ? 'Der Flug' : 'Die Unterkunft'} ist gebucht und kostet ${money(b.cost_amount!, b.cost_currency)}, steht aber noch nicht in den Reiseausgaben. Erfasst zählt sie im Budget und in „Wer schuldet wem“.`,
        actions: [
          { action: 'create_expense', label: 'Ich habe bezahlt – erfassen' },
          { action: 'open_budget', label: 'Im Budget ansehen', navigate: true },
        ],
        detail: { booking_id: b.id, amount: b.cost_amount, currency: b.cost_currency, category, title: label.slice(0, 120) },
      });
    }
    return out.filter((s) => !this.dismissed.has(s.key));
  }

  forTrip(tripId: number): Observable<SuggestionDto[]> {
    const trip = this.trip(tripId);
    return trip ? of(this.compute(trip)) : throwError(() => ({ status: 404 }));
  }

  private current(key: string): SuggestionDto | undefined {
    const trip = this.trip(Number(key.split(':')[1]));
    return trip ? this.compute(trip).find((s) => s.key === key) : undefined;
  }

  accept(key: string, action: SuggestionActionKey): Observable<SuggestionResult> {
    const s = this.current(key);
    if (!s) return throwError(() => ({ status: 404, error: { detail: 'Dieser Vorschlag gilt nicht mehr.' } }));
    const offered = s.actions.find((a) => a.action === action);
    if (!offered || offered.navigate || action !== 'create_expense') {
      return throwError(() => ({ status: 400, error: { detail: 'Diese Aktion passt nicht zu diesem Vorschlag.' } }));
    }
    const d = s.detail as { booking_id: number; amount: string; currency: TripBooking['cost_currency']; category: BudgetCategory; title: string };
    const expense = this.sync(
      this.reisen.saveExpense({ trip: s.trip.id, title: d.title, amount: d.amount, currency: d.currency || undefined, date: today(),
        category: d.category, kind: 'EXPENSE', paid_by: 1, booking: d.booking_id }),
      null,
    );
    if (!expense) return throwError(() => ({ status: 400, error: { detail: 'Die Ausgabe ließ sich nicht erfassen.' } }));
    return of({ detail: `„${expense.title}“ ist als Reiseausgabe erfasst.`, expense_id: expense.id });
  }

  dismiss(key: string): Observable<void> {
    if (!this.current(key)) return throwError(() => ({ status: 404 }));
    this.dismissed.add(key);
    return of(undefined);
  }
}
