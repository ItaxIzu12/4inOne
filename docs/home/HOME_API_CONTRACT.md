# Lumiknot Home – API-Vertrag (Haushalt V2, Phase 02)

> Stand 11.12.2026. Code: `backend/haushalt/stammdaten_api.py`, Routen in `backend/haushalt/urls.py`; Frontend
> `frontend/src/app/features/household/data/masterdata-api.service.ts` (Typen in `masterdata.models.ts` daneben).
> Datenmodell: [HOME_DATA_MODEL.md](HOME_DATA_MODEL.md).

Basis: `/api/v1/haushalt/stammdaten/`. Sitzung mit CSRF wie alle Bereiche. Alles gilt dem **aktiven Haushalt**.

## 1. Rechte

| Wer | Lesen | Schreiben |
| --- | --- | --- |
| nicht angemeldet | 401/403 | 401/403 |
| ohne Haushalt | 403 | 403 |
| erwachsenes Mitglied | ja | ja |
| Kind-Konto | ja (ohne Kategorien `vertrag`/`geraet`) | 403 |
| Mitglied eines anderen Haushalts | 404 für fremde IDs | 404 / 400 |

Schreibzugriffe sind gedrosselt (`HaushaltWriteRateThrottle`, 429).

## 2. Endpunkte

| Methode und Pfad | Zweck |
| --- | --- |
| `GET raeume/` · `POST raeume/` | Räume lesen (beim ersten Zugriff vorbelegt) · anlegen |
| `GET/PATCH/DELETE raeume/{id}/` | lesen · ändern (Name, Symbol, Reihenfolge, archivieren) · löschen |
| `GET lagerorte/` · `POST lagerorte/` · `GET/PATCH/DELETE lagerorte/{id}/` | Lagerorte |
| `GET kategorien/?bereich=vertrag\|geraet\|vorrat\|inventar` · `POST kategorien/` · `GET/PATCH/DELETE kategorien/{id}/` | Kategorien |
| `GET einheiten/` · `POST einheiten/` · `GET/PATCH/DELETE einheiten/{id}/` | eigene Einheiten |
| `GET einstellungen/` · `PATCH einstellungen/` | Einstellungen des Haushalts (kein `{id}`) |

Listen ohne Seitenaufteilung (Obergrenzen siehe § 5), sortiert nach `sort_order`, dann `id`.
`?archiviert=` leer = nur aktive, `1` = nur archivierte, `alle` = beide.

## 3. Felder

Gemeinsam (lesen): `id`, `name`, `sort_order`, `is_archived`, `archived_at`, `created_at`, `updated_at`,
`usage` (`{"tasks", "devices", "contracts", "storage_locations"}`, je nach Art), `in_use`.
Gemeinsam (schreiben): `name`, `sort_order`, `archived` (true/false).

| Art | zusätzlich lesen | zusätzlich schreiben |
| --- | --- | --- |
| Raum | `icon`, `legacy_key` | `icon` |
| Lagerort | `room_id`, `room_name` | `room_id` (eigener Haushalt, nicht archiviert, außer unverändert) |
| Kategorie | `scope` | `scope` (nur beim Anlegen, Pflicht) |
| Einheit | `symbol`, `dimension`, `factor` (Text, z. B. `"500.000"`), `base_symbol` | `symbol`; `dimension`, `factor` nur beim Anlegen (Pflicht) |

Einstellungen: `default_reminder_lead_days` (0/7/14/30), `default_shopping_list_id` (eigene, nicht archivierte
Liste oder `null`), `updated_at`; dazu nur lesend `system_units` (Standardeinheiten mit `key`, `name`, `symbol`,
`dimension`, `factor`) und `reminder_lead_choices`.

## 4. Verweise in der bestehenden Haushalt-API

| Ressource | Lesen | Schreiben |
| --- | --- | --- |
| `aufgaben/` | `room_id`, `room_name`, `room_icon`, `room_archived`, `room` (Spiegel) | `room_id` (Vorrang) oder wie bisher `room`; „alle Räume“ = `room_id: null` + `room: "alle"` |
| `ordner/` Gerät | `room_id`, `room_name`, `room_icon`, `room_archived`, `category_id`, `category_archived`, `room`, `category` | `room_id` oder `room`; `category_id` oder Freitext `category` |
| `ordner/` Vertrag | `category_id`, `category_archived`, `category` | `category_id` oder Freitext `category`; `room_id` wird ignoriert |

