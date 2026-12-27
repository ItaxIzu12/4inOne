import { Component, DestroyRef, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormBuilder, ReactiveFormsModule } from '@angular/forms';
import { AppIcon } from '../../../../shared/ui/icons/app-icon';
import { Field } from '../../../../shared/ui/form/field';
import { ModalForm } from '../../../../shared/ui/form/modal-form';
import { AppDatePicker } from '../../../../shared/ui/form/date-picker';
import { AppTimePicker } from '../../../../shared/ui/form/time-picker';
import { AppSelect, SelectOption } from '../../../../shared/ui/form/select';
import { AmountInput } from '../../../../shared/ui/directives/amount-input';
import { CURRENCY_OPTIONS } from '../../../../shared/ui/currency/currencies';
import { parseMoneyInput } from '../../../../shared/ui/currency/money-input';
import { SubmissionKey } from '../../../../shared/utils/idempotency';
import { Airport, BookingKind, BookingStatus, ReisenApi, Trip, TripBooking } from '../../data/travel-api.service';
import { BOOKING_FIELDS, BOOKING_META, BOOKING_ORDER, BOOKING_STATUS, STAY_TYPES } from '../booking-logic';
import { LocalTimeKind, deviceZone, localTimeKind, timezoneOptions, zonedToIso } from '../trip-time';

