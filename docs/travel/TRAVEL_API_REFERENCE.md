# Lumiknot Travel — API-Referenz

Stand 04.12.2026 · REST unter `/api/v1/reisen/` (plus Brücken in `/api/v1/connections/reisen/…`). Datenmodell:
`docs/travel/TRAVEL_DATA_MODEL.md`. Angular-Typen und Aufrufe: `frontend/src/app/features/travel/data/travel-api.service.ts`
(`ReisenApi`, Demo: `DemoReisenApi`).

---

## 1. Grundregeln

| Thema | Vertrag |
|---|---|
| Anmeldung | JWT/Session wie die übrige App; ohne Anmeldung `401` |
| Rechte | fremde oder unsichtbare Objekte `404` (nie `403`, damit nichts verraten wird); sichtbar, aber nur lesbar `403` |
| Caching | jede Antwort `Cache-Control: no-store` |
| Formate | JSON; Datum `JJJJ-MM-TT`; Zeitpunkt ISO 8601 mit Zone (UTC); Ortszeit als `…_local` `JJJJ-MM-TTTHH:MM` + IANA-Zone; Geld als String mit zwei Nachkommastellen; Währung ISO 4217 |
| Nur lesbar | `id`, `created_at`, `updated_at`, berechnete Felder (z. B. `starts_at`, `amount_trip`, `reference_hint`) – mitgeschickte Werte werden ignoriert |
| Schreib-Limit | `reisen_write` je Person (`429` mit `Retry-After`); Lesen ist nie begrenzt |
| Idempotenz | Header `Idempotency-Key` beim Anlegen (Reise, Packstück, Aufgabe, Programmpunkt, Buchung, Ausgabe): Wiederholung liefert dieselbe Antwort mit `Idempotent-Replay: true`; derselbe Schlüssel mit anderem Inhalt `422`; gleichzeitig `409` |
| Kompatibilität | Felder kommen nur hinzu; ohne die Parameter aus § 2 antwortet jeder Endpunkt wie vor dem 04.12.2026 |

### 1.1 Fehlerantworten

| Status | Form | Beispiel |
|---|---|---|
| `400` Validierung | `{"<feld>": ["Meldung"]}` oder `{"<feld>": "Meldung"}`; feldübergreifend `{"detail": "…"}` | `{"end_date": ["Das Ende darf nicht vor dem Beginn liegen."]}` |
| `400` Abfrage | `{"limit"|"offset"|"ordering"|"<filter>": "Meldung mit erlaubten Werten"}` | `{"ordering": "Unbekannte Sortierung. Erlaubt: start_date, …"}` |
| `401` / `403` / `404` | `{"detail": "…"}` | – |
| `409` / `422` | `{"detail": "…"}` | Idempotenz (§ 1) |
| `429` | `{"detail": "…"}` + `Retry-After` | – |
| `500` | `{"detail": "Ein interner Fehler ist aufgetreten."}` – nie Stacktraces (`core/exception_handlers.py`) | – |

Meldungen sind deutsch und für Menschen geschrieben; die Oberfläche zeigt sie am Feld.

## 2. Listen: Pagination, Sortierung, Filter (seit 04.12.2026)

**Pagination (optional):** `?limit=<1–200>&offset=<ab 0>`. Mit `limit` lautet die Antwort
`{"count": n, "next": url|null, "previous": url|null, "results": [...]}`, ohne `limit` wie bisher eine einfache Liste.
Ungültige Werte ergeben `400`. Gilt für Reisen, alle Reiseinhalte, Dokumente, Vorlagen und Ideen.

**Sortierung:** `?ordering=feld,-feld` (Minus = absteigend), nur erlaubte Felder, sonst `400`. Die ID kommt als
letzter Schlüssel dazu (stabile Seiten). Ohne Parameter gilt die gewohnte Reihenfolge des Modells.

