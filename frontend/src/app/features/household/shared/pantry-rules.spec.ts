import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';
import { HttpErrorResponse } from '@angular/common/http';
import { DemoHomeMasterData } from '../data/demo-masterdata';
import { DemoPantryApi } from '../data/demo-pantry';
import { PantryProductDto } from '../data/pantry.models';
import {
  expiryState, expiryText, planTake, quantityText, stockState, suggestionOrder, toBase, unitFor, worstExpiry,
} from './pantry-rules';
import { SYSTEM_UNITS } from './shopping-rules';

const unit = (key: string) => unitFor(key, SYSTEM_UNITS);
const batch = (id: string, base: number, kind: 'mhd' | 'verbrauch' | 'keine', date: string | null, created = '2026-12-01') => ({
  id, base, expiry_kind: kind, expiry_date: date, created_at: created,
});

describe('Vorräte: Einheiten (wie backend units.py)', () => {
  it('rechnet in Basiseinheiten um und zeigt in der Produkteinheit', () => {
    expect(toBase('1,5', unit('kg'))).toEqual({ ok: true, base: 1500, value: 1.5 });
    expect(quantityText(1500, unit('l'))).toBe('1,5 l');
    expect(quantityText(250, unit('g'))).toBe('250 g');
  });

  it('lehnt null, negative, zu genaue und halbe Stück ab', () => {
    expect(toBase('0', unit('g')).ok).toBe(false);
    expect(toBase('-1', unit('g')).ok).toBe(false);
    expect(toBase('abc', unit('g')).ok).toBe(false);
    expect(toBase('0,0001', unit('kg')).ok).toBe(false);
    expect(toBase('0,5', unit('stueck')).ok).toBe(false);
  });
});

describe('Vorräte: Haltbarkeit (wie backend pantry.expiry_state)', () => {
  const today = '2026-12-12';
  it('unterscheidet MHD und Verbrauchsdatum; der Tag selbst gilt noch', () => {
    expect(expiryState('mhd', '2026-12-11', today, 3)).toBe('mhd_ueberschritten');
    expect(expiryState('verbrauch', '2026-12-11', today, 3)).toBe('verbrauch_ueberschritten');
    expect(expiryState('verbrauch', today, today, 3)).toBe('bald');
    expect(expiryState('mhd', '2026-12-15', today, 3)).toBe('bald');
    expect(expiryState('mhd', '2026-12-16', today, 3)).toBe('ok');
    expect(expiryState('keine', null, today, 3)).toBe('keine');
  });

  it('nimmt die schwerste Stufe und verspricht in Texten keine Sicherheit', () => {
    expect(worstExpiry(['ok', 'mhd_ueberschritten', 'verbrauch_ueberschritten'])).toBe('verbrauch_ueberschritten');
    expect(worstExpiry([])).toBe('keine');
    expect(expiryText('mhd', '2026-12-10', today)).toBe('MHD 10.12.2026 überschritten (vor 2 Tagen)');
    expect(expiryText('verbrauch', '2026-12-13', today)).toBe('Verbrauchen bis 13.12.2026 (morgen)');
    expect(expiryText('keine', null, today)).toBe('Haltbarkeit unbekannt');
  });

  it('meldet leer und niedrig erst ab erreichtem Mindestbestand', () => {
    expect(stockState(0, 1000)).toBe('leer');
    expect(stockState(1000, 1000)).toBe('niedrig');
    expect(stockState(1001, 1000)).toBe('ok');
    expect(stockState(5, null)).toBe('ok');
  });
});

describe('Vorräte: Entnahme (wie backend pantry.take)', () => {
  const today = '2026-12-12';
  const batches = [
    batch('spaet', 2, 'mhd', '2026-12-20'),
    batch('ohne', 5, 'keine', null),
    batch('frueh', 1, 'mhd', '2026-12-13'),
    batch('abgelaufen', 3, 'verbrauch', '2026-12-10'),
  ];

  it('schlägt die früheste Haltbarkeit vor, ohne Datum zuletzt, überschrittene Verbrauchsdaten nie', () => {
    expect(suggestionOrder(batches, today).map((b) => b.id)).toEqual(['frueh', 'spaet', 'ohne']);
  });

  it('verteilt über mehrere Chargen und verweigert mehr als vorhanden', () => {
    const plan = planTake(batches, 2, 'verbrauch', today, null);
    expect(plan.ok && plan.plan.map((s) => [s.batch.id, s.part])).toEqual([['frueh', 1], ['spaet', 1]]);
    const tooMuch = planTake(batches, 9, 'verbrauch', today, null);
    expect(tooMuch).toEqual({ ok: false, available: 8 });
  });

  it('entsorgt auch Abgelaufenes und nimmt bei Handauswahl genau die gewählte Charge', () => {
    const discard = planTake(batches, 3, 'entsorgung', today, 'abgelaufen');
    expect(discard.ok && discard.plan.map((s) => s.batch.id)).toEqual(['abgelaufen']);
    expect(planTake(batches, 3, 'verbrauch', today, 'frueh')).toEqual({ ok: false, available: 1 });
  });
});

