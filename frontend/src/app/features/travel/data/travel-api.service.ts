import { IDEMPOTENCY_HEADER, once } from '../../../shared/utils/idempotency';
import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { map } from 'rxjs';
import { API_BASE_URL } from '../../../core/api.config';
import { BarcodeFormat, BoardingPass } from '../shared/boarding-logic';
import { ImportPreview, ImportSegmentChoice } from '../shared/boarding-import-logic';
import { CurrencyCode } from '../../../shared/ui/currency/currencies';

/** Reisen V1: in Planung → bestätigt (gebucht) → abgeschlossen, oder abgesagt. Kein Entwurf; „Unterwegs“ ergibt
 * sich aus dem Zeitraum (travel-logic.ts tripPhase()). */
export type TripStatus = 'PLANNED' | 'CONFIRMED' | 'DONE' | 'CANCELLED';
export type TripClimate = 'WARM' | 'MILD' | 'COLD' | 'SNOW' | '';
export type BaggageType = 'HAND_LUGGAGE' | 'CHECKED_BAGGAGE' | 'CAR_LUGGAGE';
export interface Trip {
  id: number;
  title: string;
  destination: string;
  /** Optionaler Abreiseort („Düsseldorf“ oder „DUS“) — reine Information, keine Flug-API. */
  departure: string;
  /** Pflichtfeld: eine Reise ohne konkreten Zeitraum wird in V1 nicht gespeichert (siehe
   * reisen/models.py Trip-Docstring). "Reiseideen" ohne Termin sind ein eigenständiges, noch nicht
   * gebautes Konzept. */
  start_date: string;
  end_date: string;
  notes: string;
  status: TripStatus;
  /** Alle drei optional (leerer String = keine Angabe) — dienen nur dazu, die Smart-Setup-Vorschläge
   * (siehe trip-suggestions.ts) sinnvoller zu wählen; Reisen funktioniert auch ganz ohne sie. */
  travel_type: 'CITY_TRIP' | 'BEACH' | 'BUSINESS' | 'ROAD_TRIP' | 'ACTIVE' | 'WINTER' | 'FAMILY' | 'GENERAL' | '';
  transport_type: 'FLIGHT' | 'TRAIN' | 'CAR' | 'BUS' | 'OTHER' | '';
  /** Kombinierbar (Handgepäck UND Koffer); leer = keine Angabe. */
  baggage: BaggageType[];
  /** „Wetter am Ziel“ — vom Nutzer gewählt; das Formular schlägt nur nach Reisemonat vor (kein Wetterdienst). */
  climate: TripClimate;
  budget_amount: string | null;
  /** Explizit statt eines impliziten Euro-Zwangs — kein Float, immer als String (Decimal) übertragen. */
  currency: CurrencyCode;
  /** Optionale Eckdaten für die Reisedetails; die Nächte ergeben sich aus dem Zeitraum. */
  accommodation: string;
  accommodation_area: string;
  transport_note: string;
  /** Bis wann die Unterkunft kostenlos storniert werden kann („YYYY-MM-DD“), sonst null. Höchstens der erste Reisetag. */
  free_cancellation_until?: string | null;
  /** Zeitzone am Ziel (IANA, z. B. „Asia/Tokyo“), leer = keine Angabe (Reisen V2 Stufe 2). */
  timezone?: string;
  created_at: string;
  updated_at: string;
  /** Lebenszyklus vom Backend (reisen/lifecycle.py), nur lesbar; das Frontend rechnet sonst selbst
   * (shared/trip-lifecycle.ts). */
  lifecycle?: 'draft' | 'planned' | 'ongoing' | 'completed' | 'cancelled';
  lifecycle_manual?: boolean;
  allowed_statuses?: TripStatus[];
  packing_total: number;
  packing_packed: number;
  tasks_open: number;
  tasks_total: number;
  /** Früheste Fälligkeit offener Aufgaben (Übersicht, 05.12.2026), null ohne Termin */
  tasks_next_due?: string | null;
  events_count: number;
  budget_spent: string;
  participants: TripParticipant[];
  /** Eigene Rolle für diese Reise: 'OWNER' als Ersteller oder als Teilnehmer mit Rolle OWNER, sonst die eigene
   * Teilnehmerrolle, oder null ganz ohne Zugriff (kommt serverseitig nie vor, siehe reisen/views.py). */
  my_role: 'OWNER' | 'EDITOR' | 'VIEWER' | null;
  /** Meine Reisen (docs/travel/TRAVEL_MY_TRIPS.md): weitere Orte neben dem Ziel (Rundreise), höchstens 12. */
  places?: string[];
  /** Im Archiv (nur abgeschlossene oder abgesagte Reisen), seit `archived_at`. */
  archived?: boolean;
  archived_at?: string | null;
  /** Eigenes Titelbild vorhanden (Datei über {@link ReisenApi.tripCover}). */
  has_cover?: boolean;
}
/** „Meine Notiz“ einer Reise: nur für die angemeldete Person sichtbar. */
export interface TripPrivateNote {
  text: string;
  updated_at: string | null;
}
/** Eigene Reiseerinnerung (Travel R5, reisen/own_reminder_views.py): nur für mich; Datum und Uhrzeit gelten in `timezone`
 * (leer gesendet = Zone der Reise), `remind_at` ist derselbe Zeitpunkt in UTC. */