| Liste | Sortierfelder | Filter (alle optional, ungültig → `400`) |
|---|---|---|
| `trips/` | `start_date`, `end_date`, `title`, `created_at`, `updated_at`, `id` | `scope=upcoming|past|cancelled` (bestehend, Unbekanntes wird ignoriert), `status=PLANNED|CONFIRMED|DONE|CANCELLED`, `year=JJJJ` (Reise berührt das Jahr), `archived=true|false` (seit 05.12.2026) |
| `packing-items/` | `title`, `category`, `is_packed`, `created_at`, `updated_at`, `id` | `trip`, `is_packed=true|false`, `category` |
| `tasks/` | `due_date`, `title`, `status`, `created_at`, `updated_at`, `id` | `trip`, `status=OPEN|DONE` |
| `events/` | `starts_at`, `title`, `created_at`, `updated_at`, `id` | `trip`, `kind` |
| `bookings/` | `starts_at`, `kind`, `status`, `created_at`, `updated_at`, `id` | `trip`, `kind`, `status` |
| `expenses/` | `date`, `amount`, `category`, `created_at`, `updated_at`, `id` | `trip`, `category`, `date_from`, `date_to` (Ende ≥ Beginn) |
| `budget-categories/` | `category`, `planned_amount`, `created_at`, `updated_at`, `id` | `trip` |
| `settlements/` | `created_at`, `amount`, `id` | `trip` |
| `documents/` | `valid_until`, `title`, `category`, `created_at`, `updated_at`, `id` | `trip` (eigene + für Mitreisende geteilte), `category` |
| `checklist-templates/` | `kind`, `title`, `created_at`, `updated_at`, `id` | `kind` (bestehend, Unbekanntes wird ignoriert) |
| `ideas/` | `title`, `category`, `created_at`, `updated_at`, `id` | `category`, `kind`, `from=me|household`, seit 05.12.2026 `favorite=true`, `tag=`, `search=` (Unbekanntes wird ignoriert) |

`?trip=<id>` mit unbekannter, fremder oder ungültiger ID ergibt eine leere Liste (nie `500`). Filter wirken nur auf
Listen, nie auf das Lesen eines einzelnen Eintrags.

## 3. Endpunkte

### 3.1 Reisen

| Methode | Pfad | Zweck |
|---|---|---|
| `GET`, `POST` | `trips/` | Reisen mit Zeitraum (sichtbar: eigene + mitreisend); anlegen macht die Person zur Teilnehmerin `OWNER`; höchstens 1000 je Konto; Antwort seit 05.12.2026 mit `tasks_next_due` (früheste Fälligkeit offener Aufgaben, `TRAVEL_OVERVIEW.md` § 6) |
| `GET`, `PUT`, `PATCH`, `DELETE` | `trips/<id>/` | Lesen alle Beteiligten; ändern/löschen Ersteller oder `OWNER` |
| – | Felder `lifecycle`, `lifecycle_manual`, `allowed_statuses` | nur lesbar; Statuswechsel nach `docs/travel/TRAVEL_STATUS_TRANSITIONS.md`, Fehler `400 {"status": [...]}` (seit 04.12.2026, D39) |
| – | Felder `places`, `archived`, `archived_at`, `has_cover` (seit 05.12.2026) | `places`: weitere Orte, höchstens 12 × 160 Zeichen, getrimmt, ohne Doppelte; `archived_at` nur lesbar; `has_cover` nur lesbar (`docs/travel/TRAVEL_MY_TRIPS.md`) |
| `POST` | `trips/<id>/duplicate/` | neue Reise nach Vorlage: `{start_date, title?, packing, tasks, events, budget}` (Schalter Standard `true`); gleiche Dauer, Startdatum nicht vor heute; kopiert nur Planungsinhalte, nie Buchungen, Ausgaben, Ausgleiche, Dokumente, Bordkarten, Teilnehmende, Verbindungen, Titelbild. Recht wie Bearbeiten; die Kopie gehört der aufrufenden Person. `201` mit der neuen Reise |
| `POST` | `trips/<id>/archive/`, `trips/<id>/unarchive/` | ins Archiv bzw. zurück; Archiv nur für Lebenszyklus `completed`/`cancelled` (sonst `400 {"detail"}`). Recht wie Bearbeiten |
| `GET`, `POST`, `DELETE` | `trips/<id>/cover/` | eigenes Titelbild: `GET` liefert die Datei (alle Beteiligten, `nosniff`, `no-store`), `POST` multipart `image` (JPG/PNG/WebP, Kontingent 250 MB der Person, der die Reise gehört), `DELETE` entfernt. Schreiben wie Bearbeiten |
| `GET`, `PUT` | `trips/<id>/my-note/` | „Meine Notiz“ (seit 05.12.2026): nur die eigene, für jede beteiligte Rolle inkl. Ansehen. `GET` → `{text, updated_at}` (leer: `""`, `null`); `PUT {text}` (Text, getrimmt, ≤ 5000, sonst `400 {"text"}`), leer löscht. Fremde Reise `404`. Nie in der Reise-Antwort (`docs/travel/TRAVEL_TRIP_DETAIL.md` § 4) |
| `GET` | `trips/<id>/summary/` | Zahlen der Übersicht (Aufgaben, Packliste, Budget) |
| `GET` | `trips/<id>/balances/` | wer schuldet wem |
| `POST` | `trips/<id>/unterkunft-umwandeln/` | Freitext-Unterkunft → Buchung (atomar) |
| `GET` | `trips/overlaps/?start_date&end_date&exclude` | Reisen im selben Zeitraum (Hinweis, blockiert nichts) |
| `GET`, `POST` | `drafts/` | eigene Entwürfe ohne Datum (höchstens 100) |
| `GET`, `PATCH`, `DELETE` | `drafts/<id>/` | – |
| `POST` | `drafts/<id>/plan/` | Zeitraum festlegen → Reise mit derselben ID |
| `GET`, `PATCH`, `DELETE` | `participants/<id>/`, `GET participants/?trip=` | Teilnahmen; anlegen nur über Einladungen (`core`) |

