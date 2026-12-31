import { Component, afterNextRender, computed, inject } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { NavigationV3 } from '../../../shared/features/navigation/navigation-v3';
import { FinanceOverviewV3 } from './finance-overview-v3';
import { AppIcon } from '../../../shared/ui/icons/app-icon';
import { SpendCurveChart } from '../../../shared/features/spend-curve/spend-curve';
import { spendCurve, spendingBudget } from '../../../shared/features/spend-curve/spend-curve-data';
import { TermHint } from '../../../shared/ui/term-hint/term-hint';
import { FinanceDateNav } from '../shared/finance-date-nav';
import { groupByDay } from '../shared/finance-overview';
import { FinancePeriodView } from './finance-period';
import { FinanceBudgetWarnings, FinanceMonthFigures, FinanceTrend, FinanceUpcoming } from './finance-overview-cards';
import { amountsHidden, setAmountsHidden } from '../data/amount-privacy';
import { GuideStep, StartGuide } from '../../../shared/features/start-guide/start-guide';
import { FINANCE_CONTEXT, REVIEW_KEY, TransactionKind } from '../finance-context';

/** Finanzen › Übersicht: Monatsbühne, erste Schritte, Monatsrückblick, letzte Transaktionen, Hinweise, Budgets und Sparziele im Blick.
 * Gemeinsamer Zustand (Monat, Daten, Dialog) über FINANCE_CONTEXT von PrivateFinance; Verhalten unverändert. */
@Component({
  selector: 'app-finance-overview-tab',
  standalone: true,
  imports: [NgTemplateOutlet, FinanceOverviewV3, AppIcon, FinanceDateNav, FinancePeriodView, SpendCurveChart, StartGuide, TermHint, FinanceMonthFigures, FinanceTrend, FinanceUpcoming, FinanceBudgetWarnings],
  templateUrl: './finance-overview-tab.html',
  // Reihenfolge wie vor der Aufteilung: Diagramme, Bausteine, Finanz-Look, späte Bausteine, eigene Regeln
  styleUrls: ['../shared/finance-charts.scss', '../shared/finance-blocks.scss', '../shared/_fin-look.scss', '../shared/finance-blocks-late.scss', './finance-overview-tab.scss'],
})
export class FinanceOverviewTab {
  protected readonly ctx = inject(FINANCE_CONTEXT);
  protected readonly navigationV3 = inject(NavigationV3).enabled;
  // Gemeinsame Werte und Aktionen unter ihrem gewohnten Namen (Template unverändert)
  protected readonly importOpen = this.ctx.importOpen;
  protected readonly section = this.ctx.section;
  protected readonly period = this.ctx.period;
  protected readonly periodDay = this.ctx.periodDay;
  protected readonly periodRange = this.ctx.periodRange;
  protected readonly dataVersion = this.ctx.dataVersion;
  protected readonly month = this.ctx.month;
  protected readonly summary = this.ctx.summary;
  /** Übersicht vom Server (FCS § 6.2): Überschuss, Sparquote, Reserviertes, Unverplantes, Verlauf, Anstehendes, Warnungen. */
  protected readonly overview = computed(() => this.ctx.summary()?.overview ?? null);
  protected readonly amountsHidden = amountsHidden;
  toggleAmounts() {
    setAmountsHidden(!amountsHidden());
  }
  protected readonly categories = this.ctx.categories;
  protected readonly transactions = this.ctx.transactions;
  protected readonly budgets = this.ctx.budgets;
  protected readonly goals = this.ctx.goals;
  protected readonly startSteps = this.ctx.startSteps;
  protected readonly showStart = this.ctx.showStart;
  protected readonly startGuide = this.ctx.startGuide;
  protected readonly guideSteps = computed<GuideStep[]>(() => {
    const st = this.ctx.startSteps();
    return [
      { key: 'budgets', title: 'Monatsbudget festlegen', hint: 'Wie viel möchtest du im Monat höchstens ausgeben? Daraus berechnet sich „Im Budget übrig“.', done: st.budget },
      { key: 'transactions', title: 'Erste Ausgabe erfassen', hint: 'Betrag, Kategorie, fertig. Das Datum ist heute vorbelegt.', done: st.transaction,
        alt: { label: 'Oder Kontoauszug als CSV importieren', icon: 'upload' } },
      { key: 'goals', title: 'Sparziel anlegen', hint: 'Für etwas Bestimmtes sparen, z. B. eine Reise. Der Betrag wird vom Budget zurückgelegt.', done: st.goal, optional: true },
    ];
  });
  protected guidePick(key: string) {
    this.open(key as 'budgets' | 'transactions' | 'goals');
  }
  protected readonly plannedHint = this.ctx.plannedHint;
  protected readonly savingsHint = this.ctx.savingsHint;
  protected readonly review = this.ctx.review;
  protected readonly reviewBudget = this.ctx.reviewBudget;
  protected readonly money = this.ctx.money;
  protected readonly plannedSaved = this.ctx.plannedSaved;
  protected readonly plannedTotal = this.ctx.plannedTotal;
  protected readonly spentNow = this.ctx.spentNow;
  protected readonly bookedSaved = this.ctx.bookedSaved;
  protected readonly overBudget = this.ctx.overBudget;
  protected readonly daysLeft = this.ctx.daysLeft;
  protected readonly perDay = this.ctx.perDay;
  protected readonly freeShare = this.ctx.freeShare;
  protected readonly dayGroupLabel = this.ctx.dayGroupLabel.bind(this.ctx);
  protected readonly Math = Math;
  protected readonly monthShort = this.ctx.monthShort;
  protected readonly incomeNow = this.ctx.incomeNow;
  protected readonly delta = this.ctx.delta.bind(this.ctx);
  protected readonly expenseDelta = this.ctx.expenseDelta;
  protected readonly savedNow = this.ctx.savedNow;
  protected readonly savedDelta = this.ctx.savedDelta;
  protected readonly catBudgets = this.ctx.catBudgets;
  protected readonly hints = this.ctx.hints;
  protected readonly goalPercent = this.ctx.goalPercent;
  protected readonly goalIcon = this.ctx.goalIcon;
  protected readonly categoryIcon = this.ctx.categoryIcon;
  protected readonly eur = this.ctx.eur.bind(this.ctx);
  protected readonly rowTitle = this.ctx.rowTitle.bind(this.ctx);
  protected readonly selectTab = this.ctx.selectTab.bind(this.ctx);
  protected readonly openCategories = this.ctx.openCategories.bind(this.ctx);
  protected readonly rows = this.ctx.rows;
  protected readonly monthLabel = this.ctx.monthLabel;
  protected readonly Number = Number;
  protected readonly span = this.ctx.span;
  protected readonly range = this.ctx.range;
  protected readonly categoryName = this.ctx.categoryName.bind(this.ctx);
  protected readonly categoryColor = this.ctx.categoryColor.bind(this.ctx);
  protected readonly open = this.ctx.open.bind(this.ctx);
  protected readonly amount = this.ctx.amount.bind(this.ctx);

