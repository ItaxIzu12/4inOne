import { Component, computed, input, output } from '@angular/core';
import { AppIcon } from '../../../shared/ui/icons/app-icon';
import { Trip, TripBooking, TripEvent } from '../data/travel-api.service';
import { EVENT_KIND_META, ItineraryEntry, eventIcon, itinerary, localDay } from '../shared/travel-logic';
import { BOOKING_META } from '../shared/booking-logic';

/**
 * Reise › Ablauf (12.11.2026): jeder Reisetag als Abschnitt, darin die Programmpunkte nach Uhrzeit – Zugfahrt,
 * Check-in, Führung, Restaurant – mit Ort und Notiz (Buchungsnummer, Gleis, Platz). Freie Tage bleiben sichtbar
 * („Noch nichts geplant“), damit man sieht, wo noch Luft ist. Was vor oder nach der Reise liegt, steht gesammelt
 * davor bzw. danach. Selbst eingetragen, keine Buchungs-APIs (REISEN_V1.md › Bewusst nicht in V1).
 */
@Component({
  selector: 'app-trip-itinerary',
  imports: [AppIcon],
  templateUrl: './trip-itinerary.html',
  styleUrls: ['../shared/trip-common.scss', './trip-itinerary.scss'],
})
export class TripItinerary {
  readonly trip = input.required<Trip>();
  readonly events = input.required<TripEvent[]>();
  /** Buchungen erscheinen abgeleitet (Check-in, Abflug …) – Quelle bleibt die Buchung (Reisen V2 Stufe 2). */
  readonly bookings = input<TripBooking[]>([]);
  readonly canEdit = input(true);
  /** Neuer Programmpunkt, vorbelegt mit dem Tag („YYYY-MM-DD“), an dem man „Hinzufügen“ gewählt hat. */
  readonly add = output<string>();
  readonly edit = output<TripEvent>();
  readonly editBooking = output<TripBooking>();
  /** Eintrag ohne Uhrzeit nach oben (−1) oder unten (+1) – speichert die Seite (Planung 05.12.2026). */
  readonly move = output<{ id: number; direction: -1 | 1 }>();

  readonly today = localDay(new Date());
  protected readonly kindMeta = EVENT_KIND_META;
  protected readonly bookingMeta = BOOKING_META;
  readonly days = computed(() => itinerary(this.trip(), this.events(), this.today, this.bookings()));
  readonly planned = computed(() => this.days().filter((d) => d.tripDay && d.entries.length).length);
  readonly hasEntries = computed(() => this.days().some((d) => d.entries.length));
  readonly tripDayCount = computed(() => this.days().filter((d) => d.tripDay).length);

  icon(entry: ItineraryEntry) {
    return entry.moment ? entry.moment.icon : eventIcon(entry.kind, this.trip().transport_type);
  }
  label(entry: ItineraryEntry): string {
    return entry.moment ? `Buchung · ${this.bookingMeta[entry.moment.booking.kind].label}` : this.kindMeta[entry.kind].label;
  }
  moveEntry(entry: ItineraryEntry, direction: -1 | 1): void {
    if (entry.event) this.move.emit({ id: entry.event.id, direction });
  }
  open(entry: ItineraryEntry): void {
    if (entry.event) this.edit.emit(entry.event);
    else if (entry.moment) this.editBooking.emit(entry.moment.booking);
  }
}
