import { StatusLabel } from '../../shared/ui/data/status-label';
import { ErrorNoticeDirective } from '../../shared/ui/error-notice/error-notice';
import { Component, DestroyRef, computed, effect, inject, signal, untracked } from '@angular/core';
import { ReactiveFormsModule } from '@angular/forms';
import { ActivatedRoute, NavigationEnd, Router, RouterLink } from '@angular/router';
import { Title } from '@angular/platform-browser';
import { brandTitle } from '../../core/brand/brand.config';
import { filter, forkJoin } from 'rxjs';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { AppShell } from '../../layout/app-shell';
import { AppIcon, IconName } from '../../shared/ui/icons/app-icon';
import { AppSelect, SelectOption } from '../../shared/ui/form/select';
import { MobileAction } from '../../shared/ui/mobile-action/mobile-action';
import { Segmented, SegmentOption } from '../../shared/ui/data/segmented';
import { Modal } from '../../shared/ui/modal/modal';
import { HomeCurrency } from '../../core/fx/home-currency';
import { DEMO_MODE } from '../../core/demo-context';
import { GuideService } from '../../core/onboarding/guide.service';
import { GuideStep, StartGuide } from '../../shared/features/start-guide/start-guide';
import { InvitationsService } from '../../core/invitations/invitations.service';
import {
  BudgetCategory,
  PackingCategory,
  PackingItem,
  ReisenApi,
  Trip,
  TripBooking,
  BookingKind,
  TravelDocument,
  ChecklistTemplate,
  TripBudgetCategory,
  TripEvent,
  TripExpense,
  TripParticipant,
  TripStatus,
  TripTask,
} from './data/travel-api.service';
import { moveUntimed } from './shared/planning-logic';
import { SmartSetup, SuggestionScope } from './shared/smart-setup';
import { dueFromDaysBefore } from './shared/checklist-template-logic';
import { OpenCost } from './shared/budget-logic';
import { ExpenseEditorRequest, TripExpenseEditor } from './budget/trip-expense-editor';
import { PackingEditorRequest, TripPackingEditor } from './packing/trip-packing-editor';
import { TaskEditorRequest, TripTaskEditor } from './planning/trip-task-editor';
import { EventEditorRequest, TripEventEditor } from './itinerary/trip-event-editor';
import { TripBudgetPlanEditor } from './budget/trip-budget-plan-editor';
import { TripCategoryPlanEditor } from './budget/trip-category-plan-editor';
import { ParticipantsEditor } from './shared/participants-editor';
import { TravelEditorialTheme } from './shared/travel-editorial-theme';
import { TripBookings } from './bookings/trip-bookings';
import { TravelPageHeader } from './shared/travel-page-header';
import { TripDocuments } from './documents/trip-documents';
import { DocumentEditor, DocumentEditorRequest } from './shared/document-editor/document-editor';
import { BookingEditor, BookingEditorRequest } from './shared/booking-editor/booking-editor';
import { TripEditor, TripEditorRequest, TripSaved } from './shared/trip-editor/trip-editor';
import { TripDuplicateEditor } from './list/trip-duplicate-editor';
import { TripDeleteDialog } from './list/trip-delete-dialog';
import { TripActionEvent, TripList } from './list/trip-list';
import { TripFilter } from './list/trip-list-logic';
import { TripDrafts } from './list/trip-drafts';
import { TravelHome } from './home/travel-home';
import { TripOfflineSync } from './shared/trip-offline-sync';
import { TripPacking } from './packing/trip-packing';
import { TripBudget } from './budget/trip-budget';
import { TripPlanning } from './planning/trip-planning';
import { TripOverview, TripTab } from './overview/trip-overview';
import { TripItinerary } from './itinerary/trip-itinerary';
import {
  STATUS_LABELS,
  STATUS_TONE, STATUS_LABEL_TONE,
  dateRange,
  localDay,
  longRange,
  shortRange,
  totalBudget,
  expenseValue,
} from './shared/travel-logic';

export { formatMoney, localDay } from './shared/travel-logic';
export type { SuggestionScope } from './shared/smart-setup';
export type { TripTab } from './overview/trip-overview';

/** Innerhalb einer Reise genau vier Reiter (docs/REISEN_V1.md). */
/** Reiter-Knöpfe einer Reise (Reisen V2 Stufe 1, 30.11.2026): Planung und Packliste sind unter „Vorbereitung“
 * zusammengefasst (docs/reisen/REISEN_PRODUCT_SPECIFICATION.md § 3.2); ihre Ansichten und Adressen bleiben. */
export type TripTabButton = 'uebersicht' | 'ablauf' | 'buchungen' | 'vorbereitung' | 'budget' | 'dokumente';
const TABS: { key: TripTabButton; label: string; icon: IconName }[] = [
  { key: 'uebersicht', label: 'Übersicht', icon: 'home' },
  { key: 'ablauf', label: 'Ablauf', icon: 'calendar' },
  { key: 'buchungen', label: 'Buchungen', icon: 'ticket' },
  { key: 'vorbereitung', label: 'Vorbereitung', icon: 'check-circle' },
  { key: 'budget', label: 'Budget', icon: 'coins' },
  { key: 'dokumente', label: 'Dokumente', icon: 'folder' },
];
const VIEWS: TripTab[] = ['uebersicht', 'ablauf', 'buchungen', 'planung', 'packliste', 'budget', 'dokumente'];
/** Ansicht → Reiter-Knopf */
export function tabButtonFor(view: TripTab): TripTabButton {
  return view === 'planung' || view === 'packliste' ? 'vorbereitung' : view;
}
/** Alte Links (vor V1) landen im passenden neuen Reiter. */
const LEGACY_TABS: Record<string, TripTab> = { packlisten: 'packliste', erinnerungen: 'planung', vorbereitung: 'planung' };

