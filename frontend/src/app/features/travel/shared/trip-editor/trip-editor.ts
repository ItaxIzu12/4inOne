import { Component, DestroyRef, computed, effect, inject, input, output, signal, untracked, viewChild } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Observable, catchError, map, of, switchMap } from 'rxjs';
import { AppIcon, IconName } from '../../../../shared/ui/icons/app-icon';
import { Field } from '../../../../shared/ui/form/field';
import { ModalForm } from '../../../../shared/ui/form/modal-form';
import { AppDatePicker } from '../../../../shared/ui/form/date-picker';
import { AppSelect, SelectOption } from '../../../../shared/ui/form/select';
import { todayIso } from '../../../../shared/ui/form/date-utils';
import { ErrorNoticeDirective } from '../../../../shared/ui/error-notice/error-notice';
import { currencyForDestination } from '../../../../shared/ui/currency/currencies';
import { SubmissionKey } from '../../../../shared/utils/idempotency';
import { AutoLinks } from '../../../../shared/features/connections/auto-links';
import { ConnectionsSection } from '../../../../shared/features/connections/connections-section';
import { tripAbsence, tripCalendar, tripFinance, tripItinerary } from '../../../../shared/features/connections/auto-link-rules';
import { FxService } from '../../../../core/fx/fx.service';
import { HomeCurrency } from '../../../../core/fx/home-currency';
import { BaggageType, ReisenApi, Trip } from '../../data/travel-api.service';
import { guessClimate } from '../trip-suggestions';
import { timezoneOptions } from '../trip-time';
import { allowedStatuses } from '../trip-lifecycle';
import { BAGGAGE_OPTIONS, CLIMATE_OPTIONS, MAX_PLACES, TRAVEL_TYPE_OPTIONS } from '../trip-options';
import { TripCoverImage } from '../trip-cover-image';
import { STATUS_LABELS, STATUS_ORDER, TRANSPORT_LABELS, placeParts, shortRange, transportIcon } from '../travel-logic';

/** Was der Dialog öffnet: eine bestehende Reise, eine neue (optional vorbelegt aus einer Idee aus Entdecken). */
export interface TripEditorRequest {
  trip?: Trip;
  prefill?: { destination: string; title: string; notes: string };
  /** Idee, aus der die neue Reise geplant wird (Stufe 5) – merkt sich nach dem Anlegen die Reise. */
  ideaId?: number;
}
export interface TripSaved {
  trip: Trip;
  created: boolean;
}

/**
 * Reise anlegen/bearbeiten (aus travel.ts gelöst, O3 Teil 2, 08.12.2026 – Verhalten und Aussehen unverändert):
 * Live-Bordkarte, vier Schritte, weitere Orte, eigenes Titelbild, Überschneidungs-Hinweis, Verbindungen. Speichert
 * selbst über die Reisen-API und meldet das Ergebnis; die Liste der Reisen hält die Seite.
 */
@Component({
  selector: 'app-trip-editor',
  imports: [ReactiveFormsModule, ModalForm, Field, AppIcon, AppDatePicker, AppSelect, ErrorNoticeDirective, AutoLinks, ConnectionsSection, TripCoverImage],
  templateUrl: './trip-editor.html',
  styleUrls: ['../trip-dialog-base.scss', '../../trip-dialogs.scss', '../trip-editor-fields.scss', './trip-editor.scss'],
})
export class TripEditor {
  private readonly api = inject(ReisenApi);
  private readonly destroy = inject(DestroyRef);
  private readonly fb = inject(FormBuilder);
  /** E6: Richtkurs für die Vorschau „Reisebudget in Finanzen“ (Finanzen V1 rechnet in Euro) */
  private readonly fx = inject(FxService);
  private readonly homeCurrency = inject(HomeCurrency).code;
  /** Dieselbe Absendung (z. B. nach Verbindungsfehler erneut) legt serverseitig keine zweite Reise an. */
  private readonly submission = new SubmissionKey();

  /** Alle Reisen der Seite – für erlaubte Status, Titelbild und die Finanzen-Vorschau der gespeicherten Reise. */
  readonly trips = input<Trip[]>([]);
  /** null = geschlossen */
  readonly request = input<TripEditorRequest | null>(null);
  /** Programmpunkte der bearbeiteten Reise (für die Vorschau „Tagesablauf im Kalender“), sonst 0. */
  readonly eventCount = input(0);
  readonly saved = output<TripSaved>();
  /** Titelbild sofort gespeichert – die Seite übernimmt die Reise in ihre Liste. */
  readonly changed = output<Trip>();
  readonly removed = output<number>();
  /** Reise gespeichert, nur die Verbindungen scheiterten – Meldung für die Seite. */
  readonly linkFailed = output<string>();
  readonly closed = output<void>();

