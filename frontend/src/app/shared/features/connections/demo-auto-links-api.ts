import { DEMO_RATES } from '../../../core/fx/fx.service';
import { Injectable, Injector, inject } from '@angular/core';
import { Observable, of, throwError } from 'rxjs';
import { HAUSHALT_DATA_PROVIDER } from '../../../features/household/data/household-data-provider';
import { FolderEntryDto } from '../../../features/household/data/household-api.service';
import { PrivateFinanceApi } from '../../../features/finance/data/private-finance-api.service';
import { ConnectionsApi } from './connections-api.service';
import { ReisenApi } from '../../../features/travel/data/travel-api.service';
import { HomeRegion } from '../../../core/region/home-region';
import { TRANSPORT_LABELS, workdays } from '../../../features/travel/shared/travel-logic';

/** Reiseart wie im Backend (reisen.models.Trip.TravelType) – für „Städtereise · Zug“ am Reisebalken. */
const TRAVEL_TYPE_LABEL: Record<string, string> = {
  CITY_TRIP: 'Städtereise', BEACH: 'Strandurlaub', BUSINESS: 'Geschäftsreise', ROAD_TRIP: 'Roadtrip',
  ACTIVE: 'Aktivurlaub', WINTER: 'Wintersport', FAMILY: 'Familienreise', GENERAL: 'Allgemein',
};
import {
  AutoPreview,
  ContractFacts,
  HOUSEHOLD_TASKS_PREVIEW,
  contractFinance,
  contractLeadDay,
  contractReminder,
  contractReminderDay,
  deDate,
  deviceMaintenance,
  savingsReminder,
  savingsReminderDay,
  tripCalendar,
  tripFinance,
  tripBudgetInEur,
  tripItinerary,
  tripAbsence,
} from './auto-link-rules';
import { AutoKind, AutoLinkState, AutoSourceType, AutoStatus, DerivedCalendarItem, HouseholdAbsence, LinkedHouseholdTask } from './auto-links-api.service';

interface DemoLink {
  id: number;
  kind: AutoKind;
  source: string;
  status: AutoStatus;
}

