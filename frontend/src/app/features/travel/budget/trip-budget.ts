import { Component, computed, inject, input, output, signal } from '@angular/core';
import { AppIcon } from '../../../shared/ui/icons/app-icon';
import { TripSplit } from './trip-split';
import { TripExpenseFinanceCard } from './trip-expense-finance';
import { CurrencyCode } from '../../../shared/ui/currency/currencies';
import { BudgetCategory, Trip, TripBooking, TripBudgetCategory, TripEvent, TripExpense } from '../data/travel-api.service';
import { BUDGET_COLOR, BUDGET_META, budgetRows, formatMoney, percent, totalBudget, tripDays, tripValue } from '../shared/travel-logic';
import { OpenCost, expenseSource, forecast, openCosts, perDay } from '../shared/budget-logic';
import { FxService } from '../../../core/fx/fx.service';
import { HomeCurrency } from '../../../core/fx/home-currency';

const RECENT = 6;
const OPEN_SHOWN = 5;

/** Reise › Budget (seit 31.10.2026: „Noch übrig“ als größte Zahl, darunter ein gestapelter Balken nach Kategorie
 * mit Beschriftung, Ausgaben nach Tag gruppiert): eigenständig; in Finanzen nur, was jemand ausdrücklich übernimmt (E11). Gesamtbudget, ausgegeben, verbleibend — in der Reisewährung, darunter
 * ungefähr in der Heimatwährung (Richtkurs); geplant gegen ausgegeben je Kategorie; die Ausgaben in Originalwährung.
 * Ohne Gesamtbudget nie „0 € Budget / 100 % verbraucht“, sondern nur „Bisher ausgegeben“. */
@Component({
  selector: 'app-trip-budget',
  imports: [AppIcon, TripSplit, TripExpenseFinanceCard],
  templateUrl: './trip-budget.html',
  styleUrls: ['../shared/trip-common.scss', './trip-budget.scss'],
})
export class TripBudget {
  readonly trip = input.required<Trip>();
  readonly planned = input.required<TripBudgetCategory[]>();
  readonly expenses = input.required<TripExpense[]>();
  readonly canEdit = input(true);
  /** Reisebudget (05.12.2026): Buchungen und Programm der Reise – deren Kosten, die noch keine Ausgabe sind. */
  readonly bookings = input<TripBooking[]>([]);
  readonly events = input<TripEvent[]>([]);
  /** Heimatwährung des Betrachters (Einstellungen → Profil). */
  readonly home = inject(HomeCurrency).code;
  readonly addExpense = output<void>();
  readonly editExpense = output<TripExpense>();
  readonly editPlan = output<void>();
  /** Eine Kategorie-Zeile: geplanten Betrag ändern, neu planen oder die Planung entfernen. */
  readonly editCategory = output<BudgetCategory>();
  /** „Als Ausgabe übernehmen“: öffnet den Ausgaben-Dialog, vorausgefüllt aus der Buchung bzw. dem Programmpunkt. */
  readonly adoptCost = output<OpenCost>();

  /** Mehr als eine Person reist mit → „Wer schuldet wem“ und „… hat bezahlt“ (15.11.2026). */
  readonly shared = computed(() => this.trip().participants.length > 1);
  readonly meta = BUDGET_META;
  readonly color = BUDGET_COLOR;
  readonly showAll = signal(false);

