import { isRecurring, repeatLabel } from '../shared/recurrence-logic';
import { Feedback } from '../../../shared/ui/save-feedback/save-feedback';
import { StateBlock } from '../../../shared/ui/data/state-block';
import { DoneToggle } from '../../../shared/ui/done-toggle/done-toggle';
import { ErrorNoticeDirective } from '../../../shared/ui/error-notice/error-notice';
import { Component, computed, inject, output, signal, viewChild } from '@angular/core';
import { RouterLink } from '@angular/router';
import { catchError, of } from 'rxjs';
import { AutoLinksApi, HouseholdAbsence } from '../../../shared/features/connections/auto-links-api.service';
import { HomeLinksApi, HomePreparation } from '../../../shared/features/connections/home-links-api.service';
import { LinkHints, connectionHints } from '../../../shared/features/connections/link-hints';
import { AppIcon } from '../../../shared/ui/icons/app-icon';
import { Id, MemberLoadDto, TaskDto } from '../data/household-api.service';
import { HAUSHALT_DATA_PROVIDER } from '../data/household-data-provider';
import { HomeDashboardApi } from '../data/dashboard-api.service';
import { DashboardPantryItem, HouseholdDashboardDto, ok } from '../data/dashboard.models';
import { InventoryItem } from '../data/inventory.models';
import { PantryApi } from '../data/pantry-api.service';
import { PantryProductDto, StockResult } from '../data/pantry.models';
import { HomeMasterDataStore } from '../data/masterdata.store';
import { relativeDay, todayIso } from '../shared/household-logic';
import { PRIORITY_LABEL, durationLabel, room } from '../shared/tasks-logic';
import { RoomState, fairness } from '../shared/home-logic';
import type { ZuhauseSection } from '../shared/home-logic';
import { formatDate, fromNow } from '../shared/contracts-logic';
import { SYSTEM_UNITS, ShoppingUnit } from '../shared/shopping-rules';
import { DEMO_MODE } from '../../../core/demo-context';
import { HouseholdPeople } from '../shared/household-people.service';
import { GuideService } from '../../../core/onboarding/guide.service';
import { GuideStep, StartGuide } from '../../../shared/features/start-guide/start-guide';
import { TaskForm, TaskFormChange } from '../shared/task-form';
import { InventoryItemForm } from '../shared/inventory-item-form';
import { PantryStockDialog, pantryErrorText } from '../shared/pantry-stock-dialog';
import { QuickItemSaved, QuickShoppingItem } from './quick-shopping-item';
import { AttentionRow, attentionRows, dashboardRooms, pantryLine, progressPercent } from './dashboard-logic';
import { FoldTasks } from './fold-tasks';
import { FoldShopping } from './fold-shopping';
import { NavigationV3 } from '../../../shared/features/navigation/navigation-v3';
import { onCaptured } from '../../../shared/features/navigation/quick-add';

/** Die fünf Unterseiten im Haushalt (Home Phase 03, docs/home/HOME_NAVIGATION_STRUCTURE.md). */
export type HaushaltTabKey = 'uebersicht' | 'aufgaben' | 'einkaufen' | 'vorraete' | 'inventar';
/** Was leerer Zustand und Schnellaktionen anlegen lassen. */
export type HaushaltCreate = 'aufgabe' | 'einkauf' | 'geraet' | 'vertrag' | 'vorrat';

/**
 * Haushalt › Übersicht als handlungsorientiertes Dashboard (Home Phase 09, docs/home/HOME_DASHBOARD.md): beantwortet
 * „Was muss ich heute erledigen? Was sollte ich bald einkaufen? Was sollte ich bald verbrauchen? Welcher Gegenstand
 * braucht Aufmerksamkeit?“. Kopfkarte mit Tagesfortschritt, Schnellaktionen, dann Heute, Räume, anstehende Routinen,
 * Einkaufslisten, Vorräte, Inventar & Wartung, Reisevorbereitung, Unterwegs und Verträge.
 *
 * Ein Aufruf (GET haushalt/dashboard/) statt fünf; jeder Abschnitt trägt seinen Status – fehlt einer, zeigt nur seine
 * Karte den Fehler. Reisevorbereitung und Unterwegs kommen aus der Connection Engine und laden getrennt (Zusatz, hält
 * nie auf). Nach jeder Aktion lädt die Übersicht neu; schlägt das Neuladen fehl, bleibt der alte Stand sichtbar, aber
 * ausdrücklich als „nicht aktuell“ markiert – nie als bestätigter aktueller Stand.
 */