  readonly editTripId = signal<number | undefined>(undefined);
  readonly saving = signal(false);
  readonly formError = signal('');
  readonly moreOpen = signal(false);
  /** Reisen, die sich mit dem eingegebenen Zeitraum überschneiden. Nicht leer: die Warnung ersetzt das Formular,
   * bis „Daten prüfen“ oder „Trotzdem speichern“ gewählt wird. Blockiert nie von selbst. */
  readonly overlaps = signal<Trip[]>([]);
  readonly form = this.fb.nonNullable.group({
    title: ['', [Validators.required, Validators.maxLength(120)]],
    destination: ['', [Validators.required, Validators.maxLength(160)]],
    departure: ['', Validators.maxLength(120)],
    start_date: ['', Validators.required],
    end_date: ['', Validators.required],
    status: ['PLANNED'],
    travel_type: [''],
    transport_type: [''],
    baggage: [[] as BaggageType[]],
    climate: [''],
    accommodation: ['', Validators.maxLength(160)],
    accommodation_area: ['', Validators.maxLength(120)],
    transport_note: ['', Validators.maxLength(160)],
    free_cancellation_until: [''],
    timezone: [''],
    notes: ['', Validators.maxLength(5000)],
    places: [[] as string[]],
  });
  private readonly value = signal(this.form.getRawValue());

  // Optional und nur Grundlage für die Vorschläge (trip-suggestions.ts) — Listen in shared/trip-options.ts.
  readonly travelTypeOptions = TRAVEL_TYPE_OPTIONS;
  readonly climateOptions = CLIMATE_OPTIONS;
  /** Gepäck: kombinierbar als Chips — nichts gewählt = keine Angabe. */
  readonly baggageOptions = BAGGAGE_OPTIONS;
  /** Zeitzone am Ziel (Reisen V2 Stufe 2) – Standard für Programmpunkte und Buchungen dieser Reise. */
  readonly timezoneOptions = timezoneOptions();
  readonly maxPlaces = MAX_PLACES;

  readonly editRecord = computed(() => this.trips().find((t) => t.id === this.editTripId()) ?? null);
  /** Nur Status, die jetzt fachlich möglich sind (shared/trip-lifecycle.ts) – der aktuelle steht vorn. */
  readonly statusOptions = computed<SelectOption[]>(() => {
    const allowed = allowedStatuses(this.editRecord(), this.today());
    return STATUS_ORDER.filter((s) => allowed.includes(s)).map((value) => ({ value, label: STATUS_LABELS[value] }));
  });

  readonly touched = signal(false);
  /** Wetter am Ziel ist vorbelegt (aus Reisemonat oder Wintersport), nicht selbst gewählt — dann darf es mitwandern. */
  readonly climateGuessed = signal(false);
  private settingForm = false;
  readonly climateHint = computed(() => {
    if (!this.climateGuessed()) return '';
    return this.value().travel_type === 'WINTER' ? 'Aus „Wintersport“ übernommen – bitte prüfen' : 'Geschätzt nach Reisemonat – bitte prüfen';
  });
  readonly titleError = computed(() => (this.touched() && !this.value().title.trim() ? 'Bitte gib der Reise einen Namen.' : ''));
  readonly destinationError = computed(() => (this.touched() && !this.value().destination.trim() ? 'Bitte gib ein Reiseziel an.' : ''));
  readonly today = signal(todayIso());
  readonly startMin = computed(() => (this.editTripId() ? '' : this.today()));
  readonly endMin = computed(() => this.value().start_date || this.startMin());
  readonly startError = computed(() => {
    if (!this.touched()) return '';
    const start = this.value().start_date;
    if (!start) return 'Bitte wähle den ersten Reisetag.';
    return !this.editTripId() && start < this.today() ? 'Der erste Reisetag darf nicht vor heute liegen.' : '';
  });
  readonly endError = computed(() => {
    const v = this.value();
    if (!this.touched()) return '';
    if (!v.end_date) return 'Bitte wähle den letzten Reisetag.';
    return v.start_date && v.end_date < v.start_date ? 'Das Ende darf nicht vor dem Beginn liegen.' : '';
  });
  // Ortsvorschläge beim Tippen (Reiseziel, Abreiseort, Unterkunft) sind in Reisen vorerst aus (Nutzerwunsch
  // 13.11.2026) – app-place-input bleibt im Projekt und kommt später wieder dazu.
  /** Gespeicherte Stornofrist beim Öffnen – eine inzwischen abgelaufene darf unverändert stehen bleiben. */
  private readonly cancelSaved = signal('');
  /** Frühester wählbarer Tag: heute (eine schon abgelaufene Frist hilft niemandem). */
  readonly cancellationMin = computed(() => this.today());
  /** Stornofrist nach dem ersten Reisetag ist ein Tippfehler (das Backend prüft dasselbe). */
  readonly cancellationError = computed(() => {
    const v = this.value();
    const until = v.free_cancellation_until;
    if (!until) return '';
    if (until < this.today() && until !== this.cancelSaved()) return 'Die Frist darf nicht vor heute liegen.';
    return v.start_date && until > v.start_date ? 'Die Frist muss vor oder am ersten Reisetag liegen.' : '';
  });

