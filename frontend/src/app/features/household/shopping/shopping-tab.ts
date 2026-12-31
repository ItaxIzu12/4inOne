import { QuickAdd, onCaptured } from '../../../shared/features/navigation/quick-add';
import { NavigationV3 } from '../../../shared/features/navigation/navigation-v3';
import { newClientId, SubmissionKey } from '../../../shared/utils/idempotency';
import { DoneToggle } from '../../../shared/ui/done-toggle/done-toggle';
import { Feedback } from '../../../shared/ui/save-feedback/save-feedback';
import { HomeMasterDataStore } from '../data/masterdata.store';
import { ShoppingCheckout } from './shopping-checkout';
import { ShoppingHistory } from './shopping-history';
import { ShoppingTemplates } from './shopping-templates';
import { PurchaseInsightDto, SYSTEM_UNITS, ShoppingUnit, dueLabel, normalizeQuantity, splitQuickEntry } from '../shared/shopping-rules';
import { StateBlock } from '../../../shared/ui/data/state-block';
import { HouseholdPeople } from '../shared/household-people.service';
import { ScopeNote } from '../../../shared/ui/scope-note/scope-note';
import { ErrorNoticeDirective } from '../../../shared/ui/error-notice/error-notice';
import { DatePipe, DecimalPipe, NgTemplateOutlet } from '@angular/common';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Component, DestroyRef, Injector, afterNextRender, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { HouseholdInviteModalService } from '../../../core/household/household-invite-modal.service';
import { AppIcon } from '../../../shared/ui/icons/app-icon';
import { Field } from '../../../shared/ui/form/field';
import { AppSelect, SelectOption } from '../../../shared/ui/form/select';
import { ModalForm } from '../../../shared/ui/form/modal-form';
import {
  ApplyTemplateResult,
  CompleteShoppingResult,
  Id,
  ItemSuggestionDto,
  NewItemInput,
  ShoppingTemplateDto,
  SectionKey,
  ShoppingItemDto,
  ShoppingListDto,
  ShoppingListIcon,
  ShoppingOverviewDto,
} from '../data/household-api.service';
import { HAUSHALT_DATA_PROVIDER } from '../data/household-data-provider';
import { SECTIONS } from '../shared/household-logic';
import { offlineDraft } from '../shared/offline-draft';
import { avatarTone, initials } from '../shared/tasks-logic';
import {
  LIST_ICONS,
  SECTION_ICONS,
  ago,
  editedLabel,
  groupItems,
  listIcon,
  splitQuantity,
} from './shopping-logic';
import { RowMenu, RowMenuItem } from '../../../shared/ui/data/row-menu';
import { AuthService } from '../../../core/auth/auth.service';
import { DEMO_MODE } from '../../../core/demo-context';
import { isNetworkError } from '../../../core/offline/offline-keys';
import { OfflineShopping, isTempId } from '../shared/offline-shopping';

const MODE_STORAGE_KEY = 'kompass.einkaufsmodus';

// So lange bleibt ein abgehakter Artikel im Einkaufsmodus durchgestrichen an
// seinem Platz, bevor er in den Wagen wandert. Sonst rückt die Liste sofort
// nach oben und ein schnelles zweites Tippen trifft den falschen Artikel.
const SETTLE_MS = 900;

const VIEW_STORAGE_KEY = '4io-einkauf-ansicht';
/** Liste oder Kacheln — merkt sich der Browser (wie der Einkaufsmodus). */
function readView(): 'liste' | 'kacheln' {
  try {
    return localStorage.getItem(VIEW_STORAGE_KEY) === 'kacheln' ? 'kacheln' : 'liste';
  } catch {
    return 'liste';
  }
}

