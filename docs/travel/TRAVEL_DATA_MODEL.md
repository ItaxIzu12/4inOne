# Lumiknot Travel — Datenmodell

Stand 04.12.2026 (Migration `reisen/0022`) · verbindlich. Django-App `reisen`, PostgreSQL in Produktion (SQLite nur
für lokale Full-Stack-Tests). API dazu: `docs/travel/TRAVEL_API_REFERENCE.md`; Migrationen: `TRAVEL_MIGRATION_LOG.md`;
Modulgrenzen: `TRAVEL_MODULE_BOUNDARIES.md`.

---

## 1. Logische Entitäten → vorhandene Modelle

Die Architekturnamen sind fachliche Rollen. Es gibt **keine neue Tabelle**: jede Rolle hat ein passendes Modell.

| Logische Entität | Modell (Tabelle) | Begründung |
|---|---|---|
| Trip | `Trip` (`reisen_trip`) | Reise mit Zeitraum oder Entwurf (`status=DRAFT`, ohne Daten) |
| Destination | Felder `Trip.destination`, `Trip.departure`, `Trip.timezone` | ein Ziel je Reise; eigene Tabelle erst bei Rundreisen mit mehreren Etappen (nicht beauftragt) |
| FlightSegment | `TripBooking` mit `kind=FLIGHT` (Flugfelder `airline`, `flight_number`, `terminal`, `gate`, `cabin`, `seat`, `checkin_*`; seit 05.12.2026 `flight_leg`, `baggage`, `checkin_source`, `checked_in_at`, `start_fold`/`end_fold`, Migration `reisen/0027_flight_system`) | Entscheidung A2: eine Buchungstabelle für alle Arten; ein Segment = eine Buchung; Verbindungen/Umstiege abgeleitet, nicht gespeichert (`TRAVEL_FLIGHT_SYSTEM.md` § 3) |
| BoardingPass | `BoardingPass` | Code verschlüsselt, gehört genau einer Person |
| Accommodation | `TripBooking` mit `kind=STAY` (Art `stay_type`, Kontakt, Dokumente über `TravelDocument.booking` – `TRAVEL_ACCOMMODATION_SYSTEM.md`); Kurzangabe `Trip.accommodation` | Freitext bleibt lesbar, Umwandlung in Buchung auf Wunsch (E4) |
| TransportSegment | `TripBooking` mit `kind=TRAIN/BUS/FERRY/CAR_RENTAL/TRANSFER` (Bus und Fähre seit 05.12.2026, `TRAVEL_TRANSPORT_SYSTEM.md`); Kurzangabe `Trip.transport_type` | wie Flug |
| Activity | `TripEvent` (Programmpunkt) und `TripBooking` mit `kind=ACTIVITY` (gebuchte Aktivität) | ungebuchte Punkte im Ablauf vs. Buchung mit Anbieter/Nummer |
| Booking | `TripBooking` | Ortszeit + IANA-Zone, `starts_at`/`ends_at` berechnet (UTC) |
| TravelDocument | `TravelDocument` | Ausweis/Visum verschlüsselt, Kontingent je Person |
| Checklist | implizit je Reise: Packliste (`PackingItem`) und Vorbereitung (`TripTask`) | genau eine Liste jeder Art je Reise – eine eigene Listentabelle hätte nur `trip` und `kind` |
| ChecklistItem | `PackingItem`, `TripTask` | Packstück mit Menge/Kategorie; Aufgabe mit Frist/Zuständigkeit |
| ChecklistTemplate | `ChecklistTemplate` (Einträge als JSON-Liste, höchstens 300) | Vorlage wird kopiert, nie verknüpft |
| DiscoveryItem | `TripIdea` | privat oder im aktuellen Haushalt geteilt (E9) |
| TravelBudget | `Trip.budget_amount` + `Trip.currency`, `TripBudgetCategory`, `TripExpense`, `TripSettlement` | Gesamtbudget, Plan je Kategorie, Ausgaben mit Kurs-Schnappschuss, Ausgleich |
| TravelNote | `Trip.notes` (für alle Mitreisenden), `TripPrivateNote` („Meine Notiz“, privat) | Reisenotiz für alle; private Notiz je Person und Reise seit 05.12.2026 (§ 5, `TRAVEL_TRIP_DETAIL.md` § 4) |

## 2. Gemeinsame Regeln

