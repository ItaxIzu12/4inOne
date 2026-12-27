# Lumiknot Home – Vorräte (Home Phase 06)

> Stand 12.12.2026. Regeln im Detail: Bewegungen [HOME_STOCK_MOVEMENT_RULES.md](HOME_STOCK_MOVEMENT_RULES.md),
> Haltbarkeit [HOME_EXPIRATION_RULES.md](HOME_EXPIRATION_RULES.md), Einheiten [HOME_UNIT_HANDLING.md](HOME_UNIT_HANDLING.md).
> Auftrag und Entscheidungen: [00-auftrag.md](00-auftrag.md).

## 1. Grundsatz

Ein **Produkt** (Stammdaten: Name, Kategorie, Standardeinheit, Beschreibung, Mindestbestand, bevorzugter Lagerort,
Archiv) ist getrennt vom **Bestand**. Der Bestand besteht aus **Chargen** (Menge, Lagerort, Haltbarkeit, Notiz). Die
Gesamtmenge eines Produkts ist immer die Summe seiner offenen Chargen – sie wird nie separat gespeichert und kann
deshalb nicht auseinanderlaufen. Jede Änderung an einer Charge ist eine **Bewegung** innerhalb eines **Vorgangs**
(Zugang, Verbrauch, Entsorgung, Bestandskorrektur, Umlagerung, Rücknahme); Vorgänge werden nie geändert oder gelöscht.

Vorräte gehören dem Haushalt (wie Aufgaben und Einkaufslisten). Lagerorte und Kategorien kommen aus den Stammdaten
(Phase 02); jeder Haushalt bekommt einmalig die Start-Lagerorte **Kühlschrank, Gefrierfach, Vorratsschrank** (Küche)
und **Badezimmer** sowie acht Vorratskategorien (Milchprodukte, Obst & Gemüse, Trockenwaren, Konserven, Getränke,
Tiefkühlkost, Drogerie & Hygiene, Putz- & Waschmittel). Gelöschte Startwerte kommen nicht wieder.

## 2. Datenmodell (`backend/haushalt/models.py`)

| Tabelle | Inhalt | Regeln in der Datenbank |
|---|---|---|
| `PantryProduct` | Haushalt, Name (≤ 80), Kategorie (Stammdaten, `vorrat`), Einheit (`stueck`/`g`/`kg`/`ml`/`l`/`u<id>`), Beschreibung (≤ 500), Mindestbestand (Dezimal, in der Produkteinheit), bevorzugter Lagerort, `archived_at`, `version`, Ersteller, Zeitstempel | Name je Haushalt eindeutig (ohne Groß-/Kleinschreibung, auch im Archiv); Mindestbestand ≥ 0; Kategorie/Lagerort `RESTRICT` |
| `PantryBatch` | Produkt, Lagerort, Menge in Basiseinheit (Dezimal 18,6), erfasste Einheit, Haltbarkeitsart (`mhd`/`verbrauch`/`keine`), Datum, Notiz (≤ 200), `emptied_at` | Menge ≥ 0; „keine“ ⇔ kein Datum; Produkt `PROTECT` |
| `StockOperation` | `uid`, Haushalt, Produkt, Art, `request_id`, Ursprung (`manuell`/`einkauf` + Referenz), Handauswahl, Notiz, `reverses` (1:1), Person und Name, Zeitpunkt | `request_id` je Haushalt eindeutig; Ursprungsreferenz je Haushalt eindeutig (Prompt 08: ein Einkauf wird nie doppelt übernommen) |
| `StockMovement` | Vorgang, Charge, Änderung (±, Basiseinheit), erfasste Menge und Einheit, Lagerortname, Menge danach | Charge `PROTECT` – eine Charge mit Bewegungen bleibt erhalten |

`HouseholdSettings` hat zusätzlich `expiry_warning_days` (Standard 3, 0–30) und `pantry_seeded`.
Migrationen: `haushalt/0017_vorraete_phase06` (Schema), `haushalt/0018_vorraete_bestand` (Startwerte für bestehende
Haushalte; rückwärts ohne Wirkung).

## 3. Rechte

