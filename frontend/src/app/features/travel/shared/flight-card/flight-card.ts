import { StatusLabel } from '../../../../shared/ui/data/status-label';
import { STATUS_LABEL_TONE } from '../travel-logic';
import { Component, computed, input, output } from '@angular/core';
import { AppIcon } from '../../../../shared/ui/icons/app-icon';
import { TripBooking } from '../../data/travel-api.service';
import { BOOKING_STATUS, bookingSpan, bookingWhen } from '../booking-logic';
import { deviceZone, zonedClock } from '../trip-time';

const CABIN: Record<string, string> = { ECONOMY: 'Economy', PREMIUM_ECONOMY: 'Premium Economy', BUSINESS: 'Business', FIRST: 'First' };

/**
 * Flugkarte (Reisen V2 Stufe 3, Spezifikation § 4.4): Strecke groß („FRA ✈ HND“), Abflug und Ankunft in Ortszeit mit
 * Zone und „+1“, Terminal · Gate · Sitz · Klasse – was fehlt, steht als „folgt“ bzw. „fehlt“ da, nichts wird geraten.
 * Check-in nur, wenn die Person die Frist eingetragen hat; sonst der Hinweis, sie bei der Airline zu prüfen.
 * Keine Live-Daten, keine 3D-Flugzeuge.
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
  readonly hasPass = input(false);
  readonly canEdit = input(false);
  readonly openPass = output<void>();
  readonly edit = output<void>();

  protected readonly status = BOOKING_STATUS;
  protected readonly labelTone = STATUS_LABEL_TONE;
  readonly day = computed(() => bookingWhen(this.flight().start_date, null, null, this.flight().start_tz));
  readonly span = computed(() => bookingSpan(this.flight()));
  readonly cabin = computed(() => CABIN[this.flight().cabin ?? ''] ?? '');
  readonly label = computed(() => {
    const f = this.flight();
    return [f.title.trim(), f.flight_number?.trim(), f.airline?.trim() || f.provider.trim()].filter((v) => !!v).join(' · ');
  });
  /** „So., 10. Aug. · 13:25 MESZ“ oder null ohne Eintrag */
  readonly checkin = computed(() => {
    const f = this.flight();
    if (!f.checkin_opens_at || !f.checkin_opens_local) return null;
    const zone = f.start_tz || deviceZone();
    const opens = `${bookingWhen(f.checkin_opens_local.slice(0, 10), null, null, zone)} · ${zonedClock(f.checkin_opens_at, zone)}`;
    const now = Date.now();
    const open = now >= Date.parse(f.checkin_opens_at) && (!f.checkin_closes_at || now < Date.parse(f.checkin_closes_at));
    const closed = !!f.checkin_closes_at && now >= Date.parse(f.checkin_closes_at);
    return { opens, open, closed };
  });
}
