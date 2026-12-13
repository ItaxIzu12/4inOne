# Lumiknot Home – Inventar (Home Phase 07)

> Stand 13.12.2026. Regeln im Detail: Garantie [HOME_WARRANTY_MANAGEMENT.md](HOME_WARRANTY_MANAGEMENT.md), Wartung
> [HOME_MAINTENANCE_MANAGEMENT.md](HOME_MAINTENANCE_MANAGEMENT.md), Dokumente
> [HOME_DOCUMENT_SECURITY.md](HOME_DOCUMENT_SECURITY.md). Auftrag und Entscheidungen: [00-auftrag.md](00-auftrag.md).

## 1. Grundsatz

Ein **Gegenstand** ist ein langlebiges Ding im Haushalt: Möbel, Haushaltsgerät, Elektronik oder Sonstiges. Er bleibt
technisch ein `FolderEntry` der Art `geraet` – derselbe Datensatz, den es seit dem „Zuhause“-Ordner gibt. Dadurch
bleiben Verknüpfungen (`DEVICE`), Fristen in „Heute“, Datenexport, Anhänge und Kosten-Privatsphäre unverändert gültig;
Phase 07 erweitert ihn nur. Garantien/Fristen (`AssetCoverage`), Wartungspläne (`MaintenancePlan`) und die
Wartungshistorie (`MaintenanceRecord`) hängen als eigene Tabellen daran, beliebig viele je Gegenstand (Obergrenzen
§ 4).

Verträge bleiben unverändert in „Übersicht › Verträge“ und bekommen keine Inventarfelder.

## 2. Datenmodell (`backend/haushalt/models.py`)

| Feld am Gegenstand (`FolderEntry`, neu in 07) | Regel |
|---|---|
| `item_type` | `moebel` / `haushaltsgeraet` (Standard) / `elektronik` / `sonstiges` |
| `purchase_price`, `purchase_currency` | Dezimal 10,2, ≥ 0 (Datenbankregel), höchstens 99 999 999,99; Währung ISO-4217-Code aus drei Buchstaben, bei Preis ohne Währung `EUR` |
| `retailer` | Händler, ≤ 120 Zeichen |
| `condition` | `neu` / `gut` / `gebraucht` / `defekt` oder leer |
| `archived_at` | gesetzt = im Archiv; die Liste blendet archivierte aus, `?archiviert=1` zeigt nur sie |
| `cover` | Produktbild: ein Anhang der Art `bild` desselben Gegenstands (`SET_NULL`) |

Bestehende Felder bleiben: Name, Raum, Kategorie (Stammdaten `geraet`), Hersteller, Modell, Seriennummer, Kaufdatum,
Status (aktiv / in Reparatur / außer Betrieb), Notiz, Zuständigkeit. Kaufdatum darf nicht in der Zukunft und nicht
mehr als 30 Jahre zurück liegen.

**Spiegelfelder.** `warranty_end_date`, `maintenance_interval_months`, `maintenance_due_date` und `last_maintenance`
bleiben als Spiegel bestehen (`inventory.sync_mirrors`): frühestes Ende einer laufenden Garantie, frühester offener
Wartungstermin. So zeigen „Heute“, die Übersicht und ältere Clients weiter richtige Termine. Schreibt ein älterer
Client diese Felder direkt, legt `inventory.apply_legacy` eine als `legacy` markierte Garantie bzw. einen Plan an oder
ändert ihn (höchstens einer je Gegenstand, Datenbankregel).

Migrationen: `haushalt/0019_inventar_phase07` (Schema), `haushalt/0020_inventar_bestand` (Daten: alte Garantie →
Herstellergarantie; altes Wartungsintervall → Plan „Wartung“ nach Erledigung bzw. einmalig; Bilder → Art `bild`, das
erste wird Produktbild; wiederholbar, mit Rückweg).

## 3. Rechte

| Wer | Darf |
|---|---|
| Erwachsene im Haushalt | alles: anlegen, bearbeiten, archivieren, löschen, Garantien, Pläne, Erledigen, Rücknahme, Dokumente |
| Kaufpreis und Wartungskosten | sieht und ändert nur, wer den Betrag erfasst hat (`services.can_see_cost`, wie bei Ausgaben im Ordner); bei anderen kommt `null` und das Feld wird beim Speichern übersprungen |
| Dokument löschen | wer es hochgeladen hat oder ein Admin |
| Kind-Konten | nichts (`NoChildAccount`, 403; die Oberfläche zeigt „Das Inventar ist für Erwachsene“) |
| andere Haushalte, Anonyme | nichts (404 bzw. 401) – auch nicht über eine fremde `gegenstand`-ID im Filter |

## 4. Schnittstellen

| Pfad | Zweck |
|---|---|
| `GET/POST /haushalt/ordner/` (`kind=geraet`), `GET/PATCH/DELETE …/ordner/<id>/` | Gegenstände; `archived: true/false` archiviert bzw. holt zurück; Antwort enthält `inventory` (nächste Wartung, laufende Garantie, Anzahlen) |
| `GET /haushalt/inventar/` | „Im Blick behalten“: Wartungen der nächsten 30 Tage inkl. überfälliger, Garantien/Fristen, die in 60 Tagen enden |
| `…/inventar/fristen/` | Garantie, Gewährleistung, eigene Fristen ([HOME_WARRANTY_MANAGEMENT.md](HOME_WARRANTY_MANAGEMENT.md)) |
| `…/inventar/wartungen/`, `…/wartungen/<id>/erledigt/`, `…/inventar/wartungsnachweise/` | Wartung ([HOME_MAINTENANCE_MANAGEMENT.md](HOME_MAINTENANCE_MANAGEMENT.md)) |
| `…/ordner/<id>/anhaenge/` | Dokumente ([HOME_DOCUMENT_SECURITY.md](HOME_DOCUMENT_SECURITY.md)) |

