import { MASKED_AMOUNT, amountsHidden } from './amount-privacy';
import { IDEMPOTENCY_HEADER } from '../../../shared/utils/idempotency';
import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { API_BASE_URL } from '../../../core/api.config';
import { ImportRow } from '../transactions/finance-import';
import { MONTH_ABBR } from '../../../shared/ui/form/date-utils';
export interface FinanceCategory {
  id: number;
  name: string;
  /** Feste Farbe der Kategorie (backend finanzen/category_colors.py), nie nach Listenposition. */
  color: string;
  /** Monatslimit der Kategorie („Kategorie-Budgets“); null = kein Limit. */
  monthly_goal?: string | null;
}
export interface CategoryPayload {
  name: string;
  monthly_goal: string | null;
}
/** Auffang-Kategorie: nicht lösch- oder umbenennbar (backend private_api.FALLBACK_CATEGORY). */
export const FALLBACK_CATEGORY = 'Sonstiges';
/** Wie backend private_api.MAX_CATEGORY_NAME. */
export const MAX_CATEGORY_NAME = 40;
export type TransactionSource = 'MANUAL' | 'IMPORT' | 'RULE' | 'SHOPPING' | 'TRIP' | 'ASSET';
export interface FinanceTransaction {
  id: number;
  amount: string;
  /** REFUND: Erstattung, mindert die Ausgaben ihrer Kategorie (FCS § 3.1). */
  type: 'INCOME' | 'EXPENSE' | 'REFUND';
  category: number;
  /** Erstattung: die ursprüngliche Ausgabe (optional). */
  refund_of?: number | null;
  source?: TransactionSource;
  /** Bestätigtes Vorkommen einer wiederkehrenden Zahlung. */
  rule?: number | null;
  occurrence_date?: string | null;
  attachment_count?: number;
  date: string;
  note: string;
  currency: string;
  /** Kommt jeden Monat wieder (Miete, Gehalt, Abo) — nur eine Markierung, es wird nichts automatisch gebucht. */
  recurring?: boolean;
}
/** Ergebnis von POST transactions/import/ — je Zeile „new“, „duplicate“ oder „invalid“ (mit Grund). */
export interface ImportResult {
  new: number;
  duplicates: number;
  invalid: number;
  created: number;
  rows: { row: number; status: 'new' | 'duplicate' | 'invalid'; message: string; category?: string }[];
}
/** Eine Einzahlung (oder Entnahme, negativ) in ein Sparziel — GET goals/einzahlungen/. */
export interface SavingsContributionDto {
  id: number;
  goal: number;
  goal_title: string;
  amount: string;
  date: string;
  kind?: GoalBookingKind;
  note?: string;
}
export interface FinanceBudget {
  id: number;
  /** Erster Monat, an dem das Budget gilt (immer der 1.). */
  month: string;
  /** Letzter Monat des Zeitraums; leer = nur `month` (oder unbegrenzt bei `open_ended`). */
  end_month: string | null;
  open_ended: boolean;
  amount: string;
  currency: string;
}
export interface SavingsGoal {
  id: number;
  title: string;
  target_amount: string;
  current_amount: string;
  target_date: string | null;
  /** ARCHIVED: abgelegt, bindet nichts, steht nur in der Archiv-Liste. */
  status: 'ACTIVE' | 'COMPLETED' | 'PAUSED' | 'ARCHIVED';
  currency: string;
  /** Sparrate pro Monat und ihr Zeitraum — leer = keine Sparrate. */
  monthly_amount: string | null;
  plan_month: string | null;
  plan_end_month: string | null;
  plan_open_ended: boolean;
  /** Vom Server: fehlender Betrag, benötigte Rate bis zum Zieltermin (aufgerundet), im Plan? */
  rates?: GoalRates;
}
export interface GoalRates {
  missing: string;
  months_left: number | null;
  required_monthly: string | null;
  on_track: boolean | null;
  percent: number;
}
export type GoalBookingKind = 'CONTRIBUTION' | 'WITHDRAWAL' | 'CORRECTION' | 'OPENING';
export type GoalBookingInput = (
  | { kind: Exclude<GoalBookingKind, 'OPENING'>; amount: string; new_balance?: never }
  | { kind: 'CORRECTION'; new_balance: string; amount?: never }
) & { date?: string; note?: string };
/** Eine Buchung im Sparbuch (D25) mit dem Stand danach. */
export interface GoalBooking {
  id: number;
  date: string;
  amount: string;
  kind: GoalBookingKind;
  note: string;
  balance: string;
}
/** Eine geplante Ausgabe des Monats (backend finanzen/private_api.py planned_expenses). „Geplant“ ist nicht
 * „vorgemerkt/pending“ — das bleibt für echte, noch nicht verbuchte Bankumsätze frei. */
