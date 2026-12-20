import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';
import { DemoReisenApi } from '../../../features/travel/data/demo-travel-api';
import { ReisenApi } from '../../../features/travel/data/travel-api.service';
import { of } from 'rxjs';
import { DemoSuggestionsApi } from './demo-suggestions-api';
import { HomeLinksApi, TripPrepState } from './home-links-api.service';

// Travel TC2 in der Demo: gebuchte Kosten werden wie im Backend erkannt, Annehmen erfasst genau eine Ausgabe.

describe('DemoSuggestionsApi', () => {
  let api: DemoSuggestionsApi;
  let reisen: ReisenApi;
  let prepared: string[];
  const template = (key: string, title: string, recommended: boolean) =>
    ({ key, title, description: '', days_before: 1, recommended, due: null, task: prepared.includes(key) ? { id: 1 } : null });
  const homeLinks = {
    tripPreparation: vi.fn((trip: number) => of({ trip, available: true, problem: '', cancelled: false, open_tasks: 0, history: [],
      templates: [template('muell', 'Müll entsorgen', true), template('pflanzen', 'Pflanzenversorgung vorbereiten', false)] } as unknown as TripPrepState)),
    createTripPreparation: vi.fn((trip: number, choices: { key: string }[]) => {
      prepared.push(...choices.map((c) => c.key));
      return of({ trip, results: choices.map((c, i) => ({ key: c.key, status: 'created', task: 900 + i })) } as unknown as TripPrepState);
    }),
  };

  beforeEach(() => {
    prepared = [];
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), { provide: ReisenApi, useClass: DemoReisenApi },
        { provide: HomeLinksApi, useValue: homeLinks }, DemoSuggestionsApi],
    });
    api = TestBed.inject(DemoSuggestionsApi);
    reisen = TestBed.inject(ReisenApi);
  });

  it('schlägt gebuchte Kosten ohne Ausgabe vor und erfasst sie genau einmal', async () => {
    const trips = await firstValueFrom(reisen.trips());
    const withCost = [];
    for (const t of trips) withCost.push(...(await firstValueFrom(api.forTrip(t.id))).filter((s) => s.kind === 'TRIP_BOOKING_COST'));
    expect(withCost.length).toBeGreaterThan(0);
    const s = withCost[0];
    expect(s.reason).toMatch(/gebucht und kostet .* steht aber noch nicht in den Reiseausgaben/);

    const result = await firstValueFrom(api.accept(s.key, 'create_expense'));
    expect(result.detail).toContain('als Reiseausgabe erfasst');
    const expenses = await firstValueFrom(reisen.expenses(s.trip.id));
    expect(expenses.filter((e) => e.booking === s.detail['booking_id'])).toHaveLength(1);
    expect((await firstValueFrom(api.forTrip(s.trip.id))).some((x) => x.key === s.key)).toBe(false);
    await expect(firstValueFrom(api.accept(s.key, 'create_expense'))).rejects.toMatchObject({ status: 404 });
  });

  it('Ansicht-Aktionen werden nicht gespeichert, Ausblenden wirkt', async () => {
    const trips = await firstValueFrom(reisen.trips());
    for (const t of trips) {
      const [s] = (await firstValueFrom(api.forTrip(t.id))).filter((x) => x.kind === 'TRIP_BOOKING_COST');
      if (!s) continue;
      await expect(firstValueFrom(api.accept(s.key, 'open_budget'))).rejects.toMatchObject({ status: 400 });
      await firstValueFrom(api.dismiss(s.key));
      expect((await firstValueFrom(api.forTrip(t.id))).some((x) => x.key === s.key)).toBe(false);
      return;
    }
    throw new Error('Demo ohne gebuchte Kosten');
  });

  it('Check-in eines für alle sichtbaren Flugs: Aufgabe am Öffnungstag in Ortszeit, danach nie wieder (TC3)', async () => {
    const trips = await firstValueFrom(reisen.trips());
    const found = [];
    for (const t of trips) found.push(...(await firstValueFrom(api.forTrip(t.id))).filter((s) => s.kind === 'TRIP_CHECKIN_TASK'));
    expect(found).toHaveLength(1); // Rückflug VRN → MUC; der Hinflug ist „Nur ich“ und bleibt außen vor
    const s = found[0];
    expect(s.title).toBe('Check-in für „VRN → MUC“ vormerken');
    expect(s.reason).toMatch(/öffnet am \d\d\.\d\d\.\d{4} um 17:05 Uhr \(Ortszeit Abflug\)/);

    const result = await firstValueFrom(api.accept(s.key, 'create_task'));
    const task = (await firstValueFrom(reisen.tasks(s.trip.id))).find((t) => t.id === result.trip_task_id)!;
    expect(task).toMatchObject({ title: 'Online-Check-in: VRN → MUC', due_time: '17:05', status: 'OPEN', assignee: 1 });
    expect(task.note).toBe('Öffnet 17:05 Uhr Ortszeit Abflug · Beispiel-Airline');
    expect((await firstValueFrom(api.forTrip(s.trip.id))).some((x) => x.key === s.key)).toBe(false);
    await firstValueFrom(reisen.saveTask({ status: 'DONE' }, task.id));
    expect((await firstValueFrom(api.forTrip(s.trip.id))).some((x) => x.key === s.key)).toBe(false);
  });

  it('Zuhause vorbereiten (TC6): nur in den sieben Tagen vor der Abreise, legt die empfohlenen Vorlagen an', async () => {
    const day = (n: number) => new Date(Date.now() + n * 86_400_000).toLocaleDateString('sv-SE');
    const soon = await firstValueFrom(reisen.saveTrip({ title: 'Ostsee', destination: 'Rostock', start_date: day(3), end_date: day(4), status: 'PLANNED' }));
    const far = await firstValueFrom(reisen.saveTrip({ title: 'Später', destination: 'Rom', start_date: day(20), end_date: day(22), status: 'PLANNED' }));
    expect((await firstValueFrom(api.forTrip(far.id))).some((s) => s.kind === 'TRIP_HOME_PREP')).toBe(false);
    const [s] = (await firstValueFrom(api.forTrip(soon.id))).filter((x) => x.kind === 'TRIP_HOME_PREP');
    expect(s.reason).toContain('„Ostsee“ beginnt in 3 Tagen');
    expect(s.reason).toContain('Empfohlen für 2 Tage: Müll entsorgen –');
    expect(s.actions.map((a) => a.label)).toEqual(['1 empfohlene anlegen', 'Selbst auswählen']);

    const result = await firstValueFrom(api.accept(s.key, 'create_home_prep'));
    expect(homeLinks.createTripPreparation).toHaveBeenCalledWith(soon.id, [{ key: 'muell' }]);
    expect(result).toEqual({ detail: 'Eine Aufgabe für deinen Haushalt angelegt – sie steht auch unter „Zuhause vorbereiten“.', household_task_ids: [900] });
    expect((await firstValueFrom(api.forTrip(soon.id))).some((x) => x.kind === 'TRIP_HOME_PREP')).toBe(false);
  });
});
