# Lumiknot Home – Einkaufslisten (Home Phase 05)

> Stand 12.12.2026. Auftrag „Lumiknot Home – Shopping List & Shopping Experience“, Entscheidungen in
> [00-auftrag.md](00-auftrag.md). Ablauf im Laden und Abschluss: [HOME_SHOPPING_WORKFLOW.md](HOME_SHOPPING_WORKFLOW.md);
> ohne Netz: [HOME_SHOPPING_OFFLINE_BEHAVIOR.md](HOME_SHOPPING_OFFLINE_BEHAVIOR.md).

Die Einkaufslisten bestanden schon (Haushalt V1: mehrere Listen, Archiv, Einkaufsmodus, Kacheln, Abschluss mit
Buchung). Phase 05 erweitert sie, statt sie zu ersetzen.

## 1. Funktionsumfang

| Bereich | Verhalten |
| --- | --- |
| Listen | mehrere je Haushalt (höchstens 20 aktive), anlegen, umbenennen, Symbol, Beschreibung, archivieren/wiederherstellen, löschen (nie die letzte), **duplizieren** (neu: Kopie „Name (Kopie)“ mit den *offenen* Einträgen; abgehakte und Historie bleiben bei der alten Liste) |
| Einträge | Name, **Menge als Zahl + Einheit** (neu, Standard- und eigene Einheiten der Stammdaten) oder freier Mengentext („1 Bund“), Bereich im Laden, **Notiz** (jetzt im Formular), bearbeiten, entfernen, abhaken/zurücknehmen |
| Schnelleingabe | eine Zeile: „2 l Milch“, „Milch 2 l“, „3 Äpfel“ werden in Name und Menge geteilt; nur bei bekannter Einheit (oder ohne = Stück), „Dübel 6 mm“ bleibt ganz der Name (`shared/shopping-rules.ts splitQuickEntry`) |
| Sortierung | nach Bereich im Laden (Reihenfolge des Ladens), im Einkaufsmodus offene zuerst, abgehakte gesammelt „Im Wagen“ |
| Vorlagen | neu: „Wochenbasis“, „Grillabend“ … je Haushalt (höchstens 30, je 100 Artikel), aus der aktuellen Liste speichern, umbenennen, löschen; **„Auf die Liste“** setzt nur, was dort noch nicht offen steht |
| Vorschläge | neu, **ohne KI**, nur aus der eigenen Einkaufshistorie: *wieder fällig* (mindestens 3 Kauftage, üblicher Abstand = Median der Abstände, fällig wenn seit dem letzten Kauf ≥ Abstand), *oft gekauft* (an ≥ 2 Tagen), *zuletzt gekauft*; nie, was schon auf der Liste steht. Ohne Historie bleiben die bisherigen Vorschläge aus dem Eintrags-Gedächtnis |
| Historie | neu: jeder Abschluss als unveränderliche Momentaufnahme (siehe Workflow) |

## 2. Mengen

`ShoppingItem.amount` (Decimal 12,3) + `unit` (Schlüssel `stueck|g|kg|ml|l` oder `u<id>` für eine eigene Einheit)
sind die Quelle; `quantity` ist der lesbare Text und wird daraus gebildet („1,5 l“). Wer nur Text schickt, bekommt die
Zahl erkannt, wenn es eine ist („500 g“ → 500 g; „1 Bund“ bleibt Text ohne Zahl). Regeln (`haushalt/shopping.py
normalize_quantity`, gespiegelt in `shared/shopping-rules.ts`):

- Einheit ohne Zahl → 400 „Bitte zur Einheit auch eine Menge angeben.“
- Zahl ≤ 0, zu groß (≥ 1 000 000) oder mehr als drei Nachkommastellen → 400 (Prüfung aus `haushalt/units.py`)
- Einheit unbekannt, archiviert oder aus einem anderen Haushalt → 400
- Text länger als 40 Zeichen → 400

## 3. Datenmodell (Migration `haushalt 0016_einkauf_phase05`, additiv)

| Tabelle | Neu |
| --- | --- |
| `ShoppingItem` | `amount`, `unit`, `client_id` (UUID vom Gerät, eindeutig je Liste → offline angelegte Einträge entstehen nie doppelt) |
| `ShoppingTrip` | `uid` (stabile Ursprungsreferenz), `request_id` (eindeutig je Haushalt, Schutz vor Doppelabschluss), `shopping_list` (SET_NULL) + `list_name`, `purchased_on`, `store`; Index auf (Haushalt, Datum) |
| `ShoppingTripItem` | neu: Momentaufnahme je gekauftem Artikel – `uid`, Name, Menge/Zahl/Einheit, `planned_quantity` (was auf der Liste stand, wenn anders gekauft), Bereich, Notiz, `source_item_id` |
| `ShoppingTemplate` / `ShoppingTemplateItem` | neu: Vorlage je Haushalt (Name eindeutig ohne Groß/Klein), Artikel mit Menge, Bereich, Notiz; `last_used_at` |

Bestand: die Migration gibt jedem alten Einkauf eine `uid`, setzt `purchased_on` aus dem Abschlusszeitpunkt und legt
aus der bisherigen Namensliste (`item_names`) die Momentaufnahme an. Nichts wird gelöscht.

## 4. API (`/api/v1/haushalt/…`)

