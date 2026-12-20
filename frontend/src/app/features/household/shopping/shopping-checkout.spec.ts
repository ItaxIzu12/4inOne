import { DemoPrivateFinanceApi } from '../../finance/data/demo-private-finance-api';
import { PrivateFinanceApi } from '../../finance/data/private-finance-api.service';
import { TestBed } from '@angular/core/testing';
import { ShoppingItemDto } from '../data/household-api.service';
import { HAUSHALT_DATA_PROVIDER } from '../data/household-data-provider';
import { DemoHaushaltDataProvider } from '../data/demo-household-data-provider';
import { ShoppingCheckout } from './shopping-checkout';

const item = (id: number, name: string): ShoppingItemDto => ({
  id, shopping_list: 1, name, quantity: '', notes: '', section: 'kuehlregal', is_checked: true, checked_at: null, checked_by_name: null,
  added_by_name: null, created_at: '', updated_at: '', amount: null, unit: '', client_id: null,
});

describe('ShoppingCheckout', () => {
  function setup(items: ShoppingItemDto[]) {
    TestBed.configureTestingModule({
      imports: [ShoppingCheckout],
      providers: [
        { provide: PrivateFinanceApi, useClass: DemoPrivateFinanceApi },
        { provide: HAUSHALT_DATA_PROVIDER, useClass: DemoHaushaltDataProvider },
      ],
    });
    const fixture = TestBed.createComponent(ShoppingCheckout);
    fixture.componentRef.setInput('open', true);
    fixture.componentRef.setInput('listId', 1);
    fixture.componentRef.setInput('items', items);
    fixture.componentRef.setInput('canBook', true);
    fixture.componentRef.setInput('pricePerItem', 2);
    fixture.detectChanges();
    return { fixture, checkout: fixture.componentInstance };
  }

  it('keeps the entries when the list reloads while the dialog is open', () => {
    const { fixture, checkout } = setup([item(1, 'Milch'), item(2, 'Kaffee')]);
    const requestId = checkout['requestId'];
    checkout['toggleLine'](1);
    checkout['setQuantity'](0, '3 l');
    checkout['store'].set('Markt am Eck');
    checkout['setAmountFromInput']('4,80');

    // Neuladen (neue Objekte, ein Artikel kommt dazu)
    fixture.componentRef.setInput('items', [item(1, 'Milch'), item(2, 'Kaffee'), item(3, 'Brot')]);
    fixture.detectChanges();

    const lines = checkout['lines']();
    expect(lines.map((l) => [l.item.name, l.bought, l.quantity])).toEqual([['Milch', true, '3 l'], ['Kaffee', false, ''], ['Brot', true, '']]);
    expect(checkout['store']()).toBe('Markt am Eck');
    expect(checkout['amount']()).toBe(4.8);
    expect(checkout['requestId']).toBe(requestId);
  });

  it('starts fresh with a new request id on every opening', () => {
    const { fixture, checkout } = setup([item(1, 'Milch')]);
    const first = checkout['requestId'];
    checkout['toggleLine'](0);
    fixture.componentRef.setInput('open', false);
    fixture.detectChanges();
    fixture.componentRef.setInput('open', true);
    fixture.detectChanges();
    expect(checkout['lines']()[0].bought).toBe(true);
    expect(checkout['requestId']).not.toBe(first);
  });

  it('does not overwrite an amount the person is typing', () => {
    const { fixture, checkout } = setup([item(1, 'Milch'), item(2, 'Kaffee')]);
    expect(checkout['amount']()).toBe(4);
    const input = (fixture.nativeElement as HTMLElement).querySelector('#exact-amount') as HTMLInputElement;
    input.value = '9';
    input.dispatchEvent(new Event('input'));
    checkout['toggleLine'](1);
    expect(checkout['amount']()).toBe(4);
    input.dispatchEvent(new Event('change'));
    expect(checkout['amount']()).toBe(9);
  });
});
