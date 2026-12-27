import { Injectable, computed, inject } from '@angular/core';
import { AuthService } from '../auth/auth.service';
import type { FederalState } from './holidays';

/** Das Bundesland aus Einstellungen → Profil, '' = nicht angegeben (dann zählen Feiertage nirgends mit). */
@Injectable({ providedIn: 'root' })
export class HomeRegion {
  private readonly auth = inject(AuthService);
  readonly state = computed<FederalState | ''>(() => this.auth.currentUser()?.federal_state ?? '');
}

/** Demo: Sophie wohnt in Düsseldorf – unabhängig von einer Anmeldung. */
@Injectable()
export class DemoHomeRegion extends HomeRegion {
  override readonly state = computed<FederalState | ''>(() => 'NW');
}