Freitext-Kategorien werden der gleichnamigen Kategorie des Bereichs (ohne Groß-/Kleinschreibung) zugeordnet oder
angelegt. Neue Verträge ohne `reminder_lead_days` übernehmen `default_reminder_lead_days`. Einträge ohne Liste
landen in `default_shopping_list` (falls gesetzt und aktiv), sonst wie bisher in der ältesten aktiven Liste.

## 5. Fehler

| Status | Körper | Wann |
| --- | --- | --- |
| 400 | `{"feld": ["Meldung"]}` | ungültige Eingabe, doppelter Name, archivierter oder fremder Verweis, Kategorie eines anderen Bereichs, unveränderliches Feld geändert |
| 400 | `["Maximal 50 Räume je Haushalt."]` | Obergrenze: 50 Räume, 200 Lagerorte, 100 Kategorien je Bereich, 50 eigene Einheiten |
| 403 | `{"detail": "…"}` | Kind-Konto schreibt, kein Haushalt |
| 404 | `{"detail": "…"}` | ID gehört nicht zum Haushalt oder existiert nicht |
| 409 | `{"detail": "„Küche“ wird noch verwendet. …", "code": "in_use", "usage": {"tasks": 2, "devices": 4}}` | Löschen eines verwendeten Eintrags |
| 429 | `{"detail": "…"}` | Drosselung |

Meldungen sind deutsch und für Menschen geschrieben; das Frontend zeigt sie unverändert an
(`masterdata-logic.masterDataError`).

## 6. Beispiel

```http
POST /api/v1/haushalt/stammdaten/einheiten/
{"name": "Packung", "symbol": "Pkg", "dimension": "MASS", "factor": "500"}

201 {"id": 7, "name": "Packung", "symbol": "Pkg", "dimension": "MASS", "factor": "500.000", "base_symbol": "g",
     "sort_order": 0, "is_archived": false, "archived_at": null, "usage": {}, "in_use": false, …}
```

## Home Phase 04 – Aufgaben & Routinen (12.12.2026)

Neue Felder an `aufgaben/`: `recurrence_mode` ('' | kalender | erledigung), `rrule`, `recurrence_start`, `series_date`,
`is_postponed`, `next_dates`, `category_id`/`category_name`/`category_archived` (Bereich `aufgabe`), `archived`
(schreiben) / `is_archived` / `archived_at`, `reminder_offset_minutes`, `last_entry`. Neue Aktionen: `ueberspringen/`,
`verschieben/`, `rueckgaengig/` (409 bei Konflikt), `verlauf/`; Liste mit `?status=archived`. Push-Thema `household`
unter `push/preferences/`. Regeln: [HOME_RECURRENCE_RULES.md](HOME_RECURRENCE_RULES.md).

## Home Phase 05 – Einkaufslisten (12.12.2026)

Neue Felder an `einkauf/eintraege/`: `amount` (Decimal-Text, 3 Nachkommastellen), `unit` (`stueck|g|kg|ml|l|u<id>`),
`client_id` (UUID; gleiche ID auf derselben Liste → 200 mit dem vorhandenen Eintrag). Übersicht `einkauf/`: `recent`,
`frequent`, `due_again`, `stores`, `templates`. Neue Aktionen: `einkauf/listen/{id}/duplizieren/`,
`einkauf/vorlagen/` (CRUD) mit `aus-liste/` und `{id}/anwenden/`, `einkauf/einkaeufe/` (Historie, `?liste=`).
`einkauf/eintraege/abschliessen/` nimmt `lines` (`item_id`, `bought`, optional `amount`/`unit`/`quantity`),
`purchased_on`, `store`, `request_id` und antwortet 201 mit `trip`, bei bekannter `request_id` 200 mit
`"replayed": true`. Regeln: [HOME_SHOPPING_LISTS.md](HOME_SHOPPING_LISTS.md),
[HOME_SHOPPING_WORKFLOW.md](HOME_SHOPPING_WORKFLOW.md).

## Home Phase 06 – Vorräte (12.12.2026)

