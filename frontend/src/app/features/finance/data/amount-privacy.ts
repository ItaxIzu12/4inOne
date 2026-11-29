import { signal } from '@angular/core';

/**
 * „Beträge ausblenden“ (Finanzen › Übersicht): blendet Geldbeträge in allen Finanz-Ansichten aus, z. B. wenn jemand
 * mitliest. Nur eine Anzeige-Einstellung dieses Geräts (localStorage), keine Daten. Die Formatierer `euros()` und
 * `PrivateFinance.eur()` lesen das Signal — Vorlagen aktualisieren sich dadurch von selbst.
 */
const KEY = '4io-finanzen-betraege-ausblenden';
export const MASKED_AMOUNT = '••• €';

function stored(): boolean {
  try {
    return typeof localStorage !== 'undefined' && localStorage.getItem(KEY) === '1';
  } catch {
    return false;
  }
}

export const amountsHidden = signal(stored());

export function setAmountsHidden(hidden: boolean): void {
  amountsHidden.set(hidden);
  try {
    if (hidden) localStorage.setItem(KEY, '1');
    else localStorage.removeItem(KEY);
  } catch {
    /* privater Modus: gilt dann nur bis zum Neuladen */
  }
}
