# Lumiknot Home – Datenmodell (Haushalt V2, Phase 02)

> Stand 11.12.2026. Code: `backend/haushalt/models.py` (Abschnitt „Haushalt V2 – Stammdaten“), Mengen in
> `backend/haushalt/units.py`, Migrationen `backend/haushalt/migrations/0012_stammdaten.py` und
> `backend/haushalt/migrations/0013_stammdaten_bestand.py`. Architektur: [HOME_DOMAIN_ARCHITECTURE.md](HOME_DOMAIN_ARCHITECTURE.md).

## 1. Gemeinsame Felder aller Stammdaten (`_MasterData`, abstrakt)

| Feld | Typ | Bedeutung |
| --- | --- | --- |
| `household` | FK `core.Household`, CASCADE | Eigentümer; jede Abfrage filtert danach |
| `name` | Text, max. 60 | Anzeigename; eindeutig je Haushalt ohne Groß-/Kleinschreibung (Kategorien: je Bereich) |
| `sort_order` | Zahl ≥ 0 | Reihenfolge in Listen und Auswahlen; neue Einträge hinten |
| `archived_at` | Zeitpunkt, leer = aktiv | Archivieren statt löschen |
| `created_by` | FK Benutzer, SET_NULL | wer angelegt hat (nur Nachvollziehbarkeit, kein Eigentum) |
| `created_at`, `updated_at` | Zeitpunkte | automatisch |

Index auf `(household, archived_at)` für „aktive Einträge des Haushalts“.

## 2. Tabellen

### `HouseholdRoom` – Raum
- `icon`: eines von `utensils`, `bath`, `sofa`, `bed`, `blocks`, `washer`, `door`, `desk`, `tree`, `household`
  (Standard `household`) — nur Symbole des vorhandenen Icon-Systems.
- `legacy_key`: alter Schlüssel (`kueche`, `bad`, …) bei vorbelegten Räumen, sonst leer; eindeutig je Haushalt, wenn
  gesetzt. Er speist den Textspiegel `Task.room`/`FolderEntry.room`.
- Constraints: `UniqueConstraint(Lower('name'), 'household')`, `UniqueConstraint('household', 'legacy_key')` mit
  Bedingung „nicht leer“.
- Vorbelegung: die neun früheren festen Räume, einmal je Haushalt (`HouseholdSettings.rooms_seeded`).

### `StorageLocation` – Lagerort
- `room`: FK `HouseholdRoom`, RESTRICT, optional (`related_name='storage_locations'`). Ein archivierter Raum kann
  keinem Lagerort neu zugeordnet werden.
- Constraint: Name eindeutig je Haushalt (ohne Groß-/Kleinschreibung).

### `HomeCategory` – Kategorie
- `scope`: `vertrag`, `geraet`, `vorrat`, `inventar`; nach dem Anlegen unveränderlich.
- Constraint: `UniqueConstraint(Lower('name'), 'household', 'scope')`.
- Bewusst getrennt von den Ladenbereichen des Einkaufs (`Section`) und von den Finanzkategorien.

### `HomeUnit` – eigene Einheit
- `symbol` (max. 12), `dimension` (`COUNT`, `MASS`, `VOLUME`), `factor` (Decimal 12,3) = so viele Basiseinheiten
  (Stück, g, ml).
- Constraints: Name und Kürzel je Haushalt eindeutig (ohne Groß-/Kleinschreibung), `CheckConstraint(factor > 0)`.
- `dimension` und `factor` sind nach dem Anlegen fest, damit gespeicherte Mengen ihre Bedeutung behalten. Kürzel
  und Namen der Standardeinheiten sind gesperrt.

### `HouseholdSettings` – Einstellungen (eine Zeile je Haushalt)
- `household`: OneToOne, CASCADE (`related_name='haushalt_settings'`).
- `default_reminder_lead_days`: 0, 7, 14 oder 30 (Standard 14) — Vorgabe für neue Verträge.
- `default_shopping_list`: FK `ShoppingList`, SET_NULL, optional — Ziel für Einträge ohne Liste
  (`services.active_shopping_list`); archivierte Listen sind nicht wählbar.
- `rooms_seeded`, `updated_at`.

## 3. Verweise an bestehenden Tabellen