@Component({
  selector: 'app-reisen',
  standalone: true,
  imports: [StatusLabel, StartGuide, 
    ErrorNoticeDirective,
    AppShell,
    AppIcon,
    Modal,
    ReactiveFormsModule,
    AppSelect,
    TripList,
    TripDrafts,
    TravelHome,
    TripOverview,
    TripItinerary,
    TripPlanning,
    TripPacking,
    TripBudget,
    TripExpenseEditor,
    TripPackingEditor,
    TripTaskEditor,
    TripEventEditor,
    TripBudgetPlanEditor,
    TripCategoryPlanEditor,
    MobileAction,
    TravelEditorialTheme,
    Segmented,
    TripBookings,
    BookingEditor,
    TravelPageHeader,
    RouterLink,
    TripDocuments,
    DocumentEditor,
    TripEditor,
    TripDuplicateEditor,
    TripDeleteDialog,
  ],
  templateUrl: './travel.html',
  styleUrls: ['./travel.scss', './travel-late.scss', './trip-dialogs.scss'],
})
export class Reisen {
  private api = inject(ReisenApi);
  /** Heimatwährung (Einstellungen → Profil) — Ziel jeder Umrechnung, nie fest vorgegeben. */
  readonly homeCurrency = inject(HomeCurrency).code;
  private destroy = inject(DestroyRef);
  private route = inject(ActivatedRoute);
  private readonly offline = inject(TripOfflineSync);
  /** Reisen V2 Stufe 6: /reisen zeigt ohne ?trip= die Übersicht, /reisen/meine-reisen die Liste aller Reisen. */
  protected readonly listView = this.route.snapshot.data['view'] === 'list';
  private router = inject(Router);
  /** Basis für Breadcrumb und Untermenü: /reisen bzw. /demo/reisen */
  protected readonly travelBase = this.router.url.startsWith('/demo') ? '/demo/reisen' : '/reisen';
  private readonly title = inject(Title);
  /** Nach jedem Seitenwechsel setzt der Router den Routentitel; danach überschreibt eine geöffnete Reise ihn. */
  private readonly navigated = toSignal(this.router.events.pipe(filter((event) => event instanceof NavigationEnd)));
  protected readonly range = dateRange;
  protected readonly shortRange = shortRange;
  protected readonly longRange = longRange;

  readonly tabs = TABS;
  readonly tabButton = computed(() => tabButtonFor(this.tab()));
  readonly prepOptions: SegmentOption<TripTab>[] = [
    { value: 'planung', label: 'Aufgaben', icon: 'check-circle' },
    { value: 'packliste', label: 'Packliste', icon: 'luggage' },
  ];
  readonly statusLabels = STATUS_LABELS;
  readonly statusTone = STATUS_TONE;
  readonly labelTone = STATUS_LABEL_TONE;

  // ---------- Navigation: Meine Reisen ↔ eine Reise ----------
  /** Aus ?trip= — null zeigt „Meine Reisen“. */
  readonly selectedTripId = signal<number | null>(null);
  readonly tab = signal<TripTab>('uebersicht');

  readonly trips = signal<Trip[]>([]);
  readonly loading = signal(true);
  readonly error = signal('');
  readonly selectedTrip = computed(() => this.trips().find((t) => t.id === this.selectedTripId()) ?? null);
  /** ?trip= zeigt auf eine Reise, die es nicht (mehr) gibt oder die man nicht sehen darf — gleiche Meldung für beides. */
  readonly missingTrip = computed(() => !this.loading() && !this.error() && this.selectedTripId() !== null && !this.selectedTrip());
  /** Schreiben darf, wer die Reise angelegt hat oder als Besitzer/Bearbeiter mitreist. */
  readonly canEdit = computed(() => {
    const role = this.selectedTrip()?.my_role;
    return role === 'OWNER' || role === 'EDITOR';
  });
  readonly isOwner = computed(() => this.selectedTrip()?.my_role === 'OWNER');

  readonly participantRoleOptions: SelectOption[] = [
    { value: 'VIEWER', label: 'Betrachter' },
    { value: 'EDITOR', label: 'Bearbeiter' },
    { value: 'OWNER', label: 'Besitzer' },
  ];
  /** Einladen geht nur mit diesen beiden Rollen — Besitzer:in wird man nie per Einladung (core/invitations.py). */
  readonly inviteRoleOptions: SelectOption[] = [
    { value: 'VIEWER', label: 'Betrachter' },
    { value: 'EDITOR', label: 'Bearbeiter' },
  ];
  readonly participantRoleLabels: Record<TripParticipant['role'], string> = {
    OWNER: 'Besitzer',
    EDITOR: 'Bearbeiter',
    VIEWER: 'Betrachter',
  };

  // ---------- Reise anlegen/bearbeiten: Dialog in shared/trip-editor/ ----------
  /** null = geschlossen */
  readonly tripRequest = signal<TripEditorRequest | null>(null);

