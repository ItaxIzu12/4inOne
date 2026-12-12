import { Injectable } from '@angular/core';
import { Observable, concatMap, defer, from, last, of, tap, catchError, map } from 'rxjs';
import { OFFLINE_QUEUE_KEY, OFFLINE_SNAPSHOT_KEY } from '../../../core/offline/offline-keys';
import { Id, NewItemInput, ShoppingItemDto, ShoppingItemPatch, ShoppingListDto, ShoppingOverviewDto } from '../data/household-api.service';

export interface OfflineSnapshot {
  /** E-Mail der Person, deren Liste das ist – eine fremde Liste wird nie gezeigt. */
  owner: string;
  savedAt: string;
  lists: ShoppingListDto[];
  overviews: Record<string, ShoppingOverviewDto>;
}

/**
 * Eine ohne Netz gemachte Änderung (Home Phase 05, docs/home/HOME_SHOPPING_OFFLINE_BEHAVIOR.md). Jede trägt die
 * Person (`owner`) – Änderungen einer anderen Person werden nie übertragen – und einen eigenen Schlüssel.
 * Offline angelegte Einträge haben eine vorläufige ID (`tmp-…`) und eine Geräte-ID (`client_id`), mit der das
 * Backend ein erneutes Senden als denselben Eintrag erkennt.
 */
export type OfflineChange =
  | { op: 'add'; key: string; owner: string; list_id: Id; temp_id: string; input: NewItemInput }
  | { op: 'update'; key: string; owner: string; item_id: Id; patch: ShoppingItemPatch }
  | { op: 'delete'; key: string; owner: string; item_id: Id };

/** Ergebnis einer Übertragung: übertragen, verworfen (Server lehnt ab, z. B. Eintrag gibt es nicht mehr), offen. */
export interface FlushResult {
  sent: number;
  dropped: number;
  remaining: number;
}

export interface OfflineSender {
  create(input: NewItemInput): Observable<ShoppingItemDto>;
  update(id: Id, patch: ShoppingItemPatch): Observable<unknown>;
  remove(id: Id): Observable<unknown>;
}

export const isTempId = (id: Id) => String(id).startsWith('tmp-');

function newKey(): string {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
        const r = (Math.random() * 16) | 0;
        return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
      });
}

/**
 * Offline-Einkaufsliste: der zuletzt geladene Stand jeder Liste liegt im Browser-Speicher dieses Geräts. Ohne Netz
 * zeigt der Einkaufs-Reiter (bzw. /offline beim Start ohne Netz) diesen Stand; Hinzufügen, Bearbeiten, Abhaken und
 * Entfernen werden lokal gemerkt und beim nächsten Netz der Reihe nach übertragen (zuletzt Gesetztes gewinnt). Alles
 * mit try/catch – ohne Speicher (privates Fenster) gibt es einfach keine Offline-Liste. Beim Abmelden ist alles weg
 * (core/offline/offline-keys.ts clearOfflineData).
 */
@Injectable({ providedIn: 'root' })
export class OfflineShopping {
  snapshot(owner?: string | null): OfflineSnapshot | null {
    const raw = read<OfflineSnapshot>(OFFLINE_SNAPSHOT_KEY);
    if (!raw || !raw.lists || !raw.overviews) return null;
    if (owner && raw.owner !== owner) return null;
    return raw;
  }

  save(owner: string, lists: ShoppingListDto[], overview: ShoppingOverviewDto): void {
    const previous = this.snapshot(owner);
    const overviews = { ...(previous?.overviews ?? {}), [String(overview.list.id)]: overview };
    // Nur Listen behalten, die es noch gibt
    const ids = new Set(lists.map((l) => String(l.id)));
    for (const key of Object.keys(overviews)) if (!ids.has(key)) delete overviews[key];
    write(OFFLINE_SNAPSHOT_KEY, { owner, savedAt: new Date().toISOString(), lists, overviews } satisfies OfflineSnapshot);
  }

  /** Gemerkte Änderungen dieser Person (ohne Angabe: alle). Ältere Einträge (nur Abhaken, vor Phase 05) gelten
   * als Änderung der Person des gespeicherten Stands. */
  pending(owner?: string | null): OfflineChange[] {
    const raw = read<unknown[]>(OFFLINE_QUEUE_KEY) ?? [];
    const fallbackOwner = this.snapshot()?.owner ?? '';
    const changes = raw.map((entry) => upgrade(entry, fallbackOwner)).filter((c): c is OfflineChange => c !== null);
    return owner ? changes.filter((c) => c.owner === owner) : changes;
  }

  private store(changes: OfflineChange[]): void {
    write(OFFLINE_QUEUE_KEY, changes);
  }

  /** Neuer Eintrag ohne Netz: vorläufige Zeile im gespeicherten Stand, Übertragung mit Geräte-ID. */
  queueAdd(owner: string, listId: Id, input: NewItemInput, draft: ShoppingItemDto): ShoppingItemDto {
    const tempId = `tmp-${newKey()}`;
    const clientId = input.client_id ?? newKey();
    const local: ShoppingItemDto = { ...draft, id: tempId, shopping_list: listId, client_id: clientId };
    this.store([...this.pending(), { op: 'add', key: newKey(), owner, list_id: listId, temp_id: tempId, input: { ...input, shopping_list: listId, client_id: clientId } }]);
    this.patchSnapshot(listId, (items) => [...items, local]);
    return local;
  }