export interface TripReminder {
  id: number;
  trip: number;
  title: string;
  date: string;
  time: string;
  timezone: string;
  remind_at: string;
  note: string;
}
export type TripReminderDraft = Pick<TripReminder, 'trip' | 'title' | 'date' | 'time' | 'note'> & { timezone?: string };
/** Was beim Duplizieren übernommen wird; Buchungen, Ausgaben, Dokumente, Mitreisende und Titelbild nie. */
export interface TripDuplicateOptions {
  start_date: string;
  title?: string;
  packing: boolean;
  tasks: boolean;
  events: boolean;
  budget: boolean;
}
export interface TripParticipant {
  id: number;
  trip: number;
  user: number;
  display_name: string;
  /** True für die Zeile des anfragenden Nutzers selbst — nötig, um "Reise verlassen" (immer erlaubt) von
   * "jemand anderen entfernen" (nur Ersteller/OWNER) zu unterscheiden, siehe reisen/serializers.py. */
  is_self: boolean;
  role: 'OWNER' | 'EDITOR' | 'VIEWER';
  added_at: string;
  /** Letzte Änderung (z. B. Rollenwechsel) — seit 04.12.2026 */
  updated_at?: string;
}
export interface ContactOption {
  id: number;
  name: string;
}
export type PackingCategory = 'DOKUMENTE' | 'KLEIDUNG' | 'TECHNIK' | 'GESUNDHEIT' | 'HYGIENE' | 'UNTERWEGS' | 'SONSTIGES';
export interface PackingItem {
  id: number;
  trip: number;
  title: string;
  is_packed: boolean;
  quantity: number;
  /** Anders als bei Trip: nie leer — jeder Artikel gehört zu genau einer Kategorie, damit sich die Liste danach
   * gruppieren lässt ("Sonstiges" statt eines leeren Werts). */
  category: PackingCategory;
  note: string;
  /** Wann abgehakt („Erledigt am 10. März“) — setzt das Backend, null solange offen. */
  packed_at?: string | null;
  /** Travel TC5: „Muss ich noch kaufen“ – Grundlage für „Auf Einkaufsliste“. */
  to_buy?: boolean;
  created_at?: string;
  updated_at?: string;
}
export interface TripTask {
  id: number;
  trip: number;
  title: string;
  due_date: string | null;
  /** „HH:MM[:SS]“, nur zusammen mit due_date. */
  due_time?: string | null;
  status: 'OPEN' | 'DONE';
  note: string;
  /** Wer sich kümmert — nur der Ersteller oder ein Teilnehmer dieser Reise (Backend prüft). */
  assignee?: number | null;
  assignee_name?: string;
  created_at?: string;
  updated_at?: string;
}
/** Art eines Programmpunkts – bestimmt Symbol und Farbe im Tagesablauf. */
export type TripEventKind = 'TRANSPORT' | 'STAY' | 'ACTIVITY' | 'FOOD' | 'OTHER';
/** Ein Punkt im Tagesablauf (Zugfahrt, Check-in, Führung) – selbst eingetragen, keine Buchungs-APIs. */
export interface TripEvent {
  id: number;
  trip: number;
  title: string;
  kind: TripEventKind;
  /** ISO-Zeitpunkt mit Zeitzone */
  starts_at: string;
  ends_at: string | null;
  location: string;
  /** z. B. Buchungsnummer, Gleis, Sitzplatz */
  note: string;
  /** Ortszeitzone (Reisen V2 Stufe 2); leer bei älteren Einträgen – die bleiben in Gerätezeit. */
  timezone?: string;
  /** Ortszeit in `timezone` (nur lesen); null ohne Zone. */
  local?: { start_date: string; start_time: string | null; end_date: string | null; end_time: string | null } | null;
  /** Schreiben als Ortszeit „YYYY-MM-DDTHH:MM“ (mit `timezone`) – das Backend rechnet den Zeitpunkt. */
  starts_local?: string;
  ends_local?: string | null;
  /** Planung (docs/travel/TRAVEL_PLANNING_SYSTEM.md): nur der Tag zählt, kein Ende */
  untimed?: boolean;
  /** Reihenfolge der Einträge ohne Uhrzeit innerhalb eines Tages */
  position?: number;
  address?: string;
  reservation?: EventReservation | '';
  cost_amount?: string | null;
  cost_currency?: CurrencyCode | '';
  /** Aus einer Reiseidee übernommen (Entdecken) – nur ja/nein, die Idee bleibt privat */
  from_idea?: boolean;
  created_at?: string;
  updated_at?: string;
}
export type EventReservation = 'NEEDED' | 'RESERVED';

/** Suche nach möglichen Dubletten einer Buchung (`ReisenApi.bookingDuplicates`). */
export interface BookingDuplicateQuery {
  trip: number;
  kind: BookingKind;
  start_date: string;
  flight_number?: string;
  title?: string;
  exclude?: number;
}

export type BookingKind = 'STAY' | 'FLIGHT' | 'TRAIN' | 'CAR_RENTAL' | 'BUS' | 'FERRY' | 'TRANSFER' | 'ACTIVITY' | 'OTHER';
/** Art einer Unterkunft (docs/travel/TRAVEL_ACCOMMODATION_SYSTEM.md); leer = nicht angegeben. */
export type StayType = 'HOTEL' | 'APARTMENT' | 'HOSTEL' | 'RYOKAN' | 'PRIVATE' | 'OTHER';
export type BookingStatus = 'PLANNED' | 'BOOKED' | 'CONFIRMED' | 'CANCELLED';
/** Eine Buchung der Reise (Reisen V2 Stufe 2, backend reisen.TripBooking). Ortszeit + Zone; `starts_at`/`ends_at`
 * rechnet das Backend. Die Buchungsnummer kommt nur gekürzt (`reference_hint`), ganz über `bookingReference()`. */
