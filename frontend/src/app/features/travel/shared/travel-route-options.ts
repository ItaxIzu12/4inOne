import { Route } from '@angular/router';
import { CONFIRM_DISCARD, unsavedChangesGuard } from '../../../shared/ui/form/unsaved-changes';

/**
 * Gemeinsame Einstellungen der fünf Reisen-Seiten (App und Demo, docs/travel/TRAVEL_ROUTING.md § 3): Dialoge fragen
 * vor dem Verwerfen von Eingaben nach, und Seitenwechsel/Zurück-Taste warten auf die Antwort. Bewusst klein gehalten,
 * damit die Routen-Dateien keine Reise-Komponenten mitladen.
 */
export const TRAVEL_ROUTE_OPTIONS: Pick<Route, 'providers' | 'canDeactivate'> = {
  providers: [{ provide: CONFIRM_DISCARD, useValue: true }],
  canDeactivate: [unsavedChangesGuard],
};
