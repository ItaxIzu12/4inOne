import { onCaptured } from '../../../shared/features/navigation/quick-add';
import { ChangeDetectionStrategy, Component, DestroyRef, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import { AuthService } from '../../../core/auth/auth.service';
import { DEMO_MODE } from '../../../core/demo-context';
import { isNetworkError } from '../../../core/offline/offline-keys';
import { DoneToggle } from '../../../shared/ui/done-toggle/done-toggle';
import { AppIcon } from '../../../shared/ui/icons/app-icon';
import { Feedback } from '../../../shared/ui/save-feedback/save-feedback';
import { newClientId } from '../../../shared/utils/idempotency';
import { Id, NewItemInput, ShoppingItemDto, ShoppingOverviewDto } from '../data/household-api.service';
import { HAUSHALT_DATA_PROVIDER } from '../data/household-data-provider';
import { groupOpenItems } from '../shared/household-logic';
import { offlineDraft } from '../shared/offline-draft';
import { OfflineShopping } from '../shared/offline-shopping';
import { SYSTEM_UNITS, ShoppingUnit, splitQuickEntry } from '../shared/shopping-rules';

/** So lange bleibt ein abgehakter Artikel durchgestrichen stehen, damit der nächste Tipp nicht den falschen trifft. */
const SETTLE_MS = 900;
/** Mehr Zeilen zeigt die Karte nicht; der Rest steht in der Liste. */
export const FOLD_ITEMS = 10;
export const FOLD_ITEMS_PHONE = 6;

/**
 * Haushalt › Übersicht in der neuen Navigation (V3): rechte Seite der Klappkarte. Zeigt die zuletzt verwendete Liste mit
 * dem, was noch fehlt; abhaken und hinzufügen direkt hier. Gleiche Endpunkte und derselbe Offline-Speicher wie der
 * Reiter Einkauf. Abschließen und Buchen bleiben dort.
 */
@Component({
  selector: 'app-fold-shopping',
  imports: [AppIcon, DoneToggle],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './fold-shopping.html',
  styleUrls: ['../shared/household-common.scss', './fold.scss', './fold-shopping.scss'],
})
export class FoldShopping {
  private readonly provider = inject(HAUSHALT_DATA_PROVIDER);
  private readonly offlineStore = inject(OfflineShopping);
  private readonly auth = inject(AuthService);
  private readonly demo = inject(DEMO_MODE);

  /** Zuletzt verwendete Liste; null = der Haushalt hat noch keine. */
  readonly listId = input<Id | null>(null);
  readonly listCount = input(0);
  readonly units = input<readonly ShoppingUnit[]>(SYSTEM_UNITS);
  /** Die Übersicht selbst ließ sich nicht laden: nur zeigen, was auf dem Gerät liegt. */
  readonly offlineOnly = input(false);
  readonly saved = output<Feedback>();
  readonly openList = output<{ listId: Id; shopping: boolean }>();
  readonly allLists = output<void>();

  protected readonly data = signal<ShoppingOverviewDto | null>(null);
  protected readonly failed = signal(false);
  protected readonly offlineSince = signal<string | null>(null);
  protected readonly pending = signal(0);
  protected readonly error = signal('');
  protected readonly name = signal('');
  protected readonly adding = signal(false);
  private readonly settling = signal<ReadonlySet<Id>>(new Set());
  private readonly timers = new Set<ReturnType<typeof setTimeout>>();
  private request = 0;

  protected readonly max = FOLD_ITEMS;
  protected readonly maxPhone = FOLD_ITEMS_PHONE;
  protected readonly missing = computed(() => (this.data()?.items ?? []).filter((i) => !i.is_checked).length);
  protected readonly inCart = computed(() => (this.data()?.items.length ?? 0) - this.missing());
  /** Reihenfolge wie im Laden (Bereiche der Liste); gerade Abgehaktes bleibt kurz stehen. */
  protected readonly rows = computed(() => {
    const d = this.data();
    return d ? groupOpenItems(d.items, d.sections, this.settling()).flatMap((g) => g.items) : [];
  });
  protected readonly summary = computed(() => {
    const open = this.missing(), cart = this.inCart();
    const inside = cart === 1 ? '1 ist schon im Wagen' : `${cart} sind schon im Wagen`;
    if (!open) return cart ? 'Alles im Wagen' : 'Die Liste ist leer';
    const need = open === 1 ? '1 Artikel fehlt' : `${open} Artikel fehlen`;
    return cart ? `${need}, ${inside}` : need;
  });

  constructor() {
    effect(() => {
      this.listId();
      this.offlineOnly();
      untracked(() => this.load());
    });
    onCaptured(['household'], () => this.load());
    // Mehrere Personen teilen die Liste: zurück im Tab oder wieder im Netz zeigt sie den Stand der anderen
    const refresh = () => {
      if (document.visibilityState === 'visible') this.load();
    };
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('online', refresh);
    inject(DestroyRef).onDestroy(() => {
      document.removeEventListener('visibilitychange', refresh);
      window.removeEventListener('online', refresh);
      this.timers.forEach((t) => clearTimeout(t));
    });
  }

  private owner(): string | null {
    return this.demo ? null : (this.auth.currentUser()?.email ?? null);
  }

  load(): void {
    const id = this.listId();
    if (this.offlineOnly()) return void this.showOffline(id);
    this.sendPending(() => {
      if (id === null) return;
      const request = ++this.request;
      this.provider.getShopping(id).subscribe({
        next: (data) => {
          if (request !== this.request) return; // inzwischen neu angefragt
          this.offlineSince.set(null);
          this.failed.set(false);
          this.set(data);
        },
        error: (e: unknown) => {
          if (request !== this.request) return;
          if (!(isNetworkError(e) && this.showOffline(id)) && !this.data()) this.failed.set(true);
        },
      });
    });
  }

  /** Zuerst übertragen, was ohne Netz gemerkt wurde, sonst zeigte die Karte wieder den alten Stand. */
  private sendPending(then: () => void): void {
    const owner = this.owner();
    if (!owner || !this.offlineStore.pending().length) return then();
    this.offlineStore
      .flush(owner, {
        create: (input) => this.provider.createItem(input),
        update: (id, patch) => this.provider.updateItem(id, patch),
        remove: (id) => this.provider.deleteItem(id),
      })
      .subscribe(({ sent, dropped }) => {
        this.countPending();
        const parts = [
          sent ? (sent === 1 ? '1 Änderung von unterwegs übertragen.' : `${sent} Änderungen von unterwegs übertragen.`) : '',
          dropped ? `${dropped === 1 ? '1 Änderung ließ' : `${dropped} Änderungen ließen`} sich nicht mehr übernehmen, der Eintrag wurde inzwischen gelöscht oder geändert.` : '',
        ].filter(Boolean);
        if (parts.length) this.saved.emit(parts.join(' '));
        then();
      });
  }

  /** Letzten Stand vom Gerät zeigen; false = es gibt keinen dieser Person. */
  private showOffline(id: Id | null): boolean {
    const owner = this.owner();
    const snap = owner ? this.offlineStore.snapshot(owner) : null;
    const overview = snap?.overviews[String(id ?? snap.lists[0]?.id ?? '')] ?? (id === null && snap ? Object.values(snap.overviews)[0] : undefined);
    if (!snap || !overview) return false;
    this.offlineSince.set(snap.savedAt);
    this.data.set(overview);
    this.countPending();
    return true;
  }

  private countPending(): void {
    const owner = this.owner();
    this.pending.set(owner ? this.offlineStore.pending(owner).length : 0);
  }

  /** Bestätigter Stand vom Server: anzeigen und für unterwegs mitspeichern (wie der Reiter Einkauf). */
  private set(data: ShoppingOverviewDto): void {
    this.data.set(data);
    const owner = this.owner();
    if (!owner || this.offlineSince()) return;
    const lists = this.offlineStore.snapshot(owner)?.lists ?? [];
    const known = lists.some((l) => l.id === data.list.id);
    this.offlineStore.save(owner, known ? lists : [...lists, data.list], data);
  }

  private goOffline(): boolean {
    const owner = this.owner();
    const snap = owner ? this.offlineStore.snapshot(owner) : null;
    if (snap && !this.offlineSince()) this.offlineSince.set(snap.savedAt);
    return !!snap;
  }

  private patch(id: Id, patch: Partial<ShoppingItemDto>): void {
    const d = this.data();
    if (d) this.set({ ...d, items: d.items.map((i) => (i.id === id ? { ...i, ...patch } : i)) });
  }

  protected itemLabel(item: ShoppingItemDto): string {
    return item.quantity ? `${item.name}, ${item.quantity}` : item.name;
  }

  protected toggle(item: ShoppingItemDto): void {
    const checked = !item.is_checked;
    this.error.set('');
    this.settle(item.id, checked);
    this.patch(item.id, { is_checked: checked });
    const done = () => {
      if (checked) this.saved.emit({ message: `„${item.name}“ im Wagen.`, actionLabel: 'Rückgängig', action: () => this.undo(item.id) });
    };
    const keep = () => {
      this.offlineStore.queueUpdate(this.owner()!, item, { is_checked: checked });
      this.countPending();
      done();
    };
    if (this.offlineSince() && this.owner()) return keep();
    this.provider.updateItem(item.id, { is_checked: checked }).subscribe({
      next: (updated) => {
        this.patch(item.id, updated);
        done();
      },
      error: (e: unknown) => {
        if (isNetworkError(e) && this.goOffline()) return keep();
        this.settle(item.id, false);
        this.patch(item.id, { is_checked: item.is_checked });
        this.error.set(`„${item.name}“ konnte nicht gespeichert werden. Bitte noch einmal versuchen.`);
      },
    });
  }

  private undo(id: Id): void {
    const item = this.data()?.items.find((i) => i.id === id);
    if (item?.is_checked) this.toggle(item);
  }

  private settle(id: Id, on: boolean): void {
    this.settling.update((set) => {
      const next = new Set(set);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
    if (!on) return;
    const timer = setTimeout(() => {
      this.timers.delete(timer);
      this.settle(id, false);
    }, SETTLE_MS);
    this.timers.add(timer);
  }

  /** „2 l Milch“ oder „Milch 2 l“ wie im Reiter Einkauf; den Bereich im Laden ordnet der Server zu. */
  protected add(event: Event): void {
    event.preventDefault();
    const field = (event.target as HTMLFormElement).querySelector('input');
    const raw = (field?.value ?? '').trim();
    if (!raw || this.adding()) return;
    const { name, quantity } = splitQuickEntry(raw, this.units());
    const request: NewItemInput = { name, quantity, section: null, shopping_list: this.data()?.list.id ?? this.listId(), client_id: newClientId() };
    const clear = () => {
      this.name.set('');
      if (field) {
        field.value = '';
        field.focus();
      }
    };
    this.error.set('');
    if (this.offlineSince() && this.addOffline(request)) return clear();
    this.adding.set(true);
    this.provider.createItem(request).subscribe({
      next: (created) => {
        this.adding.set(false);
        clear();
        const d = this.data();
        if (d) this.set({ ...d, items: d.items.some((i) => i.id === created.id) ? d.items.map((i) => (i.id === created.id ? created : i)) : [...d.items, created] });
        else this.provider.getShopping(created.shopping_list).subscribe({ next: (data) => this.set(data) }); // erste Liste ist eben entstanden
      },
      error: (e: unknown) => {
        this.adding.set(false);
        if (isNetworkError(e) && this.goOffline() && this.addOffline(request)) return clear();
        this.error.set(`„${name}“ konnte nicht hinzugefügt werden. Bitte noch einmal versuchen.`);
      },
    });
  }

  private addOffline(request: NewItemInput): boolean {
    const owner = this.owner();
    const d = this.data();
    if (!owner || !d) return false;
    const local = this.offlineStore.queueAdd(owner, d.list.id, request, offlineDraft(request, d, this.units()));
    this.data.set({ ...d, items: [...d.items, local] });
    this.countPending();
    return true;
  }
}