export interface TripBooking {
  id: number;
  trip: number;
  kind: BookingKind;
  title: string;
  status: BookingStatus;
  provider: string;
  start_date: string;
  start_time: string | null;
  start_tz: string;
  end_date: string | null;
  end_time: string | null;
  end_tz: string;
  starts_at: string;
  ends_at: string | null;
  from_place: string;
  to_place: string;
  address: string;
  /** nur schreiben */
  reference?: string;
  reference_hint: string;
  has_reference: boolean;
  free_cancellation_until: string | null;
  cost_amount: string | null;
  cost_currency: CurrencyCode | '';
  /** Stornokosten (07.12.2026): zählen bei Status „Storniert“ als offene Kosten, Währung wie die Kosten. */
  cancellation_fee?: string | null;
  note: string;
  visibility: 'TRIP' | 'PRIVATE';
  /** Ich habe sie eingetragen (nur ich sehe die ganze Nummer, nur ich ändere Nummer und Sichtbarkeit). */
  mine: boolean;
  created_at?: string;
  updated_at?: string;
  // Flugangaben (Reisen V2 Stufe 3), nur bei Art Flug genutzt
  airline?: string;
  flight_number?: string;
  terminal?: string;
  gate?: string;
  cabin?: 'ECONOMY' | 'PREMIUM_ECONOMY' | 'BUSINESS' | 'FIRST' | '';
  seat?: string;
  checkin_opens_at?: string | null;
  checkin_closes_at?: string | null;
  /** Ortszeit des Abflugs „YYYY-MM-DDTHH:MM“ (lesen und schreiben) */
  checkin_opens_local?: string | null;
  checkin_closes_local?: string | null;
  trip_title?: string;
  /** Nur in `flights()`: eigene Bordkarten, die zu diesem Flug passen */
  boarding_passes?: number[];
  /** Unterkunft: Art (nur bei STAY); Kontakt bei jeder Buchung (Planung 05.12.2026) */
  stay_type?: StayType | '';
  contact_phone?: string;
  contact_email?: string;
  /** Aus einer Reiseidee übernommen (Entdecken) */
  from_idea?: boolean;
  // Flight Management (05.12.2026, docs/travel/TRAVEL_FLIGHT_SYSTEM.md) – nur bei Art Flug
  flight_leg?: 'OUTBOUND' | 'RETURN' | '';
  /** Freitext, z. B. „1 × 23 kg, Handgepäck 8 kg“ */
  baggage?: string;
  /** Woher die Check-in-Frist stammt; leer ohne Frist */
  checkin_source?: 'AIRLINE' | 'OWN' | '';
  /** nur schreiben: eingecheckt ja/nein – den Zeitpunkt setzt das Backend */
  checked_in?: boolean;
  checked_in_at?: string | null;
  /** Doppelte Ortszeit (Zeitumstellung): true = das zweite Vorkommen */
  start_fold?: boolean;
  end_fold?: boolean;
  /** Dauer aus den Zeitpunkten (nur mit Abflug- und Ankunftszeit) */
  duration_minutes?: number | null;
}

export type DocumentCategory = 'BOOKING' | 'FLIGHT' | 'HOTEL' | 'TRANSPORT' | 'RESERVATION' | 'INSURANCE' | 'ID' | 'VISA' | 'HEALTH' | 'OTHER';
/** Reisedokument (Reisen V2 Stufe 4, backend reisen.TravelDocument): gehört einer Person, optional zu einer Reise; Datei
 * optional (Ausweis/Visum verschlüsselt). „Für Mitreisende“ nur bei Reise-Dokumenten ohne Ausweisbezug. */
export interface TravelDocument {
  id: number;
  trip: number | null;
  /** Zugehörige Buchung (Planung 05.12.2026), optional */
  booking?: number | null;
  trip_title?: string;
  category: DocumentCategory;
  custom_category: string;
  title: string;
  valid_until: string | null;
  /** Erinnerung so viele Tage vor `valid_until` (1–365, nur mit Datum; docs/travel/TRAVEL_DOCUMENT_MANAGEMENT.md) */
  remind_days_before?: number | null;
  issuing_country: string;
  note: string;
  visibility: 'PRIVATE' | 'TRIP';
  has_file: boolean;
  file_name: string;
  content_type: string;
  size: number;
  encrypted: boolean;
  mine: boolean;
  created_at?: string;
}
/** Eintrag einer Vorlage: Packliste mit Kategorie/Menge, Vorbereitung mit Fälligkeit relativ zum Reisebeginn. */
export interface ChecklistTemplateItem {
  title: string;
  category?: PackingCategory;
  quantity?: number;
  /** nur Vorbereitung: fällig so viele Tage vor Reisebeginn (0 = am Starttag) */
  days_before?: number;
}
/** Eigene Vorlage für Packliste oder Reisevorbereitung (Reisen V2 Stufe 4). Reisen bekommen beim Anwenden Kopien –
 * spätere Änderungen an der Vorlage ändern keine Reise (docs/travel/TRAVEL_CHECKLIST_TEMPLATES.md). */
