import { Component, DestroyRef, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormBuilder, ReactiveFormsModule } from '@angular/forms';
import { AppIcon } from '../../../../shared/ui/icons/app-icon';
import { Field } from '../../../../shared/ui/form/field';
import { ModalForm } from '../../../../shared/ui/form/modal-form';
import { AppDatePicker } from '../../../../shared/ui/form/date-picker';
import { AppSelect, SelectOption } from '../../../../shared/ui/form/select';
import { DocumentCategory, TripBooking, ReisenApi, TravelDocument, Trip } from '../../data/travel-api.service';
import { DOCUMENT_META, DOCUMENT_ORDER, REMIND_OPTIONS, SENSITIVE, fileSize } from '../document-logic';
import { BOOKING_META, bookingTitle } from '../booking-logic';
import { SubmissionKey, fileMark } from '../../../../shared/utils/idempotency';

/** Neues Dokument (optional mit vorgewählter Reise) oder ein bestehendes. */
export type DocumentEditorRequest = { document?: TravelDocument; tripId?: number | null; bookingId?: number | null };

const ACCEPT = 'application/pdf,image/png,image/jpeg,image/webp';
const MAX_SIZE = 10 * 1024 * 1024;

/**
 * Reisedokument anlegen/bearbeiten (Reisen V2 Stufe 4, D32): Kategorie als Chips (eigene Bezeichnung möglich), Name,
 * Reise (optional), „gültig bis“, bei Ausweis/Visum das Ausstellerland. Datei optional – bei Ausweisen ausdrücklich
 * nicht nötig; ein Scan wird verschlüsselt gespeichert und bleibt privat. Speichert selbst über die Reisen-API.
 */
@Component({
  selector: 'app-document-editor',
  imports: [ReactiveFormsModule, ModalForm, Field, AppIcon, AppDatePicker, AppSelect],
  templateUrl: './document-editor.html',
  styleUrls: ['../../trip-dialogs.scss', '../trip-common.scss', './document-editor.scss'],
})
export class DocumentEditor {
  private readonly api = inject(ReisenApi);
  /** Noch einmal gesendet (etwa nach einem Verbindungsfehler) bleibt es ein Eintrag. */
  private readonly submission = new SubmissionKey();
  private readonly destroy = inject(DestroyRef);
  private readonly fb = inject(FormBuilder);

  readonly request = input<DocumentEditorRequest | null>(null);
  /** Reisen zur Auswahl (Seite „Dokumente & Checklisten“); in einer Reise leer = feste Reise aus der Anfrage. */
  readonly trips = input<Trip[]>([]);
  /** Buchungen der Reise – Dokument optional einer Buchung zuordnen (Planung 05.12.2026). */
  readonly bookings = input<TripBooking[]>([]);
  readonly saved = output<TravelDocument>();
  readonly removed = output<number>();
  readonly closed = output<void>();

  readonly categories = DOCUMENT_ORDER.map((value) => ({ value, ...DOCUMENT_META[value] }));
  readonly accept = ACCEPT;
  readonly category = signal<DocumentCategory>('BOOKING');
  readonly editing = computed(() => this.request()?.document ?? null);
  readonly sensitive = computed(() => SENSITIVE.includes(this.category()));
  readonly file = signal<File | null>(null);
  /** Vorhandene Datei beim Speichern löschen (Angaben bleiben) */
  readonly removeFile = signal(false);
  readonly remindOptions: SelectOption[] = [{ value: '', label: 'Keine Erinnerung' }, ...REMIND_OPTIONS.map((o) => ({ value: String(o.value), label: o.label }))];
  /** Erinnerung nur mit „gültig bis“ (das Backend prüft dasselbe) */
  readonly validValue = signal('');
  readonly saving = signal(false);
  readonly error = signal('');
  readonly fileError = signal('');
  readonly submitted = signal(false);
  readonly tripOptions = computed<SelectOption[]>(() => [{ value: '', label: 'Keine Reise (z. B. Jahrespolice)' },
    ...this.trips().map((t) => ({ value: String(t.id), label: t.title }))]);
  readonly visibilityOptions: SelectOption[] = [
    { value: 'PRIVATE', label: 'Nur ich' },
    { value: 'TRIP', label: 'Für Mitreisende dieser Reise' },
  ];
  protected readonly size = fileSize;

  readonly form = this.fb.nonNullable.group({
    title: [''],
    custom_category: [''],
    trip: [''],
    valid_until: [''],
    remind_days_before: [''],
    issuing_country: [''],
    visibility: ['PRIVATE'],
    note: [''],
    booking: [''],
  });
  /** Buchungen der gewählten Reise zur Auswahl (leer = keine Auswahl anzeigen). */
  readonly bookingOptions = computed<SelectOption[]>(() => {
    const tripId = Number(this.tripValue() || this.editing()?.trip || this.request()?.tripId || 0);
    const own = this.bookings().filter((b) => b.trip === tripId);
    return own.length ? [{ value: '', label: 'Keiner Buchung zugeordnet' }, ...own.map((b) => ({ value: String(b.id), label: `${BOOKING_META[b.kind].label} · ${bookingTitle(b)}` }))] : [];
  });

