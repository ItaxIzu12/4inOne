import { Component, DestroyRef, computed, effect, inject, input, output, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormBuilder, ReactiveFormsModule } from '@angular/forms';
import { AppIcon } from '../../../shared/ui/icons/app-icon';
import { AppDatePicker } from '../../../shared/ui/form/date-picker';
import { Field } from '../../../shared/ui/form/field';
import { ModalForm } from '../../../shared/ui/form/modal-form';
import { AppSelect } from '../../../shared/ui/form/select';
import { ReisenApi, Trip, TripDraft } from '../data/travel-api.service';
import { addDays, localDay } from '../shared/travel-logic';
import { timezoneOptions } from '../shared/trip-time';
import { matchesQuery } from './trip-list-logic';

type ApiError = { status?: number; error?: Record<string, string[] | string> };

/** Erste Fehlermeldung eines Feldes aus der API-Antwort (DRF: Liste oder Text). */
function fieldError(err: ApiError, key: string): string {
  const value = err?.error?.[key];
  return Array.isArray(value) ? (value[0] ?? '') : (value ?? '');
}

/**
 * Entwürfe ohne Termin (Reisen V2 E5, docs/DECISIONS.md D36) unter „Meine Reisen“: Name, Ziel und Notiz schon festhalten,
 * gemerkte Ideen sammeln – und erst mit „Zeitraum festlegen“ eine Reise daraus machen (gleiche ID, Ideen bleiben).
 * Entwürfe gehören nur mir; Kalender, Heute, Haushalt und Finanzen sehen sie nicht.
 */
@Component({
  selector: 'app-trip-drafts',
  imports: [AppIcon, AppDatePicker, AppSelect, Field, ModalForm, ReactiveFormsModule],
  templateUrl: './trip-drafts.html',
  styleUrls: ['../shared/trip-common.scss', './trip-drafts.scss'],
})
export class TripDrafts {
  private readonly api = inject(ReisenApi);
  private readonly destroy = inject(DestroyRef);
  private readonly fb = inject(FormBuilder);

  /** Aus dem Entwurf ist eine Reise geworden – die Elternansicht öffnet sie */
  readonly planned = output<Trip>();
  /** Suche aus der Werkzeugleiste von Meine Reisen (Name, Ziel, Beschreibung) */
  readonly query = input('');
  /** Anzahl der Entwürfe für den Filter „Entwürfe“ */
  readonly count = output<number>();

  readonly drafts = signal<TripDraft[]>([]);
  readonly shown = computed(() => this.drafts().filter((d) => matchesQuery({ ...d, places: [] }, this.query())));
  readonly loaded = signal(false);
  readonly loadError = signal(false);
  readonly note = signal('');
  readonly today = localDay(new Date());
  readonly timezoneOptions = timezoneOptions();

  // ---------- Entwurf anlegen/bearbeiten ----------
  readonly editing = signal<TripDraft | 'new' | null>(null);
  readonly saving = signal(false);
  readonly error = signal('');
  readonly titleError = signal('');
  readonly form = this.fb.nonNullable.group({ title: [''], destination: [''], notes: [''], budget_amount: [''] });

  // ---------- Zeitraum festlegen ----------
  readonly planning = signal<TripDraft | null>(null);
  readonly planSaving = signal(false);
  readonly planError = signal('');
  readonly planForm = this.fb.nonNullable.group({ destination: [''], start_date: [''], end_date: [''], timezone: [''] });
  readonly endMin = computed(() => this.planStart() || this.today);
  private readonly planStart = signal('');

  constructor() {
    effect(() => this.count.emit(this.drafts().length));
    this.load();
    this.planForm.controls.start_date.valueChanges.pipe(takeUntilDestroyed()).subscribe((value) => {
      this.planStart.set(value);
      const end = this.planForm.controls.end_date.value;
      if (value && (!end || end < value)) this.planForm.controls.end_date.setValue(addDays(value, 6));
    });
  }

  load(): void {
    this.api.drafts().pipe(takeUntilDestroyed(this.destroy)).subscribe({
      next: (list) => {
        this.drafts.set(list);
        this.loadError.set(false);
        this.loaded.set(true);
      },
      error: () => {
        this.loadError.set(true);
        this.loaded.set(true);
      },
    });
  }

  ideaText(d: TripDraft): string {
    return d.idea_count === 1 ? '1 gemerkte Idee' : `${d.idea_count} gemerkte Ideen`;
  }