export interface ChecklistTemplate {
  id: number;
  kind: 'PACKING' | 'TASKS';
  title: string;
  items: ChecklistTemplateItem[];
  created_at?: string;
}

export type IdeaKind = 'DESTINATION' | 'SIGHT' | 'STAY' | 'LINK' | 'NOTE';
export type IdeaCategory = 'NATURE' | 'CITY' | 'CULTURE' | 'RELAX' | 'FOOD' | 'ADVENTURE' | 'OTHER';
/** Wohin eine Idee übernommen wurde (Herkunft, docs/travel/TRAVEL_DISCOVERY_SYSTEM.md) */
export interface IdeaAdoption {
  type: 'event' | 'stay' | 'draft' | 'trip';
  id: number;
  trip: number;
  trip_title: string;
  title?: string;
  /** nur bei Dubletten: aus dieser Idee übernommen (sonst gleicher Name) */
  from_idea?: boolean;
}
export interface IdeaAdoptRequest {
  target: 'event' | 'stay' | 'draft';
  trip?: number;
  /** Tag „YYYY-MM-DD“ (Programmpunkt) */
  date?: string;
  /** „HH:MM“; leer = ohne feste Uhrzeit */
  time?: string | null;
  /** trotz Hinweis auf eine Dublette übernehmen */
  force?: boolean;
}
export interface IdeaAdoptResult {
  idea: TripIdea;
  created: IdeaAdoption;
}
/** Reiseidee in „Entdecken“ (Reisen V2 Stufe 5): privat, ohne Datum; Foto immer ein eigenes, Link nie abgerufen. */
export interface TripIdea {
  id: number;
  kind: IdeaKind;
  title: string;
  place: string;
  country: string;
  category: IdeaCategory;
  custom_category: string;
  url: string;
  note: string;
  season: string;
  has_image: boolean;
  /** In diese Reise übernommen bzw. an diesem Entwurf gemerkt */
  trip: number | null;
  trip_title?: string;
  /** `trip` ist ein Entwurf ohne Zeitraum (E5) */
  trip_is_draft?: boolean;
  remove_image?: boolean;
  /** E9: im aktiven Haushalt zeigen (nur lesen); das Foto nur zusätzlich mit `share_image` */
  shared_household?: boolean;
  share_image?: boolean;
  /** false = von einem Haushaltsmitglied geteilt; dann ohne Reise und nur lesbar */
  mine?: boolean;
  owner_name?: string;
  /** Persönlich (nie geteilt): Favorit */
  favorite?: boolean;
  /** Freie Tags, höchstens 8 zu je 30 Zeichen */
  tags?: string[];
  /** Programmpunkte und Unterkünfte, die aus dieser Idee übernommen wurden (nur eigene Ideen, nur sichtbare Reisen) */
  adoptions?: IdeaAdoption[];
  created_at?: string;
}

/** Reise-Entwurf ohne Zeitraum (Reisen V2 E5, backend reisen/draft_views.py): nur Eckdaten, gehört nur mir. Mit
 * „Zeitraum festlegen“ (`planDraft`) wird daraus eine Reise mit derselben ID. */
export interface TripDraft {
  id: number;
  title: string;
  destination: string;
  departure: string;
  notes: string;
  travel_type: Trip['travel_type'];
  transport_type: Trip['transport_type'];
  budget_amount: string | null;
  currency: CurrencyCode;
  idea_count: number;
  created_at?: string;
  updated_at?: string;
}

/** Flughafen aus der lokalen Liste (backend reisen/airports.py, airportsdata). */
export interface Airport {
  iata: string;
  name: string;
  city: string;
  country: string;
  tz: string;
}
/** Eine Reiseausgabe: Originalbetrag in Originalwährung = die tatsächliche Zahlung. Die Umrechnungen rechnet das
 * Backend beim Speichern (Schnappschuss) — leer, wenn damals kein Kurs verfügbar war. */
