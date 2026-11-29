import { ChangeDetectionStrategy, Component, computed, signal } from '@angular/core';
import { AreaTab, AreaTabs } from '../../shared/ui/data/area-tabs';
import { Card } from '../../shared/ui/data/card';
import { Metric } from '../../shared/ui/data/metric';
import { ProgressMeter } from '../../shared/ui/data/progress-meter';
import { SearchField } from '../../shared/ui/data/search-field';
import { SegmentOption, Segmented } from '../../shared/ui/data/segmented';
import { ShareBar, ShareSegment } from '../../shared/ui/data/share-bar';
import { StateBlock } from '../../shared/ui/data/state-block';
import { StatusLabel } from '../../shared/ui/data/status-label';
import { Field } from '../../shared/ui/form/field';
import { Modal } from '../../shared/ui/modal/modal';
import { Brand } from '../../shared/ui/brand/brand';
import { FinTransactionItem, FinTransactionList } from '../finance/shared/ui/transaction-list';

type Tab = 'overview' | 'transactions' | 'budgets' | 'goals';
type Kind = 'ALL' | 'EXPENSE' | 'INCOME' | 'PLANNED';

function isoDaysAgo(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() - days);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/**
 * Katalog der Finanz-Bausteine (nur Entwicklung, Route `/designsystem/finanzen` ist im Produktions-Build nicht
 * enthalten). Zeigt jeden Baustein mit Demo-Daten der Demo-Besetzung, hell und dunkel über das System-Theme.
 * Dokumentation: docs/DESIGN_SYSTEM.md › Daten-Bausteine.
 */
