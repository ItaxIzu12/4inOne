import { GlobalSearch } from '../shared/features/global-search/global-search';
import { ErrorNoticeDirective } from '../shared/ui/error-notice/error-notice';
import { Component, DestroyRef, input, output, ElementRef, HostListener, Injector, afterNextRender, computed, inject, signal, viewChild } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { TRAVEL_SUBPAGES, travelSectionFor } from '../features/travel/shared/travel-subnav';
import { FINANCE_SUBPAGES } from '../features/finance/shared/finance-subpages';
import { HOUSEHOLD_SUBPAGES } from '../features/household/shared/household-subpages';
import { ORGANIZATION_SUBPAGES } from '../features/organization/shared/organization-subpages';
import { IsActiveMatchOptions, NavigationEnd, Router, RouterLink, RouterLinkActive } from '@angular/router';
import { BRAND, BRAND_SECTIONS, BrandContext, brandAreaForUrl } from '../core/brand/brand.config';
import { filter } from 'rxjs';
import { AuthService } from '../core/auth/auth.service';
import { THEME_OPTIONS, ThemeService } from '../core/theme/theme.service';
import { BackToTop } from './back-to-top/back-to-top';
import { BetaFeedbackDialog } from '../shared/features/beta-feedback/beta-feedback-dialog';
import { BetaFeedbackInfo, BetaFeedbackService } from '../shared/features/beta-feedback/beta-feedback.service';
import { Brand } from '../shared/ui/brand/brand';
import { AppIcon, IconName } from '../shared/ui/icons/app-icon';
import { IconInfo } from '../shared/ui/icons/icon-info';
import { IconLegal } from '../shared/ui/icons/icon-legal';
import { IconLogout } from '../shared/ui/icons/icon-logout';
import { IconProfile } from '../shared/ui/icons/icon-profile';
import { IconSettings } from '../shared/ui/icons/icon-settings';
import { IconTwoFactor } from '../shared/ui/icons/icon-two-factor';
import { NotificationBell } from './notification-bell/notification-bell';
import { DEMO_ONLY } from '../core/demo-only';
import { NavigationV3 } from '../shared/features/navigation/navigation-v3';
import { FavoritesService } from '../shared/features/navigation/favorites.service';
import { PrimaryTarget, appPath, entryForUrl, primaryForUrl } from '../shared/features/navigation/directory';
import { QuickAdd } from '../shared/features/navigation/quick-add';
import { CaptureDialog } from '../features/capture/capture-dialog';

/** Gemeinsam für alle Shell-Instanzen (siehe AppShell.flyoutDismissed): geschlossen und an welchem Bereich. */
const FLYOUT_STATE = { dismissed: signal(false), closedAt: null as string | null };
/** Bereichskennung eines Eintrags der Seitenleiste (data-domain des Bereichs-Links). */
function areaOf(item: HTMLElement): string | null {
  return item.querySelector<HTMLElement>(':scope > a')?.dataset['domain'] ?? null;
}
const RAIL_KEY = '4io-seitenleiste';
const matchWide = () => typeof window !== 'undefined' && window.matchMedia?.('(min-width: 1600px)').matches === true;
function readRailChoice(): 'rail' | 'wide' | null {
  try {
    const v = localStorage.getItem(RAIL_KEY);
    return v === 'rail' || v === 'wide' ? v : null;
  } catch {
    return null;
  }
}
/** Ein Eintrag im Untermenü der Seitenleiste. */
interface SubpageLink {
  label: string;
  icon: IconName;
  path: string;
  query: Record<string, string> | null;
  active: boolean;
}

