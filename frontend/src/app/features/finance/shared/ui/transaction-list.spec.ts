import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { FinTransactionItem, FinTransactionList, dayLabel, dayTotal, signedAmount } from './transaction-list';

const today = new Date();
const plain = (text: string | null | undefined) => (text ?? '').replace(/\u00a0/g, ' ');
const iso = (offset: number) => {
  const d = new Date(today);
  d.setDate(d.getDate() - offset);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

@Component({
  standalone: true,
  imports: [FinTransactionList],
  template: `<app-fin-transaction-list [items]="items()" [selectable]="selectable()" (select)="picked = $event" />`,
})
class Host {
  readonly selectable = signal(true);
  readonly items = signal<FinTransactionItem[]>([
    { id: 1, title: 'Wocheneinkauf', meta: 'Lebensmittel', amount: 84.2, type: 'EXPENSE', date: iso(0), color: 'var(--chart-red)' },
    { id: 2, title: 'Rückgabe', meta: 'Freizeit', amount: 30, type: 'REFUND', date: iso(0) },
    { id: 3, title: 'Gehalt', amount: 3100, type: 'INCOME', date: iso(1) },
    { id: 4, title: 'Miete', amount: 820, type: 'EXPENSE', date: iso(-2), planned: true },
  ]);
  picked: number | string | null = null;
}

describe('FinTransactionList', () => {
  it('signs amounts by type: expense minus, income and refund plus (FCS § 3.1)', () => {
    expect(plain(signedAmount({ amount: 84.2, type: 'EXPENSE' }))).toBe('−84,20 €');
    expect(plain(signedAmount({ amount: 3100, type: 'INCOME' }))).toBe('+3.100,00 €');
    expect(plain(signedAmount({ amount: 30, type: 'REFUND' }))).toBe('+30,00 €');
  });

  it('day total = expenses − refunds; income and planned do not count', () => {
    const [a, b, c, d] = TestBed.runInInjectionContext(() => new Host()).items();
    expect(dayTotal([a, b])).toBeCloseTo(54.2);
    expect(dayTotal([c, d])).toBe(0);
  });

  it('labels today, yesterday and tomorrow in words', () => {
    expect(dayLabel(iso(0), today)).toBe('Heute');
    expect(dayLabel(iso(1), today)).toBe('Gestern');
    expect(dayLabel(iso(-1), today)).toBe('Morgen');
  });

  it('groups by day (newest first), names planned and refunds in words and emits the chosen row', () => {
    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    const heads = [...el.querySelectorAll('.txl__head')].map((h) => h.firstElementChild?.textContent);
    expect(heads[0]).not.toBe('Heute'); // geplante Miete in der Zukunft steht oben
    expect(heads).toContain('Heute');
    expect(heads).toContain('Gestern');
    const today = [...el.querySelectorAll('.txl__day')].find((d) => d.querySelector('.txl__head span')?.textContent === 'Heute')!;
    expect(plain(today.querySelector('.txl__total')?.textContent)).toContain('−54,20 €');
    const text = el.textContent!.replace(/\s+/g, ' ');
    expect(text).toContain('Geplant');
    expect(text).toContain('Erstattung');
    const rows = el.querySelectorAll<HTMLButtonElement>('button.txl__row');
    expect(rows.length).toBe(4);
    rows[rows.length - 1].click();
    expect(fixture.componentInstance.picked).toBe(3);
  });

  it('renders plain rows (no buttons) when not selectable', () => {
    const fixture = TestBed.createComponent(Host);
    fixture.componentInstance.selectable.set(false);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('button.txl__row')).toBeNull();
    expect(el.querySelectorAll('div.txl__row').length).toBe(4);
  });
});