export interface PlannedItem {
  /** TRANSACTION: echte Transaktion mit Datum nach heute (id gesetzt). RECURRING: aus einer wiederkehrenden
   * Ausgabe berechnet, noch keine Transaktion (source_id = die zuletzt gebuchte). */
  /** CONTRACT: Vertragskosten aus dem Haushalt (Connection Engine V2), nur berechnet — source_id = Vertrag. */
  /** TRIP: Reisebudget im Abreisemonat (R3, Verbindung „Reisebudget in Finanzen planen“) — source_id = Reise. */
  /** RULE: offenes Vorkommen einer wiederkehrenden Zahlung (D21) — source_id = Regel, bestätigen über rules/…/bestaetigen/. */
  kind: 'TRANSACTION' | 'RECURRING' | 'CONTRACT' | 'TRIP' | 'RULE';
  /** Zuordnung wie im Backend: Notiz (klein, ohne Ränder) | Kategorie-ID. */
  key: string;
  id: number | null;
  source_id: number | null;
  title: string;
  category: number | null;
  amount: string;
  /** Reines Datum (JJJJ-MM-TT), keine Uhrzeit. */
  date: string;
}

export type RuleFrequency = 'WEEKLY' | 'MONTHLY' | 'QUARTERLY' | 'HALF_YEARLY' | 'YEARLY' | 'ONCE';
/** Wiederkehrende Zahlung (D21): Rhythmus und Betrag; Vorkommen werden berechnet und erst beim Bestätigen gebucht. */
export interface PaymentRule {
  id: number;
  title: string;
  type: 'EXPENSE' | 'INCOME';
  amount: string;
  currency: string;
  category: number | null;
  frequency: RuleFrequency;
  anchor_date: string;
  end_date: string | null;
  active: boolean;
  note: string;
  source_type: string;
  /** Vertrag im Haushaltsordner (D27); in der Demo eine Text-ID. */
  source_id: number | string | null;
}
export type PaymentRulePayload = Omit<PaymentRule, 'id' | 'currency' | 'source_type' | 'source_id'>;
/** planned: künftig · due: fällig, noch nicht bestätigt · booked: bestätigt (eine Transaktion) · skipped: ausgesetzt ·
 * cancelled: entfällt, weil der Vertrag gekündigt/beendet ist (D27). */
