import { remainingDays } from './remaining-days';

type Input = Parameters<typeof remainingDays>[0];
const run = (over: Partial<Input> = {}) =>
  remainingDays({ month: '2026-10', total: '1000.00', saved: '100.00', transactions: [], planned: [], today: '2026-10-14', ...over });
const tx = (amount: string, date: string, type: 'EXPENSE' | 'INCOME' | 'REFUND' = 'EXPENSE', note = '') => ({ amount, date, type, note });
const left = (days: ReturnType<typeof remainingDays>, day: number) => days[day - 1].left;

describe('remainingDays (FCS § 6.2)', () => {
  it('starts with budget minus savings and drops with each expense; income does not count', () => {
    const days = run({ transactions: [tx('50.10', '2026-10-02'), tx('0.20', '2026-10-02'), tx('2000.00', '2026-10-03', 'INCOME')] });
    expect(days).toHaveLength(31);
    expect([left(days, 1), left(days, 2), left(days, 31)]).toEqual([900, 849.7, 849.7]);
  });

  it('takes planned expenses off on their day and marks days after today as expected', () => {
    const days = run({ planned: [{ amount: '200.00', date: '2026-10-20', title: 'Miete' }] });
    expect([left(days, 14), left(days, 19), left(days, 20)]).toEqual([900, 900, 700]);
    expect([days[13].expected, days[14].expected]).toEqual([false, true]);
    expect(days[19].note).toBe('Miete');
  });

  it('does not count a future transaction twice: it only arrives through the planned items', () => {
    const days = run({ transactions: [tx('80.00', '2026-10-25')], planned: [{ amount: '80.00', date: '2026-10-25', title: 'Konzert' }] });
    expect(left(days, 31)).toBe(820);
    expect(days[24].note).toBe('Konzert');
  });

  it('takes a due but unconfirmed payment off today, not in the past', () => {
    const days = run({ planned: [{ amount: '30.00', date: '2026-10-05', title: 'Abo' }] });
    expect([left(days, 5), left(days, 13), left(days, 14)]).toEqual([900, 900, 870]);
  });

  it('raises the rest again after a refund, but never above the budget', () => {
    const days = run({ transactions: [tx('40.00', '2026-10-02'), tx('60.00', '2026-10-03', 'REFUND'), tx('30.00', '2026-10-04')] });
    expect([left(days, 2), left(days, 3), left(days, 4)]).toEqual([860, 900, 890]);
  });

  it('goes below zero when the budget is exceeded', () => {
    expect(left(run({ transactions: [tx('950.55', '2026-10-01')] }), 1)).toBe(-50.55);
  });

  it('shows past months as real and future months as expected throughout', () => {
    expect(run({ month: '2026-09' }).every((d) => !d.expected)).toBe(true);
    expect(run({ month: '2026-11' }).every((d) => d.expected)).toBe(true);
    expect(run({ month: '2028-02' })).toHaveLength(29);
  });

  it('names the first item of a day and counts the others', () => {
    const days = run({ transactions: [tx('1.00', '2026-10-02', 'EXPENSE', 'Bäcker'), tx('1.00', '2026-10-02'), tx('1.00', '2026-10-02')] });
    expect(days[1].note).toBe('Bäcker und 2 weitere');
  });
});
