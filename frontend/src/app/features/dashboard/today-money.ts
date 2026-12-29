import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { AppIcon } from '../../shared/ui/icons/app-icon';
import { amountsHidden, setAmountsHidden } from '../finance/data/amount-privacy';

/** Monatsstand, wie ihn die Startseite berechnet; Beträge sind schon formatiert (und bei Bedarf verdeckt). */
export interface TodayBudget {
  set: boolean;
  over: boolean;
  amount: string;
  of: string;
  monthName: string;
  left: number;
  perDay: string | null;
  /** Ausgegebener Anteil in Prozent. */
  spent: number;
}

/** „Heute“ (V3, Konzept B) › Budget: die eine Zahl, der Rest als Balken, ein Tagessatz. Das Auge verdeckt Beträge wie in Finanzen. */
@Component({
  selector: 'app-today-money',
  imports: [AppIcon, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @let m = budget();
    <section aria-labelledby="money-title">
      <header>
        <h2 id="money-title"><a [routerLink]="path()" [queryParams]="{ tab: m.set ? 'budgets' : 'overview' }">{{ m.set ? 'Budget' : 'Ausgaben' }} im {{ m.monthName }}<app-icon name="arrow" aria-hidden="true" /></a></h2>
        <button type="button" [attr.aria-pressed]="hidden()" (click)="toggle()">
          <app-icon [name]="hidden() ? 'eye' : 'eye-off'" aria-hidden="true" /><span class="sr-only">Beträge ausblenden</span>
        </button>
      </header>
      <p class="amount" [class.is-over]="m.set && m.over">{{ m.amount }}</p>
      @if (!m.set) {
        <p>ausgegeben, ohne Monatsbudget</p>
      } @else {
        <p>{{ m.over ? 'über dem Budget von' : 'übrig von' }} {{ m.of }}</p>
        @if (!hidden()) {
          <div class="bar" aria-hidden="true"><i [style.width.%]="m.over ? 0 : 100 - m.spent"></i></div>
        }
        @if (pace(); as text) { <p class="pace">{{ text }}</p> }
      }
    </section>
  `,
  styles: `
    section { padding: var(--space-3) var(--space-5) var(--space-5); border: var(--border-width) solid var(--border-subtle); border-radius: var(--radius-lg); background: var(--surface-card); }
    header { display: flex; align-items: center; justify-content: space-between; gap: var(--space-2); }
    h2 { margin: 0; font-size: var(--fs-subsection); font-weight: 600; }
    a { display: inline-flex; align-items: center; gap: var(--space-2); min-height: 44px; color: var(--text-primary); text-decoration: none; }
    a app-icon { width: 16px; height: 16px; color: var(--text-secondary); }
    a:hover { text-decoration: underline; text-underline-offset: 3px; }
    button { display: grid; flex: none; place-items: center; width: 44px; height: 44px; margin-right: calc(var(--space-3) * -1); padding: 0; border: 0; border-radius: var(--radius-md); background: none; color: var(--text-secondary); cursor: pointer; }
    button:hover { background: var(--surface-hover); }
    button app-icon { width: 20px; height: 20px; }
    :is(a, button):focus-visible { outline: var(--focus-ring); outline-offset: 0; border-radius: var(--radius-sm); }
    p { margin: 0; color: var(--text-secondary); font-size: var(--fs-secondary); }
    .amount { color: var(--text-primary); font-size: var(--fs-page); font-weight: 600; font-variant-numeric: tabular-nums; letter-spacing: -0.02em; line-height: 1.3; }
    .amount.is-over { color: var(--error); }
    .bar { height: 8px; margin-top: var(--space-4); overflow: hidden; border-radius: var(--radius-pill); background: var(--surface-sunken); }
    .bar i { display: block; height: 100%; border-radius: inherit; background: var(--finance-fill); }
    .pace { margin-top: var(--space-3); }
    .sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
    @media (max-width: 760px) { section { padding: var(--space-2) var(--space-4) var(--space-4); } }
  `,
})
export class TodayMoney {
  readonly budget = input.required<TodayBudget>();
  readonly path = input.required<string>();
  protected readonly hidden = amountsHidden;
  protected readonly pace = computed(() => {
    const { left, perDay, monthName } = this.budget();
    if (!perDay || this.hidden()) return '';
    return left === 1 ? `Heute ist der letzte Tag im ${monthName}` : `Noch ${left} Tage, etwa ${perDay} pro Tag`;
  });
  protected toggle(): void {
    setAmountsHidden(!amountsHidden());
  }
}
