import { Injectable, inject } from '@angular/core';
import { Observable, of, throwError } from 'rxjs';
import { Airport, BookingDuplicateQuery, ChecklistTemplate, ChecklistTemplateItem, ContactOption, IdeaAdoptRequest, IdeaAdoptResult, IdeaAdoption, PackingItem, TravelDocument, Trip, TripIdea, TripBalances, TripBooking, TripBudgetCategory, TripEvent, TripExpense, TripParticipant, TripSettlement, TripTask, TripDraft, TripDuplicateOptions, TripPrivateNote, TripReminder, TripReminderDraft } from './travel-api.service';
import { localParts, zonedToIso } from '../shared/trip-time';
import { computeBalances, localDay } from '../shared/travel-logic';
import { TRANSITION_MESSAGES, transitionError, tripDays, tripLifecycle } from '../shared/trip-lifecycle';
import { BarcodeFormat, BoardingPass, maskedPnr, parseBcbp } from '../shared/boarding-logic';
import { ImportPreview } from '../shared/boarding-import-logic';
import { urlError } from '../shared/idea-logic';
import { DEMO_RATES } from '../../../core/fx/fx.service';
import { HomeCurrency } from '../../../core/fx/home-currency';

// Feste Demo-Kontakte, nur für diese Instanz: die Demo hat keinen eigenen Login und keine zweite Person, die
// wirklich existiert, daher ist "meine Rolle" hier immer OWNER (siehe withSummary()) und der Kontaktpicker
// braucht keinen echten Contacts-Endpunkt.
const DEMO_CONTACTS: ContactOption[] = [
  // Dieselben Personen wie Personen & Gruppen (demo-contacts-api.service.ts) und Organisation: Max 301, Lena 302
  { id: 301, name: 'Max' },
  { id: 302, name: 'Lena' },
];

// Wie demo-organization-api.ts: keine HTTP-Aufrufe, ersetzt ReisenApi nur für die öffentliche Demo-Route
// (siehe app.routes.ts), gesamter Zustand lebt nur im Speicher dieser einen Instanz.
//
// Die Reisen sind relativ zu HEUTE datiert, damit "in X Tagen" auf dem Dashboard und in der Übersicht an jedem
// Besuchstag plausibel bleibt.