  readonly total = computed(() => totalBudget(this.trip(), this.planned()));
  private readonly fx = inject(FxService);
  /** In Reisewährung — jede Ausgabe mit ihrem gespeicherten Wert in Reisewährung, nie roh addiert. */
  readonly spent = computed(() => this.expenses().reduce((s, e) => s + tripValue(e, this.trip().currency), 0));
  /** Ausgaben in anderer Währung, für die beim Speichern kein Kurs verfügbar war — nicht in „Ausgegeben“ enthalten. */
  readonly unconverted = computed(() => this.expenses().filter((e) => e.amount_trip == null && e.currency && e.currency !== this.trip().currency).length);
  readonly showHome = computed(() => this.trip().currency !== this.home());
  readonly left = computed(() => this.total() - this.spent());
  readonly spentPct = computed(() => percent(this.spent(), this.total()));
  readonly rows = computed(() => budgetRows(this.planned(), this.expenses(), this.trip().currency));
  readonly blank = computed(() => !this.total() && !this.expenses().length && !this.open().length);
  /** Gebucht, noch nicht erfasst (docs/travel/TRAVEL_BUDGET.md § 2). */
  readonly open = computed(() => openCosts(this.bookings(), this.events(), this.expenses()));
  readonly showAllOpen = signal(false);
  readonly OPEN_LIMIT = OPEN_SHOWN;
  readonly openShown = computed(() => (this.showAllOpen() ? this.open() : this.open().slice(0, OPEN_SHOWN)));
  /** Prognose in Reisewährung: Ausgegeben + offene Kosten; fremde Währungen zum Richtkurs (ohne Kurs: nicht dabei). */
  readonly outlook = computed(() => forecast(this.spent(), this.open(), (amount, currency) => this.toTrip(amount, currency)));
  readonly outlookLeft = computed(() => this.total() - this.outlook().total);
  /** Reisetage (ohne Termin: keine). Pro Tag nur mit Gesamtbudget. */
  readonly tripDayCount = computed(() => (this.trip().start_date && this.trip().end_date ? tripDays(this.trip()) : 0));
  readonly budgetPerDay = computed(() => (this.total() && this.tripDayCount() ? perDay(this.total(), this.tripDayCount()) : 0));
  readonly source = expenseSource;
  readonly sorted = computed(() => [...this.expenses()].sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id));
  readonly shown = computed(() => (this.showAll() ? this.sorted() : this.sorted().slice(0, RECENT)));
  /** Gestapelter Balken: Ausgaben je Kategorie als Anteil vom Budget (über Budget: vom Ausgegebenen). */
  readonly stack = computed(() => {
    const base = Math.max(this.total(), this.spent());
    if (!base) return [];
    return this.rows()
      .filter((r) => r.spent > 0)
      .map((r) => ({ category: r.category, label: r.label, spent: r.spent, width: (r.spent / base) * 100, color: BUDGET_COLOR[r.category] }));
  });
  readonly stackLabel = computed(() =>
    this.stack().map((s) => `${s.label} ${this.money(s.spent)}`).join(', ') + (this.total() ? ` von ${this.money(this.total())}` : ''),
  );
  /** Ausgaben nach Tag (neueste zuerst) — innerhalb der angezeigten Auswahl. */
  readonly days = computed(() => {
    const groups: { date: string; label: string; items: TripExpense[] }[] = [];
    for (const e of this.shown()) {
      const last = groups.at(-1);
      if (last?.date === e.date) last.items.push(e);
      else groups.push({ date: e.date, label: this.dayLabel(e.date), items: [e] });
    }
    return groups;
  });
  dayLabel(iso: string): string {
    const label = new Date(`${iso}T12:00`).toLocaleDateString('de-DE', { weekday: 'short', day: 'numeric', month: 'long' });
    return iso < this.trip().start_date ? `${label} · vor der Reise` : label;
  }
  /** Vor der Reise gezahlt? Dann steht es dabei — Flüge und Hotels werden oft Monate vorher bezahlt. */
  readonly before = computed(() => this.trip().start_date);

  constructor() {
    this.fx.ensureLoaded();
  }

  /** Offener Betrag in Reisewährung; gleiche Währung genau, sonst Richtkurs, ohne Kurs null. */
  private toTrip(amount: number, currency: CurrencyCode): number | null {
    if (currency === this.trip().currency) return amount;
    return this.fx.preview(amount, currency, this.trip().currency)?.value ?? null;
  }
  /** Offene Kosten: Originalbetrag, darunter ≈ in Reisewährung, wenn anders. */
  openOriginal(item: OpenCost): string {
    return formatMoney(item.amount, item.currency);
  }
  openTrip(item: OpenCost): string {
    if (item.currency === this.trip().currency) return '';
    const value = this.toTrip(item.amount, item.currency);
    return value == null ? 'Umrechnung unbekannt' : '≈ ' + formatMoney(Math.round(value), this.trip().currency, true);
  }
  money(value: number | string, compact = true): string {
    return formatMoney(value, this.trip().currency, compact);
  }
  /** „≈ 1.430 €“ zum aktuellen Richtkurs, auf ganze Einheiten gerundet (Planungswerte); leer bei gleicher Währung,
   * bei 0 oder ohne Kurs. */
  approx(value: number): string {
    if (!this.showHome() || !value) return '';
    const preview = this.fx.preview(value, this.trip().currency, this.home());
    return preview ? '≈ ' + formatMoney(Math.round(preview.value), this.home(), true) : '';
  }
  /** Ausgabe: Originalbetrag in Originalwährung. */
  original(e: TripExpense): string {
    return formatMoney(e.amount, e.currency || this.trip().currency);
  }
  /** Ausgabe: der beim Speichern festgehaltene Vergleichswert — historisch, springt nicht mit späteren Kursen. */
  homeValue(e: TripExpense): string {
    const currency = e.currency || this.trip().currency;
    if (e.amount_home != null && e.home_currency && e.home_currency !== currency) return '≈ ' + formatMoney(e.amount_home, e.home_currency);
    if (e.amount_home == null && currency !== this.home()) return 'Umrechnung unbekannt';
    return '';
  }
  readonly rateNote = computed(() => {
    const state = this.fx.state();
    if (!this.showHome()) return '';
    if (state === 'loading') return 'Kurs wird geladen …';
    if (state === 'unavailable') return 'Umrechnung in die Heimatwährung derzeit nicht verfügbar.';
    return `Umrechnung nach aktuellem Richtkurs (${state.source}, Stand ${this.shortDate(state.rateDate)}). Der tatsächliche Wechselkurs deiner Bank, Karte oder Wechselstube kann abweichen.`;
  });
  shortDate(iso: string): string {
    return new Date(`${iso}T12:00`).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' });
  }
  barWidth(pct: number): number {
    return Math.min(100, Math.max(0, pct));
  }
}