export interface TripExpense {
  id: number;
  trip: number;
  title: string;
  amount: string;
  currency: CurrencyCode;
  date: string;
  category: BudgetCategory;
  note?: string;
  /** Wert in der Reisewährung (fließt in „Ausgegeben“); null = ohne Umrechnung. */
  amount_trip?: string | null;
  rate_to_trip?: string | null;
  home_currency?: string;
  amount_home?: string | null;
  rate_to_home?: string | null;
  rate_date?: string | null;
  /** Wer schuldet wem (15.11.2026): wer bezahlt hat (Nutzer-ID) – null bei älteren Ausgaben ohne Angabe. */
  paid_by?: number | null;
  paid_by_name?: string;
  /** Für wen: Nutzer-IDs; leer = alle Mitreisenden. */
  shared_with?: number[];
  /** Reisebudget (05.12.2026): aus dieser Buchung bzw. diesem Programmpunkt übernommen – je Quelle höchstens eine
   * Ausgabe. `booking` ist null, wenn es die „Nur ich“-Buchung einer anderen Person ist. */
  booking?: number | null;
  event?: number | null;
  /** Budget & Finanzen (07.12.2026, docs/travel/TRAVEL_BUDGET_SYSTEM.md): Ausgabe oder Erstattung (zählt negativ). */
  kind?: ExpenseKind;
  /** Erstattung zu dieser Ausgabe (dann deren Währung und Kategorie). */
  refund_of?: number | null;
  /** Summe der Erstattungen zu dieser Ausgabe in ihrer Währung; null bei Erstattungen. */
  refunded?: string | null;
  /** Kursquelle des Werts in Reisewährung (docs/travel/TRAVEL_CURRENCY_RULES.md) und Kursdatum. */
  trip_rate_source?: RateSource;
  trip_rate_date?: string | null;
  /** Nur schreiben: eigener Kurs „1 Ausgabenwährung = x Reisewährung“; null nimmt ihn zurück. */
  manual_rate?: string | null;
  created_at?: string;
  updated_at?: string;
}
export type ExpenseKind = 'EXPENSE' | 'REFUND';
export type RateSource = '' | 'SAME' | 'ECB' | 'MANUAL';
/** Ausgleichszahlung „als beglichen markiert“ – nur ein Vermerk, Lumiknot bewegt nie Geld. */
export interface TripSettlement {
  id: number;
  trip?: number;
  from_user: number;
  from_name: string;
  to_user: number;
  to_name: string;
  amount: string;
  created_at: string;
  updated_at?: string;
}
/** Wer schuldet wem – Antwort von GET /reisen/trips/<id>/balances/ (backend reisen/split.py). */
export interface TripBalances {
  currency: string;
  people: { user: number; name: string; paid: string; share: string; balance: string }[];
  transfers: { from_user: number; from_name: string; to_user: number; to_name: string; amount: string }[];
  settlements: TripSettlement[];
  /** Ausgaben ohne Zahler oder ohne Kurs in die Reisewährung – zählen nicht mit */
  unassigned: number;
}
export type BudgetCategory = 'FLUEGE' | 'TRANSPORT' | 'UNTERKUNFT' | 'ESSEN' | 'AKTIVITAETEN' | 'VERSICHERUNG' | 'SHOPPING' | 'SONSTIGES' | 'RESERVE';
/** Geplanter Betrag je Kategorie; die Ausgaben tragen dieselbe Kategorie (geplant vs. ausgegeben). */
export interface TripBudgetCategory {
  id: number;
  trip: number;
  category: BudgetCategory;
  planned_amount: string;
  created_at?: string;
  updated_at?: string;
}
@Injectable({ providedIn: 'root' })
export class ReisenApi {
  private http = inject(HttpClient);
  private base = `${API_BASE_URL}/reisen`;

  /** Optional nur bevorstehende/vergangene/abgesagte Reisen (backend TripViewSet ?scope=). */
  trips(scope?: 'upcoming' | 'past' | 'cancelled') {
    return this.http.get<Trip[]>(`${this.base}/trips/`, scope ? { params: { scope } } : {});
  }
  /** `idempotencyKey` beim Anlegen: dieselbe Absendung zweimal ergibt nur eine Reise (shared/utils/idempotency.ts). */
  saveTrip(data: Partial<Omit<Trip, 'id'>>, id?: number, idempotencyKey?: string) {
    return id
      ? this.http.patch<Trip>(`${this.base}/trips/${id}/`, data)
      : this.http.post<Trip>(`${this.base}/trips/`, data, idempotencyKey ? { headers: { [IDEMPOTENCY_HEADER]: idempotencyKey } } : {});
  }
  removeTrip(id: number) {
    return this.http.delete<void>(`${this.base}/trips/${id}/`);
  }
  /** Neue Reise nach Vorlage (reisen/views.py › duplicate): gleiche Dauer ab `start_date`, nur Planungsinhalte. */
  duplicateTrip(id: number, options: TripDuplicateOptions) {
    return this.http.post<Trip>(`${this.base}/trips/${id}/duplicate/`, options);
  }
  /** Ins Archiv bzw. zurück – nur abgeschlossene oder abgesagte Reisen. */
  archiveTrip(id: number, archived: boolean) {
    return this.http.post<Trip>(`${this.base}/trips/${id}/${archived ? 'archive' : 'unarchive'}/`, {});
  }
  /** „Meine Notiz“ – nur die eigene, nur für mich (reisen/views.py › my_note). Leer speichern löscht sie. */
  myNote(tripId: number) {
    return this.http.get<TripPrivateNote>(`${this.base}/trips/${tripId}/my-note/`);
  }
  saveMyNote(tripId: number, text: string) {
    return this.http.put<TripPrivateNote>(`${this.base}/trips/${tripId}/my-note/`, { text });
  }
  /** Eigene Erinnerungen einer Reise (Travel R5) – nur die eigenen. */
  tripReminders(tripId: number) {
    return this.http.get<TripReminder[]>(`${this.base}/trip-reminders/`, { params: { trip: tripId } });
  }
  saveTripReminder(data: Partial<TripReminderDraft>, id?: number) {
    return id
      ? this.http.patch<TripReminder>(`${this.base}/trip-reminders/${id}/`, data)
      : this.http.post<TripReminder>(`${this.base}/trip-reminders/`, data);
  }
  deleteTripReminder(id: number) {
    return this.http.delete<void>(`${this.base}/trip-reminders/${id}/`);
  }
  tripCover(id: number) {
    return this.http.get(`${this.base}/trips/${id}/cover/`, { responseType: 'blob' });
  }
  saveTripCover(id: number, image: File) {
    const form = new FormData();
    form.append('image', image);
    return this.http.post<Trip>(`${this.base}/trips/${id}/cover/`, form);
  }
  removeTripCover(id: number) {
    return this.http.delete<Trip>(`${this.base}/trips/${id}/cover/`);
  }
  /** Entwürfe ohne Zeitraum (E5) – nur die eigenen */
  drafts() {
    return this.http.get<TripDraft[]>(`${this.base}/drafts/`);
  }
  saveDraft(data: Partial<Omit<TripDraft, 'id' | 'idea_count'>>, id?: number) {
    return id ? this.http.patch<TripDraft>(`${this.base}/drafts/${id}/`, data) : this.http.post<TripDraft>(`${this.base}/drafts/`, data);
  }
  removeDraft(id: number) {
    return this.http.delete<void>(`${this.base}/drafts/${id}/`);
  }
  /** „Zeitraum festlegen“: aus dem Entwurf wird eine Reise (gleiche ID) */
  planDraft(id: number, data: { start_date: string; end_date: string; timezone?: string }) {
    return this.http.post<Trip>(`${this.base}/drafts/${id}/plan/`, data);
  }
  /** Reisen desselben Nutzers, deren Zeitraum sich mit dem übergebenen überschneidet (siehe
   * reisen/views.py TripViewSet.overlaps) — rein informativ, blockiert das Speichern nicht. */
  checkTripOverlaps(startDate: string, endDate: string, excludeId?: number) {
    let params = new HttpParams().set('start_date', startDate).set('end_date', endDate);
    if (excludeId) params = params.set('exclude', excludeId);
    return this.http.get<Trip[]>(`${this.base}/trips/overlaps/`, { params });
  }

