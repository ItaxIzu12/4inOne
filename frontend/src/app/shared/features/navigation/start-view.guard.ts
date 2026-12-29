import { DOCUMENT, inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { AuthService, StartView } from '../../../core/auth/auth.service';
import { NavigationV3 } from './navigation-v3';

const PATH: Readonly<Record<StartView, string | null>> = { today: null, plan: '/plan', all: '/alles' };

/**
 * Bevorzugte Startansicht (V3): Wer die App öffnet oder sich anmeldet, landet dort statt auf „Heute“. Nur dann – der
 * Punkt „Heute“, Neuladen, Zurück und Links mit Parametern führen immer wirklich zu „Heute“.
 */
export const startViewGuard: CanActivateFn = (route) => {
  const target = PATH[inject(AuthService).currentUser()?.start_view ?? 'today'];
  if (!target || !inject(NavigationV3).enabled() || route.queryParamMap.keys.length) return true;
  const router = inject(Router);
  const doc = inject(DOCUMENT);
  const signedIn = /^\/login(?=[/?#]|$)/.test(router.url);
  return signedIn || (!router.navigated && opened(doc)) ? router.parseUrl(target) : true;
};

const KEEP = 'lumiknot-geoeffnet';

/** Vor einem Neuladen, das die App selbst auslöst (app.config.ts): Danach zählt sie weiter als frisch geöffnet. */
export function keepOpenedOverReload(doc: Document): void {
  if (opened(doc)) sessionStorage.setItem(KEEP, '1');
}

/** Frisch geöffnet: weder neu geladen noch zurückgeblättert noch aus der App heraus in einem neuen Tab. */
function opened(doc: Document): boolean {
  try {
    if (sessionStorage.getItem(KEEP)) {
      sessionStorage.removeItem(KEEP);
      return true;
    }
  } catch {
    // Speicher gesperrt: dann entscheidet nur der Browser
  }
  const entry = doc.defaultView?.performance?.getEntriesByType?.('navigation')[0] as PerformanceNavigationTiming | undefined;
  if (entry && entry.type !== 'navigate') return false;
  return !doc.referrer || !doc.referrer.startsWith(`${doc.location.origin}/`);
}
