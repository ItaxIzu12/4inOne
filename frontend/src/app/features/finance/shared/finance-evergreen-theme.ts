import { ChangeDetectionStrategy, Component, ViewEncapsulation } from '@angular/core';

/**
 * Lädt Gestaltungstokens erst mit dem Finanzbereich. Die Selektoren begrenzen die
 * ungekapselten Regeln auf den Finanz-Inhalt und seine Dialoge.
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