describe('Vorräte in der Demo (DemoPantryApi)', () => {
  let api: DemoPantryApi;
  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [DemoHomeMasterData, DemoPantryApi] });
    api = TestBed.inject(DemoPantryApi);
  });
  const find = async (name: string): Promise<PantryProductDto> => {
    const overview = await firstValueFrom(api.overview());
    return firstValueFrom(api.product(overview.products.find((p) => p.name === name)!.id));
  };
  const status = async (p: Promise<unknown>) => {
    try {
      await p;
      return 200;
    } catch (e) {
      return (e as HttpErrorResponse).status;
    }
  };

  it('zeigt Beispielvorräte mit Hinweisen zu Ablauf und knappem Bestand', async () => {
    const overview = await firstValueFrom(api.overview());
    const names = (ids: (string | number)[]) => ids.map((id) => overview.products.find((p) => p.id === id)!.name);
    expect(names(overview.hints.verbrauch_ueberschritten)).toEqual(['Hackfleisch']);
    expect(names(overview.hints.mhd_ueberschritten)).toEqual(['Joghurt']);
    expect(names(overview.hints.leer)).toEqual(['Kaffee']);
    const milch = await find('Milch');
    expect(milch.total_text).toBe('2,5 l');
    expect(milch.batches!.length).toBe(2);
  });

  it('bucht dieselbe Anfrage nur einmal und nimmt einen Vorgang nur einmal zurück', async () => {
    const eier = await find('Eier');
    const input = { kind: 'verbrauch' as const, amount: '2', unit: 'stueck', batch_id: null, confirm_use_by: false, request_id: 'r-1' };
    const first = await firstValueFrom(api.takeStock(eier.id, input));
    const again = await firstValueFrom(api.takeStock(eier.id, input));
    expect(first.product.total_text).toBe('8 Stk.');
    expect(again.replayed).toBe(true);
    expect(again.product.total_text).toBe('8 Stk.');
    const undone = await firstValueFrom(api.reverse(first.operation.id, 'r-2'));
    expect(undone.product.total_text).toBe('10 Stk.');
    expect(await status(firstValueFrom(api.reverse(first.operation.id, 'r-3')))).toBe(409);
  });

  it('verlangt beim Verbrauch nach dem Verbrauchsdatum eine Bestätigung und rechnet nur in derselben Größe', async () => {
    const hack = await find('Hackfleisch');
    const batchId = hack.batches![0].id;
    const take = (confirm: boolean) =>
      firstValueFrom(api.takeStock(hack.id, { kind: 'verbrauch', amount: '100', unit: 'g', batch_id: batchId, confirm_use_by: confirm, request_id: `u-${confirm}` }));
    expect(await status(take(false))).toBe(400);
    expect((await take(true)).product.total_text).toBe('300 g');
    expect(await status(firstValueFrom(api.addStock(hack.id, { amount: '1', unit: 'l', location_id: null, expiry_kind: 'keine', expiry_date: null, request_id: 'x' })))).toBe(400);
  });

  it('korrigiert nur auf dem gelesenen Stand und lagert ohne Verlust um', async () => {
    const mehl = await find('Mehl');
    const b = mehl.batches![0];
    expect(await status(firstValueFrom(api.correctStock(b.id, { amount: '200', unit: 'g', expected: '1', request_id: 'c-1' })))).toBe(409);
    const fixed = await firstValueFrom(api.correctStock(b.id, { amount: '200', unit: 'g', expected: b.quantity, request_id: 'c-2' }));
    expect(fixed.operation.kind).toBe('korrektur');
    const target = TestBed.inject(DemoHomeMasterData).storage.find((s) => s.name === 'Kühlschrank')!.id;
    const moved = await firstValueFrom(api.moveStock(b.id, { amount: '100', unit: 'g', location_id: target, request_id: 'm-1' }));
    expect(moved.product.total).toBe(fixed.product.total);
    expect(moved.product.locations).toContain('Kühlschrank');
  });

  it('blockiert das Löschen eines benutzten Lagerorts in den Stammdaten', () => {
    const master = TestBed.inject(DemoHomeMasterData);
    const fridge = master.storage.find((s) => s.name === 'Kühlschrank')!;
    expect(master.pantryUsageOf('storage', fridge.id).batches).toBeGreaterThan(0);
  });
});
