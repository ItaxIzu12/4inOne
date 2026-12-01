import { Component, DestroyRef, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormBuilder, ReactiveFormsModule } from '@angular/forms';
import { AppIcon } from '../../../shared/ui/icons/app-icon';
import { Field } from '../../../shared/ui/form/field';
import { ModalForm } from '../../../shared/ui/form/modal-form';
import { AppDatePicker } from '../../../shared/ui/form/date-picker';
import { AppTimePicker } from '../../../shared/ui/form/time-picker';
import { AppSelect, SelectOption } from '../../../shared/ui/form/select';
import { AmountInput } from '../../../shared/ui/directives/amount-input';
import { CURRENCY_OPTIONS } from '../../../shared/ui/currency/currencies';
import { parseMoneyInput } from '../../../shared/ui/currency/money-input';
import { SubmissionKey } from '../../../shared/utils/idempotency';
import { BookingKind, BookingStatus, ReisenApi, Trip, TripBooking } from '../data/travel-api.service';
import { BOOKING_FIELDS, BOOKING_META, BOOKING_ORDER, BOOKING_STATUS } from '../shared/booking-logic';
import { deviceZone, timezoneOptions } from '../shared/trip-time';

/** Was der Dialog öffnet: eine neue Buchung (Art vorgewählt) oder eine bestehende. */
export type BookingEditorRequest = { kind: BookingKind; booking?: undefined } | { booking: TripBooking; kind?: undefined };

/**
 * Buchung anlegen/bearbeiten (Reisen V2 Stufe 2): Art als Chips, darunter nur die Felder dieser Art. Zeiten sind
 * Ortszeit mit Zeitzone (Standard: Zone der Reise, sonst dieses Gerät); die Zeitpunkte rechnet das Backend. Die
 * Buchungsnummer wird nie angezeigt, nur ersetzt (verschlüsselt gespeichert, gekürzt gezeigt). Speichert selbst über
 * die Reisen-API und meldet das Ergebnis.
 */
@Component({
  selector: 'app-booking-editor',
  imports: [ReactiveFormsModule, ModalForm, Field, AppIcon, AppDatePicker, AppTimePicker, AppSelect, AmountInput],
  templateUrl: './booking-editor.html',
  styleUrls: ['../trip-dialogs.scss', './booking-editor.scss'],
})
export class BookingEditor {
  private readonly api = inject(ReisenApi);
  private readonly destroy = inject(DestroyRef);
  private readonly fb = inject(FormBuilder);
  private readonly key = new SubmissionKey();

  readonly trip = input.required<Trip>();
  /** null = geschlossen */
  readonly request = input<BookingEditorRequest | null>(null);
  readonly saved = output<TripBooking>();
  readonly removed = output<number>();
  readonly closed = output<void>();

  readonly kinds = BOOKING_ORDER.map((value) => ({ value, ...BOOKING_META[value] }));
  readonly statusOptions: SelectOption[] = (Object.keys(BOOKING_STATUS) as BookingStatus[]).map((value) => ({ value, label: BOOKING_STATUS[value].label }));
  readonly zoneOptions = timezoneOptions();
  readonly currencyOptions = CURRENCY_OPTIONS;
  readonly visibilityOptions: SelectOption[] = [
    { value: 'TRIP', label: 'Für Mitreisende' },
    { value: 'PRIVATE', label: 'Nur ich' },
  ];

  readonly kind = signal<BookingKind>('STAY');
  readonly fields = computed(() => BOOKING_FIELDS[this.kind()]);
  readonly icon = computed(() => BOOKING_META[this.kind()].icon);
  readonly editing = computed(() => this.request()?.booking ?? null);
  readonly saving = signal(false);
  readonly error = signal('');
  readonly submitted = signal(false);

  readonly form = this.fb.nonNullable.group({
    title: [''],
    status: ['PLANNED'],
    provider: [''],
    start_date: [''],
    start_time: [''],
    start_tz: [''],
    end_date: [''],
    end_time: [''],
    end_tz: [''],
    from_place: [''],
    to_place: [''],
    address: [''],
    reference: [''],
    free_cancellation_until: [''],
    cost_amount: [''],
    cost_currency: [''],
    note: [''],
    visibility: ['TRIP'],
  });

  constructor() {
    effect(() => {
      const req = this.request();
      if (req) untracked(() => this.reset(req));
    });
  }

  private reset(req: BookingEditorRequest): void {
    const trip = this.trip();
    const zone = trip.timezone || deviceZone();
    const b = req.booking;
    const kind = b?.kind ?? req.kind ?? 'STAY';
    this.kind.set(kind);
    this.error.set('');
    this.submitted.set(false);
    this.key.reset();
    this.form.reset({
      title: b?.title ?? '',
      status: b?.status ?? 'PLANNED',
      provider: b?.provider ?? '',
      start_date: b?.start_date ?? trip.start_date,
      start_time: b?.start_time?.slice(0, 5) ?? '',
      start_tz: b?.start_tz || (kind === 'FLIGHT' ? deviceZone() : zone),
      end_date: b?.end_date ?? (kind === 'STAY' || kind === 'CAR_RENTAL' ? trip.end_date : ''),
      end_time: b?.end_time?.slice(0, 5) ?? '',
      end_tz: b?.end_tz || zone,
      from_place: b?.from_place ?? '',
      to_place: b?.to_place ?? '',
      address: b?.address ?? '',
      reference: '',
      free_cancellation_until: b?.free_cancellation_until ?? '',
      cost_amount: b?.cost_amount ? b.cost_amount.replace('.', ',') : '',
      cost_currency: b?.cost_currency || trip.currency,
      note: b?.note ?? '',
      visibility: b?.visibility ?? (kind === 'FLIGHT' || kind === 'TRAIN' ? 'PRIVATE' : 'TRIP'),
    });
  }

