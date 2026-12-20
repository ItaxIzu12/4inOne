import { Component, DestroyRef, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Field } from '../../../shared/ui/form/field';
import { ModalForm } from '../../../shared/ui/form/modal-form';
import { AppSelect, SelectOption } from '../../../shared/ui/form/select';
import { PackingCategory, PackingItem, ReisenApi, Trip } from '../data/travel-api.service';
import { PACKING_META, PACKING_ORDER } from '../shared/travel-logic';

/** Was der Dialog öffnet: neues Packstück oder ein bestehendes. */
export type PackingEditorRequest = { item?: PackingItem };

/**
 * Packstück anlegen/bearbeiten (Reise › Vorbereitung › Packliste). Aus travel.ts gelöst (07.12.2026,
 * docs/travel/TRAVEL_DOMAIN_ARCHITECTURE.md § 5; Verhalten unverändert). Speichert selbst über die Reisen-API und
 * meldet das Ergebnis.
 */
@Component({
  selector: 'app-trip-packing-editor',
  imports: [ReactiveFormsModule, ModalForm, Field, AppSelect],
  templateUrl: './trip-packing-editor.html',
  styleUrls: ['../shared/trip-editor-fields.scss'],
})
export class TripPackingEditor {
  private readonly api = inject(ReisenApi);
  private readonly destroy = inject(DestroyRef);
  private readonly fb = inject(FormBuilder);

  readonly trip = input.required<Trip>();
  /** null = geschlossen */
  readonly request = input<PackingEditorRequest | null>(null);
  readonly saved = output<PackingItem>();
  readonly removed = output<number>();
  readonly closed = output<void>();

  readonly categoryOptions: SelectOption[] = PACKING_ORDER.map((value) => ({ value, label: PACKING_META[value].label }));
  readonly editId = computed(() => this.request()?.item?.id);
  readonly saving = signal(false);
  readonly error = signal('');
  readonly form = this.fb.nonNullable.group({
    title: ['', [Validators.required, Validators.maxLength(120)]],
    category: ['SONSTIGES'],
    quantity: ['1'],
    note: ['', Validators.maxLength(240)],
    to_buy: [false],
  });

  constructor() {
    effect(() => {
      const req = this.request();
      if (req) untracked(() => this.reset(req.item));
    });
  }

  private reset(item?: PackingItem): void {
    this.form.reset({
      title: item?.title ?? '',
      category: item?.category ?? 'SONSTIGES',
      quantity: String(item?.quantity ?? 1),
      note: item?.note ?? '',
      to_buy: item?.to_buy ?? false,
    });
    this.error.set('');
  }

  close(): void {
    if (!this.saving()) this.closed.emit();
  }

  save(): void {
    if (this.saving()) return;
    this.form.markAllAsTouched();
    const v = this.form.getRawValue();
    if (!v.title.trim()) {
      this.error.set('Bitte gib einen Namen ein (maximal 120 Zeichen).');
      return;
    }
    const quantity = Math.min(99, Math.max(1, Number(v.quantity) || 1));
    this.saving.set(true);
    this.error.set('');
    const id = this.editId();
    this.api
      .savePackingItem({ trip: this.trip().id, title: v.title.trim(), category: v.category as PackingCategory, quantity, note: v.note.trim(), to_buy: v.to_buy }, id)
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: (saved) => {
          this.saving.set(false);
          this.saved.emit(saved);
        },
        error: () => {
          this.saving.set(false);
          this.error.set('Der Artikel konnte nicht gespeichert werden. Bitte versuche es erneut.');
        },
      });
  }

  remove(): void {
    const id = this.editId();
    if (!id || this.saving()) return;
    this.saving.set(true);
    this.api
      .removePackingItem(id)
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: () => {
          this.saving.set(false);
          this.removed.emit(id);
        },
        error: () => {
          this.saving.set(false);
          this.error.set('Der Artikel konnte nicht gelöscht werden. Bitte versuche es erneut.');
        },
      });
  }
}