@Component({
  selector: 'app-uebersicht-tab',
  standalone: true,
  imports: [StateBlock, DoneToggle, ErrorNoticeDirective, AppIcon, LinkHints, StartGuide, RouterLink, TaskForm, InventoryItemForm,
    PantryStockDialog, QuickShoppingItem, FoldTasks, FoldShopping],
  templateUrl: './today-tab.html',
  styleUrls: ['../shared/household-common.scss', './today-tab.scss', './today-hero.scss', './dashboard.scss', './today-v3.scss'],
})
export class UebersichtTab {
  private readonly api = inject(HomeDashboardApi);
  private readonly provider = inject(HAUSHALT_DATA_PROVIDER);
  private readonly homeLinks = inject(HomeLinksApi);
  private readonly pantryApi = inject(PantryApi);
  private readonly masterData = inject(HomeMasterDataStore, { optional: true });
  /** Kind-Konten sehen keine Verträge (Kosten) – dann auch keinen Zugang dorthin. */
  protected readonly people = inject(HouseholdPeople);
  // Startleitfaden (21.11.2026): Schritte aus echten Daten (GuideService), nie in der Demo
  protected readonly guide = inject(GuideService);
  protected readonly demoMode = inject(DEMO_MODE);
  protected readonly showGuide = computed(() => !this.demoMode && this.guide.shows('haushalt'));
  protected readonly guideSteps = computed<GuideStep[]>(() => {
    const h = this.guide.status()?.areas.haushalt;
    return [
      { key: 'aufgabe', title: 'Erste Aufgabe anlegen', hint: 'Was regelmäßig ansteht, z. B. Bad putzen. Auf Wunsch mit Wiederholung und wer dran ist.', done: !!h?.task },
      { key: 'einkauf', title: 'Einkauf planen', hint: 'Was jemand auf die Liste setzt, sehen alle im Haushalt sofort.', done: !!h?.shopping },
      { key: 'geraet', title: 'Gerät oder Vertrag ablegen', hint: 'Lumiknot erinnert dich vor Garantieende und Kündigungsfrist.', done: !!h?.folder, optional: true,
        alt: { label: 'Oder einen Vertrag hinzufügen', icon: 'finance' } },
    ];
  });
  readonly saved = output<Feedback>();
  readonly openTab = output<HaushaltTabKey>();
  readonly openZuhause = output<ZuhauseSection>();
  readonly create = output<HaushaltCreate>();
  /** Raum-Karte angetippt: Aufgaben dieses Raums zeigen (RoomInfo.key, tasks-logic.room). */
  readonly openRoom = output<string>();
  /** Einkaufsliste öffnen, auf Wunsch gleich im Einkaufsmodus. */
  readonly openShopping = output<{ listId: Id; shopping: boolean }>();
  /** Gegenstand im Inventar öffnen. */
  readonly openItem = output<Id>();

  protected readonly data = signal<HouseholdDashboardDto | null>(null);
  protected readonly loadError = signal(false);
  /** Neuladen nach einem gültigen Stand fehlgeschlagen: alter Stand bleibt, aber als „nicht aktuell“ markiert. */
  protected readonly stale = signal(false);
  protected readonly loading = signal(false);
  protected readonly actionError = signal<string | null>(null);
  protected readonly completing = signal<Id | null>(null);
  /** Gerade abgehakt: Haken und Durchstreichen sind kurz zu sehen, bevor die Zeile verschwindet. */
  protected readonly justDone = signal<Id | null>(null);
  protected readonly busyProduct = signal<Id | null>(null);
  private readonly autoLinks = inject(AutoLinksApi);
  protected readonly absences = signal<HouseholdAbsence[]>([]);
  protected readonly preparations = signal<HomePreparation[]>([]);

  protected readonly formatDate = formatDate;
  protected readonly fromNow = fromNow;
  protected readonly relativeDay = relativeDay;
  protected readonly priorityLabel = PRIORITY_LABEL;
  protected readonly durationLabel = durationLabel;
  protected readonly pantryLine = pantryLine;
  protected readonly roomLabel = (task: TaskDto) => room(task)?.label ?? '';

