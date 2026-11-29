import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { AppIcon, IconName } from '../../../../shared/ui/icons/app-icon';
import { MASKED_AMOUNT, amountsHidden } from '../../data/amount-privacy';

export type FinTransactionType = 'INCOME' | 'EXPENSE' | 'REFUND';

export interface FinTransactionItem {
  readonly id: number | string;
  readonly title: string;
  /** Zweite Zeile, z. B. „Lebensmittel · Wocheneinkauf“. */
  readonly meta?: string;
  readonly amount: number;
  readonly type: FinTransactionType;
  /** ISO-Datum JJJJ-MM-TT. */
  readonly date: string;
  /** Geplant (FCS § 3.2): noch nicht gebucht, zählt in „Geplant“. */
  readonly planned?: boolean;
  /** Kategoriefarbe (Datenfarbe) für den Punkt am Symbol. */
  readonly color?: string;
  readonly icon?: IconName;
}

interface DayGroup {
  readonly date: string;
  readonly label: string;
  readonly total: number;
  readonly items: readonly FinTransactionItem[];
}

const euro = new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' });

/** Vorzeichen nach Art: Ausgabe −, Einnahme und Erstattung + (FCS § 3.1: Erstattung mindert Ausgaben). */
export function signedAmount(item: Pick<FinTransactionItem, 'amount' | 'type'>): string {
  const value = amountsHidden() ? MASKED_AMOUNT : euro.format(Math.abs(item.amount));
  return item.type === 'EXPENSE' ? `−${value}` : `+${value}`;
}

/** Tagessumme einer Gruppe: Ausgaben − Erstattungen; Einnahmen und Geplantes zählen nicht (wie „ausgegeben“). */
export function dayTotal(items: readonly FinTransactionItem[]): number {
  return items.reduce((sum, i) => (i.planned ? sum : i.type === 'EXPENSE' ? sum + i.amount : i.type === 'REFUND' ? sum - i.amount : sum), 0);
}

export function dayLabel(iso: string, today = new Date()): string {
  const day = new Date(`${iso}T12:00:00`);
  const startOf = (d: Date) => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
  const diff = Math.round((startOf(today) - startOf(day)) / 86_400_000);
  if (diff === 0) return 'Heute';
  if (diff === 1) return 'Gestern';
  if (diff === -1) return 'Morgen';
  return day.toLocaleDateString('de-DE', { weekday: 'short', day: 'numeric', month: 'short' });
}

/**
 * Transaktionsliste der Finanzen (DESIGN.md › Finanzen: „Listen nach Tagen mit Tagessumme, Ausgaben in Tinte,
 * Einnahmen grün“). Je Zeile Symbol mit Kategoriefarbe, Titel, Meta, Betrag mit Vorzeichen; Geplantes ruhiger mit
 * Uhr-Symbol und dem Wort „Geplant“; Erstattungen mit dem Wort „Erstattung“. Mit `selectable` ist jede Zeile ein
 * Knopf (öffnet die Transaktion).
 */