  openEditor(draft: TripDraft | null): void {
    this.error.set('');
    this.titleError.set('');
    this.note.set('');
    this.form.reset({ title: draft?.title ?? '', destination: draft?.destination ?? '', notes: draft?.notes ?? '', budget_amount: draft?.budget_amount ?? '' });
    this.editing.set(draft ?? 'new');
  }

  save(): void {
    const current = this.editing();
    if (!current || this.saving()) return;
    const v = this.form.getRawValue();
    if (!v.title.trim()) {
      this.titleError.set('Bitte gib dem Entwurf einen Namen.');
      return;
    }
    const budget = v.budget_amount.trim().replace(',', '.');
    if (budget && !/^\d{1,9}(\.\d{1,2})?$/.test(budget)) {
      this.error.set('Bitte einen Betrag wie 2500 oder 2500,50 eingeben.');
      return;
    }
    this.saving.set(true);
    this.error.set('');
    const data = { title: v.title.trim(), destination: v.destination.trim(), notes: v.notes.trim(), budget_amount: budget || null };
    this.api.saveDraft(data, current === 'new' ? undefined : current.id).pipe(takeUntilDestroyed(this.destroy)).subscribe({
      next: (saved) => {
        this.saving.set(false);
        this.editing.set(null);
        this.drafts.update((list) => (list.some((d) => d.id === saved.id) ? list.map((d) => (d.id === saved.id ? saved : d)) : [saved, ...list]));
        this.note.set(current === 'new' ? `Entwurf „${saved.title}“ gemerkt.` : `„${saved.title}“ gespeichert.`);
      },
      error: (err: ApiError) => {
        this.saving.set(false);
        this.titleError.set(fieldError(err, 'title'));
        this.error.set(fieldError(err, 'title') ? '' : fieldError(err, 'detail') || 'Das hat nicht geklappt. Bitte versuche es erneut.');
      },
    });
  }

  remove(): void {
    const current = this.editing();
    if (!current || current === 'new') return;
    this.api.removeDraft(current.id).pipe(takeUntilDestroyed(this.destroy)).subscribe({
      next: () => {
        this.editing.set(null);
        this.drafts.update((list) => list.filter((d) => d.id !== current.id));
        this.note.set(`Entwurf „${current.title}“ gelöscht. Gemerkte Ideen bleiben in Entdecken.`);
      },
      error: () => this.error.set('Löschen hat nicht geklappt. Bitte versuche es erneut.'),
    });
  }

  openPlan(draft: TripDraft): void {
    this.planError.set('');
    this.note.set('');
    this.planForm.reset({ destination: draft.destination, start_date: '', end_date: '', timezone: '' });
    this.planStart.set('');
    this.planning.set(draft);
  }

  plan(): void {
    const draft = this.planning();
    if (!draft || this.planSaving()) return;
    const v = this.planForm.getRawValue();
    if (!v.destination.trim()) {
      this.planError.set('Bitte gib ein Reiseziel an – eine Reise braucht ein Ziel.');
      return;
    }
    if (!v.start_date || !v.end_date) {
      this.planError.set('Bitte ersten und letzten Reisetag wählen.');
      return;
    }
    this.planSaving.set(true);
    this.planError.set('');
    const run = () =>
      this.api.planDraft(draft.id, { start_date: v.start_date, end_date: v.end_date, ...(v.timezone ? { timezone: v.timezone } : {}) })
        .pipe(takeUntilDestroyed(this.destroy))
        .subscribe({
          next: (trip) => {
            this.planSaving.set(false);
            this.planning.set(null);
            this.drafts.update((list) => list.filter((d) => d.id !== draft.id));
            this.planned.emit(trip);
          },
          error: (err: ApiError) => {
            this.planSaving.set(false);
            this.planError.set(fieldError(err, 'destination') || fieldError(err, 'start_date') || fieldError(err, 'end_date') || fieldError(err, 'timezone')
              || 'Das hat nicht geklappt. Bitte versuche es erneut.');
          },
        });
    // Ziel im Dialog geändert: erst am Entwurf speichern, dann planen
    if (v.destination.trim() !== draft.destination) {
      this.api.saveDraft({ destination: v.destination.trim() }, draft.id).pipe(takeUntilDestroyed(this.destroy)).subscribe({
        next: () => run(),
        error: () => {
          this.planSaving.set(false);
          this.planError.set('Das Reiseziel ließ sich nicht speichern. Bitte versuche es erneut.');
        },
      });
    } else {
      run();
    }
  }
}