function readMode(): boolean {
  try {
    return localStorage.getItem(MODE_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

function formatEuro(value: number): string {
  return new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' }).format(value);
}

/** So lange bietet die Meldung nach dem Abhaken im Einkaufsmodus „Rückgängig“ an. */
const UNDO_HINT_MS = 5000;

/**
 * Einkaufslisten nach Entwurf: links alle Listen des Haushalts (Wocheneinkauf,
 * Drogerie …) mit Fortschritt, in der Mitte die gewählte Liste nach
 * Ladenbereich gruppiert (abgehakte bleiben durchgestrichen stehen), rechts
 * Mitglieder und der Hinweis, dass ein Einkauf zur Ausgabe wird.
 *
 * Erhalten aus der bisherigen Einkaufsliste (GESAMTKONZEPT.md §5.1):
 * Einkaufsmodus (nur was fehlt, abgehakte wandern in den Wagen), Schnell
 * hinzufügen aus dem Gedächtnis und der Einkauf-zu-Ausgabe-Moment.
 * Abhaken ist optimistisch: die Zeile reagiert sofort, schlägt die
 * Speicherung fehl, springt sie zurück und es erscheint ein Hinweis.
 */
@Component({
  selector: 'app-einkauf-tab',
  standalone: true,
  imports: [StateBlock, DoneToggle, ErrorNoticeDirective, DatePipe, DecimalPipe, NgTemplateOutlet, AppIcon, Field, ModalForm, AppSelect, RowMenu, ScopeNote, ShoppingCheckout, ShoppingHistory, ShoppingTemplates],
  templateUrl: './shopping-tab.html',
  styleUrls: ['../shared/household-common.scss', './shopping-tab.scss', './shopping-tab-late.scss', './shopping-tiles.scss', './shopping-offline.scss', './shopping-mode.scss', './shopping-mode-v3.scss'],
  host: { '[class.focus]': 'focusView()' },
})
export class EinkaufTab {
  private readonly provider = inject(HAUSHALT_DATA_PROVIDER);
  /** Noch einmal gesendet (etwa nach einem Verbindungsfehler) bleibt es ein Eintrag. */
  private readonly submission = new SubmissionKey();
  private readonly invite = inject(HouseholdInviteModalService);
  protected readonly people = inject(HouseholdPeople, { optional: true });
  /** In der öffentlichen Demo gibt es niemanden einzuladen. */
  protected readonly isDemo = inject(Router).url.startsWith('/demo');
  readonly saved = output<Feedback>();
  /** Steigt bei jedem „Neue Liste“ im Seitenkopf; > 0 öffnet das Formular. */
  readonly newRequest = input(0);
  /** Aus der Übersicht (Home Phase 09): diese Liste öffnen und auf Wunsch gleich den Einkaufsmodus starten. */
  readonly startList = input<Id | null>(null);
  readonly startShopping = input(false);

  protected readonly lists = signal<ShoppingListDto[]>([]);
  protected readonly currentId = signal<Id | null>(null);
  protected readonly data = signal<ShoppingOverviewDto | null>(null);
  protected readonly loadError = signal(false);
  // ---------- Offline (22.11.2026): letzter Stand auf dem Gerät, Abhaken wird ohne Netz gemerkt ----------
  private readonly offlineStore = inject(OfflineShopping);
  private readonly auth = inject(AuthService);
  private readonly injector = inject(Injector);
  private readonly demoMode = inject(DEMO_MODE);
  /** Zeitpunkt des gezeigten Offline-Stands (ISO) – null = online, alles aktuell. */
  protected readonly offlineSince = signal<string | null>(null);
  protected readonly pendingCount = signal(0);
  private owner(): string | null {
    return this.demoMode ? null : (this.auth.currentUser()?.email ?? null);
  }
  /** Ohne Netz: den gespeicherten Stand zeigen (falls vorhanden). */
  private showOffline(listId: Id | null): boolean {
    const owner = this.owner();
    const snap = owner ? this.offlineStore.snapshot(owner) : null;
    if (!snap) return false;
    const overview = snap.overviews[String(listId ?? '')] ?? snap.overviews[String(snap.lists[0]?.id ?? '')] ?? Object.values(snap.overviews)[0];
    if (!overview) return false;
    this.lists.set(snap.lists);
    this.currentId.set(overview.list.id);
    this.data.set(overview);
    this.loadError.set(false);
    this.offlineSince.set(snap.savedAt);
    return true;
  }
  /** Jeder Online-Stand (geladen, hinzugefügt, abgehakt) wird für unterwegs mitgespeichert. */
  private readonly keepOffline = effect(() => {
    const data = this.data();
    const lists = this.lists();
    if (!data || this.offlineSince()) return;
    const owner = untracked(() => this.owner());
    if (owner) this.offlineStore.save(owner, lists, data);
  });
  private refreshPending(): void {
    const owner = this.owner();
    this.pendingCount.set(owner ? this.offlineStore.pending(owner).length : 0);
  }
  /**
   * Gemerkte Änderungen dieser Person der Reihe nach übertragen (Hinzufügen mit Geräte-ID, Bearbeiten, Abhaken,
   * Entfernen), dann neu laden. Abgelehnte Änderungen werden gemeldet, nie still verworfen.
   */
  private syncPending(then: () => void): void {
    const owner = this.owner();
    if (!owner || !this.offlineStore.pending().length) return then();
    this.offlineStore
      .flush(owner, {
        create: (input) => this.provider.createItem(input),
        update: (id, patch) => this.provider.updateItem(id, patch),
        remove: (id) => this.provider.deleteItem(id),
      })
      .subscribe(({ sent, dropped }) => {
        this.refreshPending();
        if (dropped) {
          this.saved.emit(
            `${sent ? `${sent} ${sent === 1 ? 'Änderung' : 'Änderungen'} übertragen. ` : ''}${dropped === 1 ? '1 Änderung' : `${dropped} Änderungen`} von unterwegs ließ sich nicht mehr übernehmen (Eintrag inzwischen gelöscht oder geändert).`,
          );
        } else if (sent) {
          this.saved.emit(sent === 1 ? '1 Änderung von unterwegs übertragen.' : `${sent} Änderungen von unterwegs übertragen.`);
        }
        then();
      });
  }
  protected readonly actionError = signal<string | null>(null);
  protected readonly shoppingMode = signal(readMode());
  private readonly navigation = inject(NavigationV3);
  /** Neue Navigation: der Einkaufsmodus bekommt die ganze Seite (Entwurf „Im Laden“, freigegeben 31.12.2026). */
  protected readonly focusView = computed(() => this.navigation.enabled() && this.shoppingMode() && !!this.data());
  private readonly takePage = effect(() => this.navigation.focused.set(this.focusView()));
  /**
   * Kacheln (31.10.2026, Muster wie Bring!): offene Artikel als große Kacheln mit dem Symbol ihres Bereichs —
   * antippen legt in den Wagen; darunter „Im Wagen“ (antippen = zurück) und „Oft gekauft“ als graue Kacheln zum
   * Hinzufügen. Gleiche Daten und Aktionen wie die Liste, nur schneller mit dem Daumen.
   */
  protected readonly view = signal<'liste' | 'kacheln'>(readView());
  protected readonly tiles = computed(() =>
    this.items()
      .filter((i) => !i.is_checked)
      .map((item) => ({ item, look: SECTION_ICONS[item.section] ?? SECTION_ICONS.sonstiges })),
  );
  /** „Oft gekauft“ als Kacheln: nur, was nicht schon auf der Liste steht (auch nicht im Wagen). */
  protected readonly suggestTiles = computed(() => {
    const onList = new Set(this.items().map((i) => i.name.trim().toLocaleLowerCase('de')));
    return (this.data()?.suggestions ?? []).filter((s) => !onList.has(s.name.trim().toLocaleLowerCase('de'))).slice(0, 8);
  });
  protected readonly cartTiles = computed(() =>
    this.checkedItems().map((item) => ({ item, look: SECTION_ICONS[item.section] ?? SECTION_ICONS.sonstiges })),
  );

  protected readonly newName = signal('');
  protected readonly newSection = signal<SectionKey | ''>('');
  protected readonly adding = signal(false);

  // ---------- Einheiten: Standard + eigene des Haushalts (Stammdaten) ----------
  private readonly masterData = inject(HomeMasterDataStore, { optional: true });
  protected readonly units = computed<readonly ShoppingUnit[]>(() => [
    ...SYSTEM_UNITS,
    ...(this.masterData?.units() ?? [])
      .filter((u) => !u.is_archived)
      .map((u) => ({ key: `u${u.id}`, name: u.name, symbol: u.symbol, dimension: u.dimension, factor: Number(u.factor) })),
  ]);
  protected readonly unitOptions = computed<SelectOption[]>(() => [
    { value: '', label: 'Ohne Einheit' },
    ...this.units().map((u) => ({ value: u.key, label: `${u.name} (${u.symbol})` })),
  ]);

  // ---------- Vorschläge aus der eigenen Einkaufshistorie (ohne KI) ----------
  protected readonly dueLabel = dueLabel;
  /** Wieder fällig zuerst, dann oft gekauft, dann zuletzt gekauft – jeder Name einmal, nichts, was schon auf der Liste steht. */
  protected readonly insightChips = computed(() => {
    const d = this.data();
    if (!d) return [] as { kind: 'due' | 'frequent' | 'recent'; entry: PurchaseInsightDto }[];
    const onList = new Set(this.items().map((i) => i.name.trim().toLowerCase()));
    const seen = new Set<string>();
    const out: { kind: 'due' | 'frequent' | 'recent'; entry: PurchaseInsightDto }[] = [];
    const push = (kind: 'due' | 'frequent' | 'recent', rows: PurchaseInsightDto[] | undefined) => {
      for (const entry of rows ?? []) {
        const key = entry.name.trim().toLowerCase();
        if (seen.has(key) || onList.has(key)) continue;
        seen.add(key);
        out.push({ kind, entry });
      }
    };
    push('due', d.due_again);
    push('frequent', d.frequent);
    push('recent', d.recent);
    return out.slice(0, 8);
  });
  /** Ohne Historie bleiben die bisherigen Vorschläge aus dem Gedächtnis („Oft eingetragen“). */
  protected readonly memoryChips = computed(() => (this.insightChips().length ? [] : (this.data()?.suggestions ?? []).slice(0, 6)));

  // ---------- Einkaufsmodus: Rückgängig nach dem Abhaken ----------
  protected readonly lastChecked = signal<ShoppingItemDto | null>(null);
  private undoTimer: ReturnType<typeof setTimeout> | undefined;
  protected readonly modeAddOpen = signal(false);

  protected readonly sections = computed(() => this.data()?.sections ?? SECTIONS);
  protected readonly items = computed(() => this.data()?.items ?? []);
  private readonly settling = signal<ReadonlySet<ShoppingItemDto['id']>>(new Set());
  private readonly settleTimers = new Map<ShoppingItemDto['id'], ReturnType<typeof setTimeout>>();
  protected readonly collapsed = signal<ReadonlySet<SectionKey>>(new Set());
  protected readonly sectionOptions = computed<SelectOption[]>(() => this.sections().map((s) => ({ value: s.key, label: s.label })));
  protected readonly addSectionOptions = computed<SelectOption[]>(() => [
    { value: '', label: 'Automatisch einsortieren' },
    ...this.sectionOptions(),
  ]);
  protected readonly groups = computed(() => groupItems(this.items(), this.sections(), this.shoppingMode(), this.settling()));
  protected readonly openCount = computed(() => this.items().filter((i) => !i.is_checked).length);
  protected readonly checkedItems = computed(() => this.items().filter((i) => i.is_checked));
  protected readonly cartItems = computed(() => this.checkedItems().filter((i) => !this.settling().has(i.id)));
  protected readonly pricePerItem = computed(() => Number(this.data()?.price_per_item ?? 3.5));
  protected readonly canBook = computed(() => this.data()?.can_book_expense ?? false);
  protected readonly members = computed(() => this.data()?.members ?? []);
  protected readonly openItems = computed(() => this.items().filter((i) => !i.is_checked));
  protected readonly progress = computed(() => {
    const total = this.items().length;
    return total ? Math.round((this.checkedItems().length / total) * 100) : 0;
  });
  /** Die Listen links, mit den Zählern der gerade offenen Liste aus den lokalen Einträgen. */
  protected readonly listCards = computed(() =>
    this.lists().map((list) =>
      list.id === this.data()?.list.id
        ? { ...list, item_count: this.items().length, checked_count: this.checkedItems().length }
        : list,
    ),
  );

  // ---------- Darstellung ----------
  protected readonly sectionIcons = SECTION_ICONS;
  protected readonly listIcon = listIcon;
  protected readonly listIconOptions = LIST_ICONS;
  protected readonly splitQuantity = splitQuantity;
  protected readonly ago = ago;
  protected readonly editedLabel = editedLabel;
  protected readonly initials = initials;
  protected readonly avatarTone = avatarTone;
  protected readonly itemMenu: RowMenuItem[] = [
    { key: 'edit', label: 'Bearbeiten', icon: 'edit' },
    { key: 'delete', label: 'Von der Liste entfernen', icon: 'trash', danger: true },
  ];
  protected readonly groupMenu: RowMenuItem[] = [
    { key: 'check', label: 'Alle abhaken', icon: 'check' },
    { key: 'uncheck', label: 'Alle zurücksetzen', icon: 'repeat' },
  ];
  /** Ohne Netz geht nur, was sich sicher nachholen lässt (Einträge); Listen, Vorlagen und Abschluss brauchen Netz. */
  protected readonly listMenu = computed<RowMenuItem[]>(() => {
    const offline = !!this.offlineSince();
    return [
      { key: 'mode', label: this.shoppingMode() ? 'Einkaufsmodus beenden' : 'Einkaufsmodus starten', icon: 'cart' },
      { key: 'edit', label: 'Liste bearbeiten', icon: 'edit', disabled: offline },
      { key: 'complete', label: 'Einkauf abschließen', icon: 'check-circle', disabled: this.checkedItems().length === 0 || offline },
      { key: 'templates', label: 'Vorlagen', icon: 'clipboard', disabled: offline },
      { key: 'history', label: 'Einkaufshistorie', icon: 'clock', disabled: offline },
      { key: 'duplicate', label: 'Liste duplizieren', icon: 'list', disabled: offline },
      { key: 'archive', label: 'Liste archivieren', icon: 'archive', disabled: this.lists().length <= 1 || offline },
    ];
  });
  protected readonly listCardMenu = computed<RowMenuItem[]>(() => {
    const offline = !!this.offlineSince();
    return [
      { key: 'edit', label: 'Liste bearbeiten', icon: 'edit', disabled: offline },
      { key: 'duplicate', label: 'Liste duplizieren', icon: 'list', disabled: offline },
      { key: 'archive', label: 'Liste archivieren', icon: 'archive', disabled: this.lists().length <= 1 || offline },
    ];
  });
  protected readonly historyOpen = signal(false);
  protected readonly templatesOpen = signal(false);

  // ---------- Archiv ----------
  /** Archivierte Listen bleiben erhalten, sind aber ausgeblendet — hier wiederherstellbar. */
  protected readonly archiveOpen = signal(false);
  protected readonly archived = signal<ShoppingListDto[] | null>(null);
  protected readonly archiving = signal(false);

  // ---------- Eintrag bearbeiten ----------
  protected readonly editing = signal<ShoppingItemDto | null>(null);
  protected readonly editName = signal('');
  protected readonly editAmount = signal('');
  protected readonly editUnit = signal('');
  /** Freier Mengentext („1 Bund“), wenn keine Zahl angegeben ist. */
  protected readonly editQuantity = signal('');
  protected readonly editNotes = signal('');
  protected readonly editSection = signal<SectionKey>('sonstiges');
  protected readonly editError = signal<string | null>(null);
  protected readonly editSaving = signal(false);

  // ---------- Liste anlegen / bearbeiten ----------
  protected readonly listFormOpen = signal(false);
  protected readonly listEditingId = signal<Id | null>(null);
  protected readonly listName = signal('');
  protected readonly listDescription = signal('');
  protected readonly listIconValue = signal<ShoppingListIcon>('wagen');
  protected readonly listError = signal<string | null>(null);
  protected readonly listSaving = signal(false);

  // ---------- Einkauf abschließen ----------
  protected readonly completeOpen = signal(false);

  constructor() {
    this.masterData?.load();
    onCaptured(['household'], () => this.load());
    this.refreshPending();
    this.load();
    effect(() => {
      if (this.newRequest() > 0) untracked(() => this.openNewList());
    });
    // Übersicht → „Einkaufsmodus starten“: vor der ersten Antwort gesetzt, lädt fetch() gleich die richtige Liste
    effect(() => {
      const id = this.startList();
      const shopping = this.startShopping();
      untracked(() => {
        if (id !== null && String(id) !== String(this.currentId())) {
          this.currentId.set(id);
          if (this.data()) this.loadList(id);
        }
        if (shopping && !this.shoppingMode()) this.toggleMode();
      });
    });
    // Schnellerfassung von der Startseite (?neu=artikel): Fokus ins Feld „Artikel hinzufügen“, sobald die Liste da ist.
    const route = inject(ActivatedRoute);
    const router = inject(Router);
    const injector = this.injector;
    const quickAdd = inject(QuickAdd);
    // „+“ steht auf jeder Seite (D42), deshalb auch, während die Liste schon offen ist.
    const newItem = signal(false);
    route.queryParamMap.pipe(takeUntilDestroyed()).subscribe((q) => {
      if (q.get('neu') !== 'artikel') return;
      newItem.set(true);
      const given = quickAdd.takeDraft();
      if (!given) return;
      this.newName.set([given.quantity, given.title].filter(Boolean).join(' '));
      if (given.list && given.list !== String(this.currentId())) {
        this.currentId.set(given.list); // vor der ersten Antwort gesetzt, lädt fetch() gleich die richtige Liste
        if (this.data()) this.loadList(given.list);
      }
    });
    effect(() => {
      if (!newItem() || !this.data()) return;
      untracked(() => {
        newItem.set(false);
        void router.navigate([], { relativeTo: route, queryParams: { neu: null }, queryParamsHandling: 'merge', replaceUrl: true });
        afterNextRender(() => document.getElementById('new-item-name')?.focus(), { injector });
      });
    });
    // Die Listen teilen sich mehrere Personen: kommt man in den Tab zurück
    // (Handy aus der Tasche), zeigt er, was andere inzwischen eingetragen
    // oder abgehakt haben. Echtzeit-Sync folgt später (siehe Konzept).
    const onVisible = () => {
      if (document.visibilityState === 'visible' && !this.completeOpen() && !this.editing() && !this.listFormOpen() && !this.templatesOpen()) this.load();
    };
    document.addEventListener('visibilitychange', onVisible);
    // Wieder Netz: Gemerktes übertragen und aktuellen Stand holen
    const onOnline = () => this.load();
    window.addEventListener('online', onOnline);
    inject(DestroyRef).onDestroy(() => {
      this.navigation.focused.set(false);
      window.removeEventListener('online', onOnline);
      document.removeEventListener('visibilitychange', onVisible);
      this.settleTimers.forEach((timer) => clearTimeout(timer));
      clearTimeout(this.undoTimer);
    });
  }

  protected load(): void {
    this.syncPending(() => this.fetch());
  }

  private fetch(): void {
    if (this.archived() === null) this.loadArchived();
    this.provider.getShoppingLists().subscribe({
      next: (lists) => {
        this.lists.set(lists);
        const current = lists.find((l) => String(l.id) === String(this.currentId())) ?? lists[0];
        this.loadList(current?.id ?? null);
      },
      error: (e: unknown) => {
        if (!(isNetworkError(e) && this.showOffline(this.currentId()))) this.loadError.set(true);
      },
    });
  }

  private loadList(id: Id | null): void {
    this.provider.getShopping(id).subscribe({
      next: (data) => {
        this.currentId.set(data.list.id);
        this.data.set(data);
        this.loadError.set(false);
        this.offlineSince.set(null);
      },
      error: (e: unknown) => {
        if (!(isNetworkError(e) && this.showOffline(id))) this.loadError.set(true);
      },
    });
  }

  protected selectList(list: ShoppingListDto): void {
    if (list.id === this.currentId()) return;
    this.actionError.set(null);
    this.collapsed.set(new Set());
    this.currentId.set(list.id);
    this.loadList(list.id);
  }

  protected setView(view: 'liste' | 'kacheln'): void {
    this.view.set(view);
    try {
      localStorage.setItem(VIEW_STORAGE_KEY, view);
    } catch {
      /* privater Modus: gilt dann nur bis zum Neuladen */
    }
  }

  protected toggleMode(): void {
    const next = !this.shoppingMode();
    this.shoppingMode.set(next);
    // Der angetippte Knopf verschwindet mit der alten Ansicht: Fokus auf die neue Überschrift
    if (this.navigation.enabled()) {
      afterNextRender(() => document.getElementById(next ? 'mode-heading' : 'shopping-heading')?.focus(), { injector: this.injector });
    }
    try {
      localStorage.setItem(MODE_STORAGE_KEY, next ? '1' : '0');
    } catch {
      // Ohne Speicher gilt die Auswahl nur bis zum Neuladen — kein Problem.
    }
  }

  protected toggleGroup(key: SectionKey): void {
    this.collapsed.update((set) => {
      const next = new Set(set);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  protected onListMenu(key: string): void {
    if (key === 'mode') this.toggleMode();
    else if (key === 'edit') this.openEditList();
    else if (key === 'complete') this.openComplete();
    else if (key === 'templates') this.templatesOpen.set(true);
    else if (key === 'history') this.historyOpen.set(true);
    else if (key === 'duplicate') {
      const list = this.lists().find((l) => l.id === this.currentId());
      if (list) this.duplicate(list);
    } else if (key === 'archive') {
      const list = this.lists().find((l) => l.id === this.currentId());
      if (list) this.archive(list, true);
    }
  }

  protected onListCardMenu(list: ShoppingListDto, key: string): void {
    if (key === 'archive') this.archive(list, true);
    else if (key === 'duplicate') this.duplicate(list);
    else this.openEditList(list);
  }

  /** Kopie mit den offenen Einträgen (abgehakte und Historie bleiben bei der alten Liste). */
  protected duplicate(list: ShoppingListDto): void {
    this.actionError.set(null);
    this.provider.duplicateShoppingList(list.id).subscribe({
      next: (copy) => {
        this.currentId.set(copy.id);
        this.load();
        this.saved.emit(`Liste „${copy.name}“ angelegt.`);
      },
      error: (e: unknown) => this.actionError.set(this.apiMessage(e) ?? 'Duplizieren hat nicht geklappt.'),
    });
  }

  private apiMessage(e: unknown): string | null {
    const body = (e as { status?: number; error?: unknown })?.error;
    if ((e as { status?: number })?.status !== 400 || !body || typeof body !== 'object') return null;
    const first = Object.values(body as Record<string, unknown>).flat()[0];
    return typeof first === 'string' ? first : null;
  }

  protected toggleArchive(): void {
    const next = !this.archiveOpen();
    this.archiveOpen.set(next);
    if (next) this.loadArchived();
  }

  private loadArchived(): void {
    this.provider.getShoppingLists(true).subscribe({
      next: (lists) => this.archived.set(lists),
      error: () => this.actionError.set('Das Archiv konnte nicht geladen werden.'),
    });
  }

  /** Archivieren oder wiederherstellen. Die letzte aktive Liste bleibt immer aktiv. */
  protected archive(list: ShoppingListDto, archived: boolean): void {
    if (this.archiving()) return;
    if (archived && this.lists().length <= 1) {
      this.actionError.set('Die letzte aktive Einkaufsliste kann nicht archiviert werden.');
      return;
    }
    this.archiving.set(true);
    this.actionError.set(null);
    this.provider.updateShoppingList(list.id, { archived }).subscribe({
      next: () => {
        this.archiving.set(false);
        if (archived && this.currentId() === list.id) this.currentId.set(null);
        if (!archived) this.currentId.set(list.id);
        this.load();
        if (this.archiveOpen() || archived) this.loadArchived();
        this.saved.emit(archived ? `Liste „${list.name}“ archiviert.` : `Liste „${list.name}“ wiederhergestellt.`);
      },
      error: () => {
        this.archiving.set(false);
        this.actionError.set(archived ? 'Archivieren hat nicht geklappt.' : 'Wiederherstellen hat nicht geklappt.');
      },
    });
  }

  protected onGroupMenu(key: string, items: ShoppingItemDto[]): void {
    const target = key === 'check';
    for (const item of items.filter((i) => i.is_checked !== target)) this.toggle(item);
  }

  protected onItemMenu(item: ShoppingItemDto, key: string): void {
    if (key === 'edit') this.openEdit(item);
    else if (key === 'delete') this.removeItem(item);
  }

  protected inviteMember(): void {
    this.invite.open();
  }

  // ---------- Einträge ----------

  /** Auch per Enter direkt im Feld: der Knopf ist bei leerem Feld gesperrt, und nach schnellem Einfügen kann er beim
   * Drücken von Enter noch gesperrt sein — dann würde der Browser das Formular nicht abschicken.
   * Schnelleingabe mit Menge: „2 l Milch“ oder „Milch 2 l“ (shared/shopping-rules.ts splitQuickEntry). */
  protected submitNew(event: Event, inputId = 'new-item-name'): void {
    event.preventDefault();
    const input = (event.target as HTMLElement).closest('form')?.querySelector<HTMLInputElement>(`#${inputId}`);
    const raw = (input?.value ?? this.newName()).trim();
    if (!raw || this.adding()) return;
    const { name, quantity } = splitQuickEntry(raw, this.units());
    this.add({ name, quantity, section: inputId === 'new-item-name' ? this.newSection() || null : null }, () => {
      this.newName.set('');
      // Ausdrücklich leeren: hat Angular den getippten Wert nie gerendert, wäre „leer → leer“ keine Änderung.
      if (input) {
        input.value = '';
        input.focus();
      }
    });
  }

  protected addSuggestion(suggestion: ItemSuggestionDto): void {
    this.add({ name: suggestion.name, section: suggestion.section });
  }

  protected addInsight(entry: PurchaseInsightDto): void {
    this.add({ name: entry.name, section: entry.section });
  }

  private add(input: { name: string; quantity?: string; section: SectionKey | null }, done?: () => void): void {
    const listId = this.currentId();
    const clientId = newClientId();
    const request: NewItemInput = { name: input.name, quantity: input.quantity ?? '', section: input.section, shopping_list: listId, client_id: clientId };
    this.actionError.set(null);
    if (this.offlineSince()) {
      this.addOffline(request);
      done?.();
      return;
    }
    this.adding.set(true);
    this.provider.createItem(request).subscribe({
      next: (created) => {
        this.adding.set(false);
        this.mergeCreated(created);
        done?.();
      },
      error: (e: unknown) => {
        this.adding.set(false);
        // Netz weg: wie offline anlegen – dieselbe Geräte-ID verhindert, dass der Eintrag doppelt entsteht
        if (isNetworkError(e) && this.owner() && this.goOffline()) {
          this.addOffline(request);
          done?.();
          return;
        }
        this.actionError.set(this.apiMessage(e) ?? `„${input.name}“ konnte nicht hinzugefügt werden. Bitte noch einmal versuchen.`);
      },
    });
  }

  private mergeCreated(created: ShoppingItemDto): void {
    this.data.update((data) => {
      if (!data) return data;
      const exists = data.items.some((i) => i.id === created.id);
      return {
        ...data,
        items: exists ? data.items.map((i) => (i.id === created.id ? created : i)) : [...data.items, created],
        suggestions: data.suggestions.filter((s) => s.name.toLowerCase() !== created.name.toLowerCase()),
      };
    });
    this.touchCurrent();
  }

  /** Auf den Offline-Stand wechseln (nach einem Netzfehler). false = kein gespeicherter Stand dieser Person. */
  private goOffline(): boolean {
    const owner = this.owner();
    const snap = owner ? this.offlineStore.snapshot(owner) : null;
    if (!snap) return false;
    if (!this.offlineSince()) this.offlineSince.set(snap.savedAt);
    return true;
  }

  private addOffline(request: NewItemInput): void {
    const owner = this.owner();
    const data = this.data();
    if (!owner || !data) return;
    const local = this.offlineStore.queueAdd(owner, data.list.id, request, offlineDraft(request, data, this.units()));
    this.data.update((d) => (d ? { ...d, items: [...d.items, local] } : d));
    this.refreshPending();
  }

  protected toggle(item: ShoppingItemDto): void {
    const checked = !item.is_checked;
    if (this.shoppingMode()) this.setSettling(item.id, checked);
    this.patchLocal(item.id, { is_checked: checked });
    this.actionError.set(null);
    if (this.shoppingMode()) this.offerUndo(checked ? item : null);
    // Offline: lokal abhaken und merken – übertragen wird beim nächsten Netz (syncPending)
    if (this.offlineSince() && this.owner()) {
      this.offlineStore.queueUpdate(this.owner()!, item, { is_checked: checked });
      this.refreshPending();
      return;
    }
    this.provider.updateItem(item.id, { is_checked: checked }).subscribe({
      next: (updated) => {
        this.patchLocal(item.id, updated);
        this.touchCurrent();
      },
      error: (e: unknown) => {
        if (isNetworkError(e) && this.owner() && this.goOffline()) {
          this.offlineStore.queueUpdate(this.owner()!, item, { is_checked: checked });
          this.refreshPending();
          return;
        }
        this.setSettling(item.id, false);
        this.patchLocal(item.id, { is_checked: item.is_checked });
        this.actionError.set(`„${item.name}“ konnte nicht gespeichert werden. Bitte noch einmal versuchen.`);
      },
    });
  }

  /** Einkaufsmodus: nach dem Abhaken einige Sekunden „Rückgängig“ direkt über der Daumenleiste. */
  private offerUndo(item: ShoppingItemDto | null): void {
    clearTimeout(this.undoTimer);
    this.lastChecked.set(item);
    if (item) this.undoTimer = setTimeout(() => this.lastChecked.set(null), UNDO_HINT_MS);
  }

  protected undoLast(): void {
    const item = this.lastChecked();
    if (!item) return;
    const current = this.items().find((i) => i.id === item.id);
    this.offerUndo(null);
    if (current?.is_checked) this.toggle(current);
  }

  private setSettling(id: ShoppingItemDto['id'], on: boolean): void {
    clearTimeout(this.settleTimers.get(id));
    this.settleTimers.delete(id);
    const next = new Set(this.settling());
    if (on) {
      next.add(id);
      this.settleTimers.set(
        id,
        setTimeout(() => this.setSettling(id, false), SETTLE_MS),
      );
    } else {
      next.delete(id);
    }
    this.settling.set(next);
  }

  private patchLocal(id: ShoppingItemDto['id'], patch: Partial<ShoppingItemDto>): void {
    this.data.update((data) =>
      data ? { ...data, items: data.items.map((i) => (i.id === id ? { ...i, ...patch } : i)) } : data,
    );
  }

  /** „Zuletzt bearbeitet“ sofort vorrücken — das Backend tut dasselbe (services.touch_list). */
  private touchCurrent(): void {
    const now = new Date().toISOString();
    this.data.update((data) => (data ? { ...data, list: { ...data.list, updated_at: now } } : data));
  }

  protected itemLabel(item: ShoppingItemDto): string {
    return item.quantity ? `${item.name}, ${item.quantity}` : item.name;
  }

  private removeItem(item: ShoppingItemDto): void {
    this.actionError.set(null);
    if (this.removeOffline(item)) return;
    this.provider.deleteItem(item.id).subscribe({
      next: () => {
        this.data.update((data) => (data ? { ...data, items: data.items.filter((i) => i.id !== item.id) } : data));
        this.touchCurrent();
        this.saved.emit(`„${item.name}“ entfernt.`);
      },
      error: (e: unknown) => {
        if (isNetworkError(e) && this.goOffline() && this.removeOffline(item)) return;
        this.actionError.set(`„${item.name}“ konnte nicht entfernt werden.`);
      },
    });
  }

  /** Ohne Netz entfernen: lokal sofort, übertragen beim nächsten Netz. */
  private removeOffline(item: ShoppingItemDto): boolean {
    const owner = this.owner();
    if (!owner || (!this.offlineSince() && !isTempId(item.id))) return false;
    this.offlineStore.queueDelete(owner, item);
    this.data.update((data) => (data ? { ...data, items: data.items.filter((i) => i.id !== item.id) } : data));
    this.refreshPending();
    this.saved.emit(`„${item.name}“ entfernt.`);
    return true;
  }

  // ---------- Eintrag bearbeiten ----------

  protected setEditSection(value: string): void {
    this.editSection.set(value as SectionKey);
  }

  protected openEdit(item: ShoppingItemDto): void {
    this.editing.set(item);
    this.editName.set(item.name);
    // Zahl + Einheit, wenn erkannt; sonst bleibt der freie Text („1 Bund“)
    this.editAmount.set(item.amount ? String(Number(item.amount)).replace('.', ',') : '');
    this.editUnit.set(item.amount ? item.unit : '');
    this.editQuantity.set(item.amount ? '' : item.quantity);
    this.editNotes.set(item.notes ?? '');
    this.editSection.set(item.section);
    this.editError.set(null);
  }

  protected closeEdit(): void {
    this.editing.set(null);
  }

  protected saveEdit(): void {
    const item = this.editing();
    if (!item || this.editSaving()) return;
    const name = this.editName().trim();
    if (!name) {
      this.editError.set('Bitte einen Namen eingeben.');
      return;
    }
    const amount = this.editAmount().trim();
    const quantity = normalizeQuantity(amount || null, amount ? this.editUnit() : '', amount ? '' : this.editQuantity(), this.units());
    if (!quantity.ok) {
      this.editError.set(quantity.error);
      return;
    }
    const patch = amount
      ? { name, amount: quantity.value.amount, unit: quantity.value.unit, notes: this.editNotes().trim(), section: this.editSection() }
      : { name, amount: null, quantity: quantity.value.text, notes: this.editNotes().trim(), section: this.editSection() };
    this.editError.set(null);
    if (this.offlineSince() && this.owner()) {
      this.offlineStore.queueUpdate(this.owner()!, item, patch);
      this.patchLocal(item.id, { ...patch, quantity: quantity.value.text, amount: quantity.value.amount, unit: quantity.value.unit });
      this.refreshPending();
      this.closeEdit();
      return;
    }
    this.editSaving.set(true);
    this.provider.updateItem(item.id, patch).subscribe({
      next: (updated) => {
        this.editSaving.set(false);
        this.patchLocal(item.id, updated);
        this.touchCurrent();
        this.closeEdit();
      },
      error: (e: unknown) => {
        this.editSaving.set(false);
        this.editError.set(this.apiMessage(e) ?? 'Speichern hat nicht geklappt. Bitte noch einmal versuchen.');
      },
    });
  }

  protected deleteEditing(): void {
    const item = this.editing();
    if (!item || this.editSaving()) return;
    if (this.removeOffline(item)) {
      this.closeEdit();
      return;
    }
    this.editSaving.set(true);
    this.provider.deleteItem(item.id).subscribe({
      next: () => {
        this.editSaving.set(false);
        this.data.update((data) => (data ? { ...data, items: data.items.filter((i) => i.id !== item.id) } : data));
        this.touchCurrent();
        this.closeEdit();
        this.saved.emit(`„${item.name}“ entfernt.`);
      },
      error: () => {
        this.editSaving.set(false);
        this.editError.set('Entfernen hat nicht geklappt. Bitte noch einmal versuchen.');
      },
    });
  }

  // ---------- Liste anlegen / bearbeiten ----------

  protected openNewList(): void {
    this.listEditingId.set(null);
    this.listName.set('');
    this.listDescription.set('');
    this.listIconValue.set('wagen');
    this.listError.set(null);
    this.listFormOpen.set(true);
  }

  protected openEditList(list: ShoppingListDto | null = this.data()?.list ?? null): void {
    if (!list) return;
    this.listEditingId.set(list.id);
    this.listName.set(list.name);
    this.listDescription.set(list.description);
    this.listIconValue.set(list.icon);
    this.listError.set(null);
    this.listFormOpen.set(true);
  }

  protected saveList(): void {
    if (this.listSaving()) return;
    const name = this.listName().trim();
    if (!name) {
      this.listError.set('Bitte einen Namen für die Liste eingeben.');
      return;
    }
    const input = { name, description: this.listDescription().trim(), icon: this.listIconValue() };
    const id = this.listEditingId();
    this.listSaving.set(true);
    this.listError.set(null);
    const request = id === null ? this.provider.createShoppingList(input, this.submission.for(input)) : this.provider.updateShoppingList(id, input);
    request.subscribe({
      next: (list) => {
        this.submission.reset();
        this.listSaving.set(false);
        this.listFormOpen.set(false);
        this.currentId.set(list.id);
        this.load();
        this.saved.emit(id === null ? `Liste „${name}“ angelegt.` : `Liste „${name}“ gespeichert.`);
      },
      error: () => {
        this.listSaving.set(false);
        this.listError.set('Speichern hat nicht geklappt. Bitte noch einmal versuchen.');
      },
    });
  }

  protected deleteList(): void {
    const id = this.listEditingId();
    if (id === null || this.listSaving()) return;
    if (this.lists().length <= 1) {
      this.listError.set('Die letzte Einkaufsliste kann nicht gelöscht werden.');
      return;
    }
    const name = this.listName();
    this.listSaving.set(true);
    this.provider.deleteShoppingList(id).subscribe({
      next: () => {
        this.listSaving.set(false);
        this.listFormOpen.set(false);
        this.currentId.set(null);
        this.load();
        this.saved.emit(`Liste „${name}“ gelöscht.`);
      },
      error: () => {
        this.listSaving.set(false);
        this.listError.set('Löschen hat nicht geklappt. Bitte noch einmal versuchen.');
      },
    });
  }

  // ---------- Einkauf abschließen (shopping-checkout.ts) ----------

  /** Nur mit Netz: der Abschluss bucht ggf. eine Ausgabe und muss sofort bestätigt sein (kein Nachholen). */
  protected openComplete(): void {
    if (this.offlineSince()) {
      this.actionError.set('Einkauf abschließen geht nur mit Netz. Deine Häkchen bleiben gespeichert – schließe ab, sobald du wieder online bist.');
      return;
    }
    if (!this.checkedItems().length) return;
    this.completeOpen.set(true);
  }

  protected closeComplete(): void {
    this.completeOpen.set(false);
  }

  protected onCompleted(result: CompleteShoppingResult): void {
    this.completeOpen.set(false);
    this.load();
    if (result.replayed) this.saved.emit('Dieser Einkauf war schon abgeschlossen – nichts wurde doppelt gespeichert.');
    else if (result.amount !== null) this.saved.emit(`Einkauf abgeschlossen · ${formatEuro(Number(result.amount))} in Finanzen gebucht.`);
    else this.saved.emit(`Einkauf abgeschlossen · ${result.item_count} Artikel in der Historie.`);
  }

  // ---------- Vorlagen ----------

  protected onTemplateApplied(event: { template: ShoppingTemplateDto; result: ApplyTemplateResult }): void {
    this.templatesOpen.set(false);
    this.load();
    const { added, skipped } = event.result;
    const text = added === 0 ? `Alles aus „${event.template.name}“ steht schon auf der Liste.` : `${added} ${added === 1 ? 'Artikel' : 'Artikel'} aus „${event.template.name}“ hinzugefügt`;
    this.saved.emit(added && skipped ? `${text} · ${skipped} standen schon drauf.` : added ? `${text}.` : text);
  }

  protected onTemplatesChanged(message: string): void {
    this.saved.emit(message);
  }
}
