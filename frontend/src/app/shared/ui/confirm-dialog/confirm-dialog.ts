import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { ModalForm } from '../form/modal-form';
import { IconName } from '../icons/app-icon';

/**
 * Rückfrage vor einer folgenreichen Aktion (Planner Phase 03, global): „Aufgabe löschen?“, „Serie ändern?“,
 * „Projekt abschließen?“. Baut auf app-modal-form auf (gleicher Dialog, gleiche Knöpfe, am Handy Bottom Sheet) – kein
 * zweites Dialogsystem. `tone="danger"` macht den Hauptknopf rot (nur für Unumkehrbares). Der Text sagt, was
 * passiert und ob es rückgängig zu machen ist; weitere Hinweise als Inhalt (ng-content).
 *
 *   <app-confirm-dialog [open]="!!doomed()" title="Aufgabe löschen?" confirmLabel="Löschen" tone="danger"
 *     text="„Steuer abgeben“ wird gelöscht. Das lässt sich nicht rückgängig machen." (confirmed)="remove()" (closed)="doomed.set(null)" />
 */
@Component({
  selector: 'app-confirm-dialog',
  standalone: true,
  imports: [ModalForm],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-modal-form [open]="open()" [title]="title()" [icon]="icon()" [submitLabel]="confirmLabel()" [submitIcon]="confirmIcon()"
      [cancelLabel]="cancelLabel()" [saving]="busy()" [error]="error()" [discardGuard]="false" [tone]="tone()"
      (submitted)="confirmed.emit()" (closed)="closed.emit()">
      @if (text()) {
        <p class="confirm__text">{{ text() }}</p>
      }
      <ng-content />
    </app-modal-form>
  `,
  styles: `
    .confirm__text { margin: 0; font-size: var(--fs-body); line-height: var(--lk-line-normal); color: var(--text-primary); }
  `,
})
export class ConfirmDialog {
  readonly open = input.required<boolean>();
  readonly title = input.required<string>();
  readonly text = input('');
  readonly confirmLabel = input('Bestätigen');
  readonly cancelLabel = input('Abbrechen');
  readonly tone = input<'default' | 'danger'>('default');
  readonly icon = input<IconName | null>(null);
  readonly busy = input(false);
  readonly error = input('');
  readonly confirmed = output<void>();
  readonly closed = output<void>();

  protected confirmIcon(): IconName | '' {
    return this.tone() === 'danger' ? 'trash' : 'check';
  }
}
