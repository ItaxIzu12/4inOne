import { ChangeDetectionStrategy, Component, ViewEncapsulation } from '@angular/core';

/**
 * Travel Editorial (freigegeben 30.11.2026, docs/SECTION_IDENTITY.md): lädt die Bereichsflächen erst mit Reisen. Die
 * ungekapselten Regeln gelten nur für den Reise-Inhalt (`.reisen-page`) und die Reise-Dialoge – Shell, Navigation und
 * Bausteine bleiben gemeinsam. Muster wie `features/finance/shared/finance-evergreen-theme.ts`.
 */
@Component({
  selector: 'app-travel-editorial-theme',
  standalone: true,
  template: '',
  styleUrl: './travel-editorial-theme.css',
  encapsulation: ViewEncapsulation.None,
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { hidden: '' },
})
export class TravelEditorialTheme {}
