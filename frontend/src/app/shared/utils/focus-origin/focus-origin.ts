import { DOCUMENT, Injectable, inject } from '@angular/core';

const FOCUSABLE = 'a[href], button, input, select, textarea, summary, [tabindex]';

/**
 * Wohin der Fokus nach dem Schließen eines Dialogs zurückgehört.
 *
 * Safari setzt beim Anklicken eines Knopfs oder Links keinen Fokus: `document.activeElement` ist dann die Seite selbst
 * oder ein umgebender Bereich. Deshalb merkt sich dieser Dienst zusätzlich das zuletzt angeklickte Element. Er startet
 * mit der App (app.config.ts), damit schon der erste Klick zählt.
 */
@Injectable({ providedIn: 'root' })
export class FocusOrigin {
  private readonly document = inject(DOCUMENT);
  private clicked: HTMLElement | null = null;

  constructor() {
    this.document.addEventListener('click', (event) => {
      this.clicked = (event.target as Element | null)?.closest?.<HTMLElement>(FOCUSABLE) ?? null;
    }, true);
    // Liegt der Fokus danach bewusst woanders, ist der alte Klick überholt
    this.document.addEventListener('focusin', () => (this.clicked = null), true);
  }

  /** Das fokussierte Element; hat der Browser den Klick nicht fokussiert, das angeklickte. */
  element(): HTMLElement | null {
    const active = this.document.activeElement as HTMLElement | null;
    if (this.clicked?.isConnected && (!active || active.contains(this.clicked))) return this.clicked;
    return active;
  }
}