const KINDS_FOR: Record<AutoSourceType, AutoKind[]> = {
  CONTRACT: ['CONTRACT_FINANCE', 'CONTRACT_REMINDER'],
  DEVICE: ['DEVICE_MAINTENANCE'],
  TRIP: ['TRIP_CALENDAR', 'TRIP_ITINERARY', 'TRIP_FINANCE', 'TRIP_ABSENCE'],
  SAVINGS_GOAL: ['SAVINGS_REMINDER'],
  PAYMENT_RULE: ['PAYMENT_CALENDAR'],
  HOUSEHOLD: ['HOUSEHOLD_TASKS'],
};
const LABEL: Record<AutoKind, string> = {
  CONTRACT_FINANCE: 'Vertrag in Finanzen planen',
  CONTRACT_REMINDER: 'Kündigungserinnerung',
  DEVICE_MAINTENANCE: 'Wartungserinnerung',
  TRIP_CALENDAR: 'Reisezeitraum im Kalender',
  TRIP_ITINERARY: 'Tagesablauf im Kalender',
  TRIP_FINANCE: 'Reisebudget in Finanzen planen',
  SAVINGS_REMINDER: 'Sparziel-Erinnerung',
  HOUSEHOLD_TASKS: 'Haushaltsaufgaben in Organisation',
  PAYMENT_CALENDAR: 'Zahlungstermine im Kalender',
  TRIP_ABSENCE: 'Abwesenheit im Haushalt',
};
function isoDay(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
/** Der Demo-Haushalt (wie core/household/demo-household-api.service.ts). */
export const DEMO_HOUSEHOLD_ID = 1;

/**
 * Demo der Connection Engine V2 (nur unter /demo, nur im Browser): dieselben Regeln wie das Backend
 * (auto-link-rules.ts), Quellen live aus den anderen Demo-Bereichen. Vorab verbunden, damit man die Wirkung sieht:
 * Internet & Telefon (Finanzen + Kündigungserinnerung), Heizung (Wartung), Berlin-Reise (Kalender).
 */
@Injectable()
export class DemoAutoLinksApi {
  // lazy, damit sich die Demo-Dienste nicht gegenseitig im Konstruktor brauchen (Finanzen fragt umgekehrt hier an)
  private readonly injector = inject(Injector);
  private nextId = 10;
  private links: DemoLink[] = [
    { id: 1, kind: 'CONTRACT_FINANCE', source: 'demo-folder-10', status: 'ACTIVE' },
    { id: 2, kind: 'CONTRACT_REMINDER', source: 'demo-folder-10', status: 'ACTIVE' },
    { id: 3, kind: 'DEVICE_MAINTENANCE', source: 'demo-folder-2', status: 'ACTIVE' },
    { id: 4, kind: 'TRIP_CALENDAR', source: '1', status: 'ACTIVE' },
    { id: 5, kind: 'TRIP_ITINERARY', source: '1', status: 'ACTIVE' },
  ];

  // ---------- Quellen aus den anderen Demo-Bereichen (synchron: Demo-Observables liefern sofort) ----------
  private sync<T>(source: Observable<T>, fallback: T): T {
    let value = fallback;
    source.subscribe({ next: (v) => (value = v), error: () => undefined });
    return value;
  }
  private folder(): FolderEntryDto[] {
    return this.sync(this.injector.get(HAUSHALT_DATA_PROVIDER).getFolder(), []);
  }
  private trips() {
    return this.sync(this.injector.get(ReisenApi).trips(), []);
  }
  private tripEvents(tripId: number) {
    return this.sync(this.injector.get(ReisenApi).events(tripId), []);
  }
  private goals() {
    const d = new Date();
    return this.sync(this.injector.get(PrivateFinanceApi).goals(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`), []);
  }
  private finance() {
    return this.injector.get(PrivateFinanceApi);
  }
  /** Wie backend payment_next_day: nächster offener Tag einer Regel oder ein Grund. */
  private paymentNext(source: string): AutoPreview | null {
    const rule = this.sync(this.finance().rules(), []).find((r) => String(r.id) === source);
    if (!rule) return null;
    if (!rule.active) return { preview: '', problem: 'Die wiederkehrende Zahlung ist pausiert.' };
    const today = isoDay(new Date());
    const until = new Date();
    until.setDate(until.getDate() + 400);
    const next = this.sync(this.finance().occurrences(today, isoDay(until)), [])
      .find((o) => o.rule === rule.id && (o.status === 'planned' || o.status === 'due'));
    if (!next) return { preview: '', problem: 'Es steht keine Zahlung mehr an (Ende erreicht oder Vertrag beendet).' };
    return {
      preview: `Organisation › Kalender: „Zahlung: ${rule.title}“ an jedem Fälligkeitstag, nächster am ${deDate(next.date)} — nur ein Hinweis, gebucht wird erst beim Bestätigen in Finanzen.`,
      problem: '',
    };
  }
  /** Wie backend linked_trip_spending: verknüpfte Ausgaben minus Erstattungen, nie unter 0. */
  private linkedTripSpending(tripId: string): number {
    const linked = this.sync(this.injector.get(ConnectionsApi).summary('TRIP', [tripId]), {} as Record<string, { type: string; id: number | string }[]>)[tripId] ?? [];
    const ids = new Set(linked.filter((o) => o.type === 'TRANSACTION').map((o) => String(o.id)));
    if (!ids.size) return 0;
    let total = 0;
    for (const tx of this.sync(this.finance().transactions(), [])) {
      if (!ids.has(String(tx.id))) continue;
      if (tx.type === 'EXPENSE') total += Number(tx.amount);
      else if (tx.type === 'REFUND') total -= Number(tx.amount);
    }
    return Math.max(0, total);
  }
  private facts(e: FolderEntryDto): ContractFacts {
    return {
      name: e.name, cost: e.cost ?? null, billing_cycle: e.billing_cycle ?? 'MONTHLY', start_date: e.start_date ?? null,
      end_date: e.end_date ?? null, notice_period_days: e.notice_period_days ?? null, notice_period_months: e.notice_period_months ?? null, status: e.effective_status ?? e.status,
      cost_visible: e.cost_visible !== false, auto_renewal: !!e.auto_renewal,
      next_cost: e.next_cost ?? null, next_cost_from: e.next_cost_from ?? null, reminder_lead_days: e.reminder_lead_days ?? 14,
    };
  }
  private describe(kind: AutoKind, source: string): AutoPreview | null {
    switch (kind) {
      case 'CONTRACT_FINANCE':
      case 'CONTRACT_REMINDER': {
        const e = this.folder().find((x) => String(x.id) === source && x.kind === 'vertrag');
        return e ? (kind === 'CONTRACT_FINANCE' ? contractFinance(this.facts(e)) : contractReminder(this.facts(e))) : null;
      }
      case 'DEVICE_MAINTENANCE': {
        const e = this.folder().find((x) => String(x.id) === source && x.kind === 'geraet');
        return e ? deviceMaintenance(e.name, e.maintenance_due_date ?? null, e.status) : null;
      }
      case 'TRIP_CALENDAR': {
        const t = this.trips().find((x) => String(x.id) === source);
        return t ? tripCalendar(t.title, t.start_date, t.end_date, t.status, t.free_cancellation_until ?? null) : null;
      }
      case 'TRIP_ITINERARY': {
        const t = this.trips().find((x) => String(x.id) === source);
        return t ? tripItinerary(t.status, this.tripEvents(t.id).length) : null;
      }
      case 'TRIP_FINANCE': {
        const t = this.trips().find((x) => String(x.id) === source);
        return t ? tripFinance(t.title, t.start_date, t.status, t.budget_amount, t.currency, t.my_role === 'OWNER', demoRateToEur(t.currency)) : null;
      }
      case 'TRIP_ABSENCE': {
        const t = this.trips().find((x) => String(x.id) === source);
        return t ? tripAbsence(t.start_date, t.end_date, t.status) : null;
      }
      case 'SAVINGS_REMINDER': {
        const g = this.goals().find((x) => String(x.id) === source);
        return g ? savingsReminder(g.title, g.target_date, g.plan_end_month) : null;
      }
      case 'HOUSEHOLD_TASKS':
        return source === String(DEMO_HOUSEHOLD_ID) ? HOUSEHOLD_TASKS_PREVIEW : null;
      case 'PAYMENT_CALENDAR':
        return this.paymentNext(source);
    }
  }
  private state(kind: AutoKind, source: string, link: DemoLink | undefined): AutoLinkState {
    const d = this.describe(kind, source) ?? { preview: '', problem: '' };
    return {
      kind, label: LABEL[kind], link_id: link?.id ?? null, status: link?.status ?? null, preview: d.preview, problem: d.problem,
      available: !(
        (kind === 'CONTRACT_FINANCE' && d.problem.startsWith('Den Betrag hat jemand anderes')) ||
        (kind === 'TRIP_FINANCE' && d.problem.startsWith('Nur wer die Reise angelegt hat'))
      ),
    };
  }

  // ---------- API ----------
  states(sourceType: AutoSourceType, sourceId: number | string): Observable<AutoLinkState[]> {
    const kinds = KINDS_FOR[sourceType];
    const source = String(sourceId);
    if (!kinds || this.describe(kinds[0], source) === null) return throwError(() => ({ status: 404 }));
    return of(kinds.map((k) => this.state(k, source, this.links.find((l) => l.kind === k && l.source === source))));
  }
  create(kind: AutoKind, sourceId: number | string): Observable<AutoLinkState> {
    const source = String(sourceId);
    if (this.describe(kind, source) === null) return throwError(() => ({ status: 404 }));
    let link = this.links.find((l) => l.kind === kind && l.source === source);
    if (!link) {
      link = { id: this.nextId++, kind, source, status: 'ACTIVE' };
      this.links.push(link);
    }
    return of(this.state(kind, source, link));
  }
  setStatus(linkId: number, status: AutoStatus): Observable<AutoLinkState> {
    const link = this.links.find((l) => l.id === linkId);
    if (!link) return throwError(() => ({ status: 404 }));
    link.status = status;
    return of(this.state(link.kind, link.source, link));
  }
  unlink(linkId: number): Observable<void> {
    this.links = this.links.filter((l) => l.id !== linkId);
    return of(undefined);
  }
  /** Planner Phase 09: im Demo-Kalender ausgeblendete Schlüssel (wie HiddenDerivedItem; nur Anzeige). */
  private hiddenKeys = new Set<string>();
  hide(key: string, date: string): Observable<{ key: string; hidden: true }> {
    const known = this.items(date, date).some((i) => i.key === key);
    if (!known && !this.hiddenKeys.has(key)) return throwError(() => ({ status: 404, error: { detail: 'Diesen Eintrag gibt es an diesem Tag nicht (mehr).' } }));
    this.hiddenKeys.add(key);
    return of({ key, hidden: true as const });
  }
  unhide(key: string): Observable<void> {
    this.hiddenKeys.delete(key);
    return of(undefined);
  }
  calendar(start: string, end: string, includeHidden = false): Observable<DerivedCalendarItem[]> {
    const rows = this.items(start, end).map((i) => ({ ...i, hidden: this.hiddenKeys.has(i.key) }));
    return of(includeHidden ? rows : rows.filter((i) => !i.hidden));
  }
  private items(start: string, end: string): DerivedCalendarItem[] {
    const items: DerivedCalendarItem[] = [];
    const active = (kind: AutoKind) => this.links.filter((l) => l.kind === kind && l.status === 'ACTIVE').map((l) => l.source);
    const inRange = (day: string | null) => !!day && day >= start && day <= end;
    for (const e of this.folder()) {
      const id = String(e.id);
      if (e.kind === 'vertrag' && active('CONTRACT_REMINDER').includes(id)) {
        const facts = this.facts(e);
        const { day } = contractReminderDay(facts);
        if (inRange(day)) items.push(this.item(`contract:${id}`, 'CONTRACT_REMINDER', `Kündigen bis: ${e.name}`, day!, null, 'CONTRACT', e.id, 'haushalt'));
        const lead = contractLeadDay(facts, day);
        if (inRange(lead)) items.push(this.item(`contract-lead:${id}`, 'CONTRACT_REMINDER', `Kündigung vorbereiten: ${e.name} (bis ${deDate(day!)})`, lead!, null, 'CONTRACT', e.id, 'haushalt'));
        // Vertragslaufzeit (wie das Backend): Ende eines auslaufenden Vertrags
        const status = e.effective_status ?? e.status;
        const ends = e.end_date && (!e.auto_renewal || status === 'CANCELLED' || status === 'ENDED') ? e.end_date : null;
        if (inRange(ends)) items.push(this.item(`contract-end:${id}`, 'CONTRACT_REMINDER', `Vertragsende: ${e.name}`, ends!, null, 'CONTRACT', e.id, 'haushalt'));
        // Verlängerung (Planner Phase 09, wie backend renewal_day): laufend, automatische Verlängerung, Ende kommt noch
        const renews = e.auto_renewal && e.end_date && e.end_date >= isoDay(new Date()) && status !== 'CANCELLED' && status !== 'ENDED' ? e.end_date : null;
        if (inRange(renews)) items.push(this.item(`contract-renew:${id}`, 'CONTRACT_REMINDER', `Verlängert sich: ${e.name}`, renews!, null, 'CONTRACT', e.id, 'haushalt'));
      }
      if (e.kind === 'geraet' && active('DEVICE_MAINTENANCE').includes(id) && e.status !== 'RETIRED' && inRange(e.maintenance_due_date ?? null)) {
        items.push(this.item(`device:${id}`, 'DEVICE_MAINTENANCE', `Wartung: ${e.name}`, e.maintenance_due_date!, null, 'DEVICE', e.id, 'haushalt'));
      }
      // Garantieende (Planner Phase 09, wie backend warranty_day)
      if (e.kind === 'geraet' && active('DEVICE_MAINTENANCE').includes(id) && e.status !== 'RETIRED' && inRange(e.warranty_end_date ?? null)) {
        items.push(this.item(`warranty:${id}`, 'DEVICE_MAINTENANCE', `Garantie endet: ${e.name}`, e.warranty_end_date!, null, 'DEVICE', e.id, 'haushalt'));
      }
    }
    for (const t of this.trips()) {
      if (active('TRIP_CALENDAR').includes(String(t.id)) && t.status !== 'CANCELLED' && t.start_date <= end && t.end_date >= start) {
        const off = workdays(t, this.injector.get(HomeRegion).state()); // wie das Backend (TC4, E3)
        const kindOfTrip = [t.travel_type ? TRAVEL_TYPE_LABEL[t.travel_type] : '', t.transport_type ? TRANSPORT_LABELS[t.transport_type] : '', off ? (off === 1 ? '1 Werktag' : `${off} Werktage`) : ''].filter(Boolean).join(' · ');
        items.push({ ...this.item(`trip:${t.id}`, 'TRIP_CALENDAR', t.title, t.start_date, t.end_date, 'TRIP', t.id, 'reisen'), location: t.destination, context: kindOfTrip });
      }
      // Erinnerung an die kostenlose Stornierung (wie das Backend: nur, solange der Tag noch kommt)
      const cancel = t.free_cancellation_until;
      const today = new Date();
      const todayIso = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
      if (active('TRIP_CALENDAR').includes(String(t.id)) && t.status !== 'CANCELLED' && t.status !== 'DONE' && cancel && cancel >= todayIso && inRange(cancel)) {
        items.push({ ...this.item(`trip-cancel:${t.id}`, 'TRIP_CALENDAR', `Letzter Tag: ${t.accommodation.trim() || t.title} kostenlos stornieren`, cancel, null, 'TRIP', t.id, 'reisen'), context: t.title });
      }
      // Tagesablauf: nur, was es gibt – Programmpunkte mit Uhrzeit
      if (active('TRIP_ITINERARY').includes(String(t.id)) && t.status !== 'CANCELLED') {
        for (const e of this.tripEvents(t.id)) {
          const begins = new Date(e.starts_at);
          const day = `${begins.getFullYear()}-${String(begins.getMonth() + 1).padStart(2, '0')}-${String(begins.getDate()).padStart(2, '0')}`;
          if (!inRange(day)) continue;
          items.push({ ...this.item(`trip-event:${e.id}`, 'TRIP_ITINERARY', e.title, day, null, 'TRIP', t.id, 'reisen'), all_day: false, starts_at: e.starts_at, ends_at: e.ends_at, location: e.location, context: t.title });
        }
      }
    }
    for (const g of this.goals()) {
      const day = savingsReminderDay(g.target_date, g.plan_end_month);
      if (active('SAVINGS_REMINDER').includes(String(g.id)) && inRange(day)) {
        items.push(this.item(`goal:${g.id}`, 'SAVINGS_REMINDER', `Sparziel: ${g.title}`, day!, null, 'SAVINGS_GOAL', g.id, 'finanzen'));
      }
    }
    // Zahlungstermine: nur Anzeige, Quelle bleibt Finanzen (wie das Backend)
    const rules = active('PAYMENT_CALENDAR');
    if (rules.length) {
      for (const o of this.sync(this.finance().occurrences(start, end), [])) {
        if (!rules.includes(String(o.rule)) || o.status === 'skipped' || o.status === 'cancelled') continue;
        items.push(this.item(`payment:${o.rule}:${o.date}`, 'PAYMENT_CALENDAR', `${o.status === 'booked' ? 'Bezahlt' : 'Zahlung'}: ${o.title}`, o.date, null, 'PAYMENT_RULE', o.rule, 'finanzen'));
      }
    }
    return items.sort((a, b) => a.date.localeCompare(b.date) || a.title.localeCompare(b.title));
  }
  private item(key: string, kind: AutoKind, title: string, date: string, endDate: string | null, sourceType: AutoSourceType, id: number | string, domain: DerivedCalendarItem['domain']): DerivedCalendarItem {
    return { key, kind, title, date, end_date: endDate, all_day: true, source_type: sourceType, source_id: id as number, domain };
  }
  householdTasks(): Observable<{ household_id: number | null; tasks: LinkedHouseholdTask[] }> {
    const on = this.links.some((l) => l.kind === 'HOUSEHOLD_TASKS' && l.status === 'ACTIVE');
    if (!on) return of({ household_id: DEMO_HOUSEHOLD_ID, tasks: [] });
    const tasks = this.sync(this.injector.get(HAUSHALT_DATA_PROVIDER).getTasks(), [])
      .filter((t) => !t.is_paused && (t.assigned_to === null || t.assigned_to_name === 'Sophie'))
      .slice(0, 100)
      .map((t) => ({ id: t.id, title: t.title, due_date: t.due_date, room: t.room, assigned_to_me: t.assigned_to_name === 'Sophie' }));
    return of({ household_id: DEMO_HOUSEHOLD_ID, tasks });
  }
  /** Reisen V2 Stufe 6: eigene eingeschaltete Reisen der nächsten 30 Tage (Demo: nur Sophie, wie das Backend nur Name und Zeitraum). */
  householdAbsences(): Observable<HouseholdAbsence[]> {
    const ids = this.links.filter((l) => l.kind === 'TRIP_ABSENCE' && l.status === 'ACTIVE').map((l) => l.source);
    const now = new Date();
    const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    const limit = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 30);
    const until = `${limit.getFullYear()}-${String(limit.getMonth() + 1).padStart(2, '0')}-${String(limit.getDate()).padStart(2, '0')}`;
    return of(
      this.trips()
        .filter((t) => ids.includes(String(t.id)) && t.status !== 'CANCELLED' && t.end_date >= today && t.start_date <= until)
        .sort((a, b) => a.start_date.localeCompare(b.start_date))
        .map((t) => ({ key: `absence:${t.id}`, name: 'Sophie', mine: true, start_date: t.start_date, end_date: t.end_date, away_now: t.start_date <= today })),
    );
  }
  completeHouseholdTask(id: number | string): Observable<unknown> {
    return this.injector.get(HAUSHALT_DATA_PROVIDER).completeTask(id);
  }

  /** Für die Finanzen-Demo: aktive Verträge mit Plan (CON-01). */
  /** R3: verbundene Reisen mit Budget in Euro (wie backend trip_planned) – für die Demo-Finanzen. */
  activeTripFinance(): { title: string; start_date: string; amount: string }[] {
    const ids = this.links.filter((l) => l.kind === 'TRIP_FINANCE' && l.status === 'ACTIVE').map((l) => l.source);
    return this.trips()
      .filter((t) => ids.includes(String(t.id)) && !tripFinance(t.title, t.start_date, t.status, t.budget_amount, t.currency, t.my_role === 'OWNER', demoRateToEur(t.currency)).problem)
      // Finance V1: verknüpfte Reisekosten sind Wirklichkeit — geplant bleibt nur der Rest des Budgets (E6: fremde Währung zum Demo-Kurs in Euro)
      .map((t) => ({
        title: t.currency && t.currency !== 'EUR' ? `${t.title} · ≈ aus ${t.currency} (Richtkurs)` : t.title,
        start_date: t.start_date,
        amount: ((tripBudgetInEur(t.budget_amount, t.currency, demoRateToEur(t.currency)) ?? 0) - this.linkedTripSpending(String(t.id))).toFixed(2),
      }))
      .filter((t) => Number(t.amount) > 0);
  }
  activeContractFinance(): ContractFacts[] {
    const ids = this.links.filter((l) => l.kind === 'CONTRACT_FINANCE' && l.status === 'ACTIVE').map((l) => l.source);
    return this.folder().filter((e) => e.kind === 'vertrag' && ids.includes(String(e.id))).map((e) => ({ ...this.facts(e), name: e.name }));
  }
}

/** Demo-Kurs Reisewährung → EUR (feste, als Beispiel gekennzeichnete Kurse aus DEMO_RATES). */
function demoRateToEur(currency: string): number | null {
  const perEur = DEMO_RATES[currency];
  return currency === 'EUR' ? 1 : perEur ? 1 / perEur : null;
}