| Thema | Regel | Wo gesichert |
|---|---|---|
| Stabile IDs | `BigAutoField`, nie wiederverwendet; ein Entwurf wird mit derselben ID zur Reise | Django, `draft_views.plan` |
| Beziehungen | jeder Inhalt hängt an genau einer Reise (`TripScopedModel.trip`, `CASCADE`); Personen-Bezüge `SET_NULL`, damit Inhalte bleiben, wenn jemand geht | `models.py` |
| Datenisolation | Lesen: Ersteller + Teilnehmer; Schreiben: Ersteller + OWNER/EDITOR; „Nur ich“-Buchungen, Bordkarten, private Dokumente nur für die eigene Person | `reisen/access.py`, `permissions.py`, Views; Tests `core/test_permission_matrix.py`, `reisen/test_api_contract.py` |
| Zeitstempel | `created_at` (Anlage) und `updated_at` (letzte Änderung) auf allen änderbaren Modellen; `TripParticipant` hat `added_at` + `updated_at` | seit `0022` vollständig |
| Datum | `DateField` ohne Zeitzone (Reisetage, Fristen, Ausgabedatum) | – |
| Zeitpunkt | `DateTimeField` in UTC; dazu die Ortszeitzone als IANA-Name (`Europe/Berlin`) | Serializer prüfen gegen `zoneinfo.available_timezones()` (`reisen/timezones.py`) |
| Geld | `DecimalField(14, 2)`, Kurse `DecimalField(20, 10)`; Übertragung als String | Constraints ≥ 0, Kurse > 0 |
| Währung | ISO 4217, drei Großbuchstaben; erlaubte Codes aus `core/currencies.py` | API: Auswahlliste; DB: Regex-Constraint (seit `0022`) |
| Pflicht/optional | Pflichtfelder ohne `blank`; optionale Texte `blank=True, default=''` (nie `NULL` für Text), optionale Zahlen/Daten `null=True` | `models.py` |
| Dubletten | Unique-Constraints, wo fachlich eindeutig; sonst Hinweis vor dem Speichern (Reise-Überschneidung, Buchungs-Dublette) und Idempotenz-Schlüssel gegen Doppelabsendung | § 6 |

## 3. Trip

| Feld | Typ | Pflicht | Regel |
|---|---|---|---|
| `owner` | FK User, `CASCADE` | ja | Ersteller; Konto löschen löscht seine Reisen |
| `title` | Text 120 | ja | – |
| `destination`, `departure` | Text 160/120 | Ziel ja (neue Reisen), Abfahrt nein | ältere Reisen ohne Ziel bleiben bearbeitbar |
| `start_date`, `end_date` | Datum | ja, außer Entwurf | DB: `trip_dates_unless_draft` (Entwurf ⇔ beide leer, sonst beide gesetzt und Ende ≥ Beginn); API: neuer Beginn nicht vor heute |
| `status` | `PLANNED`, `CONFIRMED`, `DONE`, `CANCELLED`, `DRAFT` | ja | nur die Entscheidung; „unterwegs“ und „vorbei“ leitet `reisen/lifecycle.py` ab (`TRAVEL_LIFECYCLE_SYSTEM.md`); `DRAFT` nur über `drafts/` |
| `timezone` | IANA-Name oder leer | nein | Standard für neue Buchungen/Programmpunkte |
| `budget_amount`, `currency` | Decimal / ISO | nein / ja | DB: `trip_budget_not_negative`, `trip_currency_iso` |
| `free_cancellation_until` | Datum | nein | API: nicht nach dem ersten Reisetag, neu nicht vor heute |
| `travel_type`, `transport_type`, `climate`, `baggage` | Auswahl / Liste | nein | `baggage` höchstens 3 Werte, geordnet |
| `accommodation`, `accommodation_area`, `transport_note`, `notes` | Text | nein | `notes` bis 5000 Zeichen |
| `places` | Liste Text (JSON) | nein | weitere Orte, höchstens 12 × 160 Zeichen, ohne Doppelte (seit 05.12.2026, Migration `0023`) |
| `archived_at` | Zeitpunkt | nein | Archiv; nur über `archive`/`unarchive`, nur für abgeschlossene/abgesagte Reisen |
| `cover`, `cover_type`, `cover_size` | Datei (privat) | nein | eigenes Titelbild, zählt zum Reisen-Kontingent der Besitzerin; Aufräumen `file_cleanup` |

Manager: `Trip.objects` ohne Entwürfe, `Trip.with_drafts` mit. Index `(owner, start_date)`.