| Tabelle | Neues Feld | Verhalten | Textspiegel (bleibt) |
| --- | --- | --- | --- |
| `Task` | `room_ref` → `HouseholdRoom`, RESTRICT, optional | `room_id` in der API | `room` (alter Schlüssel, `alle` oder leer) |
| `FolderEntry` (Gerät) | `room_ref` → `HouseholdRoom`, RESTRICT, optional | `room_id`; Verträge haben keinen Raum | `room` |
| `FolderEntry` | `category_ref` → `HomeCategory`, RESTRICT, optional | `category_id`; Bereich muss zur Art passen | `category` (Name) |

RESTRICT verhindert das Löschen eines verwendeten Eintrags in der Datenbank, lässt aber das Löschen des ganzen
Haushalts zu (Django löscht dann Verweise und Stammdaten in einem Zug).

## 4. Mengen und Einheiten

Genutzt von Einkauf (Phase 05) und Vorräten (Phase 06, [HOME_UNIT_HANDLING.md](HOME_UNIT_HANDLING.md)); die Regeln stehen in
`backend/haushalt/units.py`:

- **Standardeinheiten** (im Code, nicht in der Datenbank): Stück (`COUNT`, Basis), Gramm (`MASS`, Basis),
  Kilogramm (1000 g), Milliliter (`VOLUME`, Basis), Liter (1000 ml).
- **Mengen sind `Decimal`**, nie Gleitkomma: größer als 0, höchstens 1 000 000, höchstens drei Nachkommastellen.
  Bei `COUNT` muss die Menge in Basiseinheiten eine ganze Zahl sein (keine 1,5 Stück).
- **Umrechnung** nur innerhalb derselben Größe (`convert`); Gewicht in Volumen umzurechnen ist ein Fehler
  (`QuantityError`), weil die Dichte unbekannt ist.
- **Faktor eigener Einheiten:** 0,001 bis 1 000 000, höchstens drei Nachkommastellen.
- Geldbeträge bleiben wie bisher `Decimal` mit zwei Nachkommastellen an Verträgen (unverändert).

## 5. Migrationen und Bestandsdaten

- `0012_stammdaten` (Schema): legt die fünf Tabellen und die drei Verweisfelder an. Rein additiv, alle neuen
  Felder optional — keine Sperre bestehender Zeilen, kein Datenverlust.
- `0013_stammdaten_bestand` (Daten, umkehrbar), je Haushalt:
  1. die neun Räume anlegen und `HouseholdSettings` mit `rooms_seeded = True`;
  2. `Task.room` und `FolderEntry.room` (Geräte) über den alten Schlüssel auf `room_ref` abbilden; `alle` und leer
     bleiben ohne Verweis;
  3. aus jedem `FolderEntry.category`-Text (je Art, ohne Groß-/Kleinschreibung) eine Kategorie anlegen und
     `category_ref` setzen.
  Textspalten bleiben unverändert. Rückwärts: Verweise leeren, Stammdaten löschen.
- Neue Haushalte bekommen die Räume beim ersten Zugriff (`stammdaten.ensure_rooms`).
- Getestet: Migrationstest in `backend/haushalt/test_stammdaten.py` (Bestand 0011 → 0013).

## Home Phase 04 – Aufgaben & Routinen (12.12.2026)

`Task`: `recurrence_mode`, `rrule`, `recurrence_start`, `series_date`, `category_ref` (FK `HomeCategory`, RESTRICT),
`archived_at`, `reminder_offset_minutes`, `reminder_set_by`; Check-Constraints „Regel nur bei Kalender“ und „höchstens
ein Intervall“; Index für offene Aufgaben. `TaskCompletion`: `kind` (erledigt/uebersprungen), `occurrence_date`,
`resulting_due_date` und `previous_*` (Vorher-Stand für Rückgängig). `HomeCategory.Scope.TASK = 'aufgabe'`,
`HouseholdSettings.task_categories_seeded`. `core.UserPreference.push_household`. Migrationen `haushalt 0014/0015`,
`core 0028`, alle additiv; 0015 setzt bestehende Routinen auf „Nach Kalender“ mit Start = bisherige Fälligkeit und legt
in jedem bestehenden Haushalt die Startkategorien für Aufgaben an. Neue Haushalte bekommen sie beim Anlegen
(`haushalt/signals.py`), nie beim Lesen: sonst schreiben beim ersten Besuch mehrere parallele Anfragen.

## Home Phase 05 – Einkaufslisten (12.12.2026)