  /** Änderung (auch Abhaken) ohne Netz. Mehrere Änderungen desselben Eintrags werden zusammengefasst. */
  queueUpdate(owner: string, item: ShoppingItemDto, patch: ShoppingItemPatch): void {
    const changes = this.pending();
    const existing = changes.find((c) => c.op === 'update' && String(c.item_id) === String(item.id));
    if (existing && existing.op === 'update') existing.patch = { ...existing.patch, ...patch };
    else changes.push({ op: 'update', key: newKey(), owner, item_id: item.id, patch });
    this.store(changes);
    this.patchSnapshot(item.shopping_list, (items) => items.map((i) => (String(i.id) === String(item.id) ? { ...i, ...patch } : i)));
  }

  /** Entfernen ohne Netz. Ein offline angelegter, noch nicht übertragener Eintrag verschwindet ganz. */
  queueDelete(owner: string, item: ShoppingItemDto): void {
    let changes = this.pending().filter((c) => !(c.op === 'update' && String(c.item_id) === String(item.id)));
    if (isTempId(item.id)) changes = changes.filter((c) => !(c.op === 'add' && c.temp_id === item.id));
    else changes.push({ op: 'delete', key: newKey(), owner, item_id: item.id });
    this.store(changes);
    this.patchSnapshot(item.shopping_list, (items) => items.filter((i) => String(i.id) !== String(item.id)));
  }

  /** Abhaken (Kurzform, auch für /offline). */
  queue(item: ShoppingItemDto, checked: boolean, owner = this.snapshot()?.owner ?? ''): void {
    this.queueUpdate(owner, item, { is_checked: checked });
  }

  private patchSnapshot(listId: Id, change: (items: ShoppingItemDto[]) => ShoppingItemDto[]): void {
    const snap = read<OfflineSnapshot>(OFFLINE_SNAPSHOT_KEY);
    const overview = snap?.overviews[String(listId)];
    if (!snap || !overview) return;
    overview.items = change(overview.items);
    write(OFFLINE_SNAPSHOT_KEY, snap);
  }

  /**
   * Gemerkte Änderungen der Person `owner` der Reihe nach übertragen. Änderungen anderer Personen werden verworfen
   * (nie unter fremdem Konto senden). Bricht beim ersten Netzfehler ab und behält den Rest; lehnt der Server eine
   * Änderung ab (4xx, z. B. Eintrag gibt es nicht mehr), wird sie verworfen und gezählt – nie still endlos erneut.
   */
  flush(owner: string, sender: OfflineSender): Observable<FlushResult> {
    const foreign = this.pending().filter((c) => c.owner !== owner);
    if (foreign.length) this.store(this.pending(owner));
    const changes = this.pending(owner);
    if (!changes.length) return of({ sent: 0, dropped: foreign.length, remaining: 0 });
    let sent = 0;
    let dropped = foreign.length;
    const done = (key: string) => this.store(this.pending().filter((c) => c.key !== key));
    return from(changes).pipe(
      concatMap((planned) =>
        defer(() => {
          // aktuellen Stand lesen: eine vorherige Anlage kann die vorläufige ID inzwischen ersetzt haben
          const change = this.pending().find((c) => c.key === planned.key);
          if (!change) return of(null);
          if (change.op === 'add') {
            return sender.create(change.input).pipe(tap((created) => this.replaceTempId(change.temp_id, created.id)));
          }
          if (isTempId(change.item_id)) return of(null); // gehört zu einer verworfenen Anlage
          return change.op === 'update' ? sender.update(change.item_id, change.patch) : sender.remove(change.item_id);
        }).pipe(
          tap(() => {
            sent++;
            done(planned.key);
          }),
          catchError((error: { status?: number }) => {
            if (error?.status && error.status >= 400 && error.status < 500) {
              // Eintrag weg (404) beim Entfernen ist das gewünschte Ergebnis, sonst: verworfen
              if (!(planned.op === 'delete' && error.status === 404)) dropped++;
              else sent++;
              done(planned.key);
              if (planned.op === 'add') this.dropTemp(planned.temp_id);
              return of(null);
            }
            throw error;
          }),
        ),
      ),
      last(),
      map(() => ({ sent, dropped, remaining: this.pending(owner).length })),
      catchError(() => of({ sent, dropped, remaining: this.pending(owner).length })),
    );
  }

  private replaceTempId(tempId: string, realId: Id): void {
    this.store(this.pending().map((c) => (c.op !== 'add' && String(c.item_id) === tempId ? { ...c, item_id: realId } : c)));
  }

  private dropTemp(tempId: string): void {
    this.store(this.pending().filter((c) => !(c.op !== 'add' && String(c.item_id) === tempId)));
  }
}

function upgrade(entry: unknown, fallbackOwner: string): OfflineChange | null {
  if (!entry || typeof entry !== 'object') return null;
  const value = entry as Record<string, unknown>;
  if (value['op'] === 'add' || value['op'] === 'update' || value['op'] === 'delete') return value as unknown as OfflineChange;
  // vor Phase 05: { id, is_checked }
  if ('id' in value && typeof value['is_checked'] === 'boolean') {
    return { op: 'update', key: `legacy-${String(value['id'])}`, owner: fallbackOwner, item_id: value['id'] as Id, patch: { is_checked: value['is_checked'] } };
  }
  return null;
}

function read<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}
function write(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* voll oder gesperrt – dann eben ohne Offline-Stand */
  }
}
