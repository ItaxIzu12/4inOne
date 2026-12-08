import { StatusLabel } from '../../shared/ui/data/status-label';
import { AutoLinks } from '../../shared/features/connections/auto-links';
import { tripAbsence, tripCalendar, tripFinance, tripItinerary } from '../../shared/features/connections/auto-link-rules';
import { SubmissionKey } from '../../shared/utils/idempotency';
import { ErrorNoticeDirective } from '../../shared/ui/error-notice/error-notice';
import { Component, DestroyRef, computed, effect, inject, signal, untracked, viewChild } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, NavigationEnd, Router, RouterLink } from '@angular/router';
import { Title } from '@angular/platform-browser';
import { brandTitle } from '../../core/brand/brand.config';
import { Observable, catchError, filter, forkJoin, map, of, switchMap } from 'rxjs';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { AppShell } from '../../layout/app-shell';
import { AppIcon, IconName } from '../../shared/ui/icons/app-icon';
import { AppDatePicker } from '../../shared/ui/form/date-picker';
import { todayIso } from '../../shared/ui/form/date-utils';
import { Field } from '../../shared/ui/form/field';
import { AppSelect, SelectOption } from '../../shared/ui/form/select';
import { ModalForm } from '../../shared/ui/form/modal-form';
import { MobileAction } from '../../shared/ui/mobile-action/mobile-action';
import { Segmented, SegmentOption } from '../../shared/ui/data/segmented';
import { Modal } from '../../shared/ui/modal/modal';
import { ConnectionsSection } from '../../shared/features/connections/connections-section';
import { HomeCurrency } from '../../core/fx/home-currency';
import { FxService } from '../../core/fx/fx.service';
import { DEMO_MODE } from '../../core/demo-context';
import { GuideService } from '../../core/onboarding/guide.service';
import { GuideStep, StartGuide } from '../../shared/features/start-guide/start-guide';
import { InvitationsService } from '../../core/invitations/invitations.service';
import { currencyForDestination } from '../../shared/ui/currency/currencies';
import {
  BaggageType,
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
import { durationText, moveUntimed } from './shared/planning-logic';
import { guessClimate } from './shared/trip-suggestions';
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
import { timezoneOptions } from './shared/trip-time';
import { allowedStatuses } from './shared/trip-lifecycle';
import { TripBookings } from './bookings/trip-bookings';
import { TravelPageHeader } from './shared/travel-page-header';
import { TripDocuments } from './documents/trip-documents';
import { DocumentEditor, DocumentEditorRequest } from './shared/document-editor/document-editor';
import { BookingEditor, BookingEditorRequest } from './shared/booking-editor/booking-editor';
import { BAGGAGE_OPTIONS, CLIMATE_OPTIONS, TRANSPORT_TYPE_OPTIONS, TRAVEL_TYPE_OPTIONS } from './shared/trip-options';
import { TripActionEvent, TripList } from './list/trip-list';
import { TripCoverImage } from './shared/trip-cover-image';
import { TripFilter, canArchive } from './list/trip-list-logic';
import { MAX_PLACES } from './shared/trip-options';
import { TripDrafts } from './list/trip-drafts';
import { TravelHome } from './home/travel-home';
import { TripOfflineSync } from './shared/trip-offline-sync';
import { TripPacking } from './packing/trip-packing';
import { TripBudget } from './budget/trip-budget';
import { TripPlanning } from './planning/trip-planning';
import { TripOverview, TripTab } from './overview/trip-overview';
import { TripItinerary } from './itinerary/trip-itinerary';
import {
  TRANSPORT_LABELS,
  placeParts,
  transportIcon,
  STATUS_LABELS,
  STATUS_ORDER,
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
    Field,
    ModalForm,
    Modal,
    ReactiveFormsModule,
    AppSelect,
    AppDatePicker,
    AutoLinks,
    ConnectionsSection,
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
    TripCoverImage,
  ],
  templateUrl: './travel.html',
  styleUrls: ['./travel.scss', './travel-late.scss', './trip-dialogs.scss'],
})
export class Reisen {
  private api = inject(ReisenApi);
  /** E6: Richtkurs für die Vorschau „Reisebudget in Finanzen“ (Finanzen V1 rechnet in Euro) */
  private readonly fx = inject(FxService);
  /** Heimatwährung (Einstellungen → Profil) — Ziel jeder Umrechnung, nie fest vorgegeben. */
  readonly homeCurrency = inject(HomeCurrency).code;
  private destroy = inject(DestroyRef);
  private fb = inject(FormBuilder);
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

