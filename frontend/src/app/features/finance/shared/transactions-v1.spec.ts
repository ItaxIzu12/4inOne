import { FinanceTransaction } from '../data/private-finance-api.service';
import { DemoPrivateFinanceApi } from '../data/demo-private-finance-api';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';
import { safeCell, transactionsCsv } from './finance-csv';
import { categorySlices, monthTotal, monthTotalUntil } from './finance-tabs';
import { addMonths, nextOccurrence, occurrenceDates } from './recurrence';

const tx = (id: number, type: FinanceTransaction['type'], amount: string, date: string, category = 1, note = ''): FinanceTransaction =>
  ({ id, type, amount, date, category, note, currency: 'EUR' });

describe('Recurrence (same rule as backend/finanzen/recurrence.py)', () => {
  it('clamps to the month end and returns to the anchor day', () => {
    expect(occurrenceDates('MONTHLY', '2027-01-31', null, '2027-01-01', '2027-05-31')).toEqual(
      ['2027-01-31', '2027-02-28', '2027-03-31', '2027-04-30', '2027-05-31']);
    expect(addMonths('2028-01-31', 1)).toBe('2028-02-29');
    expect(addMonths('2027-03-15', -3)).toBe('2026-12-15');
    expect(occurrenceDates('QUARTERLY', '2027-01-15', '2027-07-15', '2027-01-01', '2027-12-31')).toEqual(['2027-01-15', '2027-04-15', '2027-07-15']);
    expect(occurrenceDates('WEEKLY', '2027-03-01', null, '2027-03-10', '2027-03-22')).toEqual(['2027-03-15', '2027-03-22']);
    expect(occurrenceDates('ONCE', '2027-03-01', null, '2027-01-01', '2027-12-31')).toEqual(['2027-03-01']);
    expect(nextOccurrence('YEARLY', '2024-02-29', null, '2025-01-01')).toBe('2025-02-28');
    expect(nextOccurrence('MONTHLY', '2027-01-10', '2027-02-10', '2027-03-01')).toBeNull();
  });
});

describe('Refund-aware client totals (FCS § 6.1, like the backend)', () => {
  const rows = [tx(1, 'EXPENSE', '100.00', '2027-03-05'), tx(2, 'REFUND', '30.00', '2027-03-10'), tx(3, 'INCOME', '2000.00', '2027-03-01', 2),
    tx(4, 'EXPENSE', '20.00', '2027-03-06', 3), tx(5, 'REFUND', '50.00', '2027-03-07', 3)];
  it('subtracts refunds from expenses, never below zero, and never touches income', () => {
    expect(monthTotal(rows, '2027-03', 'EXPENSE')).toBe(40); // 120 − 80
    expect(monthTotal(rows, '2027-03', 'INCOME')).toBe(2000);
    expect(monthTotalUntil(rows, '2027-03', 'EXPENSE', 6)).toBe(120);
    expect(monthTotal([tx(1, 'REFUND', '5.00', '2027-03-01')], '2027-03', 'EXPENSE')).toBe(0);
  });
  it('a category whose refunds exceed its expenses drops out of the category shares', () => {
    const slices = categorySlices(rows, [{ id: 1, name: 'Freizeit', color: '#000' }, { id: 3, name: 'Kleidung', color: '#111' }] as never, '2027-03');
    expect(slices.map((s) => s.label)).toEqual(['Freizeit']);
  });
});

describe('CSV export (formula injection)', () => {
  it('prefixes cells that start like a formula and keeps the server format', () => {
    expect(safeCell('=HYPERLINK("x")')).toBe(`'=HYPERLINK("x")`);
    expect(safeCell('  +1')).toBe(`'  +1`);
    expect(safeCell('@SUM')).toBe(`'@SUM`);
    expect(safeCell('Miete')).toBe('Miete');
    const csv = transactionsCsv([tx(1, 'EXPENSE', '12.5', '2027-03-01', 1, '=cmd|calc'), tx(2, 'REFUND', '3', '2027-03-02', 1, 'a;b')],
      [{ id: 1, name: '-Kat', color: '#000' }] as never, '2027-03-01');
    expect(csv.startsWith('﻿Datum;Art;Kategorie;Text;Betrag (EUR);Status;Herkunft\r\n')).toBe(true);
    expect(csv).toContain(`2027-03-01;Ausgabe;'-Kat;'=cmd|calc;12,50;Gebucht;Von Hand`);
    expect(csv).toContain(`2027-03-02;Erstattung;'-Kat;"a;b";3,00;Geplant;Von Hand`);
  });
});

describe('Demo API: recurring payments behave like the server', () => {
  let api: DemoPrivateFinanceApi;
  beforeEach(() => {
    TestBed.configureTestingModule({});
    api = TestBed.runInInjectionContext(() => new DemoPrivateFinanceApi());
  });

  it('plans, confirms once (409 on repeat), skips and keeps confirmed bookings when the rule is deleted', async () => {
    const today = new Date().toLocaleDateString('sv-SE');
    const next = addMonths(today.slice(0, 7) + '-01', 1);
    const rule = await firstValueFrom(api.saveRule({ title: 'Streaming', type: 'EXPENSE', amount: '12.99', category: null,
      frequency: 'MONTHLY', anchor_date: next, end_date: null, active: true, note: '' }));
    const planned = ((await firstValueFrom(api.summary(next.slice(0, 7)))).planned_items ?? []).filter((p) => p.kind === 'RULE');
    expect(planned.map((p) => p.amount)).toEqual(['12.99']);

    const booked = await firstValueFrom(api.bookOccurrence(rule.id, next));
    expect(booked.transaction.source).toBe('RULE');
    await expect(firstValueFrom(api.bookOccurrence(rule.id, next))).rejects.toMatchObject({ status: 409 });
    expect(((await firstValueFrom(api.summary(next.slice(0, 7)))).planned_items ?? []).some((p) => p.kind === 'RULE')).toBe(false);

    const after = addMonths(next, 1);
    await firstValueFrom(api.skipOccurrence(rule.id, after));
    const occ = await firstValueFrom(api.occurrences(next, after));
    expect(occ.map((o) => o.status)).toEqual(['booked', 'skipped']);
    await expect(firstValueFrom(api.bookOccurrence(rule.id, addMonths(next, 0).replace(/-\d\d$/, '-15')))).rejects.toMatchObject({ status: 400 });

    await firstValueFrom(api.deleteRule(rule.id));
    const kept = (await firstValueFrom(api.transactions())).find((t) => t.id === booked.transaction.id)!;
    expect(kept.amount).toBe('12.99');
    expect(kept.rule).toBeNull();
  });
});