@Component({
  selector: 'app-fin-transaction-list',
  standalone: true,
  imports: [AppIcon, NgTemplateOutlet],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @for (group of groups(); track group.date) {
      <section class="txl__day" [attr.aria-labelledby]="'txl-' + uid + '-' + group.date">
        <h3 class="txl__head" [id]="'txl-' + uid + '-' + group.date">
          <span>{{ group.label }}</span>
          @if (group.total !== 0) {
            <span class="txl__total num"><span class="sr-only">Ausgaben an diesem Tag: </span>{{ format(group.total) }}</span>
          }
        </h3>
        <ul class="txl__list">
          @for (item of group.items; track item.id) {
            <li>
              @if (selectable()) {
                <button type="button" class="txl__row" (click)="select.emit(item.id)">
                  <ng-container *ngTemplateOutlet="row; context: { $implicit: item }" />
                </button>
              } @else {
                <div class="txl__row">
                  <ng-container *ngTemplateOutlet="row; context: { $implicit: item }" />
                </div>
              }
            </li>
          }
        </ul>
      </section>
    }
    <ng-template #row let-item>
      <span class="txl__icon" [style.--cat]="item.color || null" aria-hidden="true">
        <app-icon [name]="item.planned ? 'clock' : item.icon || 'tag'" />
      </span>
      <span class="txl__text">
        <span class="txl__title">{{ item.title }}</span>
        @if (item.meta || item.planned || item.type === 'REFUND') {
          <span class="txl__meta">
            @if (item.planned) { <span class="txl__flag">Geplant</span> }
            @if (item.type === 'REFUND') { <span class="txl__flag">Erstattung</span> }
            {{ item.meta }}
          </span>
        }
      </span>
      <span class="txl__amount num" [class.is-income]="item.type !== 'EXPENSE'" [class.is-planned]="item.planned">
        {{ signed(item) }}
      </span>
    </ng-template>
  `,
  styles: `
    :host { display: block; }
    .txl__day + .txl__day { margin-top: var(--space-4); }
    .txl__head {
      display: flex; justify-content: space-between; gap: var(--space-3); margin: 0 0 var(--space-1);
      font-size: var(--fs-meta); font-weight: var(--fw-semibold); color: var(--text-secondary); letter-spacing: 0.01em;
    }
    .txl__total { font-weight: var(--fw-medium); }
    .txl__list { list-style: none; margin: 0; padding: 0; }
    .txl__list li + li { border-top: var(--border-width) solid var(--border-subtle); }
    .txl__row {
      display: grid; grid-template-columns: 40px minmax(0, 1fr) auto; align-items: center; gap: var(--space-3);
      width: 100%; min-height: 60px; padding: var(--space-2) 0; border: 0; background: none; color: inherit; font: inherit; text-align: left;
    }
    button.txl__row { cursor: pointer; border-radius: var(--radius-sm); }
    button.txl__row:hover { background: var(--surface-hover); }
    button.txl__row:focus-visible { outline: var(--focus-ring); outline-offset: 2px; }
    .txl__icon {
      position: relative; display: grid; place-items: center; width: 40px; height: 40px; border-radius: var(--radius-md);
      background: var(--surface-pressed); color: var(--text-secondary);
    }
    .txl__icon::after {
      content: ''; position: absolute; right: -1px; bottom: -1px; width: 10px; height: 10px; border-radius: 50%;
      background: var(--cat, transparent); box-shadow: 0 0 0 2px var(--surface-card);
    }
    .txl__icon app-icon { width: 18px; height: 18px; }
    .txl__text { display: flex; flex-direction: column; min-width: 0; gap: 2px; }
    .txl__title { font-weight: var(--fw-semibold); font-size: var(--fs-body); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .txl__meta { font-size: var(--fs-meta); color: var(--text-secondary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .txl__flag { font-weight: var(--fw-semibold); }
    .txl__flag::after { content: ' ·'; font-weight: var(--fw-regular); }
    .txl__flag:last-child::after { content: ''; }
    .txl__amount { font-weight: var(--fw-semibold); font-size: var(--fs-body); white-space: nowrap; color: var(--text-primary); }
    .txl__amount.is-income { color: var(--success); }
    .txl__amount.is-planned { color: var(--text-secondary); font-weight: var(--fw-medium); }
  `,
})
export class FinTransactionList {
  private static next = 0;
  readonly uid = ++FinTransactionList.next;
  readonly items = input.required<readonly FinTransactionItem[]>();
  readonly selectable = input(false);
  readonly select = output<FinTransactionItem['id']>();

  readonly groups = computed<DayGroup[]>(() => {
    const byDay = new Map<string, FinTransactionItem[]>();
    for (const item of [...this.items()].sort((a, b) => b.date.localeCompare(a.date))) {
      byDay.set(item.date, [...(byDay.get(item.date) ?? []), item]);
    }
    return [...byDay].map(([date, items]) => ({ date, label: dayLabel(date), total: dayTotal(items), items }));
  });

  format(value: number) {
    if (amountsHidden()) return MASKED_AMOUNT;
    return value < 0 ? `+${euro.format(-value)}` : `−${euro.format(value)}`;
  }
  signed(item: FinTransactionItem) {
    return signedAmount(item);
  }
}