@Component({
  selector: 'app-shell',
  standalone: true,
  imports: [CaptureDialog, GlobalSearch, ErrorNoticeDirective, RouterLink, RouterLinkActive, BackToTop, BetaFeedbackDialog, Brand, AppIcon, NotificationBell, IconInfo, IconLegal, IconLogout, IconProfile, IconSettings, IconTwoFactor],
  templateUrl: './app-shell.html',
  styleUrls: ['./app-shell.scss', './app-shell-late.scss', './app-shell-nav.scss', './app-shell-v3.scss'],
})
export class AppShell {
  protected readonly homeLabel = BRAND.a11y.homeLink;
  /** Testversion nur mit Demo (GitHub Pages): keine Wege zu Anmeldung/Registrierung. */
  protected readonly demoOnly = DEMO_ONLY;
  /** Auf der Startseite filtert die Suche live (dashboardQuery); überall sonst führt Enter dorthin. */
  /** Genau ein aktiver Navigationspunkt: Start nur auf der Startseite selbst, ein Bereich auch auf seinen Unterseiten
   * (?tab=…, ?trip=…) — Query-Parameter zählen dabei nie mit. */
  protected readonly startMatch: IsActiveMatchOptions = { paths: 'exact', queryParams: 'ignored', fragment: 'ignored', matrixParams: 'ignored' };
  protected readonly areaMatch: IsActiveMatchOptions = { paths: 'subset', queryParams: 'ignored', fragment: 'ignored', matrixParams: 'ignored' };
  readonly dashboardHeader = input(false);
  readonly dashboardQuery = output<string>();
  /** Vorbelegung des Suchfelds, z. B. ein von einer anderen Seite mitgebrachter Suchbegriff. */
  readonly searchValue = input('');
  private readonly today = new Date();
  /** Datum in der Kopfzeile: Wochentag klein darüber, Datum darunter (z. B. „Montag“ / „5. Oktober 2026“). */
  readonly todayWeekday = new Intl.DateTimeFormat('de-DE', { weekday: 'long' }).format(this.today);
  readonly todayDate = new Intl.DateTimeFormat('de-DE', { day: 'numeric', month: 'long', year: 'numeric' }).format(this.today);
  readonly todayShort = new Intl.DateTimeFormat('de-DE', { weekday: 'short', day: 'numeric', month: 'short' }).format(this.today);
  readonly todayIso = `${this.today.getFullYear()}-${String(this.today.getMonth() + 1).padStart(2, '0')}-${String(this.today.getDate()).padStart(2, '0')}`;
  private readonly topbar = viewChild<ElementRef<HTMLElement>>('topbar');
  private readonly destroyRef = inject(DestroyRef);

  constructor() {
    // Zurück-Taste bei offener Auswahl: die nächste Seite beginnt ohne sie.
    this.destroyRef.onDestroy(() => this.quickAdd.open.set(false));
    // Die globale Kopfzeile ist je nach Breite und Demo-Hinweis unterschiedlich hoch (Suchfeld in eigener Zeile).
    // Ihre echte Höhe steht in --shell-header-height, damit feststehende Seitenköpfe (domain-layout) direkt
    // darunter andocken statt darunter zu verschwinden.
    afterNextRender(() => {
      const bar = this.topbar()?.nativeElement;
      if (!bar || typeof ResizeObserver === 'undefined') return;
      const apply = () => this.host.nativeElement.style.setProperty('--shell-header-height', `${Math.round(bar.getBoundingClientRect().height)}px`);
      apply();
      const observer = new ResizeObserver(apply);
      observer.observe(bar);
      this.destroyRef.onDestroy(() => observer.disconnect());
    });
  }
  /** O4 (22.11.2026): Suche über alle Bereiche in der Kopfzeile wieder an – Treffer kommen vom Server
   * (backend/connections/search.py), ⌘K/Strg+K springt hinein (app-global-search). */
  readonly searchEnabled = true;