  // ---------- Inhalte der geöffneten Reise ----------
  readonly packing = signal<PackingItem[]>([]);
  readonly tasks = signal<TripTask[]>([]);
  readonly events = signal<TripEvent[]>([]);
  /** Buchungen der Reise (Reisen V2 Stufe 2) – sichtbare: für Mitreisende plus die eigenen „Nur ich“. */
  readonly bookings = signal<TripBooking[]>([]);
  readonly bookingRequest = signal<BookingEditorRequest | null>(null);
  /** Dokumente der Reise (Reisen V2 Stufe 4) – eigene und für Mitreisende geteilte. */
  readonly documents = signal<TravelDocument[]>([]);
  readonly documentRequest = signal<DocumentEditorRequest | null>(null);
  readonly expenses = signal<TripExpense[]>([]);
  readonly budgetCategories = signal<TripBudgetCategory[]>([]);
  readonly detailLoading = signal(false);
  readonly detailError = signal('');
  readonly actionError = signal('');
  readonly quickBusy = signal(false);

  readonly packingPackedCount = computed(() => this.packing().filter((i) => i.is_packed).length);
  readonly openTasks = computed(() => this.tasks().filter((t) => t.status === 'OPEN'));
  readonly budgetTotal = computed(() => totalBudget(this.selectedTrip(), this.budgetCategories()));
  // Bis 07.12.2026 roh `Number(e.amount)` – addierte Yen und Euro. Jetzt wie im Budget-Reiter: Wert in Reisewährung,
  // Erstattungen negativ, ohne Kurs nicht eingerechnet (docs/travel/TRAVEL_CURRENCY_RULES.md § 3).
  readonly budgetSpent = computed(() => {
    const currency = this.selectedTrip()?.currency ?? 'EUR';
    return this.expenses().reduce((sum, e) => sum + expenseValue(e, currency), 0);
  });

  // ---------- Packliste und Aufgaben: Dialoge in packing/trip-packing-editor.ts, planning/trip-task-editor.ts ----------
  /** null = geschlossen */
  readonly packingRequest = signal<PackingEditorRequest | null>(null);
  readonly taskRequest = signal<TaskEditorRequest | null>(null);

  // ---------- Tagesablauf: Dialog in itinerary/trip-event-editor.ts ----------
  readonly eventRequest = signal<EventEditorRequest | null>(null);

  // ---------- Ausgaben: Dialog in budget/trip-expense-editor.ts ----------
  /** null = geschlossen; neue Ausgabe (optional aus einer Buchung/einem Programmpunkt) oder eine bestehende. */
  readonly expenseRequest = signal<ExpenseEditorRequest | null>(null);


  // ---------- Budget festlegen / Kategorie planen: Dialoge in budget/trip-budget-plan-editor.ts und
  // budget/trip-category-plan-editor.ts ----------
  readonly planOpen = signal(false);
  /** null = geschlossen */
  readonly catRequest = signal<BudgetCategory | null>(null);

  constructor() {
    // Browsertitel einer geöffneten Reise: „Berlin Wochenende · Reisen | Lumiknot“ (Verlauf, Lesezeichen, Tabs).
    effect(() => {
      this.navigated();
      const trip = this.selectedTrip();
      if (trip) this.title.setTitle(brandTitle(`${trip.title} · Reisen${this.demoMode ? ' – Demo' : ''}`));
    });
    // Die Adresse ist die Quelle: ?trip= öffnet eine Reise, ?tab= den Reiter — so funktionieren Zurück-Taste und
    // Links aus Dashboard oder Verknüpfungen.
    this.route.queryParamMap.pipe(takeUntilDestroyed()).subscribe((params) => {
      // „Reise daraus planen“ aus Entdecken (Stufe 5): ?idee=<id> öffnet den Reise-Dialog vorbelegt – gespeichert wird erst dort
      const ideaId = Number(params.get('idee'));
      if (Number.isInteger(ideaId) && ideaId > 0) untracked(() => this.planFromIdea(ideaId));
      const id = Number(params.get('trip'));
      this.selectedTripId.set(Number.isInteger(id) && id > 0 ? id : null);
      const raw = params.get('tab') ?? '';
      const tab = (LEGACY_TABS[raw] ?? raw) as TripTab;
      this.tab.set(VIEWS.includes(tab) ? tab : 'uebersicht');
      this.actionError.set('');
      // Sechs Reiter: am Handy ist die Leiste wischbar – den aktiven Reiter sichtbar machen (ohne die Seite zu scrollen)
      setTimeout(() => document.getElementById(`reisen-tab-${this.tabButton()}`)?.scrollIntoView?.({ inline: 'nearest', block: 'nearest' }));
    });
    this.load();
    this.loadTemplates();
    // Geteilte Reisen ändern sich auch durch andere (Teilnehmer entfernt, Reise gelöscht): kommt man in den Tab
    // zurück, die Liste leise neu laden — eine nicht mehr zugängliche Reise zeigt dann „kein Zugriff“.
    const onVisible = () => {
      if (document.visibilityState === 'visible') this.refreshTrips();
    };
    document.addEventListener('visibilitychange', onVisible);
    this.destroy.onDestroy(() => document.removeEventListener('visibilitychange', onVisible));
    effect(() => {
      const trip = this.selectedTrip();
      const id = trip?.id ?? null;
      untracked(() => {
        if (id !== null) this.loadTripDetail(id);
        else this.clearDetail();
      });
    });
  }