Obergrenzen je Gegenstand: 20 Garantien/Fristen, 20 Wartungspläne, 30 Dokumente (Verträge behalten 10 Anhänge).
Liste und Detail laden Garantien und Pläne vorab (feste Abfragezahl, Test `test_list_does_not_query_per_item`).

## 5. Oberfläche (`frontend/src/app/features/household/inventory/`)

Reiter **Inventar** im Haushalt, kein neuer Hauptnavigationspunkt. Hauptknopf „Gegenstand hinzufügen“.

- **Liste** (`inventory-tab`): „Im Blick behalten“ (fällige Wartungen, endende Garantien), Ansichten *Alle / Wartung
  fällig / Garantie läuft ab / Archiv*, Suche (Name, Hersteller, Modell, Seriennummer, Händler), Filter Art und Raum.
  Sortierung: überfällig und bald fällig zuerst, dann nach Name. `?gegenstand=<id>` öffnet direkt das Detail (Ziel der
  Push-Mitteilung).
- **Formular** (`inventory-item-form`): Name, Art, Raum, Hersteller, Modell, Seriennummer, Kategorie, Kaufdatum,
  Händler, Kaufpreis mit Währung, Zustand, Status, Notiz; Hinweis, wer den Gegenstand sieht und dass nur man selbst den
  Kaufpreis sieht; Vorschläge für Verknüpfungen (Auto-Links) wie bisher. Dokumente kommen nach dem Anlegen im Detail
  dazu (vorher Fotos/PDF direkt im Geräteformular).
- **Detail** (`inventory-detail`): Produktbild, Reiter *Überblick* (Fakten, Notiz, Verknüpfungen), *Garantie*,
  *Wartung* (Pläne, Erledigt, Historie, archivierte Pläne), *Dokumente* (Art je Dokument, Laden, als Produktbild,
  Löschen). Archivieren und Zurückholen im Detail, Rückgängig nach Erledigen/Archivieren.
- Demo: `DemoInventoryApi` (`data/demo-inventory.ts`) mit denselben Regeln; Personen der Demo wie überall (Sophie,
  Max, Lena, Jonas).

## 6. Bewusst nicht enthalten

- Keine Belegerkennung, kein Scan, keine KI (Smart Scan bleibt gesperrt).
- Keine Buchung von Kaufpreis oder Wartungskosten in Finanzen und keine Aufgabe im Planner: vorbereitet über
  Verknüpfungen (`DEVICE` ↔ Transaktion, Aufgabe, Haushaltsaufgabe), die Übernahme kommt mit „Connections“.
- Keine Wertermittlung, Abschreibung oder Versicherungsliste.

## 7. Umsetzungsstand und Testmatrix

| Bereich | Tests |
|---|---|
| Anlegen, Ändern, Löschen, Art, Zustand, Archiv/Zurückholen, Liste ohne Archiv | `test_inventar_phase07.py` (`test_item_with_purchase_data_type_condition_and_retailer`, `test_archive_hides_item_from_list_and_deadlines_and_restores`, `test_contracts_do_not_get_inventory_fields`), `household.spec.ts`, `haushalt-inventar-phase07.spec.ts` |
| Preis: negativ, zu viele Stellen, zu groß, Währung, EUR-Standard, Privatsphäre | `test_inventar_phase07.py` (`test_invalid_purchase_data_is_rejected`, `test_price_without_currency_defaults_to_euro`, `test_purchase_price_is_private_like_all_amounts`), `inventory-rules.spec.ts` |
| Kaufdatum Zukunft / zu alt | `test_inventar_phase07.py::test_purchase_date_in_the_future_is_rejected`, `test_invalid_purchase_data_is_rejected` |
| Spiegelfelder, ältere Clients, Datenmigration | `test_inventar_phase07.py` (`test_legacy_warranty_field_still_works`, `test_legacy_maintenance_fields_become_a_plan`, `test_data_migration_converts_legacy_fields`) |
| Kind, fremder Haushalt, Anonym | `test_inventar_phase07.py::test_foreign_household_and_children_cannot_reach_inventory`, `core/test_permission_matrix.py`, `e2e-fullstack/inventar-phase07.spec.ts` |
| Export (Fristen, Pläne, Nachweise; Kosten anderer ausgelassen) | `test_inventar_phase07.py::test_export_contains_inventory_but_not_other_peoples_costs` |
| Oberfläche 390/1280 px, hell/dunkel, axe | `haushalt-inventar-phase07.spec.ts`, `haushalt-reiter.spec.ts`, `dark-mode-a11y.spec.ts` |
| Ende-zu-Ende gegen das echte Backend | `e2e-fullstack/inventar-phase07.spec.ts`, `e2e-fullstack/erstnutzer.spec.ts` |
