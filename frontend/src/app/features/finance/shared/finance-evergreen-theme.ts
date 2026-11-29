import { ChangeDetectionStrategy, Component, ViewEncapsulation } from '@angular/core';

/**
 * Finance Evergreen (Stufe 2, freigegeben 29.11.2026): lädt die Token-Überschreibungen für den Dunkelmodus des
 * Finanz-Inhalts (finance-evergreen-theme.css) erst mit dem Finanzbereich. Ohne Kapselung, weil die Regeln die Seite
 * und die Finanz-Dialoge über Tokens erreichen müssen; alle Selektoren sind auf .finance-page, app-finance-editor und
 * app-finance-import-dialog begrenzt. Zeigt nichts an.
 */
@Component({
  selector: 'app-finance-evergreen-theme',
  standalone: true,
  template: '',
  styleUrl: './finance-evergreen-theme.css',
  encapsulation: ViewEncapsulation.None,
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { hidden: '' },
})
export class FinanceEvergreenTheme {}