`ShoppingItem`: `amount` (Decimal 12,3), `unit`, `client_id` (eindeutig je Liste, wenn gesetzt). `ShoppingTrip`: `uid`
(eindeutig), `request_id` (eindeutig je Haushalt, wenn gesetzt), `shopping_list` (SET_NULL) + `list_name`,
`purchased_on`, `store`; Index (Haushalt, Datum). Neu `ShoppingTripItem` (Momentaufnahme je gekauftem Artikel mit
`uid`, `planned_quantity`, `source_item_id`), `ShoppingTemplate` + `ShoppingTemplateItem`. Migration `haushalt 0016`,
additiv; füllt für bestehende Einkäufe `uid`, `purchased_on` und die Momentaufnahme aus `item_names`. Details:
[HOME_SHOPPING_LISTS.md](HOME_SHOPPING_LISTS.md) § 3.

## Home Phase 06 – Vorräte (12.12.2026)

Neu `PantryProduct` (Stammdaten eines Vorratsprodukts, Name je Haushalt eindeutig, `version`), `PantryBatch` (Menge in
Basiseinheit Decimal 18,6 ≥ 0, Haltbarkeitsart + Datum konsistent per Check-Constraint), `StockOperation` (Vorgang;
`request_id` und `origin_type`+`origin_ref` je Haushalt eindeutig, `reverses` 1:1) und `StockMovement` (Bewegung je
Charge, Charge PROTECT). `HouseholdSettings`: `pantry_seeded`, `expiry_warning_days`. Migrationen `haushalt 0017`
(Schema, additiv) und `0018` (Start-Lagerorte und Vorratskategorien für bestehende Haushalte, rückwärts ohne Wirkung).
Details: [HOME_PANTRY_MANAGEMENT.md](HOME_PANTRY_MANAGEMENT.md) § 2.

## Home Phase 07 – Inventar (13.12.2026)

`FolderEntry` (Art `geraet`) erweitert um `item_type`, `purchase_price` Decimal 10,2 (≥ 0 per Check-Constraint),
`purchase_currency`, `retailer`, `condition`, `archived_at`, `cover` (FK auf `FolderAttachment`, SET_NULL); alte
Garantie-/Wartungsfelder bleiben als Spiegel. `FolderAttachment` erweitert um `doc_type`, `coverage`, `maintenance_record`.
Neu `AssetCoverage` (Garantie/Gewährleistung/eigene Frist; Ende ≥ Beginn; höchstens eine `legacy` je Gegenstand),
`MaintenancePlan` (Art und Intervall konsistent per Check-Constraint, `version`, höchstens ein `legacy` je Gegenstand)
und `MaintenanceRecord` (Historie; `request_id` je Haushalt eindeutig, Stand vor der Erledigung für die Rücknahme).
Migrationen `haushalt 0019` (Schema, additiv) und `0020` (alte Gerätefelder → Garantie/Plan, Bilder → Art `bild` und
Titelbild; wiederholbar, mit Rückweg). Details: [HOME_INVENTORY_MANAGEMENT.md](HOME_INVENTORY_MANAGEMENT.md) § 2.

## Home Phase 08 – Verbindungen (13.12.2026)

Haushalt: `ShoppingItem` + `source` (`manuell`/`vorrat`/`vorrat_auto`) und `pantry_product` (SET_NULL, Index);
`ShoppingTrip` + `transaction_linked_at`, `transaction_created_here` und eindeutige `transaction` (wenn gesetzt);
`ShoppingTripItem` + `pantry_product` (Momentaufnahme); `HouseholdSettings.pantry_auto_list` (SET_NULL, leer = aus).
Migration `haushalt 0021` (additiv; setzt `transaction_linked_at` bestehender gebuchter Einkäufe auf den Abschluss).
Finanzen: Herkunft `ASSET` („Aus dem Inventar“), Migration `finanzen 0029` (nur Auswahlwerte). Engine (`connections
0012`): `HomeLinkEvent` (Verlauf ohne Inhalte), `AssetPurchaseBooking` (eindeutig je Person und Gegenstand),
`MaintenanceEventLink` (eindeutig je Person und Wartungsplan, Status), `TripHomeTask` (eindeutig je Reise, Haushalt
und Vorlage) – alle ohne Fremdschlüssel in Domänen. Details: [HOME_CONNECTION_ENGINE.md](HOME_CONNECTION_ENGINE.md).