  packingItems(tripId: number) {
    return this.http.get<PackingItem[]>(`${this.base}/packing-items/`, {
      params: new HttpParams().set('trip', tripId),
    });
  }
  savePackingItem(data: Partial<Omit<PackingItem, 'id'>>, id?: number) {
    return id
      ? this.http.patch<PackingItem>(`${this.base}/packing-items/${id}/`, data)
      : this.http.post<PackingItem>(`${this.base}/packing-items/`, data);
  }
  removePackingItem(id: number) {
    return this.http.delete<void>(`${this.base}/packing-items/${id}/`);
  }

  tasks(tripId: number) {
    return this.http.get<TripTask[]>(`${this.base}/tasks/`, {
      params: new HttpParams().set('trip', tripId),
    });
  }
  saveTask(data: Partial<Omit<TripTask, 'id'>>, id?: number, idempotencyKey?: string) {
    return id
      ? this.http.patch<TripTask>(`${this.base}/tasks/${id}/`, data)
      : this.http.post<TripTask>(`${this.base}/tasks/`, data, once(idempotencyKey));
  }
  removeTask(id: number) {
    return this.http.delete<void>(`${this.base}/tasks/${id}/`);
  }

  events(tripId: number) {
    return this.http.get<TripEvent[]>(`${this.base}/events/`, {
      params: new HttpParams().set('trip', tripId),
    });
  }
  saveEvent(data: Partial<Omit<TripEvent, 'id'>>, id?: number) {
    return id
      ? this.http.patch<TripEvent>(`${this.base}/events/${id}/`, data)
      : this.http.post<TripEvent>(`${this.base}/events/`, data);
  }
  removeEvent(id: number) {
    return this.http.delete<void>(`${this.base}/events/${id}/`);
  }

  bookings(tripId: number) {
    return this.http.get<TripBooking[]>(`${this.base}/bookings/`, { params: new HttpParams().set('trip', tripId) });
  }
  saveBooking(data: Partial<Omit<TripBooking, 'id'>>, id?: number, idempotencyKey?: string) {
    return id
      ? this.http.patch<TripBooking>(`${this.base}/bookings/${id}/`, data)
      : this.http.post<TripBooking>(`${this.base}/bookings/`, data, idempotencyKey ? { headers: { [IDEMPOTENCY_HEADER]: idempotencyKey } } : {});
  }
  /** Mögliche Dubletten vor dem Speichern (backend TripBookingViewSet.duplicates) — rein informativ, wie
   * `checkTripOverlaps`: gleiche Reise, Art und erster Tag; bei Flügen dieselbe Flugnummer, sonst derselbe Titel. */
  bookingDuplicates(query: BookingDuplicateQuery) {
    let params = new HttpParams().set('trip', query.trip).set('kind', query.kind).set('start_date', query.start_date);
    if (query.flight_number) params = params.set('flight_number', query.flight_number);
    if (query.title) params = params.set('title', query.title);
    if (query.exclude) params = params.set('exclude', query.exclude);
    return this.http.get<TripBooking[]>(`${this.base}/bookings/duplicates/`, { params });
  }
  removeBooking(id: number) {
    return this.http.delete<void>(`${this.base}/bookings/${id}/`);
  }
  /** Ganze Buchungsnummer – nur für die Person, die sie eingetragen hat (sonst 404). */
  bookingReference(id: number) {
    return this.http.get<{ reference: string }>(`${this.base}/bookings/${id}/reference/`);
  }
  /** Meine Flüge über alle Reisen (Stufe 3): kommend oder Archiv. */
  flights(archive = false) {
    return this.http.get<TripBooking[]>(`${this.base}/flights/`, archive ? { params: { archive: '1' } } : {});
  }
  airport(code: string) {
    return this.http.get<Airport>(`${this.base}/airports/`, { params: { code } });
  }
  airports(q: string) {
    return this.http.get<Airport[]>(`${this.base}/airports/`, { params: { q } });
  }
  // ---------- Entdecken (Stufe 5) ----------
  ideas() {
    return this.http.get<TripIdea[]>(`${this.base}/ideas/`);
  }
  idea(id: number) {
    return this.http.get<TripIdea>(`${this.base}/ideas/${id}/`);
  }
  saveIdea(data: Partial<TripIdea>, image: File | null, id?: number, idempotencyKey?: string) {
    let body: FormData | Partial<TripIdea> = data;
    if (image) {
      const form = new FormData();
      for (const [key, value] of Object.entries(data)) if (value !== undefined && value !== null) form.append(key, String(value));
      form.append('image', image);
      body = form;
    }
    return id ? this.http.patch<TripIdea>(`${this.base}/ideas/${id}/`, body) : this.http.post<TripIdea>(`${this.base}/ideas/`, body, once(idempotencyKey));
  }
  removeIdea(id: number) {
    return this.http.delete<void>(`${this.base}/ideas/${id}/`);
  }
  /** E9: geteilte Idee als eigene übernehmen (ohne Foto, ohne Reise) */
  copyIdea(id: number) {
    return this.http.post<TripIdea>(`${this.base}/ideas/${id}/copy/`, {});
  }
  ideaImage(id: number) {
    return this.http.get(`${this.base}/ideas/${id}/image/`, { responseType: 'blob' });
  }
  /** Kontrollierte Übernahme mit Herkunft; 409 + `existing`, wenn es dort schon steht (dann `force`) */
  adoptIdea(id: number, body: IdeaAdoptRequest) {
    return this.http.post<IdeaAdoptResult>(`${this.base}/ideas/${id}/adopt/`, body);
  }

