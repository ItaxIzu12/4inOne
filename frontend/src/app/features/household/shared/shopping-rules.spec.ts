import { firstValueFrom } from 'rxjs';
import { TestBed } from '@angular/core/testing';
import { DemoPrivateFinanceApi } from '../../finance/data/demo-private-finance-api';
import { PrivateFinanceApi } from '../../finance/data/private-finance-api.service';
import { DemoHaushaltDataProvider } from '../data/demo-household-data-provider';
import { SectionKey } from '../data/household-api.service';
import { addDaysIso, todayIso } from './household-logic';
import { normalizeQuantity, purchaseDateError, purchaseInsights, splitQuickEntry } from './shopping-rules';

describe('Einkauf: Mengen (wie backend shopping.normalize_quantity)', () => {
  it('bildet aus Zahl und Einheit den Text, ohne Einheit „Stück“', () => {
    expect(normalizeQuantity('1,5', 'l', '')).toEqual({ ok: true, value: { amount: '1.500', unit: 'l', text: '1,5 l' } });
    expect(normalizeQuantity(3, '', '')).toEqual({ ok: true, value: { amount: '3.000', unit: 'stueck', text: '3 Stk.' } });
  });

  it('erkennt Mengen im Text und lässt freien Text stehen', () => {
    expect(normalizeQuantity(null, '', '500 g')).toEqual({ ok: true, value: { amount: '500.000', unit: 'g', text: '500 g' } });
    expect(normalizeQuantity(null, '', '1 Bund')).toEqual({ ok: true, value: { amount: null, unit: '', text: '1 Bund' } });
  });

  it('lehnt Unsinn ab', () => {
    expect(normalizeQuantity(null, 'kg', '').ok).toBe(false);
    expect(normalizeQuantity('0', 'kg', '').ok).toBe(false);
    expect(normalizeQuantity('-2', 'l', '').ok).toBe(false);
    expect(normalizeQuantity('2', 'fass', '').ok).toBe(false);
    expect(normalizeQuantity(null, '', 'x'.repeat(41)).ok).toBe(false);
  });
});

describe('Einkauf: Schnelleingabe', () => {
  it.each([
    ['2 l Milch', 'Milch', '2 l'],
    ['Milch 2 l', 'Milch', '2 l'],
    ['3 Äpfel', 'Äpfel', '3'],
    ['Brötchen 6', 'Brötchen', '6'],
    ['3 große Äpfel', 'große Äpfel', '3'],
    ['Dübel 6 mm', 'Dübel 6 mm', ''],
    ['Glühbirne E27', 'Glühbirne E27', ''],
    ['Milch', 'Milch', ''],
  ])('„%s“ → %s / %s', (raw, name, quantity) => {
    expect(splitQuickEntry(raw)).toEqual({ name, quantity });
  });
});

describe('Einkauf: Datum und Vorschläge aus der Historie', () => {
  const today = '2026-12-12';
  it('Datum nicht in der Zukunft und höchstens ein Jahr zurück', () => {
    expect(purchaseDateError(today, today)).toBeNull();
    expect(purchaseDateError('2026-12-13', today)).toContain('Zukunft');
    expect(purchaseDateError('2025-11-01', today)).toContain('Jahr');
  });

  it('zuletzt, oft und wieder fällig – ohne, was schon offen ist', () => {
    const rows: { name: string; section: SectionKey; purchased_on: string }[] = ['2026-12-05', '2026-11-28', '2026-11-21'].flatMap((d) => [
      { name: 'Milch', section: 'kuehlregal' as SectionKey, purchased_on: d },
      { name: 'Brot', section: 'backwaren' as SectionKey, purchased_on: d },
    ]);
    rows.unshift({ name: 'Kerzen', section: 'haushalt', purchased_on: '2026-12-10' });
    const result = purchaseInsights(rows, new Set(['brot']), today);
    expect(result.recent.map((r) => r.name)).toEqual(['Kerzen', 'Milch']);
    expect(result.frequent.map((r) => r.name)).toEqual(['Milch']);
    expect(result.due_again).toEqual([
      { name: 'Milch', section: 'kuehlregal', last_bought: '2026-12-05', times: 3, interval_days: 7, days_since: 7 },
    ]);
  });
});