function dateOnly(daysOffset: number): string {
  const d = new Date();
  d.setDate(d.getDate() + daysOffset);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
function demoIdea(data: Partial<TripIdea> & Pick<TripIdea, 'id'>): TripIdea {
  return { kind: 'DESTINATION', title: '', place: '', country: '', category: 'OTHER', custom_category: '', url: '', note: '', season: '',
    has_image: false, trip: null, shared_household: false, share_image: false, mine: true, owner_name: '', favorite: false, tags: [], ...data };
}
/** Notiz und Link einer Idee für den übernommenen Eintrag (höchstens 500 Zeichen, Link bleibt ganz) – wie das Backend. */
function adoptionNote(idea: TripIdea): string {
  const url = idea.url.length < 480 ? idea.url : '';
  const room = 500 - (url ? url.length + 1 : 0);
  let note = idea.note.trim();
  if (note.length > room) note = `${note.slice(0, room - 1).trimEnd()}…`;
  return [note, url].filter(Boolean).join('\n');
}
function demoDocument(data: Partial<TravelDocument> & Pick<TravelDocument, 'id'>): TravelDocument {
  return { trip: null, category: 'OTHER', custom_category: '', title: '', valid_until: null, issuing_country: '', note: '', visibility: 'PRIVATE',
    has_file: false, file_name: '', content_type: '', size: 0, encrypted: false, mine: true, ...data };
}
/** Wie backend `_task_row`: Fälligkeit vor/am Reisebeginn wird zu „Tage vorher“. */
function taskTemplateItem(task: TripTask, trip?: Pick<Trip, 'start_date'>): ChecklistTemplateItem {
  if (!task.due_date || !trip?.start_date || task.due_date > trip.start_date) return { title: task.title };
  const days = Math.round((Date.parse(`${trip.start_date}T12:00:00Z`) - Date.parse(`${task.due_date}T12:00:00Z`)) / 86_400_000);
  return days <= 365 ? { title: task.title, days_before: days } : { title: task.title };
}
function demoBooking(data: Partial<TripBooking> & Pick<TripBooking, 'id' | 'trip' | 'kind' | 'start_date'>): TripBooking {
  const b: TripBooking = {
    title: '', status: 'PLANNED', provider: '', start_time: null, start_tz: '', end_date: null, end_time: null, end_tz: '',
    starts_at: '', ends_at: null, from_place: '', to_place: '', address: '', reference_hint: '', has_reference: false,
    free_cancellation_until: null, cost_amount: null, cost_currency: '', note: '', visibility: 'TRIP', mine: true, ...data,
  };
  return withInstants(b);
}
/** Wie das Backend: Zeitpunkte aus Ortszeit und Zone (ohne Zone die Zone des Geräts). */
function withInstants(b: TripBooking): TripBooking {
  const zone = b.start_tz || Intl.DateTimeFormat().resolvedOptions().timeZone;
  const endZone = b.end_tz || zone;
  const starts_at = zonedToIso(b.start_date, b.start_time, zone, !!b.start_fold);
  const ends_at = b.end_date ? zonedToIso(b.end_date, b.end_time, endZone, !!b.end_fold) : null;
  const duration = b.start_time && b.end_time && ends_at ? Math.round((Date.parse(ends_at) - Date.parse(starts_at)) / 60_000) : null;
  const local = (value: string | null | undefined) => (value ? zonedToIso(value.slice(0, 10), value.slice(11, 16), zone) : null);
  const checkin = b.kind === 'FLIGHT' && b.checkin_opens_local !== undefined
    ? { checkin_opens_at: local(b.checkin_opens_local), checkin_closes_at: local(b.checkin_closes_local) } : {};
  return { ...b, starts_at, ends_at, duration_minutes: duration, ...checkin };
}
function at(daysOffset: number, hhmm: string): string {
  const d = new Date();
  d.setDate(d.getDate() + daysOffset);
  const [h, m] = hhmm.split(':').map(Number);
  d.setHours(h, m, 0, 0);
  return d.toISOString();
}

type TripBase = Omit<
  Trip,
  'packing_total' | 'packing_packed' | 'tasks_open' | 'tasks_total' | 'tasks_next_due' | 'events_count' | 'budget_spent' | 'participants' | 'my_role'
>;
const BLANK: Omit<TripBase, 'id' | 'title' | 'start_date' | 'end_date'> = {
  destination: '',
  departure: '',
  notes: '',
  status: 'PLANNED',
  travel_type: '',
  transport_type: '',
  baggage: [],
  climate: '',
  budget_amount: null,
  currency: 'EUR',
  accommodation: '',
  accommodation_area: '',
  transport_note: '',
  free_cancellation_until: null,
  created_at: at(-5, '09:00'),
  updated_at: at(-5, '09:00'),
};
export const BERLIN = 12;
/** Tage bis zum nächsten `month`/`day` (Monat 1–12), mindestens `min` Tage entfernt — damit die Demo-Reisen zur
 * Jahreszeit passen (Sommerurlaub im Sommer, Skifahren im Winter), egal wann jemand die Demo öffnet. */
function daysToNext(month: number, day: number, min = 30): number {
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  let target = new Date(now.getFullYear(), month - 1, day);
  while ((target.getTime() - today.getTime()) / 86_400_000 < min) target = new Date(target.getFullYear() + 1, month - 1, day);
  return Math.round((target.getTime() - today.getTime()) / 86_400_000);
}
const SUMMER = daysToNext(7, 11);
const SKI = daysToNext(2, 6);
type PackSeed = [string, PackingItem['category'], number | null];
// [Titel, Kategorie, abgehakt vor X Tagen | null = offen] — 12 von 24 erledigt, wie im Entwurf.
const BERLIN_PACKING: PackSeed[] = [
  ['Reisepass', 'DOKUMENTE', 2], ['Personalausweis', 'DOKUMENTE', 2], ['Bahn-Ticket', 'DOKUMENTE', null], ['Hotel-Buchungsbestätigung', 'DOKUMENTE', null],
  ['T-Shirts (3)', 'KLEIDUNG', 0], ['Jeans', 'KLEIDUNG', 0], ['Jacke', 'KLEIDUNG', 0], ['Unterwäsche', 'KLEIDUNG', null], ['Socken', 'KLEIDUNG', 0], ['Regenjacke', 'KLEIDUNG', null],
  ['Ladegerät', 'TECHNIK', null], ['Powerbank', 'TECHNIK', 1], ['Kopfhörer', 'TECHNIK', 1], ['Handy', 'TECHNIK', null], ['Kamera', 'TECHNIK', null],
  ['Zahnbürste', 'HYGIENE', 0], ['Duschgel', 'HYGIENE', 0], ['Medikamente', 'HYGIENE', null], ['Sonnencreme', 'HYGIENE', null],
  ['Trinkflasche', 'UNTERWEGS', 1], ['Snacks', 'UNTERWEGS', 1], ['Reiseapotheke', 'UNTERWEGS', null], ['Regenschirm', 'UNTERWEGS', null], ['Stadtplan / Offline-Karten', 'UNTERWEGS', null],
];

@Injectable()
export class DemoReisenApi {
  private readonly home = inject(HomeCurrency).code;
  private nextId = 1000;
  private tripList: TripBase[] = [
    {
      ...BLANK,
      id: 1,
      title: 'Berlin Wochenende',
      destination: 'Berlin, Deutschland',
      departure: 'Düsseldorf',
      start_date: dateOnly(BERLIN),
      end_date: dateOnly(BERLIN + 2),
      status: 'CONFIRMED',
      travel_type: 'CITY_TRIP',
      transport_type: 'TRAIN',
      baggage: ['HAND_LUGGAGE'],
      budget_amount: '700.00',
      accommodation: 'Hotel Central',
      accommodation_area: 'Berlin Mitte',
      transport_note: 'Hin- und Rückfahrt gebucht',
      free_cancellation_until: dateOnly(BERLIN - 4),
    },
    {
      ...BLANK,
      id: 2,
      title: 'Italien Sommerurlaub',
      destination: 'Gardasee, Italien',
      start_date: dateOnly(SUMMER),
      end_date: dateOnly(SUMMER + 14),
      status: 'PLANNED',
      travel_type: 'BEACH',
      transport_type: 'FLIGHT',
      baggage: ['HAND_LUGGAGE', 'CHECKED_BAGGAGE'],
      budget_amount: '2400.00',
      accommodation: 'Ferienwohnung Limone',
      accommodation_area: 'Limone sul Garda',
      created_at: at(-3, '10:00'),
      updated_at: at(-1, '10:00'),
    },
    {
      ...BLANK,
      id: 3,
      title: 'Skifahren Schweiz',
      destination: 'Davos, Schweiz',
      start_date: dateOnly(SKI),
      end_date: dateOnly(SKI + 5),
      status: 'PLANNED',
      travel_type: 'WINTER',
      transport_type: 'CAR',
      climate: 'SNOW',
      currency: 'CHF',
      created_at: at(-1, '18:00'),
      updated_at: at(-1, '18:00'),
    },
    {
      ...BLANK,
      id: 4,
      title: 'Lissabon',
      destination: 'Lissabon, Portugal',
      departure: 'DUS',
      start_date: dateOnly(-60),
      end_date: dateOnly(-55),
      status: 'DONE',
      travel_type: 'CITY_TRIP',
      transport_type: 'FLIGHT',
      budget_amount: '900.00',
      created_at: at(-90, '18:00'),
      updated_at: at(-54, '18:00'),
    },
  ];
  private packingList: PackingItem[] = [
    ...BERLIN_PACKING.map(([title, category, ago], index) => ({
      id: index + 1,
      trip: 1,
      title,
      is_packed: ago !== null,
      quantity: 1,
      category,
      note: '',
      packed_at: ago !== null ? at(-ago, '19:00') : null,
      // Travel TC5: zwei Sachen fehlen noch – „Auf Einkaufsliste“ in der Packliste
      to_buy: title === 'Sonnencreme' || title === 'Regenschirm',
    })),
    ...(['Reisepass', 'Badesachen', 'Sonnenbrille', 'Sonnencreme', 'Sandalen', 'Ladegerät', 'Strandtuch', 'Reiseadapter'] as const).map(
      (title, index) => ({
        id: 100 + index,
        trip: 2,
        title,
        is_packed: index < 2,
        quantity: 1,
        category: (['DOKUMENTE', 'KLEIDUNG', 'UNTERWEGS', 'HYGIENE', 'KLEIDUNG', 'TECHNIK', 'UNTERWEGS', 'TECHNIK'] as const)[index],
        note: '',
        packed_at: index < 2 ? at(-1, '20:00') : null,
      }),
    ),
  ];
  // Berlin: 4 offene Aufgaben (wie im Entwurf), eine erledigt; Erinnerungen sind Aufgaben mit Uhrzeit.
  private taskList: TripTask[] = [
    { id: 1, trip: 1, title: 'Online Check-in', due_date: dateOnly(BERLIN - 2), due_time: '18:00', status: 'OPEN', note: '', assignee: 1, assignee_name: 'Sophie' },
    { id: 2, trip: 1, title: 'Reisepass prüfen', due_date: dateOnly(BERLIN - 1), due_time: null, status: 'OPEN', note: '', assignee: 1, assignee_name: 'Sophie' },
    { id: 3, trip: 1, title: 'Restaurant reservieren', due_date: dateOnly(5), due_time: null, status: 'OPEN', note: '', assignee: 301, assignee_name: 'Max' },
    { id: 4, trip: 1, title: 'Museumstickets kaufen', due_date: null, due_time: null, status: 'OPEN', note: '', assignee: null, assignee_name: '' },
    { id: 5, trip: 1, title: 'Hotel buchen', due_date: dateOnly(-8), due_time: null, status: 'DONE', note: '', assignee: 1, assignee_name: 'Sophie' },
    { id: 6, trip: 2, title: 'Mietwagen vergleichen', due_date: dateOnly(SUMMER - 45), due_time: null, status: 'OPEN', note: '', assignee: null, assignee_name: '' },
    { id: 7, trip: 4, title: 'Flug buchen', due_date: dateOnly(-100), due_time: null, status: 'DONE', note: '', assignee: null, assignee_name: '' },
  ];
  private eventList: TripEvent[] = [
    // Tagesablauf Berlin: Hinfahrt, Check-in, Abendessen · Reichstagskuppel · Check-out, Rückfahrt
    { id: 1, trip: 1, title: 'ICE nach Berlin', kind: 'TRANSPORT', starts_at: at(BERLIN, '08:12'), ends_at: at(BERLIN, '12:31'), location: 'Düsseldorf Hbf', note: 'Wagen 7, Platz 54' },
    { id: 2, trip: 1, title: 'Check-in Hotel Central', kind: 'STAY', starts_at: at(BERLIN, '15:00'), ends_at: null, location: 'Berlin Mitte', note: 'Buchungsnummer 2934 1187' },
    { id: 3, trip: 1, title: 'Abendessen im Lindenhof', kind: 'FOOD', starts_at: at(BERLIN, '19:30'), ends_at: null, location: 'Prenzlauer Berg', note: 'Tisch für 2 reserviert' },
    { id: 4, trip: 1, title: 'Reichstagskuppel', kind: 'ACTIVITY', starts_at: at(BERLIN + 1, '14:30'), ends_at: at(BERLIN + 1, '15:30'), location: 'Platz der Republik', note: 'Ausweis mitnehmen' },
    { id: 5, trip: 1, title: 'Check-out', kind: 'STAY', starts_at: at(BERLIN + 2, '11:00'), ends_at: null, location: 'Hotel Central', note: '' },
    { id: 6, trip: 1, title: 'ICE nach Düsseldorf', kind: 'TRANSPORT', starts_at: at(BERLIN + 2, '16:29'), ends_at: at(BERLIN + 2, '20:50'), location: 'Berlin Hbf', note: 'Wagen 3, Platz 21' },
    // Planung (05.12.2026): zwei Punkte ohne feste Uhrzeit am Samstag, in eigener Reihenfolge
    { id: 7, trip: 1, title: 'East Side Gallery', kind: 'ACTIVITY', starts_at: at(BERLIN + 1, '12:00'), ends_at: null, location: 'Friedrichshain', note: '',
      untimed: true, position: 0, address: 'Mühlenstraße', reservation: '', cost_amount: null, cost_currency: '' },
    { id: 8, trip: 1, title: 'Flohmarkt Mauerpark', kind: 'ACTIVITY', starts_at: at(BERLIN + 1, '12:00'), ends_at: null, location: 'Prenzlauer Berg', note: 'Nur sonntags – vorher prüfen',
      untimed: true, position: 1, address: '', reservation: '', cost_amount: null, cost_currency: '' },
  ];
  // Buchungen (Reisen V2 Stufe 2) – Beispieldaten für Italien: Hinflug nur für mich (Buchungsnummer gekürzt),
  // Mietwagen für alle. Die alte Unterkunft („Ferienwohnung Limone“) bleibt bewusst als Freitext stehen und lässt sich
  // in eine Buchung umwandeln (E4). Berlin behält seinen Ablauf als Programmpunkte (wie ältere echte Reisen).
  private bookingList: TripBooking[] = [
    demoBooking({ id: 1, trip: 2, kind: 'FLIGHT', title: 'Hinflug', status: 'BOOKED', provider: 'Beispiel-Airline', start_date: dateOnly(SUMMER),
      start_time: '07:10', start_tz: 'Europe/Berlin', end_date: dateOnly(SUMMER), end_time: '08:25', end_tz: 'Europe/Rome', from_place: 'DUS',
      to_place: 'VRN', reference_hint: 'X7••••', has_reference: true, visibility: 'PRIVATE', note: 'Beispieldaten',
      airline: 'Beispiel-Airline', flight_number: 'XY 1234', terminal: '1', gate: '', cabin: 'ECONOMY', seat: '14C',
      flight_leg: 'OUTBOUND', baggage: '1 × 23 kg, Handgepäck 8 kg',
      checkin_opens_local: `${dateOnly(SUMMER - 1)}T07:10`, checkin_closes_local: `${dateOnly(SUMMER)}T06:30`, checkin_source: 'AIRLINE',
      // Travel TC2 (18.12.2026): Preis, aber noch keine Reiseausgabe → „Vorschläge zur Reise“ schlägt das Erfassen vor
      cost_amount: '189.00', cost_currency: 'EUR' }),
    // Flight Management (05.12.2026): Rückflug über München – zwei Segmente mit Umstieg, Angaben bewusst unvollständig
    demoBooking({ id: 5, trip: 2, kind: 'FLIGHT', title: '', status: 'BOOKED', start_date: dateOnly(SUMMER + 7), start_time: '17:05',
      start_tz: 'Europe/Rome', end_date: dateOnly(SUMMER + 7), end_time: '18:10', end_tz: 'Europe/Berlin', from_place: 'VRN',
      to_place: 'MUC', airline: 'Beispiel-Airline', flight_number: 'XY 4410', visibility: 'TRIP', flight_leg: 'RETURN',
      // Travel TC3 (18.12.2026): für alle sichtbar, mit Check-in-Zeit → „Vorschläge zur Reise“ bietet die Check-in-Aufgabe an
      checkin_opens_local: `${dateOnly(SUMMER + 6)}T17:05`, checkin_source: 'AIRLINE' }),
    demoBooking({ id: 6, trip: 2, kind: 'FLIGHT', title: '', status: 'PLANNED', start_date: dateOnly(SUMMER + 7), start_time: '19:20',
      start_tz: 'Europe/Berlin', end_date: dateOnly(SUMMER + 7), end_time: '20:25', end_tz: 'Europe/Berlin', from_place: 'MUC',
      to_place: 'DUS', airline: 'Beispiel-Airline', flight_number: 'XY 2007', visibility: 'PRIVATE', flight_leg: 'RETURN' }),
    demoBooking({ id: 3, trip: 4, kind: 'FLIGHT', title: '', status: 'CONFIRMED', start_date: dateOnly(-60), start_time: '09:40',
      start_tz: 'Europe/Berlin', end_date: dateOnly(-60), end_time: '11:55', end_tz: 'Europe/Lisbon', from_place: 'DUS', to_place: 'LIS',
      airline: 'Beispiel-Airline', flight_number: 'XY 2210', cabin: 'ECONOMY', visibility: 'PRIVATE' }),
    demoBooking({ id: 2, trip: 2, kind: 'CAR_RENTAL', title: 'Mietwagen', status: 'CONFIRMED', provider: 'Beispiel-Vermietung', start_date: dateOnly(SUMMER),
      start_time: '09:30', start_tz: 'Europe/Rome', end_date: dateOnly(SUMMER + 7), end_time: '18:00', end_tz: 'Europe/Rome',
      from_place: 'Flughafen Verona', to_place: 'Flughafen Verona', cost_amount: '310.00', cost_currency: 'EUR' }),
    // Planung (05.12.2026): Fähre über den Gardasee mit Ticket als Dokument
    demoBooking({ id: 4, trip: 2, kind: 'FERRY', title: '', status: 'BOOKED', provider: 'Beispiel-Schifffahrt', start_date: dateOnly(SUMMER + 3),
      start_time: '10:15', start_tz: 'Europe/Rome', end_date: dateOnly(SUMMER + 3), end_time: '10:45', end_tz: 'Europe/Rome',
      from_place: 'Malcesine', to_place: 'Limone', cost_amount: '18.40', cost_currency: 'EUR', contact_phone: '+39 000 000000' }),
  ];
  private expenseList: TripExpense[] = [
    { id: 1, trip: 1, title: 'Hotelanzahlung', amount: '200.00', date: dateOnly(-6), category: 'UNTERKUNFT', currency: 'EUR', amount_trip: '200.00', home_currency: 'EUR', amount_home: '200.00', paid_by: 1, paid_by_name: 'Sophie' },
    { id: 2, trip: 1, title: 'Bahntickets', amount: '80.00', date: dateOnly(-7), category: 'TRANSPORT', currency: 'EUR', amount_trip: '80.00', home_currency: 'EUR', amount_home: '80.00', paid_by: 301, paid_by_name: 'Max' },
    { id: 3, trip: 1, title: 'Restaurant „Lindenhof“ (Reservierung)', amount: '45.00', date: dateOnly(-4), category: 'ESSEN', currency: 'EUR', amount_trip: '45.00', home_currency: 'EUR', amount_home: '45.00', paid_by: 1, paid_by_name: 'Sophie' },
    { id: 4, trip: 1, title: 'Museum – Eintritt', amount: '25.00', date: dateOnly(-3), category: 'AKTIVITAETEN', currency: 'EUR', amount_trip: '25.00', home_currency: 'EUR', amount_home: '25.00', paid_by: 301, paid_by_name: 'Max' },
    { id: 5, trip: 1, title: 'Stadtführung', amount: '15.00', date: dateOnly(-3), category: 'AKTIVITAETEN', currency: 'EUR', amount_trip: '15.00', home_currency: 'EUR', amount_home: '15.00', paid_by: 1, paid_by_name: 'Sophie' },
    { id: 6, trip: 1, title: 'Frühstück vorab bezahlt', amount: '15.00', date: dateOnly(-2), category: 'ESSEN', currency: 'EUR', amount_trip: '15.00', home_currency: 'EUR', amount_home: '15.00', paid_by: 301, paid_by_name: 'Max' },
    { id: 7, trip: 1, title: 'Kurtaxe', amount: '40.00', date: dateOnly(-2), category: 'UNTERKUNFT', currency: 'EUR', amount_trip: '40.00', home_currency: 'EUR', amount_home: '40.00' },
    { id: 8, trip: 2, title: 'Flüge (Anzahlung)', amount: '600.00', date: dateOnly(-10), category: 'TRANSPORT', currency: 'EUR', amount_trip: '600.00', home_currency: 'EUR', amount_home: '600.00', paid_by: 1, paid_by_name: 'Sophie' },
    { id: 9, trip: 4, title: 'Flüge', amount: '340.00', date: dateOnly(-100), category: 'TRANSPORT', currency: 'EUR', amount_trip: '340.00', home_currency: 'EUR', amount_home: '340.00' },
    { id: 10, trip: 4, title: 'Hotel', amount: '420.00', date: dateOnly(-55), category: 'UNTERKUNFT', currency: 'EUR', amount_trip: '420.00', home_currency: 'EUR', amount_home: '420.00' },
  ];
  // Wer schuldet wem: Berlin – Sophie hat 260 € ausgelegt, Max 120 €, die Kurtaxe hat noch keinen Zahler → Max schuldet 70 €
  private settlementList: TripSettlement[] = [];
  private budgetCategoryList: TripBudgetCategory[] = [
    { id: 1, trip: 1, category: 'UNTERKUNFT', planned_amount: '300.00' },
    { id: 2, trip: 1, category: 'TRANSPORT', planned_amount: '120.00' },
    { id: 3, trip: 1, category: 'ESSEN', planned_amount: '150.00' },
    { id: 4, trip: 1, category: 'AKTIVITAETEN', planned_amount: '100.00' },
    { id: 5, trip: 1, category: 'SONSTIGES', planned_amount: '30.00' },
  ];
  private participantList: TripParticipant[] = [
    { id: 1, trip: 1, user: 1, display_name: 'Sophie', is_self: true, role: 'OWNER', added_at: at(-5, '09:00') },
    { id: 2, trip: 1, user: 301, display_name: 'Max', is_self: false, role: 'EDITOR', added_at: at(-5, '09:05') },
    { id: 3, trip: 2, user: 1, display_name: 'Sophie', is_self: true, role: 'OWNER', added_at: at(-3, '10:00') },
    { id: 4, trip: 2, user: 301, display_name: 'Max', is_self: false, role: 'EDITOR', added_at: at(-3, '10:00') },
    { id: 5, trip: 2, user: 302, display_name: 'Lena', is_self: false, role: 'VIEWER', added_at: at(-3, '10:00') },
    { id: 7, trip: 3, user: 1, display_name: 'Sophie', is_self: true, role: 'OWNER', added_at: at(-1, '18:00') },
    { id: 8, trip: 3, user: 302, display_name: 'Lena', is_self: false, role: 'EDITOR', added_at: at(-1, '18:00') },
    { id: 9, trip: 4, user: 1, display_name: 'Sophie', is_self: true, role: 'OWNER', added_at: at(-90, '18:00') },
  ];
  private withSummary(trip: TripBase): Trip {
    const packing = this.packingList.filter((p) => p.trip === trip.id);
    const tasks = this.taskList.filter((t) => t.trip === trip.id);
    const events = this.eventList.filter((e) => e.trip === trip.id);
    const expenses = this.expenseList.filter((e) => e.trip === trip.id);
    return {
      ...trip,
      packing_total: packing.length,
      packing_packed: packing.filter((p) => p.is_packed).length,
      tasks_open: tasks.filter((t) => t.status === 'OPEN').length,
      tasks_total: tasks.length,
      tasks_next_due: tasks.filter((t) => t.status === 'OPEN' && t.due_date).map((t) => t.due_date as string).sort()[0] ?? null,
      events_count: events.length,
      budget_spent: expenses.reduce((sum, e) => sum + Number(e.amount_trip ?? 0), 0).toFixed(2),
      participants: this.participantList.filter((p) => p.trip === trip.id),
      // Die Demo hat keine zweite echte Person: der Betrachter ist immer der Ersteller jeder Demo-Reise.
      my_role: 'OWNER',
    };
  }

  // Kopien statt Live-Referenzen, siehe demo-organization-api.ts-Docstring: sonst erkennt Angular ein signal.set()
  // derselben (nur in-place veränderten) Array-Referenz fälschlich als unverändert.
  trips(_scope?: 'upcoming' | 'past' | 'cancelled'): Observable<Trip[]> {
    return of(this.tripList.map((t) => this.withSummary(t)));
  }
  saveTrip(data: Partial<Omit<Trip, 'id'>>, id?: number): Observable<Trip> {
    if (id) {
      const index = this.tripList.findIndex((t) => t.id === id);
      if (index === -1) return throwError(() => ({ status: 404 }));
      const updated = { ...this.tripList[index], ...data, updated_at: new Date().toISOString() };
      if (!updated.start_date || !updated.end_date) return throwError(() => ({ status: 400 }));
      // Wie reisen/lifecycle.py: Statuswechsel und Zeitraum gemeinsam prüfen
      const today = localDay(new Date());
      const blocked = transitionError(this.tripList[index].status, updated.status, updated.start_date, updated.end_date, tripDays(updated.timezone, today));
      if (blocked) return throwError(() => ({ status: 400, error: { status: [TRANSITION_MESSAGES[blocked]] } }));
      const currencyChanged = updated.currency !== this.tripList[index].currency;
      this.tripList[index] = updated;
      // Wie reisen/expense_fx.py: neue Reisewährung → Werte in Reisewährung neu, Originale/Heimatwerte bleiben.
      if (currencyChanged) this.expenseList.filter((e) => e.trip === id).forEach((e) => Object.assign(e, this.toTrip(e)));
      return of(this.withSummary(this.tripList[index]));
    }
    // Wie das Backend (reisen/serializers.py): ohne beide Daten wird keine Reise gespeichert.
    if (!data.start_date || !data.end_date) return throwError(() => ({ status: 400 }));
    const created: TripBase = {
      ...BLANK,
      id: this.nextId++,
      title: '',
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
      ...data,
      start_date: data.start_date,
      end_date: data.end_date,
    };
    this.tripList.push(created);
    // Wie TripViewSet.perform_create im Backend: eine neue Reise bekommt ihren Ersteller sofort als einzigen
    // Teilnehmer mit Rolle OWNER, ohne vorher eine Gruppe anzulegen.
    this.participantList.push({ id: this.nextId++, trip: created.id, user: 1, display_name: 'Sophie', is_self: true, role: 'OWNER', added_at: created.created_at });
    return of(this.withSummary(created));
  }
  // ---------- Entwürfe ohne Zeitraum (E5) – wie reisen/draft_views.py ----------
  private draftList: TripDraft[] = [
    { id: 50, title: 'Japan zur Kirschblüte', destination: 'Tokio, Japan', departure: '', notes: 'Irgendwann im Frühling – Termin noch offen.',
      travel_type: 'CITY_TRIP', transport_type: 'FLIGHT', budget_amount: null, currency: 'EUR', idea_count: 0, created_at: at(-3, '20:15'), updated_at: at(-3, '20:15') },
  ];
  private withIdeaCount(d: TripDraft): TripDraft {
    return { ...d, idea_count: this.ideaList.filter((i) => i.trip === d.id).length };
  }
  drafts(): Observable<TripDraft[]> {
    return of(this.draftList.map((d) => this.withIdeaCount(d)));
  }
  saveDraft(data: Partial<Omit<TripDraft, 'id' | 'idea_count'>>, id?: number): Observable<TripDraft> {
    if (id) {
      const index = this.draftList.findIndex((d) => d.id === id);
      if (index === -1) return throwError(() => ({ status: 404 }));
      const updated = { ...this.draftList[index], ...data, updated_at: new Date().toISOString() };
      if (!updated.title.trim()) return throwError(() => ({ status: 400, error: { title: ['Bitte gib dem Entwurf einen Namen.'] } }));
      this.draftList[index] = updated;
      return of(this.withIdeaCount(updated));
    }
    if (!(data.title ?? '').trim()) return throwError(() => ({ status: 400, error: { title: ['Bitte gib dem Entwurf einen Namen.'] } }));
    const now = new Date().toISOString();
    const created: TripDraft = { id: this.nextId++, title: '', destination: '', departure: '', notes: '', travel_type: '', transport_type: '',
      budget_amount: null, currency: this.home() as TripDraft['currency'], idea_count: 0, created_at: now, updated_at: now, ...data };
    this.draftList.unshift(created);
    return of(created);
  }
  removeDraft(id: number): Observable<void> {
    this.draftList = this.draftList.filter((d) => d.id !== id);
    this.ideaList.forEach((i) => { if (i.trip === id) i.trip = null; });
    return of(undefined);
  }
  planDraft(id: number, data: { start_date: string; end_date: string; timezone?: string }): Observable<Trip> {
    const draft = this.draftList.find((d) => d.id === id);
    if (!draft) return throwError(() => ({ status: 404 }));
    if (!draft.destination.trim()) return throwError(() => ({ status: 400, error: { destination: ['Bitte gib zuerst ein Reiseziel an – eine Reise braucht ein Ziel.'] } }));
    if (data.end_date < data.start_date) return throwError(() => ({ status: 400, error: { end_date: ['Das Ende darf nicht vor dem Beginn liegen.'] } }));
    const now = new Date().toISOString();
    const trip: TripBase = { ...BLANK, id, title: draft.title, destination: draft.destination, departure: draft.departure, notes: draft.notes,
      travel_type: draft.travel_type, transport_type: draft.transport_type, budget_amount: draft.budget_amount, currency: draft.currency,
      start_date: data.start_date, end_date: data.end_date, timezone: data.timezone ?? '', created_at: draft.created_at ?? now, updated_at: now };
    this.draftList = this.draftList.filter((d) => d.id !== id);
    this.tripList.push(trip);
    this.participantList.push({ id: this.nextId++, trip: id, user: 1, display_name: 'Sophie', is_self: true, role: 'OWNER', added_at: now });
    return of(this.withSummary(trip));
  }
  removeTrip(id: number): Observable<void> {
    const index = this.tripList.findIndex((t) => t.id === id);
    if (index === -1) return throwError(() => ({ status: 404 }));
    this.tripList.splice(index, 1);
    this.packingList = this.packingList.filter((p) => p.trip !== id);
    this.taskList = this.taskList.filter((t) => t.trip !== id);
    this.eventList = this.eventList.filter((e) => e.trip !== id);
    this.expenseList = this.expenseList.filter((e) => e.trip !== id);
    this.budgetCategoryList = this.budgetCategoryList.filter((b) => b.trip !== id);
    this.participantList = this.participantList.filter((p) => p.trip !== id);
    return of(undefined);
  }
  // ---------- Meine Reisen: Duplizieren, Archiv, Titelbild – wie reisen/views.py ----------
  duplicateTrip(id: number, o: TripDuplicateOptions): Observable<Trip> {
    const source = this.tripList.find((t) => t.id === id);
    if (!source) return throwError(() => ({ status: 404 }));
    if (!o.start_date) return throwError(() => ({ status: 400, error: { start_date: ['Bitte ein Startdatum wählen.'] } }));
    if (o.start_date < localDay(new Date())) {
      return throwError(() => ({ status: 400, error: { start_date: ['Das Startdatum darf nicht in der Vergangenheit liegen.'] } }));
    }
    const shiftDays = Math.round((Date.parse(o.start_date) - Date.parse(source.start_date)) / 86_400_000);
    const shiftDay = (day: string) => new Date(Date.parse(day) + shiftDays * 86_400_000).toISOString().slice(0, 10);
    const shiftAt = (at: string) => new Date(Date.parse(at) + shiftDays * 86_400_000).toISOString();
    const now = new Date().toISOString();
    const trip: TripBase = {
      ...BLANK, id: this.nextId++, title: (o.title ?? '').trim() || `${source.title} (Kopie)`, destination: source.destination,
      departure: source.departure, places: [...(source.places ?? [])], notes: source.notes, start_date: o.start_date,
      end_date: shiftDay(source.end_date), travel_type: source.travel_type, transport_type: source.transport_type,
      baggage: [...source.baggage], climate: source.climate, currency: source.currency, timezone: source.timezone ?? '',
      budget_amount: o.budget ? source.budget_amount : null, created_at: now, updated_at: now,
    };
    this.tripList.push(trip);
    this.participantList.push({ id: this.nextId++, trip: trip.id, user: 1, display_name: 'Sophie', is_self: true, role: 'OWNER', added_at: now });
    if (o.packing) this.packingList.filter((p) => p.trip === id).forEach((p) => this.packingList.push({ ...p, id: this.nextId++, trip: trip.id, is_packed: false, packed_at: null }));
    if (o.tasks) this.taskList.filter((t) => t.trip === id).forEach((t) => this.taskList.push({ ...t, id: this.nextId++, trip: trip.id, status: 'OPEN', assignee: null, assignee_name: '', due_date: t.due_date ? shiftDay(t.due_date) : null }));
    if (o.events) this.eventList.filter((e) => e.trip === id).forEach((e) => this.eventList.push({ ...e, id: this.nextId++, trip: trip.id, local: null, starts_at: shiftAt(e.starts_at), ends_at: e.ends_at ? shiftAt(e.ends_at) : null }));
    if (o.budget) this.budgetCategoryList.filter((b) => b.trip === id).forEach((b) => this.budgetCategoryList.push({ ...b, id: this.nextId++, trip: trip.id }));
    return of(this.withSummary(trip));
  }
  archiveTrip(id: number, archived: boolean): Observable<Trip> {
    const trip = this.tripList.find((t) => t.id === id);
    if (!trip) return throwError(() => ({ status: 404 }));
    const phase = tripLifecycle(trip, localDay(new Date()));
    if (archived && phase !== 'completed' && phase !== 'cancelled') {
      return throwError(() => ({ status: 400, error: { detail: 'Nur abgeschlossene oder abgesagte Reisen kommen ins Archiv.' } }));
    }
    Object.assign(trip, { archived, archived_at: archived ? new Date().toISOString() : null });
    return of(this.withSummary(trip));
  }
  // „Meine Notiz“ – in der Demo nur im Speicher, für Berlin mit einem Beispiel
  private privateNotes = new Map<number, TripPrivateNote>([[1, { text: 'Max hat am Samstag Geburtstag – Geschenk vorher besorgen.', updated_at: at(-1, '21:10') }]]);
  myNote(tripId: number): Observable<TripPrivateNote> {
    if (!this.tripList.some((t) => t.id === tripId)) return throwError(() => ({ status: 404 }));
    return of({ ...(this.privateNotes.get(tripId) ?? { text: '', updated_at: null }) });
  }
  saveMyNote(tripId: number, text: string): Observable<TripPrivateNote> {
    if (!this.tripList.some((t) => t.id === tripId)) return throwError(() => ({ status: 404 }));
    const clean = text.trim();
    if (clean.length > 5000) return throwError(() => ({ status: 400, error: { text: ['Höchstens 5000 Zeichen.'] } }));
    if (clean) this.privateNotes.set(tripId, { text: clean, updated_at: new Date().toISOString() });
    else this.privateNotes.delete(tripId);
    return of({ ...(this.privateNotes.get(tripId) ?? { text: '', updated_at: null }) });
  }
  /** Travel R5: eigene Erinnerungen – in der Demo eine für Sophie am Vorabend der Berlin-Reise. */
  private ownReminders: TripReminder[] = [
    { id: 1, trip: 1, title: 'Bahn-Tickets aufs Handy laden', date: dateOnly(BERLIN - 1), time: '20:00', timezone: 'Europe/Berlin',
      remind_at: zonedToIso(dateOnly(BERLIN - 1), '20:00', 'Europe/Berlin'), note: '' },
  ];
  tripReminders(tripId: number): Observable<TripReminder[]> {
    if (!this.tripList.some((t) => t.id === tripId)) return throwError(() => ({ status: 404 }));
    return of(this.ownReminders.filter((r) => r.trip === tripId).sort((a, b) => a.remind_at.localeCompare(b.remind_at)).map((r) => ({ ...r })));
  }
  saveTripReminder(data: Partial<TripReminderDraft>, id?: number): Observable<TripReminder> {
    const current = id ? this.ownReminders.find((r) => r.id === id) : undefined;
    if (id && !current) return throwError(() => ({ status: 404 }));
    const trip = this.tripList.find((t) => t.id === (current?.trip ?? data.trip));
    if (!trip) return throwError(() => ({ status: 404 }));
    const merged = { ...current, ...data } as TripReminderDraft;
    const title = (merged.title ?? '').trim();
    if (!title) return throwError(() => ({ status: 400, error: { title: ['Dieses Feld darf nicht leer sein.'] } }));
    const zone = merged.timezone || trip.timezone || 'Europe/Berlin';
    const remindAt = zonedToIso(merged.date, merged.time, zone);
    if (remindAt !== current?.remind_at && remindAt <= new Date().toISOString()) {
      return throwError(() => ({ status: 400, error: { time: ['Der Zeitpunkt liegt in der Vergangenheit.'] } }));
    }
    const saved: TripReminder = { id: current?.id ?? this.nextId++, trip: trip.id, title, date: merged.date, time: merged.time,
      timezone: zone, remind_at: remindAt, note: (merged.note ?? '').trim() };
    this.ownReminders = [...this.ownReminders.filter((r) => r.id !== saved.id), saved];
    return of({ ...saved });
  }
  deleteTripReminder(id: number): Observable<void> {
    this.ownReminders = this.ownReminders.filter((r) => r.id !== id);
    return of(undefined);
  }
  /** Die Demo speichert keine Dateien (wie bei den Ideen): ohne Titelbild, Hochladen wird abgelehnt. */
  tripCover(_id: number): Observable<Blob> {
    return throwError(() => ({ status: 404 }));
  }
  saveTripCover(_id: number, _image: File): Observable<Trip> {
    return throwError(() => ({ status: 400, error: { image: ['In der Demo werden keine Fotos gespeichert.'] } }));
  }
  removeTripCover(id: number): Observable<Trip> {
    const trip = this.tripList.find((t) => t.id === id);
    return trip ? of(this.withSummary(trip)) : throwError(() => ({ status: 404 }));
  }
  checkTripOverlaps(startDate: string, endDate: string, excludeId?: number): Observable<Trip[]> {
    if (!startDate || !endDate) return of([]);
    const overlapping = this.tripList.filter(
      (t) => t.id !== excludeId && t.start_date <= endDate && t.end_date >= startDate,
    );
    return of(overlapping.map((t) => this.withSummary(t)));
  }

  packingItems(tripId: number): Observable<PackingItem[]> {
    return of(this.packingList.filter((p) => p.trip === tripId).map((p) => ({ ...p })));
  }
  savePackingItem(data: Partial<Omit<PackingItem, 'id'>>, id?: number): Observable<PackingItem> {
    if (id) {
      const index = this.packingList.findIndex((p) => p.id === id);
      if (index === -1) return throwError(() => ({ status: 404 }));
      const before = this.packingList[index];
      const packed_at = data.is_packed === undefined || data.is_packed === before.is_packed ? before.packed_at : data.is_packed ? new Date().toISOString() : null;
      this.packingList[index] = { ...before, ...data, packed_at };
      return of({ ...this.packingList[index] });
    }
    const created: PackingItem = { id: this.nextId++, trip: 0, title: '', is_packed: false, quantity: 1, category: 'SONSTIGES', note: '', ...data, packed_at: data.is_packed ? new Date().toISOString() : null };
    this.packingList.push(created);
    return of(created);
  }
  removePackingItem(id: number): Observable<void> {
    const index = this.packingList.findIndex((p) => p.id === id);
    if (index === -1) return throwError(() => ({ status: 404 }));
    this.packingList.splice(index, 1);
    return of(undefined);
  }

  tasks(tripId: number): Observable<TripTask[]> {
    return of(this.taskList.filter((t) => t.trip === tripId).map((t) => ({ ...t })));
  }
  saveTask(data: Partial<Omit<TripTask, 'id'>>, id?: number): Observable<TripTask> {
    if (id) {
      const index = this.taskList.findIndex((t) => t.id === id);
      if (index === -1) return throwError(() => ({ status: 404 }));
      this.taskList[index] = { ...this.taskList[index], ...data };
      if (data.due_date === null) this.taskList[index].due_time = null;
      if ('assignee' in data) this.taskList[index].assignee_name = this.nameOf(this.taskList[index].trip, data.assignee ?? null);
      return of({ ...this.taskList[index] });
    }
    const created: TripTask = { id: this.nextId++, trip: 0, title: '', due_date: null, due_time: null, status: 'OPEN', note: '', assignee: null, ...data };
    created.assignee_name = this.nameOf(created.trip, created.assignee ?? null);
    this.taskList.push(created);
    return of(created);
  }
  /** Wie das Backend: zuständig kann nur sein, wer mitreist. */
  private nameOf(tripId: number, user: number | null): string {
    if (user === null) return '';
    return this.participantList.find((p) => p.trip === tripId && p.user === user)?.display_name ?? '';
  }
  removeTask(id: number): Observable<void> {
    const index = this.taskList.findIndex((t) => t.id === id);
    if (index === -1) return throwError(() => ({ status: 404 }));
    this.taskList.splice(index, 1);
    return of(undefined);
  }

  events(tripId: number): Observable<TripEvent[]> {
    return of(this.eventList.filter((e) => e.trip === tripId).map((e) => ({ ...e, local: eventLocal(e), from_idea: this.eventOrigin.has(e.id) })));
  }
  saveEvent(input: Partial<Omit<TripEvent, 'id'>>, id?: number): Observable<TripEvent> {
    // Ortszeit + Zone → Zeitpunkt (wie backend TripEventSerializer)
    const { starts_local, ends_local, ...data } = input;
    if (data.timezone && starts_local) data.starts_at = zonedToIso(starts_local.slice(0, 10), starts_local.slice(11, 16), data.timezone);
    if (data.timezone && ends_local !== undefined) data.ends_at = ends_local ? zonedToIso(ends_local.slice(0, 10), ends_local.slice(11, 16), data.timezone) : null;
    if (data.cost_amount != null && !data.cost_currency) return throwError(() => ({ status: 400, error: { cost_currency: ['Bitte gib die Währung an.'] } }));
    if (data.untimed) data.ends_at = null; // ohne Uhrzeit nie ein Ende (wie das Backend)
    if (id) {
      const index = this.eventList.findIndex((e) => e.id === id);
      if (index === -1) return throwError(() => ({ status: 404 }));
      this.eventList[index] = { ...this.eventList[index], ...data };
      return of({ ...this.eventList[index], local: eventLocal(this.eventList[index]) });
    }
    const created: TripEvent = { id: this.nextId++, trip: 0, title: '', kind: 'ACTIVITY', starts_at: new Date().toISOString(), ends_at: null, location: '', note: '', ...data };
    this.eventList.push(created);
    return of({ ...created, local: eventLocal(created) });
  }
  removeEvent(id: number): Observable<void> {
    const index = this.eventList.findIndex((e) => e.id === id);
    if (index === -1) return throwError(() => ({ status: 404 }));
    this.eventList.splice(index, 1);
    // Wie das Backend (SET_NULL): die Ausgabe bleibt, nur die Herkunft fällt weg
    this.expenseList = this.expenseList.map((e) => (e.event === id ? { ...e, event: null } : e));
    return of(undefined);
  }

  bookings(tripId: number): Observable<TripBooking[]> {
    return of(this.bookingList.filter((b) => b.trip === tripId).sort((a, b) => a.starts_at.localeCompare(b.starts_at) || a.id - b.id)
      .map((b) => ({ ...b, from_idea: this.bookingOrigin.has(b.id) })));
  }
  saveBooking(input: Partial<Omit<TripBooking, 'id'>>, id?: number): Observable<TripBooking> {
    const { reference, checked_in, ...data } = input;
    const previous = id ? this.bookingList.find((b) => b.id === id) : undefined;
    // Wie das Backend: „Eingecheckt“ setzt den Zeitpunkt, Quelle der Frist nie geraten, Flugfelder nur bei Flügen
    if (checked_in !== undefined) data.checked_in_at = checked_in ? (previous?.checked_in_at ?? new Date().toISOString()) : null;
    const kind = data.kind ?? previous?.kind;
    if (kind === 'FLIGHT') {
      const opens = 'checkin_opens_local' in data ? data.checkin_opens_local : previous?.checkin_opens_local;
      const closes = 'checkin_closes_local' in data ? data.checkin_closes_local : previous?.checkin_closes_local;
      data.checkin_source = opens || closes ? (data.checkin_source || previous?.checkin_source || 'OWN') : '';
    } else if (kind) {
      Object.assign(data, { flight_leg: '', baggage: '', checkin_source: '', checked_in_at: null });
    }
    const ref = reference === undefined ? {} : { reference_hint: reference.trim() ? maskedPnr(reference.trim()) : '', has_reference: !!reference.trim() };
    if (id) {
      const index = this.bookingList.findIndex((b) => b.id === id);
      if (index === -1) return throwError(() => ({ status: 404 }));
      this.bookingList[index] = withInstants({ ...this.bookingList[index], ...data, ...ref });
      if (reference !== undefined) this.references.set(id, reference.trim());
      return of({ ...this.bookingList[index] });
    }
    const trip = this.tripList.find((t) => t.id === data.trip);
    const created = demoBooking({ id: this.nextId++, trip: 0, kind: 'OTHER', start_date: dateOnly(0), ...data, ...ref,
      start_tz: data.start_tz || trip?.timezone || '', mine: true } as TripBooking);
    if (reference?.trim()) this.references.set(created.id, reference.trim());
    this.bookingList.push(created);
    return of({ ...created });
  }
  /** Wie das Backend (TripBookingViewSet.duplicates): gleiche Reise, Art und erster Tag, nicht storniert; bei Flügen
   * dieselbe Flugnummer, sonst derselbe Titel oder Anbieter. */
  bookingDuplicates(query: BookingDuplicateQuery): Observable<TripBooking[]> {
    const norm = (value: string | undefined) => (value ?? '').replace(/\s+/g, '').toUpperCase();
    const title = (query.title ?? '').trim().toLowerCase();
    const found = this.bookingList.filter((b) => {
      if (b.trip !== query.trip || b.kind !== query.kind || b.start_date !== query.start_date) return false;
      if (b.status === 'CANCELLED' || b.id === query.exclude) return false;
      if (query.kind === 'FLIGHT' && query.flight_number) return normFlight(b.flight_number) === normFlight(query.flight_number);
      if (title) return b.title.toLowerCase() === title || (b.provider ?? '').toLowerCase() === title;
      return true;
    });
    return of(found.slice(0, 10).map((b) => ({ ...b })));
  }
  removeBooking(id: number): Observable<void> {
    const index = this.bookingList.findIndex((b) => b.id === id);
    if (index === -1) return throwError(() => ({ status: 404 }));
    this.bookingList.splice(index, 1);
    this.expenseList = this.expenseList.map((e) => (e.booking === id ? { ...e, booking: null } : e));
    return of(undefined);
  }
  private references = new Map<number, string>([[1, 'X7K2PQ']]);
  bookingReference(id: number): Observable<{ reference: string }> {
    const ref = this.references.get(id);
    return ref ? of({ reference: ref }) : throwError(() => ({ status: 404 }));
  }
  // ---------- Flüge (Stufe 3) ----------
  flights(archive = false): Observable<TripBooking[]> {
    const today = dateOnly(0);
    const rows = this.bookingList
      .filter((b) => b.kind === 'FLIGHT' && (archive ? (b.end_date ?? b.start_date) < today : (b.end_date ?? b.start_date) >= today))
      .sort((a, b) => (archive ? b.starts_at.localeCompare(a.starts_at) : a.starts_at.localeCompare(b.starts_at)))
      .map((b) => ({ ...b, trip_title: this.tripList.find((t) => t.id === b.trip)?.title ?? '',
        boarding_passes: this.boardingList.filter((p) => this.withMatch(p).booking === b.id).map((p) => p.id) }));
    return of(rows);
  }
  airport(code: string): Observable<Airport> {
    const found = DEMO_AIRPORTS.find((a) => a.iata === code.trim().toUpperCase());
    return found ? of({ ...found }) : throwError(() => ({ status: 404 }));
  }
  airports(q: string): Observable<Airport[]> {
    const needle = q.trim().toLowerCase();
    if (needle.length < 2) return of([]);
    return of(DEMO_AIRPORTS.filter((a) => a.iata.toLowerCase() === needle || a.city.toLowerCase().startsWith(needle) || a.name.toLowerCase().includes(needle)).slice(0, 8));
  }
  allBoardingPasses(): Observable<BoardingPass[]> {
    return of(this.boardingList.map((p) => this.withMatch(p)));
  }
  private withMatch(p: BoardingPass): BoardingPass {
    // Bestätigt gilt die gespeicherte Wahl (wie backend boarding_match.assigned_booking)
    const booking = p.confirmed ? (this.bookingList.find((b) => b.id === p.booking && b.status !== 'CANCELLED') ?? null) : demoMatch(p, this.bookingList);
    return { ...p, booking: booking?.id ?? null, trip_title: this.tripList.find((t) => t.id === p.trip)?.title ?? '' };
  }

  // ---------- Entdecken (Stufe 5, erweitert 05.12.2026) – Beispielideen ohne Fotos (keine Stock-Bilder; Fotos legt erst die
  // echte App ab). Keine Preise, keine Bewertungen, keine Angebote – nur, was man sich selbst merkt.
  private ideaList: TripIdea[] = [
    demoIdea({ id: 1, kind: 'DESTINATION', title: 'Madeira', country: 'Portugal', category: 'NATURE', season: 'April bis Juni', note: 'Levada-Wanderungen, Pico do Arieiro zum Sonnenaufgang',
      favorite: true, tags: ['Wandern', 'Insel'] }),
    demoIdea({ id: 2, kind: 'DESTINATION', title: 'Porto', country: 'Portugal', category: 'CITY', season: 'Frühling oder Herbst', tags: ['Wochenende'] }),
    demoIdea({ id: 3, kind: 'SIGHT', title: 'Reichstagskuppel', place: 'Berlin', country: 'Deutschland', category: 'CULTURE', note: 'Vorher online anmelden', trip: 1 }),
    demoIdea({ id: 4, kind: 'LINK', title: 'Wanderführer Lofoten', category: 'NATURE', url: 'https://example.org/lofoten', note: 'Beispiel-Link', tags: ['Wandern'] }),
    // E9: von Max im Haushalt geteilt – nur lesen, „Zu meinen Ideen“ legt eine eigene Kopie an
    demoIdea({ id: 5, kind: 'DESTINATION', title: 'Gardasee', country: 'Italien', category: 'RELAX', season: 'September', note: 'Mit dem Rad um den See?',
      shared_household: true, mine: false, owner_name: 'Max', tags: ['Rad'] }),
    demoIdea({ id: 6, kind: 'SIGHT', title: 'Pastéis de Belém', place: 'Lissabon', country: 'Portugal', category: 'FOOD', note: 'Morgens hingehen, mittags ist es voll',
      favorite: true, tags: ['Süßes'] }),
    demoIdea({ id: 7, kind: 'SIGHT', title: 'Canyoning im Tessin', place: 'Valle Verzasca', country: 'Schweiz', category: 'ADVENTURE', season: 'Juli bis September',
      note: 'Nur mit Guide – Anbieter vorher selbst prüfen' }),
    demoIdea({ id: 8, kind: 'STAY', title: 'Agriturismo am Hang', place: 'Toskana', country: 'Italien', category: 'RELAX', custom_category: 'Landleben',
      note: 'Empfehlung von Lena', tags: ['Rad'] }),
  ];
  /** Herkunft (wie TripEvent/TripBooking.source_idea): Programmpunkt bzw. Buchung → Idee */
  private eventOrigin = new Map<number, number>([[4, 3]]);
  private bookingOrigin = new Map<number, number>();
  private ideaTrip(i: TripIdea): Pick<TripIdea, 'trip_title' | 'trip_is_draft' | 'adoptions'> {
    const draft = this.draftList.find((d) => d.id === i.trip);
    const title = (trip: number) => this.tripList.find((t) => t.id === trip)?.title ?? '';
    const adoptions: IdeaAdoption[] = i.mine === false ? [] : [
      ...[...this.eventOrigin].filter(([, idea]) => idea === i.id).map(([id]) => this.eventList.find((e) => e.id === id))
        .filter((e): e is TripEvent => !!e).map((e) => ({ type: 'event' as const, id: e.id, trip: e.trip, trip_title: title(e.trip), title: e.title })),
      ...[...this.bookingOrigin].filter(([, idea]) => idea === i.id).map(([id]) => this.bookingList.find((b) => b.id === id))
        .filter((b): b is TripBooking => !!b).map((b) => ({ type: 'stay' as const, id: b.id, trip: b.trip, trip_title: title(b.trip), title: b.title })),
    ];
    return { trip_title: draft?.title ?? title(i.trip ?? 0), trip_is_draft: !!draft, adoptions };
  }
  ideas(): Observable<TripIdea[]> {
    return of(this.ideaList.map((i) => ({ ...i, ...this.ideaTrip(i) })));
  }
  idea(id: number): Observable<TripIdea> {
    const found = this.ideaList.find((i) => i.id === id);
    return found ? of({ ...found }) : throwError(() => ({ status: 404 }));
  }
  saveIdea(input: Partial<TripIdea>, image: File | null, id?: number): Observable<TripIdea> {
    if (image) return throwError(() => ({ status: 400, error: { image: ['Die Demo hat keinen Server: eigene Fotos legst du erst in der echten App ab.'] } }));
    const badUrl = urlError(input.url ?? '');
    if (badUrl) return throwError(() => ({ status: 400, error: { url: [badUrl] } }));
    const { remove_image, ...data } = input;
    void remove_image;
    const withTitle = (i: TripIdea) => ({ ...i, ...this.ideaTrip(i) });
    if (id) {
      const index = this.ideaList.findIndex((i) => i.id === id);
      if (index === -1) return throwError(() => ({ status: 404 }));
      if (this.ideaList[index].mine === false) return throwError(() => ({ status: 403 }));
      this.ideaList[index] = { ...this.ideaList[index], ...data };
      return of(withTitle(this.ideaList[index]));
    }
    const created = demoIdea({ id: this.nextId++, title: '', ...data });
    this.ideaList.unshift(created);
    return of(withTitle(created));
  }
  removeIdea(id: number): Observable<void> {
    if (this.ideaList.find((i) => i.id === id)?.mine === false) return throwError(() => ({ status: 403 }));
    this.ideaList = this.ideaList.filter((i) => i.id !== id);
    // Übernommene Einträge bleiben, nur die Herkunft entfällt (SET_NULL)
    for (const origin of [this.eventOrigin, this.bookingOrigin]) origin.forEach((idea, key) => { if (idea === id) origin.delete(key); });
    return of(undefined);
  }
  copyIdea(id: number): Observable<TripIdea> {
    const found = this.ideaList.find((i) => i.id === id);
    if (!found) return throwError(() => ({ status: 404 }));
    if (found.mine !== false) return throwError(() => ({ status: 400, error: { detail: 'Das ist schon deine Idee.' } }));
    const { id: _id, owner_name: _owner, ...rest } = found;
    void _id; void _owner;
    const copy = demoIdea({ ...rest, id: this.nextId++, trip: null, has_image: false, shared_household: false, share_image: false, mine: true, owner_name: '',
      favorite: false, adoptions: [] });
    this.ideaList.unshift(copy);
    return of({ ...copy, ...this.ideaTrip(copy) });
  }
  ideaImage(_id: number): Observable<Blob> {
    return throwError(() => ({ status: 404 }));
  }
  /** Wie backend TripIdeaViewSet.adopt: nur eigene Ideen, Reise mit Schreibrecht, Dublette → 409 mit `existing`. */
  adoptIdea(id: number, body: IdeaAdoptRequest): Observable<IdeaAdoptResult> {
    const idea = this.ideaList.find((i) => i.id === id);
    if (!idea) return throwError(() => ({ status: 404 }));
    if (idea.mine === false) return throwError(() => ({ status: 403 }));
    const conflict = (existing: IdeaAdoption) => throwError(() => ({ status: 409, error: { detail: 'Steht schon in dieser Reise.', existing } }));
    let created: IdeaAdoption | null = null;
    if (body.target === 'draft') {
      if (idea.trip && !body.force) {
        const draft = this.draftList.find((d) => d.id === idea.trip);
        return conflict({ type: draft ? 'draft' : 'trip', id: idea.trip, trip: idea.trip, trip_title: this.ideaTrip(idea).trip_title ?? '' });
      }
      const where = [idea.place, idea.country].filter((v) => v.trim()).join(', ');
      const notes = [idea.note, idea.season ? `Reisezeit: ${idea.season}` : '', idea.url].filter((v) => v.trim()).join('\n');
      this.saveDraft({ title: idea.title, destination: where, notes }).subscribe((d) => (created = { type: 'draft', id: d.id, trip: d.id, trip_title: d.title }));
    } else {
      const trip = this.tripList.find((t) => t.id === body.trip && t.status !== 'CANCELLED');
      if (!trip) return throwError(() => ({ status: 400, error: { trip: ['Reise nicht gefunden oder ohne Recht zum Bearbeiten.'] } }));
      const same = (title: string) => title.trim().toLowerCase() === idea.title.trim().toLowerCase();
      if (body.target === 'event') {
        if (!body.date) return throwError(() => ({ status: 400, error: { date: ['Bitte einen Tag wählen.'] } }));
        const found = this.eventList.find((e) => e.trip === trip.id && (this.eventOrigin.get(e.id) === id || same(e.title)));
        if (found && !body.force) return conflict({ type: 'event', id: found.id, trip: trip.id, trip_title: trip.title, title: found.title, from_idea: this.eventOrigin.get(found.id) === id });
        const untimed = !body.time;
        const position = untimed ? Math.max(0, ...this.eventList.filter((e) => e.trip === trip.id && e.untimed).map((e) => e.position ?? 0)) + 1 : 0;
        this.saveEvent({ trip: trip.id, title: idea.title, kind: idea.category === 'FOOD' ? 'FOOD' : 'ACTIVITY', location: idea.place, note: adoptionNote(idea),
          timezone: trip.timezone || 'Europe/Berlin', starts_local: `${body.date}T${body.time || '12:00'}`, untimed, position })
          .subscribe((e) => { this.eventOrigin.set(e.id, id); created = { type: 'event', id: e.id, trip: trip.id, trip_title: trip.title }; });
      } else {
        const found = this.bookingList.find((b) => b.trip === trip.id && b.kind === 'STAY' && b.status !== 'CANCELLED' && (this.bookingOrigin.get(b.id) === id || same(b.title)));
        if (found && !body.force) return conflict({ type: 'stay', id: found.id, trip: trip.id, trip_title: trip.title, title: found.title, from_idea: this.bookingOrigin.get(found.id) === id });
        this.saveBooking({ trip: trip.id, kind: 'STAY', title: idea.title, status: 'PLANNED', visibility: 'TRIP', note: adoptionNote(idea),
          address: [idea.place, idea.country].filter((v) => v.trim()).join(', '), start_date: trip.start_date ?? '', end_date: trip.end_date ?? '' })
          .subscribe((b) => { this.bookingOrigin.set(b.id, id); created = { type: 'stay', id: b.id, trip: trip.id, trip_title: trip.title }; });
      }
    }
    if (!created) return throwError(() => ({ status: 400 }));
    idea.trip = (created as IdeaAdoption).trip;
    return of({ idea: { ...idea, ...this.ideaTrip(idea) }, created });
  }

  // ---------- Dokumente und Vorlagen (Stufe 4) – Beispieldaten, Dateien erst in der echten App ----------
  private documentList: TravelDocument[] = [
    demoDocument({ id: 1, trip: null, category: 'ID', title: 'Reisepass', issuing_country: 'Deutschland', valid_until: dateOnly(SUMMER + 40),
      note: 'Beispiel: nur Ablaufdatum, kein Scan' }),
    demoDocument({ id: 2, trip: 2, category: 'INSURANCE', title: 'Auslandskrankenversicherung', valid_until: dateOnly(SUMMER + 200) }),
    demoDocument({ id: 3, trip: 1, category: 'HOTEL', title: 'Hotel Central – Bestätigung', visibility: 'TRIP', note: 'Beispiel' }),
    demoDocument({ id: 4, trip: 2, booking: 4, category: 'BOOKING', title: 'Fährticket Malcesine – Limone', note: 'Beispiel' }),
  ];
  private templateList: ChecklistTemplate[] = [
    { id: 1, kind: 'PACKING', title: 'Städtetrip Winter', items: [{ title: 'Reisepass', category: 'DOKUMENTE' }, { title: 'Warme Jacke', category: 'KLEIDUNG' },
      { title: 'Powerbank', category: 'TECHNIK' }, { title: 'Regenschirm', category: 'UNTERWEGS' }] },
    { id: 2, kind: 'TASKS', title: 'Fernreise vorbereiten', items: [{ title: 'Impfungen prüfen', days_before: 60 }, { title: 'Reisepass prüfen', days_before: 30 },
      { title: 'Nachbarn Bescheid geben', days_before: 2 }] },
  ];
  documents(tripId?: number): Observable<TravelDocument[]> {
    const trips = this.tripList;
    return of(this.documentList.filter((d) => (tripId ? d.trip === tripId : d.mine))
      .map((d) => ({ ...d, trip_title: trips.find((t) => t.id === d.trip)?.title ?? '' })));
  }
  saveDocument(input: Partial<TravelDocument> & { remove_file?: boolean }, file: File | null, id?: number): Observable<TravelDocument> {
    const { remove_file, ...data } = input;
    if (file) return throwError(() => ({ status: 400, error: { file: ['Die Demo hat keinen Server: Dateien legst du erst in der echten App ab. Ohne Datei klappt es auch hier.'] } }));
    if (data.visibility === 'TRIP' && (data.category === 'ID' || data.category === 'VISA' || !data.trip)) {
      return throwError(() => ({ status: 400, error: { visibility: ['Ausweis- und Visum-Dokumente und Dokumente ohne Reise bleiben privat.'] } }));
    }
    // wie das Backend: Erinnerung nur mit Ablaufdatum
    if (data.remind_days_before && data.valid_until === null) data.remind_days_before = null;
    if (id) {
      const index = this.documentList.findIndex((d) => d.id === id);
      if (index === -1) return throwError(() => ({ status: 404 }));
      const cleared = remove_file ? { has_file: false, file_name: '', content_type: '', size: 0, encrypted: false } : {};
      this.documentList[index] = { ...this.documentList[index], ...data, ...cleared };
      return of({ ...this.documentList[index] });
    }
    const created = demoDocument({ id: this.nextId++, title: '', category: 'OTHER', ...data });
    this.documentList.push(created);
    return of({ ...created });
  }
  removeDocument(id: number): Observable<void> {
    const index = this.documentList.findIndex((d) => d.id === id);
    if (index === -1) return throwError(() => ({ status: 404 }));
    this.documentList.splice(index, 1);
    return of(undefined);
  }
  documentFile(_id: number): Observable<Blob> {
    return throwError(() => ({ status: 404 }));
  }
  documentUsage(): Observable<{ used: number; quota: number }> {
    return of({ used: 0, quota: 250 * 1024 * 1024 });
  }
  templates(kind?: ChecklistTemplate['kind']): Observable<ChecklistTemplate[]> {
    return of(this.templateList.filter((t) => !kind || t.kind === kind).map((t) => ({ ...t, items: [...t.items] })));
  }
  saveTemplate(data: Partial<ChecklistTemplate> & { from_trip?: number }, id?: number): Observable<ChecklistTemplate> {
    const { from_trip, ...rest } = data;
    if (from_trip) {
      rest.items = rest.kind === 'PACKING'
        ? this.packingList.filter((p) => p.trip === from_trip).map((p) => ({ title: p.title, category: p.category, quantity: p.quantity }))
        : this.taskList.filter((t) => t.trip === from_trip).map((t) => taskTemplateItem(t, this.tripList.find((x) => x.id === from_trip)));
    }
    if (!rest.items?.length && !id) return throwError(() => ({ status: 400, error: { items: ['Die Vorlage braucht mindestens einen Eintrag.'] } }));
    if (id) {
      const index = this.templateList.findIndex((t) => t.id === id);
      if (index === -1) return throwError(() => ({ status: 404 }));
      this.templateList[index] = { ...this.templateList[index], ...rest };
      return of({ ...this.templateList[index] });
    }
    const created: ChecklistTemplate = { id: this.nextId++, kind: 'PACKING', title: '', items: [], ...rest };
    this.templateList.push(created);
    return of({ ...created });
  }
  removeTemplate(id: number): Observable<void> {
    this.templateList = this.templateList.filter((t) => t.id !== id);
    return of(undefined);
  }
  duplicateTemplate(id: number): Observable<ChecklistTemplate> {
    const source = this.templateList.find((t) => t.id === id);
    if (!source) return throwError(() => ({ status: 404 }));
    const copy: ChecklistTemplate = { ...source, id: this.nextId++, title: `${source.title.slice(0, 72)} (Kopie)`, items: source.items.map((i) => ({ ...i })) };
    this.templateList.push(copy);
    return of({ ...copy, items: copy.items.map((i) => ({ ...i })) });
  }

  convertAccommodation(tripId: number): Observable<TripBooking> {
    const trip = this.tripList.find((t) => t.id === tripId);
    if (!trip || !trip.accommodation.trim()) return throwError(() => ({ status: 400 }));
    const created = demoBooking({ id: this.nextId++, trip: tripId, kind: 'STAY', title: trip.accommodation, address: trip.accommodation_area,
      start_date: trip.start_date, end_date: trip.end_date, start_tz: trip.timezone ?? '', end_tz: trip.timezone ?? '',
      free_cancellation_until: trip.free_cancellation_until ?? null });
    this.bookingList.push(created);
    Object.assign(trip, { accommodation: '', accommodation_area: '', free_cancellation_until: null });
    return of({ ...created });
  }

  expenses(tripId: number): Observable<TripExpense[]> {
    return of(this.expenseList.filter((e) => e.trip === tripId).map((e) => ({ ...e, refunded: this.refundedOf(e) })));
  }
  /** Wie das Backend (TRAVEL_BUDGET_SYSTEM.md § 3): Summe der Erstattungen zu einer Ausgabe; null bei Erstattungen. */
  private refundedOf(e: TripExpense, without?: number): string | null {
    if (e.kind === 'REFUND') return null;
    return this.expenseList.filter((r) => r.refund_of === e.id && r.id !== without).reduce((s, r) => s + Number(r.amount), 0).toFixed(2);
  }
  /** Erstattung: Währung/Kategorie der Ausgabe, zusammen höchstens so viel wie bezahlt. */
  private refundCheck(data: Partial<TripExpense>, id?: number): { error?: Record<string, string[]>; patch?: Partial<TripExpense> } {
    if (data.kind !== 'REFUND' || data.refund_of == null) return {};
    const original = this.expenseList.find((e) => e.id === data.refund_of);
    if (!original || original.kind === 'REFUND') return { error: { refund_of: ['Ausgabe nicht gefunden.'] } };
    const free = Number(original.amount) - Number(this.refundedOf(original, id));
    if (Number(data.amount ?? 0) > free + 1e-9) {
      return { error: { amount: [`Mehr als bezahlt: höchstens noch ${free.toFixed(2).replace('.', ',')} ${original.currency} erstattbar.`] } };
    }
    const patch: Partial<TripExpense> = { currency: original.currency, category: original.category };
    if (!id && data.paid_by === undefined) Object.assign(patch, { paid_by: original.paid_by ?? null, shared_with: original.shared_with ?? [] });
    return { patch };
  }
  saveExpense(data: Partial<Omit<TripExpense, 'id'>>, id?: number): Observable<TripExpense> {
    const check = this.refundCheck(data, id);
    if (check.error) return throwError(() => ({ status: 400, error: check.error }));
    const { manual_rate: manualRate, ...rest } = { ...data, ...check.patch };
    const manualSent = 'manual_rate' in data;
    if (id) {
      const index = this.expenseList.findIndex((e) => e.id === id);
      if (index === -1) return throwError(() => ({ status: 404 }));
      const before = this.expenseList[index];
      const next = this.withPayerName({ ...before, ...rest });
      const changed = next.amount !== before.amount || next.currency !== before.currency || manualSent;
      this.expenseList[index] = changed ? { ...next, ...this.snapshot(next, manualRate ?? (manualSent ? null : this.keptRate(before, next))) } : next;
      return of({ ...this.expenseList[index], refunded: this.refundedOf(this.expenseList[index]) });
    }
    // Wie das Backend (Reisebudget 05.12.2026): je Buchung bzw. Programmpunkt höchstens eine Ausgabe
    if (data.booking != null && this.expenseList.some((e) => e.booking === data.booking)) {
      return throwError(() => ({ status: 400, error: { booking: ['Diese Buchung ist schon als Ausgabe erfasst.'] } }));
    }
    if (data.event != null && this.expenseList.some((e) => e.event === data.event)) {
      return throwError(() => ({ status: 400, error: { event: ['Dieser Programmpunkt ist schon als Ausgabe erfasst.'] } }));
    }
    const trip = this.tripList.find((t) => t.id === data.trip);
    const base: TripExpense = { id: this.nextId++, trip: 0, title: '', amount: '0.00', booking: null, event: null, kind: 'EXPENSE', refund_of: null, currency: trip?.currency ?? (this.home() as TripExpense['currency']), date: dateOnly(0), category: 'SONSTIGES', ...rest };
    const created = this.withPayerName({ ...base, ...this.snapshot(base, manualRate ?? null) });
    this.expenseList.push(created);
    return of({ ...created, refunded: this.refundedOf(created) });
  }
  /** Eigener Kurs bleibt, wenn sich nur der Betrag ändert (wie das Backend). */
  private keptRate(before: TripExpense, next: TripExpense): string | null {
    return before.trip_rate_source === 'MANUAL' && before.currency === next.currency ? (before.rate_to_trip ?? null) : null;
  }
  private withPayerName(e: TripExpense): TripExpense {
    const payer = e.paid_by ? this.participantList.find((p) => p.trip === e.trip && p.user === e.paid_by) : undefined;
    return { ...e, paid_by: payer ? payer.user : null, paid_by_name: payer?.display_name ?? '', shared_with: e.shared_with ?? [] };
  }
  /** Wie das Backend beim Speichern: Wert in Reise- und Heimatwährung (Demo: EUR) zum Beispielkurs. */
  private snapshot(e: TripExpense, manualRate: string | null = null): Partial<TripExpense> {
    const home = this.home();
    const rate = DEMO_RATES[home] / DEMO_RATES[e.currency];
    const trip = this.toTrip(e, manualRate);
    const tripCurrency = this.tripList.find((t) => t.id === e.trip)?.currency;
    // Wie das Backend: Heimatwährung = Reisewährung → der eigene Kurs gilt auch für den Vergleichswert
    if (trip.trip_rate_source === 'MANUAL' && home === tripCurrency) {
      return { ...trip, home_currency: home, rate_to_home: trip.rate_to_trip, amount_home: trip.amount_trip, rate_date: null };
    }
    return {
      ...trip,
      home_currency: home,
      rate_to_home: rate ? String(rate) : null,
      amount_home: rate ? (Number(e.amount) * rate).toFixed(2) : null,
      rate_date: e.currency === home ? null : dateOnly(0),
    };
  }
  private toTrip(e: TripExpense, manualRate: string | null = null): Partial<TripExpense> {
    const tripCurrency = this.tripList.find((t) => t.id === e.trip)?.currency ?? e.currency;
    if (manualRate && e.currency !== tripCurrency) {
      // Eigener Kurs (TRAVEL_CURRENCY_RULES.md § 4): Quelle MANUAL, Datum heute
      return { rate_to_trip: manualRate, amount_trip: (Number(e.amount) * Number(manualRate)).toFixed(2), trip_rate_source: 'MANUAL', trip_rate_date: dateOnly(0) };
    }
    const rate = DEMO_RATES[tripCurrency] / DEMO_RATES[e.currency];
    // Demo: Beispielkurs, keine EZB-Angabe (sonst stünde fälschlich „EZB-Kurs“ dabei)
    const source = e.currency === tripCurrency ? 'SAME' : '';
    return { rate_to_trip: rate ? String(rate) : null, amount_trip: rate ? (Number(e.amount) * rate).toFixed(2) : null, trip_rate_source: source, trip_rate_date: null };
  }
  removeExpense(id: number): Observable<void> {
    const index = this.expenseList.findIndex((e) => e.id === id);
    if (index === -1) return throwError(() => ({ status: 404 }));
    this.expenseList.splice(index, 1);
    // Wie im Backend (SET_NULL): Erstattungen bleiben, nur der Bezug fällt weg
    this.expenseList = this.expenseList.map((e) => (e.refund_of === id ? { ...e, refund_of: null } : e));
    return of(undefined);
  }

  /** Wie GET /reisen/trips/<id>/balances/ – gleiche Regeln wie backend reisen/split.py (computeBalances). */
  balances(tripId: number): Observable<TripBalances> {
    const trip = this.tripList.find((t) => t.id === tripId);
    if (!trip) return throwError(() => ({ status: 404 }));
    const participants = this.participantList.filter((p) => p.trip === tripId);
    return of(
      computeBalances(
        { currency: trip.currency, participants },
        this.expenseList.filter((e) => e.trip === tripId),
        this.settlementList.filter((s) => s.trip === tripId),
      ),
    );
  }
  settle(data: { trip: number; from_user: number; to_user: number; amount: string }): Observable<TripSettlement> {
    const people = this.participantList.filter((p) => p.trip === data.trip);
    const from = people.find((p) => p.user === data.from_user);
    const to = people.find((p) => p.user === data.to_user);
    if (!from || !to || from === to || !(Number(data.amount) > 0)) return throwError(() => ({ status: 400 }));
    const created: TripSettlement = {
      id: this.nextId++, trip: data.trip, from_user: from.user, from_name: from.display_name, to_user: to.user, to_name: to.display_name,
      amount: Number(data.amount).toFixed(2), created_at: new Date().toISOString(),
    };
    this.settlementList.push(created);
    return of(created);
  }
  removeSettlement(id: number): Observable<void> {
    const index = this.settlementList.findIndex((s) => s.id === id);
    if (index === -1) return throwError(() => ({ status: 404 }));
    this.settlementList.splice(index, 1);
    return of(undefined);
  }

  budgetCategories(tripId: number): Observable<TripBudgetCategory[]> {
    return of(this.budgetCategoryList.filter((b) => b.trip === tripId).map((b) => ({ ...b })));
  }
  saveBudgetCategory(data: Partial<Omit<TripBudgetCategory, 'id'>>, id?: number): Observable<TripBudgetCategory> {
    if (id) {
      const index = this.budgetCategoryList.findIndex((b) => b.id === id);
      if (index === -1) return throwError(() => ({ status: 404 }));
      this.budgetCategoryList[index] = { ...this.budgetCategoryList[index], ...data };
      return of(this.budgetCategoryList[index]);
    }
    // Wie das Backend (UniqueConstraint trip+category): höchstens eine geplante Zeile je Kategorie und Reise.
    if (this.budgetCategoryList.some((b) => b.trip === data.trip && b.category === data.category)) {
      return throwError(() => ({ status: 400 }));
    }
    const created: TripBudgetCategory = { id: this.nextId++, trip: 0, category: 'SONSTIGES', planned_amount: '0.00', ...data };
    this.budgetCategoryList.push(created);
    return of(created);
  }
  removeBudgetCategory(id: number): Observable<void> {
    const index = this.budgetCategoryList.findIndex((b) => b.id === id);
    if (index === -1) return throwError(() => ({ status: 404 }));
    this.budgetCategoryList.splice(index, 1);
    return of(undefined);
  }

  resetPacking(tripId: number): Observable<{ reset: number }> {
    let reset = 0;
    this.packingList = this.packingList.map((p) => {
      if (p.trip !== tripId || !p.is_packed) return p;
      reset++;
      return { ...p, is_packed: false, packed_at: null };
    });
    return of({ reset });
  }
  contacts(): Observable<ContactOption[]> {
    return of(DEMO_CONTACTS.map((c) => ({ ...c })));
  }
  participants(tripId: number): Observable<TripParticipant[]> {
    return of(this.participantList.filter((p) => p.trip === tripId).map((p) => ({ ...p })));
  }
  /** Demo: die Einladung bleibt offen, bis sie in „Personen & Gruppen“ mit „Demo: annehmen lassen“ angenommen wird
   * (es gibt kein zweites Konto). `contactId` ist hier die Konto-ID der Person (Max 301, Lena 302). */
  inviteParticipant(tripId: number, contactId: number, role: 'VIEWER' | 'EDITOR'): Observable<unknown> {
    const contact = DEMO_CONTACTS.find((c) => c.id === contactId);
    if (!contact) return throwError(() => ({ status: 400 }));
    if (this.participantList.some((p) => p.trip === tripId && p.user === contact.id)) {
      return throwError(() => ({ status: 400, error: { contact_id: [`${contact.name} ist bereits dabei.`] } }));
    }
    if (!this.pending.some((p) => p.trip === tripId && p.user === contact.id)) {
      // eigener Nummernkreis, damit die ID nicht mit Einladungen anderer Demo-Bereiche zusammenfällt
      this.pending.push({ invitation_id: 50_000 + this.nextId++, trip: tripId, user: contact.id, name: contact.name, role });
    }
    return of(null);
  }

  // ---------- Abgleich mit „Personen & Gruppen“ (Demo) ----------
  /** Offene Reise-Einladungen (wie Invitation im Backend: geben noch keinen Zugriff). */
  private pending: { invitation_id: number; trip: number; user: number; name: string; role: 'VIEWER' | 'EDITOR' }[] = [];
  /** Für demo-contacts-api: Reisen mit Teilnehmenden, offenen Einladungen und ob man noch einladen kann. */
  demoTripsFor(user: number): { id: number; title: string; joined: boolean; invitationId: number | null; canInvite: boolean }[] {
    const today = dateOnly(0);
    return this.tripList.map((trip) => {
      const invite = this.pending.find((p) => p.trip === trip.id && p.user === user);
      const joined = this.participantList.some((p) => p.trip === trip.id && p.user === user);
      return { id: trip.id, title: trip.title, joined, invitationId: invite?.invitation_id ?? null, canInvite: !joined && !invite && trip.end_date >= today && trip.status !== 'CANCELLED' };
    });
  }
  /** Einladen aus „Personen & Gruppen“ (Rolle wie dort: ansehen). */
  demoInvite(tripId: number, user: number): void {
    this.inviteParticipant(tripId, user, 'VIEWER').subscribe({ error: () => undefined });
  }
  /** „Demo: annehmen lassen“: aus der offenen Einladung wird eine Teilnahme. */
  demoAccept(invitationId: number): boolean {
    const invite = this.pending.find((p) => p.invitation_id === invitationId);
    if (!invite) return false;
    this.pending = this.pending.filter((p) => p !== invite);
    this.participantList.push({ id: this.nextId++, trip: invite.trip, user: invite.user, display_name: invite.name, is_self: false, role: invite.role, added_at: new Date().toISOString() });
    return true;
  }
  updateParticipantRole(id: number, role: TripParticipant['role']): Observable<TripParticipant> {
    const index = this.participantList.findIndex((p) => p.id === id);
    if (index === -1) return throwError(() => ({ status: 404 }));
    this.participantList[index] = { ...this.participantList[index], role };
    return of(this.participantList[index]);
  }
  removeParticipant(id: number): Observable<void> {
    const index = this.participantList.findIndex((p) => p.id === id);
    if (index === -1) return throwError(() => ({ status: 404 }));
    this.participantList.splice(index, 1);
    return of(undefined);
  }

  // ---------- Bordkarten (Schritt 1): eine erfundene Beispielkarte für den Sommerurlaub, nur im Speicher ----------
  readonly cachesOffline = false;
  private boardingList: BoardingPass[] = [demoBoardingPass(2, dateOnly(SUMMER))];
  boardingPasses(tripId: number): Observable<BoardingPass[]> {
    if (!this.tripList.some((t) => t.id === tripId)) return throwError(() => ({ status: 404 }));
    return of(this.boardingList.filter((b) => b.trip === tripId).map((b) => this.withMatch(b)));
  }
  uploadBoardingPass(_tripId: number, _file: File): Observable<BoardingPass> {
    return throwError(() => ({ status: 400, error: { detail: 'Die Demo hat keinen Server: Wallet-Dateien, PDFs und Screenshots, die der Browser nicht selbst lesen kann (Safari, Firefox), liest erst die echte App. In Chrome klappt ein Screenshot auch hier.' } }));
  }
  addBoardingPassCode(tripId: number, format: BarcodeFormat, message: string): Observable<BoardingPass> {
    if (!this.tripList.some((t) => t.id === tripId)) return throwError(() => ({ status: 404 }));
    const data = parseBcbp(message);
    const pass: BoardingPass = {
      ...demoBoardingPass(tripId, data?.flight_date ?? null),
      id: this.nextId++,
      format,
      message,
      airline_name: '',
      from_name: '',
      to_name: '',
      boarding_time: '',
      departure_time: '',
      gate: '',
      group: '',
      source: 'image',
      passenger_name: data?.passenger_name ?? '',
      pnr_hint: maskedPnr(data?.pnr ?? ''),
      flight_number: data?.flight_number ?? '',
      from_code: data?.from_code ?? '',
      to_code: data?.to_code ?? '',
      seat: data?.seat ?? '',
      sequence: data?.sequence ?? '',
    };
    this.boardingList.push(pass);
    const out = this.withMatch(pass);
    if (!out.booking && demoCandidates(pass, this.bookingList).length > 1) out.ambiguous = true;
    if (!out.booking && !out.ambiguous && pass.from_code && pass.to_code && pass.flight_date) {
      out.suggestion = { kind: 'FLIGHT', from_place: pass.from_code, to_place: pass.to_code, start_date: pass.flight_date,
        airline: pass.airline_name, flight_number: pass.flight_number, seat: pass.seat, status: 'BOOKED' };
    }
    return of(out);
  }
  /** Die Demo hat keinen Server: Originale (PDF, Wallet-Datei) prüft und speichert erst die echte App. */
  previewBoardingPass(_tripId: number, _file: File): Observable<ImportPreview> {
    return throwError(() => ({ status: 400, error: { detail: 'Die Demo hat keinen Server: Original-Bordkarten (PDF, Wallet-Datei) prüft und speichert erst die echte App. In Chrome lässt sich hier ein Screenshot lesen.' } }));
  }
  importBoardingPass(): Observable<BoardingPass[]> {
    return throwError(() => ({ status: 400, error: { detail: 'Die Demo speichert keine Dateien.' } }));
  }
  assignBoardingPass(id: number, booking: number | null): Observable<BoardingPass> {
    const pass = this.boardingList.find((b) => b.id === id);
    if (!pass) return throwError(() => ({ status: 404 }));
    pass.confirmed = true;
    pass.booking = booking;
    return of({ ...pass, trip_title: this.tripList.find((t) => t.id === pass.trip)?.title ?? '' });
  }
  boardingPassOriginal(): Observable<Blob> {
    return throwError(() => ({ status: 404 }));
  }
  deleteBoardingPass(id: number): Observable<void> {
    const index = this.boardingList.findIndex((b) => b.id === id);
    if (index === -1) return throwError(() => ({ status: 404 }));
    this.boardingList.splice(index, 1);
    return of(undefined);
  }
}

/** Erfundene Beispiel-Bordkarte (Sophie, „Beispiel-Airline“ XY 1234, Düsseldorf → Verona) mit einem gültig
 * aufgebauten IATA-Code – lesbar, aber an keinem Gate gültig. */
function demoBoardingPass(trip: number, flightDate: string | null): BoardingPass {
  const d = flightDate ? new Date(`${flightDate}T12:00`) : new Date();
  const day = Math.round((Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) - Date.UTC(d.getFullYear(), 0, 0)) / 86_400_000);
  const message = `M1${'MUSTER/SOPHIE'.padEnd(20)}EK7X2PQ DUSVRNXY 1234 ${String(day).padStart(3, '0')}Y014C00067100`;
  return {
    id: 1, trip, format: 'AZTEC', message, source: 'pkpass', passenger_name: 'Sophie Muster', pnr_hint: 'K7••••',
    airline_name: 'Beispiel-Airline', flight_number: 'XY 1234', from_code: 'DUS', from_name: 'Düsseldorf', to_code: 'VRN',
    to_name: 'Verona', flight_date: flightDate, boarding_time: '06:30', departure_time: '07:10', gate: 'B42', seat: '14C',
    group: '3', sequence: '67',
  };
}