export type OccurrenceStatus = 'planned' | 'due' | 'booked' | 'skipped' | 'cancelled';
export interface RuleOccurrence {
  rule: number;
  title: string;
  type: 'EXPENSE' | 'INCOME';
  category: number | null;
  date: string;
  amount: string;
  status: OccurrenceStatus;
  transaction: number | null;
  source_type: string;
  source_id: number | string | null;
}
export interface FinanceReceipt {
  id: number;
  name: string;
  content_type: string;
  size: number;
  created_at: string;
}
/** ok · warning (Warnschwelle erreicht) · at_risk (mit Geplantem darüber) · over (verbraucht > Budget) · upcoming. */
export type PeriodBudgetState = 'ok' | 'warning' | 'at_risk' | 'over' | 'upcoming';
export interface PeriodBudgetFigures {
  spent: string;
  refunds: string;
  planned: string;
  remaining: string;
  used_percent: number;
  bound_percent: number;
  state: PeriodBudgetState;
  finished: boolean;
  history?: { date: string; spent: string }[];
}
/** Budget mit eigenem Zeitraum (D28) — läuft parallel zum Monatsbudget, nie addiert. */
export interface PeriodBudget {
  id: number;
  title: string;
  start_date: string;
  end_date: string;
  amount: string;
  currency: string;
  categories: number[];
  source_type: '' | 'TRIP' | 'HOUSEHOLD';
  source_id: number | null;
  warn_percent: number;
  figures: PeriodBudgetFigures;
  source_label: string;
}
export type PeriodBudgetPayload = Pick<PeriodBudget, 'title' | 'start_date' | 'end_date' | 'amount' | 'categories' | 'source_type' | 'source_id' | 'warn_percent'>;
export interface BudgetTrip {
  id: number;
  title: string;
  start_date: string;
  end_date: string;
}

export const RULE_FREQUENCIES: { value: RuleFrequency; label: string }[] = [
  { value: 'MONTHLY', label: 'Monatlich' },
  { value: 'QUARTERLY', label: 'Vierteljährlich' },
  { value: 'HALF_YEARLY', label: 'Halbjährlich' },
  { value: 'YEARLY', label: 'Jährlich' },
  { value: 'WEEKLY', label: 'Wöchentlich' },
  { value: 'ONCE', label: 'Einmalig' },
];

/** Kategorie-Budget eines Monats, vom Server berechnet. available = limit − spent − planned. */
export interface BudgetCategoryFigures {
  id: number;
  name: string;
  color: string;
  limit: string;
  spent: string;
  planned: string;
  available: string;
}

