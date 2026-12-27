# Lumiknot Home – Connection Engine (Home Phase 08)

> Stand 13.12.2026. Ergänzt [docs/CONNECTION_ENGINE.md](../CONNECTION_ENGINE.md) (Engine V1/V2) um die sechs
> Verbindungen aus Lumiknot Home. Ereignisse: [HOME_CONNECTION_EVENT_CATALOG.md](HOME_CONNECTION_EVENT_CATALOG.md),
> Lebenszyklus: [HOME_CONNECTION_LIFECYCLE.md](HOME_CONNECTION_LIFECYCLE.md), Tests:
> [HOME_INTEGRATION_TESTS.md](HOME_INTEGRATION_TESTS.md).

## 1. Grundsatz

Phase 08 baut **keine zweite Architektur**. Jede Verbindung nutzt, was die Engine schon hat:

| Baustein | Herkunft | Nutzung in Phase 08 |
|---|---|---|
| `Connection` (ohne Fremdschlüssel in Domänen, `registry.ALLOWED_PAIRS`) | Engine V1 | Gerät ↔ Buchung (`FUNDED_BY`), Gerät ↔ Termin (`SCHEDULED_AS`, **neues Paar**), Reise ↔ Haushaltsaufgabe (`AFFECTS`) – automatisch angelegt, im Bereich „Gehört zusammen“ sichtbar |
| Buchungs-Muster `TripExpenseBooking` | Reisen V2 E11 (`connections/trip_finance.py`) | Vorlage für Anschaffung → Finanzen (`AssetPurchaseBooking`) und Einkauf → Finanzen |
| öffentliche Schnittstellen `<bereich>/public.py` | Architektur § 9 | Finanzen (`book_household_expense`, `own_expense_categories`), Organisation (`create_all_day_event`, `move_all_day_event`, `delete_own_event`, …) |
| Domänendienste im Haushalt | Phasen 05–07 | Vorrat nur über `pantry.add_stock`/`pantry.reverse`, Liste über `normalize_quantity`/`guess_section` |
| Signale `connections/signals.py` | Engine V1 | Änderungen/Löschungen nachziehen (§ 4) |

Interne Haushaltsvorgänge (Verbrauch ändert Bestand) laufen **direkt über den Domänendienst**, ohne
Ereignis-Infrastruktur (Test `test_consumption_updates_stock_directly_through_the_domain_service`).

## 2. Die sechs Verbindungen

| # | Verbindung | Auslöser | Ziel | Eigentum | Code |
|---|---|---|---|---|---|
| 1 | Einkauf → Finanzen | freiwillig, nach dem Abschluss (oder beim Abschluss mit Betrag, Phase 05) | eigene Ausgabe (`Transaction`, Herkunft „Einkauf“) | Person, die eingekauft hat | `connections/home_finance.py` (`trip_state`, `book_trip`, `unbook_trip`) |
| 2 | Einkauf → Vorräte | freiwillig, je Artikel | Zugang (`StockOperation`, Herkunft `einkauf`) | Haushalt | `haushalt/shopping_pantry.py` |
| 3 | Niedriger Vorrat → Einkaufsliste | Vorschlag; Automatik nur auf Wunsch | Listeneintrag (`ShoppingItem.source = vorrat/vorrat_auto`) | Haushalt | `haushalt/pantry_shopping.py` |
| 4 | Anschaffung → Finanzen | freiwillig | neue oder vorhandene Ausgabe (Herkunft „Aus dem Inventar“) | Person, die bucht | `connections/home_finance.py` (`asset_state`, `book_asset`, `unbook_asset`) |
| 5 | Wartung → Planner | freiwillig, je Wartungsplan und Person | ganztägiger eigener Termin (`PersonalEvent`) | Person | `connections/maintenance_planner.py`, `organisation/linked_events.py` |
| 6 | Reise → Haushaltsvorbereitung | freiwillig, feste Vorlagen | Haushaltsaufgaben (`Task`) | Haushalt (angelegt von der Person) | `connections/trip_home.py` |