const normFlight = (v?: string) => (v ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/^([A-Z0-9]{2})0+/, '$1');

/** Wie backend reisen/boarding_match.py: gleiche Reise und Flugtag, dann gleiche Flugnummer oder – nur wenn eine Seite
 * keine hat – gleiche Strecke. Verschiedene Flugnummern passen nie. */
function demoMatches(p: BoardingPass, b: TripBooking): boolean {
  if (p.trip !== b.trip || b.kind !== 'FLIGHT' || b.status === 'CANCELLED') return false;
  if (p.flight_date && p.flight_date !== b.start_date) return false;
  if (p.flight_number && b.flight_number) return normFlight(p.flight_number) === normFlight(b.flight_number);
  return !!p.from_code && !!p.to_code && normFlight(p.from_code) === normFlight(b.from_place) && normFlight(p.to_code) === normFlight(b.to_place);
}
/** Die passenden Flüge; Treffer über die Flugnummer gehen vor. */
function demoCandidates(p: BoardingPass, bookings: TripBooking[]): TripBooking[] {
  const found = bookings.filter((b) => demoMatches(p, b));
  const byNumber = found.filter((b) => !!p.flight_number && !!b.flight_number);
  return byNumber.length ? byNumber : found;
}
/** Genau ein Flug – sonst keiner. */
function demoMatch(p: BoardingPass, bookings: TripBooking[]): TripBooking | null {
  const found = demoCandidates(p, bookings);
  return found.length === 1 ? found[0] : null;
}

