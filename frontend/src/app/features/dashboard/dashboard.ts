import { ErrorNoticeDirective } from '../../shared/ui/error-notice/error-notice';
import { DEMO_MODE } from '../../core/demo-context';
import { GUIDE_AREAS, GuideArea, GuideService } from '../../core/onboarding/guide.service';
import { StartOverview, StartRow } from '../../shared/features/start-guide/start-overview';

const GUIDE_LABEL: Record<GuideArea, string> = { finanzen: 'Finanzen', haushalt: 'Haushalt', organisation: 'Organisation', reisen: 'Reisen' };
/** Kurzform des nächsten offenen Schritts je Bereich (gleiche Reihenfolge wie die Leitfäden der Bereiche). */
const START_NEXT: Record<GuideArea, [string, string][]> = {
  finanzen: [['budget', 'Monatsbudget'], ['transaction', 'erste Ausgabe'], ['goal', 'Sparziel']],
  haushalt: [['task', 'erste Aufgabe'], ['shopping', 'Einkauf planen'], ['folder', 'Gerät oder Vertrag']],
  organisation: [['event', 'erster Termin'], ['task', 'erste Aufgabe'], ['note', 'Notiz']],
  reisen: [['trip', 'erste Reise'], ['packing', 'Packliste'], ['budget', 'Reisebudget']],
};
import { InvitationsService, acceptedMessage } from '../../core/invitations/invitations.service';
import { devLinkPath } from '../../shared/utils/dev-link';
import {
  PrivateFinanceApi,
  FinanceSummary,
  FinanceTransaction,
  SavingsGoal,
  euros,
  financeMonth,
} from '../finance/data/private-finance-api.service';
import { SpendCurveChart } from '../../shared/features/spend-curve/spend-curve';
import { daysLeft, eurRound, spendCurve, spendingBudget } from '../../shared/features/spend-curve/spend-curve-data';
import { HaushaltOverviewDto } from '../household/data/household-api.service';
import { HAUSHALT_DATA_PROVIDER } from '../household/data/household-data-provider';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import {
  OrganisationApi,
  PersonalEvent,
  TodayData,
  SubscribedEventDto,
  TodayItem,
  PersonalTask,
} from '../organization/data/organization-api.service';
import { TripPass } from '../travel/shared/trip-pass';
import { DashAnswers } from './dash-answers';
import { DashProgress } from './dash-progress';
import { financeAnswer, householdAnswer, ideaForToday, organisationAnswer, progressRings, spentOn, travelAnswer } from './dashboard-pulse';
import { MASKED_AMOUNT, amountsHidden } from '../finance/data/amount-privacy';
import { FavoriteTiles } from '../../shared/features/navigation/favorite-tiles';
import { TodayBudget, TodayMoney } from './today-money';
import { HINT_DAYS, dayHints, demoNextTask, demoTomorrow, tomorrowLinks, tomorrowOf } from './today-notes';
import { ReisenApi, Trip } from '../travel/data/travel-api.service';
import { AnimatedBeam } from '../../shared/ui/animated-beam/animated-beam';
import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  HostListener,
  afterRenderEffect,
  computed,
  effect,
  untracked,
  inject,
  signal,
  DestroyRef,
} from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { NgTemplateOutlet } from '@angular/common';
import { AppShell } from '../../layout/app-shell';
import { NavigationV3 } from '../../shared/features/navigation/navigation-v3';
import { QuickAdd, onCaptured, quickAddItems } from '../../shared/features/navigation/quick-add';
import { AppIcon, IconName } from '../../shared/ui/icons/app-icon';
import { Modal } from '../../shared/ui/modal/modal';
import { AuthService } from '../../core/auth/auth.service';
import { TodayApi, TodayOverview, TodaySubscribed } from './today-api.service';
import { isoDay } from '../../shared/utils/dates/calendar-week';
import { PlanCompletion, PlanTask } from '../plan/plan-api.service';
import { TaskTicks, taskKey, tickLabel } from '../plan/task-ticks';
import { DoneToggle } from '../../shared/ui/done-toggle/done-toggle';
import { SaveFeedback } from '../../shared/ui/save-feedback/save-feedback';
import { forkJoin } from 'rxjs';
import { linkFor } from '../../shared/features/connections/connections-section';

/** Eine Zeile unter „Heute“ — aus welchem Bereich auch immer. */
export interface TodayRow {
  title: string;
  mobile: string;
  time: string;
  note: string;
  icon: IconName;
  tone: string;
  source?: TodayItem;
  link?: { path: string[]; query: Record<string, string | number> };
  /** Überfällig — steht immer auch als Text in `note`, die Farbe unterstützt nur. */
  late?: boolean;
  /** Zeitpunkt selbst, wenn `time` in einer anderen Zeitzone gilt: danach richten sich Reihenfolge, „vorbei“ und „in 2 Std.“ */
  at?: string;
  /** Ganztägiges aus einem Abo (Ferien, Feiertag): steht dabei, ist aber nichts, was noch zu tun wäre. */
  background?: boolean;
  /** Aufgabe zum Abhaken; fehlt bei Terminen, Fristen und Erinnerungen. */
  task?: PlanTask;
}
interface OrderedRow {
  order: string;
  row: TodayRow;
}
/** „Für dich“: höchstens eine Karte aus echten Daten — sonst nichts. */
export interface ForYou {
  tone: string;
  icon: IconName;
  area: string;
  title: string;
  facts: string[];
  action: string;
  path: string;
  query: Record<string, string | number>;
}
const FOR_YOU_DAYS = 30;
const AREA_ICON: Record<string, IconName> = { finance: 'finance', household: 'household', organisation: 'calendar', family: 'calendar', travel: 'travel' };
const AREA_LABEL: Record<string, string> = { finance: 'Finanzen', household: 'Haushalt', organisation: 'Organisation', travel: 'Reisen', family: 'Organisation' };
const FOR_YOU_TONE: Record<string, string> = { finanzen: 'finance', haushalt: 'household', organisation: 'organisation', reisen: 'travel' };
const DEADLINE_LABEL: Record<string, string> = { kuendigung: 'Kündigungsfrist', wartung: 'Wartung', garantie: 'Garantie endet', laufzeit: 'Laufzeitende eintragen' };

/** Heute fokussiert halten: höchstens fünf Zeilen, der Rest liegt in den Bereichen. */
const TODAY_ROWS = 5;
/** Am Handy zuerst nur drei Einträge — die bereichsübergreifende Übersicht soll früh sichtbar sein (Abnahme 31.10.2026);
 * „Alle anzeigen“ klappt den Rest auf. */
const TODAY_ROWS_MOBILE = 3;

