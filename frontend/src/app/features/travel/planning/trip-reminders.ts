import { ChangeDetectionStrategy, Component, DestroyRef, computed, effect, inject, input, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { AppIcon } from '../../../shared/ui/icons/app-icon';
import { AppDatePicker } from '../../../shared/ui/form/date-picker';
import { AppTimePicker } from '../../../shared/ui/form/time-picker';
import { Field } from '../../../shared/ui/form/field';
import { ModalForm } from '../../../shared/ui/form/modal-form';
import { ReisenApi, Trip, TripReminder } from '../data/travel-api.service';
import { localDay } from '../shared/travel-logic';

/** Ortszeit-Wort aus einer Zone („Europe/Lisbon“ → „Lisbon“). */
function zoneWord(zone: string): string {
  return zone.split('/').pop()?.replace(/_/g, ' ') ?? zone;
}
function deviceZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || '';
  } catch {
    return '';
  }
}

/**
 * Reise › Vorbereitung › „Meine Erinnerungen“ (Travel R5, docs/travel/TRAVEL_REMINDER_SYSTEM.md): eigene Erinnerungen,
 * nur für mich – auch mit Rolle „Ansehen“. Zum eingetragenen Zeitpunkt (Ortszeit der Reise) erscheinen sie in der Glocke,
 * auf Wunsch auch als Push (Einstellungen › Profil › Reise-Erinnerungen). Lädt und speichert selbst über die Reisen-API.
 */
@Component({
  selector: 'app-trip-reminders',
  imports: [AppIcon, ReactiveFormsModule, ModalForm, Field, AppDatePicker, AppTimePicker],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './trip-reminders.html',
  styleUrls: ['../shared/trip-common.scss', '../shared/trip-editor-fields.scss', './trip-reminders.scss'],
})
export class TripReminders {
  private readonly api = inject(ReisenApi);
  private readonly destroy = inject(DestroyRef);
  private readonly fb = inject(FormBuilder);
  readonly trip = input.required<Trip>();

  readonly items = signal<TripReminder[]>([]);
  readonly loaded = signal(false);
  readonly loadError = signal('');
  /** null = Dialog zu, 0 = neue Erinnerung, sonst die ID der bearbeiteten */
  readonly editing = signal<number | null>(null);
  readonly saving = signal(false);
  readonly error = signal('');
  readonly status = signal('');
  readonly form = this.fb.nonNullable.group({
    title: ['', [Validators.required, Validators.maxLength(120)]],
    date: ['', Validators.required],
    time: ['', Validators.required],
    note: ['', Validators.maxLength(240)],
  });

  /** Zone, in der die Uhrzeit gilt: die der Reise, sonst die des Geräts (Backend: die des Servers). */
  readonly zone = computed(() => this.trip().timezone || deviceZone());
  readonly zoneHint = computed(() => (this.trip().timezone ? `Uhrzeit in Ortszeit ${zoneWord(this.trip().timezone ?? '')}.` : 'Uhrzeit in deiner Zeitzone.'));
  readonly now = signal(new Date().toISOString());
  readonly upcoming = computed(() => this.items().filter((r) => r.remind_at > this.now()));
  readonly past = computed(() => this.items().filter((r) => r.remind_at <= this.now()));

  constructor() {
    effect((onCleanup) => {
      const id = this.trip().id;
      this.loaded.set(false);
      this.loadError.set('');
      const sub = this.api.tripReminders(id).subscribe({
        next: (rows) => {
          this.items.set(rows);
          this.now.set(new Date().toISOString());
          this.loaded.set(true);
        },
        error: () => this.loadError.set('Deine Erinnerungen konnten nicht geladen werden.'),
      });
      onCleanup(() => sub.unsubscribe());
    });
  }

  /** „Fr., 30. Dez., 20:00 Uhr“ – in der Zone der Erinnerung; eine andere als die der Reise wird genannt. */
  when(r: TripReminder): string {
    const day = new Date(`${r.date}T12:00`).toLocaleDateString('de-DE', { weekday: 'short', day: 'numeric', month: 'short' });
    const other = r.timezone && r.timezone !== this.zone() ? ` Ortszeit ${zoneWord(r.timezone)}` : '';
    return `${day}, ${r.time.slice(0, 5)} Uhr${other}`;
  }

  open(r?: TripReminder): void {
    this.form.reset({ title: r?.title ?? '', date: r?.date ?? this.trip().start_date ?? localDay(new Date()), time: r?.time.slice(0, 5) ?? '18:00', note: r?.note ?? '' });
    this.error.set('');
    this.status.set('');
    this.editing.set(r?.id ?? 0);
  }
  close(): void {
    if (!this.saving()) this.editing.set(null);
  }

  save(): void {
    if (this.saving()) return;
    this.form.markAllAsTouched();
    const v = this.form.getRawValue();
    if (!v.title.trim() || !v.date || !v.time) {
      this.error.set('Bitte gib Titel, Datum und Uhrzeit an.');
      return;
    }
    const id = this.editing() || undefined;
    this.saving.set(true);
    this.error.set('');
    const data = { trip: this.trip().id, title: v.title.trim(), date: v.date, time: v.time, note: v.note.trim(), ...(id ? {} : { timezone: this.trip().timezone ? '' : deviceZone() }) };
    this.api
      .saveTripReminder(data, id)
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: (saved) => {
          this.saving.set(false);
          this.items.set([...this.items().filter((r) => r.id !== saved.id), saved].sort((a, b) => a.remind_at.localeCompare(b.remind_at)));
          this.now.set(new Date().toISOString());
          this.editing.set(null);
          this.status.set(id ? 'Erinnerung gespeichert.' : 'Erinnerung angelegt.');
        },
        error: (err: { error?: Record<string, string[] | string> }) => {
          this.saving.set(false);
          const body = err?.error ?? {};
          const first = Object.values(body).flat()[0];
          this.error.set(typeof first === 'string' && first ? first : 'Die Erinnerung konnte nicht gespeichert werden. Bitte versuche es erneut.');
        },
      });
  }

  remove(): void {
    const id = this.editing();
    if (!id || this.saving()) return;
    this.saving.set(true);
    this.api
      .deleteTripReminder(id)
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: () => {
          this.saving.set(false);
          this.items.set(this.items().filter((r) => r.id !== id));
          this.editing.set(null);
          this.status.set('Erinnerung gelöscht.');
        },
        error: () => {
          this.saving.set(false);
          this.error.set('Die Erinnerung konnte nicht gelöscht werden. Bitte versuche es erneut.');
        },
      });
  }
}
