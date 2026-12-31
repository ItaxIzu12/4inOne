import { Injectable, isDevMode, signal } from '@angular/core';
import { environment } from '../../../../environments/environment';

const KEY = 'lumiknot-navigation';

/**
 * Schalter der neuen Navigation (D42, docs/LUMIKNOT_V3_PLAN.md): `environment.navigationV3`, Standard aus. Nur in der
 * Entwicklung lässt er sich je Gerät umstellen: einmal mit `?navigation=v3` bzw. `?navigation=v2` öffnen.
 */
@Injectable({ providedIn: 'root' })
export class NavigationV3 {
  readonly enabled = signal(isDevMode() ? (deviceChoice() ?? environment.navigationV3) : environment.navigationV3);
  /** Eine Aufgabe hat gerade die ganze Seite (Einkaufen im Laden): Am Handy weichen Kopfzeile und Leiste. */
  readonly focused = signal(false);
}

function deviceChoice(): boolean | null {
  if (typeof window === 'undefined') return null;
  try {
    const asked = new URLSearchParams(window.location.search).get('navigation');
    if (asked === 'v3' || asked === 'v2') localStorage.setItem(KEY, asked);
    const stored = localStorage.getItem(KEY);
    return stored === 'v3' ? true : stored === 'v2' ? false : null;
  } catch {
    return null;
  }
}
