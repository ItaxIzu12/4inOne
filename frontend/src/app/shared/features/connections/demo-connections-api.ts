import { Injectable, Injector, inject } from '@angular/core';
import { Observable, forkJoin, map, of, switchMap, throwError } from 'rxjs';
import { PrivateFinanceApi } from '../../../features/finance/data/private-finance-api.service';
import { HAUSHALT_DATA_PROVIDER } from '../../../features/household/data/household-data-provider';
import { OrganisationApi } from '../../../features/organization/data/organization-api.service';
import { ReisenApi } from '../../../features/travel/data/travel-api.service';
import { RelevanceFacts, URGENT_EVERY_DAYS, commonWord, dueDuring, fits } from './connection-relevance';
import { ConnectedObject, ConnectionDto, ConnectionObjectType, ConnectionOption, LinkSuggestionDto, TripExpenseBookingState, TripConsequence, TripConsequences, TripExpenseFinance, TripSavingsGoal } from './connections-api.service';
import { HomeLinksApi, TripPrepState } from './home-links-api.service';
import type { DemoHomeLinksApi } from './demo-home-links-api';
import type { TripExpense } from '../../../features/travel/data/travel-api.service';

/** Erlaubte Paare (Quelle, Ziel, Standardrelation, Bezeichnung) — Spiegel von backend/connections/registry.py
 *  ALLOWED_PAIRS und models.RelationType (geprüft in backend/connections/tests/test_demo_mirror.py). */
export const DEMO_PAIRS: [ConnectionObjectType, ConnectionObjectType, string, string][] = [
  ['SAVINGS_GOAL', 'TASK', 'TASK_FOR', 'Aufgabe für'],
  ['TASK', 'CALENDAR_EVENT', 'SCHEDULED_AS', 'Eingeplant als'],
  ['HOUSEHOLD_TASK', 'CALENDAR_EVENT', 'SCHEDULED_AS', 'Eingeplant als'],
  ['TRIP', 'SAVINGS_GOAL', 'FUNDED_BY', 'Finanziert durch'],
  ['TRIP', 'HOUSEHOLD_TASK', 'AFFECTS', 'Betrifft'],
  ['TRIP', 'TASK', 'TASK_FOR', 'Aufgabe für'],
  ['TRIP', 'CALENDAR_EVENT', 'SCHEDULED_AS', 'Eingeplant als'],
  ['DEVICE', 'SAVINGS_GOAL', 'FUNDED_BY', 'Finanziert durch'],
  ['CONTRACT', 'TASK', 'TASK_FOR', 'Aufgabe für'],
  ['DEVICE', 'HOUSEHOLD_TASK', 'TASK_FOR', 'Aufgabe für'],
  ['DEVICE', 'TASK', 'TASK_FOR', 'Aufgabe für'],
  ['TRIP', 'CONTRACT', 'RELATED_TO', 'Gehört zusammen'],
  ['TRIP', 'TRANSACTION', 'FUNDED_BY', 'Finanziert durch'],
  ['DEVICE', 'TRANSACTION', 'FUNDED_BY', 'Finanziert durch'],
  // Home Phase 08: Wartung → Planner trägt einen Termin ein und verbindet ihn mit dem Gegenstand
  ['DEVICE', 'CALENDAR_EVENT', 'SCHEDULED_AS', 'Eingeplant als'],
  ['PROJECT', 'TRIP', 'RELATED_TO', 'Gehört zusammen'],
  ['PROJECT', 'SAVINGS_GOAL', 'FUNDED_BY', 'Finanziert durch'],
  // Planner Phase 08 (Ausbau): relevante Termine und Haushaltsaufgaben (Wartung) eines Vorhabens
  ['PROJECT', 'CALENDAR_EVENT', 'RELATED_TO', 'Gehört zusammen'],
  ['PROJECT', 'HOUSEHOLD_TASK', 'RELATED_TO', 'Gehört zusammen'],
  // Planner Phase 07: Notiz ↔ Aufgabe, Termin, Projekt/Ziel, Reise, Gerät, Vertrag
  ['NOTE', 'TASK', 'RELATED_TO', 'Gehört zusammen'],
  ['NOTE', 'CALENDAR_EVENT', 'RELATED_TO', 'Gehört zusammen'],
  ['NOTE', 'PROJECT', 'RELATED_TO', 'Gehört zusammen'],
  ['NOTE', 'TRIP', 'RELATED_TO', 'Gehört zusammen'],
  ['NOTE', 'DEVICE', 'RELATED_TO', 'Gehört zusammen'],
  ['NOTE', 'CONTRACT', 'RELATED_TO', 'Gehört zusammen'],
];
const LABEL: Partial<Record<ConnectionObjectType, string>> = {
  TASK: 'Aufgabe', CALENDAR_EVENT: 'Termin', SAVINGS_GOAL: 'Sparziel', HOUSEHOLD_TASK: 'Haushaltsaufgabe', TRIP: 'Reise',
  DEVICE: 'Gerät', CONTRACT: 'Vertrag', TRANSACTION: 'Transaktion', PAYMENT_RULE: 'Wiederkehrende Zahlung',
  PROJECT: 'Projekt', NOTE: 'Notiz',
};
const DOMAIN: Partial<Record<ConnectionObjectType, ConnectedObject['domain']>> = {
  TASK: 'organisation', CALENDAR_EVENT: 'organisation', SAVINGS_GOAL: 'finanzen', HOUSEHOLD_TASK: 'haushalt', TRIP: 'reisen',
  DEVICE: 'haushalt', CONTRACT: 'haushalt', TRANSACTION: 'finanzen', PAYMENT_RULE: 'finanzen',
  PROJECT: 'organisation', NOTE: 'organisation',
};

