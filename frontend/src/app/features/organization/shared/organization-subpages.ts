import type { IconName } from '../../../shared/ui/icons/app-icon';

/** Unterseiten von Organisation (?tab=…); „Übersicht“ behält den Schlüssel `today` (alte Links gelten weiter). */
export type OrgTab = 'today' | 'calendar' | 'tasks' | 'notes' | 'projects';

/**
 * Planner Phase 03 (09.12.2026): genau diese fünf Unterseiten. Eine Quelle für die Reiterleiste im Bereich und das
 * Untermenü der Seitenleiste (app-shell, 18.12.2026).
 */
export const ORGANIZATION_SUBPAGES: readonly { key: OrgTab; label: string; icon: IconName }[] = [
  { key: 'today', label: 'Übersicht', icon: 'clock' },
  { key: 'calendar', label: 'Kalender', icon: 'calendar' },
  { key: 'tasks', label: 'Aufgaben', icon: 'check-circle' },
  { key: 'notes', label: 'Notizen', icon: 'file-text' },
  { key: 'projects', label: 'Projekte & Ziele', icon: 'flag' },
];