Die Verbindungen 2 und 3 liegen **im Haushalt**, weil Quelle und Ziel derselbe Bereich sind; die Engine kommt nur
ins Spiel, wenn zwei Bereiche beteiligt sind.

## 3. Regeln (gelten für alle sechs)

| Regel | Umsetzung |
|---|---|
| Idempotenz | eindeutige Herkunft: `ShoppingTrip.transaction` (UniqueConstraint), `AssetPurchaseBooking (owner, entry_id)`, `StockOperation (household, origin_type, origin_ref)` + `request_id`, `MaintenanceEventLink (owner, plan_id)`, `TripHomeTask (trip_id, household_id, template)` |
| Atomare Transaktionen | jede Buchung/Übernahme in `transaction.atomic()` mit `select_for_update` auf die Quelle; Übernahmen und Vorlagen je Zeile in einem eigenen Savepoint |
| Fehler und Wiederholung | Fehler der Zieloperation rollt nur diese Zeile zurück; Wartungs-Sync markiert `FAILED`, „Erneut versuchen“ gleicht ohne zweiten Termin an; Automatik-Fehler rollt den Verbrauch **nicht** zurück |
| Trennung je Person | Finanzen und Termine gehören immer der handelnden Person (ADR-001); andere Mitglieder sehen weder Buchung noch Termin (`can_book: false`, eigene Verknüpfung je Person) |
| Zyklen | keine Verbindung löst eine andere aus: Zugang legt nichts auf die Liste, Kauf bucht nichts, Termin im Planner ändert die Wartung nicht (Tests `test_no_cycle_*`) |
| Verlauf | `HomeLinkEvent (owner, kind, source_id, target_id, action, at)` – **ohne Inhalte** (keine Beträge, Namen, Texte) |
| Modul-Eigentum | Domänen importieren sich nur über `public.py`; Engine-Modelle ohne Fremdschlüssel in Domänen (Test `core/test_architecture.py`) |
| Freiwilligkeit | nichts geschieht ohne Klick; einzige Automatik (Verbindung 3) ist standardmäßig aus |
| Kein stilles Löschen | getrennt wird nur die Verbindung; gelöscht (in den Papierkorb) wird nur, was **hier** angelegt wurde und sonst niemandem gehört; Termine nur auf ausdrücklichen Wunsch |
| Erfolg erst nach Antwort | die Oberfläche zeigt „Gebucht“, „Übernommen“, „Im Kalender“ erst nach der Serverantwort |

## 4. Abhängigkeiten über Signale

| Signal | Reaktion |
|---|---|
| `MaintenancePlan` gespeichert (nicht neu) | `maintenance_planner.plan_changed` – Termin nachziehen (je Verknüpfung eigener Savepoint) |
| `FolderEntry` (Gerät) gespeichert | `entry_changed` – archiviert/wiederhergestellt |
| `MaintenancePlan` / Gerät gelöscht | Verknüpfung entfernen, Termin bleibt; `AssetPurchaseBooking` entfernen, Buchung bleibt |
| `PersonalEvent` gelöscht | Verknüpfung „Termin gelöscht“ |
| `Transaction` (hart) gelöscht | `AssetPurchaseBooking` entfernen |
| `Trip` gespeichert | `trip_home.trip_changed` – unberührte offene Aufgaben um die Verschiebung nachziehen |
| `Trip` / `Task` gelöscht | Verknüpfung entfernen, die jeweils andere Seite bleibt |

## 5. API

Engine (`/api/v1/connections/home/`):

| Methode und Pfad | Zweck |
|---|---|
| `GET/POST/DELETE einkaeufe/{id}/finanzen/` | Stand · buchen/verknüpfen (`amount`, `date`, `description`, `category`/`category_name` oder `transaction`) · trennen |
| `GET/POST/DELETE inventar/{id}/finanzen/` | dasselbe für Anschaffungen; zusätzlich `confirm_new` (409 `possible_duplicate` mit `candidates`) |
| `GET inventar/{id}/planner/` | Kalenderstand je Wartungsplan |
| `POST/PATCH/DELETE wartungen/{id}/planner/` | eintragen (idempotent, legt nach Löschung neu an) · `{"action":"align"}` · lösen (`?termin_loeschen=1` löscht den eigenen Termin) |
| `GET/POST/DELETE reisen/{id}/vorbereitung/` | Stand · `{"templates":[{"key","title?","due_date?"}]}` · `?vorlage=` einzeln oder alle offenen archivieren |