type Ref = { type: ConnectionObjectType; id: string };
interface Entry {
  obj: ConnectedObject;
  facts: RelevanceFacts;
  /** Für die Vorschläge: offen (nicht erledigt/pausiert), Wiederholung, Reise steht bevor oder läuft */
  open?: boolean;
  every?: { days?: number | null; months?: number | null };
}
interface DemoLink {
  id: number;
  a: Ref;
  b: Ref;
  relation: [string, string];
}

const PROJECT_STATUS: Record<string, string> = { ACTIVE: 'Aktiv', PAUSED: 'Pausiert', COMPLETED: 'Abgeschlossen', CANCELLED: 'Abgebrochen' };

function iso(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
/** „13.11.“ wie das Backend (registry._date). */
function dm(isoDay: string): string {
  return `${isoDay.slice(8, 10)}.${isoDay.slice(5, 7)}.`;
}
function euro(value: string | number): string {
  return `${Number(value).toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;
}
const ref = (type: ConnectionObjectType, id: number | string): Ref => ({ type, id: String(id) });
const same = (r: Ref, type: ConnectionObjectType, id: number | string) => r.type === type && r.id === String(id);

/**
 * Verknüpfungen in der Demo (neu 14.11.2026): Der Bestand kommt **live aus den Demo-Daten der Bereiche** (Reisen,
 * Termine, Aufgaben, Sparziele, Haushaltsaufgaben, Geräte, Verträge) – auch in der Demo neu Angelegtes lässt sich
 * verknüpfen, Gelöschtes verschwindet samt Verknüpfung (wie backend/connections/signals.py). Erlaubte Paare und die
 * „Passt dazu“-Regel (connection-relevance.ts) sind dieselben wie im Backend. Vorab verknüpft: Berlin-Reise mit dem
 * Termin „Museumsinsel-Führung“ und der Haushaltsaufgabe „Pflanzen gießen“, das Sparziel „Badmintonschuhe“ mit der
 * Aufgabe „Badmintonschuhe vergleichen“; ein Vorschlag „Bahn-Tickets ausdrucken“. Nur im Browser, nichts wird
 * gespeichert oder gesendet. Haushaltsaufgaben und Ordner haben Text-IDs („demo-task-1“) – Schlüssel sind immer Text.
 */
@Injectable()
export class DemoConnectionsApi {
  // lazy: die Demo-Dienste brauchen sich nicht gegenseitig im Konstruktor
  private readonly injector = inject(Injector);
  private nextId = 100;
  private links: DemoLink[] = [
    { id: 1, a: ref('TRIP', 1), b: ref('CALENDAR_EVENT', 8), relation: ['SCHEDULED_AS', 'Eingeplant als'] },
    { id: 2, a: ref('TRIP', 1), b: ref('HOUSEHOLD_TASK', 'demo-task-1'), relation: ['AFFECTS', 'Betrifft'] },
    { id: 3, a: ref('SAVINGS_GOAL', 3), b: ref('TASK', 8), relation: ['TASK_FOR', 'Aufgabe für'] },
    // Planner Phase 09: das Projekt „Umzug“ wird vom Sparziel „Wohnung“ bezahlt
    { id: 4, a: ref('PROJECT', 1), b: ref('SAVINGS_GOAL', 4), relation: ['FUNDED_BY', 'Finanziert durch'] },
  ];
  private dismissed = new Set<string>();
  private suggestionList: { key: string; a: Ref; b: Ref; reason: string }[] = [
    { key: 'link:TRIP:1:TASK:9', a: ref('TRIP', 1), b: ref('TASK', 9), reason: 'Die Aufgabe gehört zur Anreise und ist kurz vor deiner Reise fällig.' },
  ];

  // ---------- Bestand aus den anderen Demo-Bereichen (Demo-Observables liefern sofort) ----------
  private sync<T>(source: Observable<T>, fallback: T): T {
    let value = fallback;
    source.subscribe({ next: (v) => (value = v), error: () => undefined });
    return value;
  }
  private catalog(): Entry[] {
    const today = new Date();
    const entries: Entry[] = [];
    for (const t of this.sync(this.injector.get(ReisenApi).trips(), [])) {
      const when = `${dm(t.start_date)} – ${dm(t.end_date)}`;
      entries.push({
        obj: { type: 'TRIP', id: t.id, title: t.title, subtitle: t.destination ? `${t.destination}, ${when}` : when, domain: 'reisen' },
        facts: { type: 'TRIP', text: `${t.title} ${t.destination}`, day: null, start: t.start_date, end: t.end_date },
        open: t.end_date >= iso(today) && (t.status === 'PLANNED' || t.status === 'CONFIRMED'),
      });
    }
    const org = this.injector.get(OrganisationApi);
    const from = new Date(today);
    from.setDate(from.getDate() - 60);
    const to = new Date(today);
    to.setDate(to.getDate() + 400);
    const seen = new Set<number>();
    for (const e of this.sync(org.events({ start: iso(from), end: iso(to) }), [])) {
      if (e.id < 0 || seen.has(e.id) || e.can_edit === false) continue; // Wiederholungen einmal; Fremdes nicht verknüpfbar
      seen.add(e.id);
      const start = new Date(e.starts_at);
      const hhmm = `${String(start.getHours()).padStart(2, '0')}:${String(start.getMinutes()).padStart(2, '0')}`;
      entries.push({
        obj: { type: 'CALENDAR_EVENT', id: e.id, title: e.title, subtitle: `${dm(iso(start))}, ${hhmm} Uhr`, domain: 'organisation' },
        facts: { type: 'CALENDAR_EVENT', text: e.title, day: iso(start) },
      });
    }
    for (const t of this.sync(org.tasks(), [])) {
      const subtitle =
        t.status === 'DONE' ? 'Erledigt' : !t.due_date ? 'Ohne Datum' : `Fällig ${dm(t.due_date)}${t.due_time ? `, ${t.due_time.slice(0, 5)} Uhr` : ''}`;
      entries.push({
        obj: { type: 'TASK', id: t.id, title: t.title, subtitle, domain: 'organisation' },
        facts: { type: 'TASK', text: t.title, day: t.due_date },
        open: t.status !== 'DONE',
      });
    }
    // Planner Phase 09: Projekte und Ziele (ohne archivierte, wie registry.KINDS[PROJECT]) – sonst ließe sich im
    // Projekt-Detail der Demo nichts verknüpfen
    for (const p of this.sync(org.projects(), [])) {
      const parts = [p.kind === 'GOAL' ? 'Ziel' : 'Projekt', PROJECT_STATUS[p.status] ?? p.status];
      if (p.target_date) parts.push(`bis ${dm(p.target_date)}`);
      entries.push({
        obj: { type: 'PROJECT', id: p.id, title: p.title, subtitle: parts.join(' · '), domain: 'organisation' },
        facts: { type: 'PROJECT', text: p.title, day: p.target_date },
        open: p.status === 'ACTIVE' || p.status === 'PAUSED',
      });
    }
    for (const n of this.sync(org.notes(), [])) {
      // Planner Phase 07: nur ein kurzer Name (Titel oder erste Zeile), nie der Inhalt
      const first = n.body.split('\n').map((l) => l.replace(/^[#\-*\s[\]x]+/, '').replace(/\*\*|\\/g, '').trim()).find(Boolean) ?? 'Notiz';
      const title = n.title.trim() || (first.length > 60 ? `${first.slice(0, 60)}…` : first);
      entries.push({ obj: { type: 'NOTE', id: n.id, title, subtitle: 'Notiz', domain: 'organisation' }, facts: { type: 'NOTE', text: title, day: null } });
    }
    for (const g of this.sync(this.injector.get(PrivateFinanceApi).goals(iso(today).slice(0, 7)), [])) {
      entries.push({
        obj: { type: 'SAVINGS_GOAL', id: g.id, title: g.title, subtitle: `${euro(g.current_amount)} von ${euro(g.target_amount)}`, domain: 'finanzen' },
        facts: { type: 'SAVINGS_GOAL', text: g.title, day: g.target_date },
        open: g.status !== 'COMPLETED',
      });
    }
    // Transaktionen (Finance V1): eigene der letzten 120 Tage und geplante — Reisekosten, Erstattungen, Anschaffungen
    const since = new Date(today);
    since.setDate(since.getDate() - 120);
    for (const tx of this.sync(this.injector.get(PrivateFinanceApi).transactions(), [])) {
      if (tx.date < iso(since)) continue;
      const kind = tx.type === 'EXPENSE' ? 'Ausgabe' : tx.type === 'REFUND' ? 'Erstattung' : 'Einnahme';
      entries.push({
        obj: { type: 'TRANSACTION', id: tx.id, title: tx.note || kind, subtitle: `${kind} · ${euro(tx.amount)} · ${dm(tx.date)}`, domain: 'finanzen' },
        facts: { type: 'TRANSACTION', text: tx.note, day: tx.date },
      });
    }
    const haushalt = this.injector.get(HAUSHALT_DATA_PROVIDER);
    for (const t of this.sync(haushalt.getTasks(), [])) {
      const subtitle = t.is_done ? 'Erledigt' : t.due_date ? `Fällig ${dm(t.due_date)}` : 'Ohne Datum';
      entries.push({
        obj: { type: 'HOUSEHOLD_TASK', id: t.id as number, title: t.title, subtitle, domain: 'haushalt' },
        facts: { type: 'HOUSEHOLD_TASK', text: t.title, day: t.due_date, recurring: !!(t.recurrence_days || t.recurrence_months) },
        open: !t.is_done && !(t as { is_paused?: boolean }).is_paused,
        every: { days: t.recurrence_days, months: t.recurrence_months },
      });
    }
    for (const f of this.sync(haushalt.getFolder(), [])) {
      const type: ConnectionObjectType = f.kind === 'geraet' ? 'DEVICE' : 'CONTRACT';
      const model = (f as { model?: string }).model;
      const subtitle = type === 'DEVICE' ? [f.provider, model].filter(Boolean).join(' · ') || 'Gerät' : f.provider || f.category || 'Vertrag';
      entries.push({
        obj: { type, id: f.id as number, title: f.name, subtitle, domain: 'haushalt' },
        facts: { type, text: `${f.name} ${f.provider ?? ''}`, day: null },
      });
    }
    return entries;
  }
  private entry(catalog: Entry[], r: Ref): Entry | undefined {
    return catalog.find((e) => e.obj.type === r.type && String(e.obj.id) === r.id);
  }
  private pair(a: ConnectionObjectType, b: ConnectionObjectType) {
    return DEMO_PAIRS.find(([x, y]) => (x === a && y === b) || (x === b && y === a));
  }
  /** Nur Verknüpfungen, deren beide Seiten es (noch) gibt – Gelöschtes nimmt seine Verknüpfungen mit. */
  private live(catalog: Entry[]): { link: DemoLink; a: ConnectedObject; b: ConnectedObject }[] {
    this.links = this.links.filter((l) => this.entry(catalog, l.a) && this.entry(catalog, l.b));
    return this.links.map((link) => ({ link, a: this.entry(catalog, link.a)!.obj, b: this.entry(catalog, link.b)!.obj }));
  }
  private dto(row: { link: DemoLink; a: ConnectedObject; b: ConnectedObject }, focus?: Ref): ConnectionDto {
    const item: ConnectionDto = {
      id: row.link.id,
      can_delete: true,
      relation_type: row.link.relation[0],
      relation_label: row.link.relation[1],
      origin: 'MANUAL',
      created_at: new Date().toISOString(),
      source: row.a,
      target: row.b,
    };
    if (focus) item.other = same(row.link.a, focus.type, focus.id) ? row.b : row.a;
    return item;
  }

  /** Reisen V2 Stufe 6: mit der Reise verknüpfte Sparziele, Beträge live aus der Finanzen-Demo. */
  // ---------- Reisen V2 E11: Reiseausgabe in Finanzen übernehmen – in der Demo nur im Speicher (Sophie = Nutzer 1) ----------
  private bookings = new Map<number, NonNullable<TripExpenseBookingState['booking']>>();
  private nextTx = 9000;
  private demoExpenses(tripId: number): TripExpense[] {
    return this.sync(this.injector.get(ReisenApi).expenses(tripId), [] as TripExpense[]);
  }
  private findExpense(expenseId: number): TripExpense | undefined {
    const trips = this.sync(this.injector.get(ReisenApi).trips(), []);
    for (const t of trips) {
      const e = this.demoExpenses(t.id).find((x) => x.id === expenseId);
      if (e) return e;
    }
    return undefined;
  }
  private state(e: TripExpense): TripExpenseBookingState {
    return { can_book: e.paid_by === 1, booking: this.bookings.get(e.id) ?? null };
  }
  tripFinanceStates(tripId: number): Observable<{ expenses: Record<string, TripExpenseBookingState> }> {
    return of({ expenses: Object.fromEntries(this.demoExpenses(tripId).map((e) => [String(e.id), this.state(e)])) });
  }
  tripExpenseFinance(expenseId: number): Observable<TripExpenseFinance> {
    const e = this.findExpense(expenseId);
    if (!e) return throwError(() => ({ status: 404 }));
    const euro = e.currency === 'EUR' ? e.amount : e.home_currency === 'EUR' ? e.amount_home : null;
    const refundOf = e.kind === 'REFUND' && e.refund_of != null ? this.bookings.get(e.refund_of)?.transaction ?? null : null;
    return of({ ...this.state(e), expense: e.id, kind: e.kind === 'REFUND' ? 'REFUND' : 'EXPENSE', refund_of: refundOf, amount_eur: euro ?? null, amount_source: e.currency === 'EUR' ? 'EUR' : euro ? 'SNAPSHOT' : 'NONE',
      date: e.date, description: e.title, suggestions: [] });
  }
  bookTripExpense(expenseId: number, body: { amount: string; date: string; description?: string } | { transaction: number }): Observable<TripExpenseBookingState> {
    const e = this.findExpense(expenseId);
    if (!e) return throwError(() => ({ status: 404 }));
    const refund = e.kind === 'REFUND';
    if (e.paid_by !== 1) {
      const detail = refund ? 'Nur wer die Erstattung bekommen hat, kann sie in die eigenen Finanzen übernehmen.' : 'Nur wer die Ausgabe bezahlt hat, kann sie in die eigenen Finanzen übernehmen.';
      return throwError(() => ({ status: 403, error: { detail } }));
    }
    if (this.bookings.has(e.id)) return throwError(() => ({ status: 409, error: { detail: 'Diese Ausgabe steht schon in deinen Finanzen.' } }));
    if (!('amount' in body)) return throwError(() => ({ status: 404 }));
    const amount = Number(body.amount);
    if (!(amount > 0) || amount > 999999.99) return throwError(() => ({ status: 400, error: { detail: 'Bitte gib einen Betrag größer als 0 an.' } }));
    const original = refund && e.refund_of != null ? this.bookings.get(e.refund_of)?.transaction : undefined;
    const type = refund ? ('REFUND' as const) : ('EXPENSE' as const);
    const tx = { id: this.nextTx++, amount: amount.toFixed(2), date: body.date, description: body.description || e.title, category: original?.category ?? 'Reisen', type };
    const booking = { transaction: tx, created_here: true };
    this.bookings.set(e.id, booking);
    return of({ can_book: true, booking });
  }
  unbookTripExpense(expenseId: number): Observable<void> {
    if (!this.bookings.delete(expenseId)) return throwError(() => ({ status: 404 }));
    return of(undefined);
  }

  // ---------- Travel TC7: Folgen einer abgesagten Reise – dieselben Regeln wie backend connections/trip_cancel.py ----------
  /** In der Demo ist das die Demo-Instanz (demo.routes.ts); Einträge aus der Packliste kennt nur sie. */
  private demoHome(): DemoHomeLinksApi {
    return this.injector.get(HomeLinksApi) as unknown as DemoHomeLinksApi;
  }
  private linkedIds(tripId: number, type: ConnectionObjectType): Set<string> {
    return new Set(this.links.flatMap((l) =>
      same(l.a, 'TRIP', tripId) && l.b.type === type ? [l.b.id] : same(l.b, 'TRIP', tripId) && l.a.type === type ? [l.a.id] : []));
  }
  tripConsequences(tripId: number): Observable<TripConsequences> {
    const trip = this.sync(this.injector.get(ReisenApi).trips(), []).find((t) => t.id === tripId);
    if (!trip) return throwError(() => ({ status: 404 }));
    if (trip.status !== 'CANCELLED') return of({ trip: tripId, cancelled: false, items: [] });
    const editable = trip.my_role === 'OWNER' || trip.my_role === 'EDITOR';
    return forkJoin({
      prep: editable ? this.demoHome().tripPreparation(tripId) : of(null),
      shopping: editable ? this.demoHome().openTripShopping(tripId) : of([]),
    }).pipe(map(({ prep, shopping }) => ({ trip: tripId, cancelled: true, items: this.consequences(tripId, prep, shopping.map((s) => s.name)) })));
  }
  private consequences(tripId: number, prep: TripPrepState | null, shopping: string[]): TripConsequence[] {
    const items: TripConsequence[] = [];
    const count = (n: number, one: string, many: string) => (n === 1 ? one : `${n} ${many}`);
    const home = (prep?.templates ?? []).filter((t) => t.task && !t.task.is_done && !t.task.archived).map((t) => t.task!.title);
    if (home.length) {
      items.push({ key: 'home', kind: 'HOME_TASKS', area: 'haushalt', title: count(home.length, 'Eine offene Vorbereitungsaufgabe', 'offene Vorbereitungsaufgaben'),
        reason: 'Sie stehen im Haushalt bei allen. Archivierte Aufgaben lassen sich dort wiederherstellen.', entries: home.slice(0, 5),
        action: { label: 'Archivieren', open_tab: null, confirm: count(home.length, 'Die Aufgabe für alle im Haushalt archivieren?', 'Aufgaben für alle im Haushalt archivieren?') } });
    }
    if (shopping.length) {
      items.push({ key: 'shopping', kind: 'SHOPPING', area: 'haushalt', title: count(shopping.length, 'Ein offener Eintrag auf der Einkaufsliste', 'offene Einträge auf der Einkaufsliste'),
        reason: 'Aus der Packliste dieser Reise. Schon Gekauftes bleibt unverändert.', entries: shopping.slice(0, 5),
        action: { label: 'Von der Liste löschen', open_tab: null, confirm: count(shopping.length, 'Den Eintrag endgültig löschen?', 'Einträge endgültig löschen?') } });
    }
    const taskIds = this.linkedIds(tripId, 'TASK');
    for (const t of this.sync(this.injector.get(OrganisationApi).tasks(), [])) {
      if (!taskIds.has(String(t.id)) || t.archived_at || t.status === 'DONE') continue;
      items.push({ key: `task:${t.id}`, kind: 'PLANNER_TASK', area: 'organisation', title: `Aufgabe „${t.title}“`, entries: [],
        reason: 'Sie steht weiter offen in deinem Planner. Archiviert lässt sie sich dort wiederherstellen.', action: { label: 'Archivieren', confirm: '', open_tab: null } });
    }
    const euro = (n: number) => `${n.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;
    const goalIds = this.linkedIds(tripId, 'SAVINGS_GOAL');
    for (const g of this.sync(this.injector.get(PrivateFinanceApi).goals(iso(new Date()).slice(0, 7)), [])) {
      if (!goalIds.has(String(g.id)) || g.status !== 'ACTIVE') continue;
      items.push({ key: `goal:${g.id}`, kind: 'SAVINGS_GOAL', area: 'finanzen', title: `Sparziel „${g.title}“`, entries: [],
        reason: `${euro(Number(g.current_amount))} von ${euro(Number(g.target_amount))} gespart. Pausiert bleibt alles erhalten, nur die Sparplanung rechnet nicht mehr damit.`,
        action: { label: 'Pausieren', confirm: '', open_tab: null } });
    }
    const booked = this.demoExpenses(tripId).flatMap((e) => this.bookings.get(e.id)?.transaction ?? []);
    const spent = booked.filter((t) => t.type !== 'REFUND');
    const open = booked.reduce((sum, t) => sum + (t.type === 'REFUND' ? -1 : 1) * Number(t.amount), 0);
    if (open > 0) {
      items.push({ key: 'finance', kind: 'FINANCE', area: 'finanzen', title: count(spent.length, 'Eine Buchung in deinen Finanzen', 'Buchungen in deinen Finanzen'),
        reason: `Noch nicht erstattet: ${euro(open)}. Die Buchungen bleiben. Bekommst du Geld zurück, trag es bei den Reisekosten als Erstattung ein.`,
        entries: spent.map((t) => t.description).slice(0, 5), action: { label: 'Reisekosten öffnen', confirm: '', open_tab: 'budget' } });
    }
    return items;
  }
  resolveTripConsequence(tripId: number, key: string): Observable<TripConsequences> {
    return this.tripConsequences(tripId).pipe(
      switchMap((state) => {
        const item = state.items.find((i) => i.key === key);
        if (!item || item.action.open_tab) return throwError(() => ({ status: 409, error: { detail: 'Das ist schon erledigt oder gibt es nicht mehr.' } }));
        const id = Number(key.split(':')[1]);
        const name = item.title.slice(item.title.indexOf('„'));
        const [run, detail]: [Observable<unknown>, string] =
          key === 'home' ? [this.demoHome().removeTripPreparation(tripId, null), 'Die Vorbereitungsaufgaben sind archiviert.']
          : key === 'shopping' ? [this.demoHome().removeTripShopping(tripId), 'Die offenen Einträge sind von der Einkaufsliste gelöscht.']
          : item.kind === 'PLANNER_TASK' ? [this.injector.get(OrganisationApi).archiveTask(id), `${name} ist im Planner archiviert.`]
          : [this.injector.get(PrivateFinanceApi).save('goals', { status: 'PAUSED' }, id), `Das Sparziel ${name} ist pausiert.`];
        return run.pipe(switchMap(() => this.tripConsequences(tripId)), map((next) => ({ ...next, detail })));
      }),
    );
  }

  tripSavings(tripId: number): Observable<TripSavingsGoal[]> {
    const ids = this.links
      .filter((l) => (same(l.a, 'TRIP', tripId) && l.b.type === 'SAVINGS_GOAL') || (same(l.b, 'TRIP', tripId) && l.a.type === 'SAVINGS_GOAL'))
      .map((l) => (l.a.type === 'SAVINGS_GOAL' ? l.a.id : l.b.id));
    if (!ids.length) return of([]);
    const month = new Date().toISOString().slice(0, 7);
    return of(
      this.sync(this.injector.get(PrivateFinanceApi).goals(month), [])
        .filter((g) => ids.includes(String(g.id)))
        .sort((a, b) => a.id - b.id)
        .map((g) => ({ id: g.id, title: g.title, current_amount: String(g.current_amount), target_amount: String(g.target_amount) })),
    );
  }

  list(type: ConnectionObjectType, id: number): Observable<ConnectionDto[]> {
    const focus = ref(type, id);
    return of(
      this.live(this.catalog())
        .filter((r) => same(r.link.a, type, id) || same(r.link.b, type, id))
        .map((r) => this.dto(r, focus)),
    );
  }
  summary(type: ConnectionObjectType, ids: readonly (number | string)[]): Observable<Record<string, ConnectedObject[]>> {
    const wanted = new Set(ids.map(String));
    const map: Record<string, ConnectedObject[]> = {};
    for (const r of this.live(this.catalog())) {
      for (const [focus, other] of [[r.a, r.b], [r.b, r.a]] as const) {
        if (focus.type === type && wanted.has(String(focus.id))) (map[String(focus.id)] ??= []).push(other);
      }
    }
    return of(map);
  }
  options(type: ConnectionObjectType): Observable<ConnectionOption[]> {
    return of(
      DEMO_PAIRS.filter(([a, b]) => a === type || b === type).map(([a, b, relation]) => {
        const partner = a === type ? b : a;
        return { type: partner, label: LABEL[partner] ?? partner, domain: DOMAIN[partner]!, relation_type: relation };
      }),
    );
  }
  candidates(type: ConnectionObjectType, id: number, targetType: ConnectionObjectType, query = ''): Observable<ConnectedObject[]> {
    if (!this.pair(type, targetType)) return throwError(() => ({ status: 400 }));
    const catalog = this.catalog();
    const anchor = this.entry(catalog, ref(type, id));
    if (!anchor) return throwError(() => ({ status: 404 }));
    const q = query.trim().toLocaleLowerCase('de');
    const taken = new Set(
      this.live(catalog).flatMap((r) =>
        same(r.link.a, type, id) ? [`${r.link.b.type}:${r.link.b.id}`] : same(r.link.b, type, id) ? [`${r.link.a.type}:${r.link.a.id}`] : [],
      ),
    );
    return of(
      catalog
        .filter((e) => e.obj.type === targetType && !taken.has(`${e.obj.type}:${e.obj.id}`))
        .filter((e) => !q || e.obj.title.toLocaleLowerCase('de').includes(q))
        .map((e) => {
          // Namen der anderen Geräte – wie das Backend (services.candidates_for)
          const devices = catalog
            .filter((d) => d.obj.type === 'DEVICE' && d !== anchor && d !== e)
            .map((d) => d.obj.title);
          return { ...e.obj, fits: fits(anchor.facts, e.facts, devices) };
        })
        .sort((x, y) => Number(y.fits) - Number(x.fits)),
    );
  }
  create(type: ConnectionObjectType, id: number, otherType: ConnectionObjectType, otherId: number): Observable<ConnectionDto> {
    const catalog = this.catalog();
    const pair = this.pair(type, otherType);
    if (!pair || same(ref(type, id), otherType, otherId)) return throwError(() => ({ status: 400 }));
    if (!this.entry(catalog, ref(type, id)) || !this.entry(catalog, ref(otherType, otherId))) return throwError(() => ({ status: 404 }));
    // gespeichert in der Richtung des Paars – wie das Backend, damit A↔B und B↔A dieselbe Verknüpfung sind
    const [a, b] = pair[0] === type ? [ref(type, id), ref(otherType, otherId)] : [ref(otherType, otherId), ref(type, id)];
    if (this.links.some((l) => same(l.a, a.type, a.id) && same(l.b, b.type, b.id))) return throwError(() => ({ status: 409 }));
    const link: DemoLink = { id: this.nextId++, a, b, relation: [pair[2], pair[3]] };
    this.links.push(link);
    this.suggestionList = this.suggestionList.filter((s) => !(same(s.a, a.type, a.id) && same(s.b, b.type, b.id)));
    return of(this.dto({ link, a: this.entry(catalog, a)!.obj, b: this.entry(catalog, b)!.obj }, ref(type, id)));
  }
  remove(id: number): Observable<void> {
    this.links = this.links.filter((l) => l.id !== id);
    return of(undefined);
  }
  /** Wie backend link_suggestions.rule_goal_task und rule_trip_household_task (14.11.2026), dazu ein fester
   *  Beispielvorschlag (Reise ↔ Aufgabe „Bahn-Tickets ausdrucken“). Schon Verknüpftes und Abgelehntes fehlen. */
  private computedSuggestions(catalog: Entry[]): { key: string; a: Ref; b: Ref; reason: string; headline: string; score: number; relation: string }[] {
    const today = iso(new Date());
    const out: { key: string; a: Ref; b: Ref; reason: string; headline: string; score: number; relation: string }[] = [];
    const goals = catalog.filter((e) => e.obj.type === 'SAVINGS_GOAL' && e.open);
    const tasks = catalog.filter((e) => e.obj.type === 'TASK' && e.open);
    for (const g of goals) {
      for (const t of tasks) {
        const hit = commonWord(g.obj.title, t.obj.title, 4);
        if (!hit) continue;
        out.push({
          key: `link:SAVINGS_GOAL:${g.obj.id}:TASK:${t.obj.id}`, a: ref('SAVINGS_GOAL', g.obj.id), b: ref('TASK', t.obj.id),
          headline: `„${t.obj.title}“ könnte zu deinem Sparziel „${g.obj.title}“ gehören.`, reason: `Beide erwähnen „${hit.word}“.`,
          score: hit.exact ? 0.8 : 0.7, relation: 'Aufgabe für',
        });
      }
    }
    const trips = catalog.filter((e) => e.obj.type === 'TRIP' && e.open);
    const chores = catalog.filter((e) => e.obj.type === 'HOUSEHOLD_TASK' && e.open);
    for (const trip of trips) {
      const from = trip.facts.start! > today ? trip.facts.start! : today;
      for (const c of chores) {
        // nur, was nicht warten kann: alle 1–3 Tage oder einmalig in der Reisezeit (wie das Backend)
        const every = c.every ?? {};
        const urgent = (!!every.days && every.days <= URGENT_EVERY_DAYS) || (!every.days && !every.months);
        if (!urgent) continue;
        const day = dueDuring(c.facts.day, every, from, trip.facts.end!);
        if (!day) continue;
        out.push({
          key: `link:TRIP:${trip.obj.id}:HOUSEHOLD_TASK:${c.obj.id}`, a: ref('TRIP', trip.obj.id), b: ref('HOUSEHOLD_TASK', c.obj.id),
          headline: `„${c.obj.title}“ wird während deiner Reise „${trip.obj.title}“ fällig.`,
          reason: `Fällig am ${dm(day)}, während du unterwegs bist – kläre, wer sich darum kümmert.`,
          score: 0.7, relation: 'Betrifft',
        });
      }
    }
    return out;
  }
  suggestions(type: ConnectionObjectType, id: number): Observable<LinkSuggestionDto[]> {
    const catalog = this.catalog();
    const linked = new Set(this.live(catalog).map((r) => `${r.link.a.type}:${r.link.a.id}:${r.link.b.type}:${r.link.b.id}`));
    const all = [
      ...this.suggestionList.map((s) => ({ ...s, headline: '', score: 0.7, relation: 'Aufgabe für' })),
      ...this.computedSuggestions(catalog),
    ];
    return of(
      all
        .filter((s) => (same(s.a, type, id) || same(s.b, type, id)) && this.entry(catalog, s.a) && this.entry(catalog, s.b))
        .filter((s) => !this.dismissed.has(s.key) && !linked.has(`${s.a.type}:${s.a.id}:${s.b.type}:${s.b.id}`))
        .filter((s, i, list) => list.findIndex((x) => x.key === s.key) === i)
        .sort((x, y) => y.score - x.score)
        .slice(0, 3)
        .map((s) => {
          const a = this.entry(catalog, s.a)!.obj;
          const b = this.entry(catalog, s.b)!.obj;
          return {
            key: s.key,
            reason_code: 'MATCHING_TITLE',
            headline: s.headline || `„${b.title}“ gehört vielleicht zu „${a.title}“`,
            reason: s.reason,
            relation_label: s.relation,
            source: a,
            target: b,
            other: same(s.a, type, id) ? b : a,
          };
        }),
    );
  }
  acceptSuggestion(key: string): Observable<ConnectionDto> {
    const s = [...this.suggestionList, ...this.computedSuggestions(this.catalog())].find((x) => x.key === key);
    if (!s) return throwError(() => ({ status: 404 }));
    return this.create(s.a.type, s.a.id as unknown as number, s.b.type, s.b.id as unknown as number);
  }
  dismissSuggestion(key: string): Observable<void> {
    this.dismissed.add(key);
    return of(undefined);
  }
}