  readonly title = computed(() => {
    const label = BOOKING_META[this.kind()].label;
    return this.editing() ? `${label} bearbeiten` : `${label} hinzufügen`;
  });
  /** Nummer und Sichtbarkeit ändert nur, wer die Buchung eingetragen hat (Backend prüft dasselbe). */
  readonly ownsBooking = computed(() => !this.editing() || this.editing()!.mine);

  setKind(kind: BookingKind): void {
    if (this.editing()) return; // die Art einer bestehenden Buchung bleibt
    this.kind.set(kind);
    const v = this.form.getRawValue();
    const trip = this.trip();
    if ((kind === 'STAY' || kind === 'CAR_RENTAL') && !v.end_date) this.form.controls.end_date.setValue(trip.end_date);
    this.form.controls.visibility.setValue(kind === 'FLIGHT' || kind === 'TRAIN' ? 'PRIVATE' : 'TRIP');
  }

  /** Fehlermeldung je Feld – erst nach „Speichern“ (wie alle Reise-Dialoge). */
  fieldError(name: string): string {
    if (!this.submitted()) return '';
    return this.problems()[name] ?? '';
  }
  private problems(): Record<string, string> {
    const v = this.form.getRawValue();
    const f = this.fields();
    const out: Record<string, string> = {};
    const kind = this.kind();
    if ((kind === 'STAY' || kind === 'ACTIVITY' || kind === 'OTHER') && !v.title.trim()) out['title'] = 'Bitte gib einen Namen an.';
    if (f.from && !f.from.includes('optional') && !v.from_place.trim()) out['from_place'] = 'Bitte ausfüllen.';
    if (f.to && !f.to.includes('optional') && !v.to_place.trim()) out['to_place'] = 'Bitte ausfüllen.';
    if (!v.start_date) out['start_date'] = 'Bitte wähle ein Datum.';
    if (f.needsTime && !v.start_time) out['start_time'] = 'Bitte gib die Uhrzeit an.';
    if (f.needsEnd && !v.end_date) out['end_date'] = 'Bitte wähle ein Datum.';
    if (f.endNeedsTime && !v.end_time) out['end_time'] = 'Bitte gib die Uhrzeit an.';
    if (v.end_date && v.start_date && v.end_date < v.start_date) out['end_date'] = 'Das Ende darf nicht vor dem Beginn liegen.';
    if (v.cost_amount.trim() && parseMoneyInput(v.cost_amount) === null) out['cost_amount'] = 'Bitte gib einen gültigen Betrag ein.';
    return out;
  }

  save(): void {
    this.submitted.set(true);
    if (Object.keys(this.problems()).length || this.saving()) return;
    const v = this.form.getRawValue();
    const kind = this.kind();
    const f = this.fields();
    const hasEnd = !!f.end && !!v.end_date;
    const amount = v.cost_amount.trim() ? parseMoneyInput(v.cost_amount) : null;
    const data: Partial<TripBooking> = {
      trip: this.trip().id,
      kind,
      title: v.title.trim(),
      status: v.status as BookingStatus,
      provider: v.provider.trim(),
      start_date: v.start_date,
      start_time: v.start_time || null,
      start_tz: v.start_tz,
      end_date: hasEnd ? v.end_date : null,
      end_time: hasEnd && v.end_time ? v.end_time : null,
      end_tz: hasEnd ? v.end_tz : '',
      from_place: f.from ? v.from_place.trim() : '',
      to_place: f.to ? v.to_place.trim() : '',
      address: kind === 'STAY' || kind === 'ACTIVITY' || kind === 'OTHER' ? v.address.trim() : '',
      free_cancellation_until: kind === 'STAY' && v.free_cancellation_until ? v.free_cancellation_until : null,
      cost_amount: amount === null ? null : amount.toFixed(2),
      cost_currency: amount === null ? '' : (v.cost_currency as TripBooking['cost_currency']),
      note: v.note.trim(),
    };
    if (this.ownsBooking()) {
      data.visibility = v.visibility as TripBooking['visibility'];
      if (v.reference.trim() || !this.editing()) data.reference = v.reference.trim();
    }
    const id = this.editing()?.id;
    this.saving.set(true);
    this.error.set('');
    this.api
      .saveBooking(data, id, id ? undefined : this.key.for(data))
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: (booking) => {
          this.saving.set(false);
          this.saved.emit(booking);
        },
        error: (err: { error?: Record<string, string[] | string> }) => {
          this.saving.set(false);
          const first = err?.error ? Object.values(err.error)[0] : null;
          this.error.set((Array.isArray(first) ? first[0] : first) || 'Die Buchung konnte nicht gespeichert werden. Bitte versuche es erneut.');
        },
      });
  }

  remove(): void {
    const booking = this.editing();
    if (!booking || this.saving()) return;
    this.saving.set(true);
    this.api
      .removeBooking(booking.id)
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: () => {
          this.saving.set(false);
          this.removed.emit(booking.id);
        },
        error: () => {
          this.saving.set(false);
          this.error.set('Die Buchung konnte nicht gelöscht werden.');
        },
      });
  }

  close(): void {
    if (!this.saving()) this.closed.emit();
  }
}