  readonly auth = inject(AuthService);
  /** Hell, Dunkel oder System – im Profilmenü für alle, auch in der Demo (die Einstellungsseite braucht ein Konto). */
  protected readonly theme = inject(ThemeService);
  protected readonly themeOptions = THEME_OPTIONS;
  private router = inject(Router);
  // Eigenes Signal statt nur auth.isAuthenticated(): wer über "Lumiknot entdecken" (Onboarding) oder einen
  // direkten Link auf eine öffentliche Vorschau-Route (siehe app.routes.ts) navigiert, sieht dort Demo-Daten,
  // auch während die eigene Sitzung (Token im Speicher) weiterhin angemeldet bleibt — der Demo-Hinweis unten
  // muss sich deshalb nach der tatsächlich angezeigten Route richten, nicht nur nach dem Anmeldestatus.
  private readonly currentUrl = toSignal(
    this.router.events.pipe(filter((event): event is NavigationEnd => event instanceof NavigationEnd)),
    { initialValue: null },
  );
  // Die explizite Demo-URL bestimmt den Modus, auch bei bestehender Anmeldung.
  readonly isDemoRoute = computed(() => {
    const url = (this.currentUrl()?.urlAfterRedirects ?? this.router.url).split('?')[0].split('#')[0];
    return url === '/demo' || url.startsWith('/demo/');
  });
  /** Bereich der aktuellen Seite für das Logo (docs/LOGO_USAGE.md): dort bleibt das passende Element voll. */
  readonly brandContext = computed<BrandContext>(() => {
    return brandAreaForUrl(this.currentUrl()?.urlAfterRedirects ?? this.router.url);
  });
  readonly name = computed(() => this.isDemoRoute() ? 'Sophie' : this.auth.currentUser()?.name || 'Mein Konto');
  /** „Mira Neu“ → „MN“, „Sophie“ → „S“. */
  readonly initials = computed(() => {
    const words = this.name().trim().split(/\s+/).filter(Boolean);
    return ((words[0]?.[0] ?? '') + (words.length > 1 ? words[words.length - 1][0] : '')).toUpperCase() || '?';
  });
  /** Kleine Zeile unter dem Namen im Profil-Knopf. */
  readonly accountHint = computed(() => (this.isDemoRoute() ? 'Vorschau' : 'Mein Konto'));
  /** Unterseiten des aktiven Bereichs in der Seitenleiste (Desktop) – bisher nur Reisen (Reisen V2 Stufe 3). */
  readonly travelSubpages = computed(() => {
    if (this.brandContext() !== 'travel') return [];
    const base = this.isDemoRoute() ? '/demo/reisen' : '/reisen';
    const active = travelSectionFor(this.currentUrl()?.urlAfterRedirects ?? this.router.url);
    return TRAVEL_SUBPAGES.map((page) => ({ ...page, path: page.path ? `${base}/${page.path}` : base, active: page.path === active }));
  });
  /** Neue Navigation Heute · Plan · Alles · + (D42), siehe shared/features/navigation. */
  protected readonly navigationV3 = inject(NavigationV3).enabled;
  protected readonly quickAdd = inject(QuickAdd);
  private readonly favoriteStore = inject(FavoritesService);
  private readonly url = computed(() => this.currentUrl()?.urlAfterRedirects ?? this.router.url);
  /** Drei Ziele. `current` ist der Wert für aria-current: „page“ genau dort, „true“ auf einer Seite darunter. */
  protected readonly primary = computed(() => {
    const demo = this.isDemoRoute();
    const here = primaryForUrl(this.url());
    const link = (target: PrimaryTarget, label: string, icon: IconName, path: string) => ({
      target, label, icon, path: appPath(path, demo),
      current: here.target !== target ? null : here.exact ? 'page' : 'true',
    });
    return [link('today', 'Heute', 'home', ''), link('plan', 'Plan', 'calendar', 'plan'), link('all', 'Alles', 'grid', 'alles')];
  });
  protected readonly favorites = computed(() => {
    const demo = this.isDemoRoute();
    const active = primaryForUrl(this.url()).target === 'all' ? entryForUrl(this.url())?.key : undefined;
    return this.favoriteStore.entries(demo).map((entry) => ({
      ...entry, path: appPath(entry.path, demo), active: entry.key === active,
      // Kennung der Bereichsfarben in dieser Hülle: Organisation heißt hier wie ihr Symbol
      domain: entry.area === 'organization' ? 'calendar' : entry.area,
    }));
  });
  /** Genau ein aktiver Punkt: in der Seitenleiste hat der passende Favorit Vorrang vor „Alles“. */
  protected readonly favoriteActive = computed(() => this.favorites().some((entry) => entry.active));
  readonly links = computed(() => {
    const live = !this.isDemoRoute();
    const base = live ? '/' : '/demo';
    // Bereiche aus der Brand-Registry (core/brand/brand.config.ts): Name, Symbol und Pfad an einer Stelle.
    return [BRAND.areas.global, ...BRAND_SECTIONS].map((area) => ({
      label: area.label,
      icon: area.icon, // BrandIcon ⊂ IconName, vom Typprüfer gesichert
      path: area.route ? `${base === '/' ? '' : base}/${area.route}` : base,
    }));
  });
  /**
   * Untermenü je Bereich (Seitenleiste, 18.12.2026): erscheint beim Darüberfahren oder mit der Tastatur neben dem
   * Bereich, damit eine Unterseite ohne Umweg über die Übersicht erreichbar ist. Quelle sind die Reiterlisten der
   * Bereiche (…/shared/*-subpages), die Bereiche reagieren auf ?tab=.
   */
  readonly areaMenus = computed<Record<string, SubpageLink[]>>(() => {
    const url = this.currentUrl()?.urlAfterRedirects ?? this.router.url;
    const [path, query = ''] = url.split('#')[0].split('?');
    const tab = new URLSearchParams(query).get('tab');
    const byIcon = new Map(this.links().map((l) => [l.icon as string, l.path]));
    const tabs = (icon: string, list: readonly { key: string; label: string; icon?: IconName }[]): SubpageLink[] => {
      const base = byIcon.get(icon) ?? '';
      const here = path === base;
      return list.map((t, i) => ({
        label: t.label,
        icon: t.icon ?? 'home',
        path: base,
        query: { tab: t.key },
        active: here && (tab === t.key || (!tab && i === 0)),
      }));
    };
    const travelBase = byIcon.get('travel') ?? '';
    const travelActive = travelSectionFor(url);
    const menus: Record<string, SubpageLink[]> = {
      finance: tabs('finance', FINANCE_SUBPAGES),
      household: tabs('household', HOUSEHOLD_SUBPAGES),
      calendar: tabs('calendar', ORGANIZATION_SUBPAGES),
      travel: TRAVEL_SUBPAGES.map((p) => ({
        label: p.label,
        icon: p.icon,
        path: p.path ? `${travelBase}/${p.path}` : travelBase,
        query: null,
        active: p.path === travelActive,
      })),
    };
    // Kein Untermenü für den Bereich, in dem man gerade ist (19.12.2026): dort stehen dieselben Unterseiten schon als
    // Reiter auf der Seite (Reisen bei breiter Leiste eingerückt darunter) – doppelt wäre nur Rauschen.
    const current = travelActive !== null ? 'travel' : [...byIcon].find(([, base]) => base && path === base)?.[0];
    if (current) delete menus[current];
    return menus;
  });
  /** Untermenü unter dem Bereich in die Höhe des Bereichs legen (die Leiste scrollt selbst, daher fest positioniert). */
  placeFlyout(event: Event) {
    const item = event.currentTarget as HTMLElement;
    const rect = item.getBoundingClientRect();
    const edge = item.closest('.sidebar')?.getBoundingClientRect().right ?? rect.right;
    item.style.setProperty('--fly-top', `${Math.round(rect.top)}px`);
    item.style.setProperty('--fly-left', `${Math.round(edge)}px`);
    // Fokuswechsel innerhalb desselben Bereichs (z. B. nach Escape zurück auf das Symbol) öffnet nicht wieder
    const from = (event as FocusEvent).relatedTarget as Node | null;
    if (event.type === 'focusin' && from && item.contains(from)) return;
    // Maus noch auf dem Bereich, an dem geschlossen wurde (Chrome meldet nach dem Seitenaufbau ein neues Betreten)
    if (event.type === 'pointerenter' && FLYOUT_STATE.closedAt === areaOf(item)) return;
    this.reopenFlyouts();
  }
  /** Maus verlässt den Bereich, an dem geschlossen wurde: beim nächsten Darüberfahren öffnet das Untermenü wieder. */
  leaveFlyout(event: Event) {
    if (FLYOUT_STATE.closedAt === areaOf(event.currentTarget as HTMLElement)) this.reopenFlyouts();
  }
  /** Ein Klick (Bereich oder Unterseite gewählt) schließt das Untermenü – man will dorthin, nicht weiter wählen. */
  closeFlyoutAfterClick(event: Event) {
    // Klick auf eine Unterseite: die Maus steht danach über dem Inhalt, jeder Bereich darf beim Darüberfahren wieder öffnen.
    // Klick auf das Bereichssymbol: die Maus steht noch darauf, dieser Bereich bleibt zu, bis sie ihn verlässt.
    const inMenu = (event.target as HTMLElement).closest('.flyout');
    this.closeFlyouts(inMenu ? null : (event.currentTarget as HTMLElement));
  }
  /**
   * Escape oder ein Klick schließt das Untermenü (WCAG 1.4.13), bis Maus/Fokus den Bereich verlässt oder einen anderen
   * betritt. Auf Modulebene: jede Seite baut ihre eigene Shell, der Zustand muss den Seitenwechsel überstehen.
   */
  readonly flyoutDismissed = FLYOUT_STATE.dismissed;
  private closeFlyouts(item: HTMLElement | null) {
    FLYOUT_STATE.closedAt = item ? areaOf(item) : null;
    this.flyoutDismissed.set(true);
  }
  private reopenFlyouts() {
    FLYOUT_STATE.closedAt = null;
    this.flyoutDismissed.set(false);
  }
  onNavKey(event: KeyboardEvent) {
    if (event.key !== 'Escape' || this.flyoutDismissed()) return;
    const item = (event.target as HTMLElement).closest<HTMLElement>('.nav-item');
    this.closeFlyouts(item);
    item?.querySelector<HTMLElement>(':scope > a')?.focus();
  }

