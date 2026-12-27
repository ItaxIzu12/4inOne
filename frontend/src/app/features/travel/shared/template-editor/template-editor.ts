import { Component, DestroyRef, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, FormGroup, ReactiveFormsModule } from '@angular/forms';
import { AppIcon } from '../../../../shared/ui/icons/app-icon';
import { Field } from '../../../../shared/ui/form/field';
import { ModalForm } from '../../../../shared/ui/form/modal-form';
import { AppSelect, SelectOption } from '../../../../shared/ui/form/select';
import { ChecklistTemplate, PackingCategory, ReisenApi } from '../../data/travel-api.service';
import { MAX_TEMPLATE_ITEMS, TemplateRow, itemsOf, rowsOf } from '../checklist-template-logic';
import { PACKING_META, PACKING_ORDER } from '../travel-logic';

/** Neue Vorlage einer Art oder eine bestehende bearbeiten. */
export type TemplateEditorRequest = { template?: ChecklistTemplate; kind?: ChecklistTemplate['kind'] };

const emptyRow = (): TemplateRow => ({ title: '', category: 'SONSTIGES', quantity: '', daysBefore: '' });

/**
 * Vorlage für Packliste oder Reisevorbereitung anlegen/bearbeiten (docs/travel/TRAVEL_CHECKLIST_TEMPLATES.md): Name und
 * Einträge – Packliste mit Kategorie und Menge, Vorbereitung mit „Tage vor Reisebeginn“. Änderungen gelten nur für
 * künftiges Anwenden; Reisen haben eigene Kopien. Die Art lässt sich nach dem Anlegen nicht ändern.
 */
@Component({
  selector: 'app-template-editor',
  imports: [ReactiveFormsModule, ModalForm, Field, AppIcon, AppSelect],
  templateUrl: './template-editor.html',
  styleUrls: ['../../trip-dialogs.scss', '../trip-common.scss', './template-editor.scss'],
})
export class TemplateEditor {
  private readonly api = inject(ReisenApi);
  private readonly destroy = inject(DestroyRef);

  readonly request = input<TemplateEditorRequest | null>(null);
  readonly saved = output<ChecklistTemplate>();
  readonly removed = output<number>();
  readonly closed = output<void>();

  readonly form = new FormGroup({ title: new FormControl('', { nonNullable: true }) });
  readonly rows = signal<TemplateRow[]>([]);
  readonly saving = signal(false);
  readonly error = signal('');
  readonly submitted = signal(false);
  readonly editing = computed(() => this.request()?.template ?? null);
  readonly kind = computed<ChecklistTemplate['kind']>(() => this.editing()?.kind ?? this.request()?.kind ?? 'PACKING');
  readonly heading = computed(() => {
    const what = this.kind() === 'PACKING' ? 'Packliste' : 'Vorbereitung';
    return this.editing() ? `Vorlage bearbeiten · ${what}` : `Neue Vorlage · ${what}`;
  });
  readonly categoryOptions: SelectOption[] = PACKING_ORDER.map((c) => ({ value: c, label: PACKING_META[c].label }));
  readonly max = MAX_TEMPLATE_ITEMS;

  constructor() {
    effect(() => {
      const req = this.request();
      if (req) untracked(() => this.reset(req));
    });
  }

  private reset(req: TemplateEditorRequest): void {
    this.form.reset({ title: req.template?.title ?? '' });
    this.rows.set(req.template ? [...rowsOf(req.template), emptyRow()] : [emptyRow()]);
    this.error.set('');
    this.submitted.set(false);
  }

  update(index: number, patch: Partial<TemplateRow>): void {
    this.rows.update((rows) => {
      const next = rows.map((r, i) => (i === index ? { ...r, ...patch } : r));
      // Immer eine leere Zeile am Ende – schnelles Tippen auf dem Handy ohne Extra-Knopf
      if (index === rows.length - 1 && patch.title?.trim() && next.length < MAX_TEMPLATE_ITEMS) next.push(emptyRow());
      return next;
    });
  }
  setCategory(index: number, value: string): void {
    this.update(index, { category: value as PackingCategory });
  }
  removeRow(index: number): void {
    this.rows.update((rows) => (rows.length > 1 ? rows.filter((_, i) => i !== index) : [emptyRow()]));
  }
  addRow(): void {
    if (this.rows().length < MAX_TEMPLATE_ITEMS) this.rows.update((rows) => [...rows, emptyRow()]);
  }

  save(): void {
    this.submitted.set(true);
    const title = this.form.controls.title.value.trim();
    if (!title || this.saving()) return;
    const { items, error } = itemsOf(this.kind(), this.rows());
    if (error) {
      this.error.set(error);
      return;
    }
    const id = this.editing()?.id;
    this.saving.set(true);
    this.error.set('');
    this.api
      .saveTemplate(id ? { title, items } : { kind: this.kind(), title, items }, id)
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: (t) => {
          this.saving.set(false);
          this.saved.emit(t);
        },
        error: (err: { error?: Record<string, string[] | string> }) => {
          this.saving.set(false);
          const first = err?.error ? Object.values(err.error)[0] : null;
          this.error.set((Array.isArray(first) ? first[0] : first) || 'Die Vorlage konnte nicht gespeichert werden.');
        },
      });
  }

  remove(): void {
    const t = this.editing();
    if (!t || this.saving()) return;
    this.saving.set(true);
    this.api
      .removeTemplate(t.id)
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: () => (this.saving.set(false), this.removed.emit(t.id)),
        error: () => (this.saving.set(false), this.error.set('Die Vorlage konnte nicht gelöscht werden.')),
      });
  }

  close(): void {
    if (!this.saving()) this.closed.emit();
  }
}