## 4. Inhalte einer Reise (`TripScopedModel`: `trip`, `created_at`, `updated_at`)

| Modell | Pflichtfelder | Wichtige Regeln |
|---|---|---|
| `PackingItem` | `title`, `category` | `quantity` ≥ 0 (positiv-klein), `packed_at` setzt das Backend; Index `(trip, is_packed)` |
| `TripTask` | `title`, `status` | `due_time` nur mit `due_date` (API); `assignee` muss mitreisen (API), `SET_NULL` beim Verlassen |
| `TripEvent` | `title`, `kind`, `starts_at` | DB: `trip_event_end_after_start`, seit `0025` `trip_event_cost_not_negative`, `trip_event_cost_has_currency`, `trip_event_untimed_no_end`; mit Ortszeit braucht es eine Zone (API); `untimed`, `position`, `address`, `reservation`, Kosten (`TRAVEL_PLANNING_SYSTEM.md`) |
| `TripBooking` | `kind`, `start_date`, `starts_at` (berechnet) | DB: `trip_booking_end_after_start`, `trip_booking_cost_not_negative`, `trip_booking_currency_iso`, `trip_booking_cost_has_currency`, `trip_booking_checkin_order`, seit 08.12.2026 `trip_booking_fee_positive_with_currency` (`cancellation_fee` > 0 mit Währung, Migration `0031`); Pflichtangaben je Art (`BOOKING_REQUIRED`); Buchungsnummer verschlüsselt (`crypto.BOARDING`), sichtbar nur gekürzt |
| `TripExpense` | `title`, `amount` > 0 (API), `currency`, `date`, `category` | DB: `trip_expense_not_negative`, `trip_expense_currency_iso`, `trip_expense_home_currency_iso`, `trip_expense_rates_positive`, `trip_expense_converted_not_negative`; Originalbetrag/-währung werden nie überschrieben; seit 05.12.2026 `booking`/`event` optional (`SET_NULL`, Migration `0030`), je Quelle eine Ausgabe (`trip_expense_one_per_booking`, `trip_expense_one_per_event`, `TRAVEL_BUDGET.md`); seit 08.12.2026 `kind` (Ausgabe/Erstattung), `refund_of` (`SET_NULL`), `trip_rate_source`, `trip_rate_date` (Migration `0031`; DB: `trip_expense_refund_of_only_refund`, `trip_expense_refund_without_source`; `TRAVEL_BUDGET_SYSTEM.md`, `TRAVEL_CURRENCY_RULES.md`) |
| `TripSettlement` | `from_user`, `to_user`, `amount` | DB: `trip_settlement_positive`, `trip_settlement_two_people`; nur anlegen/löschen |
| `TripBudgetCategory` | `category`, `planned_amount` | DB: eindeutig je Reise und Kategorie, ≥ 0 |

## 5. Eigene Daten einer Person (`owner`)

| Modell | Regeln |
|---|---|
| `TripPrivateNote` | „Meine Notiz“: `trip`, `user`, `text` (≤ 5000); eindeutig `(trip, user)`; `CASCADE` an Reise und Konto; nur für die Person selbst lesbar, im Datenexport nur die eigenen (seit `0024`) |
| `TripParticipant` | eindeutig `(trip, user)`; entsteht nur über eine angenommene Einladung; `updated_at` seit `0022` |
| `BoardingPass` | Code verschlüsselt; Angaben unveränderlich (nur importieren/löschen, daher kein `updated_at`), nur die Flug-Zuordnung (`booking`, `confirmed_at`) ist änderbar; Segment (`leg/legs`), Version (`version`, `superseded_by`), `corrected_fields`, `code_hash`; `cleanup_expired` löscht kurz nach der Reise |
| `BoardingPassFile` | Original-Bordkarte (PDF/Wallet) unverändert und verschlüsselt im privaten Speicher, `file_hash` (HMAC) für Dubletten und Unversehrtheit; verschwindet mit der letzten Bordkarte (`TRAVEL_BOARDING_PASS_IMPORT.md` § 8) |
| `TravelDocument` | Kategorie (inkl. Transportbuchung, Reservierung), Titel; Datei optional (PDF/Bild), Ausweis/Visum verschlüsselt und immer privat; `trip` optional (`SET_NULL`); `remind_days_before` optional (Migration `0029`); 250 MB und 2000 Dokumente je Person |
| `ChecklistTemplate` | `kind` (Packliste/Vorbereitung, unveränderlich), `title`, `items` (1–300 Einträge: Packliste `title/category/quantity`, Vorbereitung `title/days_before`); höchstens 100 Vorlagen, auch beim Duplizieren |
| `TripIdea` | `kind`, `title`, `category` (seit `0026` auch `FOOD`, `ADVENTURE`); Foto optional; `trip` optional (`SET_NULL`); Teilen im Haushalt ausdrücklich je Idee; höchstens 1000 Ideen; `favorite`, `tags` (höchstens 8 × 30 Zeichen, API) – `TRAVEL_DISCOVERY_SYSTEM.md`. Herkunft übernommener Einträge: `TripEvent.source_idea`, `TripBooking.source_idea` (`SET_NULL`, Migration `0026_discovery`) |