  /**
   * Seitenleiste schmal oder breit (18.12.2026): bis 1599 px schmal (Symbole, Untermenü beim Darüberfahren), darüber
   * breit. Die eigene Wahl gilt für dieses Gerät. Zwischen 761 und 1100 px bleibt sie immer schmal (Tablet).
   */
  readonly railChoice = signal<'rail' | 'wide' | null>(readRailChoice());
  private readonly wideScreen = signal(matchWide());
  readonly isRail = computed(() => this.railChoice() === 'rail' || (this.railChoice() !== 'wide' && !this.wideScreen()));
  toggleRail() {
    const next = this.isRail() ? 'wide' : 'rail';
    this.railChoice.set(next);
    try {
      localStorage.setItem(RAIL_KEY, next);
    } catch {
      /* privater Modus: Wahl gilt nur bis zum Neuladen */
    }
  }
  @HostListener('window:resize')
  onResize() {
    this.wideScreen.set(matchWide());
  }
  onSearchInput(value: string) {
    if (this.dashboardHeader()) this.dashboardQuery.emit(value);
  }
  /** Außerhalb der Startseite: zur Startseite, dort zeigt die Suche die Treffer. */
  submitSearch(value: string) {
    if (this.dashboardHeader() || !value.trim()) return;
    void this.router.navigate([this.links()[0].path], { queryParams: { q: value.trim() } });
  }
  readonly menuOpen = signal(false);
  private readonly trigger = viewChild<ElementRef<HTMLButtonElement>>('trigger');
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);
  readonly logoutError = signal('');
  readonly busy = signal(false);
  // Beta-Test (Entwicklungsplan Phase 5): „Feedback geben“ nur angemeldet, nicht in der Vorschau, und nur wenn der
  // Server es eingeschaltet hat — einmal beim ersten Öffnen des Menüs nachgefragt.
  private readonly betaApi = inject(BetaFeedbackService);
  readonly betaInfo = signal<BetaFeedbackInfo | null>(null);
  private betaAsked = false;
  readonly feedbackOpen = signal(false);
  private readonly feedbackDialog = viewChild(BetaFeedbackDialog);
  /** Bereich der aktuellen Seite als Vorauswahl im Feedback. */
  readonly feedbackArea = computed(() => {
    const path = (this.currentUrl()?.urlAfterRedirects ?? this.router.url).split('?')[0];
    const area = (['finanzen', 'haushalt', 'organisation', 'reisen'] as const).find((a) => path.startsWith(`/${a}`));
    return area ? area.toUpperCase() : 'GENERAL';
  });
  private askBeta() {
    if (this.betaAsked || !this.auth.isAuthenticated() || this.isDemoRoute()) return;
    this.betaAsked = true;
    this.betaApi.info().subscribe({ next: (info) => this.betaInfo.set(info), error: () => (this.betaAsked = false) });
  }
  openFeedback() {
    this.closeMenu();
    this.feedbackDialog()?.reset();
    this.feedbackOpen.set(true);
  }
  closeFeedback() {
    this.feedbackOpen.set(false);
    this.trigger()?.nativeElement.focus();
  }
  toggleMenu() {
    if (this.menuOpen()) return this.closeMenu(true);
    this.logoutError.set('');
    this.askBeta();
    this.menuOpen.set(true);
    // erst nach dem Rendern ist der Menüpunkt da; der Fokus startet beim ersten Link, nicht in der Darstellungswahl
    afterNextRender(() => {
      const items = this.menuItems();
      (items.find((i) => i.getAttribute('role') === 'menuitem') ?? items[0])?.focus();
    }, { injector: this.injector });
  }
  closeMenu(returnFocus = false) {
    if (!this.menuOpen()) return;
    this.menuOpen.set(false);
    if (returnFocus) this.trigger()?.nativeElement.focus();
  }
  private menuItems(): HTMLElement[] {
    return Array.from(this.host.nativeElement.querySelectorAll<HTMLElement>('.account-menu :is([role=menuitem], [role=menuitemradio]):not([disabled])'));
  }
  /** Pfeiltasten wandern durch die Punkte, Escape schließt und gibt den Fokus zurück, Tab verlässt das Menü. */
  onMenuKey(event: KeyboardEvent) {
    const items = this.menuItems();
    const index = items.indexOf(document.activeElement as HTMLElement);
    const focus = (i: number) => {
      event.preventDefault();
      items[(i + items.length) % items.length]?.focus();
    };
    if (event.key === 'ArrowDown') focus(index + 1);
    else if (event.key === 'ArrowUp') focus(index - 1);
    else if (event.key === 'Home') focus(0);
    else if (event.key === 'End') focus(items.length - 1);
    else if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      this.closeMenu(true);
    } else if (event.key === 'Tab') this.closeMenu();
  }
  @HostListener('document:pointerdown', ['$event'])
  onDocumentPointerDown(event: PointerEvent) {
    if (this.menuOpen() && !(event.target as HTMLElement).closest('.account')) this.closeMenu();
  }
  logout() {
    if (this.busy()) return;
    this.busy.set(true);
    this.logoutError.set('');
    this.auth.logout().subscribe({
      next: () => {
        this.busy.set(false);
        this.closeMenu();
        this.router.navigateByUrl('/', { onSameUrlNavigation: 'reload', replaceUrl: true });
      },
      error: () => {
        this.busy.set(false);
        this.logoutError.set('Abmelden fehlgeschlagen. Bitte erneut versuchen.');
      },
    });
  }
}