Neu unter `vorraete/`: Übersicht `vorraete/` (`products`, `hints`, `warn_days`, `can_manage`, `today`,
`?archiviert=1`), `vorraete/produkte/` (CRUD; PATCH mit `version`, 409 mit `current`; DELETE mit Verlauf 409
`in_use`) mit `zugang/`, `entnehmen/`, `verlauf/`; `vorraete/chargen/{id}/` (PATCH Haltbarkeit/Notiz) mit
`korrigieren/` (`expected`) und `umlagern/`; `vorraete/vorgaenge/` (`?produkt=`) mit `zuruecknehmen/`. Vorgänge
antworten 201 `{operation, replayed: false, product}`, bei bekannter `request_id` (UUID) 200 mit `replayed: true`.
Stammdaten: `usage` kennt `products`/`batches`; `stammdaten/einstellungen/` hat `expiry_warning_days` (0–30).
Vollständige Tabelle: [HOME_PANTRY_MANAGEMENT.md](HOME_PANTRY_MANAGEMENT.md) § 4.

## Home Phase 07 – Inventar (13.12.2026)

`ordner/` (Art `geraet`) hat zusätzlich `item_type`, `purchase_price` (privat, sonst `null`), `purchase_currency`,
`retailer`, `condition`, `archived` (schreiben), `is_archived`, `archived_at`, `cover_id` und die Zusammenfassung
`inventory` (`next_maintenance`, `maintenance_count`, `coverage`, `coverage_count`, `document_count`); die Liste
blendet Archiviertes aus, `?archiviert=1` zeigt nur Archiviertes. Anhänge haben `doc_type`, `coverage_id`,
`record_id`, `created_at` und `PATCH`. Neu: `inventar/` (anstehende Wartungen 30 Tage, endende Fristen 60 Tage),
`inventar/fristen/` (`?gegenstand=`, CRUD), `inventar/wartungen/` (`?gegenstand=`, `?anstehend=`; PATCH mit
`version`, 409 mit `current`; DELETE mit Historie 409) mit `erledigt/` (201, bei bekannter `request_id` 200),
`inventar/wartungsnachweise/` (`?gegenstand=`; DELETE = Rücknahme). Fremde Gegenstand-IDs 404, Kind-Konten 403.
Details: [HOME_INVENTORY_MANAGEMENT.md](HOME_INVENTORY_MANAGEMENT.md) § 4, [HOME_MAINTENANCE_MANAGEMENT.md](HOME_MAINTENANCE_MANAGEMENT.md),
[HOME_DOCUMENT_SECURITY.md](HOME_DOCUMENT_SECURITY.md).

## Home Phase 08 – Verbindungen (13.12.2026)

Haushalt: `einkauf/einkaeufe/{id}/vorraete/` (GET Stand je Artikel, POST Übernahme je Zeile mit Ergebnis
`added/already/failed`), `einkauf/einkaeufe/{id}/vorraete/{item}/` (DELETE = Storno), `vorraete/einkaufsvorschlaege/`
(GET Vorschläge/Listen/Automatik, POST eintragen mit Ergebnis `added/on_list/not_low/not_found/failed`),
`vorraete/einkaufsautomatik/` (PUT, nur Erwachsene). Engine: `connections/home/einkaeufe/{id}/finanzen/`,
`…/inventar/{id}/finanzen/` (409 `already_booked`, `transaction_taken`, `possible_duplicate` mit `candidates`),
`…/inventar/{id}/planner/`, `…/wartungen/{id}/planner/` (POST, PATCH `align`, DELETE `?termin_loeschen=1`),
`…/reisen/{id}/vorbereitung/` (GET, POST `templates`, DELETE `?vorlage=`). Fremde IDs 404. Vollständig:
[HOME_CONNECTION_ENGINE.md](HOME_CONNECTION_ENGINE.md) § 5.

## Home Phase 09 – Übersicht (13.12.2026)

Haushalt: `dashboard/` (GET, alle Karten in einer Antwort; je Abschnitt `status: ok|error|hidden`, Kinder ohne
Inventar/Verträge, ohne Haushalt `has_household: false`). `vorraete/einkaufsvorschlaege/` (POST) nimmt ohne `list` die
Standardliste und legt „Wocheneinkauf“ an, wenn es keine gibt. Engine: `connections/home/vorbereitung/` (GET
`{trips: [{trip_id, title, start_date, open, done, next_due, next_title}]}`, höchstens 3, nur sichtbare Reisen).
Felder und Abfragen: [HOME_DASHBOARD_DATA_SOURCES.md](HOME_DASHBOARD_DATA_SOURCES.md).