| Wer | Darf |
|---|---|
| Erwachsene im Haushalt | alles: Produkte anlegen, bearbeiten, archivieren, löschen (nur ohne Verlauf), Zugang, Verbrauch, Entsorgung, Korrektur, Umlagerung, Haltbarkeit ändern, jeden Vorgang zurücknehmen |
| Kind-Konten (Entscheidung 12.12.2026) | sehen alles; **Verbrauch und Zugang** erfassen; nur **eigene** Zugänge/Verbräuche zurücknehmen |
| andere Haushalte, Anonyme | nichts (404 bzw. 401) |

Durchgesetzt im Backend (`HouseholdScopedPermission`, für Chargen über `product__household`); das Frontend blendet nur
aus (`can_manage`, `can_reverse`).

## 4. API (`/api/v1/haushalt/…`)

| Methode und Pfad | Zweck |
|---|---|
| `GET vorraete/` (`?archiviert=1`) | Übersicht: Produkte mit Summen, Hinweise (`verbrauch_ueberschritten`, `mhd_ueberschritten`, `bald`, `niedrig`, `leer` als Id-Listen), `warn_days`, `can_manage`, `today` |
| `GET/POST vorraete/produkte/`, `GET/PATCH/DELETE vorraete/produkte/{id}/` | Produkte; PATCH braucht `version` (sonst 400, veraltet 409 mit `current`); DELETE mit Verlauf 409 `in_use` → archivieren |
| `POST vorraete/produkte/{id}/zugang/` | Zugang: `amount`, `unit`, `location_id`, `expiry_kind`, `expiry_date`, `note`, `request_id` |
| `POST vorraete/produkte/{id}/entnehmen/` | Verbrauch/Entsorgung: `kind`, `amount`, `unit`, `batch_id` (leer = Vorschlag), `confirm_use_by`, `note`, `request_id` |
| `GET vorraete/produkte/{id}/verlauf/` | Vorgänge des Produkts (neueste zuerst) |
| `PATCH vorraete/chargen/{id}/` | Haltbarkeit/Notiz (Erwachsene) |
| `POST vorraete/chargen/{id}/korrigieren/` | Korrektur: tatsächliche Menge + `expected` (gelesener Stand) |
| `POST vorraete/chargen/{id}/umlagern/` | Umlagerung (ganz oder teilweise) |
| `GET vorraete/vorgaenge/` (`?produkt=`), `GET …/{id}/`, `POST …/{id}/zuruecknehmen/` | Verlauf (höchstens 200), Rücknahme |

Vorgänge antworten mit `{operation, replayed, product}`: 201 neu, 200 bei wiederholter `request_id`. Fehler: 400 mit
Feld und `code` (`insufficient`, `use_by_passed`, `incompatible_unit`, `same_location`, `unchanged`, `negative`,
`not_reversible`, `batch_gone`), 409 mit `current` bei veraltetem Stand. Schreibende Aufrufe sind gedrosselt wie die
übrigen Haushalts-Schreibzugriffe. Grenzen: 1000 Produkte je Haushalt, 50 offene Chargen je Produkt.

## 5. Oberfläche (Haushalt › Vorräte)

- **Ansichten:** Alle · Läuft ab · Wenig da · Archiv (Archiv nur für Erwachsene), mit Zählern.
- **„Im Blick behalten“:** Hinweise nach Schwere (Verbrauchsdatum überschritten → MHD überschritten → läuft bald ab →
  aufgebraucht → wird knapp), antippen filtert; darunter immer der Hinweis, dass Lumiknot nicht beurteilen kann, ob ein
  Lebensmittel noch gut ist.
- **Suche, Lagerort- und Kategoriefilter**, Liste mit Gesamtmenge, Lagerorten, nächster Haltbarkeit und Abzeichen.
- **Schnell verbrauchen:** bei Stück-Produkten 1 Stück nach Vorschlag mit „Rückgängig“; sonst (und bei überschrittenem
  Verbrauchsdatum) der Dialog.
