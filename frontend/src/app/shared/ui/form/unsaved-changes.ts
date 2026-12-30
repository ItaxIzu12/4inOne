import { DOCUMENT } from '@angular/common';
import { CanDeactivateFn, Routes } from '@angular/router';
import { Injectable, InjectionToken, inject } from '@angular/core';

/**
 * Schutz vor verworfenen Eingaben (Reisen, 04.12.2026, docs/travel/TRAVEL_APP_SHELL.md § 5).
 *
 * Eine Route schaltet ihn mit `{ provide: CONFIRM_DISCARD, useValue: true }` ein. Dann fragt `app-modal-form` vor dem
 * Schließen nach („Änderungen verwerfen?“), sobald im Dialog etwas eingegeben wurde, `unsavedChangesGuard` fragt vor
 * dem Verlassen der Route (Link, Zurück-Taste), und das Neuladen/Schließen des Tabs zeigt die Rückfrage des Browsers.
 * Ohne den Schalter verhält sich jeder Dialog wie bisher. Mit der neuen Navigation (V3) gilt er in der ganzen App
 * (app.config.ts, 29.12.2026): Die Leiste ist auf jeder Seite einen Tipp entfernt.
 */
export const CONFIRM_DISCARD = new InjectionToken<boolean>('CONFIRM_DISCARD', { factory: () => false });

/** Ein Dialog mit ungespeicherten Eingaben, der vor dem Verlassen nachfragen kann. */
export interface DiscardPrompt {
  askDiscard(): Promise<boolean>;
}

@Injectable({ providedIn: 'root' })
export class UnsavedChanges {
  private readonly prompts: DiscardPrompt[] = [];
  private readonly doc = inject(DOCUMENT);
  private readonly onBeforeUnload = (event: BeforeUnloadEvent) => {
    if (!this.prompts.length) return;
    event.preventDefault();
    event.returnValue = '';
  };
  private listening = false;
  /** Der nächste Dialog öffnet schon mit Eingaben (Schnellerfassung › „Alle Angaben“) und gilt sofort als geändert. */
  private carried = false;
  carry(): void {
    this.carried = true;
  }
  takeCarried(): boolean {
    const carried = this.carried;
    this.carried = false;
    return carried;
  }

  register(prompt: DiscardPrompt): void {
    if (this.prompts.includes(prompt)) return;
    this.prompts.push(prompt);
    if (!this.listening) {
      this.doc.defaultView?.addEventListener('beforeunload', this.onBeforeUnload);
      this.listening = true;
    }
  }

  unregister(prompt: DiscardPrompt): void {
    const index = this.prompts.indexOf(prompt);
    if (index >= 0) this.prompts.splice(index, 1);
  }

  get pending(): boolean {
    return this.prompts.length > 0;
  }

  /** true = darf weiter (nichts offen oder bewusst verworfen). Fragt den zuletzt geöffneten Dialog. */
  confirmLeave(): Promise<boolean> | boolean {
    const top = this.prompts[this.prompts.length - 1];
    return top ? top.askDiscard() : true;
  }
}

/** Vor dem Verlassen einer Route mit offenem, geändertem Dialog nachfragen (Link, Zurück-Taste, Untermenü). */
export const unsavedChangesGuard: CanDeactivateFn<unknown> = () => inject(UnsavedChanges).confirmLeave();

/** Hängt den Wächter an jede Seite, auch in Untergruppen. Ohne registrierten Dialog lässt er immer durch. */
export function withUnsavedGuard(routes: Routes): Routes {
  return routes.map((route) => ({
    ...route,
    ...(route.children ? { children: withUnsavedGuard(route.children) } : {}),
    ...(route.loadComponent && !route.canDeactivate ? { canDeactivate: [unsavedChangesGuard] } : {}),
  }));
}