  // ---------- Abschnitte (null = nicht geladen, fehlgeschlagen oder ausgeblendet) ----------
  protected readonly tasks = computed(() => ok(this.data()?.tasks));
  protected readonly routines = computed(() => ok(this.data()?.routines));
  protected readonly shopping = computed(() => ok(this.data()?.shopping));
  protected readonly pantry = computed(() => ok(this.data()?.pantry));
  protected readonly inventory = computed(() => ok(this.data()?.inventory));
  protected readonly contracts = computed(() => ok(this.data()?.contracts));
  protected readonly failed = (key: 'tasks' | 'routines' | 'shopping' | 'pantry' | 'inventory' | 'contracts' | 'rooms') =>
    this.data()?.[key]?.status === 'error';
  protected readonly isChild = computed(() => this.data()?.is_child ?? this.people.isChild());

  protected readonly rooms = computed<RoomState[]>(() => dashboardRooms(ok(this.data()?.rooms)?.rooms ?? []).slice(0, 6));
  protected readonly fair = computed(() => fairness((this.tasks()?.members ?? []).map((m) => ({ ...m, points: 0 }))));
  protected readonly members = computed<MemberLoadDto[]>(() => (this.tasks()?.members ?? []).map((m) => ({ ...m, points: 0 })));
  protected readonly dueCount = computed(() => {
    const t = this.tasks();
    return t ? t.due_today + t.overdue : 0;
  });
  protected readonly progress = computed(() => progressPercent(this.tasks()?.progress));
  protected readonly minutes = computed(() => (this.tasks()?.minutes ? `ca. ${durationLabel(this.tasks()!.minutes)}` : ''));
  protected readonly links = connectionHints('HOUSEHOLD_TASK', () => this.tasks()?.due.map((t) => t.id) ?? []);
  protected readonly lastList = computed(() => {
    const s = this.shopping();
    return s?.lists.find((l) => l.id === s.last_used_id) ?? null;
  });
  protected readonly generatedAt = computed(() => {
    const at = this.data()?.generated_at;
    return at ? new Date(at).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' }) : '';
  });

  /** Noch gar nichts angelegt → Einstiege statt leerer Karten. Ein fehlgeschlagener Abschnitt gilt nie als leer. */
  protected readonly isEmpty = computed(() => {
    const d = this.data();
    if (!d) return false;
    if (!d.has_household) return true;
    const sections = [d.tasks, d.routines, d.shopping, d.pantry];
    if (sections.some((s) => s?.status === 'error')) return false;
    const t = this.tasks(), r = this.routines(), s = this.shopping(), p = this.pantry(), i = this.inventory(), c = this.contracts();
    return !t?.due.length && !t?.done_today && !r?.total && !(s?.open_items) && !(s?.list_count) && !p?.products
      && !i?.items && !c?.running && !this.rooms().length;
  });

  // ---------- Neue Navigation (V3): Klappkarte, „Im Blick“, „Mehr aus dem Haushalt“ ----------
  protected readonly navigationV3 = inject(NavigationV3).enabled;
  protected readonly moreOpen = signal(false);
  private readonly allAttention = computed(() =>
    attentionRows({ pantry: this.pantry()?.items ?? [], inventory: this.inventory(), contracts: this.contracts(), trips: this.preparations() }, this.today()));
  protected readonly attention = computed(() => this.allAttention().slice(0, 3));
  protected readonly attentionRest = computed(() => this.allAttention().length - this.attention().length);
  /** Fehlt ein Teil, sagt „Im Blick“ das, statt Ruhe vorzutäuschen. */
  protected readonly attentionFailed = computed(() => (['pantry', 'inventory', 'contracts'] as const).some((k) => this.failed(k)));
  protected openAttention(row: AttentionRow): void {
    if (row.kind === 'item') this.openItem.emit(row.entryId);
    else if (row.kind === 'contracts') this.openZuhause.emit('vertraege');
    else if (row.kind === 'pantry') this.openTab.emit('vorraete');
  }

  // ---------- Schnellaktionen in der Übersicht ----------
  private readonly taskForm = viewChild(TaskForm);
  protected readonly itemFormOpen = signal(false);
  protected readonly quickItemOpen = signal(false);
  protected readonly stockOpen = signal(false);
  protected readonly stockProduct = signal<PantryProductDto | null>(null);
  protected readonly stockKind = signal<'verbrauch' | 'entsorgung'>('verbrauch');
  protected readonly units = computed<readonly ShoppingUnit[]>(() => [
    ...SYSTEM_UNITS,
    ...(this.masterData?.units() ?? []).map((u) => ({ key: `u${u.id}`, name: u.name, symbol: u.symbol, dimension: u.dimension, factor: Number(u.factor) })),
  ]);
  protected readonly today = computed(() => this.data()?.today ?? todayIso());

