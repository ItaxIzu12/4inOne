import { Component, effect, inject, input, output, signal, untracked } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { AppIcon } from '../../../shared/ui/icons/app-icon';
import { StateBlock } from '../../../shared/ui/data/state-block';
import { ErrorNoticeDirective } from '../../../shared/ui/error-notice/error-notice';
import { Field } from '../../../shared/ui/form/field';
import { Modal } from '../../../shared/ui/modal/modal';
import { RowMenu, RowMenuItem } from '../../../shared/ui/data/row-menu';
import { ApplyTemplateResult, Id, ShoppingTemplateDto } from '../data/household-api.service';
import { HAUSHALT_DATA_PROVIDER } from '../data/household-data-provider';

/**
 * Vorlagen (Home Phase 05, docs/home/HOME_SHOPPING_LISTS.md): wiederkehrende Einkäufe („Wochenbasis“, „Grillabend“)
 * als Liste von Artikeln mit Menge. Anwenden setzt nur, was nicht schon offen auf der Liste steht.
 */
@Component({
  selector: 'app-shopping-templates',
  imports: [AppIcon, ErrorNoticeDirective, Field, Modal, RowMenu, StateBlock],
  templateUrl: './shopping-templates.html',
  styleUrls: ['../shared/household-common.scss', './shopping-templates.scss'],
})
export class ShoppingTemplates {
  private readonly provider = inject(HAUSHALT_DATA_PROVIDER);
  readonly open = input.required<boolean>();
  readonly listId = input.required<Id | null>();
  readonly listName = input('');
  /** Ohne Einträge gibt es nichts zu speichern. */
  readonly listHasItems = input(false);
  readonly closed = output<void>();
  readonly applied = output<{ template: ShoppingTemplateDto; result: ApplyTemplateResult }>();
  readonly changed = output<string>();

  protected readonly templates = signal<ShoppingTemplateDto[] | null>(null);
  protected readonly loadError = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly busy = signal(false);
  protected readonly newName = signal('');
  protected readonly renaming = signal<Id | null>(null);
  protected readonly renameValue = signal('');
  protected readonly confirmDelete = signal<Id | null>(null);
  protected readonly menu: RowMenuItem[] = [
    { key: 'rename', label: 'Umbenennen', icon: 'edit' },
    { key: 'delete', label: 'Vorlage löschen', icon: 'trash', danger: true },
  ];

  constructor() {
    effect(() => {
      if (!this.open()) return;
      untracked(() => {
        this.error.set(null);
        this.newName.set(this.listName());
        this.renaming.set(null);
        this.confirmDelete.set(null);
        this.load();
      });
    });
  }

  protected load(): void {
    this.loadError.set(false);
    this.provider.getTemplates().subscribe({
      next: (rows) => this.templates.set(rows),
      error: () => this.loadError.set(true),
    });
  }

  protected preview(template: ShoppingTemplateDto): string {
    const names = template.items.slice(0, 4).map((i) => i.name);
    return template.items.length > 4 ? `${names.join(', ')} …` : names.join(', ');
  }

  protected apply(template: ShoppingTemplateDto): void {
    const listId = this.listId();
    if (listId === null || this.busy()) return;
    this.run(this.provider.applyTemplate(template.id, listId), (result) => this.applied.emit({ template, result }));
  }

  protected saveFromList(): void {
    const listId = this.listId();
    const name = this.newName().trim();
    if (listId === null || this.busy()) return;
    if (!name) {
      this.error.set('Bitte einen Namen für die Vorlage eingeben.');
      return;
    }
    this.run(this.provider.templateFromList(listId, name), (created) => {
      this.templates.update((rows) => [...(rows ?? []), created].sort((a, b) => a.name.localeCompare(b.name, 'de')));
      this.newName.set('');
      this.changed.emit(`Vorlage „${created.name}“ gespeichert.`);
    });
  }

  protected onMenu(template: ShoppingTemplateDto, key: string): void {
    this.error.set(null);
    if (key === 'rename') {
      this.renaming.set(template.id);
      this.renameValue.set(template.name);
    } else if (key === 'delete') {
      this.confirmDelete.set(template.id);
    }
  }

  protected saveRename(template: ShoppingTemplateDto): void {
    const name = this.renameValue().trim();
    if (!name) {
      this.error.set('Bitte einen Namen eingeben.');
      return;
    }
    this.run(this.provider.updateTemplate(template.id, { name }), (updated) => {
      this.templates.update((rows) => (rows ?? []).map((t) => (t.id === updated.id ? updated : t)));
      this.renaming.set(null);
      this.changed.emit(`Vorlage „${updated.name}“ gespeichert.`);
    });
  }

  protected remove(template: ShoppingTemplateDto): void {
    this.run(this.provider.deleteTemplate(template.id), () => {
      this.templates.update((rows) => (rows ?? []).filter((t) => t.id !== template.id));
      this.confirmDelete.set(null);
      this.changed.emit(`Vorlage „${template.name}“ gelöscht.`);
    });
  }

  private run<T>(request: import('rxjs').Observable<T>, done: (value: T) => void): void {
    this.busy.set(true);
    this.error.set(null);
    request.subscribe({
      next: (value) => {
        this.busy.set(false);
        done(value);
      },
      error: (e: unknown) => {
        this.busy.set(false);
        this.error.set(this.describe(e));
      },
    });
  }

  private describe(e: unknown): string {
    if (e instanceof HttpErrorResponse && e.status === 400 && e.error) {
      const first = Object.values(e.error as Record<string, unknown>).flat()[0];
      if (typeof first === 'string') return first;
    }
    if (e instanceof HttpErrorResponse && e.status === 0) return 'Keine Verbindung. Vorlagen gehen nur mit Netz.';
    return 'Das hat nicht geklappt. Bitte noch einmal versuchen.';
  }
}
