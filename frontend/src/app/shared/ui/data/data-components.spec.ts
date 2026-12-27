import { Component, Type, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { AreaTab, AreaTabs } from './area-tabs';
import { Card } from './card';
import { Metric } from './metric';
import { ProgressMeter, floorPercent } from './progress-meter';
import { SearchField } from './search-field';
import { SegmentOption, Segmented } from './segmented';
import { ShareBar, ShareSegment } from './share-bar';
import { StateBlock, StateKind } from './state-block';
import { StatusLabel } from './status-label';

function render<T>(type: Type<T>) {
  const fixture = TestBed.createComponent(type);
  fixture.detectChanges();
  return { fixture, el: fixture.nativeElement as HTMLElement, host: fixture.componentInstance };
}

describe('floorPercent (FCS § 6.3)', () => {
  it('rounds down so 100 % only shows when the limit is really reached, and does not cap above', () => {
    expect(floorPercent(99.6, 100)).toBe(99);
    expect(floorPercent(100, 100)).toBe(100);
    expect(floorPercent(150, 100)).toBe(150);
    expect(floorPercent(0.3 * 3, 0.9)).toBe(100); // Gleitkomma darf nicht auf 99 fallen
    expect(floorPercent(10, 0)).toBe(0);
  });
});

@Component({
  standalone: true,
  imports: [Metric, Card, StatusLabel],
  template: `
    <app-card heading="Noch verfügbar" subtitle="November">
      <button cardAction type="button">Mehr</button>
      <app-metric size="hero" label="Noch verfügbar" value="702,29 €" caption="etwa 140 € pro Tag" tone="area" />
    </app-card>
    <app-card heading="Klein" [level]="3"><app-status-label tone="error" text="Überschritten" /></app-card>
  `,
})
class CardHost {}

describe('Card, Metric, StatusLabel', () => {
  it('labels the card region by its heading and keeps the value readable with its label', () => {
    const { el } = render(CardHost);
    const card = el.querySelector('app-card')!;
    const h2 = card.querySelector('h2')!;
    expect(card.getAttribute('role')).toBe('region');
    expect(card.getAttribute('aria-labelledby')).toBe(h2.id);
    expect(card.querySelector('button[cardAction]')).not.toBeNull();
    const value = el.querySelector('.metric__value')!;
    expect(value.textContent?.trim()).toBe('702,29 €');
    expect(el.querySelector('#' + value.getAttribute('aria-describedby'))?.textContent).toBe('Noch verfügbar');
    expect(el.querySelector('app-metric')!.classList).toContain('metric--hero');
    expect(el.querySelectorAll('app-card')[1].querySelector('h3')).not.toBeNull();
  });

  it('shows status as words plus icon, never colour alone', () => {
    const { el } = render(CardHost);
    const status = el.querySelector('app-status-label')!;
    expect(status.getAttribute('data-tone')).toBe('error');
    expect(status.textContent?.trim()).toBe('Überschritten');
    expect(status.querySelector('app-icon')).not.toBeNull();
  });
});

@Component({
  standalone: true,
  imports: [ProgressMeter],
  template: `<app-progress-meter [value]="value()" [max]="400" [planned]="planned()" label="Lebensmittel" [valueText]="text()" />`,
})
class MeterHost {
  readonly value = signal(182);
  readonly planned = signal(40);
  readonly text = signal('222 € von 400 €');
}

describe('ProgressMeter', () => {
  it('exposes a progressbar with value text and shows planned as its own lighter part', () => {
    const { el } = render(MeterHost);
    const bar = el.querySelector('[role="progressbar"]')!;
    expect(bar.getAttribute('aria-label')).toBe('Lebensmittel');
    expect(bar.getAttribute('aria-valuenow')).toBe('55');
    expect(bar.getAttribute('aria-valuetext')).toBe('222 € von 400 €');
    expect(el.querySelector('.meter__planned')).not.toBeNull();
    expect(el.querySelector('.meter__percent')?.textContent?.trim()).toBe('55 %');
  });

  it('marks an exceeded limit, caps the bar at 100 % but shows the real percentage', () => {
    const { el, fixture, host } = render(MeterHost);
    host.value.set(500);
    host.planned.set(0);
    fixture.detectChanges();
    const bar = el.querySelector('[role="progressbar"]')!;
    expect(bar.classList).toContain('is-over');
    expect(bar.getAttribute('aria-valuenow')).toBe('100');
    expect(el.querySelector('.meter__percent')?.textContent?.trim()).toBe('125 %');
    expect((el.querySelector('.meter__used') as HTMLElement).style.width).toBe('100%');
    expect(el.querySelector('.meter__planned')).toBeNull();
  });
});

@Component({
  standalone: true,
  imports: [Segmented, SearchField],
  template: `
    <app-segmented [options]="options" [(value)]="kind" label="Filter" />
    <app-search-field [(value)]="query" label="Transaktionen durchsuchen" />
  `,
})
class FilterHost {
  readonly options: SegmentOption<'ALL' | 'EXPENSE' | 'INCOME'>[] = [
    { value: 'ALL', label: 'Alle' },
    { value: 'EXPENSE', label: 'Ausgaben' },
    { value: 'INCOME', label: 'Einnahmen' },
  ];
  readonly kind = signal<'ALL' | 'EXPENSE' | 'INCOME'>('ALL');
  readonly query = signal('');
}

describe('Segmented and SearchField', () => {
  it('works as a radiogroup with click and arrow keys (Home/End too)', () => {
    const { el, fixture, host } = render(FilterHost);
    const group = el.querySelector('app-segmented')!;
    expect(group.getAttribute('role')).toBe('radiogroup');
    const radios = () => [...group.querySelectorAll<HTMLButtonElement>('[role="radio"]')];
    expect(radios().map((r) => r.getAttribute('aria-checked'))).toEqual(['true', 'false', 'false']);
    radios()[1].click();
    fixture.detectChanges();
    expect(host.kind()).toBe('EXPENSE');
    expect(radios()[1].tabIndex).toBe(0);
    group.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' }));
    expect(host.kind()).toBe('INCOME');
    group.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' }));
    expect(host.kind()).toBe('ALL');
    group.dispatchEvent(new KeyboardEvent('keydown', { key: 'End' }));
    expect(host.kind()).toBe('INCOME');
  });

  it('writes the query through, offers a labelled clear button and clears with Escape', () => {
    const { el, fixture, host } = render(FilterHost);
    const input = el.querySelector<HTMLInputElement>('input[type="search"]')!;
    expect(el.querySelector('.sr-only')?.textContent).toBe('Transaktionen durchsuchen');
    expect(el.querySelector('.search__clear')).toBeNull();
    input.value = 'miete';
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(host.query()).toBe('miete');
    const clear = el.querySelector<HTMLButtonElement>('.search__clear')!;
    expect(clear.getAttribute('aria-label')).toBe('Suche leeren');
    clear.click();
    fixture.detectChanges();
    expect(host.query()).toBe('');
    host.query.set('bahn');
    fixture.detectChanges();
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(host.query()).toBe('');
  });
});

@Component({
  standalone: true,
  imports: [ShareBar],
  template: `<app-share-bar [segments]="segments()" label="Ausgaben nach Kategorie" [maxSegments]="3" />`,
})
class ShareHost {
  readonly segments = signal<ShareSegment[]>([
    { id: 'a', label: 'Wohnen', amount: 800, color: 'var(--household-accent)' },
    { id: 'b', label: 'Lebensmittel', amount: 150, color: 'var(--chart-red)' },
    { id: 'c', label: 'Freizeit', amount: 30, color: 'var(--chart-amber)' },
    { id: 'd', label: 'Reisen', amount: 20, color: 'var(--travel-accent)' },
    { id: 'e', label: 'Leer', amount: 0, color: 'var(--chart-blue)' },
  ]);
}

describe('ShareBar', () => {
  it('lists every share with name, amount and percent, groups the rest as „Weitere“ and hides the bar from AT', () => {
    const { el } = render(ShareHost);
    expect(el.querySelector('.share__bar')?.getAttribute('aria-hidden')).toBe('true');
    const items = [...el.querySelectorAll('.share__item')].map((li) =>
      [...li.children].map((c) => c.textContent?.trim()).filter(Boolean).join(' ').replace(/\u00a0/g, ' '),
    );
    expect(items).toEqual(['Wohnen 800,00 € 80 %', 'Lebensmittel 150,00 € 15 %', 'Weitere 50,00 € 5 %']);
    expect(el.querySelector('ul')?.getAttribute('aria-label')).toBe('Ausgaben nach Kategorie');
  });

  it('says so when there is nothing to show', () => {
    const { el, fixture, host } = render(ShareHost);
    host.segments.set([]);
    fixture.detectChanges();
    expect(el.querySelector('.share__bar')).toBeNull();
    expect(el.querySelector('.share__empty')?.textContent).toBe('Noch nichts erfasst.');
  });
});

@Component({
  standalone: true,
  imports: [StateBlock],
  template: `<app-state-block [kind]="kind()" title="Noch keine Transaktion" actionLabel="Erfassen" (action)="actions = actions + 1" />`,
})
class StateHost {
  readonly kind = signal<StateKind>('empty');
  actions = 0;
}

describe('StateBlock', () => {
  it('renders empty with the orbit mark and one action, loading as busy status, error as alert with retry', () => {
    const { el, fixture, host } = render(StateHost);
    expect(el.querySelector('.state__orbit')?.getAttribute('aria-hidden')).toBe('true');
    expect(el.querySelectorAll('.state__orbit path').length).toBe(4);
    el.querySelector<HTMLButtonElement>('.state__action')!.click();
    expect(host.actions).toBe(1);

    host.kind.set('loading');
    fixture.detectChanges();
    const status = el.querySelector('[role="status"]')!;
    expect(status.getAttribute('aria-busy')).toBe('true');
    expect(el.querySelectorAll('.state__bar').length).toBe(3);

    host.kind.set('error');
    fixture.detectChanges();
    expect(el.querySelector('[role="alert"]')).not.toBeNull();
    expect(el.querySelector('.state__action')?.textContent?.trim()).toBe('Erfassen');
  });
});

@Component({
  standalone: true,
  imports: [AreaTabs],
  template: `
    <app-area-tabs [tabs]="tabs" [selected]="tab()" label="Finanzansichten" idPrefix="t-" panelId="p" (select)="tab.set($event)" />
    <div id="p" role="tabpanel"></div>
  `,
})
class TabsHost {
  readonly tabs: AreaTab<'a' | 'b' | 'c'>[] = [
    { key: 'a', label: 'Übersicht', icon: 'finance' },
    { key: 'b', label: 'Transaktionen' },
    { key: 'c', label: 'Budgets' },
  ];
  readonly tab = signal<'a' | 'b' | 'c'>('a');
}

@Component({
  standalone: true,
  imports: [AreaTabs],
  template: `<app-area-tabs [tabs]="tabs" selected="a" label="Finanzansichten" idPrefix="s-" panelId="p" />`,
})
class ShortTabsHost {
  readonly tabs: AreaTab<'a' | 'b'>[] = [{ key: 'a', label: 'Verträge & Abos', short: 'Verträge' }, { key: 'b', label: 'Budgets' }];
}

describe('AreaTabs', () => {
  it('is a labelled tablist with roving tabindex, ids for the panel and arrow/Home/End keys', () => {
    const { el, fixture, host } = render(TabsHost);
    const list = el.querySelector('[role="tablist"]')!;
    expect(list.getAttribute('aria-label')).toBe('Finanzansichten');
    const tabs = () => [...list.querySelectorAll<HTMLButtonElement>('[role="tab"]')];
    expect(tabs().map((t) => t.id)).toEqual(['t-a', 't-b', 't-c']);
    expect(tabs().every((t) => t.getAttribute('aria-controls') === 'p')).toBe(true);
    expect(tabs().map((t) => t.tabIndex)).toEqual([0, -1, -1]);
    list.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft' }));
    expect(host.tab()).toBe('c');
    list.dispatchEvent(new KeyboardEvent('keydown', { key: 'Home' }));
    expect(host.tab()).toBe('a');
    tabs()[1].click();
    fixture.detectChanges();
    expect(host.tab()).toBe('b');
    expect(tabs()[1].getAttribute('aria-selected')).toBe('true');
  });

  it('renders a short label next to the full one for phones (09.12.2026)', () => {
    const { el } = render(ShortTabsHost);
    const first = el.querySelector('[role="tab"]')!;
    expect(first.querySelector('.area-tabs__full')!.textContent).toBe('Verträge & Abos');
    expect(first.querySelector('.area-tabs__short')!.textContent).toBe('Verträge');
    expect(el.querySelectorAll('[role="tab"]')[1].querySelector('.area-tabs__short')).toBeNull();
  });
});

@Component({
  standalone: true,
  imports: [StateBlock],
  template: `<app-state-block kind="loading" shape="list" [rows]="2" /><app-state-block kind="loading" shape="cards" [rows]="3" /><app-state-block kind="loading" />`,
})
class SkeletonHost {}

describe('StateBlock skeleton shapes (Planner Phase 03)', () => {
  it('draws list rows with a check circle, a card grid, or plain lines', () => {
    const { el } = render(SkeletonHost);
    const [list, cards, lines] = Array.from(el.querySelectorAll<HTMLElement>('.state__skeleton'));
    expect(list.getAttribute('data-shape')).toBe('list');
    expect(list.querySelectorAll('.state__row .state__dot').length).toBe(2);
    expect(cards.querySelectorAll('.state__card').length).toBe(3);
    expect(lines.getAttribute('data-shape')).toBe('lines');
    expect(lines.querySelectorAll(':scope > .state__bar').length).toBe(3);
    for (const s of [list, cards, lines]) expect(s.getAttribute('aria-busy')).toBe('true');
  });
});