## 6. Dubletten und Idempotenz

| Fall | Sicherung |
|---|---|
| doppelte Teilnahme, doppelte Budgetkategorie | Unique-Constraints |
| Doppelklick/Wiederholung beim Anlegen | `Idempotency-Key` (core/idempotency.py) für Reise, Packstück, Aufgabe, Programmpunkt, Buchung, Ausgabe; die Oberfläche sendet ihn für Reise, Buchung, Ausgabe |
| Reise im selben Zeitraum | `GET trips/overlaps/` → Hinweis „Trotzdem speichern“ |
| dieselbe Buchung noch einmal | `GET bookings/duplicates/` → Hinweis „Buchung schon vorhanden?“ (seit 04.12.2026) |
| Vorschläge/Vorlagen mit vorhandenen Einträgen | Frontend lässt Vorhandenes weg (`trip-suggestions.ts`, `smart-setup.ts`) |
| Reiseausgabe in Finanzen | `connections.TripExpenseBooking` eindeutig je Person/Ausgabe und je Buchung |

Bewusst **kein** Unique-Constraint auf Titel von Packstücken oder Buchungen: zwei gleiche Einträge können gewollt sein
(zwei Zimmer, zwei Ladekabel), und vorhandene Daten enthalten solche Fälle.

## 7. Archivieren und Löschen

Die verbindliche Tabelle steht in `docs/travel/TRAVEL_QUALITY_STANDARDS.md` § 3. Kurz: Reisen werden abgesagt
(`CANCELLED`) oder nach Bestätigung gelöscht (Inhalte mit, `CASCADE`); vergangene Reisen sind das Archiv
(`?scope=past`, `?year=`), erledigte lassen sich zusätzlich ausdrücklich archivieren (`archived_at`, `?archived=`,
`TRAVEL_MY_TRIPS.md`); Ideen, Dokumente und Ideen-Kopien hängen mit `SET_NULL` an Reisen und bleiben; Bordkarten
und Push-Protokolle räumt `cleanup_expired` auf; Konto löschen entfernt alle eigenen Reisedaten.

## 8. Referenzielle Integrität

| Beziehung | `on_delete` | Wirkung |
|---|---|---|
| Inhalt → Reise | `CASCADE` | Reise löschen löscht ihre Inhalte |
| Bordkarte → Reise | `CASCADE` | – |
| Bordkarten-Original → Reise / Bordkarte → Original / Bordkarte → Flug | `CASCADE` / `SET_NULL` / `SET_NULL` | Original ohne Bordkarte wird gelöscht (`file_cleanup`) |
| Dokument, Idee → Reise | `SET_NULL` | Dokument/Idee bleibt der Person |
| Aufgabe → zuständige Person, Ausgabe → Zahler, Buchung → Ersteller | `SET_NULL` | Inhalt bleibt, Bezug fällt weg |
| Teilnahme, Ausgleich → Person | `CASCADE` | Konto löschen beendet Teilnahmen |
| `TripExpenseBooking` (connections) → Ausgabe/Buchung | siehe `connections/models.py` | Zuordnung fällt weg, Buchung in Finanzen bleibt |

## 9. Bewusst nicht umgesetzt

| Punkt | Grund |
|---|---|
| eigene Tabellen `Destination`, `FlightSegment`, `Checklist` | kein fachlicher Bedarf (§ 1); würden Daten doppeln |
| `PackingItem.quantity` ≥ 1 als DB-Regel | die API nimmt bisher 0 an; vorhandene Daten unbekannt – Verhaltensänderung |
| Zeitzonen-Prüfung in der Datenbank | nicht als Constraint ausdrückbar; die API prüft jede Zone |