/** Ein Monat aus summary/year/: bis zum laufenden Monat mit denselben Werten wie summary/, künftige nur mit Budget. */
export interface FinanceYearMonth {
  month: string;
  budget: string | null;
  expenses: string | null;
  saved: string | null;
  /** Wie summary.available: Budget − ausgegeben − geplant − Sparbeiträge; null ohne Budget oder in der Zukunft. */
  available: string | null;
  has_data: boolean;
  state: 'past' | 'current' | 'future';
}
export interface FinanceYearSummary {
  year: string;
  currency: string;
  months: FinanceYearMonth[];
}
export interface FinanceSummary {
  month: string;
  currency: string;
  budget: string | null;
  /** Monatsbudget des Monats; null ohne Monatsbudget. */
  total: string | null;
  /** Für Sparziele reserviert; reduziert das Restbudget. */
  saved: string;
  /** Davon nur geplant (Sparrate), noch nicht als gespart gebucht. */
  saved_planned: string;
  /** Aufschlüsselung (Server): verfügbar = Monatsbudget − spent − planned − saved. Bis heute gebuchte Ausgaben. */
  spent?: string;
  /** Geplante Ausgaben gesamt = Summe von planned_items. */
  planned?: string;
  planned_items?: PlannedItem[];
  budget_categories?: BudgetCategoryFigures[];
  /** Erster Monat (12 Monate voraus), in dem die Sparraten das Monatsbudget nach Ausgaben überschreiten — sonst null. */
  plan_alert: { month: string; over: string; planned: string } | null;
  available: string | null;
  income: string;
  expenses: string;
  savings_target: string;
  savings_current: string;
  has_data: boolean;
  /** Nach Betrag sortiert; id ist null für Ausgaben ohne Kategorie. */
  categories: { id: number | null; name: string; color: string; amount: string }[];
  recent: FinanceTransaction[];
  /** Spezifikation § 7 (FCS § 6.1/6.2): tatsächliche Ausgaben (E − F, nie unter 0), Erstattungen, geplante Einnahmen
   *  (nur Anzeige), unverplanter Überschuss und in vergangenen Monaten nicht bestätigte Vorkommen (Hinweis, FCS-07). */
  actual_expenses?: string;
  refunds?: string;
  planned_income?: string;
  unallocated_surplus?: string;
  not_booked?: { rule: number; title: string; type: 'EXPENSE' | 'INCOME'; date: string; amount: string }[];
  /** Übersicht (FCS § 6.2): Tatsächliches und Geplantes getrennt, keine Kontostände. */
  overview?: FinanceOverview;
}
/** Kennzahlen für Tag, Woche oder eigenen Zeitraum (summary/range/) — ohne Reserviertes/Unverplantes (nur je Monat). */
export interface FinanceRangeFigures {
  from: string;
  to: string;
  income: string;
  actual_expenses: string;
  refunds: string;
  surplus: string;
  saved_actual: string;
  savings_rate: number | null;
  planned: string;
  planned_items: PlannedItem[];
}
export type OverviewWarningState = 'warning' | 'at_risk' | 'over';
export interface FinanceOverview {
  /** Bis heute gebuchte Ausgaben − Erstattungen. */
  actual_expenses: string;
  /** Einnahmen − tatsächliche Ausgaben. */
  surplus: string;
  /** Sparbeiträge − Entnahmen im Monat. */
  saved_actual: string;
  /** Gespart / Einnahmen in ganzen Prozent (abgerundet); ohne Einnahmen null. */
  savings_rate: number | null;
  /** Für Sparziele reserviert (inkl. noch nicht eingezahlter Raten). */
  reserved: string;
  /** Einnahmen − Ausgaben − Geplantes − Reserviertes; negativ = Fehlbetrag. */
  unallocated: string;
  trend: { month: string; income: string; expenses: string; future: boolean }[];
  upcoming: PlannedItem[];
  warnings: { kind: 'CATEGORY' | 'PERIOD'; id: number; title: string; percent: number; state: OverviewWarningState; available: string }[];
}
export interface GoalPreview {
  /** Das Monatsbudget nach Ausgaben reicht für die Sparplanung nicht. */
  month_over: { month: string; over: string } | null;
  /** In einem der nächsten Monate reicht das Monatsbudget nach Ausgaben nicht für alle Sparraten. */
  plan_alert: { month: string; over: string; planned: string } | null;
}
/** Farbe für Ausgaben ohne Kategorie (erscheinen als „Sonstiges“) — wie backend category_colors.UNCATEGORISED_COLOR. */
export const UNCATEGORISED_COLOR = '#8a93a3';
/** Gilt dieses Budget im Monat `month` („JJJJ-MM“)? Wie backend MonthlyBudget.covers. */
export function budgetCovers(budget: FinanceBudget, month: string): boolean {
  const start = budget.month.slice(0, 7);
  if (month < start) return false;
  if (budget.open_ended) return true;
  return month <= (budget.end_month ? budget.end_month.slice(0, 7) : start);
}
/** Das Budget, das in `month` gilt: unter allen abdeckenden das mit dem spätesten Start (wie im Backend). */
export function winningBudget(budgets: FinanceBudget[], month: string): FinanceBudget | null {
  return budgets.filter((b) => budgetCovers(b, month)).sort((a, b) => b.month.localeCompare(a.month))[0] ?? null;
}
const shiftYm = (ym: string, delta: number) => {
  const total = Number(ym.slice(0, 4)) * 12 + Number(ym.slice(5, 7)) - 1 + delta;
  return `${Math.floor(total / 12)}-${String((total % 12) + 1).padStart(2, '0')}`;
};
/** Der Zeitraum eines Budgets, den ein ANDERES, später beginnendes Budget übernimmt (`to` null = bis auf Weiteres) —
 * sonst null. Rein zur Warnung im Dialog: `draft` ist, was gerade eingegeben wird (`end` leer = nur der Startmonat,
 * `open` = bis auf Weiteres). Nur die erste zusammenhängende Überdeckung wird gemeldet. */