  load(): void {
    this.loading.set(true);
    this.error.set('');
    this.api
      .trips()
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: (trips) => {
          this.trips.set(trips);
          this.loading.set(false);
          // Schnellerfassung von der Startseite (?neu=reise): das bestehende Formular öffnen, Adresse aufräumen.
          if (this.route.snapshot.queryParamMap.get('neu') === 'reise') {
            void this.router.navigate([], { relativeTo: this.route, queryParams: { neu: null }, queryParamsHandling: 'merge', replaceUrl: true });
            this.openTripEditor();
          }
        },
        error: () => {
          this.loading.set(false);
          this.error.set('Deine Reisen konnten nicht geladen werden. Bitte versuche es erneut.');
        },
      });
  }
  /** Zähler auf den Karten leise aktualisieren — ohne Ladezustand, damit nichts springt. */
  refreshTrips(): void {
    this.api
      .trips()
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({ next: (trips) => this.trips.set(trips), error: () => undefined });
  }
  private detailFor: number | null = null;
  private clearDetail(): void {
    this.detailFor = null;
    this.packing.set([]);
    this.tasks.set([]);
    this.expenses.set([]);
    this.budgetCategories.set([]);
    this.bookings.set([]);
    this.documents.set([]);
  }
  retryTripDetail(): void {
    const id = this.selectedTripId();
    if (id !== null) this.loadTripDetail(id, true);
  }
  private loadTripDetail(tripId: number, force = false): void {
    // Dieselbe Reise nach refreshTrips() nicht neu laden — die Listen sind schon aktuell.
    if (!force && this.detailFor === tripId) return;
    this.detailFor = tripId;
    this.detailLoading.set(true);
    this.detailError.set('');
    forkJoin({
      packing: this.api.packingItems(tripId),
      tasks: this.api.tasks(tripId),
      events: this.api.events(tripId),
      bookings: this.api.bookings(tripId),
      documents: this.api.documents(tripId),
      expenses: this.api.expenses(tripId),
      budgetCategories: this.api.budgetCategories(tripId),
    })
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: (r) => {
          if (this.detailFor !== tripId) return;
          this.packing.set(r.packing);
          this.tasks.set(r.tasks);
          this.events.set(r.events);
          this.bookings.set(r.bookings);
          this.documents.set(r.documents);
          this.expenses.set(r.expenses);
          this.budgetCategories.set(r.budgetCategories);
          this.detailLoading.set(false);
          // Stufe 7: liegt die Reise offline auf diesem Gerät, die Kopie gleich mit auffrischen
          const loaded = this.selectedTrip();
          if (loaded?.id === tripId) void this.offline.refreshFrom(loaded, r.events, r.bookings);
        },
        error: () => {
          this.detailLoading.set(false);
          this.detailError.set('Diese Reise konnte nicht geladen werden.');
        },
      });
  }

  /** Entwurf mit Zeitraum (E5): die neue Reise öffnen, Vorschläge für Packliste und Aufgaben wie bei einer neuen Reise */
  draftPlanned(trip: Trip): void {
    this.trips.update((list) => [...list.filter((t) => t.id !== trip.id), trip]);
    this.openTrip(trip.id);
    this.setup.open(trip);
  }

  openTrip(id: number, tab: TripTab = 'uebersicht'): void {
    void this.router.navigate([], { relativeTo: this.route, queryParams: { trip: id, tab: tab === 'uebersicht' ? null : tab } });
  }
  backToList(): void {
    if (this.listView) void this.router.navigate([], { relativeTo: this.route, queryParams: { trip: null, tab: null } });
    else void this.router.navigate([this.demoMode ? '/demo/reisen/meine-reisen' : '/reisen/meine-reisen']);
  }
  selectTab(target: TripTab | TripTabButton): void {
    // „Vorbereitung“ öffnet die Aufgaben, solange man nicht schon in Aufgaben oder Packliste ist.
    const tab: TripTab = target === 'vorbereitung' ? (tabButtonFor(this.tab()) === 'vorbereitung' ? this.tab() : 'planung') : target;
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { tab: tab === 'uebersicht' ? null : tab },
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
  }
  onTabKeydown(event: KeyboardEvent): void {
    if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return;
    const keys = TABS.map((t) => t.key);
    const index = keys.indexOf(this.tabButton());
    const next = keys[(index + (event.key === 'ArrowRight' ? 1 : keys.length - 1)) % keys.length];
    this.selectTab(next);
    setTimeout(() => document.getElementById(`reisen-tab-${next}`)?.focus());
  }

  // ---------- Reise anlegen/bearbeiten (Dialog in shared/trip-editor/) ----------
  /** „Reise daraus planen“ aus Entdecken (Stufe 5): Reise-Dialog vorbelegt öffnen – gespeichert wird erst dort. */
  private planFromIdea(ideaId: number): void {
    this.api
      .idea(ideaId)
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: (idea) => {
          void this.router.navigate([], { relativeTo: this.route, queryParams: { idee: null }, queryParamsHandling: 'merge', replaceUrl: true });
          const where = [idea.place, idea.country].filter((v) => v.trim()).join(', ') || idea.title;
          this.tripRequest.set({ ideaId: idea.id, prefill: { destination: where, title: idea.title, notes: [idea.note, idea.url].filter((v) => v.trim()).join('\n') } });
        },
        error: () => undefined,
      });
  }
  openTripEditor(trip?: Trip): void {
    this.tripRequest.set({ trip });
  }
  tripSaved({ trip, created }: TripSaved): void {
    this.tripRequest.set(null);
    if (created) {
      this.trips.update((list) => [...list, trip]);
      this.openTrip(trip.id);
      this.setup.open(trip);
    } else {
      this.trips.update((list) => list.map((t) => (t.id === trip.id ? { ...t, ...trip } : t)));
    }
    this.refreshTrips();
  }
  /** Titelbild im Dialog gespeichert */
  tripChanged(saved: Trip): void {
    this.trips.update((list) => list.map((t) => (t.id === saved.id ? { ...t, ...saved } : t)));
  }
  tripRemoved(id: number): void {
    this.tripRequest.set(null);
    this.trips.update((list) => list.filter((t) => t.id !== id));
    this.backToList();
  }
  /** Lebenszyklus-Aktion aus der Übersicht (Reise beenden, Abschluss zurücknehmen, wieder aufnehmen). Das Backend
   * prüft den Übergang (reisen/lifecycle.py); seine Meldung erscheint unverändert. */
  changeTripStatus(trip: Trip, status: TripStatus): void {
    this.actionError.set('');
    this.api
      .saveTrip({ status }, trip.id)
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: (saved) => this.trips.update((list) => list.map((t) => (t.id === saved.id ? { ...t, ...saved } : t))),
        error: (err: { error?: { status?: string[] | string } }) => {
          const msg = err?.error?.status;
          this.actionError.set((Array.isArray(msg) ? msg[0] : msg) || 'Der Status konnte nicht geändert werden. Bitte versuche es erneut.');
        },
      });
  }
  // ---------- Meine Reisen: Aktionen aus der Liste (docs/travel/TRAVEL_MY_TRIPS.md) ----------
  readonly listQuery = signal('');
  readonly listFilter = signal<TripFilter>('all');
  readonly draftCount = signal(0);
  readonly listNotice = signal('');
  readonly listError = signal('');
  tripAction({ trip, action }: TripActionEvent): void {
    this.listNotice.set('');
    this.listError.set('');
    if (action === 'edit') this.openTripEditor(trip);
    else if (action === 'duplicate') this.duplicateSource.set(trip);
    else if (action === 'delete') this.deleteCandidate.set(trip);
    else this.setArchived(trip, action === 'archive');
  }
  private setArchived(trip: Trip, archived: boolean, fromDetail = false): void {
    this.api.archiveTrip(trip.id, archived).pipe(takeUntilDestroyed(this.destroy)).subscribe({
      next: (saved) => {
        this.trips.update((list) => list.map((t) => (t.id === saved.id ? { ...t, ...saved } : t)));
        if (!fromDetail)
          this.listNotice.set(archived ? `„${trip.title}“ liegt jetzt im Archiv (Filter „Archiv“).` : `„${trip.title}“ ist wieder in Meine Reisen.`);
      },
      error: (err: { error?: { detail?: string } }) =>
        (fromDetail ? this.actionError : this.listError).set(err?.error?.detail || 'Das Archiv konnte nicht geändert werden. Bitte versuche es erneut.'),
    });
  }
  /** Rückblick in der Übersicht (docs/travel/TRAVEL_TRIP_DETAIL.md § 5): ins Archiv legen oder zurückholen. */
  archiveFromOverview(trip: Trip, archived: boolean): void {
    this.actionError.set('');
    this.setArchived(trip, archived, true);
  }

  // ---------- Löschen und Duplizieren: Dialoge in list/trip-delete-dialog.ts und list/trip-duplicate-editor.ts ----------
  /** null = geschlossen */
  readonly deleteCandidate = signal<Trip | null>(null);
  readonly duplicateSource = signal<Trip | null>(null);
  archiveInstead(trip: Trip): void {
    this.deleteCandidate.set(null);
    this.setArchived(trip, true);
  }
  tripDeleted(trip: Trip): void {
    this.deleteCandidate.set(null);
    this.trips.update((list) => list.filter((t) => t.id !== trip.id));
    this.listNotice.set(`„${trip.title}“ wurde gelöscht.`);
  }
  tripCopied(copy: Trip): void {
    this.duplicateSource.set(null);
    this.trips.update((list) => [...list, copy]);
    this.openTrip(copy.id);
  }

  // ---------- Teilnehmer — Zustand in shared/participants-editor.ts ----------
  private readonly invitations = inject(InvitationsService);
  private readonly demoMode = inject(DEMO_MODE);
  // Startleitfaden (21.11.2026): Schritte aus echten Daten (GuideService), nie in der Demo; neu geladen, sobald sich
  // die Zahl der Reisen ändert. Packliste/Budget öffnen die zuletzt beginnende sichtbare Reise (ID vom Backend).
  protected readonly guide = inject(GuideService);
  protected readonly showGuide = computed(() => !this.demoMode && this.guide.shows('reisen'));
  protected readonly guideSteps = computed<GuideStep[]>(() => {
    const r = this.guide.status()?.areas.reisen;
    return [
      { key: 'trip', title: 'Erste Reise anlegen', hint: 'Ziel und Zeitraum genügen – alles andere kannst du später ergänzen.', done: !!r?.trip },
      { key: 'packliste', title: 'Packliste beginnen', hint: 'Mit Vorschlägen je nach Reiseart; abhaken beim Packen.', done: !!r?.packing },
      { key: 'budget', title: 'Reisebudget festlegen', hint: 'Was die Reise kosten darf – Ausgaben unterwegs werden davon abgezogen.', done: !!r?.budget, optional: true },
    ];
  });
  private readonly guideOnTrips = effect(() => {
    // neu laden bei neuer Reise und beim Zurück zur Liste (Packliste/Budget wurden in der Reise angelegt)
    const state = [this.trips().length, this.selectedTripId() === null];
    if (!this.demoMode && state) untracked(() => this.guide.load());
  });
  guidePick(key: string): void {
    const id = this.guide.status()?.areas.reisen.trip_id;
    if (key === 'trip' || !id) this.openTripEditor();
    else this.openTrip(id, key === 'budget' ? 'budget' : 'packliste');
  }
  /** Nach „Annehmen“ in der Glocke sofort die Reiseliste neu laden — ohne Seiten-Reload. */
  private readonly reloadOnJoin = effect(() => {
    if (this.invitations.membershipVersion()) untracked(() => this.refreshTrips());
  });
  readonly people = new ParticipantsEditor({
    api: this.api,
    invitations: this.invitations,
    demoMode: this.demoMode,
    destroy: this.destroy,
    trips: this.trips,
    refresh: () => this.refreshTrips(),
    left: () => {
      this.backToList();
      this.load();
    },
  });
  openParticipantsEditor(): void {
    const trip = this.selectedTrip();
    if (trip) this.people.open(trip);
  }


  // ---------- Vorschläge (Smart Setup, regelbasiert und optional) — Zustand in shared/smart-setup.ts ----------
  readonly setup = new SmartSetup(this.api, this.destroy, (tripId) => {
    if (this.selectedTripId() === tripId) this.loadTripDetail(tripId, true);
    this.refreshTrips();
  });
  /** R2: andere Reisen mit Packliste, jüngste zuerst (höchstens fünf). */
  readonly copySources = computed(() =>
    this.trips()
      .filter((t) => t.id !== this.selectedTripId() && t.packing_total > 0)
      .sort((a, b) => b.start_date.localeCompare(a.start_date))
      .slice(0, 5)
      .map((t) => ({ id: t.id, label: `${t.title} · ${t.packing_total === 1 ? '1 Ding' : t.packing_total + ' Dinge'}` })),
  );
  openCopyPacking(sourceId: number): void {
    const trip = this.selectedTrip();
    const source = this.trips().find((t) => t.id === sourceId);
    if (!trip || !source) return;
    const existing = new Set(this.packing().map((i) => i.title.toLocaleLowerCase('de')));
    this.actionError.set('');
    this.api
      .packingItems(source.id)
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: (items) => {
          const packing = items
            .filter((i) => !existing.has(i.title.toLocaleLowerCase('de')))
            .map((i) => ({ title: i.title, quantity: i.quantity, category: i.category }));
          this.setup.openCopy(trip, source, packing);
        },
        error: () => this.actionError.set(`Die Packliste von „${source.title}“ konnte nicht geladen werden. Bitte versuche es erneut.`),
      });
  }
  // ---------- Eigene Vorlagen (Reisen V2 Stufe 4) ----------
  readonly templates = signal<ChecklistTemplate[]>([]);
  readonly templateNote = signal('');
  readonly packingTemplates = computed(() => this.templates().filter((t) => t.kind === 'PACKING').map((t) => ({ id: t.id, label: `${t.title} · ${t.items.length}` })));
  readonly taskTemplates = computed(() => this.templates().filter((t) => t.kind === 'TASKS').map((t) => ({ id: t.id, label: `${t.title} · ${t.items.length}` })));
  private loadTemplates(): void {
    this.api.templates().pipe(takeUntilDestroyed(this.destroy)).subscribe({ next: (t) => this.templates.set(t), error: () => this.templates.set([]) });
  }
  useTemplate(id: number): void {
    const trip = this.selectedTrip();
    const template = this.templates().find((t) => t.id === id);
    if (!trip || !template) return;
    const lower = (v: string) => v.toLocaleLowerCase('de');
    if (template.kind === 'PACKING') {
      const existing = new Set(this.packing().map((i) => lower(i.title)));
      const packing = template.items.filter((i) => !existing.has(lower(i.title)))
        .map((i) => ({ title: i.title, quantity: i.quantity ?? 1, category: i.category ?? 'SONSTIGES' }));
      this.setup.openTemplate(trip, template.title, 'packing', packing, []);
    } else {
      const existing = new Set(this.tasks().map((t) => lower(t.title)));
      const tasks = template.items.filter((i) => !existing.has(lower(i.title)))
        // Vorlage speichert „Tage vor Reisebeginn“ – hier wird daraus ein Datum dieser Reise (Kopie, keine Verknüpfung)
        .map((i) => ({ title: i.title, due_date: dueFromDaysBefore(trip.start_date, i.days_before) }));
      this.setup.openTemplate(trip, template.title, 'tasks', [], tasks);
    }
  }
  saveTemplate(kind: ChecklistTemplate['kind'], title: string): void {
    const tripId = this.selectedTripId();
    if (!tripId) return;
    this.templateNote.set('');
    this.api
      .saveTemplate({ kind, title, from_trip: tripId })
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: (saved) => {
          this.templates.update((list) => [...list, saved]);
          this.templateNote.set(`Vorlage „${saved.title}“ gespeichert (${saved.items.length} Einträge).`);
        },
        error: () => this.templateNote.set('Die Vorlage konnte nicht gespeichert werden.'),
      });
  }

  openSuggestionsForSelected(scope: SuggestionScope = 'all'): void {
    const trip = this.selectedTrip();
    if (!trip) return;
    const packed = new Set(this.packing().map((i) => i.title.toLocaleLowerCase('de')));
    const tasks = new Set(this.tasks().map((t) => t.title.toLocaleLowerCase('de')));
    this.setup.open(trip, (title) => packed.has(title.toLocaleLowerCase('de')), (title) => tasks.has(title.toLocaleLowerCase('de')), scope);
    this.setup.startReview();
  }

  // ---------- Packliste ----------
  quickAddPacking(entry: { title: string; category: PackingCategory }): void {
    const tripId = this.selectedTripId();
    if (!tripId || this.quickBusy()) return;
    this.quickBusy.set(true);
    this.actionError.set('');
    this.api
      .savePackingItem({ trip: tripId, title: entry.title, category: entry.category, quantity: 1, is_packed: false })
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: (saved) => {
          this.quickBusy.set(false);
          this.packing.update((items) => [...items, saved]);
          this.refreshTrips();
        },
        error: () => {
          this.quickBusy.set(false);
          this.actionError.set(`„${entry.title}“ konnte nicht hinzugefügt werden. Bitte versuche es erneut.`);
        },
      });
  }
  openPackingEditor(item?: PackingItem): void {
    this.packingRequest.set({ item });
  }
  packingSaved(saved: PackingItem): void {
    const exists = this.packing().some((i) => i.id === saved.id);
    this.packing.update((items) => (exists ? items.map((i) => (i.id === saved.id ? saved : i)) : [...items, saved]));
    this.packingRequest.set(null);
    this.refreshTrips();
  }
  packingRemoved(id: number): void {
    this.packing.update((items) => items.filter((i) => i.id !== id));
    this.packingRequest.set(null);
    this.refreshTrips();
  }
  togglePacking(item: PackingItem): void {
    const packed = !item.is_packed;
    this.packing.update((items) =>
      items.map((i) => (i.id === item.id ? { ...i, is_packed: packed, packed_at: packed ? new Date().toISOString() : null } : i)),
    );
    this.api
      .savePackingItem({ is_packed: packed }, item.id)
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: (saved) => {
          this.packing.update((items) => items.map((i) => (i.id === saved.id ? saved : i)));
          this.refreshTrips();
        },
        error: () => {
          this.packing.update((items) => items.map((i) => (i.id === item.id ? { ...i, is_packed: !packed } : i)));
          this.actionError.set(`„${item.title}“ konnte nicht gespeichert werden.`);
        },
      });
  }
  resetPacking(): void {
    const tripId = this.selectedTripId();
    if (!tripId) return;
    this.actionError.set('');
    this.api
      .resetPacking(tripId)
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: () => {
          this.packing.update((items) => items.map((i) => ({ ...i, is_packed: false, packed_at: null })));
          this.refreshTrips();
        },
        error: () => this.actionError.set('Die Packliste konnte nicht zurückgesetzt werden. Bitte versuche es erneut.'),
      });
  }

  // ---------- Aufgaben ----------
  quickAddTask(title: string): void {
    const tripId = this.selectedTripId();
    if (!tripId || this.quickBusy()) return;
    this.quickBusy.set(true);
    this.actionError.set('');
    this.api
      .saveTask({ trip: tripId, title, status: 'OPEN' })
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: (saved) => {
          this.quickBusy.set(false);
          this.tasks.update((items) => [...items, saved]);
          this.refreshTrips();
        },
        error: () => {
          this.quickBusy.set(false);
          this.actionError.set(`„${title}“ konnte nicht hinzugefügt werden. Bitte versuche es erneut.`);
        },
      });
  }
  openTaskEditor(item?: TripTask, title = ''): void {
    this.taskRequest.set({ task: item, title });
  }
  taskSaved(saved: TripTask): void {
    const exists = this.tasks().some((i) => i.id === saved.id);
    this.tasks.update((items) => (exists ? items.map((i) => (i.id === saved.id ? saved : i)) : [...items, saved]));
    this.taskRequest.set(null);
    this.refreshTrips();
  }
  taskRemoved(id: number): void {
    this.tasks.update((items) => items.filter((i) => i.id !== id));
    this.taskRequest.set(null);
    this.refreshTrips();
  }
  toggleTask(item: TripTask): void {
    const status = item.status === 'OPEN' ? 'DONE' : 'OPEN';
    this.tasks.update((items) => items.map((i) => (i.id === item.id ? { ...i, status } : i)));
    this.api
      .saveTask({ status }, item.id)
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: () => this.refreshTrips(),
        error: () => {
          this.tasks.update((items) => items.map((i) => (i.id === item.id ? { ...i, status: item.status } : i)));
          this.actionError.set(`„${item.title}“ konnte nicht gespeichert werden.`);
        },
      });
  }

  // ---------- Tagesablauf ----------
  /** Neuer Programmpunkt (optional an einem Tag) oder ein bestehender. */
  openEventEditor(item?: TripEvent, day = ''): void {
    this.eventRequest.set({ event: item, day });
  }
  eventSaved(saved: TripEvent): void {
    const exists = this.events().some((e) => e.id === saved.id);
    this.events.update((items) => (exists ? items.map((i) => (i.id === saved.id ? saved : i)) : [...items, saved]));
    this.eventRequest.set(null);
    this.refreshTrips();
  }
  eventRemoved(id: number): void {
    this.events.update((items) => items.filter((i) => i.id !== id));
    this.eventRequest.set(null);
    this.refreshTrips();
  }

  // ---------- Buchungen (Reisen V2 Stufe 2) ----------
  openBookingEditor(target: BookingKind | TripBooking): void {
    this.bookingRequest.set(typeof target === 'string' ? { kind: target } : { booking: target });
  }
  bookingSaved(saved: TripBooking): void {
    const exists = this.bookings().some((b) => b.id === saved.id);
    this.bookings.update((items) => (exists ? items.map((b) => (b.id === saved.id ? saved : b)) : [...items, saved]).sort((a, b) => a.starts_at.localeCompare(b.starts_at) || a.id - b.id));
    this.bookingRequest.set(null);
  }
  bookingRemoved(id: number): void {
    this.bookings.update((items) => items.filter((b) => b.id !== id));
    this.bookingRequest.set(null);
  }
  documentSaved(doc: TravelDocument): void {
    const tripId = this.selectedTripId();
    const exists = this.documents().some((d) => d.id === doc.id);
    this.documents.update((items) => {
      const next = exists ? items.map((d) => (d.id === doc.id ? doc : d)) : [...items, doc];
      return next.filter((d) => d.trip === tripId);
    });
    this.documentRequest.set(null);
  }
  documentRemoved(id: number): void {
    this.documents.update((items) => items.filter((d) => d.id !== id));
    this.documentRequest.set(null);
  }

  /** E4: bisherige Unterkunft in eine Buchung umwandeln (die Reise-Felder werden dabei geleert). */
  convertAccommodation(): void {
    const tripId = this.selectedTripId();
    if (!tripId) return;
    this.actionError.set('');
    this.api
      .convertAccommodation(tripId)
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: (booking) => {
          this.bookings.update((items) => [...items, booking].sort((a, b) => a.starts_at.localeCompare(b.starts_at) || a.id - b.id));
          this.refreshTrips();
        },
        error: () => this.actionError.set('Die Unterkunft konnte nicht umgewandelt werden. Bitte versuche es erneut.'),
      });
  }

  /** Ablauf: Eintrag ohne Uhrzeit nach oben/unten – nur geänderte Positionen speichern (je ein PATCH). */
  moveEvent({ id, direction }: { id: number; direction: -1 | 1 }): void {
    const target = this.events().find((e) => e.id === id);
    if (!target) return;
    const day = target.local?.start_date ?? localDay(new Date(target.starts_at));
    const sameDay = this.events().filter((e) => (e.local?.start_date ?? localDay(new Date(e.starts_at))) === day);
    const changes = moveUntimed(sameDay, id, direction);
    if (!changes.length) return;
    const before = this.events();
    this.events.update((items) => items.map((e) => ({ ...e, position: changes.find((c) => c.id === e.id)?.position ?? e.position })));
    this.actionError.set('');
    forkJoin(changes.map((c) => this.api.saveEvent({ position: c.position }, c.id)))
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        error: () => {
          this.events.set(before);
          this.actionError.set('Die Reihenfolge konnte nicht gespeichert werden. Bitte versuche es erneut.');
        },
      });
  }
  // ---------- Ausgaben ----------
  /** „Als Ausgabe übernehmen“ (Reisebudget): Dialog vorausgefüllt aus der Buchung bzw. dem Programmpunkt. */
  adoptCost(source: OpenCost): void {
    this.expenseRequest.set({ source });
  }
  openExpenseEditor(item?: TripExpense): void {
    this.expenseRequest.set(item ? { expense: item } : {});
  }
  expenseSaved(saved: TripExpense): void {
    const exists = this.expenses().some((e) => e.id === saved.id);
    this.expenses.update((items) => (exists ? items.map((e) => (e.id === saved.id ? saved : e)) : [...items, saved]));
    this.expenseRequest.set(null);
    this.refreshTrips();
  }
  expenseRemoved(id: number): void {
    this.expenses.update((items) => items.filter((e) => e.id !== id));
    this.expenseRequest.set(null);
    this.refreshTrips();
  }
  // ---------- Budget festlegen (Gesamtbudget, Währung, je Kategorie) ----------
  openPlanEditor(): void {
    if (this.selectedTrip()) this.planOpen.set(true);
  }
  planSaved(): void {
    this.planOpen.set(false);
    this.reloadBudget();
  }
  // ---------- Eine Kategorie planen (aus der Zeile „Nach Kategorien“) ----------
  openCategoryEditor(category: BudgetCategory): void {
    if (this.canEdit()) this.catRequest.set(category);
  }
  categorySaved(): void {
    this.catRequest.set(null);
    this.reloadBudget();
  }
  /** Nach einer Budgetänderung: Reise neu laden (Kategorien, Summen) und die Liste auffrischen. */
  reloadBudget(): void {
    const tripId = this.selectedTripId();
    if (tripId) this.loadTripDetail(tripId, true);
    this.refreshTrips();
  }
}
