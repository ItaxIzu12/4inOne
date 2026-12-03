import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';
import { DemoPrivateFinanceApi } from '../data/demo-private-finance-api';
import { goalRates } from './savings-rates';

describe('Savings rates (same rule as calculation.savings_rates)', () => {
  const today = new Date(2026, 10, 29); // 29. Nov. 2026
  const goal = { target_amount: '600.00', current_amount: '100.00', target_date: '2027-01-15', status: 'ACTIVE' as const, monthly_amount: '100.00' };
  it('rounds the required rate up over the months left including the target month', () => {
    expect(goalRates(goal, today)).toEqual({ missing: '500.00', months_left: 3, required_monthly: '166.67', on_track: false, percent: 16 });
    expect(goalRates({ ...goal, monthly_amount: '170.00' }, today).on_track).toBe(true);
  });
  it('asks for the whole rest after the target date and nothing without a date or when reached', () => {
    expect(goalRates({ ...goal, target_date: '2026-09-01' }, today).required_monthly).toBe('500.00');
    expect(goalRates({ ...goal, target_date: null }, today).required_monthly).toBeNull();
    expect(goalRates({ ...goal, current_amount: '600.00' }, today)).toMatchObject({ required_monthly: null, percent: 100 });
  });
});

describe('Demo savings ledger (same rules as goals/{id}/buchen/)', () => {
  let api: DemoPrivateFinanceApi;
  beforeEach(() => {
    TestBed.configureTestingModule({});
    api = TestBed.runInInjectionContext(() => new DemoPrivateFinanceApi());
  });

  it('keeps the balance equal to the bookings, enforces limits and completes / reopens', async () => {
    const goal = (await firstValueFrom(api.save('goals', { title: 'Test', target_amount: '200.00', current_amount: '50.00', status: 'ACTIVE', monthly_amount: null,
      target_date: null, plan_month: null, plan_end_month: null, plan_open_ended: false, currency: 'EUR' }))) as { id: number };
    await expect(firstValueFrom(api.bookGoal(goal.id, { kind: 'WITHDRAWAL', amount: '60.00' }))).rejects.toMatchObject({ status: 400 });
    await expect(firstValueFrom(api.bookGoal(goal.id, { kind: 'CONTRIBUTION', amount: '151.00' }))).rejects.toMatchObject({ status: 400 });
    const done = await firstValueFrom(api.bookGoal(goal.id, { kind: 'CONTRIBUTION', amount: '150.00' }));
    expect(done.status).toBe('COMPLETED');
    const back = await firstValueFrom(api.bookGoal(goal.id, { kind: 'CORRECTION', amount: '-20.00' }));
    expect([back.status, back.current_amount]).toEqual(['ACTIVE', '180.00']);
    const history = await firstValueFrom(api.goalBookings(goal.id));
    expect(history[0].balance).toBe('180.00');
    expect(history.map((h) => h.kind)).toEqual(['CORRECTION', 'CONTRIBUTION', 'OPENING']);
  });

  it('records the difference and note when the saved balance is corrected to zero', async () => {
    const goal = (await firstValueFrom(api.save('goals', { title: 'Test', target_amount: '200.00', current_amount: '50.01', status: 'ACTIVE',
      monthly_amount: '10.00', plan_month: null, plan_end_month: null, plan_open_ended: true, currency: 'EUR' }))) as { id: number };
    const result = await firstValueFrom(api.bookGoal(goal.id, { kind: 'CORRECTION', new_balance: '0', note: 'Korrekturgrund' }));
    expect(result).toMatchObject({ current_amount: '0.00', monthly_amount: '10.00' });
    const history = await firstValueFrom(api.goalBookings(goal.id));
    expect(history[0]).toMatchObject({ amount: '-50.01', balance: '0.00', note: 'Korrekturgrund', kind: 'CORRECTION' });
    await expect(firstValueFrom(api.bookGoal(goal.id, { kind: 'CORRECTION', new_balance: '0' }))).rejects.toMatchObject({ status: 400 });
  });

  it('archived goals leave the normal list, cannot be booked and come back on reactivation', async () => {
    const goal = (await firstValueFrom(api.save('goals', { title: 'Archivtest', target_amount: '100.00', current_amount: '10.00', status: 'ACTIVE', monthly_amount: null,
      target_date: null, plan_month: null, plan_end_month: null, plan_open_ended: false, currency: 'EUR' }))) as { id: number };
    await firstValueFrom(api.save('goals', { status: 'ARCHIVED' }, goal.id));
    const month = new Date().toLocaleDateString('sv-SE').slice(0, 7);
    expect((await firstValueFrom(api.goals(month))).some((g) => g.id === goal.id)).toBe(false);
    expect((await firstValueFrom(api.archivedGoals())).map((g) => g.id)).toContain(goal.id);
    await expect(firstValueFrom(api.bookGoal(goal.id, { kind: 'CONTRIBUTION', amount: '1.00' }))).rejects.toMatchObject({ status: 400 });
  });
});
