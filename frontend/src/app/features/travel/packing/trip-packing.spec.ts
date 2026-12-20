import { TestBed } from '@angular/core/testing';
import { of, throwError } from 'rxjs';
import { describe, expect, it } from 'vitest';
import { HomeLinksApi, TripShoppingState } from '../../../shared/features/connections/home-links-api.service';
import { PackingItem } from '../data/travel-api.service';
import { TripPacking } from './trip-packing';

const item = (id: number, title: string, over: Partial<PackingItem> = {}): PackingItem => ({
  id, trip: 1, title, is_packed: false, quantity: 1, category: 'HYGIENE', note: '', ...over,
});

function create(state: TripShoppingState | 'error', added?: TripShoppingState) {
  const calls: unknown[] = [];
  TestBed.configureTestingModule({
    providers: [{
      provide: HomeLinksApi,
      useValue: {
        tripShopping: () => (state === 'error' ? throwError(() => ({ status: 403 })) : of(state)),
        addTripShopping: (id: number, items?: unknown) => (calls.push([id, items]), of(added!)),
      },
    }],
  });
  const fixture = TestBed.createComponent(TripPacking);
  fixture.componentRef.setInput('items', [item(1, 'Sonnencreme', { to_buy: true }), item(2, 'Regenschirm', { to_buy: true }), item(3, 'Zahnbürste')]);
  fixture.componentRef.setInput('tripId', 1);
  fixture.detectChanges();
  return { fixture, el: fixture.nativeElement as HTMLElement, calls };
}

const labels = (el: HTMLElement) =>
  [...el.querySelectorAll('.item')].filter((li) => li.querySelector('.item__buy')).map((li) => `${li.querySelector('.item__title')!.textContent!.trim()}: ${li.querySelector('.item__buy')!.textContent!.trim()}`);

describe('TripPacking – Travel TC5 Einkaufsliste', () => {
  it('shows what still has to be bought and puts it on the shopping list of the household', () => {
    const base = { trip: 1, available: true, problem: '' };
    const { fixture, el, calls } = create(
      { ...base, to_buy_open: 2, items: [] },
      { ...base, to_buy_open: 0, items: [{ packing_item: 1, status: 'on_list', list_name: 'Wocheneinkauf' }, { packing_item: 2, status: 'bought', list_name: '' }],
        results: [{ packing_item: 1, status: 'created' }, { packing_item: 2, status: 'exists' }] },
    );
    expect(el.querySelector('#pk-buy')!.textContent).toContain('2 Sachen musst du noch kaufen');
    expect(labels(el)).toEqual(['Sonnencreme: Kaufen', 'Regenschirm: Kaufen']);
    (el.querySelector('.buy__action') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(calls).toEqual([[1, undefined]]);
    expect(el.querySelector('.buy__status')!.textContent).toBe('1 Sache auf „Wocheneinkauf“ gesetzt.');
    expect(el.querySelector('.buy__action')).toBeNull();
    expect(labels(el)).toEqual(['Sonnencreme: Auf der Einkaufsliste', 'Regenschirm: Gekauft']);
  });

  it('explains why it cannot add (no household) and stays quiet for viewers or without state', () => {
    const { el } = create({ trip: 1, available: false, problem: 'Du bist in keinem Haushalt – lege erst einen an, dann gibt es eine Einkaufsliste.', to_buy_open: 2, items: [] });
    expect(el.querySelector('.buy')!.textContent).toContain('keinem Haushalt');
    expect(el.querySelector('.buy__action')).toBeNull();
    TestBed.resetTestingModule();
    const failed = create('error');
    expect(failed.el.querySelector('.buy')).toBeNull();
    expect(labels(failed.el)).toEqual(['Sonnencreme: Kaufen', 'Regenschirm: Kaufen']); // Markierung bleibt sichtbar
  });
});