  /** Connection Engine V2: Reisezeitraum im Kalender (CON-07) — Vorschau aus den Formularwerten. */
  private readonly autoLinkBox = viewChild(AutoLinks);
  readonly autoPreview = computed(() => {
    const v = this.value();
    const saved = this.editRecord();
    return {
      TRIP_CALENDAR: tripCalendar(v.title.trim(), v.start_date || null, v.end_date || null, v.status, v.free_cancellation_until || null),
      TRIP_ITINERARY: tripItinerary(v.status, this.editTripId() ? this.eventCount() : 0),
      // Stufe 6: ob ich in einem Haushalt bin, weiß nur der Server – ohne Haushalt ersetzt seine Vorschau diese hier nicht,
      // das Anlegen bleibt aber erlaubt (wie beim Backend) und zeigt danach den Hinweis.
      TRIP_ABSENCE: tripAbsence(v.start_date || null, v.end_date || null, v.status),
      // R3: Budget und Währung stehen nicht im Reise-Dialog, sondern in Reise › Budget – Vorschau aus der gespeicherten Reise.
      TRIP_FINANCE: saved
        ? tripFinance(v.title.trim(), v.start_date || null, v.status, saved.budget_amount, saved.currency, saved.my_role === 'OWNER',
            this.fx.preview(1, saved.currency, 'EUR')?.rate ?? null)
        : { preview: '', problem: 'Lege die Reise zuerst an und trage in „Budget“ ein Reisebudget ein.' },
    };
  });

  readonly baggage = computed(() => this.value().baggage);
  /** Verkehrsmittel als Chips (31.10.2026) — nochmal tippen hebt die Wahl auf. */
  readonly transportChips = (['FLIGHT', 'TRAIN', 'CAR', 'BUS', 'OTHER'] as const).map((value) => ({
    value,
    label: TRANSPORT_LABELS[value],
    icon: value === 'OTHER' ? ('more' as IconName) : transportIcon(value),
  }));
  readonly transport = computed(() => this.value().transport_type);
  readonly places = computed(() => this.value().places);
  /** Live-Bordkarte im Dialog: Abreise → Ziel, Zeitraum, Verkehrsmittel — nur aus dem, was schon eingetragen ist. */
  readonly preview = computed(() => {
    const v = this.value();
    const transport = v.transport_type as Trip['transport_type'];
    const facts: string[] = [];
    if (v.start_date && v.end_date && v.end_date >= v.start_date) facts.push(shortRange(v));
    else facts.push('Zeitraum wählen');
    if (transport) facts.push(TRANSPORT_LABELS[transport]);
    return {
      from: placeParts(v.departure).place,
      to: placeParts(v.destination).place,
      icon: transport ? transportIcon(transport) : ('travel' as IconName),
      facts: facts.join(' · '),
    };
  });

  readonly coverSaving = signal(false);
  readonly coverError = signal('');
  /** Reiseidee der gerade geöffneten neuen Reise (Stufe 5). */
  private fromIdea: number | null = null;

  constructor() {
    this.form.valueChanges.pipe(takeUntilDestroyed()).subscribe(() => this.value.set(this.form.getRawValue()));
    // Wetter am Ziel folgt Datum und Reiseart, solange es nur vorgeschlagen ist; eine eigene Wahl bleibt stehen.
    const { start_date, travel_type, climate } = this.form.controls;
    start_date.valueChanges.pipe(takeUntilDestroyed()).subscribe(() => this.suggestClimate());
    travel_type.valueChanges.pipe(takeUntilDestroyed()).subscribe(() => this.suggestClimate());
    climate.valueChanges.pipe(takeUntilDestroyed()).subscribe(() => {
      if (!this.settingForm) this.climateGuessed.set(false);
    });
    effect(() => {
      const req = this.request();
      if (req) untracked(() => this.reset(req));
    });
  }