function hhmm(iso: string): string {
  return new Date(iso).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
}
/** Haushalt tagesbezogen: „3 Aufgaben heute“ + „1 überfällig“ — nicht die Gesamtzahl offener Aufgaben. */
function householdFigures(data: HaushaltOverviewDto | null): { summary: string; detail: string } {
  if (!data) return { summary: '', detail: '' };
  const today = data.summary?.due_today ?? 0;
  const overdue = data.overdue_tasks ?? 0;
  if (today > 0) return { summary: `${today} ${today === 1 ? 'Aufgabe' : 'Aufgaben'} heute`, detail: overdue ? `${overdue} überfällig` : '' };
  if (overdue > 0) return { summary: `${overdue} überfällig`, detail: '' };
  return { summary: 'Keine Aufgabe heute', detail: '' };
}
/** „Berlin“ aus „Berlin, Deutschland“ — sonst der Titel der Reise. Nie ein erfundenes Ziel. */
function place(trip: Trip): string {
  return trip.destination?.split(',')[0].trim() || trip.title;
}
/** Sortierschlüssel für „Heute“: 0 überfällig, 1 mit Uhrzeit (chronologisch), 2 ganztägig/ohne Uhrzeit. */
function todayOrder(item: TodayItem): string {
  if (item.overdue) return `0${item.at}`;
  return item.all_day ? `2${item.kind}${item.id}` : `1${hhmm(item.at)}`;
}
/** Fester Schlüssel einer Zeile (Bereich, Uhrzeit, Titel) — zum Wiedererkennen über neu gebaute Listen hinweg. */
function rowKey(row: TodayRow): string {
  return row.task ? taskKey(row.task) : `${row.tone}|${row.time}|${row.title}`;
}
/** Aufgabe hinter einer Zeile der Organisation; `at` beginnt mit dem fälligen Tag. */
function organisationTask(item: TodayItem): PlanTask | undefined {
  return item.kind === 'task'
    ? { domain: 'organisation', id: item.id, title: item.title, context: '', due_date: item.at.slice(0, 10), due_time: null, can_complete: true }
    : undefined;
}
/** Zeile aus einem abonnierten Kalender; Ganztägiges steht am Ende der Liste. */
function subscribedRow(event: TodaySubscribed, base = ''): { order: string; row: TodayRow } {
  return {
    order: event.time ? `1${event.time}` : '4',
    row: {
      title: event.title, mobile: event.title, time: event.time ?? 'Heute', note: event.context, icon: 'calendar', tone: 'organisation',
      link: { path: [`${base}/organisation`], query: { tab: 'calendar' } }, background: !event.time,
    },
  };
}
/** „8. Nov.“ — leer bei fehlendem oder kaputtem Datum (sonst wirft Intl „Invalid time value“ und die Seite steht). */
function shortDay(isoDate: string | null | undefined): string {
  const date = new Date(`${isoDate ?? ''}T12:00`);
  return Number.isNaN(date.getTime()) ? '' : new Intl.DateTimeFormat('de-DE', { day: 'numeric', month: 'short' }).format(date);
}
function ddmm(isoDate: string): string {
  const [, month, day] = isoDate.split('-');
  return `${day}.${month}.`;
}
@Component({
  selector: 'app-dashboard',
  standalone: true,
  imports: [
    StartOverview,
    ErrorNoticeDirective,
    AppShell,
    AppIcon,
    Modal,
    RouterLink,
    NgTemplateOutlet,
    AnimatedBeam,
    SpendCurveChart,
    DashAnswers,
    DashProgress,
    TripPass,
    DoneToggle,
    SaveFeedback,
    FavoriteTiles,
    TodayMoney,
  ],
  providers: [PlanCompletion, TaskTicks],
  // Alle Zustände sind Signals (auch der Tagesplan, siehe `plan`) — OnPush prüft nur bei echten Änderungen.
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './dashboard.html',
  // Tagesplan · rechte Spalte (Demnächst, Budget, Für dich, erste Schritte) · übernommene Bausteine (Menü, Hinweise, Suche)
  styleUrls: ['./dashboard.scss', './dashboard-side.scss', './dashboard-parts.scss', './dashboard-v3.scss'],
})
export class Dashboard {
  private auth = inject(AuthService);
  private api = inject(OrganisationApi);
  private todayApi = inject(TodayApi);
  protected readonly ticks = inject(TaskTicks);
  private financeApi = inject(PrivateFinanceApi);
  // Token statt konkreter Klasse: liefert je Routengruppe die Demo- oder die echte Implementierung (siehe
  // app.routes.ts) — dieselbe Instanz, die auch die Haushalt-Seite selbst benutzt, damit die Kachel hier und der
  // Reiter dort nie auseinanderlaufen.
  private haushaltApi = inject(HAUSHALT_DATA_PROVIDER);
  private reisenApi = inject(ReisenApi);
  readonly household = signal<HaushaltOverviewDto | null>(null);
  readonly householdError = signal(false);
  readonly finance = signal<FinanceSummary | null>(null);
  readonly financeError = signal(false);
  /** Transaktionen für die kleine Ausgabenkurve (nur der laufende Monat wird gezeichnet); null = noch nicht da. */
  readonly transactions = signal<FinanceTransaction[] | null>(null);
  readonly trips = signal<Trip[]>([]);
  readonly tripsError = signal(false);
  readonly tripsLoading = signal(true);
  readonly nextTrip = computed(() => {
    const now = new Date();
    const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    const upcoming = this.trips()
      .filter((t) => t.status !== 'CANCELLED' && t.status !== 'DONE' && t.end_date >= today)
      .sort((a, b) => a.start_date.localeCompare(b.start_date));
    return upcoming[0] ?? null;
  });
  /** Termine von heute mit Ende — für „als Nächstes“, freie Zeit und die Idee für heute (null = noch nicht geladen). */
  readonly eventsToday = signal<PersonalEvent[] | null>(null);
  /** „Vier Antworten“ (31.10.2026): je Bereich eine Antwort in seiner Handschrift (dashboard-pulse.ts). */
  readonly answers = computed(() => {
    const base = this.demo ? '/demo' : '';
    const now = this.now();
    const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    const m = this.money();
    const parts = [
      financeAnswer(
        m ? { set: m.set, over: m.over, amount: m.amount, perDay: m.perDay, monthName: m.monthName, lastDay: m.left <= 1 } : null,
        spentOn(this.transactions(), today),
        (v) => euros(String(v)),
        base,
      ),
      householdAnswer(this.household(), base),
      organisationAnswer(this.eventsToday(), this.organisationItems(), now, base),
      this.tripsLoading() ? null : travelAnswer(this.nextTrip(), today, base),
    ];
    // Erst zeigen, wenn alle vier da sind (oder fehlgeschlagen) — kein Springen der Karten beim Laden.
    const settled = (parts[0] || this.financeError()) && (parts[1] || this.householdError()) && (parts[2] || this.todayError()) && (parts[3] || this.tripsError());
    return settled ? parts.filter((p) => !!p) : [];
  });
  /** „Dein Fortschritt“: Ringe aus gezählten Werten. */
  readonly rings = computed(() => progressRings(this.household(), this.finance(), this.nextTrip(), (v) => euros(String(v))));
  /** „Idee für heute“: freie Zeit + offene Aufgabe von heute. */
  readonly idea = computed(() => ideaForToday(this.eventsToday(), this.organisationToday()?.items ?? null, this.now()));
  openTrip(id: number) {
    void this.router.navigate([this.travelPath()], { queryParams: { trip: id } });
  }
  /** Unterwegs ergibt sich aus dem Zeitraum (Reisen V1 speichert keinen Status „Unterwegs“). */
  private router = inject(Router);
  private destroy = inject(DestroyRef);
  readonly demo = inject(DEMO_MODE);
  readonly invitations = inject(InvitationsService);
  /** Jüngste ungelesene Meldung „… hat angenommen“ — als ruhige Zeile mit dem nächsten Schritt. */
  readonly freshAcceptance = computed(() => {
    const note = this.invitations.accepted().find((n) => !n.read);
    return note ? acceptedMessage(note) : null;
  });
  readonly emailUnverified = computed(() => this.auth.currentUser()?.email_verified === false);
  readonly verifyMail = signal<'idle' | 'sending' | 'sent' | 'error'>('idle');
  /** Nur lokal: Bestätigungslink direkt, weil keine echte Mail verschickt wird. */
  readonly verifyDevLink = signal<string | null>(null);
  resendVerification(): void {
    this.verifyMail.set('sending');
    this.auth.resendVerification().subscribe({
      next: (res) => {
        this.verifyDevLink.set(devLinkPath(res.dev_link));
        this.verifyMail.set('sent');
      },
      error: () => this.verifyMail.set('error'),
    });
  }
  // Suchbegriff, den die globale Kopfzeile von einer anderen Seite mitbringt (?q=).
  readonly boardQuery = signal(inject(ActivatedRoute).snapshot.queryParamMap.get('q') ?? '');
  readonly live = computed(() => this.auth.isAuthenticated() && !this.demo);
  readonly organisationToday = signal<TodayData | null>(null);
  /** null = unbekannt: Bei einem Ausfall kommt eine leere Liste, daraus darf nicht „Keine Termine“ werden. */
  private readonly organisationItems = computed(() => (this.overview()?.failed?.includes('organisation') ? null : (this.organisationToday()?.items ?? null)));
  /** Nur bei echtem Konto: „Heute“ aus allen Bereichen (backend/connections/today.py). */
  readonly overview = signal<TodayOverview | null>(null);
  readonly todayLoading = signal(false);
  readonly todayError = signal('');
  /** Für die Suche oben: Buchungen des Monats und eigene Aufgaben (die Startseite zeigt sie selbst nicht). */
  readonly boardSummary = signal<FinanceSummary | null>(null);
  readonly boardTasks = signal<PersonalTask[]>([]);
  /** „Für dich“ zeigt nur noch, was Lumiknot einzigartig macht: höchstens einen Verknüpfungs-Vorschlag. Reise und
   * Fristen stehen unter „Demnächst“. Der Vorschlag kommt mit „Heute“ vom Server — solange das lädt, ein Platzhalter. */
  readonly forYouLoading = computed(() => this.live() && this.todayLoading());
  readonly demoPair = signal<{ goal: SavingsGoal; task: PersonalTask } | null>(null);
  /** In der Demo sind Sparziel und Aufgabe schon verknüpft (wie in DemoConnectionsApi) — sonst widerspräche sich die Demo. */
  readonly demoPairLinked = signal(inject(DEMO_MODE));
  readonly demoPairDismissed = signal(false);
  readonly forYou = computed<ForYou | null>(() => {
    const pair = this.demoPair();
    if (this.demo && pair && !this.demoPairDismissed()) return {
      tone: 'finance', icon: 'link', area: 'Finanzen · Organisation',
      title: this.demoPairLinked() ? 'Sparziel und Aufgabe verknüpft' : 'Das könnte zusammengehören',
      facts: [this.demoPairLinked() ? `„${pair.goal.title}“ und „${pair.task.title}“ gehören jetzt zusammen.` : `„${pair.task.title}“ passt zu deinem Sparziel „${pair.goal.title}“.`],
      action: this.demoPairLinked() ? 'Verknüpfung ansehen' : 'Vorschlag ansehen', path: '/demo', query: {},
    };
    // Höchstens EIN starker Verknüpfungs-Vorschlag (der Server wählt ihn aus). Die Karte öffnet das Objekt, an dem
    // man ihn annehmen oder ablehnen kann — nie wird hier etwas verknüpft.
    const link = this.overview()?.link_suggestion;
    if (!link) return null;
    const target = linkFor(link.target);
    return {
      tone: FOR_YOU_TONE[link.target.domain] ?? 'organisation',
      icon: 'link',
      area: 'Das könnte zusammengehören',
      title: link.headline,
      facts: [link.reason],
      action: 'Vorschlag ansehen',
      path: target.path[0],
      query: target.query,
    };
  });
  /** Die Uhr der Startseite: „Als Nächstes“, „vorbei“ und „in 40 Min.“ folgen ihr; sie läuft jede Minute weiter. */
  readonly now = signal(new Date());
  openForYou(event: Event): void {
    if (this.demo && this.demoPair() && !this.demoPairDismissed()) {
      event.preventDefault();
      this.detail.set('Verknüpfung ausprobieren');
    }
  }
  /** Schnellerfassung — nur Formulare, die es in den Bereichen schon gibt. */
  readonly quickAdd = computed(() => quickAddItems(this.demo));
  /** Neue Navigation (D42): „+“ steht dann in der Leiste, der eigene Knopf entfällt. */
  protected readonly navigationV3 = inject(NavigationV3).enabled;
  private readonly quickAddDialog = inject(QuickAdd);
  readonly quickOpen = signal(false);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  toggleQuick(event?: Event) {
    // Sonst erreicht derselbe Klick den Dokument-Listener unten und schließt die Liste sofort wieder
    // (z. B. vom „Hinzufügen“ im leeren Tag aus, der außerhalb des Kopf-Knopfs liegt).
    event?.stopPropagation();
    if (this.navigationV3()) return this.quickAddDialog.open.set(true);
    this.quickOpen.update((open) => !open);
    // Beim Öffnen den ersten Eintrag fokussieren (Tastatur), beim Schließen zurück zum Knopf.
    if (this.quickOpen()) setTimeout(() => this.host.nativeElement.querySelector<HTMLElement>('.quick__list a')?.focus());
  }
  closeQuick(refocus = false) {
    if (!this.quickOpen()) return;
    this.quickOpen.set(false);
    if (refocus) this.host.nativeElement.querySelector<HTMLElement>('.quick__toggle')?.focus();
  }
  @HostListener('document:click', ['$event'])
  onDocumentClick(event: Event) {
    if (this.quickOpen() && !this.host.nativeElement.querySelector('.quick')?.contains(event.target as Node)) this.quickOpen.set(false);
  }
  /** Ist ein Bereich nicht ladbar, bleibt der Rest sichtbar; hier lässt sich gezielt erneut laden. */
  readonly someFailed = computed(() => this.financeError() || this.householdError() || this.tripsError() || this.sectionFailed());
  /** Teile von „Heute“, die der Server nicht lesen konnte (nur ein fehlender Vorschlag ist keine Meldung wert). */
  private readonly sectionFailed = computed(() => (this.overview()?.failed ?? []).some((name) => name !== 'vorschlaege'));
  /** Ein Bereich mit Terminen oder Aufgaben fehlt: dann behauptet die Seite nicht, der Tag sei frei. */
  readonly dayIncomplete = computed(() => (this.overview()?.failed ?? []).some((name) => ['organisation', 'haushalt', 'reisen'].includes(name)));
  retryFailed() {
    if (this.sectionFailed()) this.loadToday();
    if (this.financeError()) this.loadFinance();
    if (this.householdError()) this.loadHousehold();
    if (this.tripsError()) this.loadTrips();
  }
  readonly boardResults = computed(() => {
    const boardQuery = this.boardQuery().trim().toLocaleLowerCase('de');
    if (!boardQuery) return [];
    const trip = this.nextTrip();
    return [
      ...this.boardTasks().map((t) => ({
        title: t.title,
        area: 'Aufgabe',
        path: this.organisationPath(),
        params: { kind: 'task', id: t.id } as Record<string, string | number>,
      })),
      ...(this.boardSummary()?.recent ?? []).map((t) => ({
        title: t.note || 'Transaktion',
        area: `Finanzen · ${euros(t.amount)}`,
        path: this.domainPath('finanzen'),
        params: {},
      })),
      ...(trip
        ? [
            {
              title: trip.title,
              area: `Reisen · ${trip.destination}`,
              path: this.travelPath(),
              params: { trip: trip.id },
            },
          ]
        : []),
      ...['Finanzen', 'Haushalt', 'Organisation', 'Reisen'].map((area) => ({
        title: area,
        area: 'Bereich öffnen',
        path: this.domainPath(area.toLowerCase()),
        params: {},
      })),
    ]
      .filter((r) => `${r.title} ${r.area}`.toLocaleLowerCase('de').includes(boardQuery))
      .slice(0, 8);
  });
  /** Finanzen des laufenden Monats (Stand im Band, Buchungen für die Suche) und eigene Aufgaben (Suche). */
  /** Finanzen des laufenden Monats: Stand im Band, Buchungen nur für die Suche. */
  loadFinance() {
    this.financeError.set(false);
    this.financeApi
      .summary(financeMonth())
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: (summary) => {
          this.finance.set(summary);
          this.boardSummary.set(summary);
        },
        error: () => this.financeError.set(true),
      });
    if (this.navigationV3()) return; // „Heute“ zeigt dort nur den Reststand, keine Kurve
    // Nur für die Kurve: fehlt sie, bleibt die Karte mit Zahl und Transaktionen trotzdem vollständig
    this.financeApi
      .transactions()
      .pipe(takeUntilDestroyed(this.destroy))
      // Unerwartete Antwort (kein Array) wie „keine Daten“ behandeln — die Startseite darf daran nie hängen bleiben
      .subscribe({ next: (rows) => this.transactions.set(Array.isArray(rows) ? rows : []), error: () => this.transactions.set([]) });
  }
  loadHousehold() {
    this.householdError.set(false);
    this.haushaltApi
      .getOverview()
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: (data) => this.household.set(data),
        error: () => this.householdError.set(true),
      });
  }
  /** Für ein echtes Konto nur bevorstehende Reisen (?scope=upcoming) — nicht die ganze Reisehistorie. */
  loadTrips(silent = false) {
    if (!silent) this.tripsError.set(false);
    this.tripsLoading.set(!silent);
    this.reisenApi
      .trips(this.live() ? 'upcoming' : undefined)
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: (data) => {
          this.trips.set(data);
          this.tripsLoading.set(false);
        },
        error: () => {
          if (!silent) this.tripsError.set(true);
          this.tripsLoading.set(false);
        },
      });
  }
  /** Eigene Aufgaben werden erst geladen, wenn jemand sucht — die Startseite listet sie nicht. */
  private tasksRequested = false;
  private loadTasksForSearch() {
    if (this.tasksRequested || (!this.demo && !this.live())) return;
    this.tasksRequested = true;
    this.api
      .tasks()
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({ next: (tasks) => this.boardTasks.set(tasks.filter((t) => t.status !== 'DONE')), error: () => (this.tasksRequested = false) });
  }

  constructor() {
    if (this.live()) this.guide.load();
    inject(ActivatedRoute).queryParamMap.pipe(takeUntilDestroyed(this.destroy)).subscribe(params => this.boardQuery.set((params.get('q') ?? '').slice(0, 200)));
    effect(() => {
      if (this.boardQuery().trim()) untracked(() => this.loadTasksForSearch());
    });
    // Ohne Anmeldung liefern dieselben Aufrufe die Demo-Daten der Routengruppe (siehe app.routes.ts).
    this.loadFinance();
    this.ticks.changed = () => this.refreshAfterTick();
    this.loadToday();
    this.loadDemoSubscribed();
    onCaptured(['finance'], () => this.loadFinance());
    // Aufgaben aus „+“ können auch im Haushalt oder bei einer Reise landen
    onCaptured(['organisation', 'household', 'travel'], () => {
      this.loadToday();
      this.loadDemoTomorrow();
    });
    // V3: beim echten Konto kommt der Haushalt schon mit „Heute“; die Demo braucht ihre Datenquelle weiter
    if (!this.navigationV3() || !this.live()) this.loadHousehold();
    this.loadTrips();
    if (this.navigationV3()) this.loadDemoTomorrow();
    else this.loadEventsToday();
    if (this.demo) {
      forkJoin({ goals: this.financeApi.goals(financeMonth()), tasks: this.api.tasks() })
        .pipe(takeUntilDestroyed(this.destroy)).subscribe({ next: ({ goals, tasks }) => {
          const goal = goals.find(g => g.title === 'Badmintonschuhe' && g.status === 'ACTIVE');
          const task = tasks.find(t => t.status !== 'DONE' && t.title.toLocaleLowerCase('de').includes('badmintonschuhe'));
          if (goal && task) this.demoPair.set({ goal, task });
        }, error: () => undefined });
    }
    // „Als Nächstes“ und „vorbei“ bleiben aktuell, auch wenn die Seite den ganzen Tag offen ist
    const tick = setInterval(() => this.now.set(new Date()), 60_000);
    this.destroy.onDestroy(() => clearInterval(tick));
  }
  protected readonly amountsHidden = amountsHidden;
  /** V3 › Budgetkarte; ohne Budget und ohne Ausgaben gibt es keine. */
  protected readonly todayBudget = computed<TodayBudget | null>(() => {
    const money = this.money();
    const budget = this.budget();
    return money && (money.set || money.hasData) ? { ...money, spent: budget?.set ? budget.share : 0 } : null;
  });
  /** V3 › Bordkarte: laufende Reisen und solche, die in den nächsten 14 Tagen beginnen. */
  protected readonly nearTrip = computed(() => {
    const trip = this.nextTrip();
    return trip && this.daysUntil(trip) <= HINT_DAYS ? trip : null;
  });
  /** V3 › Gruß mit Vornamen; ohne Namen nur der Gruß. */
  protected readonly greeting = computed(() => {
    const hour = this.now().getHours();
    const first = (this.demo ? 'Sophie' : (this.auth.currentUser()?.name ?? '')).trim().split(/\s+/)[0];
    return `${hour < 11 ? 'Guten Morgen' : hour < 18 ? 'Guten Tag' : 'Guten Abend'}${first ? `, ${first}` : ''}`;
  });
  protected readonly todayIso = computed(() => isoDay(this.now()));
  /** V3 › „Im Blick“: was bald ansteht und der offene Einkauf. Budget und Reise haben eigene Karten. */
  readonly hints = computed(() => {
    const live = this.live();
    const home = this.overview()?.haushalt;
    const next = live ? home?.next_task : demoNextTask(this.household()?.upcoming ?? [], this.now(), this.name());
    // Eine gerade abgehakte Routine steht noch im Tag; ihr nächstes Mal wäre dieselbe Aufgabe ein zweites Mal
    const task = next && !this.allItems.some((r) => r.task?.domain === 'haushalt' && r.task.id === next.id) ? next : null;
    return dayHints(
      {
        today: this.todayIso(),
        shoppingOpen: live ? home?.shopping_open : this.homeCard().shopping,
        deadlines: live ? home?.deadlines : this.household()?.deadlines,
        task,
        payments: this.finance()?.overview?.upcoming,
        documents: live ? this.overview()?.reisen?.documents : [],
      },
      this.demo ? '/demo' : '',
    );
  });
  /** Erst zeigen, wenn alle Quellen da sind – sonst rutscht ein Hinweis nach. */
  readonly hintsLoading = computed(() => (this.finance() === null && !this.financeError()) || this.tripsLoading() || this.todayLoading());
  /** V3 › Morgen (null = lädt noch oder nicht verfügbar). */
  readonly tomorrow = computed(() => {
    if (this.live()) {
      const data = this.overview()?.tomorrow;
      return data ? { rows: tomorrowLinks(data.items), more: data.count - data.items.length } : null;
    }
    const demo = this.demoDay();
    if (!demo) return null;
    return { rows: tomorrowLinks(demoTomorrow(demo.events, demo.tasks, this.household()?.upcoming ?? [], demo.day, this.name(), this.demoSubscribed()), this.demo ? '/demo' : ''), more: 0 };
  });
  private readonly demoDay = signal<{ day: string; events: PersonalEvent[]; tasks: PersonalTask[] } | null>(null);
  /** Demo: Termine des Beispiel-Abos für heute und morgen. */
  private readonly demoSubscribed = signal<SubscribedEventDto[]>([]);
  private loadDemoSubscribed() {
    if (!this.demo) return;
    const now = new Date();
    this.api.subscribedEvents({ start: isoDay(now), end: tomorrowOf(now) })
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({ next: (events) => this.demoSubscribed.set(events), error: () => undefined });
  }
  private loadDemoTomorrow() {
    if (!this.demo) return;
    const day = tomorrowOf(new Date());
    forkJoin({ events: this.api.events({ start: day, end: day }), tasks: this.api.tasks() })
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({ next: ({ events, tasks }) => this.demoDay.set({ day, events, tasks }), error: () => undefined });
  }
  /** Termine von heute (mit Ende) aus der Organisation — Fehler bleiben still, die Karten fallen dann zurück. */
  private loadEventsToday() {
    if (!this.demo && !this.live()) return;
    const now = new Date();
    const day = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    this.api
      .events({ start: day, end: day })
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({ next: (events) => this.eventsToday.set(events), error: () => this.eventsToday.set([]) });
  }
  loadToday(silent = false) {
    this.todayLoading.set(!silent);
    this.todayError.set('');
    if (this.live()) {
      this.todayApi
        .overview(this.navigationV3())
        .pipe(takeUntilDestroyed(this.destroy))
        .subscribe({
          next: (data) => {
            this.overview.set(data);
            this.organisationToday.set(data.organisation);
            this.forgetReopened();
            this.todayLoading.set(false);
          },
          error: () => {
            if (!silent) this.todayError.set('Dein Tag konnte nicht geladen werden.');
            this.todayLoading.set(false);
          },
        });
      return;
    }
    this.api
      .today()
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: (data) => {
          this.organisationToday.set(data);
          this.forgetReopened();
          this.todayLoading.set(false);
        },
        error: () => {
          if (!silent) this.todayError.set('Deine Termine und Aufgaben konnten nicht geladen werden.');
          this.todayLoading.set(false);
        },
      });
  }
  /** Alles, was heute ansteht: überfällig → mit Uhrzeit (chronologisch) → heute ohne Uhrzeit → Sonstiges. */
  get allItems(): TodayRow[] {
    if (this.demo) {
      const org = (this.organisationToday()?.items ?? []).map((item) => ({
        order: todayOrder(item),
        row: <TodayRow>{
          title: item.title,
          mobile: item.title,
          time: item.overdue ? ddmm(item.at.slice(0, 10)) : item.all_day ? 'Heute' : hhmm(item.at),
          note: item.overdue ? 'Überfällig' : item.location || 'Organisation',
          icon: item.kind === 'event' ? 'calendar' : 'check',
          tone: 'organisation',
          source: item,
          late: item.overdue,
          task: organisationTask(item),
        },
      }));
      // Wie beim echten Konto (backend/connections/today.py) gehören die heutigen Haushaltsaufgaben dazu.
      const home = (this.household()?.today ?? []).map((task) => {
        const time = task.due_time ? task.due_time.slice(0, 5) : null;
        return {
          order: task.is_overdue ? `0${task.due_date}` : time ? `1${time}` : `2household${task.id}`,
          row: <TodayRow>{
            title: task.title,
            mobile: task.title,
            time: task.is_overdue && task.due_date ? ddmm(task.due_date) : (time ?? 'Heute'),
            note: task.is_overdue ? 'Haushalt · überfällig' : task.assigned_to_name ? `Haushalt · ${task.assigned_to_name}` : 'Haushalt',
            icon: 'household',
            tone: 'household',
            link: { path: ['/demo/haushalt'], query: { tab: 'aufgaben', task: String(task.id) } },
            late: task.is_overdue,
            task: { domain: 'haushalt', id: task.id, title: task.title, context: '', due_date: task.due_date, due_time: time, can_complete: true },
          },
        };
      });
      const subscribed = this.demoSubscribed().filter((e) => isoDay(new Date(e.starts_at)) === isoDay(this.now()))
        .map((e) => subscribedRow({ id: e.id, title: e.title, context: e.subscription_name, at: e.starts_at, time: e.all_day ? null : hhmm(e.starts_at) }, '/demo'));
      return this.arrange([...org, ...home, ...subscribed]);
    }
    if (!this.live()) return this.boardItems;
    return this.liveRows();
  }
  /** Höchstens fünf Zeilen (Handy: drei); „Alle anzeigen“ klappt den Rest an Ort und Stelle auf. */
  readonly todayExpanded = signal(false);
  private readonly todayLimit =
    typeof matchMedia === 'function' && matchMedia('(max-width: 760px)').matches ? TODAY_ROWS_MOBILE : TODAY_ROWS;
  /** Uhrzeit von heute als „HH:MM“, sonst null (überfällig, ganztägig, Frist). */
  private clockOf(row: TodayRow): string | null {
    return !row.late && /^\d{2}:\d{2}$/.test(row.time) ? row.time : null;
  }
  /** Zeitpunkt einer Zeile mit Uhrzeit; ohne Uhrzeit null. */
  private instant(row: TodayRow): number | null {
    const clock = this.clockOf(row);
    if (clock === null) return null;
    if (row.at) return Date.parse(row.at);
    const at = new Date(this.now());
    return at.setHours(Number(clock.slice(0, 2)), Number(clock.slice(3)), 0, 0);
  }
  /** Abhaken gibt es nur in der neuen Navigation (V3); die bisherige Startseite bleibt, wie sie ist. */
  protected canTick(row: TodayRow): boolean {
    return this.navigationV3() && !!row.task;
  }
  isDone(row: TodayRow): boolean {
    return !!row.task && this.ticks.done().has(taskKey(row.task));
  }
  protected readonly rowKey = rowKey;
  protected readonly tickLabel = tickLabel;
  /** In dieser Sitzung angefasste Aufgaben: Der Server nennt Erledigtes nicht mehr, die Zeile soll aber stehen bleiben. */
  private readonly touched = signal<ReadonlyMap<string, { row: TodayRow; before: string[] }>>(new Map());
  /** Nach dem Antippen: Rückt die Zeile weg oder ist der Haken kurz gesperrt, bekommt er den Fokus zurück. */
  private focusKey: string | null = null;
  @HostListener('focusin', ['$event.target'])
  @HostListener('pointerdown', ['$event.target'])
  protected leaveTask(target: EventTarget | null): void {
    if (this.focusKey && (target as HTMLElement | null)?.closest<HTMLElement>('[data-task]')?.dataset['task'] !== this.focusKey) this.focusKey = null;
  }
  private readonly keepFocus = afterRenderEffect(() => {
    this.plan();
    this.ticks.busy();
    if (!this.focusKey || document.activeElement !== document.body) return;
    const row = [...this.host.nativeElement.querySelectorAll<HTMLElement>('[data-task]')].find((el) => el.dataset['task'] === this.focusKey);
    row?.querySelector<HTMLElement>('app-done-toggle button')?.focus({ preventScroll: true });
  });
  protected toggleTask(row: TodayRow): void {
    const key = rowKey(row);
    const keys = this.allItems.map(rowKey);
    // Was darüber steht, das Nächste zuerst: daran findet die Zeile ihren Platz wieder
    const before = keys.slice(0, keys.indexOf(key)).reverse();
    this.touched.update((all) => new Map([...all].filter(([k]) => k !== key)).set(key, { row, before }));
    this.focusKey = key;
    this.ticks.toggle(row.task!);
  }
  /** Zeilen ordnen. Fehlt Angefasstes in der Antwort, bleibt es genau an seinem Platz – sonst rückte die nächste Aufgabe unter den Finger. */
  private arrange(rows: OrderedRow[]): TodayRow[] {
    const list = rows.sort((a, b) => a.order.localeCompare(b.order)).map((r) => r.row);
    const missing = [...this.touched()].filter(([key]) => !list.some((r) => rowKey(r) === key));
    // Von oben nach unten einsetzen, damit auch mehrere abgehakte Nachbarn ihre Reihenfolge behalten
    for (const [, { row, before }] of missing.sort((a, b) => a[1].before.length - b[1].before.length)) {
      const above = before.map((key) => list.findIndex((r) => rowKey(r) === key)).find((at) => at >= 0) ?? -1;
      list.splice(above + 1, 0, row);
    }
    return list;
  }
  /** Nach dem Abhaken still nachladen: kein Ladezustand, bei einem Fehler bleibt der gezeigte Stand. */
  private refreshAfterTick(): void {
    this.loadToday(true);
    this.loadTrips(true);
    if (this.demo) {
      this.loadHousehold();
      this.loadDemoTomorrow();
    }
  }
  /** Was wieder offen ist, meldet der Server selbst – die Zeile wird nicht mehr festgehalten. */
  private forgetReopened(): void {
    this.touched.update((all) => new Map([...all].filter(([key]) => this.ticks.done().has(key) || this.ticks.busy().has(key))));
  }
  /** Schon vorbei: eine Uhrzeit von heute, die hinter uns liegt (auf die Minute genau). */
  isPast(row: TodayRow): boolean {
    const at = this.instant(row);
    return at !== null && at < new Date(this.now()).setSeconds(0, 0);
  }
  /**
   * Der Tagesplan wird EINMAL je Datenänderung berechnet (computed) statt in jedem Getter bei jedem
   * Change-Detection-Durchlauf neu zu filtern und zu sortieren. Die Getter darunter bleiben die Schnittstelle.
   * Reihenfolge: überfällig → was noch kommt (nach Uhrzeit) → ohne Uhrzeit → schon vorbei.
   */
  private readonly plan = computed(() => {
    const all = this.allItems;
    this.now(); // „vorbei“ hängt an der Uhrzeit
    const late = all.filter((r) => r.late);
    const timed = all.filter((r) => this.clockOf(r) !== null).sort((a, b) => this.instant(a)! - this.instant(b)!);
    const coming = timed.filter((r) => !this.isPast(r));
    const gone = timed.filter((r) => this.isPast(r));
    const untimedAll = all.filter((r) => !r.late && this.clockOf(r) === null);
    // Als Nächstes: der nächste Termin, der heute noch kommt; sonst die erste Aufgabe ohne Uhrzeit; sonst nichts.
    // Gerade Abgehaktes bleibt dort, solange „Rückgängig“ angeboten wird: Ein zweites Antippen träfe sonst die nächste Aufgabe.
    const next = (r: TodayRow) => !this.isDone(r) || rowKey(r) === this.ticks.recent();
    const pick = (rows: TodayRow[]) =>
      rows.find((r) => next(r) && this.clockOf(r) !== null && !this.isPast(r)) ?? rows.find((r) => next(r) && !r.late && !r.background && this.clockOf(r) === null) ?? null;
    // V3: aus dem ganzen Tag gewählt, sonst verdrängen viele überfällige Aufgaben den Termin von heute. Bleibt nur
    // Überfälliges, ist das die nächste Handlung.
    const v3 = this.navigationV3();
    const first = v3 ? (pick([...coming, ...untimedAll]) ?? late.find(next) ?? null) : null;
    const others = late.filter((r) => r !== first);
    const ordered = v3
      ? [...(first ? [first] : []), ...[...others.slice(0, 1), ...coming, ...others.slice(1), ...untimedAll, ...gone].filter((r) => r !== first)]
      : [...late, ...coming, ...untimedAll, ...gone];
    // Erledigtes belegt keinen der Plätze, sonst verschwände Offenes hinter „Alle anzeigen“
    let open = 0;
    const short = ordered.filter((r) => this.isDone(r) || open++ < this.todayLimit);
    const items = this.todayExpanded() ? ordered : short;
    const lead = v3 ? first : pick(items);
    // Verglichen wird über einen festen Schlüssel, nicht über das Objekt: die Zeilen werden je Abruf neu gebaut.
    const key = lead ? rowKey(lead) : null;
    const rest = items.filter((r) => !r.late && rowKey(r) !== key);
    return {
      items,
      hidden: ordered.length - short.length,
      overdue: items.filter((r) => r.late && rowKey(r) !== key),
      lead,
      rest,
      later: rest.filter((r) => this.clockOf(r) !== null && !this.isPast(r)),
      untimed: rest.filter((r) => this.clockOf(r) === null),
      past: rest.filter((r) => this.isPast(r)),
    };
  });
  get items(): TodayRow[] {
    return this.plan().items;
  }
  get hiddenToday(): number {
    return this.plan().hidden;
  }
  /** Überfälliges steht als eigene Gruppe oben — sichtbar, aber nicht „als Nächstes“. */
  get overdue(): TodayRow[] {
    return this.plan().overdue;
  }
  get lead(): TodayRow | null {
    return this.plan().lead;
  }
  /** Alles Übrige (ohne Überfälliges und ohne „Als Nächstes“). */
  get rest(): TodayRow[] {
    return this.plan().rest;
  }
  /** „Dein Start mit Lumiknot“ (21.11.2026, ersetzt „Erste Schritte“): die vier Bereiche mit ihrem Stand aus echten Daten
   * (GuideService); weg, sobald alle eingerichtet sind oder die Person die Karte ausblendet (im Konto gespeichert). */
  readonly guide = inject(GuideService);
  readonly startRows = computed<StartRow[] | null>(() => {
    if (!this.live()) return null;
    const status = this.guide.status();
    if (!status || status.dismissed.includes('start')) return null;
    const rows = GUIDE_AREAS.map((area) => {
      const steps = status.areas[area] as unknown as Record<string, unknown>;
      const next = START_NEXT[area].find(([key]) => steps[key] !== true)?.[1] ?? '';
      return { area, label: GUIDE_LABEL[area], done: this.guide.doneCount(area), total: 3, setUp: this.guide.isSetUp(area), next, path: this.domainPath(area) };
    });
    return rows.every((r) => r.setUp) ? null : rows;
  });
  /** Finanzen-Karte weglassen, solange die Start-Übersicht steht und es weder Budget noch Ausgaben gibt. */
  readonly moneyCoveredByStart = computed(() => {
    const f = this.guide.status()?.areas.finanzen;
    return !!this.startRows() && !!f && !f.budget && !f.transaction;
  });
  /** „Demnächst“ (ersetzt die Bereichskacheln): die nächste Reise und die nächste Frist im Haushalt, je mit Weg dorthin. */
  readonly soonLoading = computed(() => (this.household() === null && !this.householdError()) || this.tripsLoading());
  readonly soon = computed(() => {
    const rows: { key: string; tone: string; icon: IconName; when: string; area: string; title: string; meta: string; path: string; query: Record<string, string | number> }[] = [];
    const trip = this.nextTrip();
    if (trip) {
      const open = [
        ...(trip.tasks_open ? [`${trip.tasks_open} ${trip.tasks_open === 1 ? 'Aufgabe' : 'Aufgaben'} offen`] : []),
        ...(trip.packing_total ? [`${trip.packing_packed} / ${trip.packing_total} gepackt`] : []),
      ];
      rows.push({ key: 'trip', tone: 'travel', icon: 'travel', when: ddmm(trip.start_date), area: 'Reisen', title: place(trip), meta: [this.tripDaysUntilLabel(trip), ...open].join(' · '), path: this.travelPath(), query: { trip: trip.id } });
    }
    const deadline = (this.household()?.deadlines ?? []).find((d) => d.days > 0 && d.days <= FOR_YOU_DAYS);
    if (deadline) {
      rows.push({
        key: 'deadline', tone: 'household', icon: deadline.kind === 'vertrag' ? 'finance' : 'device', when: shortDay(deadline.date), area: 'Haushalt', title: deadline.name,
        meta: `${DEADLINE_LABEL[deadline.art] ?? 'Frist'} · in ${deadline.days} ${deadline.days === 1 ? 'Tag' : 'Tagen'}`,
        path: this.domainPath('haushalt'), query: deadline.kind === 'vertrag' ? { bereich: 'vertraege' } : { tab: 'inventar' },
      });
    }
    return rows;
  });
  /** Budget: die eine Zahl aus Finanzen, die man täglich wissen will — aus dem echten Monatsstand. */
  readonly budget = computed(() => {
    const f = this.finance();
    if (!f) return null;
    if (f.available === null || f.total === null) return { set: false as const, hasData: f.has_data, spent: euros(f.expenses) };
    const over = f.available.startsWith('-');
    const total = Number(f.total) || 0;
    const spent = Math.max(0, total - Number(f.available));
    return {
      set: true as const,
      over,
      value: over ? `${euros(f.available.slice(1))} über dem Budget` : `${euros(f.available)} übrig`,
      of: `von ${euros(f.total)} im ${new Intl.DateTimeFormat('de-DE', { month: 'long' }).format(this.now())}`,
      share: total ? Math.min(100, Math.round((spent / total) * 100)) : 0,
    };
  });
  /**
   * Finanzen-Karte: „Noch verfügbar“ als die eine große Zahl, dazu ein Tagessatz für den Rest des Monats und die
   * Ausgabenkurve — alles aus dem echten Monatsstand (Server) und den echten Transaktionen. Ohne Monatsbudget gibt es
   * keinen Tagessatz und keine Tempo-Linie, nur die Ausgaben.
   */
  readonly money = computed(() => {
    const f = this.finance();
    if (!f) return null;
    const month = f.month || financeMonth();
    const total = f.total === null ? null : Number(f.total) || null;
    const curve = spendCurve(this.transactions() ?? [], month, total === null ? null : spendingBudget(total, f.saved), this.now());
    const monthDate = new Date(`${month}-01T12:00`);
    const monthName = new Intl.DateTimeFormat('de-DE', { month: 'long' }).format(Number.isNaN(monthDate.getTime()) ? this.now() : monthDate);
    const left = daysLeft(curve, this.now());
    const available = f.available === null ? null : Number(f.available);
    const perDay = available !== null && available > 0 && left > 0 ? amountsHidden() ? MASKED_AMOUNT : eurRound(Math.floor(available / left)) /* abgerundet wie im Finanzen-Tab: nie mehr versprechen, als da ist */ : null;
    return {
      set: f.available !== null && f.total !== null,
      hasData: f.has_data,
      over: available !== null && available < 0,
      amount: f.available === null ? euros(f.expenses) : euros(f.available.replace('-', '')),
      of: f.total === null ? '' : euros(f.total),
      monthName,
      left,
      perDay,
      curve: this.transactions() === null ? null : curve,
      label: `Ausgaben im ${monthName}${curve.series.length ? `: bisher ${euros(f.spent ?? f.expenses)}` : ''}${total ? ` von ${euros(f.total)} Budget` : ''}`,
    };
  });
  /** Nächste Reise als eigene Kachel: Countdown, Zeitraum und Stand der Vorbereitung (Packliste, Aufgaben). */
  readonly tripCard = computed(() => {
    const trip = this.nextTrip();
    if (!trip) return null;
    const days = this.daysUntil(trip);
    const start = new Date(`${trip.start_date}T12:00`);
    const sameMonth = trip.end_date?.slice(0, 7) === trip.start_date?.slice(0, 7);
    const dates =
      !trip.end_date || trip.start_date === trip.end_date ? shortDay(trip.start_date)
      : sameMonth && !Number.isNaN(start.getTime()) ? `${start.getDate()}.–${shortDay(trip.end_date)}`
      : `${shortDay(trip.start_date)} – ${shortDay(trip.end_date)}`;
    return {
      title: place(trip),
      days,
      when: this.tripDaysUntilLabel(trip),
      dates,
      tasks: trip.tasks_open ? `${trip.tasks_open} ${trip.tasks_open === 1 ? 'Aufgabe' : 'Aufgaben'} offen` : '',
      packing: trip.packing_total ? `${trip.packing_packed} / ${trip.packing_total} gepackt` : '',
      share: trip.packing_total ? Math.round((trip.packing_packed / trip.packing_total) * 100) : null,
      query: { trip: trip.id },
    };
  });
  /** Haushalt-Kachel: die nächste Frist (aus „Demnächst“) und der offene Einkauf. */
  readonly homeCard = computed(() => {
    const deadline = this.soon().find((r) => r.key === 'deadline') ?? null;
    const shopping = this.household()?.shopping?.open_items ?? this.household()?.open_shopping_items ?? 0;
    return { deadline, shopping };
  });
  /** Tagesplan-Gruppen unter „Als Nächstes“: später heute (mit Uhrzeit), ohne Uhrzeit, schon vorbei. */
  get later(): TodayRow[] {
    return this.plan().later;
  }
  get untimed(): TodayRow[] {
    return this.plan().untimed;
  }
  get past(): TodayRow[] {
    return this.plan().past;
  }
  /** Kennzahl „Heute“ im Überblick-Band: was heute noch offen ist und was überfällig ist — aus dem Tagesplan. */
  readonly todayStats = computed(() => {
    const all = this.allItems;
    this.now();
    return { open: all.filter((i) => !i.late && !i.background && !this.isDone(i) && !this.isPast(i)).length, late: all.filter((i) => i.late && !this.isDone(i)).length };
  });
  /** Welche der beiden „Demnächst“-Kacheln fehlen (Reise / Frist) — dort steht ein ehrlicher Leerzustand mit Weg. */
  readonly soonHas = computed(() => {
    const rows = this.soon();
    return { trip: rows.some((r) => r.key === 'trip'), deadline: rows.some((r) => r.key === 'deadline') };
  });
  /** Letzte Buchungen (höchstens vier) aus dem echten Monatsstand: Notiz oder Kategorie, Datum, Betrag mit Vorzeichen. */
  readonly ledger = computed(() => {
    const f = this.finance();
    if (!f) return null;
    // Ältere oder knappe Antworten können ohne Kategorien/Buchungen kommen — dann eben eine leere Liste
    const names = new Map((f.categories ?? []).filter((c) => c.id !== null).map((c) => [c.id, c.name]));
    return (f.recent ?? []).slice(0, 4).map((t) => {
      const income = t.type === 'INCOME';
      const category = names.get(t.category) ?? (income ? 'Einnahme' : 'Ausgabe');
      return {
        id: t.id,
        title: t.note?.trim() || category,
        meta: `${t.note?.trim() ? `${category} · ` : ''}${ddmm(t.date)}`,
        amount: `${income ? '+' : '−'} ${euros(t.amount.replace('-', ''))}`,
        income,
      };
    });
  });
  /** Eine Zeile unter der Begrüßung: Datum und Stand des Tages — nur aus echten Zahlen. */
  /** Zeile unter der Begrüßung — ohne Datum (steht schon in der Kopfzeile), nur was heute ansteht. */
  get dayLine(): string {
    if (this.todayLoading() || this.todayError()) return '';
    const open = this.allItems.filter((i) => !i.late && !i.background && !this.isDone(i) && !this.isPast(i)).length;
    const late = this.allItems.filter((i) => i.late && !this.isDone(i)).length;
    if (!open && !late) return this.dayIncomplete() ? '' : 'Heute ist nichts mehr offen';
    const head = open ? `${open} ${open === 1 ? 'Punkt' : 'Punkte'} heute` : 'Heute ist nichts mehr geplant';
    return `${head}${late ? `, ${late} überfällig` : ''}`;
  }
  /** Bereich als Wort am Zeilenende — damit jede Zeile ohne Farbe verständlich ist. */
  areaOf(row: TodayRow): string {
    if (row.note.startsWith('Haushalt') || row.tone === 'household') return 'Haushalt';
    return AREA_LABEL[row.tone] ?? 'Organisation';
  }
  /** Bereichs-Symbol wie in der Navigation — dasselbe Zeichen, dieselbe Farbe, damit man den Bereich wiedererkennt. */
  areaIcon(tone: string): IconName {
    return AREA_ICON[tone] ?? 'calendar';
  }
  /** Hinweis unter dem Titel: zuerst der Bereich als Wort („Organisation · Praxis Dr. Weber“), dann der Rest des
   * Hinweises ohne Doppelungen — kein zweites „Organisation“, kein „überfällig“ (das sagt schon die Gruppe). */
  hintOf(row: TodayRow): string {
    const area = this.areaOf(row);
    const rest = row.note
      .split(' · ')
      .map((part) => part.trim())
      .filter((part) => part && part !== area && !/^überfällig$/i.test(part));
    // Vorn, weil das Ende der Zeile am Handy abgeschnitten wird
    const locked = this.canTick(row) && !row.task!.can_complete ? ['nur ansehen'] : [];
    return [area, ...locked, ...rest].join(' · ');
  }
  /** „in 40 Min.“ / „in 2 Std.“ für eine Uhrzeit von heute, die noch kommt — sonst nichts (nie geraten). */
  until(row: TodayRow): string {
    const at = this.instant(row);
    if (at === null) return '';
    const minutes = Math.round((at - this.now().getTime()) / 60_000);
    if (minutes <= 0) return '';
    if (minutes < 60) return `in ${minutes} Min.`;
    const hours = Math.round(minutes / 60);
    return `in ${hours} Std.`;
  }
  /** Alle Bereiche in einer Liste: Überfälliges zuerst, dann nach Uhrzeit, Ganztägiges und Fristen danach. */
  private readonly liveRows = computed<TodayRow[]>(() => {
    const data = this.overview();
    const rows: OrderedRow[] = [];
    for (const item of this.organisationToday()?.items ?? []) {
      // Ein mehrtägiger Termin von gestern hat heute keine Uhrzeit mehr
      const timed = !item.overdue && !item.all_day && !(data && isoDay(new Date(item.at)) < data.date);
      rows.push({
        order: item.overdue ? `0${item.at}` : timed ? `1${hhmm(item.at)}` : '2',
        row: {
          title: item.title,
          mobile: item.title,
          time: item.overdue
            ? new Date(item.at).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit' })
            : timed
              ? hhmm(item.at)
              : 'Heute',
          note: item.overdue ? 'Überfällig' : item.location || 'Organisation',
          icon: (item.kind === 'event' ? 'calendar' : 'check') as IconName,
          tone: 'organisation',
          source: item,
          late: item.overdue,
          task: organisationTask(item),
        },
      });
    }
    rows.push(...(data?.subscribed ?? []).map((event) => subscribedRow(event)));
    for (const task of data?.haushalt?.tasks ?? []) {
      rows.push({
        order: task.overdue ? `0${task.due_date}` : task.due_time ? `1${task.due_time}` : '2',
        row: {
          title: task.title,
          mobile: task.title,
          time: task.overdue ? ddmm(task.due_date) : (task.due_time ?? 'Heute'),
          note: task.overdue
            ? 'Haushalt · überfällig'
            : task.mine
              ? 'Haushalt · du bist dran'
              : 'Haushalt · noch niemand zugeteilt',
          icon: 'household',
          tone: 'household',
          link: { path: ['/haushalt'], query: { tab: 'aufgaben', task: task.id } },
          late: task.overdue,
          task: { ...task, domain: 'haushalt', context: '', can_complete: task.can_complete !== false },
        },
      });
    }
    for (const event of data?.reisen?.events ?? []) {
      const time = event.time === undefined ? hhmm(event.at) : event.time;
      // „Ortszeit“ vorn: Auf dem Handy wird das Ende der Zeile abgeschnitten
      const note = [event.local ? 'Ortszeit' : '', event.trip_title, event.location].filter(Boolean).join(' · ');
      rows.push({
        order: time ? `1${time}` : '2',
        row: {
          title: event.title,
          mobile: event.title,
          time: time ?? 'Heute',
          at: event.at,
          note: event.reminder ? `Deine Erinnerung · ${event.trip_title}` : note,
          // Travel R6: eigene Erinnerungen am Hinweis erkennbar (Symbol bleibt das des Bereichs), sie führen in die
          // Vorbereitung, wo sie stehen
          icon: 'travel',
          tone: 'travel',
          link: { path: ['/reisen'], query: event.reminder ? { trip: event.trip_id, tab: 'planung' } : { trip: event.trip_id } },
        },
      });
    }
    // O2/R4: fällige Reiseaufgaben gehören wie Haushaltsaufgaben in das eine „Heute“.
    for (const task of data?.reisen?.tasks ?? []) {
      rows.push({
        order: task.overdue ? `0${task.due_date}` : task.due_time ? `1${task.due_time}` : '2',
        row: {
          title: task.title,
          mobile: task.title,
          time: task.overdue ? ddmm(task.due_date) : (task.due_time ?? 'Heute'),
          note: task.overdue ? `${task.trip_title} · überfällig` : task.trip_title,
          icon: 'travel',
          tone: 'travel',
          link: { path: ['/reisen'], query: { trip: task.trip_id, tab: 'planung' } },
          late: task.overdue,
          task: { ...task, domain: 'reisen', context: task.trip_title, can_complete: task.can_complete !== false },
        },
      });
    }
    // Nur Fristen, die HEUTE enden — spätere stehen unter „Für dich“, nicht in der Tagesliste.
    for (const deadline of (data?.haushalt?.deadlines ?? []).filter((d) => d.days === 0)) {
      rows.push({
        order: '3',
        row: {
          title: deadline.title,
          mobile: deadline.title,
          time: 'Heute',
          note: 'Frist · Haushalt',
          icon: 'device',
          tone: 'household',
          link: { path: ['/haushalt'], query: deadline.art === 'kuendigung' || deadline.art === 'laufzeit' ? { bereich: 'vertraege' } : { tab: 'inventar' } },
        },
      });
    }
    return this.arrange(rows);
  });
  openItem(item: TodayRow) {
    if (this.live() && item.link)
      this.router.navigate(item.link.path, { queryParams: item.link.query });
    else if (this.live() && item.source)
      this.router.navigate(['/organisation'], {
        queryParams: { kind: item.source.kind, id: item.source.id },
      });
    else if (this.demo && item.link)
      this.router.navigate(item.link.path, { queryParams: item.link.query });
    else if (this.demo && item.source)
      this.router.navigate(['/demo/organisation'], {
        queryParams: { kind: item.source.kind, id: item.source.id },
      });
    else this.detail.set(item.title);
  }
  showDay() {
    if (this.live()) this.router.navigateByUrl('/organisation');
    else if (this.demo) this.router.navigateByUrl('/demo/organisation');
    else this.detail.set('Dein Tag');
  }

  readonly name = computed(() =>
    this.demo ? 'Sophie' : this.auth.currentUser()?.name || 'Sophie',
  );
  readonly date = new Intl.DateTimeFormat('de-DE', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  }).format(new Date());
  readonly detail = signal('');
  readonly boardItems: TodayRow[] = [
    {
      title: 'Yoga',
      mobile: 'Yoga',
      time: '08:00',
      note: 'Zeit für dich · 45 Minuten',
      icon: 'leaf',
      tone: 'finance',
    },
    {
      title: 'Arzttermin',
      mobile: 'Arzttermin',
      time: '10:30',
      note: 'Stadtpraxis',
      icon: 'calendar',
      tone: 'organisation',
    },
    {
      title: 'Waschmaschine starten',
      mobile: 'Wäsche waschen',
      time: '15:00',
      note: 'Haushalt',
      icon: 'household',
      tone: 'household',
    },
    {
      title: 'Familienessen',
      mobile: 'Familienessen',
      time: '19:00',
      note: 'Gemeinsam zu Hause',
      icon: 'people',
      tone: 'family',
    },
  ];
  daysUntil(trip: Trip): number {
    return Math.round((new Date(`${trip.start_date}T00:00`).getTime() - new Date(new Date().toDateString()).getTime()) / 86_400_000);
  }
  tripDaysUntilLabel(trip: Trip): string {
    const days = this.daysUntil(trip);
    if (days < 0) return 'Gerade unterwegs';
    if (days === 0) return "Heute geht's los";
    return days === 1 ? 'in 1 Tag' : `in ${days} Tagen`;
  }
  /** Seitentitel: der Tag („Freitag, 18. Dezember“) statt einer Begrüßung (docs/audits/UNSLOP_AUDIT_2026-12-18.md). */
  readonly title = new Intl.DateTimeFormat('de-DE', { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date());
  readonly travelPath = computed(() => (this.live() ? '/reisen' : '/demo/reisen'));
  readonly organisationPath = computed(() =>
    this.live() ? '/organisation' : '/demo/organisation',
  );
  domainPath(area: string) {
    return `${this.demo ? '/demo' : ''}/${area}`;
  }
}
