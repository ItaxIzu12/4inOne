import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';
import { DemoPrivateFinanceApi } from '../data/demo-private-finance-api';
import { addDays } from './recurrence';

describe('Demo period budgets (same rule as calculation.period_budget_figures)', () => {
  let api: DemoPrivateFinanceApi;
  const today = new Date().toLocaleDateString('sv-SE');
  beforeEach(() => {
    TestBed.configureTestingModule({});
    api = TestBed.runInInjectionContext(() => new DemoPrivateFinanceApi());
  });

  async function freshCategory() {
    const c = await firstValueFrom(api.createCategory({ name: 'Testkat' } as never));
    return c.id;
  }

  it('counts only confirmed expenses minus refunds; future ones are planned; states follow the thresholds', async () => {
    const cat = await freshCategory();
    const save = (amount: string, date: string, type = 'EXPENSE') => firstValueFrom(api.save('transactions', { amount, type, category: cat, date, note: 'x', currency: 'EUR' }));
    await save('60.00', today);
    await save('10.00', today, 'REFUND');
    await save('25.00', addDays(today, 2));
    await save('999.00', addDays(today, -40));
    const budget = await firstValueFrom(api.savePeriodBudget({ title: 'Test', amount: '100.00', start_date: addDays(today, -3), end_date: addDays(today, 5),
      categories: [cat], source_type: '', source_id: null, warn_percent: 80 }));
    expect(budget.figures).toMatchObject({ spent: '50.00', refunds: '10.00', planned: '25.00', remaining: '25.00', used_percent: 50, bound_percent: 75, state: 'ok' });
    await save('35.00', today);
    expect((await firstValueFrom(api.periodBudgets()))[0].figures.state).toBe('at_risk');
    await save('20.00', today);
    expect((await firstValueFrom(api.periodBudgets()))[0].figures).toMatchObject({ state: 'over', used_percent: 105 });
    const detail = await firstValueFrom(api.periodBudget(budget.id));
    expect(detail.figures.history?.at(-1)?.spent).toBe('105.00');
  });

  it('is upcoming before its start and rejects an end before the start', async () => {
    const later = await firstValueFrom(api.savePeriodBudget({ title: 'Später', amount: '10.00', start_date: addDays(today, 10), end_date: addDays(today, 20),
      categories: [], source_type: '', source_id: null, warn_percent: 80 }));
    expect(later.figures.state).toBe('upcoming');
    await expect(firstValueFrom(api.savePeriodBudget({ title: 'X', amount: '10.00', start_date: today, end_date: addDays(today, -1),
      categories: [], source_type: '', source_id: null, warn_percent: 80 }))).rejects.toMatchObject({ status: 400 });
  });
});
