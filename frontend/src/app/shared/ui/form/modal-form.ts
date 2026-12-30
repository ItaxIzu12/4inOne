import { Field } from './field';
import { ErrorNoticeService } from '../error-notice/error-notice';
import { afterNextRender, ApplicationRef, Injector, Component, DestroyRef, ElementRef, computed, contentChildren, effect, inject, input, output, signal, untracked } from '@angular/core';
import { AppIcon, IconName } from '../icons/app-icon';
import { Modal } from '../modal/modal';
import { CONFIRM_DISCARD, DiscardPrompt, UnsavedChanges } from './unsaved-changes';

let nextId = 0;

/**
 * Dialog mit Formular: Modal, Überschrift, Felder, Fehlerzeile und die
 * Standard-Buttons (Abbrechen, Speichern, optional Löschen mit Rückfrage) —
 * damit jedes Formular nur noch seine Felder beschreiben muss.
 *
 * Mit Reactive Forms direkt am Element: `<app-modal-form [formGroup]="form" …>`.
 *
 *   <app-modal-form title="Sparziel erstellen" [open]="open()" [saving]="saving()"
 *     [error]="error()" (submitted)="save()" (closed)="close()">
 *     <app-field label="Titel"><input formControlName="title" /></app-field>
 *   </app-modal-form>
 *
 * Löschen: `deleteLabel` setzen (z. B. „Eintrag löschen“); `deleted` kommt
 * erst nach der Rückfrage.
 *
 * Verwerfen (04.12.2026): Schaltet die Route `CONFIRM_DISCARD` ein (bisher nur Reisen), fragt der Dialog vor dem
 * Schließen nach, sobald etwas eingegeben wurde, und meldet sich bei `UnsavedChanges` für Zurück-Taste und Neuladen.
 */
@Component({
  selector: 'app-modal-form',
  standalone: true,
  imports: [AppIcon, Modal],
  templateUrl: './modal-form.html',
  styleUrl: './modal-form.css',
})
export class ModalForm implements DiscardPrompt {
  readonly open = input.required<boolean>();
  readonly title = input.required<string>();
  readonly submitLabel = input('Speichern');
  readonly cancelLabel = input('Abbrechen');
  /** Symbole der Fußknöpfe (01.11.2026, einheitlich in allen Dialogen). Ohne Angabe passend zum Text gewählt. */
  readonly submitIcon = input<IconName | ''>('');
  readonly cancelIcon = input<IconName | ''>('');
  protected readonly submitIconName = computed<IconName>(() => {
    if (this.submitIcon()) return this.submitIcon() as IconName;
    const label = this.submitLabel();
    if (/importieren/i.test(label)) return 'upload';
    if (/^Vorschau/i.test(label)) return 'arrow';
    if (/^Schließen/i.test(label)) return 'close';
    return 'check';
  });
  protected readonly cancelIconName = computed<IconName>(() => {
    if (this.cancelIcon()) return this.cancelIcon() as IconName;
    return /prüfen|zurück/i.test(this.cancelLabel()) ? 'arrow-left' : 'close';
  });
  readonly saving = input(false);
  readonly error = input('');
  /** Text des Löschen-Buttons; leer = kein Löschen möglich. */
  readonly deleteLabel = input('');
  readonly closeLabel = input('Schließen');
  /** false, solange „Abbrechen“ nicht schließt, sondern zurückführt (z. B. „Daten prüfen“ nach einem Hinweis). */
  readonly discardGuard = input(true);
  /** Kleines Symbol in der Bereichsfarbe neben dem Titel. */
  readonly icon = input<IconName | null>(null);
  /** `danger`: Hauptknopf rot (Löschen bestätigen, app-confirm-dialog). */
  readonly tone = input<'default' | 'danger'>('default');

  readonly submitted = output<void>();
  readonly closed = output<void>();
  readonly deleted = output<void>();

  protected readonly titleId = `modal-form-title-${nextId++}`;
  protected readonly confirmingDelete = signal(false);
  /** Rückfrage „Änderungen verwerfen?“ statt der Fußknöpfe */
  protected readonly confirmingDiscard = signal(false);
  /** Seit dem Öffnen etwas eingegeben (input/change im Formular) */
  private readonly typed = signal(false);
  /** Zusätzlich geändert, ohne input/change im Formular (Datum, Auswahl, Umschalter) */
  readonly changed = input(false);
  private readonly dirty = computed(() => this.typed() || this.changed());
  private readonly guardDiscard = inject(CONFIRM_DISCARD);
  private readonly unsaved = inject(UnsavedChanges);
  private discardAnswer: ((discard: boolean) => void) | null = null;