  /** Nur Status, die jetzt fachlich möglich sind (shared/trip-lifecycle.ts) – der aktuelle steht vorn. */
  readonly statusOptions = computed<SelectOption[]>(() => {
    const trip = this.trips().find((t) => t.id === this.editTripId()) ?? null;
    const allowed = allowedStatuses(trip, this.tripToday());
    return STATUS_ORDER.filter((s) => allowed.includes(s)).map((value) => ({ value, label: STATUS_LABELS[value] }));
  });
  // Optional und nur Grundlage für die Vorschläge (trip-suggestions.ts) — Listen in shared/trip-options.ts.
  readonly travelTypeOptions = TRAVEL_TYPE_OPTIONS;
  readonly transportTypeOptions = TRANSPORT_TYPE_OPTIONS;
  readonly climateOptions = CLIMATE_OPTIONS;
  /** Gepäck: kombinierbar als Chips — nichts gewählt = keine Angabe. */
  readonly baggageOptions = BAGGAGE_OPTIONS;
  /** Alle Währungen mit EZB-Referenzkurs, als „JPY – Japanischer Yen“. */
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

  // ---------- Reise anlegen/bearbeiten ----------
  readonly tripEditor = signal(false);
  readonly editTripId = signal<number | undefined>(undefined);
  readonly tripSaving = signal(false);
  readonly tripFormError = signal('');
  readonly tripMoreOpen = signal(false);
  /** Reisen, die sich mit dem eingegebenen Zeitraum überschneiden. Nicht leer: die Warnung ersetzt das Formular,
   * bis „Daten prüfen“ oder „Trotzdem speichern“ gewählt wird. Blockiert nie von selbst. */
  readonly tripOverlaps = signal<Trip[]>([]);
  readonly tripForm = this.fb.nonNullable.group({
    title: ['', [Validators.required, Validators.maxLength(120)]],
    destination: ['', [Validators.required, Validators.maxLength(160)]],
    departure: ['', Validators.maxLength(120)],
    start_date: ['', Validators.required],
    end_date: ['', Validators.required],
    status: ['PLANNED'],
    travel_type: [''],
    transport_type: [''],
    baggage: [[] as BaggageType[]],
    climate: [''],
    accommodation: ['', Validators.maxLength(160)],
    accommodation_area: ['', Validators.maxLength(120)],
    transport_note: ['', Validators.maxLength(160)],
    free_cancellation_until: [''],
    timezone: [''],
    notes: ['', Validators.maxLength(5000)],
    places: [[] as string[]],
  });
  /** Zeitzone am Ziel (Reisen V2 Stufe 2) – Standard für Programmpunkte und Buchungen dieser Reise. */
  readonly timezoneOptions = timezoneOptions();
  readonly tripTouched = signal(false);
  /** Wetter am Ziel ist vorbelegt (aus Reisemonat oder Wintersport), nicht selbst gewählt — dann darf es mitwandern. */
  readonly climateGuessed = signal(false);
  private settingTripForm = false;
  readonly climateHint = computed(() => {
    if (!this.climateGuessed()) return '';
    return this.tripValue().travel_type === 'WINTER' ? 'Aus „Wintersport“ übernommen – bitte prüfen' : 'Geschätzt nach Reisemonat – bitte prüfen';
  });
  readonly titleError = computed(() => (this.tripTouched() && !this.tripValue().title.trim() ? 'Bitte gib der Reise einen Namen.' : ''));
  readonly destinationError = computed(() => (this.tripTouched() && !this.tripValue().destination.trim() ? 'Bitte gib ein Reiseziel an.' : ''));
  readonly tripToday = signal(todayIso());
  readonly tripStartMin = computed(() => this.editTripId() ? '' : this.tripToday());
  readonly tripEndMin = computed(() => this.tripValue().start_date || this.tripStartMin());
  readonly startError = computed(() => {
    if (!this.tripTouched()) return '';
    const start = this.tripValue().start_date;
    if (!start) return 'Bitte wähle den ersten Reisetag.';
    return !this.editTripId() && start < this.tripToday() ? 'Der erste Reisetag darf nicht vor heute liegen.' : '';
  });
  readonly endError = computed(() => {
    const v = this.tripValue();
    if (!this.tripTouched()) return '';
    if (!v.end_date) return 'Bitte wähle den letzten Reisetag.';
    return v.start_date && v.end_date < v.start_date ? 'Das Ende darf nicht vor dem Beginn liegen.' : '';
  });
  private readonly tripValue = signal(this.tripForm.getRawValue());
  /** Connection Engine V2: Reisezeitraum im Kalender (CON-07) — Vorschau aus den Formularwerten. */
  private readonly autoLinkBox = viewChild(AutoLinks);
  readonly tripAutoPreview = computed(() => {
    const v = this.tripValue();
    return {
      TRIP_CALENDAR: tripCalendar(v.title.trim(), v.start_date || null, v.end_date || null, v.status, v.free_cancellation_until || null),
      TRIP_ITINERARY: tripItinerary(v.status, this.editTripId() && this.editTripId() === this.selectedTripId() ? this.events().length : 0),
      // Stufe 6: ob ich in einem Haushalt bin, weiß nur der Server – ohne Haushalt ersetzt seine Vorschau diese hier nicht,
      // das Anlegen bleibt aber erlaubt (wie beim Backend) und zeigt danach den Hinweis.
      TRIP_ABSENCE: tripAbsence(v.start_date || null, v.end_date || null, v.status),
      // R3: Budget und Währung stehen nicht im Reise-Dialog, sondern in Reise › Budget – Vorschau aus der gespeicherten Reise.
      TRIP_FINANCE: ((saved) =>
        saved
          ? tripFinance(v.title.trim(), v.start_date || null, v.status, saved.budget_amount, saved.currency, saved.my_role === 'OWNER',
              this.fx.preview(1, saved.currency, 'EUR')?.rate ?? null)
          : { preview: '', problem: 'Lege die Reise zuerst an und trage in „Budget“ ein Reisebudget ein.' })(
        this.trips().find((t) => t.id === this.editTripId()),
      ),
    };
  });
  // Ortsvorschläge beim Tippen (Reiseziel, Abreiseort, Unterkunft) sind in Reisen vorerst aus (Nutzerwunsch
  // 13.11.2026) – app-place-input bleibt im Projekt und kommt später wieder dazu.
  /** Stornofrist nach dem ersten Reisetag ist ein Tippfehler (das Backend prüft dasselbe). */
  /** Gespeicherte Frist beim Öffnen – eine inzwischen abgelaufene darf unverändert stehen bleiben. */
  private readonly cancelSaved = signal('');
  /** Frühester wählbarer Tag: heute (eine schon abgelaufene Frist hilft niemandem). */
  readonly cancellationMin = computed(() => this.tripToday());
  readonly cancellationError = computed(() => {
    const v = this.tripValue();
    const until = v.free_cancellation_until;
    if (!until) return '';
    if (until < this.tripToday() && until !== this.cancelSaved()) return 'Die Frist darf nicht vor heute liegen.';
    return v.start_date && until > v.start_date ? 'Die Frist muss vor oder am ersten Reisetag liegen.' : '';
  });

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