/** Was der Dialog öffnet: eine neue Buchung (Art vorgewählt) oder eine bestehende. */
export type BookingEditorRequest =
  | { kind: BookingKind; booking?: undefined; prefill?: Partial<TripBooking> }
  | { booking: TripBooking; kind?: undefined; prefill?: undefined };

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
  styleUrls: ['../../trip-dialogs.scss', './booking-editor.scss'],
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
  readonly cancelled = computed(() => this.formValue().status === 'CANCELLED');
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
  /** Mögliche Dubletten (nur beim Anlegen): steht die Liste, entscheidet die Person „Trotzdem speichern“ oder „Daten prüfen“. */
  readonly duplicates = signal<TripBooking[]>([]);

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
    /** Stornokosten (07.12.2026, docs/travel/TRAVEL_BUDGET_SYSTEM.md § 4): nur bei Status „Storniert“ sichtbar */
    cancellation_fee: [''],
    note: [''],
    visibility: ['TRIP'],
    // Flug (Reisen V2 Stufe 3)
    airline: [''],
    flight_number: [''],
    terminal: [''],
    gate: [''],
    cabin: [''],
    seat: [''],
    checkin_opens_date: [''],
    checkin_opens_time: [''],
    checkin_closes_date: [''],
    checkin_closes_time: [''],
    // Flight Management (05.12.2026)
    flight_leg: [''],
    baggage: [''],
    checkin_source: [''],
    checked_in: [false],
    start_fold: [''],
    end_fold: [''],
    // Unterkunft und Kontakt (Planung 05.12.2026)
    stay_type: [''],
    contact_phone: [''],
    contact_email: [''],
  });
  readonly stayTypeOptions: SelectOption[] = [{ value: '', label: 'Keine Angabe' }, ...STAY_TYPES];
  /** Kontakt (Telefon, E-Mail) – nicht bei Flug und Zug, dort ist es die Bahn/Airline. */
  readonly showsContact = computed(() => this.kind() !== 'FLIGHT' && this.kind() !== 'TRAIN');
  readonly cabinOptions: SelectOption[] = [
    { value: '', label: 'Keine Angabe' },
    { value: 'ECONOMY', label: 'Economy' },
    { value: 'PREMIUM_ECONOMY', label: 'Premium Economy' },
    { value: 'BUSINESS', label: 'Business' },
    { value: 'FIRST', label: 'First' },
  ];
  readonly legOptions: SelectOption[] = [
    { value: '', label: 'Keine Angabe' },
    { value: 'OUTBOUND', label: 'Hinflug' },
    { value: 'RETURN', label: 'Rückflug' },
  ];
  readonly checkinSourceOptions: SelectOption[] = [
    { value: 'OWN', label: 'Eigene Erinnerung' },
    { value: 'AIRLINE', label: 'Laut Airline (Bestätigung, App, Webseite)' },
  ];
  /** Ortszeiten an Tagen der Zeitumstellung (TRAVEL_FLIGHT_TIMEZONE_RULES.md § 3): gibt es nicht / gibt es zweimal. */
  private readonly formValue = signal(this.form.getRawValue());
  readonly startKind = computed<LocalTimeKind>(() => {
    const v = this.formValue();
    return localTimeKind(v.start_date, v.start_time, v.start_tz || this.trip().timezone || deviceZone());
  });
  readonly endKind = computed<LocalTimeKind>(() => {
    const v = this.formValue();
    if (!this.fields().end || !v.end_date) return { kind: 'ok' };
    return localTimeKind(v.end_date, v.end_time, v.end_tz || v.start_tz || this.trip().timezone || deviceZone());
  });
  readonly hasCheckinDeadline = computed(() => {
    const v = this.formValue();
    return this.kind() === 'FLIGHT' && !!((v.checkin_opens_date && v.checkin_opens_time) || (v.checkin_closes_date && v.checkin_closes_time));
  });
  foldOptions(kind: LocalTimeKind): SelectOption[] {
    if (kind.kind !== 'ambiguous') return [];
    return [
      { value: '', label: 'Bitte wählen' },
      { value: 'first', label: `Das erste Mal (${kind.offsets[0]}, noch Sommerzeit)` },
      { value: 'second', label: `Das zweite Mal (${kind.offsets[1]}, schon Winterzeit)` },
    ];
  }
  /** Gefundene Flughäfen zu Abflug/Ziel (lokale Liste); Zeitzone daraus nur als Vorschlag. */
  readonly airportFrom = signal<Airport | null>(null);
  readonly airportTo = signal<Airport | null>(null);

  constructor() {
    this.form.valueChanges.pipe(takeUntilDestroyed(this.destroy)).subscribe(() => this.formValue.set(this.form.getRawValue()));
    effect(() => {
      const req = this.request();
      if (req) untracked(() => this.reset(req));
    });
  }

  private reset(req: BookingEditorRequest): void {
    const trip = this.trip();
    const zone = trip.timezone || deviceZone();
    const b = req.booking ?? (req.prefill as TripBooking | undefined);
    const kind = req.booking?.kind ?? req.kind ?? 'STAY';
    this.airportFrom.set(null);
    this.airportTo.set(null);
    this.duplicates.set([]);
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
      cancellation_fee: b?.cancellation_fee ? b.cancellation_fee.replace('.', ',') : '',
      note: b?.note ?? '',
      visibility: b?.visibility ?? (kind === 'FLIGHT' || kind === 'TRAIN' ? 'PRIVATE' : 'TRIP'),
      airline: b?.airline ?? '',
      flight_number: b?.flight_number ?? '',
      terminal: b?.terminal ?? '',
      gate: b?.gate ?? '',
      cabin: b?.cabin ?? '',
      seat: b?.seat ?? '',
      checkin_opens_date: b?.checkin_opens_local?.slice(0, 10) ?? '',
      checkin_opens_time: b?.checkin_opens_local?.slice(11, 16) ?? '',
      checkin_closes_date: b?.checkin_closes_local?.slice(0, 10) ?? '',
      checkin_closes_time: b?.checkin_closes_local?.slice(11, 16) ?? '',
      stay_type: b?.stay_type ?? '',
      contact_phone: b?.contact_phone ?? '',
      contact_email: b?.contact_email ?? '',
      flight_leg: b?.flight_leg ?? '',
      baggage: b?.baggage ?? '',
      checkin_source: b?.checkin_source || 'OWN',
      checked_in: !!b?.checked_in_at,
      start_fold: req.booking && localTimeKind(b!.start_date, b!.start_time?.slice(0, 5), b!.start_tz).kind === 'ambiguous' ? (b!.start_fold ? 'second' : 'first') : '',
      end_fold: req.booking && b!.end_date && localTimeKind(b!.end_date, b!.end_time?.slice(0, 5), b!.end_tz || b!.start_tz).kind === 'ambiguous' ? (b!.end_fold ? 'second' : 'first') : '',
    });
    this.formValue.set(this.form.getRawValue());
    if (kind === 'FLIGHT') {
      // Vorhandene Codes nachschlagen (Namen zeigen); Zone nur übernehmen, wenn noch keine eigene gesetzt ist
      this.lookupAirport('from', !req.booking);
      this.lookupAirport('to', !req.booking);
    }
  }

  readonly title = computed(() => {
    const label = BOOKING_META[this.kind()].label;
    return this.editing() ? `${label} bearbeiten` : `${label} hinzufügen`;
  });
  /** Nummer und Sichtbarkeit ändert nur, wer die Buchung eingetragen hat (Backend prüft dasselbe). */
  readonly ownsBooking = computed(() => !this.editing() || this.editing()!.mine);

  /** Flughafen zu „Von“/„Nach“ aus der lokalen Liste; bei neuen Flügen die Zone als Vorschlag übernehmen. */
  lookupAirport(which: 'from' | 'to', adoptZone = true): void {
    if (this.kind() !== 'FLIGHT') return;
    const control = which === 'from' ? this.form.controls.from_place : this.form.controls.to_place;
    const code = control.value.trim().toUpperCase();
    const target = which === 'from' ? this.airportFrom : this.airportTo;
    if (code.length !== 3) {
      target.set(null);
      return;
    }
    control.setValue(code);
    this.api
      .airport(code)
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: (airport) => {
          target.set(airport);
          if (adoptZone) (which === 'from' ? this.form.controls.start_tz : this.form.controls.end_tz).setValue(airport.tz);
        },
        error: () => target.set(null),
      });
  }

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
    // Flüge über die Datumsgrenze kommen am Kalendertag davor an; mit beiden Uhrzeiten entscheidet unten der Zeitpunkt
    if (v.end_date && v.start_date && v.end_date < v.start_date) {
      if (kind !== 'FLIGHT') out['end_date'] = 'Das Ende darf nicht vor dem Beginn liegen.';
      else if (!v.start_time || !v.end_time) out['end_date'] = 'Ankunft vor dem Abflugtag geht nur über die Datumsgrenze – bitte beide Uhrzeiten angeben.';
    }
    if (v.cost_amount.trim() && parseMoneyInput(v.cost_amount) === null) out['cost_amount'] = 'Bitte gib einen gültigen Betrag ein.';
    if (v.status === 'CANCELLED' && v.cancellation_fee.trim() && !(Number(parseMoneyInput(v.cancellation_fee)) > 0))
      out['cancellation_fee'] = 'Bitte gib einen Betrag größer als 0 ein – oder lass das Feld leer.';
    if (v.contact_email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.contact_email.trim())) out['contact_email'] = 'Bitte gib eine gültige E-Mail-Adresse ein.';
    if (v.start_date && v.end_date === v.start_date && v.start_time && v.end_time && v.end_time < v.start_time && v.start_tz === (v.end_tz || v.start_tz) && kind === 'STAY')
      out['end_time'] = 'Der Check-out liegt vor dem Check-in.';
    const label = kind === 'FLIGHT' ? 'Diese Ortszeit gibt es wegen der Zeitumstellung nicht (die Uhr wird vorgestellt). Bitte prüfe sie.' : 'Diese Uhrzeit gibt es wegen der Zeitumstellung nicht.';
    if (this.startKind().kind === 'gap') out['start_time'] = label;
    if (this.endKind().kind === 'gap') out['end_time'] = label;
    if (this.startKind().kind === 'ambiguous' && !v.start_fold) out['start_fold'] = 'Bitte wähle, welche der beiden Uhrzeiten gemeint ist.';
    if (this.endKind().kind === 'ambiguous' && !v.end_fold) out['end_fold'] = 'Bitte wähle, welche der beiden Uhrzeiten gemeint ist.';
    if (kind === 'FLIGHT' && v.start_date && v.end_date && v.start_time && v.end_time) {
      const zone = v.start_tz || this.trip().timezone || deviceZone();
      const starts = Date.parse(zonedToIso(v.start_date, v.start_time, zone, v.start_fold === 'second'));
      const ends = Date.parse(zonedToIso(v.end_date, v.end_time, v.end_tz || zone, v.end_fold === 'second'));
      if (ends < starts) out['end_time'] = 'Die Ankunft liegt vor dem Abflug – bitte Datum, Uhrzeit und Zeitzone prüfen.';
    }
    if (kind === 'FLIGHT' && !!v.checkin_opens_date !== !!v.checkin_opens_time) out['checkin_opens'] = 'Bitte Tag und Uhrzeit angeben.';
    if (kind === 'FLIGHT' && !!v.checkin_closes_date !== !!v.checkin_closes_time) out['checkin_closes'] = 'Bitte Tag und Uhrzeit angeben.';
    return out;
  }

  save(): void {
    this.submitted.set(true);
    if (Object.keys(this.problems()).length || this.saving()) return;
    const confirmed = this.duplicates().length > 0;
    const v = this.form.getRawValue();
    const kind = this.kind();
    const f = this.fields();
    const hasEnd = !!f.end && !!v.end_date;
    const amount = v.cost_amount.trim() ? parseMoneyInput(v.cost_amount) : null;
    const fee = v.status === 'CANCELLED' && v.cancellation_fee.trim() ? parseMoneyInput(v.cancellation_fee) : null;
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
      // Stornokosten nur bei „Storniert“; sie nutzen die Währung der Kosten (auch ohne Kostenbetrag)
      cancellation_fee: fee === null ? null : fee.toFixed(2),
      cost_currency: amount === null && fee === null ? '' : (v.cost_currency as TripBooking['cost_currency']),
      note: v.note.trim(),
      stay_type: kind === 'STAY' ? (v.stay_type as TripBooking['stay_type']) : '',
      contact_phone: this.showsContact() ? v.contact_phone.trim() : '',
      contact_email: this.showsContact() ? v.contact_email.trim() : '',
      start_fold: this.startKind().kind === 'ambiguous' && v.start_fold === 'second',
      end_fold: this.endKind().kind === 'ambiguous' && v.end_fold === 'second',
    };
    if (kind === 'FLIGHT') {
      Object.assign(data, {
        airline: v.airline.trim(),
        flight_number: v.flight_number.trim().toUpperCase(),
        terminal: v.terminal.trim(),
        gate: v.gate.trim(),
        cabin: v.cabin as TripBooking['cabin'],
        seat: v.seat.trim().toUpperCase(),
        checkin_opens_local: v.checkin_opens_date && v.checkin_opens_time ? `${v.checkin_opens_date}T${v.checkin_opens_time}` : null,
        checkin_closes_local: v.checkin_closes_date && v.checkin_closes_time ? `${v.checkin_closes_date}T${v.checkin_closes_time}` : null,
        flight_leg: v.flight_leg as TripBooking['flight_leg'],
        baggage: v.baggage.trim(),
        checkin_source: this.hasCheckinDeadline() ? (v.checkin_source as TripBooking['checkin_source']) : '',
        checked_in: v.checked_in,
      });
    }
    if (this.ownsBooking()) {
      data.visibility = v.visibility as TripBooking['visibility'];
      if (v.reference.trim() || !this.editing()) data.reference = v.reference.trim();
    }
    const id = this.editing()?.id;
    this.error.set('');
    if (id || confirmed) {
      this.commit(data, id);
      return;
    }
    // Neue Buchung: erst nachsehen, ob es sie schon gibt (nur ein Hinweis – schlägt die Prüfung fehl, wird gespeichert)
    this.saving.set(true);
    this.api
      .bookingDuplicates({
        trip: data.trip!, kind, start_date: data.start_date!, flight_number: data.flight_number || undefined, title: data.title || undefined,
      })
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: (found) => {
          this.saving.set(false);
          if (found.length) this.duplicates.set(found);
          else this.commit(data, id);
        },
        error: () => {
          this.saving.set(false);
          this.commit(data, id);
        },
      });
  }

  /** Kurzbeschreibung einer möglichen Dublette für den Hinweis */
  duplicateText(booking: TripBooking): string {
    const label = booking.title || booking.flight_number || BOOKING_META[booking.kind].label;
    const time = booking.start_time ? `, ${booking.start_time.slice(0, 5)} Uhr` : '';
    return `„${label}“ am ${new Date(`${booking.start_date}T12:00`).toLocaleDateString('de-DE', { day: 'numeric', month: 'long' })}${time}`;
  }

  private commit(data: Partial<TripBooking>, id?: number): void {
    this.saving.set(true);
    this.api
      .saveBooking(data, id, id ? undefined : this.key.for(data))
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: (booking) => {
          this.saving.set(false);
          this.duplicates.set([]);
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
    if (this.saving()) return;
    // „Daten prüfen“ während des Dubletten-Hinweises: zurück ins Formular, nicht schließen
    if (this.duplicates().length) {
      this.duplicates.set([]);
      return;
    }
    this.closed.emit();
  }
}