  hideReview(month: string) {
    this.ctx.reviewHidden.update((list) => [...list, month]);
    try {
      localStorage.setItem(REVIEW_KEY, JSON.stringify(this.ctx.reviewHidden().slice(-12)));
    } catch {
      /* privater Modus: dann eben nur bis zum Neuladen ausgeblendet */
    }
  }
  /** Monat ohne Budget und ohne jede Bewegung — dann keine Kopfkarte aus Nullen, keine leeren Karten. */
  readonly emptyMonth = computed(() => {
    const s = this.ctx.summary();
    return !!s && s.total === null && !s.has_data;
  });
  readonly recentDays = computed(() => groupByDay((this.ctx.summary()?.recent ?? []).slice(0, 3)));
  /**
   * Übersicht wie in Banking-Apps: Ausgabenkurve des Monats (aufsummiert bis heute, gestrichelt das Budget-Tempo) —
   * nur aus echten Transaktionen und dem Monatsstand, nichts hochgerechnet. Tagessatz: `perDay`.
   */
  readonly curve = computed(() => {
    const s = this.ctx.summary();
    return spendCurve(this.ctx.transactions(), this.ctx.month(), spendingBudget(s?.total, s?.saved));
  });
  readonly incomeDelta = computed(() => this.ctx.delta('INCOME'));
  /** Übersicht: ohne „Monatsbudget prüfen“ (sagt die Kopfkarte) und ohne „liegt im Plan“ (sagt die Zielkarte). */
  readonly overviewHints = computed(() => this.ctx.hints().filter((h) => h.key !== 'budget' && !h.key.startsWith('track-')));
  /** Zur vollständigen Liste im Reiter springen. */
  showTransactions(kind: Extract<TransactionKind, 'all' | 'planned'>, date?: string) {
    const month = date?.slice(0, 7) ?? this.month();
    const changesMonth = month !== this.month();
    this.ctx.selectTab('transactions');
    this.ctx.selectKind(kind);
    if (changesMonth) this.ctx.setMonth(month);

    afterNextRender(() => {
      const target = document.getElementById(changesMonth ? 'main-content' : 'all-rows');
      target?.focus({ preventScroll: true });
      if (changesMonth) window.scrollTo({ top: 0 });
      else target?.scrollIntoView({ block: 'start' });
    }, { injector: this.ctx.renderInjector });
  }
}