  constructor() {
    this.masterData?.load();
    onCaptured(['household'], () => this.load());
    this.load();
  }

  /** Startanleitung: wie bisher in den passenden Reiter mit seinem Formular (die Liste, die Aufgaben …). */
  protected pick(key: string): void {
    this.create.emit(key as HaushaltCreate);
  }

  protected load(): void {
    if (!this.demoMode) this.guide.load(); // mit jedem Neuladen: frisch angelegte Einträge sofort abhaken
    // Zusatzangaben aus der Connection Engine: getrennt geladen, halten die Übersicht nie auf
    this.autoLinks.householdAbsences().pipe(catchError(() => of([] as HouseholdAbsence[]))).subscribe((rows) => this.absences.set(rows));
    this.homeLinks.preparations().pipe(catchError(() => of({ trips: [] as HomePreparation[] }))).subscribe((r) => this.preparations.set(r.trips));
    this.loading.set(true);
    this.api.dashboard().subscribe({
      next: (data) => {
        this.data.set(data);
        this.justDone.set(null);
        this.loadError.set(false);
        this.stale.set(false);
        this.loading.set(false);
      },
      error: () => {
        this.loading.set(false);
        // Ohne gültigen Stand: Fehlerfläche. Mit altem Stand: der bleibt, aber als nicht aktuell gekennzeichnet.
        if (this.data()) this.stale.set(true);
        else this.loadError.set(true);
      },
    });
  }

  /** Schnellaktion: Aufgabe, Einkaufsartikel und Gegenstand öffnen ihr Formular hier; Vorrat führt in den Vorrats-Dialog. */
  protected quick(what: HaushaltCreate): void {
    this.actionError.set(null);
    if (what === 'aufgabe') return this.taskForm()?.openNew();
    if (what === 'einkauf') return this.quickItemOpen.set(true);
    if (what === 'geraet' && !this.isChild()) return this.itemFormOpen.set(true);
    this.create.emit(what);
  }

  protected taskChanged(change: TaskFormChange): void {
    this.saved.emit(change.message);
    this.load();
  }

  protected itemSaved(item: InventoryItem): void {
    this.itemFormOpen.set(false);
    this.saved.emit(`„${item.name}“ angelegt.`);
    this.load();
  }

  protected quickItemSaved(result: QuickItemSaved): void {
    this.quickItemOpen.set(false);
    this.saved.emit(result.listName ? `„${result.name}“ steht auf „${result.listName}“.` : `„${result.name}“ steht auf der Einkaufsliste.`);
    this.load();
  }

  protected dueChip(task: TaskDto): string {
    if (task.is_overdue) return task.due_date ? relativeDay(task.due_date) : 'Überfällig';
    return task.due_time ? `Heute, ${task.due_time.slice(0, 5)} Uhr` : 'Heute';
  }

  protected repeatLabel(task: TaskDto): string {
    return isRecurring(task) ? repeatLabel(task) : '';
  }

  protected complete(task: TaskDto): void {
    if (this.completing() !== null) return;
    this.completing.set(task.id);
    this.actionError.set(null);
    this.provider.completeTask(task.id, task.due_date).subscribe({
      next: (updated) => {
        this.completing.set(null);
        // Erledigt-Moment: Haken und Durchstreichen kurz zeigen, dann neu laden (bei reduzierter Bewegung sofort)
        this.justDone.set(task.id);
        const calm = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
        setTimeout(() => this.load(), calm ? 0 : 520);
        if (updated.is_done) {
          this.saved.emit({ message: `„${task.title}“ erledigt.`, actionLabel: 'Rückgängig', action: () => this.undoComplete(updated) });
        } else {
          this.saved.emit(
            updated.due_date ? `„${task.title}“ erledigt · wieder fällig ${relativeDay(updated.due_date)}.` : `„${task.title}“ erledigt.`,
          );
        }
      },
      error: () => {
        this.completing.set(null);
        this.actionError.set(`„${task.title}“ konnte nicht abgehakt werden. Bitte noch einmal versuchen.`);
      },
    });
  }

  /** Ü1: abgehakte einmalige Aufgabe wieder öffnen (vorhandener Endpunkt „wieder-oeffnen“). */
  private undoComplete(task: TaskDto): void {
    this.provider.reopenTask(task.id).subscribe({
      next: () => {
        this.load();
        this.saved.emit(`„${task.title}“ ist wieder offen.`);
      },
      error: () => this.actionError.set(`„${task.title}“ konnte nicht wieder geöffnet werden.`),
    });
  }