| Endpunkt | Neu in Phase 05 |
| --- | --- |
| `einkauf/` (Übersicht) | `recent`, `frequent`, `due_again`, `stores` (zuletzt genutzte Geschäfte), `templates` (id, name, item_count) |
| `einkauf/listen/{id}/duplizieren/` | POST → 201 neue Liste |
| `einkauf/eintraege/` | Felder `amount`, `unit`, `client_id`; gleiche `client_id` auf derselben Liste → 200 mit dem vorhandenen Eintrag |
| `einkauf/eintraege/abschliessen/` | `lines`, `purchased_on`, `store`, `request_id` (Workflow § 3) |
| `einkauf/vorlagen/` | CRUD; `items` ersetzt beim Speichern die Artikel |
| `einkauf/vorlagen/aus-liste/` | POST `{shopping_list, name}` |
| `einkauf/vorlagen/{id}/anwenden/` | POST `{shopping_list}` → `{added, skipped, list_id}` |
| `einkauf/einkaeufe/` | GET Historie (neueste zuerst, höchstens 100, `?liste=<id>`), `{id}/` einzeln |

Rechte wie alle Haushaltsdaten: nur der eigene Haushalt (fremde IDs → 404), Kind-Konten dürfen Listen und Einträge
bearbeiten, aber keine Ausgabe buchen (403). Der Datenexport enthält Einkaufsartikel der Historie und Vorlagen.

## 5. Frontend

| Datei | Aufgabe |
| --- | --- |
| `shopping/shopping-tab.*` | Listen, Einträge, Vorschläge, Einkaufsmodus mit Daumenleiste, Offline-Anbindung |
| `shopping/shopping-checkout.*` | Abschluss-Dialog (Workflow § 3) |
| `shopping/shopping-history.*` | Historie (diese Liste / alle Listen) |
| `shopping/shopping-templates.*` | Vorlagen |
| `shopping/shopping-mode.scss` | Daumenleiste, Rückgängig |
| `shared/shopping-rules.ts` | Mengen, Schnelleingabe, Datum, Vorschläge – Spiegel der Backend-Regeln für Demo und Formular |
| `shared/offline-shopping.ts` | Offline-Stand und Änderungswarteschlange |
| `data/demo-household-data-provider.ts` | Demo spiegelt das Backend (Historie mit Beispiel-Einkäufen, zwei Vorlagen) |

## 6. Umsetzungsstand

Fertig: alles aus § 1, Workflow und Offline-Verhalten. Bewusst nicht gebaut: Übernahme gekaufter Artikel in Vorräte
oder eine eigene Finanzbuchung je Artikel (Prompt 08; die stabilen Referenzen `ShoppingTrip.uid`,
`ShoppingTripItem.uid` und `source_item_id` liegen bereit, Knöpfe dafür gibt es nicht), Echtzeit-Abgleich zwischen
Geräten (beim Zurückkehren in den Tab wird neu geladen), Kassenbon-Scan (Smart Scan, erst nach Freigabe).

## 7. Testmatrix

| Fall | Test |
| --- | --- |
| mehrere Listen, CRUD, Duplizieren, Archiv | `test_einkauf_phase05.py`, `haushalt-einkauf-phase05.spec.ts`, `household.spec.ts` |
| Mengen: gültig/ungültig, eigene vs. fremde Einheit, Schnelleingabe | `test_einkauf_phase05.py` (parametrisiert), `shopping-rules.spec.ts`, `haushalt-einkauf-phase05.spec.ts` |
| Abhaken/Zurücknehmen ohne Seiteneffekt (keine Historie, keine Buchung) | `test_einkauf_phase05.py`, `shopping-rules.spec.ts`, `household.spec.ts` |
| Vorlagen: aus Liste, anwenden überspringt Offenes, Name eindeutig | `test_einkauf_phase05.py`, `shopping-rules.spec.ts`, `haushalt-einkauf-phase05.spec.ts` |
| Teil-Abschluss, Mengenkorrektur, Datum, Geschäft, Betrag | `test_einkauf_phase05.py`, `household.spec.ts`, `haushalt-einkauf-phase05.spec.ts`, `e2e-fullstack/einkauf-phase05.spec.ts` |
| Doppelte Anfrage (gleiche `request_id`), Doppelabschluss ohne ID, Rollback | `test_einkauf_phase05.py`, `shopping-rules.spec.ts`, `e2e-fullstack/einkauf-phase05.spec.ts` |
| Historie bleibt nach Umbenennen/Löschen der Liste | `test_einkauf_phase05.py`, `e2e-fullstack/einkauf-phase05.spec.ts` |
| Vorschläge (zuletzt, oft, wieder fällig) | `test_einkauf_phase05.py`, `shopping-rules.spec.ts`, `haushalt-einkauf-phase05.spec.ts` |
| Verbindungsfehler, offline bearbeiten, genau einmal übertragen | `offline-shopping.spec.ts`, `e2e-fullstack/einkauf-phase05.spec.ts`, `e2e-fullstack/offline.spec.ts` |
| fremder Haushalt, anonym, Kind-Konto | `test_einkauf_phase05.py`, `e2e-fullstack/einkauf-phase05.spec.ts` |
| Handy 390 px, Haken ≥ 44 px, axe hell/dunkel, Dialoge | `haushalt-einkauf-phase05.spec.ts` |
| Abfragezahl Übersicht (≤ 8) | `test_einkauf_phase05.py` |
