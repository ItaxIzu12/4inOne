import { Component, input, output, signal } from '@angular/core';
import { AppIcon } from '../../../shared/ui/icons/app-icon';

let uid = 0;

/**
 * „Eigene Vorlagen“ (Reisen V2 Stufe 4) für Packliste und Reisevorbereitung: gespeicherte Vorlagen anwenden (öffnet den
 * Vorschlagsdialog – übernommen wird nur Angehaktes) und die aktuelle Liste unter einem Namen als Vorlage speichern.
 */
@Component({
  selector: 'app-template-menu',
  imports: [AppIcon],
  template: `
    <div class="tm">
      <button type="button" class="link" [attr.aria-expanded]="open()" [attr.aria-controls]="listId" (click)="open.set(!open())">
        <app-icon name="clipboard" aria-hidden="true" />Eigene Vorlagen
      </button>
      @if (open()) {
        <div class="tm__panel" [id]="listId">
          @if (templates().length) {
            <ul class="tm__list">
              @for (t of templates(); track t.id) {
                <li><button type="button" class="tm__item" (click)="use.emit(t.id); open.set(false)">{{ t.label }}<app-icon name="arrow" aria-hidden="true" /></button></li>
              }
            </ul>
          } @else {
            <p class="tm__empty">Noch keine eigenen Vorlagen.</p>
          }
          @if (canSave()) {
            <form class="tm__save" (submit)="$event.preventDefault(); submit(name.value); name.value = ''">
              <label [for]="inputId">Aktuelle Liste als Vorlage speichern</label>
              <div class="tm__row">
                <input #name [id]="inputId" maxlength="80" placeholder="z. B. Städtetrip Winter" autocomplete="off" />
                <button type="submit" class="tm__btn">Speichern</button>
              </div>
            </form>
          }
          @if (note()) {
            <p class="tm__note" role="status">{{ note() }}</p>
          }
        </div>
      }
    </div>
  `,
  styles: `
    .tm { margin: 0; }
    .link { display: inline-flex; align-items: center; gap: var(--space-2); min-height: 44px; padding: 0; border: 0; background: none; color: var(--text-link-hover);
      font: inherit; font-size: var(--fs-secondary); font-weight: 600; cursor: pointer; }
    .link app-icon, .tm__item app-icon { width: 16px; height: 16px; }
    .tm__panel { display: grid; gap: var(--space-2); margin-top: var(--space-1); padding: var(--space-3); border: var(--border-width) solid var(--border-subtle); border-radius: var(--radius-md);
      background: var(--surface-card); }
    .tm__list { display: grid; gap: var(--space-1); margin: 0; padding: 0; list-style: none; }
    .tm__item { display: flex; align-items: center; justify-content: space-between; width: 100%; min-height: 44px; padding: 0 var(--space-2); border: 0;
      border-radius: var(--radius-sm); background: var(--surface-sunken); color: var(--text-primary); font: inherit; text-align: left; cursor: pointer; }
    .tm__item:hover { background: var(--surface-hover); }
    .tm__empty, .tm__note { margin: 0; color: var(--text-secondary); font-size: var(--fs-meta); }
    .tm__save label { display: block; margin-bottom: var(--space-2); font-size: var(--fs-label); font-weight: 700; }
    .tm__row { display: flex; gap: var(--space-2); }
    .tm__row input { flex: 1; min-width: 0; min-height: 44px; padding: 0 var(--space-3); border: var(--border-width) solid var(--border-control); border-radius: var(--radius-md);
      background: var(--surface-card); color: var(--text-primary); font: inherit; }
    .tm__btn { min-height: 44px; padding: 0 var(--space-3); border: 0; border-radius: var(--radius-md); background: var(--travel-fill); color: var(--travel-on);
      font: inherit; font-weight: 600; cursor: pointer; }
  `,
})
export class TemplateMenu {
  readonly templates = input<{ id: number; label: string }[]>([]);
  readonly canSave = input(false);
  readonly note = input('');
  readonly use = output<number>();
  readonly save = output<string>();
  readonly open = signal(false);
  protected readonly listId = `tm-${++uid}`;
  protected readonly inputId = `tm-name-${uid}`;

  submit(name: string): void {
    if (name.trim()) this.save.emit(name.trim());
  }
}
