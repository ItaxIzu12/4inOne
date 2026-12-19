import { StatusLabel } from '../../../shared/ui/data/status-label';
import { STATUS_LABEL_TONE } from '../shared/travel-logic';
import { Component, DestroyRef, computed, inject, input, output, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { AppIcon } from '../../../shared/ui/icons/app-icon';
import { BookingKind, ReisenApi, TravelDocument, Trip, TripBooking } from '../data/travel-api.service';
import { STAY_TYPE_LABELS, stayNightsText, travelDuration } from '../shared/planning-logic';
import { BOOKING_META, BOOKING_ORDER, BOOKING_STATUS, bookingGaps, bookingSpan, bookingTitle, bookingWhen } from '../shared/booking-logic';
import { formatMoney } from '../shared/travel-logic';

/**
 * Reise › Buchungen (Reisen V2 Stufe 2, docs/reisen/REISEN_PRODUCT_SPECIFICATION.md § 4.3): Unterkünfte, Flüge,
 * Zugfahrten, Mietwagen, Transfers und Aktivitäten nach Art. Status in Worten, Ortszeiten mit Zone, fehlende oder
 * unbestätigte Angaben sichtbar („Ankunft fehlt“), Buchungsnummer nur gekürzt – ganz nur auf Tippen und nur für die
 * Person, die sie eingetragen hat. Die bisherige Unterkunft (Freitext) lässt sich in eine Buchung umwandeln (E4).
 */
@Component({
  selector: 'app-trip-bookings',
  imports: [AppIcon, StatusLabel],
  templateUrl: './trip-bookings.html',
  styleUrls: ['../shared/trip-common.scss', './trip-bookings.scss'],
})
export class TripBookings {
  private readonly api = inject(ReisenApi);
  private readonly destroy = inject(DestroyRef);

  readonly trip = input.required<Trip>();
  readonly bookings = input.required<TripBooking[]>();
  readonly canEdit = input(true);
  /** Darf die Reise selbst ändern (Umwandeln leert Felder der Reise). */
  readonly isOwner = input(false);
  readonly add = output<BookingKind>();
  readonly edit = output<TripBooking>();
  readonly convert = output<void>();
  /** Dokumente der Reise (eigene und freigegebene) – je Buchung die zugeordneten (Planung 05.12.2026). */
  readonly documents = input<TravelDocument[]>([]);
  readonly addDocument = output<TripBooking>();
  readonly openDocument = output<TravelDocument>();
  protected readonly stayTypes = STAY_TYPE_LABELS;
  protected readonly nights = stayNightsText;
  protected readonly duration = travelDuration;
  docsFor(b: TripBooking): TravelDocument[] {
    return this.documents().filter((d) => d.booking === b.id);
  }
  /** Telefonnummer für `tel:` – nur Ziffern und führendes Plus. */
  telHref(phone: string): string {
    return `tel:${phone.replace(/[^\d+]/g, '')}`;
  }
  /** Fahrten (mit Ab- und Ankunftszeit) zeigen Spanne und Dauer statt „von – bis“. */
  isRide(b: TripBooking): boolean {
    return ['FLIGHT', 'TRAIN', 'BUS', 'FERRY', 'TRANSFER'].includes(b.kind);
  }

  protected readonly meta = BOOKING_META;
  protected readonly status = BOOKING_STATUS;
  protected readonly labelTone = STATUS_LABEL_TONE;
  protected readonly title = bookingTitle;
  protected readonly span = bookingSpan;
  protected readonly gaps = bookingGaps;

  readonly groups = computed(() =>
    BOOKING_ORDER.map((kind) => ({ kind, ...BOOKING_META[kind], items: this.bookings().filter((b) => b.kind === kind) })).filter((g) => g.items.length),
  );
  readonly legacyStay = computed(() => (this.trip().accommodation ?? '').trim());

  /** Ganze Buchungsnummern, die gerade aufgedeckt sind (nur im Speicher dieser Ansicht). */
  readonly revealed = signal<Record<number, string>>({});
  readonly revealError = signal('');
  /** Buchung, deren Adresse gerade kopiert wurde (Knopf zeigt kurz „Kopiert“). */
  readonly copied = signal<number | null>(null);
  /** Ansage für Screenreader und Fehlerhinweis beim Kopieren (A11y-/Usability-Audit U1, 19.12.2026). */
  readonly copyStatus = signal('');
  readonly copyError = signal('');
  private copyTimer: ReturnType<typeof setTimeout> | undefined;

  when(b: TripBooking, end = false): string {
    return end
      ? b.end_date ? bookingWhen(b.end_date, b.end_time, b.ends_at, b.end_tz) : ''
      : bookingWhen(b.start_date, b.start_time, b.starts_at, b.start_tz);
  }
  /** Nur der Tag (die Uhrzeiten stehen in der Spanne daneben). */
  day(b: TripBooking): string {
    return bookingWhen(b.start_date, null, null, b.start_tz);
  }
  /** „Anbieter · 310,00 €“ – nur, was eingetragen ist. Die Adresse steht in eigener Zeile mit „Adresse kopieren“. */
  details(b: TripBooking): string {
    return [b.provider, this.cost(b)].filter((v) => v?.trim()).join(' · ');
  }
  /** Adresse in die Zwischenablage, z. B. für Taxi oder Karten-App (Usability-Audit U1, 19.12.2026). */
  async copyAddress(b: TripBooking): Promise<void> {
    this.copyError.set('');
    try {
      await navigator.clipboard.writeText(b.address.trim());
      this.copied.set(b.id);
      this.copyStatus.set('Adresse von ' + this.title(b) + ' kopiert.');
      clearTimeout(this.copyTimer);
      this.copyTimer = setTimeout(() => {
        this.copied.set(null);
        this.copyStatus.set('');
      }, 2500);
    } catch {
      this.copied.set(null);
      this.copyError.set('Kopieren hat nicht geklappt – die Adresse steht auf der Karte zum Abschreiben.');
    }
  }
  cost(b: TripBooking): string {
    return b.cost_amount && b.cost_currency ? formatMoney(b.cost_amount, b.cost_currency) : '';
  }
  toggleReference(b: TripBooking): void {
    const shown = this.revealed();
    if (shown[b.id]) {
      const { [b.id]: _, ...rest } = shown;
      this.revealed.set(rest);
      return;
    }
    this.revealError.set('');
    this.api
      .bookingReference(b.id)
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: ({ reference }) => this.revealed.update((r) => ({ ...r, [b.id]: reference })),
        error: () => this.revealError.set('Die Buchungsnummer konnte nicht geladen werden.'),
      });
  }
}