Haushalt (`/api/v1/haushalt/`):

| Methode und Pfad | Zweck |
|---|---|
| `GET/POST einkauf/einkaeufe/{id}/vorraete/` | Stand je Artikel · `{"lines":[{item, product \| new_product, amount, unit, location, expiry_kind, expiry_date, request_id}]}` (≤ 100), Ergebnis je Zeile `added/already/failed` |
| `DELETE einkauf/einkaeufe/{id}/vorraete/{item}/` | Übernahme zurücknehmen (Storno über `pantry.reverse`) |
| `GET/POST vorraete/einkaufsvorschlaege/` | Vorschläge, Listen, Automatik · `{"list", "products"}` (≤ 50), Ergebnis je Produkt `added/on_list/not_low/not_found/failed` |
| `PUT vorraete/einkaufsautomatik/` | `{"list": id \| null}` – nur Erwachsene |

Rechte: nicht angemeldet 401/403; fremder Haushalt/fremde Reise/fremder Gegenstand 404; Kind-Konten dürfen in
vorhandene Produkte übernehmen und Vorschläge eintragen, aber keine Produkte anlegen, keine Automatik schalten, keine
Anschaffung buchen und keine Reisevorbereitung anlegen (403/404); Schreibzugriffe gedrosselt (429).

## 6. Oberfläche

| Ort | Baustein |
|---|---|
| Einkauf › Einkaufshistorie › Einkauf | `app-purchase-pantry` („In Vorräte“) und `app-home-finance-link kind="purchase"` („In Finanzen“, nur für die Person, die eingekauft hat) |
| Vorräte (nicht im Archiv) | `app-low-stock-card` („Wird knapp“: Auswahl, Liste, Automatik) |
| Inventar › Gegenstand › Überblick | `app-home-finance-link kind="asset"` („Anschaffung in Finanzen“) |
| Inventar › Gegenstand › Wartung | `app-maintenance-planner` („Im Kalender“ je Plan: eintragen, angleichen, neu eintragen, lösen mit Wahl) |
| Reise › Übersicht | `app-trip-home-prep` („Zuhause vorbereiten“: Vorlagen, Fälligkeit, Entfernen nach Absage) |

Jeder Baustein zeigt Status, verknüpften Datensatz, Zeitpunkt, Fehler und – wo erlaubt – Wiederholen oder Trennen;
ohne Zugriff (403/404) erscheint er gar nicht. Gestaltung: [DESIGN_SYSTEM.md](../DESIGN_SYSTEM.md) „Verbindungen aus
Lumiknot Home“.

## 7. Blocker und bewusste Grenzen

| Thema | Stand |
|---|---|
| Konto bei Buchungen | **Blocker:** private Finanzen haben keine Konten (ADR-001, das Haushaltskonto ist eingefroren). Buchungen tragen Kategorie, Betrag (EUR), Datum, Beschreibung – die Oberfläche sagt das offen. |
| Währung | Ausgaben in Euro; Anschaffungen in Fremdwährung schlagen keinen Betrag vor. |
| Erinnerungen zum Wartungstermin | keine zusätzlichen: der Push aus Phase 07 („Haushalt“) bleibt die eine Erinnerung, der Termin ist ganztägig ohne eigene Erinnerung. |
| KI/OCR | keine (Vorlagen sind fest, Produkt-Vorschlag nur nach gleichem Namen). |
| Demo | Buchungen und Kalendertermine leben nur im Speicher der Demo; Vorratszugänge, Listeneinträge und Aufgaben landen in den Demo-Daten (`demo-home-links-api.ts`). |