export function budgetOverride(
  draft: { start: string; end: string; open: boolean },
  others: FinanceBudget[],
): { from: string; to: string | null; amount: string } | null {
  const last = draft.open ? null : draft.end || draft.start;
  let from: string | null = null;
  let amount = '';
  for (let i = 0; i < 240; i++) {
    const month = shiftYm(draft.start, i);
    if (last !== null && month > last) return from ? { from, to: last, amount } : null;
    const taker = others
      .filter((b) => b.month.slice(0, 7) > draft.start && budgetCovers(b, month))
      .sort((a, b) => b.month.localeCompare(a.month))[0];
    if (taker && !from) [from, amount] = [month, taker.amount];
    if (!taker && from) return { from, to: shiftYm(month, -1), amount };
  }
  return from ? { from, to: null, amount } : null;
}
/** „09.2026“ aus „2026-09-01“. */
function shortMonth(iso: string): string {
  return `${iso.slice(5, 7)}.${iso.slice(0, 4)}`;
}
/** Für Menschen: „Nur 09.2026“, „09.2026 bis 12.2026“, „Ab 09.2026, bis auf Weiteres“. */
export function budgetRange(budget: FinanceBudget): string {
  if (budget.open_ended) return `Ab ${shortMonth(budget.month)}, bis auf Weiteres`;
  if (budget.end_month && budget.end_month.slice(0, 7) !== budget.month.slice(0, 7))
    return `${shortMonth(budget.month)} bis ${shortMonth(budget.end_month)}`;
  return `Nur ${shortMonth(budget.month)}`;
}
const MONTHS = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
const longMonth = (iso: string) => `${MONTHS[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}`;
/** Ohne Fachjargon: „August 2026“, „März – Juni 2026“, „November 2025 – Februar 2026“, „Ab November 2025, bis auf Weiteres“. */
export function budgetSpan(budget: FinanceBudget): string {
  if (budget.open_ended) return `Ab ${longMonth(budget.month)}, bis auf Weiteres`;
  if (budget.end_month && budget.end_month.slice(0, 7) !== budget.month.slice(0, 7)) {
    const sameYear = budget.month.slice(0, 4) === budget.end_month.slice(0, 4);
    const from = sameYear ? MONTHS[Number(budget.month.slice(5, 7)) - 1] : longMonth(budget.month);
    return `${from} – ${longMonth(budget.end_month)}`;
  }
  return longMonth(budget.month);
}
/** Gilt dieses Ziel (bzw. dieser Zeitraum aus dem Formular) im Monat `month` („JJJJ-MM“)? Wie backend SavingsGoal.covers. */
export function goalCovers(
  period: { plan_month: string | null; plan_end_month: string | null; plan_open_ended: boolean },
  month: string,
): boolean {
  if (!period.plan_month) return true;
  const start = period.plan_month.slice(0, 7);
  if (month < start) return false;
  if (period.plan_open_ended) return true;
  return month <= (period.plan_end_month ? period.plan_end_month.slice(0, 7) : start);
}
/** Wie die Zieltermine („Ziel Apr. 2027“): „Ab Apr. 2026“, „Juli – Sept. 2031“, „Nov. 2025 – Feb. 2026“, „Nur Apr. 2026“. */
export function planRange(goal: SavingsGoal): string {
  if (!goal.plan_month) return '';
  if (goal.plan_open_ended) return `Ab ${abbrMonth(goal.plan_month)}`;
  if (goal.plan_end_month && goal.plan_end_month.slice(0, 7) !== goal.plan_month.slice(0, 7)) {
    const sameYear = goal.plan_month.slice(0, 4) === goal.plan_end_month.slice(0, 4);
    const from = sameYear ? ABBR[Number(goal.plan_month.slice(5, 7)) - 1] : abbrMonth(goal.plan_month);
    return `${from} – ${abbrMonth(goal.plan_end_month)}`;
  }
  return `Nur ${abbrMonth(goal.plan_month)}`;
}
const ABBR = MONTH_ABBR;
const abbrMonth = (iso: string) => `${ABBR[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}`;
export function financeMonth() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}
export function euros(value: string | null | undefined) {
  if (value == null) return '—';
  if (amountsHidden()) return MASKED_AMOUNT;
  // Kein gültiger Betrag (z. B. „NaN“ aus einer unvollständigen Antwort): Strich statt eines Fehlers, der die ganze
  // Seite anhält (BigInt wirft bei Nicht-Zahlen).
  if (!/^-?\d+(\.\d+)?$/.test(String(value))) {
    const n = Number(value);
    if (!Number.isFinite(n)) return '—';
    value = n.toFixed(2);
  }
  const negative = value.startsWith('-');
  const [whole, decimal = '00'] = value.replace('-', '').split('.');
  return `${negative ? '−' : ''}${BigInt(whole).toLocaleString('de-DE')},${decimal.padEnd(2, '0')} €`;
}
@Injectable({ providedIn: 'root' })
export class PrivateFinanceApi {
  private http = inject(HttpClient);
  private base = `${API_BASE_URL}/finanzen/private`;
  summary(month = financeMonth()) {
    return this.http.get<FinanceSummary>(`${this.base}/summary/`, { params: { month } });
  }
  /** Tag, Woche, eigener Zeitraum: `from`/`to` (JJJJ-MM-TT, beide eingeschlossen). */
  rangeSummary(from: string, to: string) {
    return this.http.get<FinanceRangeFigures>(`${this.base}/summary/range/`, { params: { from, to } });
  }
  /** Das Budgetjahr je Monat in einer Abfrage (Jahreskarte im Budgets-Reiter). */
  yearSummary(year: string) {
    return this.http.get<FinanceYearSummary>(`${this.base}/summary/year/`, { params: { year } });
  }
  categories() {
    return this.http.get<FinanceCategory[]>(`${this.base}/categories/`);
  }
  setupCategories() {
    return this.http.post<FinanceCategory[]>(`${this.base}/categories/setup/`, {});
  }
  transactions() {
    return this.http.get<FinanceTransaction[]>(`${this.base}/transactions/`);
  }
  /** Kontoauszug übernehmen (Zeilen aus finance-import.ts); dryRun = nur prüfen für die Vorschau. */
  importTransactions(rows: ImportRow[], dryRun: boolean, idempotencyKey?: string) {
    const options = idempotencyKey && !dryRun ? { headers: { [IDEMPOTENCY_HEADER]: idempotencyKey } } : {};
    return this.http.post<ImportResult>(`${this.base}/transactions/import/`, { rows, dry_run: dryRun }, options);
  }
  budgets() {
    return this.http.get<FinanceBudget[]>(`${this.base}/budgets/`);
  }
  /** Die Sparziele, die in diesem Monat („JJJJ-MM“) gelten. */
  goals(month: string) {
    return this.http.get<SavingsGoal[]>(`${this.base}/goals/`, { params: { month } });
  }
  /** `idempotencyKey` beim Anlegen: dieselbe Absendung zweimal ergibt nur einen Eintrag (shared/utils/idempotency.ts). */
  save(resource: 'transactions' | 'budgets' | 'goals', payload: object, id?: number, idempotencyKey?: string) {
    return id
      ? this.http.patch(`${this.base}/${resource}/${id}/`, payload)
      : this.http.post(`${this.base}/${resource}/`, payload, idempotencyKey ? { headers: { [IDEMPOTENCY_HEADER]: idempotencyKey } } : {});
  }
  /** Die letzten Einzahlungen in die eigenen Sparziele, neueste zuerst. */
  /** Ohne Zeitraum die letzten Einzahlungen; mit Von/Bis („JJJJ-MM-TT“, beide eingeschlossen) alle im Zeitraum. */
  contributions(from?: string, to?: string) {
    const params: Record<string, string> = from && to ? { von: from, bis: to } : {};
    return this.http.get<SavingsContributionDto[]>(`${this.base}/goals/einzahlungen/`, { params });
  }
  /** Monatslimit einer Kategorie setzen (null = kein Limit). */
  setCategoryLimit(id: number, monthlyGoal: string | null) {
    return this.http.patch<FinanceCategory>(`${this.base}/categories/${id}/`, { monthly_goal: monthlyGoal });
  }
  /** Eigene Kategorie anlegen; die Farbe vergibt das Backend. */
  createCategory(payload: CategoryPayload) {
    return this.http.post<FinanceCategory>(`${this.base}/categories/`, payload);
  }
  /** Name und/oder Limit ändern — „Sonstiges“ behält seinen Namen. */
  updateCategory(id: number, payload: Partial<CategoryPayload>) {
    return this.http.patch<FinanceCategory>(`${this.base}/categories/${id}/`, payload);
  }
  /** Löschen; vorhandene Buchungen wandern im Backend nach „Sonstiges“. */
  deleteCategory(id: number) {
    return this.http.delete<void>(`${this.base}/categories/${id}/`);
  }
  /** Was hängt an diesem Budget? Buchungen/Sparziele in Monaten, die ohne es gar kein Budget mehr hätten. */
  budgetImpact(id: number) {
    return this.http.get<{ transactions: number; goals: number }>(`${this.base}/budgets/${id}/impact/`);
  }
  /** Vorschau VOR dem Speichern: würde die Änderung das Budget sprengen? Speichert nichts. */
  previewGoal(payload: object, id?: number) {
    const url = id ? `${this.base}/goals/${id}/preview/` : `${this.base}/goals/preview/`;
    return this.http.post<GoalPreview>(url, payload);
  }
  delete(resource: 'transactions' | 'budgets' | 'goals', id: number) {
    return this.http.delete(`${this.base}/${resource}/${id}/`);
  }
  /** Ü1: gelöschte Transaktion zurückholen (dieselbe ID, nur kurz nach dem Löschen). */
  restoreTransaction(id: number) {
    return this.http.post<FinanceTransaction>(`${this.base}/transactions/${id}/wiederherstellen/`, {});
  }
  /** CSV der eigenen Transaktionen (Filter wie die Liste), serverseitig gegen Formel-Injektion geschützt. */
  exportTransactions(params: Record<string, string> = {}) {
    return this.http.get(`${this.base}/transactions/export/`, { params, responseType: 'blob' });
  }
  // ---------- Wiederkehrende Zahlungen (D21) ----------
  rules() {
    return this.http.get<PaymentRule[]>(`${this.base}/rules/`);
  }
  saveRule(payload: PaymentRulePayload, id?: number, idempotencyKey?: string) {
    return id
      ? this.http.patch<PaymentRule>(`${this.base}/rules/${id}/`, payload)
      : this.http.post<PaymentRule>(`${this.base}/rules/`, payload, idempotencyKey ? { headers: { [IDEMPOTENCY_HEADER]: idempotencyKey } } : {});
  }
  deleteRule(id: number) {
    return this.http.delete<void>(`${this.base}/rules/${id}/`);
  }
  /** Vorkommen aller Regeln von `from` bis `to` (beide eingeschlossen, JJJJ-MM-TT). */
  occurrences(from: string, to: string) {
    return this.http.get<RuleOccurrence[]>(`${this.base}/rules/vorkommen/`, { params: { from, to } });
  }
  /** Vorkommen bestätigen → genau eine Transaktion; ein zweites Bestätigen antwortet 409. */
  bookOccurrence(rule: number, occurrenceDate: string, idempotencyKey?: string, amount?: string) {
    const body = amount ? { occurrence_date: occurrenceDate, amount } : { occurrence_date: occurrenceDate };
    return this.http.post<{ transaction: FinanceTransaction; rule: number; occurrence_date: string }>(
      `${this.base}/rules/${rule}/bestaetigen/`, body, idempotencyKey ? { headers: { [IDEMPOTENCY_HEADER]: idempotencyKey } } : {});
  }
  skipOccurrence(rule: number, occurrenceDate: string) {
    return this.http.post<unknown>(`${this.base}/rules/${rule}/aussetzen/`, { occurrence_date: occurrenceDate });
  }
  unskipOccurrence(rule: number, occurrenceDate: string) {
    return this.http.delete<void>(`${this.base}/rules/${rule}/aussetzen/`, { params: { occurrence_date: occurrenceDate } });
  }
  /** Eine als „wiederkehrend“ markierte Transaktion in eine Regel umwandeln (Markierung der Serie entfällt). */
  ruleFromSeries(transaction: number) {
    return this.http.post<PaymentRule>(`${this.base}/rules/aus-serie/`, { transaction });
  }
  // ---------- Sparbuch (D25) ----------
  /** Sparbeitrag, Entnahme oder Korrektur. Ein neuer Sparstand wird serverseitig als Differenz gebucht. */
  bookGoal(id: number, body: GoalBookingInput, idempotencyKey?: string) {
    return this.http.post<SavingsGoal>(`${this.base}/goals/${id}/buchen/`, body, idempotencyKey ? { headers: { [IDEMPOTENCY_HEADER]: idempotencyKey } } : {});
  }
  goalBookings(id: number) {
    return this.http.get<GoalBooking[]>(`${this.base}/goals/${id}/buchungen/`);
  }
  archivedGoals() {
    return this.http.get<SavingsGoal[]>(`${this.base}/goals/`, { params: { archiv: '1' } });
  }
  // ---------- Budgets mit eigenem Zeitraum (D28) ----------
  periodBudgets() {
    return this.http.get<PeriodBudget[]>(`${this.base}/period-budgets/`);
  }
  /** Mit Verlauf (Verbrauch Tag für Tag) für die Detailansicht. */
  periodBudget(id: number) {
    return this.http.get<PeriodBudget>(`${this.base}/period-budgets/${id}/`, { params: { verlauf: '1' } });
  }
  savePeriodBudget(payload: PeriodBudgetPayload, id?: number, idempotencyKey?: string) {
    return id
      ? this.http.patch<PeriodBudget>(`${this.base}/period-budgets/${id}/`, payload)
      : this.http.post<PeriodBudget>(`${this.base}/period-budgets/`, payload, idempotencyKey ? { headers: { [IDEMPOTENCY_HEADER]: idempotencyKey } } : {});
  }
  deletePeriodBudget(id: number) {
    return this.http.delete<void>(`${this.base}/period-budgets/${id}/`);
  }
  budgetTrips() {
    return this.http.get<BudgetTrip[]>(`${this.base}/period-budgets/reisen/`);
  }
  // ---------- Verträge & Abos (D27): Vertragsdaten über die Haushalts-API, hier nur die Zahlungsplanung ----------
  /** Zahlung eines Vertrags in Finanzen planen (eine Regel je Vertrag; ein zweiter Aufruf liefert die bestehende). */
  planContract(contractId: number | string, category?: number | null) {
    return this.http.post<{ rule: number; created: boolean }>(`${this.base}/contracts/${contractId}/zahlung/`, category ? { category } : {});
  }
  /** Planung lösen — bestätigte Transaktionen bleiben. */
  unplanContract(contractId: number | string) {
    return this.http.delete<void>(`${this.base}/contracts/${contractId}/zahlung/`);
  }
  // ---------- Belege (D26) ----------
  receipts(transaction: number) {
    return this.http.get<FinanceReceipt[]>(`${this.base}/transactions/${transaction}/belege/`);
  }
  uploadReceipt(transaction: number, file: File) {
    const body = new FormData();
    body.append('file', file);
    return this.http.post<FinanceReceipt>(`${this.base}/transactions/${transaction}/belege/`, body);
  }
  deleteReceipt(transaction: number, id: number) {
    return this.http.delete<void>(`${this.base}/transactions/${transaction}/belege/${id}/`);
  }
  receiptBlob(transaction: number, id: number) {
    return this.http.get(`${this.base}/transactions/${transaction}/belege/${id}/`, { responseType: 'blob' });
  }
}
