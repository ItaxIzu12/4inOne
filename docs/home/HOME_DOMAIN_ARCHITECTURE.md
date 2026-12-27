# Lumiknot Home – Domain-Architektur (Haushalt V2, Phase 02)

> Stand 11.12.2026. Gilt zusammen mit `docs/ARCHITECTURE.md`, `AGENTS.md` § 2 und `docs/HAUSHALT_V1.md` (V1 bleibt
> gültig, V2 ergänzt). Datenmodell: [HOME_DATA_MODEL.md](HOME_DATA_MODEL.md). API: [HOME_API_CONTRACT.md](HOME_API_CONTRACT.md).
> Entscheidungen des Nutzers: [00-auftrag.md](00-auftrag.md).

## 1. Ziel und Abgrenzung

Phase 02 macht aus festen Auswahllisten **Stammdaten des Haushalts**: Räume, Lagerorte, Kategorien, eigene Einheiten
und Einstellungen. Aufgaben, Geräte und Verträge verweisen darauf; Einkaufen nutzt die Einstellungen
(Standardliste). Vorräte und Inventar sind **vorbereitet** (Kategorie-Bereiche `vorrat`/`inventar`, Lagerorte,
Einheiten mit Umrechnung), werden aber erst in einer eigenen Phase gebaut (Entscheidung 3).

Nicht Teil von Phase 02: Vorräte, Inventar, Mengen an Einkaufsartikeln, Smart Scan/OCR, KI, neue Abhängigkeiten,
eigene Dienste oder Ereignisströme.

## 2. Platz im modularen Monolithen

| Schicht | Ort | Aufgabe |
| --- | --- | --- |
| Modelle | `backend/haushalt/models.py` (Abschnitt „Haushalt V2 – Stammdaten“) | Tabellen, Constraints, Indizes |
| Regeln | `backend/haushalt/stammdaten.py` | Vorbelegen, Zuordnen, Verwenden, Archivieren, Umbenennen, Löschen |
| Mengen | `backend/haushalt/units.py` | Decimal-Mengen, Einheiten, Umrechnung |
| API | `backend/haushalt/stammdaten_api.py`, Routen in `backend/haushalt/urls.py` | dünne Views, Validierung, Rechte |
| Bestehende API | `backend/haushalt/serializers.py` | `room_id`/`category_id` an Aufgaben und Ordner-Einträgen |
| Frontend-Daten | `frontend/src/app/features/household/data/` (`masterdata.models.ts`, `masterdata-api.service.ts`, `demo-masterdata.ts`, `masterdata.store.ts`) | Typen, API-Service, Demo-Ersatz, Signal-Store |
| Frontend-UI | `frontend/src/app/features/household/shared/masterdata-pickers.ts`, Seite in `frontend/src/app/features/household/masterdata/` | Auswahlfelder, Regeln (`shared/masterdata-logic.ts`), Seite „Räume & Einstellungen“ |

Alles bleibt in der App `haushalt`; andere Bereiche importieren nichts daraus. Die Seite liegt unter
`/haushalt/einrichten` (und `/demo/haushalt/einrichten`) und ist über den Einstellungsknopf im Kopf des Haushalts
erreichbar.

## 3. Haushaltskontext und Rechte

- **Kontext:** jede Anfrage gilt dem aktiven Haushalt der Person (`services.membership_for`). Fremde IDs sind
  „nicht gefunden“ (404) bzw. in Verweisfeldern ungültig (400) — auch verschachtelt (`room_id` eines Lagerorts,
  `default_shopping_list_id`, `room_id`/`category_id` an Aufgaben und Geräten). Kein IDOR über Verweise.
- **Eigentum:** Stammdaten gehören dem Haushalt (Entscheidung 4). Erwachsene Mitglieder lesen und ändern;
  **Kind-Konten lesen nur** (`AdultWritesOnly`) und sehen Kategorien der Bereiche `vertrag`/`geraet` nicht, weil der
  Haushaltsordner für sie unsichtbar ist.
- **Schutz:** Schreibzugriffe laufen über `HaushaltWriteRateThrottle`; Obergrenzen je Haushalt (50 Räume,
  200 Lagerorte, 100 Kategorien je Bereich, 50 eigene Einheiten) verhindern unbegrenztes Wachstum.
- **Datenexport:** alle Stammdaten stehen im persönlichen Export (`backend/datenexport/export.py`, Abschnitt
  `haushalt`).

## 4. Verhalten referenzierter Stammdaten

| Aktion | Wirkung |
| --- | --- |
| Umbenennen | wirkt überall sofort (Verweise zeigen auf die Zeile). Der Textspiegel `FolderEntry.category` wird in derselben Transaktion nachgezogen. |
| Archivieren | Eintrag verschwindet aus Auswahlen; bestehende Verweise bleiben und zeigen „(archiviert)“. Neu zuordnen geht nicht, behalten schon (`check_assignable`). Wiederherstellen jederzeit. |
| Löschen | nur ohne Verweise. Sonst HTTP 409 mit `code: "in_use"` und `usage` (Zahl der Aufgaben, Geräte, Verträge, Lagerorte). Die Datenbank sichert das zusätzlich (`on_delete=RESTRICT`). |
| Haushalt löschen | löscht Stammdaten samt Aufgaben und Ordner mit (RESTRICT blockiert nur das Löschen eines einzelnen Raums mit Verweisen). |
| Doppelte Namen | je Haushalt eindeutig ohne Groß-/Kleinschreibung (Kategorien je Bereich), auch gegen archivierte Einträge — Archiviertes wird wiederhergestellt statt neu angelegt. |