describe('Einkauf in der Demo (spiegelt das Backend)', () => {
  let demo: DemoHaushaltDataProvider;
  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [{ provide: PrivateFinanceApi, useClass: DemoPrivateFinanceApi }] });
    demo = TestBed.runInInjectionContext(() => new DemoHaushaltDataProvider());
  });

  it('Abhaken erzeugt weder Historie noch Buchung', async () => {
    const finanzen = TestBed.inject(PrivateFinanceApi);
    const before = (await firstValueFrom(finanzen.summary())).expenses;
    const trips = (await firstValueFrom(demo.getPurchases())).length;
    const overview = await firstValueFrom(demo.getShopping(null));
    const open = overview.items.find((i) => !i.is_checked)!;
    await firstValueFrom(demo.updateItem(open.id, { is_checked: true }));
    expect((await firstValueFrom(demo.getPurchases())).length).toBe(trips);
    expect((await firstValueFrom(finanzen.summary())).expenses).toBe(before);
  });

  it('gleiche Anfrage-ID schließt nur einmal ab', async () => {
    const overview = await firstValueFrom(demo.getShopping(null));
    const checked = overview.items.filter((i) => i.is_checked);
    const input = {
      shopping_list: overview.list.id, lines: checked.map((i) => ({ item_id: i.id, bought: true })),
      purchased_on: todayIso(), store: 'Markt', amount: null, request_id: 'req-1',
    };
    const first = await firstValueFrom(demo.completePurchase(input));
    const second = await firstValueFrom(demo.completePurchase(input));
    expect(first.replayed).toBe(false);
    expect(second.replayed).toBe(true);
    expect(second.trip!.id).toBe(first.trip!.id);
    const trips = await firstValueFrom(demo.getPurchases());
    expect(trips.filter((t) => t.id === first.trip!.id).length).toBe(1);
  });

  it('Datum in der Zukunft wird abgelehnt', async () => {
    const overview = await firstValueFrom(demo.getShopping(null));
    const checked = overview.items.filter((i) => i.is_checked);
    await expect(
      firstValueFrom(demo.completePurchase({
        shopping_list: overview.list.id, lines: checked.map((i) => ({ item_id: i.id, bought: true })),
        purchased_on: addDaysIso(1), store: '', amount: null, request_id: 'req-2',
      })),
    ).rejects.toMatchObject({ status: 400 });
  });

  it('Vorlage aus Liste, anwenden überspringt Offenes; Duplizieren kopiert nur offene Einträge', async () => {
    const overview = await firstValueFrom(demo.getShopping(null));
    const template = await firstValueFrom(demo.templateFromList(overview.list.id, 'Test-Vorlage'));
    expect(template.items.length).toBe(overview.items.length);
    const applied = await firstValueFrom(demo.applyTemplate(template.id, overview.list.id));
    expect(applied.added).toBe(overview.items.filter((i) => i.is_checked).length);
    await expect(firstValueFrom(demo.createTemplate('test-vorlage', []))).rejects.toMatchObject({ status: 400 });

    const copy = await firstValueFrom(demo.duplicateShoppingList(overview.list.id));
    const copied = await firstValueFrom(demo.getShopping(copy.id));
    expect(copy.name).toBe(`${overview.list.name} (Kopie)`);
    expect(copied.items.every((i) => !i.is_checked)).toBe(true);
  });

  it('Geräte-ID: zweimal gesendet ist ein Eintrag', async () => {
    const a = await firstValueFrom(demo.createItem({ name: 'Hefe', client_id: 'c-1' }));
    const b = await firstValueFrom(demo.createItem({ name: 'Hefe', client_id: 'c-1' }));
    expect(b.id).toBe(a.id);
  });
});
