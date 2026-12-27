import { Observable, of, throwError } from 'rxjs';
import { OFFLINE_QUEUE_KEY, OFFLINE_SNAPSHOT_KEY, clearOfflineData } from '../../../core/offline/offline-keys';
import { Id, NewItemInput, ShoppingItemDto, ShoppingItemPatch, ShoppingListDto, ShoppingOverviewDto } from '../data/household-api.service';
import { FlushResult, OfflineSender, OfflineShopping } from './offline-shopping';

const LENA = 'lena@example.test';
const MAX = 'max@example.test';
const list = (id: number) => ({ id, name: `Liste ${id}` }) as unknown as ShoppingListDto;
const item = (id: Id, checked = false) => ({ id, shopping_list: 1, name: `Artikel ${id}`, is_checked: checked }) as unknown as ShoppingItemDto;
const overview = (items: ShoppingItemDto[]) => ({ list: list(1), items }) as unknown as ShoppingOverviewDto;
const flush = (store: OfflineShopping, owner: string, sender: OfflineSender) =>
  new Promise<FlushResult>((resolve) => store.flush(owner, sender).subscribe(resolve));

function recorder(overrides: Partial<OfflineSender> = {}) {
  const calls: string[] = [];
  let next = 100;
  const sender: OfflineSender = {
    create: (input: NewItemInput) => (calls.push(`create ${input.name} ${input.client_id ? 'mit-id' : 'ohne-id'}`), of(item(next++))),
    update: (id: Id, patch: ShoppingItemPatch) => (calls.push(`update ${id} ${JSON.stringify(patch)}`), of(null)),
    remove: (id: Id) => (calls.push(`remove ${id}`), of(null)),
    ...overrides,
  };
  return { calls, sender };
}

describe('Offline-Einkaufsliste', () => {
  beforeEach(() => localStorage.clear());

  it('zeigt nur den Stand der eigenen Person und vergisst gelöschte Listen', () => {
    const store = new OfflineShopping();
    store.save(LENA, [list(1)], overview([item(1)]));
    expect(store.snapshot(LENA)?.overviews['1'].items.length).toBe(1);
    expect(store.snapshot(MAX)).toBeNull();
    store.save(LENA, [list(2)], { ...overview([]), list: list(2) });
    expect(Object.keys(store.snapshot()!.overviews)).toEqual(['2']);
  });

  it('fasst Änderungen eines Eintrags zusammen (das Letzte gewinnt) und überträgt der Reihe nach', async () => {
    const store = new OfflineShopping();
    store.save(LENA, [list(1)], overview([item(1), item(2)]));
    store.queueUpdate(LENA, item(1), { is_checked: true });
    store.queueUpdate(LENA, item(1), { is_checked: false, quantity: '2 l' });
    store.queueUpdate(LENA, item(2), { is_checked: true });
    expect(store.pending().length).toBe(2);
    expect(store.snapshot()!.overviews['1'].items.find((i) => i.id === 2)!.is_checked).toBe(true);

    const { calls, sender } = recorder();
    const result = await flush(store, LENA, sender);
    expect(result).toEqual({ sent: 2, dropped: 0, remaining: 0 });
    expect(calls).toEqual(['update 1 {"is_checked":false,"quantity":"2 l"}', 'update 2 {"is_checked":true}']);
  });

  it('legt offline an (vorläufige ID, Geräte-ID) und ersetzt die ID für spätere Änderungen', async () => {
    const store = new OfflineShopping();
    store.save(LENA, [list(1)], overview([]));
    const local = store.queueAdd(LENA, 1, { name: 'Milch' }, item('x'));
    expect(String(local.id)).toMatch(/^tmp-/);
    expect(local.client_id).toBeTruthy();
    expect(store.snapshot()!.overviews['1'].items.map((i) => i.id)).toEqual([local.id]);
    store.queueUpdate(LENA, local, { is_checked: true });

    const { calls, sender } = recorder();
    await flush(store, LENA, sender);
    expect(calls).toEqual(['create Milch mit-id', 'update 100 {"is_checked":true}']);
    expect(store.pending()).toEqual([]);
  });

  it('ein offline angelegter und wieder entfernter Eintrag wird gar nicht übertragen', async () => {
    const store = new OfflineShopping();
    store.save(LENA, [list(1)], overview([]));
    const local = store.queueAdd(LENA, 1, { name: 'Brot' }, item('x'));
    store.queueUpdate(LENA, local, { is_checked: true });
    store.queueDelete(LENA, local);
    expect(store.pending()).toEqual([]);
    expect(store.snapshot()!.overviews['1'].items).toEqual([]);
  });

  it('Entfernen eines vorhandenen Eintrags verwirft offene Änderungen daran; 404 beim Entfernen gilt als erledigt', async () => {
    const store = new OfflineShopping();
    store.queueUpdate(LENA, item(5), { name: 'Neu' });
    store.queueDelete(LENA, item(5));
    expect(store.pending().map((c) => c.op)).toEqual(['delete']);
    const { sender } = recorder({ remove: () => throwError(() => ({ status: 404 })) });
    expect(await flush(store, LENA, sender)).toEqual({ sent: 1, dropped: 0, remaining: 0 });
  });

  it('behält den Rest bei einem Netzfehler und meldet abgelehnte Änderungen', async () => {
    const store = new OfflineShopping();
    store.queueUpdate(LENA, item(1), { is_checked: true });
    store.queueUpdate(LENA, item(2), { is_checked: true });
    store.queueUpdate(LENA, item(3), { is_checked: true });
    const update = (id: Id): Observable<unknown> =>
      id === 1 ? throwError(() => ({ status: 400 })) : id === 2 ? of(null) : throwError(() => ({ status: 0 }));
    const result = await flush(store, LENA, recorder({ update }).sender);
    expect(result).toEqual({ sent: 1, dropped: 1, remaining: 1 });
    expect(store.pending().map((c) => (c.op === 'update' ? c.item_id : null))).toEqual([3]);
  });

  it('überträgt nie Änderungen einer anderen Person', async () => {
    const store = new OfflineShopping();
    store.queueUpdate(MAX, item(1), { is_checked: true });
    store.queueUpdate(LENA, item(2), { is_checked: true });
    const { calls, sender } = recorder();
    const result = await flush(store, LENA, sender);
    expect(calls).toEqual(['update 2 {"is_checked":true}']);
    expect(result.dropped).toBe(1);
    expect(store.pending()).toEqual([]);
  });

  it('übernimmt gemerktes Abhaken aus der Zeit vor Phase 05', async () => {
    const store = new OfflineShopping();
    store.save(LENA, [list(1)], overview([item(7)]));
    localStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify([{ id: 7, is_checked: true }]));
    const { calls, sender } = recorder();
    await flush(store, LENA, sender);
    expect(calls).toEqual(['update 7 {"is_checked":true}']);
  });

  it('beim Abmelden ist alles vom Gerät weg', () => {
    localStorage.setItem(OFFLINE_SNAPSHOT_KEY, '{}');
    localStorage.setItem(OFFLINE_QUEUE_KEY, '[]');
    clearOfflineData();
    expect(localStorage.getItem(OFFLINE_SNAPSHOT_KEY)).toBeNull();
    expect(localStorage.getItem(OFFLINE_QUEUE_KEY)).toBeNull();
  });
});
