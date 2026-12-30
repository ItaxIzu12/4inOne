import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { Card } from '../../../shared/ui/data/card';
import { Metric } from '../../../shared/ui/data/metric';
import { StatusLabel } from '../../../shared/ui/data/status-label';
import { AppIcon } from '../../../shared/ui/icons/app-icon';
import { TermHint } from '../../../shared/ui/term-hint/term-hint';
import { amountsHidden } from '../data/amount-privacy';
import { FinanceOverview, FinanceRangeFigures, PlannedItem, euros } from '../data/private-finance-api.service';

const SHORT_MONTH = ['Jan.', 'Feb.', 'März', 'Apr.', 'Mai', 'Juni', 'Juli', 'Aug.', 'Sept.', 'Okt.', 'Nov.', 'Dez.'];

/**
 * Übersicht › Monat in Zahlen (FCS § 6.2): nur Werte, die die Kopfkarte nicht schon zeigt — Überschuss, Sparquote,
 * für Sparziele reserviert, unverplanter Überschuss. Alles aus `summary/ › overview` (Backend-Rechenstelle).
 */
@Component({
  selector: 'app-finance-month-figures',
  standalone: true,
  imports: [Card, Metric, TermHint],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-card heading="Monat in Zahlen" [subtitle]="'Nur Erfasstes · ' + monthLabel()">
      <div class="mf">
        <div class="mf__cell">
          <app-metric size="compact" label="Überschuss" [value]="money(o().surplus)" [tone]="+o().surplus < 0 ? 'negative' : 'default'"
            caption="Einnahmen minus tatsächliche Ausgaben" />
        </div>
        <div class="mf__cell">
          <app-metric size="compact" label="Sparquote" [value]="o().savings_rate === null ? '—' : o().savings_rate + ' %'"
            [caption]="o().savings_rate === null ? 'ohne Einnahmen keine Quote' : money(o().saved_actual) + ' gespart von den Einnahmen'" />
        </div>
        <div class="mf__cell">
          <app-metric size="compact" label="Für Sparziele reserviert" [value]="money(o().reserved)" caption="gespart und eingeplante Raten" />
        </div>
        <div class="mf__cell mf__cell--explained">
          <app-metric size="compact" label="Vom Einkommen nach Planung übrig" [value]="money(o().unallocated)" [tone]="+o().unallocated < 0 ? 'negative' : 'area'"
            [caption]="+o().unallocated < 0 ? 'Fehlbetrag: mehr verplant als eingenommen' : 'nach Ausgaben, Geplantem und Sparzielen'" />
          <app-term-hint term="Vom Einkommen nach Planung übrig" text="Einnahmen minus tatsächliche Ausgaben, geplante Zahlungen und für Sparziele Reserviertes. Kein Kontostand — Lumiknot kennt keine Bankguthaben." />
        </div>
      </div>
    </app-card>
  `,
  styles: `
    :host { display: block; container-type: inline-size; }
    .mf { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: var(--space-4) var(--space-5); }
    /* Schmale Spalte (Rechner: dritte Spalte neben der Kopfkarte): untereinander statt gequetscht */
    @container (max-width: 420px) { .mf { grid-template-columns: 1fr; gap: var(--space-3); } }
    .mf__cell { position: relative; padding-top: var(--space-3); border-top: var(--border-width) solid var(--border-subtle); }
    .mf__cell--explained { padding-inline-end: var(--space-5); }
    .mf__cell app-term-hint { position: absolute; top: var(--space-2); right: 0; }
  `,
})
export class FinanceMonthFigures {
  readonly o = input.required<FinanceOverview>();
  readonly monthLabel = input.required<string>();
  money(value: string) {
    return euros(value);
  }
}

/**
 * Übersicht › Einnahmen und Ausgaben der letzten sechs Monate: je Monat zwei beschriftete Säulen (nur Erfasstes, keine
 * Prognose), dazu eine Tabelle für Bildschirmleser. Kein Deko-Diagramm: es beantwortet „Bleibt etwas übrig?“.
 */
@Component({
  selector: 'app-finance-trend',
  standalone: true,
  imports: [Card],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-card heading="Einnahmen und Ausgaben" subtitle="Letzte sechs Monate · nur Erfasstes">
      <div class="tr" aria-hidden="true">
        @for (m of bars(); track m.month) {
          <div class="tr__col" [class.is-current]="m.current">
            <div class="tr__bars">
              <span class="tr__bar tr__bar--in" [style.height.%]="m.inH"></span>
              <span class="tr__bar tr__bar--out" [style.height.%]="m.outH"></span>
            </div>
            <span class="tr__label">{{ m.label }}</span>
          </div>
        }
      </div>
      <p class="tr__legend"><span class="tr__key tr__key--in"></span>Einnahmen <span class="tr__key tr__key--out"></span>Ausgaben</p>
      <p class="tr__summary">{{ summary() }}</p>
      <table class="sr-only">
        <caption>Einnahmen und Ausgaben je Monat</caption>
        <thead><tr><th scope="col">Monat</th><th scope="col">Einnahmen</th><th scope="col">Ausgaben</th></tr></thead>
        <tbody>
          @for (m of bars(); track m.month) {
            <tr><th scope="row">{{ m.label }}</th><td>{{ money(m.income) }}</td><td>{{ money(m.expenses) }}</td></tr>
          }
        </tbody>
      </table>
    </app-card>
  `,
  styles: `
    :host { display: block; }
    .tr { display: grid; grid-template-columns: repeat(6, minmax(0, 1fr)); gap: var(--space-2); height: 150px; align-items: end; }
    .tr__col { display: grid; grid-template-rows: 1fr auto; height: 100%; gap: var(--space-1); }
    .tr__bars { display: flex; align-items: flex-end; justify-content: center; gap: var(--space-1); height: 100%; border-bottom: var(--border-width) solid var(--border-subtle); }
    .tr__bar { width: min(14px, 40%); min-height: 2px; border-radius: var(--radius-xs) var(--radius-xs) 0 0; transition: height var(--motion-base) var(--ease-standard); }
    .tr__bar--in { background: var(--area-fill, var(--brand-primary)); }
    .tr__bar--out { background: var(--text-secondary); }
    .tr__label { text-align: center; font-size: var(--fs-meta); color: var(--text-secondary); }
    .is-current .tr__label { color: var(--text-primary); font-weight: var(--fw-semibold); }
    .tr__legend { display: flex; align-items: center; gap: var(--space-2); margin: var(--space-3) 0 0; font-size: var(--fs-meta); color: var(--text-secondary); }
    .tr__key { display: inline-block; width: 10px; height: 10px; border-radius: var(--radius-xs); }
    .tr__key--in { background: var(--area-fill, var(--brand-primary)); }
    .tr__key--out { background: var(--text-secondary); margin-left: var(--space-2); }
    .tr__summary { margin: var(--space-2) 0 0; font-size: var(--fs-secondary); color: var(--text-secondary); }
  `,
})
export class FinanceTrend {
  readonly trend = input.required<FinanceOverview['trend']>();
  readonly bars = computed(() => {
    const rows = this.trend();
    const top = Math.max(1, ...rows.flatMap((m) => [Number(m.income), Number(m.expenses)]));
    return rows.map((m, i) => ({ ...m, label: SHORT_MONTH[Number(m.month.slice(5, 7)) - 1], current: i === rows.length - 1,
      inH: (Number(m.income) / top) * 100, outH: (Number(m.expenses) / top) * 100 }));
  });
  readonly summary = computed(() => {
    if (amountsHidden()) return 'Beträge sind ausgeblendet.';
    const past = this.trend().filter((m) => !m.future && (Number(m.income) > 0 || Number(m.expenses) > 0));
    if (!past.length) return 'Noch keine Einnahmen oder Ausgaben in den letzten sechs Monaten.';
    const plus = past.filter((m) => Number(m.income) >= Number(m.expenses)).length;
    return `In ${plus} von ${past.length} Monaten mit Einträgen lagen die Einnahmen über den Ausgaben.`;
  });
  money(value: string) {
    return euros(value);
  }
}

