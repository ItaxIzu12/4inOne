import { Component, DestroyRef, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { AppIcon, IconName } from '../../../shared/ui/icons/app-icon';
import { AmountInput } from '../../../shared/ui/directives/amount-input';
import { Field } from '../../../shared/ui/form/field';
import { ModalForm } from '../../../shared/ui/form/modal-form';
import { AppDatePicker } from '../../../shared/ui/form/date-picker';
import { AppTimePicker } from '../../../shared/ui/form/time-picker';
import { AppSelect, SelectOption } from '../../../shared/ui/form/select';
import { CURRENCY_OPTIONS, CurrencyCode } from '../../../shared/ui/currency/currencies';
import { EventReservation, ReisenApi, Trip, TripEvent, TripEventKind } from '../data/travel-api.service';
import { EVENT_KIND_META, EVENT_KIND_ORDER, addDays, eventIcon, localDay, parseBudgetAmount } from '../shared/travel-logic';
import { durationText } from '../shared/planning-logic';

/** Was der Dialog öffnet: neuer Programmpunkt (optional an einem Tag) oder ein bestehender. */
export type EventEditorRequest = { event?: TripEvent; day?: string };

/**
 * Programmpunkt anlegen/bearbeiten (Reise › Ablauf). Aus travel.ts gelöst (07.12.2026,
 * docs/travel/TRAVEL_DOMAIN_ARCHITECTURE.md § 5; Verhalten unverändert): Art als Chips, „Ohne feste Uhrzeit“ blendet die
 * Zeitfelder aus, Dauer als Hinweis, Ortszeit in der Zone der Reise (docs/travel/TRAVEL_PLANNING_SYSTEM.md).
 * Speichert selbst über die Reisen-API und meldet das Ergebnis.
 */
@Component({
  selector: 'app-trip-event-editor',
  imports: [ReactiveFormsModule, ModalForm, Field, AppIcon, AppDatePicker, AppTimePicker, AppSelect, AmountInput],
  templateUrl: './trip-event-editor.html',
  styleUrls: ['../trip-dialogs.scss', '../shared/trip-editor-fields.scss'],
})
export class TripEventEditor {
  private readonly api = inject(ReisenApi);
  private readonly destroy = inject(DestroyRef);
  private readonly fb = inject(FormBuilder);

  readonly trip = input.required<Trip>();
  /** Programmpunkte der Reise – für die Reihenfolge neuer Einträge ohne Uhrzeit. */
  readonly events = input<TripEvent[]>([]);
  /** null = geschlossen */
  readonly request = input<EventEditorRequest | null>(null);
  readonly saved = output<TripEvent>();
  readonly removed = output<number>();
  readonly closed = output<void>();

  readonly currencyOptions = CURRENCY_OPTIONS;
  readonly reservationOptions: SelectOption[] = [
    { value: '', label: 'Keine Angabe' },
    { value: 'NEEDED', label: 'Reservierung nötig' },
    { value: 'RESERVED', label: 'Reserviert' },
  ];
  readonly kinds = EVENT_KIND_ORDER.map((value) => ({ value, ...EVENT_KIND_META[value] }));

  readonly editId = computed(() => this.request()?.event?.id);
  readonly saving = signal(false);
  readonly error = signal('');
  readonly costError = signal('');
  readonly form = this.fb.nonNullable.group({
    title: ['', [Validators.required, Validators.maxLength(120)]],
    kind: ['ACTIVITY' as TripEventKind],
    date: [''],
    start: [''],
    end: [''],
    location: ['', Validators.maxLength(240)],
    note: ['', Validators.maxLength(500)],
    // Planung (docs/travel/TRAVEL_PLANNING_SYSTEM.md): ohne feste Uhrzeit, Adresse, Reservierung, optionale Kosten
    untimed: [false],
    address: ['', Validators.maxLength(240)],
    reservation: ['' as EventReservation | ''],
    cost: [''],
    currency: ['EUR' as CurrencyCode],
  });
  readonly kind = signal<TripEventKind>('ACTIVITY');
  /** Ohne feste Uhrzeit: Zeitfelder ausblenden. */
  readonly untimed = signal(false);
  /** Dauer aus Beginn und Ende (über Mitternacht korrekt). */
  readonly durationHint = signal('');
  /** Zone, in der der Dialog Uhrzeiten versteht (leer = Zeit dieses Geräts). */
  readonly zone = signal('');
  readonly zoneHint = computed(() => (this.zone() ? `Ortszeit ${this.zone().replace(/_/g, ' ')}` : ''));

  constructor() {
    this.form.valueChanges.pipe(takeUntilDestroyed(this.destroy)).subscribe(() => this.updateHints());
    effect(() => {
      const req = this.request();
      if (req) untracked(() => this.reset(req));
    });
  }

  kindIcon(kind: TripEventKind): IconName {
    return eventIcon(kind, this.trip().transport_type ?? '');
  }

  setKind(kind: TripEventKind): void {
    this.kind.set(kind);
    this.form.controls.kind.setValue(kind);
  }

  private updateHints(): void {
    const v = this.form.getRawValue();
    this.untimed.set(v.untimed);
    if (v.untimed || !v.start || !v.end) {
      this.durationHint.set('');
      return;
    }
    const [sh, sm] = v.start.split(':').map(Number);
    const [eh, em] = v.end.split(':').map(Number);
    let minutes = eh * 60 + em - (sh * 60 + sm);
    if (minutes < 0) minutes += 1440;
    this.durationHint.set(minutes ? `Dauer ${durationText(minutes * 60_000)}` : '');
  }

  /** Neuer Programmpunkt am gewählten Tag (sonst heute, wenn man unterwegs ist, sonst am ersten Reisetag). */
  private reset({ event: item, day = '' }: EventEditorRequest): void {
    const trip = this.trip();
    const today = localDay(new Date());
    const during = trip.start_date <= today && today <= trip.end_date;
    // Ortszeit (Reisen V2 Stufe 2): neue Programmpunkte in der Zone der Reise, bestehende in ihrer eigenen Zone;
    // ältere Einträge ohne Zone bleiben in der Zeit dieses Geräts (keine stille Umrechnung).
    const zone = item ? (item.timezone ?? '') : (trip.timezone ?? '');
    this.zone.set(zone);
    const start = item ? new Date(item.starts_at) : null;
    const end = item?.ends_at ? new Date(item.ends_at) : null;
    const hhmm = (d: Date | null) => (d ? `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}` : '');
    const local = zone && item?.local ? item.local : null;
    this.form.reset({
      title: item?.title ?? '',
      kind: item?.kind ?? 'ACTIVITY',
      date: local ? local.start_date : start ? localDay(start) : day || (during ? today : (trip.start_date ?? today)),
      start: item?.untimed ? '' : local ? (local.start_time ?? '') : hhmm(start),
      end: local ? (local.end_time ?? '') : hhmm(end),
      location: item?.location ?? '',
      note: item?.note ?? '',
      untimed: !!item?.untimed,
      address: item?.address ?? '',
      reservation: item?.reservation ?? '',
      cost: item?.cost_amount ? item.cost_amount.replace('.', ',') : '',
      currency: (item?.cost_currency || trip.currency || 'EUR') as CurrencyCode,
    });
    this.costError.set('');
    this.updateHints();
    this.kind.set(item?.kind ?? 'ACTIVITY');
    this.error.set('');
  }

  private nextUntimedPosition(day: string): number {
    const sameDay = this.events().filter((e) => e.untimed && (e.local?.start_date ?? localDay(new Date(e.starts_at))) === day);
    return sameDay.reduce((max, e) => Math.max(max, (e.position ?? 0) + 1), 0);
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
    if (!v.date || (!v.start && !v.untimed)) {
      this.error.set(v.date ? 'Bitte wähle eine Uhrzeit – oder „Ohne feste Uhrzeit“.' : 'Bitte wähle den Tag.');
      return;
    }
    const cost = v.cost.trim() ? parseBudgetAmount(v.cost) : null;
    if (v.cost.trim() && (cost === null || cost < 0)) {
      this.costError.set('Bitte gib einen Betrag ab 0 ein, z. B. 12,50.');
      return;
    }
    this.costError.set('');
    if (v.untimed) {
      // Ohne Uhrzeit zählt nur der Tag (12:00 Ortszeit, nur zum Sortieren); neu ans Ende der Liste des Tages
      v.start = '12:00';
      v.end = '';
    }
    const startsAt = new Date(`${v.date}T${v.start}`);
    let endsAt: Date | null = null;
    if (v.end) {
      endsAt = new Date(`${v.date}T${v.end}`);
      // Endet es früher als es beginnt, geht es über Mitternacht (Nachtzug, Flug) – dann am nächsten Tag
      if (endsAt < startsAt) endsAt.setDate(endsAt.getDate() + 1);
    }
    const zone = this.zone();
    // Mit Zone: Ortszeit senden, das Backend rechnet den Zeitpunkt; ohne Zone wie bisher (Zeit dieses Geräts)
    const when = zone
      ? { timezone: zone, starts_local: `${v.date}T${v.start}`, ends_local: v.end ? `${v.end < v.start ? addDays(v.date, 1) : v.date}T${v.end}` : null }
      : { starts_at: startsAt.toISOString(), ends_at: endsAt ? endsAt.toISOString() : null };
    const id = this.editId();
    this.saving.set(true);
    this.error.set('');
    this.api
      .saveEvent(
        {
          trip: this.trip().id,
          title: v.title.trim(),
          kind: v.kind,
          ...when,
          location: v.location.trim(),
          note: v.note.trim(),
          untimed: v.untimed,
          ...(v.untimed && !id ? { position: this.nextUntimedPosition(v.date) } : {}),
          address: v.address.trim(),
          reservation: v.reservation,
          cost_amount: cost === null ? null : cost.toFixed(2),
          cost_currency: cost === null ? '' : v.currency,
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
          this.error.set('Das Programm konnte nicht gespeichert werden. Bitte versuche es erneut.');
        },
      });
  }

  remove(): void {
    const id = this.editId();
    if (!id || this.saving()) return;
    this.saving.set(true);
    this.api
      .removeEvent(id)
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: () => {
          this.saving.set(false);
          this.removed.emit(id);
        },
        error: () => {
          this.saving.set(false);
          this.error.set('Das Programm konnte nicht gelöscht werden. Bitte versuche es erneut.');
        },
      });
  }
}
