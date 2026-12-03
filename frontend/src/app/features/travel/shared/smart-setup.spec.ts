import { DestroyRef } from '@angular/core';
import { of, throwError } from 'rxjs';
import { ReisenApi, Trip } from '../data/travel-api.service';
import { SmartSetup } from './smart-setup';

function trip(extra: Partial<Trip> = {}): Trip {
  return {
    id: 7, title: 'Berlin', destination: 'Berlin', start_date: '2027-01-10', end_date: '2027-01-12', status: 'PLANNED',
    travel_type: 'CITY_TRIP', transport_type: 'TRAIN', baggage: [], climate: 'COLD', participants: [], ...extra,
  } as unknown as Trip;
}

const destroy = { onDestroy: () => () => undefined } as unknown as DestroyRef;

describe('SmartSetup (aus travel.ts gelöst, Verhalten unverändert)', () => {
  it('lässt Vorhandenes weg, hakt alles an und nennt die Anzahl im Knopf', () => {
    const setup = new SmartSetup({} as ReisenApi, destroy, () => undefined);
    setup.open(trip(), () => false, (title) => title.length > 0, 'packing');
    expect(setup.suggestions().tasks).toEqual([]);
    expect(setup.total()).toBeGreaterThan(0);
    expect(setup.allSelected()).toBe(true);
    expect(setup.submitLabel()).toBe(`${setup.total()} Artikel übernehmen`);
    expect(setup.basis()).toContain('Städtereise');
    setup.toggleAll();
    expect(setup.selected()).toBe(0);
    expect(setup.submitLabel()).toBe('Nichts ausgewählt');
  });

  it('übernimmt nur Angehaktes über die normalen Endpunkte und meldet danach die Reise', () => {
    const savePackingItem = vi.fn(() => of({}));
    const saveTask = vi.fn(() => of({}));
    const afterSave = vi.fn();
    const setup = new SmartSetup({ savePackingItem, saveTask } as unknown as ReisenApi, destroy, afterSave);
    setup.open(trip(), () => false, () => false, 'all');
    setup.toggleAll();
    setup.togglePacking(0);
    setup.accept();
    expect(savePackingItem).toHaveBeenCalledTimes(1);
    expect(saveTask).not.toHaveBeenCalled();
    expect(afterSave).toHaveBeenCalledWith(7);
    expect(setup.trip()).toBeNull();
  });

  it('bleibt bei einem Fehler offen und sagt es', () => {
    const setup = new SmartSetup({ savePackingItem: () => throwError(() => new Error('x')), saveTask: () => of({}) } as unknown as ReisenApi, destroy, () => undefined);
    setup.open(trip(), () => false, () => false, 'packing');
    setup.accept();
    expect(setup.trip()).not.toBeNull();
    expect(setup.error()).toContain('nicht übernommen');
    expect(setup.saving()).toBe(false);
  });
});
