import { SelectOption } from '../../../shared/ui/form/select';
import { BaggageType } from '../data/travel-api.service';

// Auswahllisten des Reise-Dialogs (aus travel.ts gelöst, Reisen V2 Stufe 0, 30.11.2026). Optional und nur Grundlage für
// die Vorschläge (trip-suggestions.ts) — deshalb immer mit „Keine Angabe“.

export const TRAVEL_TYPE_OPTIONS: SelectOption[] = [
  { value: '', label: 'Keine Angabe' },
  { value: 'CITY_TRIP', label: 'Städtereise' },
  { value: 'BEACH', label: 'Strandurlaub' },
  { value: 'BUSINESS', label: 'Geschäftsreise' },
  { value: 'ROAD_TRIP', label: 'Roadtrip' },
  { value: 'ACTIVE', label: 'Aktivurlaub' },
  { value: 'WINTER', label: 'Wintersport' },
  { value: 'FAMILY', label: 'Familienreise' },
  { value: 'GENERAL', label: 'Allgemein' },
];

export const TRANSPORT_TYPE_OPTIONS: SelectOption[] = [
  { value: '', label: 'Keine Angabe' },
  { value: 'FLIGHT', label: 'Flugzeug' },
  { value: 'TRAIN', label: 'Zug' },
  { value: 'CAR', label: 'Auto' },
  { value: 'BUS', label: 'Bus' },
  { value: 'OTHER', label: 'Sonstiges' },
];

export const CLIMATE_OPTIONS: SelectOption[] = [
  { value: '', label: 'Keine Angabe' },
  { value: 'WARM', label: 'Warm' },
  { value: 'MILD', label: 'Mild' },
  { value: 'COLD', label: 'Kalt' },
  { value: 'SNOW', label: 'Schnee' },
];

/** Gepäck: kombinierbar als Chips — nichts gewählt = keine Angabe. */
export const BAGGAGE_OPTIONS: { value: BaggageType; label: string }[] = [
  { value: 'HAND_LUGGAGE', label: 'Handgepäck' },
  { value: 'CHECKED_BAGGAGE', label: 'Aufgabegepäck' },
  { value: 'CAR_LUGGAGE', label: 'Gepäck im Auto' },
];

/** Meine Reisen: höchstens so viele weitere Orte je Reise (wie reisen/serializers.py › MAX_PLACES). */
export const MAX_PLACES = 12;
