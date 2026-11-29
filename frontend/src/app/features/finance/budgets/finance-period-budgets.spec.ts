import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import { BudgetTrip, PeriodBudget, PrivateFinanceApi } from '../data/private-finance-api.service';
import { FinancePeriodBudgets } from './finance-period-budgets';

const berlin: BudgetTrip = { id: 1, title: 'Berlin', start_date: '2027-02-03', end_date: '2027-02-09' };
const paris: BudgetTrip = { id: 2, title: 'Paris', start_date: '2027-03-01', end_date: '2027-03-05' };

function setup() {
  const savePeriodBudget = vi.fn(() => of({}));
  TestBed.configureTestingModule({
    providers: [{ provide: PrivateFinanceApi, useValue: {
      periodBudgets: () => of([]),
      budgetTrips: () => of([berlin, paris]),
      savePeriodBudget,
    } }],
  });
  const fixture = TestBed.createComponent(FinancePeriodBudgets);
  fixture.componentRef.setInput('categories', []);
  const component = fixture.componentInstance;
  component.edit(null);
  return { component, fixture, savePeriodBudget };
}

describe('Zuordnung für Budgets mit Zeitraum', () => {
  it('aktualisiert Name und Zeitraum für jede Reise und entfernt Reisevorgaben beim Wechsel', () => {
    const { component } = setup();
    const { start, end } = component.draft();
    component.patch('amount', '150');
    component.setSource('TRIP');
    component.chooseTrip('1');
    expect(component.draft()).toMatchObject({ title: 'Reise Berlin', start: berlin.start_date, end: berlin.end_date });
    component.chooseTrip('2');
    expect(component.draft()).toMatchObject({ title: 'Reise Paris', start: paris.start_date, end: paris.end_date });
    component.setSource('HOUSEHOLD');
    expect(component.draft()).toMatchObject({ source: 'HOUSEHOLD', title: '', trip: '', start, end, amount: '150' });
    component.setSource('TRIP');
    expect(component.draft().trip).toBe('');
  });

  it('stellt eigene Angaben wieder her und speichert die Haushaltszuordnung ohne Reise-ID', () => {
    const { component, savePeriodBudget } = setup();
    component.patch('title', 'Meine Planung');
    component.patch('start', '2027-07-01');
    component.patch('end', '2027-07-15');
    component.patch('amount', '200');
    component.setSource('TRIP');
    component.chooseTrip('1');
    component.patch('title', 'Sommerplanung');
    component.setSource('HOUSEHOLD');
    component.save();
    expect(savePeriodBudget).toHaveBeenCalledWith(expect.objectContaining({
      source_type: 'HOUSEHOLD', source_id: null, title: 'Sommerplanung', start_date: '2027-07-01', end_date: '2027-07-15',
    }), undefined, expect.any(String));
  });

  it('löst auch in einem gespeicherten Reisebudget die übernommenen Vorschläge', () => {
    const { component } = setup();
    const budget: PeriodBudget = {
      id: 1, source_type: 'TRIP', source_id: berlin.id, source_label: berlin.title, title: 'Reise Berlin',
      amount: '200.00', currency: 'EUR', start_date: berlin.start_date, end_date: berlin.end_date,
      categories: [], warn_percent: 80,
      figures: { spent: '0', planned: '0', refunds: '0', remaining: '200', used_percent: 0, bound_percent: 0, state: 'upcoming', finished: false },
    };
    const { start, end } = component.draft();
    component.edit(budget);
    component.setSource('');
    expect(component.draft()).toMatchObject({ source: '', trip: '', title: '', start, end });
  });

  it('zeigt den Haken nur bei der gewählten Option und aktualisiert das Namensfeld', () => {
    const { component, fixture } = setup();
    fixture.detectChanges();
    const dialog = fixture.nativeElement.querySelector('[role="dialog"]') as HTMLElement;
    const selected = () => dialog.querySelector('[role="radio"][aria-checked="true"]');
    const name = dialog.querySelector('input[placeholder]') as HTMLInputElement;

    expect(selected()?.textContent?.trim()).toBe('Ohne');
    expect(selected()?.querySelector('.seg__check')).not.toBeNull();

    component.setSource('TRIP');
    component.chooseTrip('1');
    fixture.detectChanges();
    expect(name.value).toBe('Reise Berlin');

    component.setSource('HOUSEHOLD');
    fixture.detectChanges();
    expect(selected()?.textContent?.trim()).toBe('Haushalt');
    expect(dialog.querySelectorAll('.seg__check')).toHaveLength(1);
    expect(name.value).toBe('');
    expect(name.placeholder).toBe('z. B. Umzug');
  });
});