  private readonly fields = contentChildren(Field, { descendants: true });
  private readonly notices = inject(ErrorNoticeService);
  private readonly injector = inject(Injector);
  private readonly app = inject(ApplicationRef);
  private readonly element: ElementRef<HTMLElement> = inject(ElementRef);


  constructor() {
    inject(DestroyRef).onDestroy(() => {
      this.notices.clear(this);
      this.unsaved.unregister(this);
      this.answerDiscard(true);
    });
    effect(() => {
      const message = this.error();
      if (this.open() && message) this.notices.show(message, this);
      else this.notices.clear(this);
    });
    // Die Rückfrage gilt nur für den aktuellen Dialog, nie für den nächsten.
    effect(() => {
      if (!this.open()) {
        this.confirmingDelete.set(false);
        this.fields().forEach(field => field.resetValidation());
      }
    });
    // Jedes Öffnen und Schließen beginnt unverändert (nur open() lesen: neue Felder im Dialog setzen nichts zurück).
    effect(() => {
      const open = this.open();
      untracked(() => {
        this.typed.set(open && this.unsaved.takeCarried());
        this.confirmingDiscard.set(false);
        this.answerDiscard(!open);
      });
    });
    effect(() => {
      if (this.guardDiscard && this.open() && this.dirty()) this.unsaved.register(this);
      else this.unsaved.unregister(this);
    });
  }

  protected onSubmit(event: Event): void {
    event.preventDefault();
    if (!this.saving()) {
      this.fields().forEach(field => field.validate());
      this.submitted.emit();
      // Wait for parent validation and input bindings before repeating an error.
      afterNextRender(() => {
        if (!this.open()) return;
        if (this.error()) this.notices.show(this.error(), this);
        else this.notices.clear(this);
        const invalid = this.element.nativeElement.querySelector<HTMLElement>(
          'input.ng-invalid, select.ng-invalid, textarea.ng-invalid, input:invalid, select:invalid, textarea:invalid, [aria-invalid="true"]',
        );
        invalid?.focus({ preventScroll: true });
        invalid?.scrollIntoView?.({ block: 'center', behavior: 'instant' });
      }, { injector: this.injector });
    }
  }

  /** Eingabe im Formular: ab jetzt fragt Schließen nach (nur mit CONFIRM_DISCARD). */
  protected markDirty(): void {
    if (this.open() && !this.saving()) this.typed.set(true);
  }

  /** Abbrechen, Schließen-Kreuz, Escape: mit Eingaben erst nachfragen. Escape während der Rückfrage = weiter bearbeiten. */
  protected requestClose(): void {
    if (this.confirmingDiscard()) return this.keepEditing();
    // `changed` kommt erst mit dem nächsten Zeichnen an: Escape direkt nach einer Auswahl verwarf sie sonst ohne Rückfrage.
    if (this.guardDiscard && !this.dirty()) this.app.tick();
    if (this.guardDiscard && this.discardGuard() && this.dirty() && !this.saving()) {
      this.showDiscardPrompt();
      return;
    }
    this.closed.emit();
  }

  /** Für unsavedChangesGuard: Zurück-Taste oder Link, während der Dialog geänderte Eingaben hat. */
  askDiscard(): Promise<boolean> {
    this.answerDiscard(false);
    this.showDiscardPrompt();
    return new Promise((resolve) => (this.discardAnswer = resolve));
  }

  protected discard(): void {
    this.confirmingDiscard.set(false);
    this.typed.set(false);
    const fromNavigation = this.discardAnswer !== null;
    this.answerDiscard(true);
    // Bei der Zurück-Taste schließt der Seitenwechsel den Dialog; sonst schließt ihn das Verwerfen selbst.
    if (!fromNavigation) this.closed.emit();
  }

  protected keepEditing(): void {
    this.confirmingDiscard.set(false);
    this.answerDiscard(false);
    afterNextRender(() => this.element.nativeElement.querySelector<HTMLElement>('.modal-form__body input, .modal-form__body textarea, .modal-form__body select')?.focus(), { injector: this.injector });
  }

  private showDiscardPrompt(): void {
    this.confirmingDelete.set(false);
    this.confirmingDiscard.set(true);
    afterNextRender(() => this.element.nativeElement.querySelector<HTMLElement>('.modal-form__discard .mf-btn--primary')?.focus(), { injector: this.injector });
  }

  private answerDiscard(discard: boolean): void {
    const answer = this.discardAnswer;
    this.discardAnswer = null;
    answer?.(discard);
  }

  protected confirmDelete(): void {
    this.confirmingDelete.set(false);
    this.deleted.emit();
  }
}
