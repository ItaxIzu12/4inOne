import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { DEMO_PROVIDERS } from '../../../demo.routes';
import { HAUSHALT_DATA_PROVIDER } from '../../../features/household/data/household-data-provider';
import { OrganisationApi } from '../../../features/organization/data/organization-api.service';
import { ReisenApi } from '../../../features/travel/data/travel-api.service';
import { ConnectionsApi } from './connections-api.service';
import { DEMO_PAIRS, DemoConnectionsApi } from './demo-connections-api';
import { HomeLinksApi } from './home-links-api.service';

/** Die Demo-Verknüpfungen mit den echten Demo-Bereichen dahinter – so, wie sie unter /demo laufen. */
function setup(): DemoConnectionsApi {
  TestBed.configureTestingModule({ providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting(), ...DEMO_PROVIDERS] });
  return TestBed.inject(ConnectionsApi) as unknown as DemoConnectionsApi;
}

describe('DemoConnectionsApi (Verknüpfungen in der Demo, Bestand aus den Demo-Bereichen)', () => {
  it('alle fünfundzwanzig Arten-Paare wie das Backend (Phase 07: + Notiz mit sechs Arten, Home Phase 08: + Gerät ↔ Termin, Planner Phase 08: + Projekt ↔ Termin/Haushaltsaufgabe) – auch Projekt ↔ Reise/Sparziel, Gerät ↔ (Haushalts-)Aufgabe, Reise ↔ Vertrag und Transaktionen', async () => {
    const api = setup();
    expect(DEMO_PAIRS).toHaveLength(25);
    expect((await firstValueFrom(api.options('PROJECT'))).map((o) => o.type).sort()).toEqual(['CALENDAR_EVENT', 'HOUSEHOLD_TASK', 'NOTE', 'SAVINGS_GOAL', 'TRIP']);
    expect((await firstValueFrom(api.options('TRIP'))).map((o) => o.type).sort()).toEqual(['CALENDAR_EVENT', 'CONTRACT', 'HOUSEHOLD_TASK', 'NOTE', 'PROJECT', 'SAVINGS_GOAL', 'TASK', 'TRANSACTION']);
    expect((await firstValueFrom(api.options('DEVICE'))).map((o) => o.type).sort()).toEqual(['CALENDAR_EVENT', 'HOUSEHOLD_TASK', 'NOTE', 'SAVINGS_GOAL', 'TASK', 'TRANSACTION']);
    expect((await firstValueFrom(api.options('TRANSACTION'))).map((o) => o.type).sort()).toEqual(['DEVICE', 'TRIP']);
    expect((await firstValueFrom(api.options('CONTRACT'))).map((o) => o.type).sort()).toEqual(['NOTE', 'TASK', 'TRIP']);
    expect((await firstValueFrom(api.options('NOTE'))).map((o) => o.type).sort()).toEqual(['CALENDAR_EVENT', 'CONTRACT', 'DEVICE', 'PROJECT', 'TASK', 'TRIP']);
    expect((await firstValueFrom(api.options('SAVINGS_GOAL'))).map((o) => o.type).sort()).toEqual(['DEVICE', 'PROJECT', 'TASK', 'TRIP']);
  });

  it('Finance V1: eigene Demo-Transaktionen lassen sich mit einer Reise verknüpfen und wieder lösen', async () => {
    const api = setup();
    const txs = await firstValueFrom(api.candidates('TRIP', 1, 'TRANSACTION'));
    expect(txs.length).toBeGreaterThan(0);
    expect(txs.every((t) => t.domain === 'finanzen' && /^(Ausgabe|Einnahme|Erstattung) · /.test(t.subtitle))).toBe(true);
    const link = await firstValueFrom(api.create('TRIP', 1, 'TRANSACTION', Number(txs[0].id)));
    expect(link.relation_type).toBe('FUNDED_BY');
    expect((await firstValueFrom(api.summary('TRANSACTION', [txs[0].id])))[String(txs[0].id)].map((o) => o.type)).toEqual(['TRIP']);
    await firstValueFrom(api.remove(link.id));
    expect((await firstValueFrom(api.summary('TRANSACTION', [txs[0].id])))[String(txs[0].id)]).toBeUndefined();
  });

  it('vorab verknüpft: Berlin mit Termin und Haushaltsaufgabe, Sparziel mit Aufgabe – in beide Richtungen, Schlüssel als Text', async () => {
    const api = setup();
    const trips = await firstValueFrom(api.summary('TRIP', [1, 2]));
    expect(trips['1'].map((o) => o.title)).toEqual(['Museumsinsel-Führung', 'Pflanzen gießen']);
    expect(trips['2']).toBeUndefined();
    const home = await firstValueFrom(api.summary('HOUSEHOLD_TASK', ['demo-task-1']));
    expect(home['demo-task-1'].map((o) => o.title)).toEqual(['Berlin Wochenende']);
    expect((await firstValueFrom(api.summary('SAVINGS_GOAL', [3])))['3'].map((o) => o.title)).toEqual(['Badmintonschuhe vergleichen']);
  });

  it('der Bestand sind die echten Demo-Einträge: alle Sparziele aus Finanzen, Geräte und Verträge aus dem Haushalt', async () => {
    const api = setup();
    const goals = await firstValueFrom(api.candidates('TRIP', 1, 'SAVINGS_GOAL'));
    expect(goals.map((g) => g.title).sort()).toEqual(['Badmintonschuhe', 'Japan', 'Notgroschen', 'Wohnung']);
    const folder = await firstValueFrom(TestBed.inject(HAUSHALT_DATA_PROVIDER).getFolder());
    const device = folder.find((f) => f.kind === 'geraet')!;
    const contract = folder.find((f) => f.kind === 'vertrag')!;
    expect((await firstValueFrom(api.candidates('DEVICE', device.id as number, 'SAVINGS_GOAL'))).length).toBe(4);
    const tasks = await firstValueFrom(api.candidates('CONTRACT', contract.id as number, 'TASK'));
    expect(tasks.length).toBeGreaterThan(0);
  });

  it('ohne Suche passt für Berlin kein Sparziel (keins mit Reisebezug) – „Badmintonschuhe“ ist als unpassend markiert', async () => {
    const api = setup();
    const goals = await firstValueFrom(api.candidates('TRIP', 1, 'SAVINGS_GOAL'));
    expect(goals.find((g) => g.title === 'Badmintonschuhe')?.fits).toBe(false);
    expect(goals.some((g) => g.fits)).toBe(false);
    // Haushaltsaufgaben, die zuhause weiterlaufen, passen zur Reise; „Pflanzen gießen“ ist schon verknüpft
    const home = await firstValueFrom(api.candidates('TRIP', 1, 'HOUSEHOLD_TASK'));
    expect(home.some((h) => h.title === 'Pflanzen gießen')).toBe(false);
    expect(home.filter((h) => h.fits).length).toBeGreaterThan(0);
  });

  it('Vorschlag annehmen legt die Verbindung an und verschwindet; doppelt → 409, falsches Paar → 400', async () => {
    const api = setup();
    const s = (await firstValueFrom(api.suggestions('TRIP', 1))).find((x) => x.other?.title === 'Bahn-Tickets ausdrucken')!;
    expect(s).toBeTruthy();
    await firstValueFrom(api.acceptSuggestion(s.key));
    expect((await firstValueFrom(api.suggestions('TRIP', 1))).some((x) => x.key === s.key)).toBe(false);
    expect((await firstValueFrom(api.summary('TASK', [9])))['9'][0].title).toBe('Berlin Wochenende');
    // dieselbe Verknüpfung von der anderen Seite ist dieselbe
    await expect(firstValueFrom(api.create('TASK', 9, 'TRIP', 1))).rejects.toMatchObject({ status: 409 });
    await expect(firstValueFrom(api.create('HOUSEHOLD_TASK', 'demo-task-1' as unknown as number, 'SAVINGS_GOAL', 3))).rejects.toMatchObject({ status: 400 });
  });

  it('wird ein Eintrag in der Demo gelöscht, verschwindet seine Verknüpfung – der Partner bleibt', async () => {
    const api = setup();
    expect((await firstValueFrom(api.list('SAVINGS_GOAL', 3))).map((c) => c.other?.title)).toEqual(['Badmintonschuhe vergleichen']);
    await firstValueFrom(TestBed.inject(OrganisationApi).remove('task', 8));
    expect(await firstValueFrom(api.list('SAVINGS_GOAL', 3))).toEqual([]);
    // neu angelegte Demo-Einträge sind sofort verknüpfbar
    const created = await firstValueFrom(TestBed.inject(OrganisationApi).saveTask({ title: 'Hotel in Berlin bestätigen', description: '', due_date: null, due_time: null, priority: 'MEDIUM', status: 'OPEN' }));
    const tasks = await firstValueFrom(api.candidates('TRIP', 1, 'TASK'));
    expect(tasks.find((t) => t.id === created.id)?.fits).toBe(true);
  });

  it('neue Vorschläge wie im Backend: Reise ↔ Haushaltsaufgabe nur, was nicht warten kann; „Nicht relevant“ merkt sich das', async () => {
    const api = setup();
    const trip = await firstValueFrom(api.suggestions('TRIP', 1));
    const chores = trip.filter((x) => x.other?.type === 'HOUSEHOLD_TASK');
    // keine Flut: wöchentliches Putzen o. Ä. wartet, bis man zurück ist
    expect(chores.length).toBeLessThanOrEqual(2);
    for (const c of chores) expect(c.reason).toContain('während du unterwegs bist');
    if (chores[0]) {
      await firstValueFrom(api.dismissSuggestion(chores[0].key));
      expect((await firstValueFrom(api.suggestions('TRIP', 1))).some((x) => x.key === chores[0].key)).toBe(false);
    }
  });

  it('Planner Phase 09: Projekte stehen im Katalog – „Umzug“ ist mit dem Sparziel „Wohnung“ verknüpft, Archiviertes fehlt', async () => {
    const api = setup();
    const summary = await firstValueFrom(api.summary('PROJECT', [1, 2, 5]));
    expect(summary['1'].map((o) => [o.type, o.title])).toEqual([['SAVINGS_GOAL', 'Wohnung']]);
    expect(summary['5']).toBeUndefined();
    const goals = await firstValueFrom(api.candidates('PROJECT', 2, 'SAVINGS_GOAL'));
    expect(goals.length).toBeGreaterThan(0);
    const trips = await firstValueFrom(api.candidates('PROJECT', 1, 'TRIP'));
    expect(trips.map((t) => t.type)).toEqual(trips.map(() => 'TRIP'));
    await expect(firstValueFrom(api.candidates('PROJECT', 5, 'TRIP'))).rejects.toMatchObject({ status: 404 });
    const link = await firstValueFrom(api.create('PROJECT', 2, 'TRIP', Number(trips[0].id)));
    expect(link.relation_type).toBe('RELATED_TO');
    expect((await firstValueFrom(api.summary('TRIP', [trips[0].id])))[String(trips[0].id)].map((o) => o.title)).toContain('Halbmarathon laufen');
  });

  it('Travel TC7: Folgen einer abgesagten Reise – ohne Klick bleibt alles, jeder Knopf erledigt genau seine Folge', async () => {
    const api = setup();
    const home = TestBed.inject(HomeLinksApi);
    const org = TestBed.inject(OrganisationApi);
    const travel = TestBed.inject(ReisenApi);
    const get = () => firstValueFrom(api.tripConsequences(1));
    await firstValueFrom(home.createTripPreparation(1, [{ key: 'muell' }]));
    await firstValueFrom(home.addTripShopping(1));
    await firstValueFrom(api.create('TRIP', 1, 'TASK', 9));
    await firstValueFrom(api.create('TRIP', 1, 'SAVINGS_GOAL', 1));
    const mine = (await firstValueFrom(travel.expenses(1))).find((e) => e.paid_by === 1 && e.kind !== 'REFUND')!;
    await firstValueFrom(api.bookTripExpense(mine.id, { amount: '50', date: '2026-12-27' }));
    expect(await get()).toMatchObject({ cancelled: false, items: [] });

    await firstValueFrom(travel.saveTrip({ status: 'CANCELLED' }, 1));
    expect((await get()).items.map((i) => i.key)).toEqual(['home', 'shopping', 'task:9', 'goal:1', 'finance']);

    const left = [['shopping', 'task:9', 'goal:1', 'finance'], ['task:9', 'goal:1', 'finance'], ['goal:1', 'finance'], ['finance']];
    for (const [n, key] of ['home', 'shopping', 'task:9', 'goal:1'].entries()) {
      const next = await firstValueFrom(api.resolveTripConsequence(1, key));
      expect(next.detail).toBeTruthy();
      expect(next.items.map((i) => i.key)).toEqual(left[n]);
    }
    expect((await firstValueFrom(org.archivedTasks())).some((t) => t.id === 9)).toBe(true);
    for (const key of ['shopping', 'finance']) await expect(firstValueFrom(api.resolveTripConsequence(1, key))).rejects.toMatchObject({ status: 409 });
  });
});
