import { Component, DestroyRef, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Field } from '../../../shared/ui/form/field';
import { ModalForm } from '../../../shared/ui/form/modal-form';
import { AppDatePicker } from '../../../shared/ui/form/date-picker';
import { todayIso } from '../../../shared/ui/form/date-utils';
import { ReisenApi, Trip } from '../data/travel-api.service';

/**
 * Reise duplizieren (docs/travel/TRAVEL_MY_TRIPS.md § 2; aus travel.ts gelöst, O3 Teil 2, 08.12.2026 – unverändert):
 * neue Reise nach Vorlage mit derselben Dauer, nie Buchungen, Ausgaben, Dokumente, Mitreisende oder Titelbild.
 */
@Component({
  selector: 'app-trip-duplicate-editor',
  imports: [ReactiveFormsModule, ModalForm, Field, AppDatePicker],
  templateUrl: './trip-duplicate-editor.html',
  styleUrls: ['../shared/trip-dialog-base.scss', '../trip-dialogs.scss', '../shared/trip-editor-fields.scss'],
})
export class TripDuplicateEditor {
  private readonly api = inject(ReisenApi);
  private readonly destroy = inject(DestroyRef);
  private readonly fb = inject(FormBuilder);

  /** null = geschlossen */
  readonly source = input<Trip | null>(null);
  readonly copied = output<Trip>();
  readonly closed = output<void>();

  readonly saving = signal(false);
  readonly error = signal('');
  readonly touched = signal(false);
  readonly today = signal(todayIso());
  readonly form = this.fb.nonNullable.group({
    title: ['', Validators.maxLength(120)],
    start_date: [''],
    packing: [true],
    tasks: [true],
    events: [true],
    budget: [true],
  });
  private readonly start = signal('');
  readonly dateError = computed(() => {
    const start = this.start();
    if (!this.touched()) return '';
    if (!start) return 'Bitte wähle den ersten Tag der neuen Reise.';
    return start < this.today() ? 'Der erste Tag darf nicht vor heute liegen.' : '';
  });

  constructor() {
    effect(() => {
      const trip = this.source();
      if (trip) untracked(() => this.reset(trip));
    });
  }

  durationText(trip: Trip): string {
    const days = Math.round((Date.parse(trip.end_date) - Date.parse(trip.start_date)) / 86_400_000) + 1;
    return days === 1 ? '1 Tag' : `${days} Tage`;
  }
  private reset(trip: Trip): void {
    this.today.set(todayIso());
    this.form.reset({ title: `${trip.title} (Kopie)`.slice(0, 120), start_date: '', packing: true, tasks: true, events: true, budget: true });
    this.start.set('');
    this.touched.set(false);
    this.error.set('');
  }
  save(): void {
    const source = this.source();
    if (!source || this.saving()) return;
    const v = this.form.getRawValue();
    this.start.set(v.start_date);
    this.touched.set(true);
    if (this.dateError()) return;
    this.saving.set(true);
    this.error.set('');
    this.api
      .duplicateTrip(source.id, { title: v.title.trim(), start_date: v.start_date, packing: v.packing, tasks: v.tasks, events: v.events, budget: v.budget })
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: (copy) => {
          this.saving.set(false);
          this.copied.emit(copy);
        },
        error: (err: { error?: { start_date?: string[]; title?: string[]; detail?: string } }) => {
          this.saving.set(false);
          const e = err?.error;
          this.error.set(e?.start_date?.[0] || e?.title?.[0] || e?.detail || 'Die Kopie konnte nicht angelegt werden. Bitte versuche es erneut.');
        },
      });
  }
}