const KIND_LABEL: Record<PlannedItem['kind'], string> = {
  TRANSACTION: 'mit späterem Datum erfasst', RECURRING: 'kommt jeden Monat wieder', CONTRACT: 'aus Haushalt › Vertrag',
  TRIP: 'aus Reisen › Budget', RULE: 'wiederkehrende Zahlung',
};

/** Übersicht › Anstehende Zahlungen (nächste 30 Tage): geplant, noch nicht ausgegeben — klar getrennt von Erfasstem. */
@Component({
  selector: 'app-finance-upcoming',
  standalone: true,
  imports: [Card, StatusLabel, AppIcon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-card [heading]="heading()" subtitle="Nächste 30 Tage">
      <button cardAction type="button" class="up__link" (click)="showAll.emit()">Alle geplanten <app-icon name="arrow" aria-hidden="true" /></button>
      @if (items().length) {
        <ul class="up__list">
          @for (i of items(); track i.key + i.date) {
            <li class="up__row">
              <span class="up__date num">{{ day(i.date) }}</span>
              <span class="up__main"><span class="up__title">{{ i.title || 'Ausgabe' }}</span><span class="up__meta">@if (i.date < today) {<b>Fällig</b> · }{{ kind(i) }}</span></span>
              <span class="up__amount num">−{{ money(i.amount) }}</span>
              <app-status-label [text]="i.date < today ? 'Fällig' : 'Geplant'" [tone]="i.date < today ? 'warning' : 'neutral'" />
            </li>
          }
        </ul>
      } @else {
        <p class="up__empty">In den nächsten 30 Tagen ist nichts geplant.</p>
      }
      @if (footer(); as f) { <p class="up__foot"><span>{{ f.label }}</span><b class="num">{{ f.value }}</b></p> }
    </app-card>
  `,
  styles: `
    :host { display: block; container-type: inline-size; }
    .up__list { list-style: none; margin: 0; padding: 0; }
    .up__list li + li { border-top: var(--border-width) solid var(--border-subtle); }
    .up__row { display: grid; grid-template-columns: 56px minmax(0, 1fr) auto auto; align-items: center; gap: var(--space-3); min-height: 56px; }
    .up__date { font-size: var(--fs-meta); font-weight: var(--fw-semibold); color: var(--text-secondary); white-space: nowrap; }
    .up__main { display: flex; flex-direction: column; min-width: 0; }
    .up__title { font-weight: var(--fw-semibold); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .up__meta { font-size: var(--fs-meta); color: var(--text-secondary); }
    .up__amount { color: var(--text-secondary); font-weight: var(--fw-medium); white-space: nowrap; }
    .up__empty { margin: 0; font-size: var(--fs-secondary); color: var(--text-secondary); }
    app-card { box-sizing: border-box; height: 100%; }
    .up__foot { display: flex; justify-content: space-between; gap: var(--space-3); margin: var(--space-2) 0 0; padding-top: var(--space-3); border-top: var(--border-width) solid var(--border-strong); }
    .up__foot b { font-weight: var(--fw-semibold); }
    .up__link { display: inline-flex; align-items: center; gap: var(--space-1); white-space: nowrap; min-height: var(--control-height); border: 0; background: none;
      color: var(--text-link); font: inherit; font-size: var(--fs-secondary); font-weight: var(--fw-semibold); cursor: pointer; }
    .up__link app-icon { width: 16px; height: 16px; }
    .up__link:focus-visible { outline: var(--focus-ring); outline-offset: var(--focus-offset); border-radius: var(--radius-sm); }
    /* Schmale Karte (dritte Spalte am Rechner, Handy): Status steht als Wort in der Unterzeile, die Marke entfällt */
    @container (max-width: 460px) {
      .up__row { grid-template-columns: 48px minmax(0, 1fr) auto; }
      .up__row app-status-label { display: none; }
    }
    @container (min-width: 461px) { .up__meta b { display: none; } }
  `,
})
export class FinanceUpcoming {
  readonly items = input.required<PlannedItem[]>();
  readonly heading = input('Anstehende Zahlungen');
  /** Summenzeile, z. B. was im gezeigten Monat geplant ist. */
  readonly footer = input<{ label: string; value: string } | null>(null);
  readonly showAll = output<void>();
  readonly today = new Date().toLocaleDateString('sv-SE');
  money(value: string) {
    return euros(value);
  }
  day(iso: string) {
    return new Date(`${iso}T12:00:00`).toLocaleDateString('de-DE', { day: 'numeric', month: 'short' });
  }
  kind(i: PlannedItem) {
    return KIND_LABEL[i.kind];
  }
}

/** Budgetwarnungen (Kategorie-Budgets und Budgets mit Zeitraum), nur wenn es etwas zu warnen gibt. */
@Component({
  selector: 'app-finance-budget-warnings',
  standalone: true,
  imports: [StatusLabel],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ul class="bw" aria-label="Budgetwarnungen">
      @for (w of warnings(); track w.kind + w.id) {
        <li class="bw__row">
          <span class="bw__main"><span class="bw__title">{{ w.title }}</span>
            <span class="bw__meta">{{ w.kind === 'PERIOD' ? 'Budget mit Zeitraum' : 'Kategorie-Budget' }} · {{ w.percent }} % gebunden · {{ +w.available >= 0 ? money(w.available) + ' übrig' : money(abs(w.available)) + ' darüber' }}</span></span>
          <app-status-label [text]="text(w.state)" [tone]="w.state === 'over' ? 'error' : 'warning'" />
        </li>
      }
    </ul>
  `,
  styles: `
    :host { display: block; margin-bottom: var(--space-4); }
    .bw { list-style: none; margin: 0; padding: 0; display: grid; gap: var(--space-2); }
    .bw__row { display: flex; justify-content: space-between; align-items: center; gap: var(--space-3); padding: var(--space-2) var(--space-3);
      border-radius: var(--radius-md); background: var(--surface-sunken); }
    .bw__main { display: flex; flex-direction: column; min-width: 0; }
    .bw__title { font-weight: var(--fw-semibold); }
    .bw__meta { font-size: var(--fs-meta); color: var(--text-secondary); }
  `,
})
export class FinanceBudgetWarnings {
  readonly warnings = input.required<FinanceOverview['warnings']>();
  money(value: string) {
    return euros(value);
  }
  abs(value: string) {
    return Math.abs(Number(value)).toFixed(2);
  }
  text(state: 'warning' | 'at_risk' | 'over') {
    return state === 'over' ? 'Überschritten' : state === 'at_risk' ? 'Mit Geplantem darüber' : 'Bald erreicht';
  }
}

/**
 * Zeitraumansicht › Zeitraum in Zahlen (Tag, Woche, eigener Zeitraum): Überschuss, Sparquote und Geplantes im Zeitraum —
 * aus `summary/range/`. Reserviertes und Unverplantes hängen am Monatsbudget und stehen nur in der Monatsansicht.
 */
@Component({
  selector: 'app-finance-range-figures',
  standalone: true,
  imports: [Card, Metric],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-card heading="Zeitraum in Zahlen" [subtitle]="scope() + ' · Erfasstes und Geplantes getrennt'">
      <div class="rf">
        <app-metric size="compact" label="Überschuss" [value]="money(f().surplus)" [tone]="+f().surplus < 0 ? 'negative' : 'default'" caption="Einnahmen minus tatsächliche Ausgaben" />
        <app-metric size="compact" label="Sparquote" [value]="f().savings_rate === null ? '—' : f().savings_rate + ' %'"
          [caption]="f().savings_rate === null ? 'ohne Einnahmen keine Quote' : money(f().saved_actual) + ' gespart'" />
        <app-metric size="compact" label="Geplant im Zeitraum" [value]="money(f().planned)" caption="noch nicht ausgegeben" />
      </div>
      @if (f().planned_items.length) {
        <ul class="rf__list" aria-label="Geplante Zahlungen im Zeitraum">
          @for (i of f().planned_items.slice(0, 5); track i.key) {
            <li><span class="num rf__date">{{ day(i.date) }}</span><span class="rf__title">{{ i.title || 'Ausgabe' }}</span><span class="num rf__amount">−{{ money(i.amount) }}</span></li>
          }
        </ul>
      }
      <p class="rf__note">Für Sparziele reservierte Beträge und der Rest vom Einkommen nach Planung stehen in der Monatsansicht.</p>
    </app-card>
  `,
  styles: `
    :host { display: block; }
    .rf { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: var(--space-4); }
    .rf__list { list-style: none; margin: var(--space-4) 0 0; padding: 0; }
    .rf__list li { display: grid; grid-template-columns: 56px minmax(0, 1fr) auto; gap: var(--space-3); align-items: center; min-height: 40px;
      border-top: var(--border-width) solid var(--border-subtle); font-size: var(--fs-secondary); }
    .rf__date { color: var(--text-secondary); font-size: var(--fs-meta); font-weight: var(--fw-semibold); }
    .rf__title { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .rf__amount { color: var(--text-secondary); }
    .rf__note { margin: var(--space-3) 0 0; font-size: var(--fs-meta); color: var(--text-secondary); }
    @media (max-width: 600px) { .rf { grid-template-columns: 1fr; } }
  `,
})
export class FinanceRangeFiguresCard {
  readonly f = input.required<FinanceRangeFigures>();
  readonly scope = input.required<string>();
  money(value: string) {
    return euros(value);
  }
  day(iso: string) {
    return new Date(`${iso}T12:00:00`).toLocaleDateString('de-DE', { day: 'numeric', month: 'short' });
  }
}
