import { Component, DestroyRef, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Field } from '../../../shared/ui/form/field';
import { ModalForm } from '../../../shared/ui/form/modal-form';
import { AppDatePicker } from '../../../shared/ui/form/date-picker';
import { AppTimePicker } from '../../../shared/ui/form/time-picker';
import { AppSelect, SelectOption } from '../../../shared/ui/form/select';
import { ReisenApi, Trip, TripTask } from '../data/travel-api.service';

/** Was der Dialog öffnet: neue Aufgabe (optional mit Titel aus der Schnelleingabe) oder eine bestehende. */
export type TaskEditorRequest = { task?: TripTask; title?: string };

/**
 * Aufgabe anlegen/bearbeiten (Reise › Vorbereitung › Aufgaben). Aus travel.ts gelöst (07.12.2026,
 * docs/travel/TRAVEL_DOMAIN_ARCHITECTURE.md § 5; Verhalten unverändert). Zuständig sein kann jede Person, die mitreist
 * (Backend prüft dasselbe). Speichert selbst über die Reisen-API und meldet das Ergebnis.
 */
@Component({
  selector: 'app-trip-task-editor',
  imports: [ReactiveFormsModule, ModalForm, Field, AppDatePicker, AppTimePicker, AppSelect],
  templateUrl: './trip-task-editor.html',
  styleUrls: ['../shared/trip-editor-fields.scss'],
})
export class TripTaskEditor {
  private readonly api = inject(ReisenApi);
  private readonly destroy = inject(DestroyRef);
  private readonly fb = inject(FormBuilder);

  readonly trip = input.required<Trip>();
  /** null = geschlossen */
  readonly request = input<TaskEditorRequest | null>(null);
  readonly saved = output<TripTask>();
  readonly removed = output<number>();
  readonly closed = output<void>();

  readonly editId = computed(() => this.request()?.task?.id);
  readonly saving = signal(false);
  readonly error = signal('');
  readonly form = this.fb.nonNullable.group({
    title: ['', [Validators.required, Validators.maxLength(120)]],
    due_date: [''],
    due_time: [''],
    assignee: [''],
    note: ['', Validators.maxLength(240)],
  });
  readonly shared = computed(() => this.trip().participants.length > 1);
  readonly assigneeOptions = computed<SelectOption[]>(() => [
    { value: '', label: 'Niemand bestimmtes' },
    ...this.trip().participants.map((p) => ({ value: String(p.user), label: p.is_self ? `${p.display_name} (Du)` : p.display_name })),
  ]);

  constructor() {
    effect(() => {
      const req = this.request();
      if (req) untracked(() => this.reset(req));
    });
  }

  private reset({ task, title = '' }: TaskEditorRequest): void {
    this.form.reset({
      title: task?.title ?? title,
      due_date: task?.due_date ?? '',
      due_time: task?.due_time ? task.due_time.slice(0, 5) : '',
      assignee: task?.assignee ? String(task.assignee) : '',
      note: task?.note ?? '',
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
      this.error.set('Bitte gib einen Titel ein (maximal 120 Zeichen).');
      return;
    }
    if (v.due_time && !v.due_date) {
      this.error.set('Bitte wähle zur Uhrzeit auch ein Datum.');
      return;
    }
    const id = this.editId();
    this.saving.set(true);
    this.error.set('');
    this.api
      .saveTask(
        {
          trip: this.trip().id,
          title: v.title.trim(),
          due_date: v.due_date || null,
          due_time: v.due_date && v.due_time ? v.due_time : null,
          assignee: v.assignee ? Number(v.assignee) : null,
          note: v.note.trim(),
        },
        id,
      )
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: (saved) => {
          this.saving.set(false);
          this.saved.emit(saved);
        },
        error: () => {
          this.saving.set(false);
          this.error.set('Die Aufgabe konnte nicht gespeichert werden. Bitte versuche es erneut.');
        },
      });
  }

  remove(): void {
    const id = this.editId();
    if (!id || this.saving()) return;
    this.saving.set(true);
    this.api
      .removeTask(id)
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: () => {
          this.saving.set(false);
          this.removed.emit(id);
        },
        error: () => {
          this.saving.set(false);
          this.error.set('Die Aufgabe konnte nicht gelöscht werden. Bitte versuche es erneut.');
        },
      });
  }
}