  /** Dieselbe Absendung (z. B. nach Verbindungsfehler erneut) legt serverseitig keine zweite Reise an. */
  private readonly tripSubmission = new SubmissionKey();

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
    this.tripForm.valueChanges.pipe(takeUntilDestroyed()).subscribe(() => this.tripValue.set(this.tripForm.getRawValue()));
    // Wetter am Ziel folgt Datum und Reiseart, solange es nur vorgeschlagen ist; eine eigene Wahl bleibt stehen.
    const { start_date, travel_type, climate } = this.tripForm.controls;
    start_date.valueChanges.pipe(takeUntilDestroyed()).subscribe(() => this.suggestClimate());
    travel_type.valueChanges.pipe(takeUntilDestroyed()).subscribe(() => this.suggestClimate());
    climate.valueChanges.pipe(takeUntilDestroyed()).subscribe(() => {
      if (!this.settingTripForm) this.climateGuessed.set(false);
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

  // ---------- Reise anlegen/bearbeiten ----------
  private suggestClimate(): void {
    if (this.settingTripForm) return;
    const { climate, start_date, travel_type } = this.tripForm.getRawValue();
    if (climate && !this.climateGuessed()) return;
    const guess = travel_type === 'WINTER' ? 'SNOW' : guessClimate(start_date);
    this.settingTripForm = true;
    this.tripForm.controls.climate.setValue(guess);
    this.settingTripForm = false;
    this.climateGuessed.set(!!guess);
  }
  readonly tripBaggage = computed(() => this.tripValue().baggage);
  /** Verkehrsmittel als Chips (31.10.2026) — nochmal tippen hebt die Wahl auf. */
  readonly transportChips = (['FLIGHT', 'TRAIN', 'CAR', 'BUS', 'OTHER'] as const).map((value) => ({
    value,
    label: TRANSPORT_LABELS[value],
    icon: value === 'OTHER' ? ('more' as IconName) : transportIcon(value),
  }));
  readonly tripTransport = computed(() => this.tripValue().transport_type);
  setTransport(value: string): void {
    const control = this.tripForm.controls.transport_type;
    control.setValue(control.value === value ? '' : value);
  }
  /** Live-Bordkarte im Dialog: Abreise → Ziel, Zeitraum, Verkehrsmittel — nur aus dem, was schon eingetragen ist. */
  readonly tripPreview = computed(() => {
    const v = this.tripValue();
    const transport = v.transport_type as Trip['transport_type'];
    const facts: string[] = [];
    if (v.start_date && v.end_date && v.end_date >= v.start_date) facts.push(shortRange(v));
    else facts.push('Zeitraum wählen');
    if (transport) facts.push(TRANSPORT_LABELS[transport]);
    return {
      from: placeParts(v.departure).place,
      to: placeParts(v.destination).place,
      icon: transport ? transportIcon(transport) : ('travel' as IconName),
      facts: facts.join(' · '),
    };
  });
  /** Ausgaben-Kategorien als Chips mit Symbol und Farbe (wie im Budget). */
  toggleBaggage(value: BaggageType): void {
    const control = this.tripForm.controls.baggage;
    const order = this.baggageOptions.map((o) => o.value);
    const next = control.value.includes(value) ? control.value.filter((v) => v !== value) : [...control.value, value];
    control.setValue(order.filter((v) => next.includes(v)));
  }
  /** Reiseidee, aus der die gerade geöffnete neue Reise geplant wird (Stufe 5). */
  private fromIdea: number | null = null;
  private planFromIdea(ideaId: number): void {
    this.api
      .idea(ideaId)
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: (idea) => {
          void this.router.navigate([], { relativeTo: this.route, queryParams: { idee: null }, queryParamsHandling: 'merge', replaceUrl: true });
          this.openTripEditor();
          this.fromIdea = idea.id;
          const where = [idea.place, idea.country].filter((v) => v.trim()).join(', ') || idea.title;
          this.tripForm.patchValue({ destination: where, title: idea.title, notes: [idea.note, idea.url].filter((v) => v.trim()).join('\n') });
        },
        error: () => undefined,
      });
  }