- **Detail:** Gesamtmenge, Chargen mit Lagerort und Haltbarkeit („als Nächstes“ markiert), je Charge Verbrauchen,
  Umlagern, Menge korrigieren, Haltbarkeit ändern, Entsorgen; Verlauf mit Person, Zeit, „Charge selbst gewählt“ und
  „Zurücknehmen“; „Auf die Einkaufsliste“, wenn knapp oder leer.
- **Hinzufügen** (Seitenkopf bzw. Daumenleiste am Handy): Produkt wählen oder neu anlegen, dann Menge, Einheit,
  Lagerort, Haltbarkeit.
- Demo: `DemoPantryApi` (`data/demo-pantry.ts`) bildet dieselben Regeln im Speicher nach (Sophie, Max).

## 6. Einkauf (vorbereitet, Prompt 08)

`StockOperation.origin_type = einkauf` mit eindeutiger `origin_ref` (z. B. Einkaufs-`uid`) ist angelegt; die
automatische Übernahme gekaufter Artikel kommt erst mit Prompt 08. Heute gibt es nur den umgekehrten Weg: „Auf die
Einkaufsliste“ setzt ein knappes Produkt (Name, ohne Menge) auf die Standardliste.

## 7. Umsetzungsstand und Testmatrix

Fertig: alles aus §§ 1–5. Bewusst nicht gebaut: Push-Mitteilungen oder täglicher Job für Hinweise (Entscheidung
12.12.2026: nur in der App), Übernahme aus Einkäufen (Prompt 08), Barcode/Scan, KI.

| Fall | Test |
|---|---|
| mehrere Chargen, Summe; gleiche Charge wird zusammengeführt | `test_vorraete_phase06.py` |
| g/kg, eigene Einheit, unpassende Einheit, ganze Stück, Einheitenwechsel, ungültige Mengen | `test_vorraete_phase06.py`, `pantry-rules.spec.ts` |
| Vorschlag nach Haltbarkeit über Chargen, Handauswahl, Verbrauchsdatum nie vorgeschlagen, Bestätigung nötig | `test_vorraete_phase06.py`, `pantry-rules.spec.ts`, `haushalt-vorraete-phase06.spec.ts` |
| nie negativ (auch Datenbank-Constraint), leeres Produkt, Entsorgung | `test_vorraete_phase06.py`, `e2e-fullstack/vorraete-phase06.spec.ts` |
| Korrektur mit gelesenem Stand / 409 / unverändert / auf 0; Umlagerung teilweise und zusammengeführt | `test_vorraete_phase06.py`, `haushalt-vorraete-phase06.spec.ts` |
| Rücknahme genau einmal, nie unter null; Vorgänge unveränderlich (405) | `test_vorraete_phase06.py`, `e2e-fullstack/vorraete-phase06.spec.ts` |
| gleiche `request_id` einmal gebucht; `version` 409 | `test_vorraete_phase06.py`, `pantry-rules.spec.ts`, `e2e-fullstack/vorraete-phase06.spec.ts` |
| gleichzeitige Entnahmen (Threads), gleichzeitige gleiche Anfrage | `test_vorraete_phase06.py` (`transaction=True`) |
| fremder Haushalt, Kind-Rechte, anonym | `test_vorraete_phase06.py`, `core/test_permission_matrix.py`, `e2e-fullstack/vorraete-phase06.spec.ts` |
| Stammdaten: benutzter Lagerort/Einheit/Kategorie nicht löschbar, archivierter Lagerort nicht wählbar, Startwerte einmal | `test_vorraete_phase06.py`, `test_stammdaten.py` |
| Hinweise MHD/Verbrauchsdatum/bald/niedrig/leer, Warnfenster | `test_vorraete_phase06.py`, `pantry-rules.spec.ts` |
| Übersicht mit fester Abfragezahl (≤ 9) | `test_vorraete_phase06.py` |
| Datenexport enthält Vorräte | `datenexport/tests.py` |
| Oberfläche: Filter, Schnellverbrauch mit Rückgängig, Detail, Zugang, Korrektur, Umlagerung, axe 390/1280 hell/dunkel | `household.spec.ts`, `haushalt-vorraete-phase06.spec.ts`, `haushalt-reiter.spec.ts`, `dark-mode-a11y.spec.ts` |
