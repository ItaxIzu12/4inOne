import { Injector, inject } from '@angular/core';
import { AutoLinksApi } from '../../../shared/features/connections/auto-links-api.service';
import { ContractFacts, contractFinance, contractPaymentDays, costOn } from '../../../shared/features/connections/auto-link-rules';
import { Injectable } from '@angular/core';
import { Observable, of, throwError } from 'rxjs';
import { plannedItems } from '../shared/finance-tabs';
import {
  CategoryPayload,
  FALLBACK_CATEGORY,
  FinanceBudget,
  FinanceCategory,
  FinanceRangeFigures,
  FinanceSummary,
  FinanceTransaction,
  FinanceYearMonth,
  FinanceYearSummary,
  GoalBooking,
  GoalBookingInput,
  GoalPreview,
  ImportResult,
  BudgetTrip,
  PaymentRule,
  PaymentRulePayload,
  PeriodBudget,
  PeriodBudgetFigures,
  PeriodBudgetPayload,
  PlannedItem,
  RuleOccurrence,
  SavingsContributionDto,
  SavingsGoal,
  financeMonth,
  goalCovers,
  winningBudget,
} from './private-finance-api.service';
import { ImportRow } from '../transactions/finance-import';
import { addDays as addDaysIso, addMonths as addMonthsIso, occurrenceDates } from '../shared/recurrence';
import { CONTRACT_FREQUENCY, costOnDay, runsOut } from '../shared/contracts-finance';
import { FolderEntryDto } from '../../household/data/household-api.service';
import { HAUSHALT_DATA_PROVIDER } from '../../household/data/household-data-provider';
import { ReisenApi } from '../../travel/data/travel-api.service';
import { transactionsCsv } from '../shared/finance-csv';
import { goalRates } from '../shared/savings-rates';

// Sicherheitskritisch (gilt für alle Demo-Dienste): diese Datei importiert KEINEN
// HttpClient. Sie ersetzt PrivateFinanceApi nur für die öffentliche Demo-Route (siehe app.routes.ts) und hält ihren
// gesamten Zustand im Speicher dieser einen Instanz — ein Reload verwirft ihn, das ist im Demo-Modus korrekt.
//
// Die Beispieldaten sind relativ zu HEUTE aufgebaut (nicht an feste Kalenderdaten gebunden), damit die Demo egal an
// welchem Tag sie besucht wird für den LAUFENDEN Monat plausibel aussieht — und weil das Budget „ab Startmonat bis
// auf Weiteres“ gilt, zeigt auch jeder andere Monat echte, in sich stimmige Demo-Zahlen statt einer leeren Seite.

/** „JJJJ-MM-TT“ im Monat `monthsAgo` vor dem laufenden; der Tag wird auf heute begrenzt, wenn er im laufenden Monat
 * noch in der Zukunft läge (eine Demo-Buchung „von morgen“ sähe falsch aus). */