@Component({
  selector: 'app-finance-catalog',
  standalone: true,
  imports: [AreaTabs, Card, Metric, ProgressMeter, SearchField, Segmented, ShareBar, StateBlock, StatusLabel, Field, Modal,
    Brand, FinTransactionList],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { 'data-area': 'finance' },
  template: `
    <main id="main-content" class="catalog" tabindex="-1">
      <header class="catalog__head">
        <app-brand context="finance" />
        <h1>Finanzen · Bausteine</h1>
        <p>Lumiknot Finance Design System — globale Daten-Bausteine im Finanz-Akzent. Nur in der Entwicklung sichtbar.</p>
      </header>

      <section aria-labelledby="h-nav">
        <h2 id="h-nav" class="catalog__h">Lokale Navigation · <code>app-area-tabs</code></h2>
        <app-area-tabs [tabs]="tabs" [selected]="tab()" label="Finanzansichten" idPrefix="cat-tab-" panelId="cat-panel"
          (select)="tab.set($event)" />
        <p id="cat-panel" role="tabpanel" [attr.aria-labelledby]="'cat-tab-' + tab()" class="catalog__note">Gewählt: {{ tab() }}</p>
      </section>

      <div class="catalog__grid">
        <app-card heading="Noch verfügbar im November" subtitle="Monatsbudget 3.000,00 €">
          <app-metric size="hero" label="Noch verfügbar" value="702,29 €" caption="etwa 140 € pro Tag für die restlichen 5 Tage" />
          <div class="catalog__row">
            <app-metric size="compact" label="Einnahmen" value="4.100,00 €" />
            <app-metric size="compact" label="Ausgaben" value="1.272,71 €" />
            <app-metric size="compact" label="Rücklagen" value="1.025,00 €" />
          </div>
        </app-card>

        <app-card heading="Wofür geht dein Geld?" subtitle="Ausgaben im November nach Kategorie">
          <app-share-bar [segments]="shares" label="Ausgaben nach Kategorie" />
        </app-card>

        <app-card heading="Budgets" [level]="2">
          <div class="catalog__stack">
            <div>
              <div class="catalog__line"><span>Lebensmittel</span><app-status-label tone="success" text="Im Rahmen" /></div>
              <app-progress-meter [value]="182" [max]="400" [planned]="40" label="Lebensmittel" valueText="222 € von 400 € gebunden, davon 40 € geplant" />
            </div>
            <div>
              <div class="catalog__line"><span>Freizeit</span><app-status-label tone="warning" text="Bald erreicht" /></div>
              <app-progress-meter [value]="183" [max]="200" label="Freizeit" valueText="183 € von 200 €, noch 17 € übrig" />
            </div>
            <div>
              <div class="catalog__line"><span>Mobilität</span><app-status-label tone="error" text="Überschritten" /></div>
              <app-progress-meter [value]="168" [max]="150" label="Mobilität" valueText="18 € über dem Budget" />
            </div>
          </div>
        </app-card>

        <app-card heading="Sparziel Badmintonschuhe" subtitle="Sophie · Ziel bis März">
          <app-metric label="Gespart" value="85,00 €" caption="von 140,00 € · noch 55,00 €" tone="area" />
          <app-progress-meter [value]="85" [max]="140" label="Sparziel Badmintonschuhe" valueText="85 von 140 Euro gespart" />
        </app-card>
      </div>

      <app-card heading="Transaktionen" subtitle="Filter, Suche und Liste">
        <div class="catalog__filters">
          <app-segmented [options]="kinds" [(value)]="kind" label="Transaktionen filtern" />
          <app-search-field [(value)]="query" label="Transaktionen durchsuchen" placeholder="Suchen nach Titel oder Kategorie" />
        </div>
        @if (filtered().length) {
          <app-fin-transaction-list [items]="filtered()" [selectable]="true" (select)="opened.set($event)" />
        } @else {
          <app-state-block title="Keine Transaktion passt" text="Ändere den Filter oder den Suchbegriff." />
        }
        @if (opened() !== null) { <p class="catalog__note" role="status">Geöffnet: Transaktion {{ opened() }}</p> }
      </app-card>

      <div class="catalog__grid">
        <app-card heading="Laden" [level]="3"><app-state-block kind="loading" [rows]="4" title="Transaktionen werden geladen" /></app-card>
        <app-card heading="Leer" [level]="3">
          <app-state-block title="Noch keine Transaktion" text="Erfasse deine erste Ausgabe — sie erscheint hier mit Kategorie und Tag." actionLabel="Transaktion erfassen" (action)="sheetOpen.set(true)" />
        </app-card>
        <app-card heading="Fehler" [level]="3">
          <app-state-block kind="error" text="Prüfe die Verbindung und versuche es noch einmal." (action)="opened.set('retry')" />
        </app-card>
      </div>

      <app-card heading="Dialog · Bottom Sheet" subtitle="app-modal ist am Rechner ein Dialog, am Handy ein Blatt von unten">
        <button type="button" class="catalog__button" (click)="sheetOpen.set(true)">Transaktion erfassen</button>
      </app-card>

      <app-modal [open]="sheetOpen()" labelledBy="cat-sheet-title" (closed)="sheetOpen.set(false)">
        <h2 id="cat-sheet-title" class="catalog__sheet-title">Neue Transaktion</h2>
        <app-segmented [options]="types" [(value)]="type" label="Art der Transaktion" [fullWidth]="true" />
        <div class="catalog__form">
          <app-field label="Betrag"><input inputmode="decimal" placeholder="0,00" /></app-field>
          <app-field label="Wofür?" [optional]="true"><input placeholder="z. B. Wocheneinkauf" /></app-field>
        </div>
      </app-modal>
    </main>
  `,
  styles: `
    :host { display: block; background: var(--surface-app); color: var(--text-primary); min-height: 100vh; }
    .catalog { max-width: 1120px; margin: 0 auto; padding: var(--space-6) var(--content-padding-x) var(--space-9); display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--space-5); }
    .catalog__head h1 { margin: var(--space-4) 0 var(--space-1); font-family: var(--font-display); font-size: var(--fs-page); letter-spacing: -0.03em; }
    .catalog__head p, .catalog__note { margin: 0; color: var(--text-secondary); font-size: var(--fs-secondary); }
    .catalog__h { font-size: var(--fs-meta); font-weight: var(--fw-semibold); color: var(--text-secondary); margin: 0 0 var(--space-2); }
    .catalog__grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 340px), 1fr)); gap: var(--space-5); }
    .catalog__row { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: var(--space-3); margin-top: var(--space-5);
      padding-top: var(--space-4); border-top: var(--border-width) solid var(--border-subtle); }
    .catalog__stack { display: grid; gap: var(--space-4); }
    .catalog__line { display: flex; justify-content: space-between; align-items: center; gap: var(--space-2); margin-bottom: var(--space-2);
      font-weight: var(--fw-semibold); font-size: var(--fs-secondary); }
    .catalog__filters { display: grid; grid-template-columns: auto minmax(200px, 1fr); gap: var(--space-3); margin-bottom: var(--space-4); }
    @media (max-width: 760px) { .catalog__filters { grid-template-columns: minmax(0, 1fr); } .catalog__row { grid-template-columns: 1fr; } }
    .catalog__button { min-height: var(--button-height); padding: 0 var(--space-4); border: 0; border-radius: var(--button-radius);
      background: var(--button-primary-bg); color: var(--button-primary-fg); font: inherit; font-weight: var(--fw-semibold); cursor: pointer; }
    .catalog__button:focus-visible { outline: var(--focus-ring); outline-offset: var(--focus-offset); }
    .catalog__sheet-title { margin: 0 0 var(--space-4); font-family: var(--font-display); font-size: var(--fs-section); }
    .catalog__form { display: grid; gap: var(--space-4); margin-top: var(--space-4); }
  `,
})
export class FinanceCatalog {
  readonly tabs: AreaTab<Tab>[] = [
    { key: 'overview', label: 'Übersicht', icon: 'finance' },
    { key: 'transactions', label: 'Transaktionen', icon: 'coins' },
    { key: 'budgets', label: 'Budgets', icon: 'pie' },
    { key: 'goals', label: 'Sparziele', icon: 'piggy' },
  ];
  readonly kinds: SegmentOption<Kind>[] = [
    { value: 'ALL', label: 'Alle' },
    { value: 'EXPENSE', label: 'Ausgaben' },
    { value: 'INCOME', label: 'Einnahmen' },
    { value: 'PLANNED', label: 'Geplant' },
  ];
  readonly types: SegmentOption<'EXPENSE' | 'INCOME'>[] = [
    { value: 'EXPENSE', label: 'Ausgabe' },
    { value: 'INCOME', label: 'Einnahme' },
  ];
  readonly shares: ShareSegment[] = [
    { id: 'wohnen', label: 'Wohnen', amount: 820, color: 'var(--household-accent)' },
    { id: 'lebensmittel', label: 'Lebensmittel', amount: 182.4, color: 'var(--chart-red)' },
    { id: 'mobilitaet', label: 'Mobilität', amount: 168, color: 'var(--organization-accent)' },
    { id: 'freizeit', label: 'Freizeit', amount: 64.3, color: 'var(--chart-amber)' },
    { id: 'gesundheit', label: 'Gesundheit', amount: 23.01, color: 'var(--finance-accent)' },
    { id: 'reisen', label: 'Reisen', amount: 15, color: 'var(--travel-accent)' },
    { id: 'sonstiges', label: 'Sonstiges', amount: 9, color: 'var(--text-secondary)' },
  ];
  readonly transactions: FinTransactionItem[] = [
    { id: 1, title: 'Wocheneinkauf', meta: 'Lebensmittel · Sophie', amount: 84.2, type: 'EXPENSE', date: isoDaysAgo(0), icon: 'apple', color: 'var(--chart-red)' },
    { id: 2, title: 'Gehalt', meta: 'Einnahme', amount: 3100, type: 'INCOME', date: isoDaysAgo(1), icon: 'coins', color: 'var(--finance-accent)' },
    { id: 3, title: 'Laufschuhe zurückgegeben', meta: 'Freizeit', amount: 30, type: 'REFUND', date: isoDaysAgo(1), icon: 'shirt', color: 'var(--chart-amber)' },
    { id: 4, title: 'Bahncard', meta: 'Mobilität', amount: 59, type: 'EXPENSE', date: isoDaysAgo(3), icon: 'train', color: 'var(--organization-accent)' },
    { id: 5, title: 'Miete', meta: 'Wohnen · aus Haushalt › Vertrag', amount: 820, type: 'EXPENSE', date: isoDaysAgo(-3), planned: true, icon: 'home', color: 'var(--household-accent)' },
  ];

  readonly tab = signal<Tab>('overview');
  readonly kind = signal<Kind>('ALL');
  readonly type = signal<'EXPENSE' | 'INCOME'>('EXPENSE');
  readonly query = signal('');
  readonly opened = signal<number | string | null>(null);
  readonly sheetOpen = signal(false);

  readonly filtered = computed(() => {
    const q = this.query().trim().toLowerCase();
    return this.transactions.filter((t) => {
      const kindOk =
        this.kind() === 'ALL' ||
        (this.kind() === 'PLANNED' ? t.planned : !t.planned && (this.kind() === 'INCOME' ? t.type !== 'EXPENSE' : t.type === 'EXPENSE'));
      return kindOk && (!q || `${t.title} ${t.meta ?? ''}`.toLowerCase().includes(q));
    });
  });
}
