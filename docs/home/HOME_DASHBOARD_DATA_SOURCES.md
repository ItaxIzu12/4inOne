# Lumiknot Home – Datenquellen der Haushaltsübersicht (Home Phase 09)

Stand 13.12.2026. Verhalten und Testmatrix: [HOME_DASHBOARD.md](HOME_DASHBOARD.md).

## 1. Endpunkte

| Endpunkt | Inhalt | Rechte |
|---|---|---|
| `GET /api/v1/haushalt/dashboard/` | alle Karten außer Reisevorbereitung und Unterwegs, eine Anfrage | angemeldet; immer nur der eigene Haushalt (`membership_for(request.user)`) |
| `GET /api/v1/connections/home/vorbereitung/` | Reisevorbereitungen des eigenen Haushalts | angemeldet; nur Reisen, die die Person sehen darf |
| `GET /api/v1/connections/automatisch/haushalt-abwesenheiten/` (bestehend) | Karte „Unterwegs“ | wie bisher |

Reisevorbereitung und Abwesenheiten kommen aus `connections` (Schicht 3), weil `haushalt` die Engine nicht importieren
darf (`core/test_architecture.py`). Das Frontend lädt sie getrennt. Fällt eine davon aus, fehlt nur diese Karte.

Antwort von `dashboard/`:

```text
{ today, generated_at, has_household, is_child,
  tasks, rooms, routines, shopping, pantry, inventory, contracts }   // je { status: ok|error|hidden, … }
```

Ohne Haushalt: `has_household: false` und keine Abschnitte (kein Fehler). Jeder Abschnitt wird für sich berechnet
(`_section`): Eine Ausnahme wird protokolliert (`logger.exception`) und als `status: "error"` gemeldet, die übrigen
Abschnitte bleiben gültig. Inventar und Verträge sind für Kind-Konten `hidden` (wie die Kostenfelder bisher).

## 2. Zeit

„Heute“ ist `timezone.localdate()` (Projekt-Zeitzone Europe/Berlin), dasselbe Datum wie Aufgaben, Vorräte und
Inventar verwenden. `generated_at` ist der Zeitpunkt der Berechnung (UTC, ISO 8601). Das Frontend zeigt ihn nur beim
veralteten Stand („Stand von HH:MM Uhr“).

## 3. Abschnitte

| Abschnitt | Quelle | Regeln | Grenzen | Abfragen |
|---|---|---|---|---|
| `tasks` | `Task` offen (`is_done=False`, nicht pausiert, nicht archiviert), `TaskCompletion` | `due`: fällig ≤ heute, sortiert nach Datum/Uhrzeit; `due_today`, `overdue`, `minutes` aus einem Aggregat; `done_today`: verschiedene Aufgaben mit Erledigung (`kind=DONE`) heute; `progress = {done, done + due_today + overdue}`; `members` aus `services.month_load` | 8 | Aggregat, Liste mit `select_related` und Prefetch für Serie/Verlauf (wie `TaskViewSet`), Zählung, Monatsverteilung |
| `rooms` | offene Aufgaben je Raum | ohne Raum und Alt-Wert „alle“ ausgelassen; `next_in_days` = frühestes künftiges Datum | – | 2 gruppierte Abfragen |
| `routines` | offene Aufgaben mit `recurrence_mode` ≠ '' | fällig in (heute, heute + 14] | 5 (`total` = alle Routinen) | Liste + Zählung |
| `shopping` | `ShoppingList` nicht archiviert, offene Artikel per `Count` | sortiert nach `updated_at` (zuletzt verwendet); `last_used_preview` = 4 jüngste offene Artikel; `default_list_id` = Einstellung, sonst älteste Liste. Lesen legt **keine** Liste an | alle Listen (Karte zeigt 4) | Listen mit Anmerkung, Vorschau, Einstellung |
| `pantry` | aktive `PantryProduct` mit Chargen über `product_data` | Zustände wie im Tab Vorräte; Reihenfolge `verbrauch_ueberschritten → mhd_ueberschritten → leer → bald → niedrig`, dann Ablaufdatum, Name; `on_list` = offener Artikel auf einer nicht archivierten Liste mit diesem Produkt; `can_manage` für Erwachsene | 6 (`counts`, `flagged`, `products` vollständig) | Produkte + Chargen-Prefetch, Einheiten, eine Abfrage für `on_list` |
| `inventory` | `MaintenancePlan`, `AssetCoverage`, `FolderEntry` | Wartungen fällig ≤ heute + 30 (überfällige eingeschlossen), Deckungen mit Ende in [heute, heute + 60]; archivierte und ausgemusterte Gegenstände sowie archivierte Wartungspläne fehlen | je 5 | 3 |
| `contracts` | Verträge (`FolderEntry` Typ Vertrag) | `services.contract_status`: laufend, Kündigungsfrist bald | – | 1 |
| `vorbereitung` (Engine) | `TripHomeTask` des Haushalts | nur sichtbare, nicht abgesagte, noch nicht beendete Reisen; archivierte Aufgaben zählen nicht | 3 | 3, nie je Reise |

Die Gesamtzahl der Abfragen ist fest und hängt nicht von der Anzahl der Aufgaben, Produkte oder Listen ab (Test
`test_query_count_does_not_grow_with_the_data`).

## 4. Schreibende Aktionen

Die Übersicht schreibt nur über vorhandene Endpunkte: Aufgaben (`aufgaben/`, `…/erledigen/`, Rückgängig),
Einkaufsartikel (`einkauf/eintraege/`), Vorrat entnehmen (`vorraete/produkte/{id}/entnehmen/`), knapper Vorrat auf
die Liste (`vorraete/einkaufsvorschlaege/`, ohne `list` die Standardliste), Gegenstände (`ordner/`). Rechte, Idempotenz
und Prüfungen sind dort geregelt. Die Übersicht umgeht nichts davon.

## 5. Demo

`DemoHomeDashboardApi` berechnet dieselben Abschnitte aus den Demo-Diensten (Aufgaben, Einkauf, Vorräte, Inventar)
im Speicher. Jeder Abschnitt fängt eigene Fehler ab. `on_list` wird in der Demo über den Artikelnamen bestimmt (die Demo
kennt keine Produktverknüpfung an Einkaufsartikeln).
