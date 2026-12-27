import { HttpErrorResponse } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import { Field } from '../../../shared/ui/form/field';
import { ModalForm } from '../../../shared/ui/form/modal-form';
import { AppSelect, SelectOption } from '../../../shared/ui/form/select';
import { DashboardList } from '../data/dashboard.models';
import { Id } from '../data/household-api.service';
import { HAUSHALT_DATA_PROVIDER } from '../data/household-data-provider';

/** Was gespeichert wurde – für die Rückmeldung und das Neuladen der Übersicht. */
export interface QuickItemSaved {
  name: string;
  listName: string;
}

/**
 * Haushalt › Übersicht (Home Phase 09): „Einkaufsartikel hinzufügen“ ohne die Übersicht zu verlassen. Derselbe
 * Endpunkt wie die Eingabezeile im Einkauf (POST einkauf/eintraege/); vorgewählt ist die zuletzt verwendete Liste.
 * Erfolg erst nach der Antwort des Servers; bei Fehler bleibt der Dialog offen und zeigt ihn.
 */
@Component({
  selector: 'app-quick-shopping-item',
  imports: [AppSelect, Field, ModalForm],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-modal-form
      [open]="open()"
      title="Einkaufsartikel hinzufügen"
      submitLabel="Hinzufügen"
      submitIcon="plus"
      icon="cart"
      [saving]="saving()"
      [error]="error()"
      (submitted)="submit()"
      (closed)="closed.emit()"
    >
      <app-field label="Artikel" [error]="nameError()">
        <input id="quick-item-name" type="text" maxlength="120" autocomplete="off" placeholder="z. B. Milch" [value]="name()" (input)="name.set($any($event.target).value)" />
      </app-field>
      <div class="field-row">
        <app-field label="Menge" [optional]="true">
          <input id="quick-item-quantity" type="text" maxlength="40" autocomplete="off" placeholder="z. B. 2 l" [value]="quantity()" (input)="quantity.set($any($event.target).value)" />
        </app-field>
        @if (listOptions().length > 1) {
          <app-field label="Liste">
            <app-select [options]="listOptions()" [value]="listValue()" (valueChange)="listValue.set($event)" />
          </app-field>
        }
      </div>
    </app-modal-form>
  `,
  styleUrls: ['../shared/household-common.scss'],
})
export class QuickShoppingItem {
  private readonly provider = inject(HAUSHALT_DATA_PROVIDER);

  readonly open = input.required<boolean>();
  readonly lists = input<DashboardList[]>([]);
  readonly preselect = input<Id | null>(null);
  readonly closed = output<void>();
  readonly saved = output<QuickItemSaved>();

  protected readonly name = signal('');
  protected readonly quantity = signal('');
  protected readonly listValue = signal('');
  protected readonly saving = signal(false);
  protected readonly error = signal('');
  protected readonly tried = signal(false);
  protected readonly nameError = computed(() => (this.tried() && !this.name().trim() ? 'Bitte gib einen Artikel ein.' : ''));
  protected readonly listOptions = computed<SelectOption[]>(() => this.lists().map((l) => ({ value: String(l.id), label: l.name })));

  constructor() {
    let wasOpen = false;
    effect(() => {
      const open = this.open();
      untracked(() => {
        if (open && !wasOpen) {
          this.name.set('');
          this.quantity.set('');
          this.error.set('');
          this.tried.set(false);
          this.saving.set(false);
          const pre = this.preselect() ?? this.lists()[0]?.id ?? null;
          this.listValue.set(pre === null ? '' : String(pre));
        }
        wasOpen = open;
      });
    });
  }

  protected submit(): void {
    this.tried.set(true);
    const name = this.name().trim();
    if (!name || this.saving()) return;
    this.saving.set(true);
    this.error.set('');
    const list = this.lists().find((l) => String(l.id) === this.listValue()) ?? null;
    const listId: Id | null = list?.id ?? null;
    this.provider.addItem(name, this.quantity().trim(), null, listId).subscribe({
      next: () => {
        this.saving.set(false);
        this.saved.emit({ name, listName: list?.name ?? '' });
      },
      error: (e: unknown) => {
        this.saving.set(false);
        const detail = e instanceof HttpErrorResponse ? (e.error?.name?.[0] ?? e.error?.detail) : null;
        this.error.set(typeof detail === 'string' ? detail : 'Der Artikel konnte nicht hinzugefügt werden. Bitte noch einmal versuchen.');
      },
    });
  }
}
