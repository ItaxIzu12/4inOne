import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Subject, of, throwError } from 'rxjs';
import { DemoReisenApi } from './demo-travel-api';
import { PackingItem, ReisenApi, Trip } from './travel-api.service';
import { TripStore } from './trip-store';
import { TripOfflineSync } from '../shared/trip-offline-sync';

// O3 Teil 3 (08.12.2026): Reise-Zustand der Seite Reisen – Liste, geöffnete Reise, ihre Listen und wann geladen wird.
// Die Reisen-API ist die Demo-API; einzelne Antworten legt der Test je Fall fest.

describe('TripStore', () => {
  let api: ReisenApi;
  let store: TripStore;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: ReisenApi, useClass: DemoReisenApi },
        { provide: TripOfflineSync, useValue: { refreshFrom: vi.fn(() => Promise.resolve()), dropMissing: vi.fn(() => Promise.resolve()) } },
        TripStore,
      ],
    });
    api = TestBed.inject(ReisenApi);
    store = TestBed.inject(TripStore);
  });

  it('lädt die Reisen einmal mit Ladezustand und meldet danach', () => {
    const loaded = vi.fn();
    expect(store.loading()).toBe(true);
    store.load(loaded);
    expect(store.loading()).toBe(false);
    expect(store.error()).toBe('');
    expect(store.trips().length).toBeGreaterThan(0);
    expect(loaded).toHaveBeenCalledWith(store.trips());
    expect(TestBed.inject(TripOfflineSync).dropMissing).toHaveBeenCalledWith(store.trips());
  });

  it('ohne geladene Liste bleiben die Offline-Kopien auf dem Gerät', () => {
    vi.spyOn(api, 'trips').mockReturnValue(throwError(() => ({ status: 0 })));
    store.load();
    expect(TestBed.inject(TripOfflineSync).dropMissing).not.toHaveBeenCalled();
  });

  it('ein Fehler beim Laden zeigt eine klare Meldung; leises Neuladen lässt die Liste bei Fehlern stehen', () => {
    store.load();
    const before = store.trips();
    vi.spyOn(api, 'trips').mockReturnValue(throwError(() => ({ status: 500 })));
    store.refresh();
    expect(store.trips()).toBe(before);
    expect(store.error()).toBe('');
    store.load();
    expect(store.error()).toBe('Deine Reisen konnten nicht geladen werden. Bitte versuche es erneut.');
    expect(store.loading()).toBe(false);
  });

  it('ohne Netz (Status 0) sagt die Meldung das und merkt sich den Offline-Fall; nach Erfolg ist er weg', () => {
    vi.spyOn(api, 'trips').mockReturnValueOnce(throwError(() => ({ status: 0 })));
    store.load();
    expect(store.error()).toBe('Keine Verbindung. Deine Reisen lassen sich gerade nicht laden.');
    expect(store.noConnection()).toBe(true);
    store.load();
    expect(store.noConnection()).toBe(false);
    expect(store.error()).toBe('');
  });

  it('die geöffnete Reise lädt ihre Listen genau einmal; leises Neuladen der Liste lädt sie nicht erneut', () => {
    const packing = vi.spyOn(api, 'packingItems');
    store.load();
    store.selectedTripId.set(1);
    TestBed.tick();
    expect(store.selectedTrip()?.id).toBe(1);
    expect(packing).toHaveBeenCalledTimes(1);
    expect(store.packing().length).toBeGreaterThan(0);
    expect(store.detailLoading()).toBe(false);

    store.refresh();
    TestBed.tick();
    expect(packing).toHaveBeenCalledTimes(1);

    store.reloadDetail();
    expect(packing).toHaveBeenCalledTimes(2);
  });

  it('wechselt man die Reise, bevor die Listen da sind, gilt nur die Antwort der neuen Reise', () => {
    store.load();
    const slow = new Subject<PackingItem[]>();
    const real = api.packingItems.bind(api);
    vi.spyOn(api, 'packingItems').mockImplementation((id: number) => (id === 1 ? slow : real(id)));
    store.selectedTripId.set(1);
    TestBed.tick();
    expect(store.detailLoading()).toBe(true);
    store.selectedTripId.set(2);
    TestBed.tick();
    const second = store.packing();
    slow.next([{ id: 999, title: 'veraltet' } as PackingItem]);
    slow.complete();
    expect(store.packing()).toBe(second);
    expect(store.packing().some((i) => i.id === 999)).toBe(false);
  });

  it('ohne geöffnete Reise sind die Listen leer; ein Ladefehler der Listen wird gemeldet', () => {
    store.load();
    store.selectedTripId.set(1);
    TestBed.tick();
    expect(store.tasks().length).toBeGreaterThan(0);
    store.selectedTripId.set(null);
    TestBed.tick();
    expect(store.packing()).toEqual([]);
    expect(store.tasks()).toEqual([]);
    expect(store.expenses()).toEqual([]);

    vi.spyOn(api, 'documents').mockReturnValue(throwError(() => ({ status: 500 })));
    store.selectedTripId.set(2);
    TestBed.tick();
    expect(store.detailError()).toBe('Diese Reise konnte nicht geladen werden.');
    expect(store.detailLoading()).toBe(false);
  });

  it('eine unbekannte oder fremde Reise gilt als fehlend – erst wenn die Liste geladen ist', () => {
    store.selectedTripId.set(4711);
    expect(store.missingTrip()).toBe(false);
    store.load();
    expect(store.missingTrip()).toBe(true);
  });

  it('Liste ändern ohne Neuladen: anhängen, Felder übernehmen (Zähler bleiben), entfernen', () => {
    vi.spyOn(api, 'trips').mockReturnValue(of([{ id: 1, title: 'Berlin', packing_total: 5 } as Trip]));
    store.load();
    store.add({ id: 2, title: 'Wien' } as Trip);
    store.add({ id: 2, title: 'Wien mit Zeitraum' } as Trip);
    expect(store.trips().map((t) => t.title)).toEqual(['Berlin', 'Wien mit Zeitraum']);
    store.merge({ id: 1, title: 'Berlin Wochenende' } as Trip);
    expect(store.trips()[0]).toMatchObject({ title: 'Berlin Wochenende', packing_total: 5 });
    store.remove(2);
    expect(store.trips().map((t) => t.id)).toEqual([1]);
  });
});