  // ---------- Dokumente und Vorlagen (Stufe 4) ----------
  /** Mit Reise: deren Dokumente (eigene + für Mitreisende); ohne: alle eigenen. */
  documents(tripId?: number) {
    return this.http.get<TravelDocument[]>(`${this.base}/documents/`, tripId ? { params: { trip: tripId } } : {});
  }
  /** `remove_file`: vorhandene Datei löschen, Angaben behalten (nur ohne neue Datei). */
  saveDocument(data: Partial<TravelDocument> & { remove_file?: boolean }, file: File | null, id?: number, idempotencyKey?: string) {
    let body: FormData | typeof data = data;
    if (file) {
      const form = new FormData();
      for (const [key, value] of Object.entries(data)) {
        if (value !== undefined && value !== null) form.append(key, String(value));
      }
      form.append('file', file);
      body = form;
    }
    return id ? this.http.patch<TravelDocument>(`${this.base}/documents/${id}/`, body) : this.http.post<TravelDocument>(`${this.base}/documents/`, body, once(idempotencyKey));
  }
  removeDocument(id: number) {
    return this.http.delete<void>(`${this.base}/documents/${id}/`);
  }
  documentFile(id: number) {
    return this.http.get(`${this.base}/documents/${id}/file/`, { responseType: 'blob' });
  }
  documentUsage() {
    return this.http.get<{ used: number; quota: number }>(`${this.base}/documents/usage/`);
  }
  templates(kind?: ChecklistTemplate['kind']) {
    return this.http.get<ChecklistTemplate[]>(`${this.base}/checklist-templates/`, kind ? { params: { kind } } : {});
  }
  saveTemplate(data: Partial<ChecklistTemplate> & { from_trip?: number }, id?: number) {
    return id ? this.http.patch<ChecklistTemplate>(`${this.base}/checklist-templates/${id}/`, data) : this.http.post<ChecklistTemplate>(`${this.base}/checklist-templates/`, data);
  }
  removeTemplate(id: number) {
    return this.http.delete<void>(`${this.base}/checklist-templates/${id}/`);
  }
  /** Unabhängige Kopie „… (Kopie)“ (backend ChecklistTemplateViewSet.duplicate). */
  duplicateTemplate(id: number) {
    return this.http.post<ChecklistTemplate>(`${this.base}/checklist-templates/${id}/duplicate/`, {});
  }

  /** E4: bisherige Unterkunft der Reise in eine Buchung umwandeln (alte Felder werden geleert). */
  convertAccommodation(tripId: number) {
    return this.http.post<TripBooking>(`${this.base}/trips/${tripId}/unterkunft-umwandeln/`, {});
  }

  expenses(tripId: number) {
    return this.http.get<TripExpense[]>(`${this.base}/expenses/`, {
      params: new HttpParams().set('trip', tripId),
    });
  }
  /** `idempotencyKey` beim Anlegen: dieselbe Absendung zweimal ergibt nur eine Ausgabe (shared/utils/idempotency.ts). */
  saveExpense(data: Partial<Omit<TripExpense, 'id'>>, id?: number, idempotencyKey?: string) {
    return id
      ? this.http.patch<TripExpense>(`${this.base}/expenses/${id}/`, data)
      : this.http.post<TripExpense>(`${this.base}/expenses/`, data, idempotencyKey ? { headers: { [IDEMPOTENCY_HEADER]: idempotencyKey } } : {});
  }
  removeExpense(id: number) {
    return this.http.delete<void>(`${this.base}/expenses/${id}/`);
  }

  balances(tripId: number) {
    return this.http.get<TripBalances>(`${this.base}/trips/${tripId}/balances/`);
  }
  settle(data: { trip: number; from_user: number; to_user: number; amount: string }) {
    return this.http.post<TripSettlement>(`${this.base}/settlements/`, data);
  }
  removeSettlement(id: number) {
    return this.http.delete<void>(`${this.base}/settlements/${id}/`);
  }