## 5. Rückwärtsverträglichkeit

- Die Textspalten `Task.room`, `FolderEntry.room` und `FolderEntry.category` bleiben als **Spiegel** (alter Schlüssel
  bzw. Kategoriename) und werden bei jedem Schreiben aus dem Verweis gesetzt. Ältere Clients, Verbindungen,
  Suche und Export lesen sie weiter. Ihr Entfernen ist nicht freigegeben (Entscheidung 2).
- Schreiben geht wie bisher über `room` (alter Schlüssel) oder neu über `room_id`; mitgeschicktes `room_id` hat
  Vorrang. Kategorien: Freitext wird der gleichnamigen Kategorie des Bereichs zugeordnet oder legt sie an.
- „Alle Räume“ ist kein Raum, sondern `room_id: null` mit `room: "alle"`.
- Eigene Räume haben keinen alten Schlüssel; ihr Spiegel ist leer. Das Frontend gruppiert und filtert deshalb nach
  `room_id` (`tasks-logic.room()`), nicht mehr nach dem Text.

## 6. Shared Personal AI Integration Standard

Haushalt ruft keine KI auf und speichert keine KI-Ergebnisse (`docs/AI_INTEGRATION.md` § 0). Die Stammdaten sind so
gebaut, dass eine spätere, freigegebene KI-Funktion sie nur über dieselbe API und dieselben Rechte nutzen könnte:
strukturierte Felder, Decimal-Mengen, Einheiten mit Dimension, keine KI-spezifischen Felder.

## 7. Umsetzungsstand Phase 02

| Teil | Stand |
| --- | --- |
| Modelle, Constraints, Indizes, Migrationen `0012_stammdaten`, `0013_stammdaten_bestand` | fertig |
| Regeln, Einheiten, REST-API, Rechte, Export, Rechte-Matrix | fertig |
| `room_id`/`category_id` an Aufgaben, Geräten, Verträgen; Standardliste; Vorgabe der Vertragserinnerung | fertig |
| Frontend: Typen, API-Service, Demo-Ersatz, Store, Auswahlfelder, Seite „Räume & Einstellungen“ | fertig |
| Aufgaben-Formular und Geräte-Formular mit Raum-Auswahl, Kategorie-Vorschläge aus den Stammdaten | fertig |
| Gruppen und Filter nach Raum (Heute, Aufgaben, Geräte, Dashboard) über `room_id` | fertig |
| Lagerorte und Einheiten in Benutzung (Vorräte, Inventar) | später, eigene Phase |
| Textspalten `room`/`category` entfernen | offen, braucht Freigabe |

## 8. Testmatrix

| Bereich | Tests |
| --- | --- |
| CRUD, Umbenennen, Archivieren, Wiederherstellen | `backend/haushalt/test_stammdaten.py`, `frontend/e2e/haushalt-stammdaten.spec.ts` |
| Datenisolation, fremde und verschachtelte IDs | `backend/haushalt/test_stammdaten.py`, `backend/core/test_permission_matrix.py` |
| Ungültige Eingaben, Obergrenzen, Mengen und Einheiten | `backend/haushalt/test_stammdaten.py`, `frontend/src/app/features/household/shared/masterdata-logic.spec.ts` |
| Referenzierte und archivierte Stammdaten (409, Behalten, nicht neu zuordnen) | Backend wie oben; `frontend/src/app/features/household/masterdata/masterdata-page.spec.ts`; e2e „verwendeter Raum“ und „archivierter wird nicht angeboten“ |
| Nicht berechtigter Zugriff (anonym, Kind-Konto) | `backend/haushalt/test_stammdaten.py` |
| Migration und Bestandsdaten | `test_stammdaten.py` (Migrationstest 0011 → 0013) |
| Frontend-Fehler (400, 403, 404, 409, Netz) und Lade-/Leer-/Fehlerzustände | `masterdata-logic.spec.ts`, `frontend/src/app/features/household/masterdata/masterdata-page.spec.ts` |
| Gruppen und Filter nach `room_id` | `frontend/src/app/features/household/shared/home-logic.spec.ts`, `tasks-logic.spec.ts` |
| Barrierefreiheit (axe), 390/1440 px, hell/dunkel | `frontend/e2e/haushalt-stammdaten.spec.ts` |

## 9. Offene Risiken

- ~~Voller Backend-Lauf gegen PostgreSQL~~ erledigt am 11.12.2026: 2169 bestanden (auch SQLite grün).
- Die Textspiegel können bei direktem Datenbankzugriff (außerhalb der API) auseinanderlaufen; die API setzt sie
  immer neu.
- Lagerorte und Einheiten haben noch keine Nutzer; ihre Regeln sind getestet, aber erst Vorräte/Inventar zeigen,
  ob die Form reicht.