  private reset({ trip, prefill, ideaId }: TripEditorRequest): void {
    this.fromIdea = ideaId ?? null;
    if (trip && trip.currency !== 'EUR') this.fx.ensureLoaded(); // Vorschau „Reisebudget in Finanzen“ (E6)
    this.today.set(todayIso());
    this.cancelSaved.set(trip?.free_cancellation_until ?? '');
    this.settingForm = true;
    this.form.reset({
      title: trip?.title ?? '',
      destination: trip?.destination ?? '',
      departure: trip?.departure ?? '',
      start_date: trip?.start_date ?? '',
      end_date: trip?.end_date ?? '',
      status: trip?.status ?? 'PLANNED',
      travel_type: trip?.travel_type ?? '',
      transport_type: trip?.transport_type ?? '',
      baggage: [...(trip?.baggage ?? [])],
      climate: trip?.climate ?? '',
      accommodation: trip?.accommodation ?? '',
      accommodation_area: trip?.accommodation_area ?? '',
      transport_note: trip?.transport_note ?? '',
      free_cancellation_until: trip?.free_cancellation_until ?? '',
      timezone: trip?.timezone ?? '',
      notes: trip?.notes ?? '',
      places: [...(trip?.places ?? [])],
    });
    this.coverError.set('');
    this.settingForm = false;
    this.climateGuessed.set(false);
    this.touched.set(false);
    this.moreOpen.set(false);
    this.editTripId.set(trip?.id);
    this.autoLinkBox()?.reset();
    this.formError.set('');
    this.overlaps.set([]);
    // Aus einer Idee: wie bisher nach dem Öffnen eingetragen (das Wetter darf dann dem Datum folgen)
    if (prefill) this.form.patchValue(prefill);
  }

  private suggestClimate(): void {
    if (this.settingForm) return;
    const { climate, start_date, travel_type } = this.form.getRawValue();
    if (climate && !this.climateGuessed()) return;
    const guess = travel_type === 'WINTER' ? 'SNOW' : guessClimate(start_date);
    this.settingForm = true;
    this.form.controls.climate.setValue(guess);
    this.settingForm = false;
    this.climateGuessed.set(!!guess);
  }
  setTransport(value: string): void {
    const control = this.form.controls.transport_type;
    control.setValue(control.value === value ? '' : value);
  }
  toggleBaggage(value: BaggageType): void {
    const control = this.form.controls.baggage;
    const order = this.baggageOptions.map((o) => o.value);
    const next = control.value.includes(value) ? control.value.filter((v) => v !== value) : [...control.value, value];
    control.setValue(order.filter((v) => next.includes(v)));
  }
  addPlace(input: HTMLInputElement): void {
    const place = input.value.replace(/\s+/g, ' ').trim();
    if (!place) return;
    const list = this.form.controls.places.value;
    if (list.length >= MAX_PLACES) return;
    if (!list.some((p) => p.toLocaleLowerCase('de') === place.toLocaleLowerCase('de'))) {
      this.form.controls.places.setValue([...list, place]);
    }
    input.value = '';
    input.focus();
  }
  removePlace(place: string): void {
    this.form.controls.places.setValue(this.form.controls.places.value.filter((p) => p !== place));
  }
  overlapText(trip: Trip): string {
    return `„${trip.title}“ vom ${shortRange(trip)}`;
  }

