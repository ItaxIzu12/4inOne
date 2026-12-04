import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { AuthService } from './auth.service';

/**
 * Schützt App-Screens (Dashboard, Finanzen, Haushalt, Organisation,
 * Einstellungen) vor Zugriff ohne gültige Sitzung. Prüft den echten
 * Auth-Zustand aus AuthService — nicht nur, ob die Route "geschützt aussieht".
 *
 * Beim App-Start hat provideAppInitializer (app.config.ts) den
 * Refresh-Versuch über das httpOnly-Cookie bereits abgeschlossen, BEVOR der
 * Router die erste Route aktiviert — isAuthenticated() ist hier also schon
 * der korrekte, aktuelle Stand, kein zusätzlicher async Check nötig.
 */
export const authGuard: CanActivateFn = (_route, state) => {
  const auth = inject(AuthService);
  const router = inject(Router);

  if (auth.isAuthenticated()) return true;
  // Start ohne Netz: nicht zur Anmeldung, sondern zur Offline-Einkaufsliste (22.11.2026)
  if (auth.offline()) return router.parseUrl('/offline');
  // Deep Link (04.12.2026, docs/travel/TRAVEL_ROUTING.md § 5): nach der Anmeldung zurück zur aufgerufenen Seite.
  const target = state?.url;
  return router.createUrlTree(['/login'], target && safeReturnUrl(target) !== '/' ? { queryParams: { weiter: target } } : {});
};

/**
 * Nur interne Pfade als Ziel nach der Anmeldung („/reisen?trip=5“), nie fremde Adressen („//evil.example“,
 * „https://…“, „/\\evil“) und nie die Anmeldung selbst – sonst die Startseite.
 */
export function safeReturnUrl(value: string | null | undefined): string {
  if (!value || value.length > 2000) return '/';
  if (!value.startsWith('/') || value.startsWith('//') || value.includes('\\')) return '/';
  if (/^\/(login|registrieren|passwort-|email-bestaetigen|demo(\/|$|\?))/.test(value)) return '/';
  return value;
}
