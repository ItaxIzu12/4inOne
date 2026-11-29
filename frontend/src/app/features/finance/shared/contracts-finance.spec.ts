import { contractTotals, costOnDay, monthlyCost, runsOut, yearlyCost } from './contracts-finance';
import { FolderEntryDto } from '../../household/data/household-api.service';

const entry = (over: Partial<FolderEntryDto>): FolderEntryDto =>
  ({ id: 1, kind: 'vertrag', name: 'X', provider: '', category: '', status: 'ACTIVE', effective_status: 'ACTIVE', cost: '39.99',
    billing_cycle: 'MONTHLY', start_date: null, end_date: null, notice_period_days: null, auto_renewal: true, cost_visible: true, ...over }) as FolderEntryDto;

describe('Contracts in finance (same rule as backend/finanzen/contracts.py)', () => {
  it('normalises monthly, quarterly and yearly costs; one-time and private amounts have none', () => {
    expect([monthlyCost(entry({})), yearlyCost(entry({}))]).toEqual([39.99, 479.88]);
    expect([monthlyCost(entry({ cost: '240.00', billing_cycle: 'YEARLY' })), yearlyCost(entry({ cost: '240.00', billing_cycle: 'YEARLY' }))]).toEqual([20, 240]);
    expect(yearlyCost(entry({ cost: '30.00', billing_cycle: 'QUARTERLY' }))).toBe(120);
    expect(monthlyCost(entry({ billing_cycle: 'ONE_TIME' }))).toBeNull();
    expect(yearlyCost(entry({ cost: null }))).toBeNull();
    expect(monthlyCost(entry({ cost: '100.00', billing_cycle: 'YEARLY' }))).toBe(8.33);
  });
  it('totals count running and cancelled-but-running contracts, never ended ones', () => {
    const t = contractTotals([entry({}), entry({ id: 2, cost: '240.00', billing_cycle: 'YEARLY', effective_status: 'CANCELLED', status: 'CANCELLED' }),
      entry({ id: 3, cost: '99.00', billing_cycle: 'ONE_TIME' }), entry({ id: 4, effective_status: 'ENDED', status: 'ENDED' }),
      entry({ id: 5, cost: null, cost_visible: false })]);
    expect(t).toEqual({ monthly: 59.99, yearly: 719.88, oneTime: 99, running: 4, hiddenCosts: 1 });
  });
  it('knows when a contract runs out and which price applies on a day', () => {
    expect(runsOut(entry({ end_date: '2027-06-30', auto_renewal: true }))).toBe(false);
    expect(runsOut(entry({ end_date: '2027-06-30', auto_renewal: false }))).toBe(true);
    expect(runsOut(entry({ end_date: '2027-06-30', status: 'CANCELLED' }))).toBe(true);
    expect(runsOut(entry({ end_date: null, auto_renewal: false }))).toBe(false);
    const priced = entry({ next_cost: '44.99', next_cost_from: '2027-03-01' });
    expect([costOnDay(priced, '2027-02-28'), costOnDay(priced, '2027-03-01')]).toEqual(['39.99', '44.99']);
  });
});