  // ---------- Vorräte: auf die Liste, verbrauchen, entsorgen ----------
  protected canShop(item: DashboardPantryItem): boolean {
    return !item.on_list && item.states.some((s) => s === 'leer' || s === 'niedrig');
  }
  protected canConsume(item: DashboardPantryItem): boolean {
    return !item.states.includes('leer') && item.states.some((s) => s === 'bald' || s === 'mhd_ueberschritten');
  }
  protected canDispose(item: DashboardPantryItem): boolean {
    return !this.isChild() && !item.states.includes('leer') && item.states.includes('verbrauch_ueberschritten');
  }

  protected toList(item: DashboardPantryItem): void {
    const s = this.shopping();
    // Ohne Liste wählt der Server die Standardliste (legt „Wocheneinkauf“ an, wenn es noch keine gibt).
    const listId = s?.default_list_id ?? s?.last_used_id ?? null;
    if (this.busyProduct() !== null) return;
    this.busyProduct.set(item.id);
    this.actionError.set(null);
    this.homeLinks.addLowStock(listId, [item.id]).subscribe({
      next: (r) => {
        this.busyProduct.set(null);
        const result = r.results[0];
        const list = s?.lists.find((l) => l.id === listId)?.name ?? (listId === null ? 'Wocheneinkauf' : 'die Einkaufsliste');
        if (result?.status === 'added') this.saved.emit(`„${item.name}“ steht auf „${list}“.`);
        else if (result?.status === 'on_list') this.saved.emit(`„${item.name}“ stand schon auf einer Einkaufsliste.`);
        else this.actionError.set(`„${item.name}“ konnte nicht eingetragen werden.`);
        this.load();
      },
      error: () => {
        this.busyProduct.set(null);
        this.actionError.set(`„${item.name}“ konnte nicht auf die Einkaufsliste gesetzt werden. Bitte noch einmal versuchen.`);
      },
    });
  }

  /** Verbrauchen/Entsorgen im bestehenden Bestandsdialog (Vorschlag nach Haltbarkeit, Warnung beim Verbrauchsdatum). */
  protected take(item: DashboardPantryItem, kind: 'verbrauch' | 'entsorgung'): void {
    if (this.busyProduct() !== null) return;
    this.busyProduct.set(item.id);
    this.actionError.set(null);
    this.pantryApi.product(item.id).subscribe({
      next: (product) => {
        this.busyProduct.set(null);
        this.stockProduct.set(product);
        this.stockKind.set(kind);
        this.stockOpen.set(true);
      },
      error: (e: unknown) => {
        this.busyProduct.set(null);
        this.actionError.set(pantryErrorText(e));
      },
    });
  }

  protected stockDone(result: StockResult | PantryProductDto): void {
    this.stockOpen.set(false);
    if ('operation' in result) {
      const op = result.operation;
      this.saved.emit(`${op.product_name}: ${op.kind_label} ${op.net_text.replace(/^[+−]/, '')}.`);
    }
    this.load();
  }



  /** „12.–15. Dez.“ bzw. „30. Nov. – 2. Dez.“ */
  protected absenceRange(a: HouseholdAbsence): string {
    const d = (iso: string, opts: Intl.DateTimeFormatOptions) => new Date(`${iso}T12:00:00Z`).toLocaleDateString('de-DE', { ...opts, timeZone: 'UTC' });
    if (a.start_date === a.end_date) return d(a.start_date, { day: 'numeric', month: 'short' });
    if (a.start_date.slice(0, 7) === a.end_date.slice(0, 7)) return `${d(a.start_date, { day: 'numeric' })}–${d(a.end_date, { day: 'numeric', month: 'short' })}`;
    return `${d(a.start_date, { day: 'numeric', month: 'short' })} – ${d(a.end_date, { day: 'numeric', month: 'short' })}`;
  }
  protected absenceStatus(a: HouseholdAbsence): string {
    const today = this.today();
    if (a.away_now) return a.end_date === today ? 'Letzter Reisetag' : 'Gerade unterwegs';
    const days = Math.round((Date.parse(`${a.start_date}T12:00:00Z`) - Date.parse(`${today}T12:00:00Z`)) / 86_400_000);
    return days === 1 ? 'Ab morgen' : `In ${days} Tagen`;
  }
}