  close(): void {
    if (this.saving()) return;
    // „Daten prüfen“ während der Überschneidungs-Warnung: zurück ins Formular, nicht schließen.
    if (this.overlaps().length) {
      this.overlaps.set([]);
      return;
    }
    this.closed.emit();
  }
  save(): void {
    if (this.saving()) return;
    this.form.markAllAsTouched();
    this.touched.set(true);
    const v = this.form.getRawValue();
    if (this.titleError() || this.destinationError() || this.startError() || this.endError() || this.cancellationError()) {
      this.formError.set('');
      return;
    }
    this.formError.set('');
    // „Trotzdem speichern“: die Warnung steht schon, der Nutzer hat entschieden.
    if (this.overlaps().length) {
      this.commit(v);
      return;
    }
    this.saving.set(true);
    this.api
      .checkTripOverlaps(v.start_date, v.end_date, this.editTripId())
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: (overlaps) => {
          this.saving.set(false);
          const relevant = overlaps.filter((t) => t.status !== 'CANCELLED');
          if (relevant.length) this.overlaps.set(relevant);
          else this.commit(v);
        },
        // Die Prüfung ist nur ein Hinweis — schlägt sie fehl, wird trotzdem gespeichert.
        error: () => {
          this.saving.set(false);
          this.commit(v);
        },
      });
  }
  private commit(v: ReturnType<typeof this.form.getRawValue>): void {
    const created = !this.editTripId();
    this.saving.set(true);
    const payload: Partial<Trip> = {
      title: v.title.trim(),
      destination: v.destination.trim(),
      departure: v.departure.trim(),
      start_date: v.start_date,
      end_date: v.end_date,
      status: v.status as Trip['status'],
      travel_type: v.travel_type as Trip['travel_type'],
      transport_type: v.transport_type as Trip['transport_type'],
      baggage: v.baggage,
      climate: v.climate as Trip['climate'],
      accommodation: v.accommodation.trim(),
      accommodation_area: v.accommodation_area.trim(),
      transport_note: v.transport_note.trim(),
      free_cancellation_until: v.free_cancellation_until || null,
      timezone: v.timezone,
      notes: v.notes,
      places: v.places,
      // Neue Reise: die Landeswährung, wenn das Ziel eindeutig ein Land nennt („Tokio, Japan“ → JPY).
      ...(created ? { currency: currencyForDestination(v.destination)?.code ?? (this.homeCurrency() as Trip['currency']) } : {}),
    };
    this.api
      // Neue Reise mit Idempotenz-Schlüssel: ein Doppelklick oder eine Wiederholung nach Verbindungsfehler legt sie nicht doppelt an
      .saveTrip(payload, this.editTripId(), created ? this.submission.for(payload) : undefined)
      .pipe(
        // Verbindungen erst nach der Reise (eine neue Reise braucht zuerst ihre ID)
        switchMap((saved) => {
          const links = this.autoLinkBox();
          // Die Reise ist gespeichert – scheitern nur die Verbindungen, darf das nicht wie ein Speicherfehler aussehen
          // (sonst legt ein zweiter Versuch die Reise doppelt an)
          return links
            ? links.commit(saved.id).pipe(
                map(() => saved),
                catchError(() => {
                  this.linkFailed.emit('Die Reise ist gespeichert. Die Anzeige im Kalender ließ sich nicht einrichten – öffne „Bearbeiten“ und speichere noch einmal.');
                  return of(saved);
                }),
              )
            : of(saved);
        }),
        takeUntilDestroyed(this.destroy),
      )
      .subscribe({
        next: (saved) => {
          this.saving.set(false);
          this.submission.reset();
          this.overlaps.set([]);
          this.saved.emit({ trip: saved, created });
          if (created) {
            // Aus „Entdecken“ geplant (Stufe 5): die Idee merkt sich die neue Reise
            const ideaId = this.fromIdea;
            this.fromIdea = null;
            if (ideaId) this.api.saveIdea({ trip: saved.id }, null, ideaId).pipe(takeUntilDestroyed(this.destroy)).subscribe({ error: () => undefined });
          }
        },
        error: () => {
          this.saving.set(false);
          this.overlaps.set([]);
          this.formError.set('Die Reise konnte nicht gespeichert werden. Bitte prüfe deine Angaben und versuche es erneut.');
        },
      });
  }
  remove(): void {
    const id = this.editTripId();
    if (!id || this.saving()) return;
    this.saving.set(true);
    this.api
      .removeTrip(id)
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: () => {
          this.saving.set(false);
          this.removed.emit(id);
        },
        error: () => {
          this.saving.set(false);
          this.formError.set('Die Reise konnte nicht gelöscht werden. Bitte versuche es erneut.');
        },
      });
  }

  // ---------- Eigenes Titelbild (docs/travel/TRAVEL_MY_TRIPS.md) – wird sofort gespeichert ----------
  pickCover(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    const id = this.editTripId();
    if (!file || !id) return;
    this.coverUpdate(this.api.saveTripCover(id, file));
  }
  removeCover(): void {
    const id = this.editTripId();
    if (id) this.coverUpdate(this.api.removeTripCover(id));
  }
  private coverUpdate(request: Observable<Trip>): void {
    this.coverSaving.set(true);
    this.coverError.set('');
    request.pipe(takeUntilDestroyed(this.destroy)).subscribe({
      next: (saved) => {
        this.coverSaving.set(false);
        this.changed.emit(saved);
      },
      error: (err: { error?: { image?: string[] | string } }) => {
        this.coverSaving.set(false);
        const msg = err?.error?.image;
        this.coverError.set((Array.isArray(msg) ? msg[0] : msg) || 'Das Foto konnte nicht gespeichert werden. Bitte versuche es erneut.');
      },
    });
  }
}
