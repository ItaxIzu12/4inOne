import { ApplicationConfig, DOCUMENT, ErrorHandler, PLATFORM_ID, inject, isDevMode, provideAppInitializer, provideBrowserGlobalErrorListeners } from '@angular/core';
import { provideServiceWorker } from '@angular/service-worker';
import { isPlatformBrowser } from '@angular/common';
import { provideClientHydration, withNoIncrementalHydration } from '@angular/platform-browser';
import { provideHttpClient, withFetch, withInterceptors } from '@angular/common/http';
import { provideRouter, TitleStrategy, withInMemoryScrolling, withNavigationErrorHandler, withRouterConfig } from '@angular/router';
import { catchError, firstValueFrom, of } from 'rxjs';

import { routes } from './app.routes';
import { CONFIRM_DISCARD } from './shared/ui/form/unsaved-changes';
import { NavigationV3 } from './shared/features/navigation/navigation-v3';
import { keepOpenedOverReload } from './shared/features/navigation/start-view.guard';
import { authInterceptor } from './core/auth/auth.interceptor';
import { accessLostInterceptor } from './core/access/access-lost.interceptor';
import { AuthService } from './core/auth/auth.service';
import { isNetworkError } from './core/offline/offline-keys';
import { PageViews } from './core/analytics/page-views';
import { SeoTitleStrategy } from './core/seo/seo-title-strategy';
import { DEMO_ONLY } from './core/demo-only';
import { ChunkLoadRecovery } from './core/navigation/chunk-load-recovery';
import { MonitoringErrorHandler } from './core/monitoring/monitoring';
import { ThemeService } from './core/theme/theme.service';
import { FocusOrigin } from './shared/utils/focus-origin/focus-origin';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    // Ungespeicherte Eingaben schützen: mit der neuen Navigation überall, sonst nur in Reisen (Route)
    { provide: CONFIRM_DISCARD, useFactory: () => inject(NavigationV3).enabled() },
    // Fehlerberichte an GlitchTip (core/monitoring/, docs/MONITORING.md): startet erst beim ersten Fehler — ohne Fehler
    // keine zusätzliche Anfrage, öffentliche Seiten laden weiterhin nichts. In der Demo nie.
    { provide: ErrorHandler, useClass: DEMO_ONLY ? ErrorHandler : MonitoringErrorHandler },
    // scrollPositionRestoration: 'top' — jede Navigation (jeder Linkklick,
    // egal wie tief gescrollt war) landet oben auf der neuen Seite statt an
    // der zuletzt gescrollten Position. anchorScrolling erlaubt weiterhin
    // #anchor-Links innerhalb einer Seite.
    // Bereich ließ sich nicht nachladen (Funkloch, neue Version): einmal neu laden statt leerer Seite
    // (core/navigation/chunk-load-recovery.ts).
    provideRouter(
      routes,
      withInMemoryScrolling({ scrollPositionRestoration: 'top', anchorScrolling: 'enabled' }),
      withNavigationErrorHandler((error) => inject(ChunkLoadRecovery).handle(error)),
      // Zurück-Taste, die ein Wächter abbricht („Änderungen verwerfen?“ → Weiter bearbeiten, Reisen 04.12.2026):
      // Browser-Verlauf an die alte Stelle zurück, statt den Eintrag zu ersetzen (docs/travel/TRAVEL_ROUTING.md § 4).
      withRouterConfig({ canceledNavigationResolution: 'computed' }),
    ),
    // Seitentitel und Meta-Beschreibung je Route (data.description)
    { provide: TitleStrategy, useClass: SeoTitleStrategy },
    // Cookielose Besucherzählung der öffentlichen Seiten (core/analytics/page-views.ts)
    // Beim Vorrendern (Build ohne Browser) wird nichts gezählt und keine Anmeldung geprüft
    provideAppInitializer(() => {
      // Testversion nur mit Demo (GitHub Pages): kein Backend, also auch keine Zählung
      if (isPlatformBrowser(inject(PLATFORM_ID)) && !DEMO_ONLY) inject(PageViews).start();
    }),
    // Darstellung Hell/Dunkel/System sofort beim Start anwenden (core/theme/theme.service.ts)
    provideAppInitializer(() => {
      inject(ThemeService);
    }),
    // Ab dem ersten Klick wissen, wohin der Fokus nach einem Dialog zurückgehört (Safari)
    provideAppInitializer(() => {
      if (isPlatformBrowser(inject(PLATFORM_ID))) inject(FocusOrigin);
    }),
    provideHttpClient(withFetch(), withInterceptors([authInterceptor, accessLostInterceptor])),
    // Offline-Einkaufsliste (22.11.2026): Der Service Worker hält nur die App-Dateien bereit, damit Lumiknot auch ohne
    // Netz startet (/offline). API-Antworten speichert er nie. Nur im Produktions-Build, nie in der Demo-Testversion
    // und nur für Personen, die angemeldet waren (Hinweis-Cookie) – öffentliche Besucher bekommen keinen.
    provideServiceWorker('ngsw-worker.js', {
      enabled: !isDevMode() && !DEMO_ONLY && typeof document !== 'undefined' && /(?:^|;\s*)4io_signed_in=1/.test(document.cookie),
      registrationStrategy: 'registerWhenStable:30000',
    }),
    // Ohne diesen Initializer geht das Access-Token (nur im Speicher,
    // ARCHITEKTUR.md §3.1) bei JEDEM Seiten-Reload verloren, obwohl das
    // httpOnly-Refresh-Cookie noch gültig ist — ein eigentlich angemeldeter
    // Nutzer würde nach F5 bei jedem authentifizierten Aufruf (z. B. dem
    // Transaktions-Modal, siehe features/finance) ein stilles 401 bekommen.
    // Scheitert der Versuch (kein/abgelaufenes Cookie), einfach normal als
    // "nicht angemeldet" weitermachen statt den App-Start zu blockieren.
    provideAppInitializer(() => {
      if (!isPlatformBrowser(inject(PLATFORM_ID)) || DEMO_ONLY) return;
      const auth = inject(AuthService);
      const doc = inject(DOCUMENT);
      // Kein gültiges Refresh-Cookie: auch den Hinweis für den Webserver entfernen (forceLogout)
      // Ohne Netz ist die Sitzung nicht ungültig, nur nicht prüfbar: angemeldet bleiben (Offline-Einkaufsliste, /offline)
      const failed = (error: unknown) => (isNetworkError(error) && auth.hasSignedInHint() ? auth.markOffline() : auth.forceLogout());
      return firstValueFrom(auth.refresh().pipe(catchError((error) => of(failed(error))))).then(() => {
        if (auth.isAuthenticated() && servedPrerenderedLanding(doc)) return reloadForApp(doc);
        return undefined;
      });
    }),
    // Vorgerenderte öffentliche Seiten (app.routes.server.ts) übernimmt der Browser, statt sie neu zu zeichnen.
    // Ohne Event-Replay (kommt mit der inkrementellen Hydration): es legt Inline-Skripte ins HTML, die die strenge CSP
    // (script-src 'self', deploy/nginx) blockiert. Ein Klick in den ersten Millisekunden vor dem Laden geht dann verloren.
    provideClientHydration(withNoIncrementalHydration()),
  ]
};

/**
 * Angemeldet, aber der Webserver hat unter / die vorgerenderte Landingpage geliefert (Hinweis-Cookie fehlte, z. B.
 * gleich nach dem Update): Die App zeichnet dort das Dashboard, das passt nicht zum vorgerenderten HTML. Einmal neu
 * laden — jetzt mit Hinweis-Cookie, also mit der normalen App-Datei. Höchstens einmal je Sitzung, damit eine falsch
 * eingerichtete Weiche keine Schleife baut.
 */
function servedPrerenderedLanding(doc: Document): boolean {
  return doc.location.pathname === '/' && !!doc.querySelector('app-root[ng-server-context]');
}

function reloadForApp(doc: Document): Promise<never> | undefined {
  const key = '4io_reloaded_for_app';
  try {
    if (sessionStorage.getItem(key)) return undefined;
    sessionStorage.setItem(key, '1');
    keepOpenedOverReload(doc);
  } catch {
    return undefined;
  }
  doc.location.reload();
  return new Promise<never>(() => undefined); // nicht weiterstarten, die Seite lädt gleich neu
}
