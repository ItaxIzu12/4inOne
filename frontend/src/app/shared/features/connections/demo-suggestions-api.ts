import { Injectable, inject } from '@angular/core';
import { Observable, of, throwError } from 'rxjs';
import { ReisenApi } from '../../../features/travel/data/travel-api.service';
import type { BudgetCategory, Trip, TripBooking } from '../../../features/travel/data/travel-api.service';
import { bookingTitle } from '../../../features/travel/shared/booking-logic';
import { localParts } from '../../../features/travel/shared/trip-time';
import { HomeLinksApi, TripPrepState } from './home-links-api.service';
import { SuggestionActionKey, SuggestionDto, SuggestionResult } from './suggestions-api.service';

/** Wie backend connections/suggestions.py PACKING_LEAD_DAYS. */
const PACKING_LEAD_DAYS = 7;
/** Wie backend connections/suggestions.py HOME_PREP_LEAD_DAYS (Travel TC6). */
const HOME_PREP_LEAD_DAYS = 7;
const COST_KINDS: Partial<Record<TripBooking['kind'], BudgetCategory>> = { FLIGHT: 'FLUEGE', STAY: 'UNTERKUNFT' };

function today(): string {
  return new Date().toLocaleDateString('sv-SE');
}
function germanDate(iso: string): string {
  const [y, m, d] = iso.split('-');
  return `${d}.${m}.${y}`;
}
function money(amount: string, currency: string): string {
  return `${Number(amount).toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${currency}`;
}

/**
 * Vorschläge zur Reise in der Demo (Travel TC2/TC3/TC6, 18.12.2026): dieselben Regeln wie das Backend für Packliste,
 * gebuchte Kosten, Check-in-Aufgaben und „Zuhause vorbereiten“ (über die Demo der Vorbereitung), berechnet aus den Demo-Reisedaten, nur im Browser. Haushalt und Sparziel schlägt die Demo nicht vor
 * (die Regeln brauchen echte Monatsbudgets und Haushaltsmitglieder). „Ausblenden“ gilt bis zum Neuladen.
 */
@Injectable()
export class DemoSuggestionsApi {
  private readonly reisen = inject(ReisenApi);
  private readonly homeLinks = inject(HomeLinksApi);
  private readonly dismissed = new Set<string>();
  /** Wie backend TripCheckinTask: je Flug höchstens einmal angelegt, danach nie wieder vorgeschlagen. */
  private readonly checkinDone = new Set<number>();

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
    if (days >= 0 && days <= HOME_PREP_LEAD_DAYS) {
      const prep = this.sync<TripPrepState | null>(this.homeLinks.tripPreparation(trip.id), null);
      if (prep?.available && !prep.templates.some((t) => t.task)) {
        const recommended = prep.templates.filter((t) => t.recommended);
        const when = days === 0 ? 'heute' : days === 1 ? 'morgen' : `in ${days} Tagen`;
        const length = trip.end_date ? Math.round((Date.parse(`${trip.end_date}T12:00`) - Date.parse(`${trip.start_date}T12:00`)) / 86_400_000) + 1 : 1;
        out.push({
          key: `trip:${trip.id}:homeprep`, kind: 'TRIP_HOME_PREP', trip: ref, title: 'Zuhause vor der Abreise vorbereiten',
          reason: `„${trip.title}“ beginnt ${when}, und für deinen Haushalt ist noch nichts vorbereitet. Empfohlen für ${length} ${length === 1 ? 'Tag' : 'Tage'}: ${recommended.map((t) => t.title).join(', ')} – jeweils als Haushaltsaufgabe, fällig vor der Abreise.`,
          actions: [
            { action: 'create_home_prep', label: `${recommended.length} empfohlene anlegen` },
            { action: 'open_home_prep', label: 'Selbst auswählen', navigate: true },
          ],
          detail: { templates: recommended.map((t) => t.key) },
        });
      }
    }
    const openTasks = this.sync(this.reisen.tasks(trip.id), []).filter((t) => t.status === 'OPEN');
    const now = Date.now();
    for (const b of this.sync(this.reisen.bookings(trip.id), [])) {
      if (b.kind !== 'FLIGHT' || b.visibility !== 'TRIP' || b.status === 'CANCELLED' || !b.checkin_opens_at || b.checked_in_at) continue;
      if (this.checkinDone.has(b.id) || Date.parse(b.starts_at) <= now) continue;
      const opens = localParts(b.checkin_opens_at, b.start_tz || Intl.DateTimeFormat().resolvedOptions().timeZone);
      if (openTasks.some((t) => t.due_date === opens.date && t.title.toLowerCase().includes('check-in'))) continue;
      const label = bookingTitle(b);
      const already = Date.parse(b.checkin_opens_at) <= now ? 'ist schon offen' : `öffnet am ${germanDate(opens.date)} um ${opens.time} Uhr`;
      out.push({
        key: `trip:${trip.id}:checkin:${b.id}`, kind: 'TRIP_CHECKIN_TASK', trip: ref,
        title: `Check-in für „${label}“ vormerken`,
        reason: `Der Online-Check-in ${already} (Ortszeit Abflug). Als Reiseaufgabe steht er in der Vorbereitung und am Tag unter „Heute“ – für alle, die mitreisen.`,
        actions: [
          { action: 'create_task', label: 'Als Aufgabe anlegen' },
          { action: 'open_bookings', label: 'Flug ansehen', navigate: true },
        ],
        detail: { booking_id: b.id, title: `Online-Check-in: ${label}`.slice(0, 120), due_date: opens.date, due_time: opens.time,
          note: `Öffnet ${opens.time} Uhr Ortszeit Abflug${b.airline ? ` · ${b.airline}` : ''}`.slice(0, 240) },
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
    if (!offered || offered.navigate || !['create_expense', 'create_task', 'create_home_prep'].includes(action)) {
      return throwError(() => ({ status: 400, error: { detail: 'Diese Aktion passt nicht zu diesem Vorschlag.' } }));
    }
    if (action === 'create_home_prep') {
      const keys = (s.detail as { templates: string[] }).templates;
      const state = this.sync<TripPrepState | null>(this.homeLinks.createTripPreparation(s.trip.id, keys.map((key) => ({ key }))), null);
      const created = (state?.results ?? []).filter((r) => r.status === 'created');
      if (!state) return throwError(() => ({ status: 400, error: { detail: 'Die Aufgaben ließen sich nicht anlegen.' } }));
      const what = created.length === 1 ? 'Eine Aufgabe' : `${created.length} Aufgaben`;
      return of({ detail: `${what} für deinen Haushalt angelegt – sie ${created.length === 1 ? 'steht' : 'stehen'} auch unter „Zuhause vorbereiten“.`,
        household_task_ids: created.map((r) => Number(r.task)) });
    }
    if (action === 'create_task') {
      const t = s.detail as { booking_id: number; title: string; due_date: string; due_time: string; note: string };
      const task = this.sync(this.reisen.saveTask({ trip: s.trip.id, title: t.title, due_date: t.due_date, due_time: t.due_time,
        note: t.note, assignee: 1 }), null);
      if (!task) return throwError(() => ({ status: 400, error: { detail: 'Die Aufgabe ließ sich nicht anlegen.' } }));
      this.checkinDone.add(t.booking_id);
      return of({ detail: `„${task.title}“ steht jetzt in der Vorbereitung, fällig am ${germanDate(t.due_date)}.`, trip_task_id: task.id });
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
