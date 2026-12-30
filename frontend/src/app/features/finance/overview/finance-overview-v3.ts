import { Component, computed, inject, output } from '@angular/core';
import { LinkHints, connectionHints } from '../../../shared/features/connections/link-hints';
import { SpendCurveChart } from '../../../shared/features/spend-curve/spend-curve';
import { spendCurve } from '../../../shared/features/spend-curve/spend-curve-data';
import { ProgressMeter } from '../../../shared/ui/data/progress-meter';
import { AppIcon } from '../../../shared/ui/icons/app-icon';
import { TermHint } from '../../../shared/ui/term-hint/term-hint';
import { amountsHidden } from '../data/amount-privacy';
import { FINANCE_CONTEXT } from '../finance-context';
import { splitAmount } from '../shared/finance-overview';
import { categoryBudgetStatus, goalReachMonth, tightestFirst } from '../shared/finance-tabs';
import { GoalRidge } from '../shared/ui/goal-ridge';
import { FinanceBudgetWarnings, FinanceUpcoming } from './finance-overview-cards';
import { FinanceRemainingChart } from './remaining-chart';
import { remainingDays } from './remaining-days';

/**
 * Finanzen › Übersicht in der neuen Navigation (D42, freigegeben 30.12.2026): fünf Karten, je eine Frage – Was ist übrig?
 * Was kommt noch? Welches Budget wird knapp? Was war zuletzt? Wie weit ist mein Sparziel? Alle Beträge kommen vom Server
 * (FCS § 6), hier wird nur angeordnet. Alles Weitere zum Monat zeigt die Übersicht darunter (finance-overview-tab).
 */
@Component({
  selector: 'app-finance-overview-v3',
  standalone: true,
  imports: [AppIcon, LinkHints, SpendCurveChart, ProgressMeter, TermHint, GoalRidge, FinanceBudgetWarnings, FinanceUpcoming, FinanceRemainingChart],
  templateUrl: './finance-overview-v3.html',
  styleUrls: ['../shared/finance-blocks.scss', './finance-overview-v3.scss'],
})
export class FinanceOverviewV3 {
  protected readonly ctx = inject(FINANCE_CONTEXT);
  /** „Alle anzeigen“ / „Alle geplanten“: Sprung in die Transaktionsliste. */
  readonly showRows = output<{ kind: 'all' | 'planned'; date?: string }>();
  protected readonly amountsHidden = amountsHidden;
  protected readonly Math = Math;
  protected readonly Number = Number;
  protected readonly status = categoryBudgetStatus;

  protected readonly hasBudget = computed(() => this.ctx.summary()?.total != null);
  /** Große Zahl: übrig, über dem Budget oder (ohne Budget) ausgegeben; Cent kleiner gesetzt. */
  protected readonly amount = computed(() => {
    const s = this.ctx.summary();
    if (amountsHidden()) return { whole: this.ctx.eur(0), rest: '' };
    return splitAmount(this.ctx.money(this.hasBudget() ? (this.ctx.overBudget() ?? s!.available) : this.ctx.spentNow().toFixed(2)));
  });
  protected readonly days = computed(() => {
    const s = this.ctx.summary();
    if (s?.total == null) return [];
    return remainingDays({ month: s.month, total: s.total, saved: s.saved, transactions: this.ctx.transactions(), planned: s.planned_items ?? [], today: this.ctx.todayDay });
  });
  protected readonly curve = computed(() => spendCurve(this.ctx.transactions(), this.ctx.month(), null));
  protected readonly upcoming = computed(() => this.ctx.summary()?.overview?.upcoming ?? []);
  protected readonly plannedFooter = computed(() =>
    this.ctx.plannedTotal() > 0 ? { label: `Im ${this.ctx.monthShort()} geplant`, value: this.ctx.eur(this.ctx.plannedTotal()) } : null,
  );
  protected readonly budgets = computed(() => tightestFirst(this.ctx.catBudgets()).slice(0, 3));
  /** Kategorien stehen schon als Zeile da; Budgets mit eigenem Zeitraum meldet nur dieser Hinweis. */
  protected readonly periodWarnings = computed(() => (this.ctx.summary()?.overview?.warnings ?? []).filter((w) => w.kind === 'PERIOD'));
  protected readonly recent = computed(() => (this.ctx.summary()?.recent ?? []).filter((t) => t.date <= this.ctx.todayDay).slice(0, 5));
  protected readonly links = connectionHints('TRANSACTION', () => this.recent().map((t) => t.id));
  /** Das aktive Ziel, das am weitesten ist. */
  protected readonly goal = computed(() =>
    this.ctx.goals().filter((g) => g.status === 'ACTIVE').sort((a, b) => this.ctx.goalPercent(b) - this.ctx.goalPercent(a) || a.id - b.id)[0] ?? null,
  );
  protected readonly goalNote = computed(() => {
    const g = this.goal();
    if (!g) return '';
    const reach = Number(g.current_amount) < Number(g.target_amount) ? goalReachMonth(g, this.ctx.month()) : null;
    if (!reach) return g.monthly_amount ? 'Betrag erreicht' : 'Ohne Sparrate';
    return `Mit ${this.ctx.eur(g.monthly_amount)} im Monat bist du im ${this.ctx.monthName(reach)} ${reach.slice(0, 4)} am Ziel`;
  });
}