/** Kleine Flughafenliste nur für die Demo (die echte App nutzt die lokale Liste im Backend, airportsdata). */
const DEMO_AIRPORTS: Airport[] = [
  { iata: 'DUS', name: 'Düsseldorf International Airport', city: 'Düsseldorf', country: 'DE', tz: 'Europe/Berlin' },
  { iata: 'FRA', name: 'Frankfurt am Main International Airport', city: 'Frankfurt am Main', country: 'DE', tz: 'Europe/Berlin' },
  { iata: 'MUC', name: 'Munich Airport', city: 'Munich', country: 'DE', tz: 'Europe/Berlin' },
  { iata: 'BER', name: 'Berlin Brandenburg Airport', city: 'Berlin', country: 'DE', tz: 'Europe/Berlin' },
  { iata: 'VRN', name: 'Verona / Villafranca Airport', city: 'Verona', country: 'IT', tz: 'Europe/Rome' },
  { iata: 'LIS', name: 'Humberto Delgado Airport', city: 'Lisbon', country: 'PT', tz: 'Europe/Lisbon' },
  { iata: 'ZRH', name: 'Zurich Airport', city: 'Zurich', country: 'CH', tz: 'Europe/Zurich' },
  { iata: 'HND', name: 'Tokyo Haneda International Airport', city: 'Tokyo', country: 'JP', tz: 'Asia/Tokyo' },
];

function eventLocal(e: TripEvent): TripEvent['local'] {
  if (!e.timezone) return null;
  const start = localParts(e.starts_at, e.timezone);
  const end = e.ends_at ? localParts(e.ends_at, e.timezone) : null;
  return { start_date: start.date, start_time: e.untimed ? null : start.time, end_date: end?.date ?? null, end_time: end?.time ?? null };
}
