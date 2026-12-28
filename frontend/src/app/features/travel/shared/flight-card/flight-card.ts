import { Component, computed, input, output } from '@angular/core';
import { StatusLabel } from '../../../../shared/ui/data/status-label';
import { AppIcon } from '../../../../shared/ui/icons/app-icon';
import { TripBooking } from '../../data/travel-api.service';
import { BOOKING_STATUS } from '../booking-logic';
import { CABIN, FLIGHT_LEG, arrival, checkinInfo, dayShift, departure, durationLabel, flightMinutes } from '../flight-logic';
import { STATUS_LABEL_TONE } from '../travel-logic';

/**
 * Flugkarte (Flight Management 05.12.2026, docs/travel/TRAVEL_FLIGHT_UX.md § 3): Abflug und Ankunft je mit Code, Ortszeit,
 * Zonenkürzel und Tag; dazwischen Dauer und „+1 Tag“. Darunter nur die Angaben, die es gibt (Terminal, Gate, Sitz,
 * Klasse, Gepäck) – nichts wird ergänzt oder geraten. Check-in-Leiste aus eingetragenen Fristen; „Eingecheckt“ setzt die
 * Person selbst. Kein Live-Status, keine 3D-Flugzeuge.
 */
@Component({
  selector: 'app-flight-card',
  imports: [AppIcon, StatusLabel],
  templateUrl: './flight-card.html',
  styleUrl: './flight-card.scss',
})
export class FlightCard {
  readonly flight = input.required<TripBooking>();
  /** Reisename darüber zeigen (Seite „Flüge & Bordkarten“) */
  readonly showTrip = input(false);
  /** Abschnitt (Hinflug/Rückflug) zeigen – aus, wenn die Verbindung ihn schon nennt */
  readonly showLeg = input(true);
  readonly hasPass = input(false);
  readonly canEdit = input(false);
  /** Uhr für Tests */
  readonly now = input<number | null>(null);
  readonly openPass = output<void>();
  readonly edit = output<void>();
  /** „Als eingecheckt markieren“ (true) bzw. zurücknehmen (false) */
  readonly checkIn = output<boolean>();

  protected readonly status = BOOKING_STATUS;
  protected readonly labelTone = STATUS_LABEL_TONE;
  readonly from = computed(() => departure(this.flight()));
  readonly to = computed(() => arrival(this.flight()));
  readonly duration = computed(() => durationLabel(flightMinutes(this.flight())));
  readonly shift = computed(() => dayShift(this.flight()));
  /** Richtung als Schild – entfällt, wenn der Titel schon genau so heißt („Hinflug“ stand sonst doppelt). */
  readonly leg = computed(() => {
    const leg = this.flight().flight_leg;
    const label = leg ? FLIGHT_LEG[leg as 'OUTBOUND' | 'RETURN'] : '';
    return label === this.flight().title.trim() ? '' : label;
  });
  readonly checkin = computed(() => checkinInfo(this.flight(), this.now() ?? Date.now()));
  readonly departed = computed(() => (this.now() ?? Date.now()) >= Date.parse(this.flight().starts_at));
  readonly cancelled = computed(() => this.flight().status === 'CANCELLED');
  readonly carrier = computed(() => {
    const f = this.flight();
    return [f.flight_number?.trim(), f.airline?.trim() || f.provider.trim()].filter((v) => !!v).join(' · ');
  });
  /** Vorhandene Angaben in fester Reihenfolge – fehlende entfallen. */
  readonly facts = computed(() => {
    const f = this.flight();
    return [
      { label: 'Terminal', value: f.terminal?.trim() ?? '' },
      { label: 'Gate', value: f.gate?.trim() ?? '' },
      { label: 'Sitz', value: f.seat?.trim() ?? '' },
      { label: 'Klasse', value: CABIN[f.cabin ?? ''] ?? '' },
      { label: 'Gepäck', value: f.baggage?.trim() ?? '' },
    ].filter((x) => !!x.value);
  });
  /** Ein Satz für Bildschirmleser (die grafische Strecke ist versteckt). */
  readonly summary = computed(() => {
    const a = this.from();
    const b = this.to();
    const arrive = b.time ? `Ankunft ${b.day}, ${b.time} Uhr Ortszeit ${b.zone}` : b.day ? `Ankunft ${b.day}, Uhrzeit nicht angegeben` : 'Ankunft nicht angegeben';
    return [`Abflug ${a.code || 'unbekannt'} ${a.day}, ${a.time} Uhr Ortszeit ${a.zone}`, `${arrive} in ${b.code || 'unbekannt'}`,
      this.duration() ? `Flugdauer ${this.duration()}` : ''].filter((v) => !!v).join('. ');
  });
}