### 3.2 Inhalte einer Reise

Alle mit `?trip=`, Schreiben für Ersteller und `OWNER`/`EDITOR`; Obergrenzen je Reise (`MAX_ITEMS_PER_TRIP`).

| Pfad | Methoden | Besonderheiten |
|---|---|---|
| `packing-items/` | CRUD | `POST packing-items/zuruecksetzen/?trip=` nimmt alle Häkchen zurück |
| `tasks/` | CRUD | `assignee` muss mitreisen |
| `events/` | CRUD | Ortszeit `starts_local`/`ends_local` + `timezone`; seit 05.12.2026 `untimed` (nur der Tag, 12:00 Ortszeit, kein Ende; `local.start_time` dann `null`), `position` (Reihenfolge ohne Uhrzeit, per `PATCH`), `address`, `reservation` (`NEEDED`/`RESERVED`/leer), `cost_amount` + `cost_currency` (≥ 0, Währung Pflicht), `note` bis 500 – `TRAVEL_PLANNING_SYSTEM.md`; `from_idea` (nur lesen, aus Entdecken übernommen) |
| `bookings/` | CRUD | „Nur ich“ (`visibility=PRIVATE`) sieht nur, wer sie eingetragen hat; `GET bookings/<id>/reference/` ganze Buchungsnummer nur für diese Person; `GET bookings/duplicates/` (§ 3.4). Seit 05.12.2026: Arten `BUS`, `FERRY` (Pflicht wie Zug); `stay_type` (`HOTEL`/`APARTMENT`/`HOSTEL`/`RYOKAN`/`PRIVATE`/`OTHER`, nur bei `STAY`, sonst geleert), `contact_phone`, `contact_email` (geprüft) – `TRAVEL_ACCOMMODATION_SYSTEM.md`, `TRAVEL_TRANSPORT_SYSTEM.md`; `from_idea` (nur lesen). Flight Management (05.12.2026, `TRAVEL_FLIGHT_SYSTEM.md`): `flight_leg` (`OUTBOUND`/`RETURN`/leer), `baggage` (≤ 80), `checkin_source` (`AIRLINE`/`OWN`, ohne Frist leer, mit Frist ohne Angabe `OWN`), `checked_in` (schreiben) → `checked_in_at` (Server), `start_fold`/`end_fold`, `duration_minutes` (nur lesen); Ortszeit in einer Zeitumstellungslücke → `400`, doppelte Ortszeit ohne `*_fold` → `400 {"start_time", "start_fold": ["required"]}` (`TRAVEL_FLIGHT_TIMEZONE_RULES.md`); Ankunft vor Abflug oder Check-in-Schluss nach Abflug → `400` |
| `expenses/` | CRUD | Betrag > 0; Kurs-Schnappschuss rechnet das Backend (Umrechnungsfelder seit 05.12.2026 wirklich nur lesbar); seit 05.12.2026 `booking`/`event` (Herkunft, je Quelle eine Ausgabe, selbe Reise, sichtbar, nicht storniert; „Nur ich“-Buchung anderer → `null`) – `TRAVEL_BUDGET.md` § 3; seit 08.12.2026 `kind` (`EXPENSE`/`REFUND`), `refund_of`, `refunded` (nur lesen), `trip_rate_source`/`trip_rate_date` (nur lesen), `manual_rate` (nur schreiben, `null` = zurück zur EZB) – `TRAVEL_BUDGET_SYSTEM.md` § 4, `TRAVEL_CURRENCY_RULES.md` § 4 |
| `budget-categories/` | CRUD | eine je Kategorie und Reise |
| `settlements/` | `GET`, `POST`, `DELETE` | Ausgleich vermerken/zurücknehmen |

### 3.3 Eigene Daten

