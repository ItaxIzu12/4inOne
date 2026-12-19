import type { AreaTab } from '../../../shared/ui/data/area-tabs';
import type { HaushaltTabKey } from '../today/today-tab';

/**
 * Home Phase 03 (docs/home/HOME_NAVIGATION_STRUCTURE.md): genau diese fünf Unterseiten (?tab=…, Übersicht ohne
 * Parameter). Eine Quelle für die Reiterleiste im Bereich und das Untermenü der Seitenleiste (app-shell, 18.12.2026).
 */
export const HOUSEHOLD_SUBPAGES: AreaTab<HaushaltTabKey>[] = [
  { key: 'uebersicht', label: 'Übersicht', icon: 'home' },
  { key: 'aufgaben', label: 'Aufgaben & Routinen', short: 'Aufgaben', icon: 'list-checks' },
  { key: 'einkaufen', label: 'Einkaufslisten', short: 'Einkauf', icon: 'cart' },
  { key: 'vorraete', label: 'Vorräte', icon: 'fridge' },
  { key: 'inventar', label: 'Inventar', icon: 'package' },
];