  openTripEditor(trip?: Trip): void {
    this.fromIdea = null;
    if (trip && trip.currency !== 'EUR') this.fx.ensureLoaded(); // Vorschau „Reisebudget in Finanzen“ (E6)
    this.tripToday.set(todayIso());
    this.cancelSaved.set(trip?.free_cancellation_until ?? '');
    this.settingTripForm = true;
    this.tripForm.reset({
      title: trip?.title ?? '',
      destination: trip?.destination ?? '',
      departure: trip?.departure ?? '',
      start_date: trip?.start_date ?? '',
      end_date: trip?.end_date ?? '',
      status: trip?.status ?? 'PLANNED',
      travel_type: trip?.travel_type ?? '',
      transport_type: trip?.transport_type ?? '',
      baggage: [...(trip?.baggage ?? [])],
      climate: trip?.climate ?? '',
      accommodation: trip?.accommodation ?? '',
      accommodation_area: trip?.accommodation_area ?? '',
      transport_note: trip?.transport_note ?? '',
      free_cancellation_until: trip?.free_cancellation_until ?? '',
      timezone: trip?.timezone ?? '',
      notes: trip?.notes ?? '',
      places: [...(trip?.places ?? [])],
    });
    this.coverError.set('');
    this.settingTripForm = false;
    this.climateGuessed.set(false);
    this.tripTouched.set(false);
    this.tripMoreOpen.set(false);
    this.editTripId.set(trip?.id);
    this.autoLinkBox()?.reset();
    this.tripFormError.set('');
    this.tripOverlaps.set([]);
    this.tripEditor.set(true);
  }
  closeTripEditor(): void {
    if (this.tripSaving()) return;
    // „Daten prüfen“ während der Überschneidungs-Warnung: zurück ins Formular, nicht schließen.
    if (this.tripOverlaps().length) {
      this.tripOverlaps.set([]);
      return;
    }
    this.tripEditor.set(false);
  }
  overlapText(trip: Trip): string {
    return `„${trip.title}“ vom ${shortRange(trip)}`;
  }
  saveTrip(): void {
    if (this.tripSaving()) return;
    this.tripForm.markAllAsTouched();
    this.tripTouched.set(true);
    const v = this.tripForm.getRawValue();
    if (this.titleError() || this.destinationError() || this.startError() || this.endError() || this.cancellationError()) {
      this.tripFormError.set('');
      return;
    }
    this.tripFormError.set('');
    // „Trotzdem speichern“: die Warnung steht schon, der Nutzer hat entschieden.
    if (this.tripOverlaps().length) {
      this.commitTrip(v);
      return;
    }
    this.tripSaving.set(true);
    this.api
      .checkTripOverlaps(v.start_date, v.end_date, this.editTripId())
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: (overlaps) => {
          this.tripSaving.set(false);
          const relevant = overlaps.filter((t) => t.status !== 'CANCELLED');
          if (relevant.length) this.tripOverlaps.set(relevant);
          else this.commitTrip(v);
        },
        // Die Prüfung ist nur ein Hinweis — schlägt sie fehl, wird trotzdem gespeichert.
        error: () => {
          this.tripSaving.set(false);
          this.commitTrip(v);
        },
      });
  }
  private commitTrip(v: ReturnType<typeof this.tripForm.getRawValue>): void {
    const wasCreate = !this.editTripId();
    this.tripSaving.set(true);
    const payload: Partial<Trip> = {
      title: v.title.trim(),
      destination: v.destination.trim(),
      departure: v.departure.trim(),
      start_date: v.start_date,
      end_date: v.end_date,
      status: v.status as Trip['status'],
      travel_type: v.travel_type as Trip['travel_type'],
      transport_type: v.transport_type as Trip['transport_type'],
      baggage: v.baggage,
      climate: v.climate as Trip['climate'],
      accommodation: v.accommodation.trim(),
      accommodation_area: v.accommodation_area.trim(),
      transport_note: v.transport_note.trim(),
      free_cancellation_until: v.free_cancellation_until || null,
      timezone: v.timezone,
      notes: v.notes,
      places: v.places,
      // Neue Reise: die Landeswährung, wenn das Ziel eindeutig ein Land nennt („Tokio, Japan“ → JPY).
      ...(wasCreate ? { currency: currencyForDestination(v.destination)?.code ?? this.homeCurrency() as Trip['currency'] } : {}),
    };
    this.api
      // Neue Reise mit Idempotenz-Schlüssel: ein Doppelklick oder eine Wiederholung nach Verbindungsfehler legt sie nicht doppelt an
      .saveTrip(payload, this.editTripId(), wasCreate ? this.tripSubmission.for(payload) : undefined)
      .pipe(
        // Verbindungen erst nach der Reise (eine neue Reise braucht zuerst ihre ID)
        switchMap((saved) => {
          const links = this.autoLinkBox();
          // Die Reise ist gespeichert – scheitern nur die Verbindungen, darf das nicht wie ein Speicherfehler aussehen
          // (sonst legt ein zweiter Versuch die Reise doppelt an)
          return links
            ? links.commit(saved.id).pipe(
                map(() => saved),
                catchError(() => {
                  this.actionError.set('Die Reise ist gespeichert. Die Anzeige im Kalender ließ sich nicht einrichten – öffne „Bearbeiten“ und speichere noch einmal.');
                  return of(saved);
                }),
              )
            : of(saved);
        }),
        takeUntilDestroyed(this.destroy),
      )
      .subscribe({
        next: (saved) => {
          this.tripSaving.set(false);
          this.tripSubmission.reset();
          this.tripEditor.set(false);
          this.tripOverlaps.set([]);
          if (wasCreate) {
            this.trips.update((list) => [...list, saved]);
            this.openTrip(saved.id);
            this.setup.open(saved);
            // Aus „Entdecken“ geplant (Stufe 5): die Idee merkt sich die neue Reise
            const ideaId = this.fromIdea;
            this.fromIdea = null;
            if (ideaId) this.api.saveIdea({ trip: saved.id }, null, ideaId).pipe(takeUntilDestroyed(this.destroy)).subscribe({ error: () => undefined });
          } else {
            this.trips.update((list) => list.map((t) => (t.id === saved.id ? { ...t, ...saved } : t)));
          }
          this.refreshTrips();
        },
        error: () => {
          this.tripSaving.set(false);
          this.tripOverlaps.set([]);
          this.tripFormError.set('Die Reise konnte nicht gespeichert werden. Bitte prüfe deine Angaben und versuche es erneut.');
        },
      });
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
  // ---------- Meine Reisen: Orte, Titelbild, Aktionen aus der Liste (docs/travel/TRAVEL_MY_TRIPS.md) ----------
  readonly maxPlaces = MAX_PLACES;
  readonly tripPlaces = computed(() => this.tripValue().places);
  readonly editTripRecord = computed(() => this.trips().find((t) => t.id === this.editTripId()) ?? null);
  addPlace(input: HTMLInputElement): void {
    const place = input.value.replace(/\s+/g, ' ').trim();
    if (!place) return;
    const list = this.tripForm.controls.places.value;
    if (list.length >= MAX_PLACES) return;
    if (!list.some((p) => p.toLocaleLowerCase('de') === place.toLocaleLowerCase('de'))) {
      this.tripForm.controls.places.setValue([...list, place]);
    }
    input.value = '';
    input.focus();
  }
  removePlace(place: string): void {
    this.tripForm.controls.places.setValue(this.tripForm.controls.places.value.filter((p) => p !== place));
  }

  readonly coverSaving = signal(false);
  readonly coverError = signal('');
  pickCover(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    const id = this.editTripId();
    if (!file || !id) return;
    this.coverUpdate(this.api.saveTripCover(id, file));
  }
  removeCover(): void {
    const id = this.editTripId();
    if (id) this.coverUpdate(this.api.removeTripCover(id));
  }
  private coverUpdate(request: Observable<Trip>): void {
    this.coverSaving.set(true);
    this.coverError.set('');
    request.pipe(takeUntilDestroyed(this.destroy)).subscribe({
      next: (saved) => {
        this.coverSaving.set(false);
        this.trips.update((list) => list.map((t) => (t.id === saved.id ? { ...t, ...saved } : t)));
      },
      error: (err: { error?: { image?: string[] | string } }) => {
        this.coverSaving.set(false);
        const msg = err?.error?.image;
        this.coverError.set((Array.isArray(msg) ? msg[0] : msg) || 'Das Foto konnte nicht gespeichert werden. Bitte versuche es erneut.');
      },
    });
  }

  readonly listQuery = signal('');
  readonly listFilter = signal<TripFilter>('all');
  readonly draftCount = signal(0);
  readonly listNotice = signal('');
  readonly listError = signal('');
  canArchiveTrip(trip: Trip): boolean {
    return canArchive(trip, localDay(new Date()));
  }
  tripAction({ trip, action }: TripActionEvent): void {
    this.listNotice.set('');
    this.listError.set('');
    if (action === 'edit') this.openTripEditor(trip);
    else if (action === 'duplicate') this.openDuplicate(trip);
    else if (action === 'delete') {
      this.deleteError.set('');
      this.deleteCandidate.set(trip);
    } else this.setArchived(trip, action === 'archive');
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

  readonly deleteCandidate = signal<Trip | null>(null);
  readonly deleteSaving = signal(false);
  readonly deleteError = signal('');
  archiveInstead(trip: Trip): void {
    this.deleteCandidate.set(null);
    this.setArchived(trip, true);
  }
  confirmDeleteTrip(): void {
    const trip = this.deleteCandidate();
    if (!trip || this.deleteSaving()) return;
    this.deleteSaving.set(true);
    this.api.removeTrip(trip.id).pipe(takeUntilDestroyed(this.destroy)).subscribe({
      next: () => {
        this.deleteSaving.set(false);
        this.deleteCandidate.set(null);
        this.trips.update((list) => list.filter((t) => t.id !== trip.id));
        this.listNotice.set(`„${trip.title}“ wurde gelöscht.`);
      },
      error: () => {
        this.deleteSaving.set(false);
        this.deleteError.set('Die Reise konnte nicht gelöscht werden. Bitte versuche es erneut.');
      },
    });
  }

  readonly duplicateSource = signal<Trip | null>(null);
  readonly duplicateSaving = signal(false);
  readonly duplicateError = signal('');
  readonly duplicateTouched = signal(false);
  readonly duplicateForm = this.fb.nonNullable.group({
    title: ['', Validators.maxLength(120)],
    start_date: [''],
    packing: [true],
    tasks: [true],
    events: [true],
    budget: [true],
  });
  private readonly duplicateStart = signal('');
  readonly duplicateDateError = computed(() => {
    const start = this.duplicateStart();
    if (!this.duplicateTouched()) return '';
    if (!start) return 'Bitte wähle den ersten Tag der neuen Reise.';
    return start < this.tripToday() ? 'Der erste Tag darf nicht vor heute liegen.' : '';
  });
  durationText(trip: Trip): string {
    const days = Math.round((Date.parse(trip.end_date) - Date.parse(trip.start_date)) / 86_400_000) + 1;
    return days === 1 ? '1 Tag' : `${days} Tage`;
  }
  openDuplicate(trip: Trip): void {
    this.tripToday.set(todayIso());
    this.duplicateForm.reset({ title: `${trip.title} (Kopie)`.slice(0, 120), start_date: '', packing: true, tasks: true, events: true, budget: true });
    this.duplicateStart.set('');
    this.duplicateTouched.set(false);
    this.duplicateError.set('');
    this.duplicateSource.set(trip);
  }
  saveDuplicate(): void {
    const source = this.duplicateSource();
    if (!source || this.duplicateSaving()) return;
    const v = this.duplicateForm.getRawValue();
    this.duplicateStart.set(v.start_date);
    this.duplicateTouched.set(true);
    if (this.duplicateDateError()) return;
    this.duplicateSaving.set(true);
    this.duplicateError.set('');
    this.api
      .duplicateTrip(source.id, { title: v.title.trim(), start_date: v.start_date, packing: v.packing, tasks: v.tasks, events: v.events, budget: v.budget })
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: (copy) => {
          this.duplicateSaving.set(false);
          this.duplicateSource.set(null);
          this.trips.update((list) => [...list, copy]);
          this.openTrip(copy.id);
        },
        error: (err: { error?: { start_date?: string[]; title?: string[]; detail?: string } }) => {
          this.duplicateSaving.set(false);
          const e = err?.error;
          this.duplicateError.set(e?.start_date?.[0] || e?.title?.[0] || e?.detail || 'Die Kopie konnte nicht angelegt werden. Bitte versuche es erneut.');
        },
      });
  }

  removeTrip(): void {
    const id = this.editTripId();
    if (!id || this.tripSaving()) return;
    this.tripSaving.set(true);
    this.api
      .removeTrip(id)
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: () => {
          this.tripSaving.set(false);
          this.tripEditor.set(false);
          this.trips.update((list) => list.filter((t) => t.id !== id));
          this.backToList();
        },
        error: () => {
          this.tripSaving.set(false);
          this.tripFormError.set('Die Reise konnte nicht gelöscht werden. Bitte versuche es erneut.');
        },
      });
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