| Pfad | Methoden | Besonderheiten |
|---|---|---|
| `documents/` | `GET`, `POST` (multipart), `GET/PATCH/DELETE <id>/` | `GET <id>/file/` Download (geprüft), `GET usage/` Kontingent; Feld `booking` (seit 05.12.2026): Buchung derselben Reise, die die Person sieht, sonst `400 {"booking"}`; Arten `TRANSPORT`, `RESERVATION`, Feld `remind_days_before` (1–365, nur mit `valid_until`), `remove_file` löscht nur die Datei (`TRAVEL_DOCUMENT_MANAGEMENT.md`) |
| `checklist-templates/` | `GET`, `POST`, `GET/PATCH/DELETE <id>/` | aus Liste speichern über `from_trip`; `POST <id>/duplicate/` Kopie (seit 05.12.2026); Einträge der Vorbereitung mit `days_before` 0–365, `kind` nicht änderbar (`TRAVEL_CHECKLIST_TEMPLATES.md`) |
| `ideas/` | `GET`, `POST` (JSON oder multipart), `GET/PATCH/DELETE <id>/` | `POST <id>/copy/` geteilte Idee übernehmen, `GET <id>/image/` Foto; seit 05.12.2026 Felder `favorite`, `tags`, `adoptions` (nur lesen), Kategorien `FOOD`/`ADVENTURE`, strenge Link-Prüfung, `POST <id>/adopt/` `{target: event|stay|draft, trip, date, time, force}` → `201 {idea, created}` oder `409 {existing}` – `TRAVEL_DISCOVERY_SYSTEM.md` |
| `boarding-passes/` | `GET`, `POST`, `DELETE <id>/` | Code nur für die eigene Person; `booking` nur bei genau einem passenden Flug, sonst `null` und beim Hinzufügen `ambiguous: true` ohne `suggestion` (seit 05.12.2026, `TRAVEL_FLIGHT_SYSTEM.md` § 5); bestätigte Zuordnung gilt vor der automatischen |
| `boarding-passes/preview/`, `boarding-passes/import/` | `POST` multipart | Original-Import: Vorschau speichert nichts, Import speichert das Original unverändert und verschlüsselt (`TRAVEL_BOARDING_PASS_IMPORT.md` § 9) |
| `boarding-passes/<id>/`, `boarding-passes/<id>/original/` | `PATCH {booking}`, `GET` | Flug bestätigen/lösen; Original nur für die eigene Person (`no-store`, `nosniff`, CSP `sandbox`) |
| `flights/` | `GET` (`?archive=1`) | Flugbuchungen über alle sichtbaren Reisen; `boarding_passes` eindeutig zugeordnet gegen alle sichtbaren Flüge der Reise |
| `airports/` | `GET ?q=` | Flughafen → Name und Zeitzone (lokal) |

### 3.4 Dublettenprüfung für Buchungen

`GET bookings/duplicates/?trip=<id>&kind=<KIND>&start_date=JJJJ-MM-TT[&flight_number=…][&title=…][&exclude=<id>]`

- Pflicht: `trip`, `kind`, `start_date` – sonst `400` mit genau diesen Feldern.
- Treffer: gleiche Reise, Art und erster Tag, nicht storniert; bei `FLIGHT` mit Flugnummer dieselbe Nummer
  (Leerzeichen, Groß-/Kleinschreibung und führende Nullen egal – „LH 0716“ = „LH716“, seit 05.12.2026), sonst mit `title` derselbe Titel oder Anbieter; ohne beides alle
  Buchungen dieser Art am Tag.
- Nur Buchungen, die die Person sehen darf (keine „Nur ich“-Buchungen anderer, keine fremden Reisen); höchstens 10.
- Antwort: Liste im Format von `bookings/`. Rein informativ – das Speichern entscheidet die Person.

### 3.5 Brücken zu anderen Bereichen (`/api/v1/connections/reisen/…`)

| Pfad | Zweck |
|---|---|
| `<trip_id>/erinnerungen/` | Erinnerungen aus Haushalt/Organisation im Reisezeitraum |
| `<trip_id>/sparziel/` | verknüpfte Sparbücher |
| `<trip_id>/finanzen/` | Status „in Finanzen übernommen“ je Ausgabe (E11) |
| `ausgaben/<expense_id>/finanzen/` | Ausgabe in Finanzen übernehmen / verknüpfen / rückgängig (E11) |

Push-Einstellungen (Reiseerinnerungen) liegen in `core` unter `/api/v1/push/` (D36).

## 4. Prüfung

| Vertrag | Tests |
|---|---|
| Rechte und Isolation aller Detail-Routen | `core/test_permission_matrix.py` |
| Pagination, Sortierung, Filter, Dubletten, Idempotenz, Zeitstempel, DB-Regeln | `reisen/test_api_contract.py` |
| Fachregeln je Bereich | `reisen/test_*.py`, `connections/tests/test_trip_*.py` |
| Oberfläche gegen echtes Backend | `frontend/e2e-fullstack/*.spec.ts` |