  budgetCategories(tripId: number) {
    return this.http.get<TripBudgetCategory[]>(`${this.base}/budget-categories/`, {
      params: new HttpParams().set('trip', tripId),
    });
  }
  saveBudgetCategory(data: Partial<Omit<TripBudgetCategory, 'id'>>, id?: number) {
    return id
      ? this.http.patch<TripBudgetCategory>(`${this.base}/budget-categories/${id}/`, data)
      : this.http.post<TripBudgetCategory>(`${this.base}/budget-categories/`, data);
  }
  removeBudgetCategory(id: number) {
    return this.http.delete<void>(`${this.base}/budget-categories/${id}/`);
  }

  /** Alle Häkchen der Packliste dieser Reise zurücknehmen (nur mit Schreibrecht). */
  resetPacking(tripId: number) {
    return this.http.post<{ reset: number }>(`${this.base}/packing-items/zuruecksetzen/`, {}, {
      params: new HttpParams().set('trip', tripId),
    });
  }
  /** Eigene Kontakte (core/contact_views.py) als Auswahl zum Hinzufügen eines Teilnehmers — kein Endpunkt, der
   * beliebige E-Mails gegen bestehende Konten prüft (siehe reisen/serializers.py). */
  contacts() {
    return this.http
      .get<{ contacts: { id: number; name: string }[] }>(`${API_BASE_URL}/contacts/`)
      .pipe(map((r) => r.contacts.map((c) => ({ id: c.id, name: c.name }))));
  }
  // ---------- Bordkarten (Schritt 1, docs/BORDKARTE_KONZEPT.md) – nur die eigenen ----------
  /** Echte Bordkarten werden für das Gate offline auf dem Gerät gemerkt (die Demo nicht). */
  readonly cachesOffline = true;
  boardingPasses(tripId: number) {
    return this.http.get<BoardingPass[]>(`${API_BASE_URL}/reisen/boarding-passes/`, { params: new HttpParams().set('trip', tripId) });
  }
  /** Wallet-Datei (.pkpass), PDF oder Screenshot: der Server liest den Code (und bei Wallet-Dateien die Angaben). */
  uploadBoardingPass(tripId: number, file: File) {
    const body = new FormData();
    body.append('trip', String(tripId));
    body.append('file', file);
    return this.http.post<BoardingPass>(`${API_BASE_URL}/reisen/boarding-passes/`, body);
  }
  /** Code aus einem Screenshot (im Browser gelesen). */
  addBoardingPassCode(tripId: number, format: BarcodeFormat, message: string) {
    return this.http.post<BoardingPass>(`${API_BASE_URL}/reisen/boarding-passes/`, { trip: tripId, format, message });
  }
  /** Alle eigenen Bordkarten (Seite „Flüge & Bordkarten“). */
  allBoardingPasses() {
    return this.http.get<BoardingPass[]>(`${API_BASE_URL}/reisen/boarding-passes/`);
  }
  deleteBoardingPass(id: number) {
    return this.http.delete<void>(`${API_BASE_URL}/reisen/boarding-passes/${id}/`);
  }
  /** Original-Import Schritt 1–7: prüfen und lesen – der Server speichert dabei nichts. */
  previewBoardingPass(tripId: number, file: File) {
    const body = new FormData();
    body.append('trip', String(tripId));
    body.append('file', file);
    return this.http.post<ImportPreview>(`${API_BASE_URL}/reisen/boarding-passes/preview/`, body);
  }
  /** Original-Import Schritt 8–10: bestätigt – die Datei kommt erneut mit und wird unverändert gespeichert. */
  importBoardingPass(tripId: number, file: File, segments: ImportSegmentChoice[]) {
    const body = new FormData();
    body.append('trip', String(tripId));
    body.append('file', file);
    body.append('segments', JSON.stringify(segments));
    return this.http.post<BoardingPass[]>(`${API_BASE_URL}/reisen/boarding-passes/import/`, body);
  }
  /** Flug bestätigen oder lösen (null). */
  assignBoardingPass(id: number, booking: number | null) {
    return this.http.patch<BoardingPass>(`${API_BASE_URL}/reisen/boarding-passes/${id}/`, { booking });
  }
  /** Original-Datei (nur die eigene Person) als Blob – nie im Cache. */
  boardingPassOriginal(id: number) {
    return this.http.get(`${API_BASE_URL}/reisen/boarding-passes/${id}/original/`, { responseType: 'blob' });
  }
  participants(tripId: number) {
    return this.http.get<TripParticipant[]>(`${this.base}/participants/`, {
      params: new HttpParams().set('trip', tripId),
    });
  }
  /** Einladung statt direktem Hinzufügen: Teilnehmer wird die Person erst, wenn sie annimmt (core/invitations.py). */
  inviteParticipant(tripId: number, contactId: number, role: 'VIEWER' | 'EDITOR') {
    return this.http.post<unknown>(`${API_BASE_URL}/invitations/`, { contact_id: contactId, scope_type: 'TRIP', scope_id: tripId, role });
  }
  updateParticipantRole(id: number, role: TripParticipant['role']) {
    return this.http.patch<TripParticipant>(`${this.base}/participants/${id}/`, { role });
  }
  removeParticipant(id: number) {
    return this.http.delete<void>(`${this.base}/participants/${id}/`);
  }
}
