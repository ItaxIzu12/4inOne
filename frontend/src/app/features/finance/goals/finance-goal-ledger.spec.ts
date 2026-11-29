import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import { PrivateFinanceApi, SavingsGoal } from '../data/private-finance-api.service';
import { FinanceGoalLedger } from './finance-goal-ledger';

const goal: SavingsGoal = {
  id: 1,
  title: 'Reisekasse',
  target_amount: '3000.00',
  current_amount: '1200.50',
  currency: 'EUR',
  target_date: null,
  status: 'ACTIVE',
  monthly_amount: '150.00',
  plan_month: null,
  plan_end_month: null,
  plan_open_ended: true,
};

function setup() {
  const bookGoal = vi.fn(() => of({ ...goal, current_amount: '0.00' }));
  TestBed.configureTestingModule({
    providers: [{ provide: PrivateFinanceApi, useValue: { bookGoal, archivedGoals: () => of([]), goalBookings: () => of([]) } }],
  });
  const fixture = TestBed.createComponent(FinanceGoalLedger);
  fixture.componentRef.setInput('goals', [goal]);
  fixture.detectChanges();
  return { ledger: fixture.componentInstance, bookGoal };
}

describe('Sparbuch-Korrektur', () => {
  it('füllt den aktuellen Sparstand vor und speichert einen unveränderten Stand nicht', () => {
    const { ledger, bookGoal } = setup();
    ledger.openBook('CORRECTION');
    expect(ledger.amount()).toBe('1.200,50');

    ledger.save();

    expect(ledger.errors()['amount']).toBe('Der Sparstand ist unverändert.');
    expect(bookGoal).not.toHaveBeenCalled();
  });

  it('erlaubt null als neuen Sparstand, ohne die Monatsrate zu ändern', () => {
    const { ledger, bookGoal } = setup();
    ledger.openBook('CORRECTION');
    ledger.amount.set('0,00');
    ledger.save();

    expect(bookGoal).toHaveBeenCalledWith(1, expect.objectContaining({ kind: 'CORRECTION', new_balance: '0.00' }), expect.any(String));
    expect(ledger.selected()?.monthly_amount).toBe('150.00');
  });

  it('übernimmt den Gesamtstand beim Wechsel zum einmaligen Beitrag nicht', () => {
    const { ledger, bookGoal } = setup();
    ledger.openBook('CORRECTION');
    ledger.changeKind('CONTRIBUTION');
    expect(ledger.amount()).toBe('');
    ledger.amount.set('15');
    ledger.save();
    expect(bookGoal).toHaveBeenCalledWith(1, expect.objectContaining({ kind: 'CONTRIBUTION', amount: '15' }), expect.any(String));
  });
});