function ym(monthsAgo: number, day = 1): string {
  const d = new Date();
  const today = d.getDate();
  d.setDate(1); // erst auf den 1. setzen, sonst überspringt setMonth() bei Monaten mit weniger Tagen einen Monat
  d.setMonth(d.getMonth() - monthsAgo);
  const last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
  // Laufender Monat: die Tage verteilen sich auf die Zeit bis heute, damit nichts „in der Zukunft“ liegt
  // und nicht alles auf „Heute“ fällt.
  const safe = monthsAgo === 0 ? Math.max(1, Math.min(today, Math.round((day * today) / last))) : Math.min(day, last);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(safe).padStart(2, '0')}`;
}
function todayDate(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
/** Monate in die Zukunft — für Zieltermine. */
function ahead(months: number): string {
  return ym(-months, 1);
}
function money(n: number): string {
  return n.toFixed(2);
}

// Farben wie bei echten Konten (backend/finanzen/category_colors.py), damit Demo und Konto gleich aussehen.
const CATEGORIES: FinanceCategory[] = [
  { id: 1, name: 'Wohnen', color: '#ab632b', monthly_goal: '800.00' },
  { id: 2, name: 'Lebensmittel', color: '#a8326e', monthly_goal: '400.00' },
  { id: 3, name: 'Mobilität', color: '#4a3aa7', monthly_goal: '200.00' },
  { id: 4, name: 'Freizeit', color: '#dca800', monthly_goal: '300.00' },
  { id: 5, name: 'Gesundheit', color: '#1baf7a', monthly_goal: '100.00' },
  { id: 6, name: 'Sonstiges', color: '#8a93a3', monthly_goal: '200.00' },
];

type Row = Omit<FinanceTransaction, 'id' | 'currency'>;
const EXPENSE = 'EXPENSE' as const;
const INCOME = 'INCOME' as const;

/** Ein typischer Monat: feste Posten (wiederkehrend) plus Einkäufe, die von Monat zu Monat leicht schwanken. */
function monthRows(monthsAgo: number): Row[] {
  const wobble = [1, 0.92, 1.08, 0.96, 1.04, 0.9][monthsAgo] ?? 1;
  const r = (n: number) => money(n * wobble);
  const rows: Row[] = [
    { amount: '3000.00', type: INCOME, category: 6, date: ym(monthsAgo, 1), note: 'Gehalt', recurring: true },
    { amount: '500.00', type: EXPENSE, category: 1, date: ym(monthsAgo, 1), note: 'Miete', recurring: true },
    { amount: '67.40', type: EXPENSE, category: 1, date: ym(monthsAgo, 1), note: 'Strom', recurring: true },
    { amount: '49.00', type: EXPENSE, category: 3, date: ym(monthsAgo, 2), note: 'Deutschlandticket', recurring: true },
    { amount: '12.99', type: EXPENSE, category: 4, date: ym(monthsAgo, 28), note: 'Netflix', recurring: true },
    { amount: r(62.4), type: EXPENSE, category: 2, date: ym(monthsAgo, 3), note: 'REWE' },
    { amount: r(48.23), type: EXPENSE, category: 2, date: ym(monthsAgo, 9), note: 'REWE' },
    { amount: r(54.1), type: EXPENSE, category: 2, date: ym(monthsAgo, 16), note: 'Wochenmarkt' },
    { amount: r(55.3), type: EXPENSE, category: 2, date: ym(monthsAgo, 23), note: 'REWE' },
    { amount: r(32.99), type: EXPENSE, category: 6, date: ym(monthsAgo, 4), note: 'Amazon' },
    { amount: r(78), type: EXPENSE, category: 4, date: ym(monthsAgo, 12), note: 'Konzert' },
    { amount: r(39.5), type: EXPENSE, category: 4, date: ym(monthsAgo, 19), note: 'Restaurant' },
    { amount: r(71), type: EXPENSE, category: 3, date: ym(monthsAgo, 14), note: 'Tankstelle' },
    { amount: r(48.9), type: EXPENSE, category: 5, date: ym(monthsAgo, 7), note: 'Apotheke' },
    { amount: r(41.1), type: EXPENSE, category: 5, date: ym(monthsAgo, 21), note: 'Physiotherapie' },
    { amount: r(77), type: EXPENSE, category: 6, date: ym(monthsAgo, 25), note: 'Geschenk' },
  ];
  if (monthsAgo === 0) {
    rows.push(
      { amount: '220.00', type: INCOME, category: 6, date: ym(0, 3), note: 'Freelance' },
      { amount: '100.00', type: INCOME, category: 6, date: ym(0, 2), note: 'Verkauf' },
      { amount: '80.00', type: INCOME, category: 6, date: ym(0, 2), note: 'Rückerstattung' },
      { amount: '20.00', type: INCOME, category: 6, date: ym(0, 1), note: 'Bonus' },
      // Heute — damit die Tagesansicht der Übersicht in der Demo etwas zeigt
      { amount: '28.30', type: EXPENSE, category: 2, date: todayDate(), note: 'REWE' },
      { amount: '6.50', type: EXPENSE, category: 2, date: todayDate(), note: 'Bäckerei' },
    );
  } else if (monthsAgo === 1) {
    rows.push({ amount: '50.00', type: INCOME, category: 6, date: ym(1, 18), note: 'Verkauf' });
  }
  return rows;
}

/** Feste Beispieldaten für die öffentliche Finanzen-Demo (siehe app.routes.ts). Bucht Ausgaben, Budgets und
 * Sparziele nur in dieser einen In-Memory-Instanz (kein providedIn:'root'). */
@Injectable()
export class DemoPrivateFinanceApi {
  // Connection Engine V2 (CON-01): Verträge aus dem Haushalt, wenn verbunden — wie backend contract_planned
  // Ohne Angular-Kontext (z. B. Unit-Tests mit `new`) gibt es keine Verbindungen — dann einfach keine Vertragskosten
  private readonly injector: Injector | null = (() => {
    try {
      return inject(Injector);
    } catch {
      return null;
    }
  })();
  private contractPlanned(month: string, rows: { note: string; type: string }[], today: string) {
    if (month < today.slice(0, 7)) return [];
    const links = this.injector?.get(AutoLinksApi, null) as unknown as { activeContractFinance?: () => ContractFacts[] } | null;
    const booked = new Set(rows.filter((t) => t.type === 'EXPENSE').map((t) => (t.note ?? '').trim().toLocaleLowerCase('de')));
    return (links?.activeContractFinance?.() ?? [])
      .filter((c) => !contractFinance(c).problem && !booked.has(c.name.trim().toLocaleLowerCase('de')))
      .flatMap((c) => contractPaymentDays(c, month).map((date) => ({
        kind: 'CONTRACT' as const, key: `contract:${c.name}`, id: null, source_id: null, title: c.name.trim(),
        category: null, amount: costOn(c, date) ?? '0', date,
      })));
  }

  /** R3: Reisebudget im Abreisemonat, wenn die Demo-Reise mit Finanzen verbunden ist (wie backend trip_planned). */
  private tripPlanned(month: string, rows: { note: string; type: string }[], today: string) {
    if (month < today.slice(0, 7)) return [];
    const links = this.injector?.get(AutoLinksApi, null) as unknown as { activeTripFinance?: () => { title: string; start_date: string; amount: string }[] } | null;
    const booked = new Set(rows.filter((t) => t.type === 'EXPENSE').map((t) => (t.note ?? '').trim().toLocaleLowerCase('de')));
    return (links?.activeTripFinance?.() ?? [])
      .filter((t) => t.start_date.startsWith(month) && !booked.has(t.title.trim().toLocaleLowerCase('de')))
      .map((t) => ({ kind: 'TRIP' as const, key: `trip:${t.title}`, id: null, source_id: null, title: t.title.trim(), category: null, amount: t.amount, date: t.start_date }));
  }

  private nextId = 1000;
  private categoryList: FinanceCategory[] = CATEGORIES.map((c) => ({ ...c }));
  private txs: FinanceTransaction[] = [5, 4, 3, 2, 1, 0]
    .flatMap((monthsAgo) => monthRows(monthsAgo))
    .map((row, index) => ({ ...row, id: index + 1, currency: 'EUR' }));
  private budgetList: FinanceBudget[] = [
    { id: 1, month: ym(6, 1), end_month: null, open_ended: true, amount: '3000.00', currency: 'EUR' },
  ];
  private goalList: SavingsGoal[] = [
    this.goal(1, 'Japan', '3000.00', '1800.00', '300.00', ahead(6)),
    this.goal(2, 'Notgroschen', '2000.00', '1200.00', '200.00', ahead(9)),
    this.goal(3, 'Badmintonschuhe', '150.00', '80.00', '25.00', ahead(3)),
    this.goal(4, 'Wohnung', '30000.00', '12000.00', '500.00', ahead(38)),
  ];
  /** Wann sich das Gesparte geändert hat — wie backend SavingsContribution. Steuert, was ein Monat für
   * Sparziele zurücklegt („Gespart“) und füllt „Letzte Einzahlungen“. */
  private contributionList: SavingsContributionDto[] = [
    ...[2, 1, 0].flatMap((monthsAgo) => [
      { goal: 1, goal_title: 'Japan', amount: '300.00', date: ym(monthsAgo, 1) },
      { goal: 2, goal_title: 'Notgroschen', amount: '200.00', date: ym(monthsAgo, 1) },
      { goal: 4, goal_title: 'Wohnung', amount: '500.00', date: ym(monthsAgo, 1) },
      { goal: 3, goal_title: 'Badmintonschuhe', amount: '25.00', date: ym(monthsAgo, 1) },
    ]),
    { goal: 3, goal_title: 'Badmintonschuhe', amount: '50.00', date: ym(1, 26) },
  ].map((c, index) => ({ ...c, id: index + 1 }));

  private goal(id: number, title: string, target: string, current: string, rate: string, date: string): SavingsGoal {
    return {
      id,
      title,
      target_amount: target,
      current_amount: current,
      target_date: date,
      status: 'ACTIVE',
      currency: 'EUR',
      monthly_amount: rate,
      plan_month: ym(6, 1),
      plan_end_month: null,
      plan_open_ended: true,
    };
  }

  // Kopien statt der Live-Referenz — sonst hält Angular ein signal.set() derselben (nur in-place veränderten) Array-
  // Referenz fälschlich für unverändert und Berechnungen bleiben stehen.
  categories(): Observable<FinanceCategory[]> {
    return of(this.categoryList.map((c) => ({ ...c })));
  }
  setupCategories(): Observable<FinanceCategory[]> {
    return this.categories();
  }
  setCategoryLimit(id: number, monthlyGoal: string | null): Observable<FinanceCategory> {
    const found = this.categoryList.find((c) => c.id === id);
    if (!found) return throwError(() => ({ status: 404 }));
    found.monthly_goal = monthlyGoal;
    return of({ ...found });
  }
  createCategory(payload: CategoryPayload): Observable<FinanceCategory> {
    const name = payload.name.trim();
    if (this.categoryList.some((c) => c.name.toLocaleLowerCase('de') === name.toLocaleLowerCase('de')))
      return throwError(() => ({ status: 400, error: { name: ['Diese Kategorie gibt es schon.'] } }));
    // Wie das Backend: unbekannte eigene Kategorien bekommen das neutrale Grau.
    const created: FinanceCategory = { id: this.nextId++, name, color: '#8a93a3', monthly_goal: payload.monthly_goal };
    this.categoryList.push(created);
    return of({ ...created });
  }
  updateCategory(id: number, payload: Partial<CategoryPayload>): Observable<FinanceCategory> {
    const found = this.categoryList.find((c) => c.id === id);
    if (!found) return throwError(() => ({ status: 404 }));
    const name = payload.name?.trim();
    if (name !== undefined && name !== found.name) {
      if (found.name === FALLBACK_CATEGORY)
        return throwError(() => ({ status: 400, error: { name: [`„${FALLBACK_CATEGORY}“ behält seinen Namen.`] } }));
      if (this.categoryList.some((c) => c.id !== id && c.name.toLocaleLowerCase('de') === name.toLocaleLowerCase('de')))
        return throwError(() => ({ status: 400, error: { name: ['Diese Kategorie gibt es schon.'] } }));
      found.name = name;
    }
    if (payload.monthly_goal !== undefined) found.monthly_goal = payload.monthly_goal;
    return of({ ...found });
  }
  deleteCategory(id: number): Observable<void> {
    const found = this.categoryList.find((c) => c.id === id);
    if (!found) return throwError(() => ({ status: 404 }));
    if (found.name === FALLBACK_CATEGORY) return throwError(() => ({ status: 400 }));
    if (this.txs.some((t) => t.category === id)) {
      let fallback = this.categoryList.find((c) => c.name === FALLBACK_CATEGORY);
      if (!fallback) {
        fallback = { id: this.nextId++, name: FALLBACK_CATEGORY, color: '#8a93a3', monthly_goal: null };
        this.categoryList.push(fallback);
      }
      for (const t of this.txs) if (t.category === id) t.category = fallback.id;
    }
    this.categoryList = this.categoryList.filter((c) => c.id !== id);
    return of(undefined);
  }
  transactions(): Observable<FinanceTransaction[]> {
    return of([...this.txs].sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id));
  }
  /** Wie das Backend (finanzen/private_api.py import_rows): Dubletten überspringen, unbekannte Kategorien → Sonstiges. */
  importTransactions(rows: ImportRow[], dryRun: boolean): Observable<ImportResult> {
    const seen = new Set<string>();
    const result: ImportResult = { new: 0, duplicates: 0, invalid: 0, created: 0, rows: [] };
    const fresh: { row: ImportRow; category: FinanceCategory | undefined }[] = [];
    rows.forEach((row, i) => {
      const amount = Number(row.amount);
      if (!(amount >= 0.01 && amount <= 999999.99)) {
        result.invalid++;
        result.rows.push({ row: i + 1, status: 'invalid', message: 'Betrag: ungültig' });
        return;
      }
      const key = `${row.date}|${amount.toFixed(2)}|${row.type}|${row.note.trim().toLocaleLowerCase('de')}`;
      const exists = this.txs.some((t) => `${t.date}|${Number(t.amount).toFixed(2)}|${t.type}|${t.note.trim().toLocaleLowerCase('de')}` === key);
      if (seen.has(key) || exists) {
        result.duplicates++;
        result.rows.push({ row: i + 1, status: 'duplicate', message: 'Schon vorhanden' });
        return;
      }
      seen.add(key);
      const category = this.categoryList.find((c) => row.category && c.name.toLocaleLowerCase('de') === row.category.trim().toLocaleLowerCase('de'));
      result.new++;
      result.rows.push({ row: i + 1, status: 'new', message: '', category: category?.name ?? FALLBACK_CATEGORY });
      fresh.push({ row, category });
    });
    if (dryRun || !fresh.length) return of(result);
    let fallback = this.categoryList.find((c) => c.name === FALLBACK_CATEGORY);
    if (!fallback && fresh.some((f) => !f.category)) {
      fallback = { id: this.nextId++, name: FALLBACK_CATEGORY, color: '#8a93a3', monthly_goal: null };
      this.categoryList.push(fallback);
    }
    for (const { row, category } of fresh) {
      this.txs.push({ id: this.nextId++, amount: Number(row.amount).toFixed(2), type: row.type, category: (category ?? fallback)!.id, date: row.date, note: row.note.trim(), currency: 'EUR' });
    }
    return of({ ...result, created: fresh.length });
  }
  budgets(): Observable<FinanceBudget[]> {
    return of([...this.budgetList]);
  }
  goals(month: string): Observable<SavingsGoal[]> {
    return of(this.goalList.filter((g) => g.status !== 'ARCHIVED' && goalCovers(g, month)).map((g) => ({ ...g, rates: goalRates(g) })));
  }
  archivedGoals(): Observable<SavingsGoal[]> {
    return of(this.goalList.filter((g) => g.status === 'ARCHIVED').map((g) => ({ ...g, rates: goalRates(g) })));
  }
  /** Wie goals/{id}/buchen/: Grenzen 0 … Zielbetrag, Erreicht/Aktiv automatisch, archiviert gesperrt. */
  bookGoal(id: number, body: GoalBookingInput): Observable<SavingsGoal> {
    const goal = this.goalList.find((g) => g.id === id);
    if (!goal) return throwError(() => ({ status: 404 }));
    const isNewBalance = body.new_balance !== undefined;
    const raw = (body.new_balance ?? body.amount ?? '').replace(',', '.');
    const amount = Number(raw);
    if (!/^-?\d+(?:\.\d{1,2})?$/.test(raw) || Math.abs(amount) > 999999.99 ||
        (isNewBalance ? amount < 0 : amount === 0 || (body.kind !== 'CORRECTION' && amount < 0))) {
      return throwError(() => ({ status: 400, error: { amount: ['Bitte einen gültigen Betrag angeben.'] } }));
    }
    if (goal.status === 'ARCHIVED') return throwError(() => ({ status: 400, error: { detail: 'Das Sparziel ist archiviert. Hole es zuerst aus dem Archiv.' } }));
    const before = Math.round(Number(goal.current_amount) * 100);
    const cents = Math.round(amount * 100);
    const change = (isNewBalance ? cents - before : body.kind === 'WITHDRAWAL' ? -cents : cents) / 100;
    const balance = isNewBalance ? amount : Math.round((Number(goal.current_amount) + change) * 100) / 100;
    if (change === 0) return throwError(() => ({ status: 400, error: { amount: ['Der Sparstand ist unverändert.'] } }));
    if (balance < 0) return throwError(() => ({ status: 400, error: { amount: [`Es sind nur ${goal.current_amount.replace('.', ',')} € gespart.`] } }));
    if (balance > Number(goal.target_amount)) return throwError(() => ({ status: 400, error: { amount: ['Damit wäre mehr gespart als das Ziel. Erhöhe zuerst den Zielbetrag.'] } }));
    this.contributionList.push({ id: this.nextId++, goal: id, goal_title: goal.title, amount: money(change), kind: body.kind,
      date: body.date ?? new Date().toLocaleDateString('sv-SE'), note: body.note?.trim().slice(0, 160) });
    goal.current_amount = money(balance);
    if (balance >= Number(goal.target_amount) && goal.status === 'ACTIVE') goal.status = 'COMPLETED';
    else if (balance < Number(goal.target_amount) && goal.status === 'COMPLETED') goal.status = 'ACTIVE';
    return of({ ...goal, rates: goalRates(goal) });
  }
  goalBookings(id: number): Observable<GoalBooking[]> {
    const goal = this.goalList.find((g) => g.id === id);
    const list = this.contributionList.filter((c) => c.goal === id).sort((a, b) => a.date.localeCompare(b.date) || a.id - b.id);
    // D25 auch in der Demo: Stand = Summe der Buchungen. Die Beispiel-Ziele starten mit einem Stand, der älter ist als
    // ihre Einzahlungen — er erscheint als „Anfangsstand“ (wie die Ausgleichs-Buchung der Migration 0027), ohne die
    // Monatszahlen der Demo zu verändern.
    const opening = Math.round((Number(goal?.current_amount ?? 0) - list.reduce((s, c) => s + Number(c.amount), 0)) * 100) / 100;
    let balance = 0;
    const rows: GoalBooking[] = [];
    if (opening !== 0) rows.push({ id: -id, date: list[0]?.date ?? goal?.plan_month ?? new Date().toLocaleDateString('sv-SE'), amount: money(opening), kind: 'OPENING', note: 'Bereits gespart', balance: money((balance += opening)) });
    for (const c of list) {
      rows.push({ id: c.id, date: c.date, amount: c.amount, kind: c.kind ?? (Number(c.amount) < 0 ? 'WITHDRAWAL' : 'CONTRIBUTION'), note: c.note ?? '', balance: money((balance += Number(c.amount))) });
    }
    return of(rows.reverse());
  }
  contributions(from?: string, to?: string): Observable<SavingsContributionDto[]> {
    const rows = from && to ? this.contributionList.filter((c) => c.date >= from && c.date <= to) : this.contributionList;
    return of([...rows].sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id));
  }
  // Wie PrivateFinanceApi.summary(): ohne Angabe gilt der laufende Monat.
  summary(month: string = financeMonth()): Observable<FinanceSummary> {
    return of(this.buildSummary(month));
  }
  /** Wie summary/year/: bis heute dieselben Zahlen wie summary(), künftige Monate nur mit Budget. */
  yearSummary(year: string): Observable<FinanceYearSummary> {
    const current = financeMonth();
    const months = Array.from({ length: 12 }, (_, i): FinanceYearMonth => {
      const month = `${year}-${String(i + 1).padStart(2, '0')}`;
      const state = month > current ? 'future' : month === current ? 'current' : 'past';
      if (state === 'future') {
        const budget = winningBudget(this.budgetList, month);
        return { month, budget: budget ? money(Number(budget.amount)) : null, expenses: null, saved: null, available: null, has_data: false, state };
      }
      const s = this.buildSummary(month);
      return {
        month, budget: s.total, expenses: s.expenses, saved: s.saved, available: s.available,
        has_data: Number(s.expenses) > 0 || Number(s.saved) > 0, state,
      };
    });
    return of({ year, currency: 'EUR', months });
  }
  budgetImpact(id: number): Observable<{ transactions: number; goals: number }> {
    if (!this.budgetList.some((b) => b.id === id)) return throwError(() => ({ status: 404 }));
    const months = new Set(this.txs.map((t) => t.date.slice(0, 7)));
    const goals = this.goalList.filter((g) => g.status !== 'PAUSED' && Number(g.current_amount) > 0).length;
    return of({ transactions: this.txs.filter((t) => months.has(t.date.slice(0, 7))).length, goals });
  }
  previewGoal(payload: object, id?: number): Observable<GoalPreview> {
    const draft = payload as Pick<SavingsGoal, 'current_amount'>;
    const previous = id ? Number(this.goalList.find((g) => g.id === id)?.current_amount ?? 0) : 0;
    const extra = Number(draft.current_amount ?? 0) - previous;
    const month = financeMonth();
    const available = this.buildSummary(month).available;
    const after = available === null ? null : Number(available) - Math.max(0, extra);
    const month_over = after !== null && after < 0 && extra > 0 ? { month, over: money(-after) } : null;
    return of({ month_over, plan_alert: null });
  }
  save(resource: 'transactions' | 'budgets' | 'goals', payload: object, id?: number): Observable<unknown> {
    const list = this.listFor(resource);
    if (id) {
      const index = list.findIndex((row) => (row as { id: number }).id === id);
      if (index === -1) return throwError(() => ({ status: 404 }));
      const before = list[index];
      list[index] = { ...before, ...payload };
      if (resource === 'goals') this.record(list[index] as SavingsGoal, Number((before as SavingsGoal).current_amount));
      return of(list[index]);
    }
    const created = { id: this.nextId++, ...payload };
    (list as unknown[]).push(created);
    if (resource === 'goals') this.record(created as SavingsGoal, 0);
    return of(created);
  }
  delete(resource: 'transactions' | 'budgets' | 'goals', id: number): Observable<void> {
    const list = this.listFor(resource) as { id: number }[];
    const index = list.findIndex((row) => row.id === id);
    if (index === -1) return throwError(() => ({ status: 404 }));
    const [removed] = list.splice(index, 1);
    if (resource === 'transactions') this.deletedTxs.set(id, removed as FinanceTransaction);
    // Wie im Backend: ein gelöschtes Ziel nimmt seine Einzahlungen mit, das Geld ist wieder frei.
    if (resource === 'goals') this.contributionList = this.contributionList.filter((c) => c.goal !== id);
    return of(undefined);
  }

  /** Ü1: wie backend „wiederherstellen“ – die gelöschte Buchung kommt mit derselben ID zurück. */
  private readonly deletedTxs = new Map<number, FinanceTransaction>();
  restoreTransaction(id: number): Observable<FinanceTransaction> {
    const row = this.deletedTxs.get(id);
    if (!row) return throwError(() => ({ status: 404 }));
    this.deletedTxs.delete(id);
    this.txs.push(row);
    this.txs.sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id);
    return of({ ...row });
  }

  /** Jede Änderung des gesparten Betrags zählt in dem Monat, in dem sie passiert (backend _record). */
  private record(goal: SavingsGoal, before: number): void {
    const change = Number(goal.current_amount ?? 0) - before;
    if (!change) return;
    this.contributionList.push({
      id: this.nextId++,
      goal: goal.id,
      goal_title: goal.title,
      amount: money(change),
      date: new Date().toLocaleDateString('sv-SE'),
      kind: before === 0 && !this.contributionList.some((c) => c.goal === goal.id) ? 'OPENING' : 'CORRECTION',
    });
  }

  private listFor(resource: 'transactions' | 'budgets' | 'goals') {
    if (resource === 'transactions') return this.txs;
    if (resource === 'budgets') return this.budgetList;
    return this.goalList;
  }

  /** Rechnet wie das Backend: Restbudget = Monatsbudget − Ausgaben − für Sparziele Zurückgelegtes − vorgemerkte feste
   * Ausgaben. Zurückgelegt ist,
   * was in diesem Monat in nicht pausierte Ziele eingezahlt wurde (vereinfachte Sparraten-Simulation). */
  private buildSummary(month: string, withOverview = true): FinanceSummary {
    const rows = this.txs.filter((t) => t.date.startsWith(month));
    const income = rows.filter((t) => t.type === 'INCOME').reduce((sum, t) => sum + Number(t.amount), 0);
    const expense = rows.filter((t) => t.type === 'EXPENSE').reduce((sum, t) => sum + Number(t.amount), 0);
    const budget = winningBudget(this.budgetList, month);
    const active = new Set(this.goalList.filter((g) => g.status !== 'PAUSED' && g.status !== 'ARCHIVED').map((g) => g.id));
    const saved = this.contributionList
      .filter((c) => c.date.startsWith(month) && active.has(c.goal))
      .reduce((sum, c) => sum + Number(c.amount), 0);
    const covering = this.goalList.filter((g) => g.status !== 'PAUSED' && g.status !== 'ARCHIVED' && goalCovers(g, month));
    const today = new Date().toLocaleDateString('sv-SE');
    // Ein verbundener Vertrag ersetzt eine gleichnamige wiederkehrende Planung (wie im Backend) — nie doppelt
    const contracts = this.contractPlanned(month, rows, today);
    const covered = new Set(contracts.map((c) => c.title.trim().toLocaleLowerCase('de')));
    // Wie calculation.rule_planned: offene Vorkommen wiederkehrender Ausgaben, nur laufender und künftige Monate.
    const rules = month >= today.slice(0, 7)
      ? this.occurrencesBetween(`${month}-01`, `${month}-31`).filter((o) => o.type === 'EXPENSE' && (o.status === 'planned' || o.status === 'due'))
        .map((o) => ({ kind: 'RULE' as const, key: `rule:${o.rule}:${o.date}`, id: null, source_id: o.rule, title: o.title,
          category: o.category, amount: o.amount, date: o.date }))
      : [];
    for (const r of rules) covered.add(r.title.trim().toLocaleLowerCase('de'));
    const planned = [
      ...plannedItems(this.txs, month, today).filter((p) => p.kind !== 'RECURRING' || !covered.has(p.title.trim().toLocaleLowerCase('de'))),
      ...contracts,
      ...rules,
      ...this.tripPlanned(month, rows, today),
    ];
    const plannedTotal = planned.reduce((sum, p) => sum + Number(p.amount), 0);
    // Ausgegeben = bis heute gebucht; zukünftig datierte Transaktionen stecken in „geplant“ (nie doppelt).
    const refunds = rows.filter((t) => t.type === 'REFUND' && t.date <= today).reduce((sum, t) => sum + Number(t.amount), 0);
    const spent = Math.max(0, expense - planned.filter((p) => p.kind === 'TRANSACTION').reduce((sum, p) => sum + Number(p.amount), 0) - refunds);
    const budgetCategories = this.categoryList
      .filter((c) => Number(c.monthly_goal ?? 0) > 0)
      .map((c) => {
        const s = Math.max(0, rows.filter((t) => t.category === c.id && t.date <= today)
          .reduce((sum, t) => sum + (t.type === 'EXPENSE' ? 1 : t.type === 'REFUND' ? -1 : 0) * Number(t.amount), 0));
        const p = planned.filter((i) => i.category === c.id).reduce((sum, i) => sum + Number(i.amount), 0);
        return { id: c.id, name: c.name, color: c.color, limit: money(Number(c.monthly_goal)), spent: money(s), planned: money(p),
          available: money(Number(c.monthly_goal) - s - p) };
      });
    const byCategory = new Map<number, number>();
    for (const t of rows.filter((t) => t.type === 'EXPENSE')) byCategory.set(t.category, (byCategory.get(t.category) ?? 0) + Number(t.amount));
    for (const t of rows.filter((t) => t.type === 'REFUND' && t.date <= today)) byCategory.set(t.category, (byCategory.get(t.category) ?? 0) - Number(t.amount));
    for (const [id, amount] of byCategory) if (amount <= 0) byCategory.delete(id);
    const categories = [...byCategory.entries()]
      .map(([id, amount]) => {
        const category = this.categoryList.find((c) => c.id === id);
        return { id, name: category?.name ?? 'Sonstiges', color: category?.color ?? '#8a93a3', amount: money(amount) };
      })
      .sort((a, b) => Number(b.amount) - Number(a.amount));
    const overview = withOverview ? this.buildOverview(month, income, spent, plannedTotal, saved, planned, budgetCategories, today) : undefined;
    const ruleOccurrences = this.occurrencesBetween(`${month}-01`, `${month}-31`);
    return {
      month,
      currency: 'EUR',
      budget: budget ? budget.amount : null,
      total: budget ? money(Number(budget.amount)) : null,
      saved: money(saved),
      saved_planned: '0.00',
      spent: money(spent),
      planned: money(plannedTotal),
      planned_items: planned.map((p) => ({ ...p, amount: money(Number(p.amount)) })),
      budget_categories: budgetCategories,
      plan_alert: null,
      available: budget ? money(Number(budget.amount) - spent - plannedTotal - saved) : null,
      income: money(income),
      expenses: money(expense),
      savings_target: money(covering.reduce((sum, g) => sum + Number(g.target_amount), 0)),
      savings_current: money(covering.reduce((sum, g) => sum + Number(g.current_amount), 0)),
      has_data: !!budget || rows.length > 0 || covering.length > 0,
      categories,
      recent: rows
        .slice()
        .sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id)
        .slice(0, 5),
      overview,
      // Spezifikation § 7 wie das Backend (calculation.rule_hints): geplante Einnahmen nur ab dem laufenden Monat,
      // nicht bestätigte fällige Vorkommen nur in vergangenen Monaten (FCS-07)
      actual_expenses: money(spent),
      refunds: money(refunds),
      planned_income: money(month >= today.slice(0, 7)
        ? ruleOccurrences.filter((o) => o.type === 'INCOME' && (o.status === 'planned' || o.status === 'due')).reduce((sum, o) => sum + Number(o.amount), 0)
        : 0),
      unallocated_surplus: overview?.unallocated,
      not_booked: month < today.slice(0, 7)
        ? ruleOccurrences.filter((o) => o.status === 'due').map((o) => ({ rule: o.rule, title: o.title, type: o.type, date: o.date, amount: o.amount }))
        : [],
    };
  }

  // ---------- Wiederkehrende Zahlungen, Export (wie finanzen/private_rules.py) ----------
  private ruleList: PaymentRule[] = [];
  private skipped = new Set<string>();
  private occurrencesBetween(from: string, to: string): RuleOccurrence[] {
    const today = new Date().toLocaleDateString('sv-SE');
    const out: RuleOccurrence[] = [];
    const contracts = this.demoContracts();
    for (const rule of this.ruleList) {
      // Vertragsregeln (D27): Rhythmus, Beginn, Ende und Betrag live aus dem Vertrag im Haushaltsordner.
      const contract = rule.source_type === 'CONTRACT' ? contracts.find((c) => String(c.id) === String(rule.source_id)) : undefined;
      const frequency = contract ? CONTRACT_FREQUENCY[contract.billing_cycle] : rule.frequency;
      const anchor = contract?.start_date ?? rule.anchor_date;
      const end = contract ? (runsOut(contract) ? contract.end_date : null) : rule.end_date;
      const plannable = !contract || (contract.cost !== null && Number(contract.cost) > 0);
      const amountOn = (day: string) => (contract ? costOnDay(contract, day) ?? rule.amount : rule.amount);
      const cancelled = new Set(contract && end && rule.active ? occurrenceDates(frequency, anchor, null, from, to).filter((d) => d > end) : []);
      const days = new Set(rule.active && plannable ? occurrenceDates(frequency, anchor, end, from, to) : []);
      for (const d of cancelled) days.add(d);
      for (const t of this.txs) if (t.rule === rule.id && t.occurrence_date && t.occurrence_date >= from && t.occurrence_date <= to) days.add(t.occurrence_date);
      for (const date of [...days].sort()) {
        const booked = this.txs.find((t) => t.rule === rule.id && t.occurrence_date === date);
        const status = booked ? 'booked' : cancelled.has(date) ? 'cancelled' : this.skipped.has(`${rule.id}:${date}`) ? 'skipped' : date <= today ? 'due' : 'planned';
        out.push({ rule: rule.id, title: rule.title, type: rule.type, category: rule.category, date, status,
          amount: booked ? booked.amount : amountOn(date), transaction: booked?.id ?? null, source_type: rule.source_type, source_id: rule.source_id });
      }
    }
    return out.sort((a, b) => a.date.localeCompare(b.date) || a.title.localeCompare(b.title, 'de'));
  }
  /** Demo-Verträge aus dem Demo-Haushalt (synchron, of()). */
  private demoContracts(): FolderEntryDto[] {
    let list: FolderEntryDto[] = [];
    this.injector?.get(HAUSHALT_DATA_PROVIDER, null)?.getFolder().subscribe((rows) => (list = rows.filter((r) => r.kind === 'vertrag')));
    return list;
  }
  planContract(contractId: number | string, category?: number | null): Observable<{ rule: number; created: boolean }> {
    const existing = this.ruleList.find((r) => r.source_type === 'CONTRACT' && String(r.source_id) === String(contractId));
    if (existing) return of({ rule: existing.id, created: false });
    const contract = this.demoContracts().find((c) => String(c.id) === String(contractId));
    if (!contract) return throwError(() => ({ status: 404 }));
    if (!contract.cost || Number(contract.cost) <= 0) return throwError(() => ({ status: 400, error: { detail: 'Trage im Vertrag zuerst den Betrag ein.' } }));
    const rule: PaymentRule = { id: this.nextId++, title: contract.name, type: 'EXPENSE', amount: contract.cost, currency: 'EUR',
      category: category ?? null, frequency: CONTRACT_FREQUENCY[contract.billing_cycle], anchor_date: contract.start_date ?? financeMonth() + '-01',
      end_date: null, active: true, note: '', source_type: 'CONTRACT', source_id: contractId };
    this.ruleList.push(rule);
    return of({ rule: rule.id, created: true });
  }
  unplanContract(contractId: number | string): Observable<void> {
    const rule = this.ruleList.find((r) => r.source_type === 'CONTRACT' && String(r.source_id) === String(contractId));
    return rule ? this.deleteRule(rule.id) : throwError(() => ({ status: 404 }));
  }
  rules(): Observable<PaymentRule[]> {
    return of(this.ruleList.map((r) => ({ ...r })));
  }
  saveRule(payload: PaymentRulePayload, id?: number): Observable<PaymentRule> {
    if (!payload.title.trim()) return throwError(() => ({ status: 400, error: { title: ['Gib der Zahlung einen Namen.'] } }));
    if (payload.end_date && payload.end_date < payload.anchor_date) return throwError(() => ({ status: 400, error: { end_date: ['Das Ende darf nicht vor der ersten Zahlung liegen.'] } }));
    if (id) {
      const index = this.ruleList.findIndex((r) => r.id === id);
      if (index === -1) return throwError(() => ({ status: 404 }));
      this.ruleList[index] = { ...this.ruleList[index], ...payload };
      return of({ ...this.ruleList[index] });
    }
    const rule: PaymentRule = { id: this.nextId++, currency: 'EUR', source_type: '', source_id: null, ...payload };
    this.ruleList.push(rule);
    return of({ ...rule });
  }
  deleteRule(id: number): Observable<void> {
    this.ruleList = this.ruleList.filter((r) => r.id !== id);
    for (const t of this.txs) if (t.rule === id) { t.rule = null; t.occurrence_date = null; }
    return of(undefined);
  }
  occurrences(from: string, to: string): Observable<RuleOccurrence[]> {
    return of(this.occurrencesBetween(from, to));
  }
  bookOccurrence(ruleId: number, date: string, _key?: string, amount?: string): Observable<{ transaction: FinanceTransaction; rule: number; occurrence_date: string }> {
    const rule = this.ruleList.find((r) => r.id === ruleId);
    if (!rule) return throwError(() => ({ status: 404 }));
    if (!occurrenceDates(rule.frequency, rule.anchor_date, rule.end_date, date, date).length) return throwError(() => ({ status: 400, error: { occurrence_date: ['An diesem Tag ist diese Zahlung nicht fällig.'] } }));
    if (this.txs.some((t) => t.rule === ruleId && t.occurrence_date === date)) return throwError(() => ({ status: 409, error: { detail: 'Diese Zahlung ist schon bestätigt.' } }));
    if (this.skipped.has(`${ruleId}:${date}`)) return throwError(() => ({ status: 400, error: { occurrence_date: ['Diese Zahlung ist ausgesetzt. Nimm das Aussetzen zuerst zurück.'] } }));
    const transaction: FinanceTransaction = { id: this.nextId++, amount: amount ?? rule.amount, type: rule.type, category: rule.category ?? 0,
      date, note: rule.title, currency: 'EUR', recurring: false, rule: ruleId, occurrence_date: date, source: 'RULE', attachment_count: 0 };
    this.txs.push(transaction);
    this.txs.sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id);
    return of({ transaction: { ...transaction }, rule: ruleId, occurrence_date: date });
  }
  skipOccurrence(ruleId: number, date: string): Observable<unknown> {
    if (this.txs.some((t) => t.rule === ruleId && t.occurrence_date === date)) return throwError(() => ({ status: 400, error: { occurrence_date: ['Diese Zahlung ist schon bestätigt.'] } }));
    this.skipped.add(`${ruleId}:${date}`);
    return of({ status: 'skipped' });
  }
  unskipOccurrence(ruleId: number, date: string): Observable<void> {
    this.skipped.delete(`${ruleId}:${date}`);
    return of(undefined);
  }
  ruleFromSeries(transactionId: number): Observable<PaymentRule> {
    const source = this.txs.find((t) => t.id === transactionId && t.type === 'EXPENSE');
    if (!source) return throwError(() => ({ status: 400 }));
    const key = (t: FinanceTransaction) => `${t.note.trim().toLowerCase()}|${t.category}`;
    const series = this.txs.filter((t) => t.recurring && t.type === 'EXPENSE' && key(t) === key(source));
    const latest = [...series, source].sort((a, b) => b.date.localeCompare(a.date))[0];
    for (const t of series) t.recurring = false;
    return this.saveRule({ title: latest.note.trim() || 'Wiederkehrend', type: 'EXPENSE', amount: latest.amount, category: latest.category,
      frequency: 'MONTHLY', anchor_date: addMonthsIso(latest.date, 1), end_date: null, active: true, note: '' });
  }
  exportTransactions(): Observable<Blob> {
    return of(new Blob([transactionsCsv(this.txs, this.categoryList)], { type: 'text/csv;charset=utf-8' }));
  }

  // ---------- Budgets mit eigenem Zeitraum (D28) — dieselbe Rechnung wie calculation.period_budget_figures ----------
  private periodList: Omit<PeriodBudget, 'figures' | 'source_label'>[] = [];
  private demoTrips(): BudgetTrip[] {
    let list: BudgetTrip[] = [];
    this.injector?.get(ReisenApi, null)?.trips().subscribe((rows) => (list = (rows ?? []).map((t) => ({ id: t.id, title: t.title, start_date: t.start_date, end_date: t.end_date }))));
    return list;
  }
  private periodFigures(b: Omit<PeriodBudget, 'figures' | 'source_label'>, history = false): PeriodBudgetFigures {
    const today = new Date().toLocaleDateString('sv-SE');
    const inScope = (t: FinanceTransaction) => t.date >= b.start_date && t.date <= b.end_date && (!b.categories.length || b.categories.includes(t.category));
    const rows = this.txs.filter((t) => (t.type === 'EXPENSE' || t.type === 'REFUND') && inScope(t));
    const booked = rows.filter((t) => t.date <= today);
    const sum = (list: FinanceTransaction[]) => list.reduce((s, t) => s + Number(t.amount), 0);
    const refunds = sum(booked.filter((t) => t.type === 'REFUND'));
    const spent = Math.max(0, sum(booked.filter((t) => t.type === 'EXPENSE')) - refunds);
    let planned = sum(rows.filter((t) => t.type === 'EXPENSE' && t.date > today));
    const ruleFrom = b.start_date > today.slice(0, 7) + '-01' ? b.start_date : today.slice(0, 7) + '-01';
    if (ruleFrom <= b.end_date) {
      for (const o of this.occurrencesBetween(ruleFrom, b.end_date)) {
        if (o.type === 'EXPENSE' && (o.status === 'planned' || o.status === 'due') && (!b.categories.length || b.categories.includes(o.category ?? -1))) planned += Number(o.amount);
      }
    }
    const amount = Number(b.amount);
    const floorPct = (part: number) => (amount > 0 ? Math.floor((part * 100) / amount + 1e-9) : 0);
    const state = b.start_date > today ? 'upcoming' : spent > amount ? 'over' : spent + planned > amount ? 'at_risk'
      : floorPct(spent + planned) >= b.warn_percent ? 'warning' : 'ok';
    const figures: PeriodBudgetFigures = { spent: money(spent), refunds: money(refunds), planned: money(planned), remaining: money(amount - spent - planned),
      used_percent: floorPct(spent), bound_percent: floorPct(spent + planned), state, finished: b.end_date < today };
    if (history) {
      const last = b.end_date < today ? b.end_date : today;
      const series: { date: string; spent: string }[] = [];
      let total = 0;
      for (let day = b.start_date; day <= last; day = addDaysIso(day, 1)) {
        total = Math.max(0, total + booked.filter((t) => t.date === day).reduce((s, t) => s + (t.type === 'EXPENSE' ? 1 : -1) * Number(t.amount), 0));
        series.push({ date: day, spent: money(total) });
      }
      figures.history = series;
    }
    return figures;
  }
  private withFigures(b: Omit<PeriodBudget, 'figures' | 'source_label'>, history = false): PeriodBudget {
    const trip = b.source_type === 'TRIP' ? this.demoTrips().find((t) => t.id === b.source_id) : undefined;
    return { ...b, categories: [...b.categories], figures: this.periodFigures(b, history),
      source_label: b.source_type === 'TRIP' ? (trip ? `Reise „${trip.title}“` : 'Reise (nicht mehr sichtbar)') : b.source_type === 'HOUSEHOLD' ? 'Haushalt' : '' };
  }
  periodBudgets(): Observable<PeriodBudget[]> {
    return of([...this.periodList].sort((a, b) => b.start_date.localeCompare(a.start_date)).map((b) => this.withFigures(b)));
  }
  periodBudget(id: number): Observable<PeriodBudget> {
    const found = this.periodList.find((b) => b.id === id);
    return found ? of(this.withFigures(found, true)) : throwError(() => ({ status: 404 }));
  }
  savePeriodBudget(payload: PeriodBudgetPayload, id?: number): Observable<PeriodBudget> {
    const errors: Record<string, string[]> = {};
    if (!payload.title.trim()) errors['title'] = ['Gib dem Budget einen Namen.'];
    if (!(Number(payload.amount) > 0)) errors['amount'] = ['Bitte einen Betrag über 0 eingeben.'];
    if (payload.end_date < payload.start_date) errors['end_date'] = ['Das Ende darf nicht vor dem Beginn liegen.'];
    if (Object.keys(errors).length) return throwError(() => ({ status: 400, error: errors }));
    const clean = { ...payload, source_id: payload.source_type === 'TRIP' ? payload.source_id : null };
    if (id) {
      const index = this.periodList.findIndex((b) => b.id === id);
      if (index === -1) return throwError(() => ({ status: 404 }));
      this.periodList[index] = { ...this.periodList[index], ...clean };
      return of(this.withFigures(this.periodList[index]));
    }
    const created = { id: this.nextId++, currency: 'EUR', ...clean };
    this.periodList.push(created);
    return of(this.withFigures(created));
  }
  deletePeriodBudget(id: number): Observable<void> {
    this.periodList = this.periodList.filter((b) => b.id !== id);
    return of(undefined);
  }
  budgetTrips(): Observable<BudgetTrip[]> {
    return of(this.demoTrips());
  }

  /** Wie calculation.overview_figures: Tatsächliches und Geplantes getrennt, keine Kontostände. */
  private buildOverview(month: string, income: number, spent: number, planned: number, reserved: number,
    plannedItems: { kind: string; date: string; amount: string | number; title: string; id: number | null; source_id: number | string | null; category: number | null; key: string }[],
    budgetCategories: { id: number; name: string; limit: string; spent: string; planned: string; available: string }[], today: string): FinanceSummary['overview'] {
    const moves = this.contributionList.filter((c) => c.date.startsWith(month) && (c.kind === undefined || c.kind === 'CONTRIBUTION' || c.kind === 'WITHDRAWAL'));
    const savedActual = moves.reduce((sum, c) => sum + Number(c.amount), 0);
    const trend = Array.from({ length: 6 }, (_, i) => {
      const m = addMonthsIso(`${month}-01`, i - 5).slice(0, 7);
      const rows = this.txs.filter((t) => t.date.startsWith(m) && t.date <= today);
      const sum = (type: string) => rows.filter((t) => t.type === type).reduce((s, t) => s + Number(t.amount), 0);
      return { month: m, income: money(sum('INCOME')), expenses: money(Math.max(0, sum('EXPENSE') - sum('REFUND'))), future: `${m}-01` > today };
    });
    const horizon = addDaysIso(today, 30);
    const nextMonth = addMonthsIso(`${today.slice(0, 7)}-01`, 1).slice(0, 7);
    const source = month === today.slice(0, 7) ? plannedItems : this.buildSummary(today.slice(0, 7), false).planned_items ?? [];
    const upcoming = [...source, ...(this.buildSummary(nextMonth, false).planned_items ?? [])]
      .filter((i) => i.date >= today && i.date <= horizon)
      .sort((a, b) => a.date.localeCompare(b.date))
      .slice(0, 8)
      .map((i) => ({ ...i, amount: money(Number(i.amount)) })) as PlannedItem[];
    const order = { over: 0, at_risk: 1, warning: 2 } as const;
    const warnings: NonNullable<FinanceSummary['overview']>['warnings'] = [];
    for (const c of budgetCategories) {
      const limit = Number(c.limit), used = Number(c.spent) + Number(c.planned);
      const pct = limit > 0 ? Math.floor((used * 100) / limit + 1e-9) : 0;
      if (pct >= 80) warnings.push({ kind: 'CATEGORY', id: c.id, title: c.name, percent: pct, available: c.available,
        state: Number(c.spent) > limit ? 'over' : used > limit ? 'at_risk' : 'warning' });
    }
    for (const b of this.periodList.filter((p) => p.start_date <= today && p.end_date >= today)) {
      const f = this.periodFigures(b);
      if (f.state === 'warning' || f.state === 'at_risk' || f.state === 'over') warnings.push({ kind: 'PERIOD', id: b.id, title: b.title, percent: f.bound_percent, state: f.state, available: f.remaining });
    }
    warnings.sort((a, b) => order[a.state] - order[b.state] || b.percent - a.percent);
    return {
      actual_expenses: money(spent), surplus: money(income - spent), saved_actual: money(savedActual),
      savings_rate: income > 0 ? Math.floor((Math.max(0, savedActual) * 100) / income + 1e-9) : null,
      reserved: money(reserved), unallocated: money(income - spent - planned - reserved), trend, upcoming, warnings: warnings.slice(0, 6),
    };
  }

  /** Wie calculation.range_figures: Tatsächliches bis heute, Geplantes (spätere Ausgaben + offene Regel-Vorkommen ab heute). */
  rangeSummary(from: string, to: string): Observable<FinanceRangeFigures> {
    const today = new Date().toLocaleDateString('sv-SE');
    const rows = this.txs.filter((t) => t.date >= from && t.date <= to);
    const booked = rows.filter((t) => t.date <= today);
    const sum = (list: FinanceTransaction[], type: string) => list.filter((t) => t.type === type).reduce((s, t) => s + Number(t.amount), 0);
    const income = sum(booked, 'INCOME'), refunds = sum(booked, 'REFUND');
    const actual = Math.max(0, sum(booked, 'EXPENSE') - refunds);
    const saved = this.contributionList.filter((c) => c.date >= from && c.date <= to && (c.kind === undefined || c.kind === 'CONTRIBUTION' || c.kind === 'WITHDRAWAL'))
      .reduce((s, c) => s + Number(c.amount), 0);
    const items: PlannedItem[] = rows.filter((t) => t.type === 'EXPENSE' && t.date > today).map((t) => ({ kind: 'TRANSACTION' as const, key: `tx:${t.id}`,
      id: t.id, source_id: null, title: t.note.trim(), category: t.category, amount: money(Number(t.amount)), date: t.date }));
    const ruleFrom = from > today ? from : today;
    if (ruleFrom <= to) {
      for (const o of this.occurrencesBetween(ruleFrom, to)) {
        if (o.type === 'EXPENSE' && (o.status === 'planned' || o.status === 'due')) items.push({ kind: 'RULE', key: `rule:${o.rule}:${o.date}`, id: null,
          source_id: o.rule as number, title: o.title, category: o.category, amount: o.amount, date: o.date });
      }
    }
    items.sort((a, b) => a.date.localeCompare(b.date) || a.title.localeCompare(b.title, 'de'));
    return of({ from, to, income: money(income), actual_expenses: money(actual), refunds: money(refunds), surplus: money(income - actual),
      saved_actual: money(saved), savings_rate: income > 0 ? Math.floor((Math.max(0, saved) * 100) / income + 1e-9) : null,
      planned: money(items.reduce((s, i) => s + Number(i.amount), 0)), planned_items: items.slice(0, 20) });
  }
}