  constructor() {
    effect(() => {
      const req = this.request();
      if (req) untracked(() => this.reset(req));
    });
    this.form.controls.valid_until.valueChanges.pipe(takeUntilDestroyed(this.destroy)).subscribe((v) => {
      this.validValue.set(v ?? '');
      if (!v) this.form.controls.remind_days_before.setValue('');
    });
  }

  private reset(req: DocumentEditorRequest): void {
    const d = req.document;
    this.category.set(d?.category ?? 'BOOKING');
    this.file.set(null);
    this.removeFile.set(false);
    this.error.set('');
    this.fileError.set('');
    this.submitted.set(false);
    this.form.reset({
      title: d?.title ?? '',
      custom_category: d?.custom_category ?? '',
      trip: d?.trip ? String(d.trip) : req.tripId ? String(req.tripId) : '',
      valid_until: d?.valid_until ?? '',
      remind_days_before: d?.remind_days_before ? String(d.remind_days_before) : '',
      issuing_country: d?.issuing_country ?? '',
      visibility: d?.visibility ?? 'PRIVATE',
      note: d?.note ?? '',
      booking: d?.booking ? String(d.booking) : req.bookingId ? String(req.bookingId) : '',
    });
    this.tripValue.set(this.form.controls.trip.value);
    this.validValue.set(this.form.controls.valid_until.value);
  }

  readonly title = computed(() => (this.editing() ? 'Dokument bearbeiten' : 'Dokument hinzufügen'));
  private readonly tripValue = signal('');
  /** „Für Mitreisende“ nur bei einer Reise und nie bei Ausweis/Visum (D32; das Backend prüft dasselbe). */
  readonly showVisibility = computed(() =>
    !this.sensitive() && (this.trips().length ? !!this.tripValue() : !!(this.editing()?.trip ?? this.request()?.tripId)),
  );

  setCategory(category: DocumentCategory): void {
    this.category.set(category);
    if (SENSITIVE.includes(category)) this.form.controls.visibility.setValue('PRIVATE');
  }
  tripChanged(value: string): void {
    this.form.controls.trip.setValue(value);
    this.tripValue.set(value);
    this.form.controls.booking.setValue(''); // eine Buchung gehört immer zu genau einer Reise
    if (!value) this.form.controls.visibility.setValue('PRIVATE');
  }
  pick(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0] ?? null;
    input.value = '';
    this.fileError.set('');
    if (!file) return;
    if (!ACCEPT.split(',').includes(file.type)) {
      this.fileError.set('Bitte ein PDF oder ein Foto (JPG, PNG, WebP) wählen.');
      return;
    }
    if (file.size > MAX_SIZE) {
      this.fileError.set('Die Datei ist größer als 10 MB.');
      return;
    }
    this.file.set(file);
    this.removeFile.set(false);
  }

  save(): void {
    this.submitted.set(true);
    const v = this.form.getRawValue();
    if (!v.title.trim() || this.saving()) return;
    const trip = this.trips().length ? (v.trip ? Number(v.trip) : null) : (this.editing()?.trip ?? this.request()?.tripId ?? null);
    const data: Partial<TravelDocument> & { remove_file?: boolean } = {
      category: this.category(),
      custom_category: v.custom_category.trim(),
      title: v.title.trim(),
      trip,
      valid_until: v.valid_until || null,
      remind_days_before: v.valid_until && v.remind_days_before ? Number(v.remind_days_before) : null,
      issuing_country: this.sensitive() ? v.issuing_country.trim() : '',
      visibility: trip && !this.sensitive() ? (v.visibility as TravelDocument['visibility']) : 'PRIVATE',
      note: v.note.trim(),
      booking: trip && v.booking && this.bookingOptions().some((o) => o.value === v.booking) ? Number(v.booking) : null,
    };
    if (this.removeFile() && !this.file() && this.editing()?.has_file) data.remove_file = true;
    this.saving.set(true);
    this.error.set('');
    this.api
      .saveDocument(data, this.file(), this.editing()?.id, this.submission.for([data, fileMark(this.file())]))
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: (doc) => {
          this.submission.reset();
          this.saving.set(false);
          this.saved.emit(doc);
        },
        error: (err: { error?: Record<string, string[] | string> }) => {
          this.saving.set(false);
          const first = err?.error ? Object.values(err.error)[0] : null;
          this.error.set((Array.isArray(first) ? first[0] : first) || 'Das Dokument konnte nicht gespeichert werden.');
        },
      });
  }

  remove(): void {
    const doc = this.editing();
    if (!doc || this.saving()) return;
    this.saving.set(true);
    this.api
      .removeDocument(doc.id)
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: () => (this.saving.set(false), this.removed.emit(doc.id)),
        error: () => (this.saving.set(false), this.error.set('Das Dokument konnte nicht gelöscht werden.')),
      });
  }

  close(): void {
    if (!this.saving()) this.closed.emit();
  }
}
