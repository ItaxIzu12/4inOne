# Planner Phase 08 – Projekte & Ziele

Stand 11.12.2026. Grundlage: `00-masterprompt.md` (fünfte Unterseite), `01-bestandsanalyse.md` § 4 Entscheidungen 3
und 4 (ein Modell `PersonalProject` mit Art, Übernahme des Freitexts) und § 5 (Phasenplan Zeilen 9–10),
`02-backend-architecture.md` (Modell, Meilensteine, Versionen, Archiv – seit Phase 02 vorhanden), `03-design-system.md`
(Projektkarte, Fortschritt), `06-tasks.md` (Aufgabenzeile), `07-notes.md` (Notizen).

Phase 08 macht aus der nur lesbaren Liste (Phase 03) eine vollständige Unterseite: Ansichten, Detail mit
Meilensteinen und Aufgaben, Anlegen, Status, Archiv, Löschen, Notizen und Verknüpfungen zum Projekt. Projekte & Ziele
bleiben **persönlich und leicht** – keine Teams, keine Gantt-Diagramme, keine Abhängigkeiten, keine Zeiterfassung.

**Annahmen** (der Auftrag nannte nur „Phase 08“): Umfang wie Zeilen 9 und 10 des freigegebenen Phasenplans – Liste,
Detail, Fortschritt, Aufgaben zuordnen, Übersicht-Block und Verknüpfung mit Reise/Sparziel über die bestehende
Connection Engine. Die Datenübernahme des Freitexts `project` lief schon in Phase 02 (`test_planner_migration.py`).

Code:

- Frontend `frontend/src/app/features/organization/projects/` – `org-projects.*` (Ansichten, Karten, Anlegen,
  Rückgängig), `org-project-detail.*` (Detail); Regeln ohne Angular in `shared/project-logic.ts`.
- Backend `backend/organisation/` – `planner_serializers.py` (`next_milestone`, Archiv nur lesbar),
  `planner_views.py` (`milestones/reorder/`, Löschschutz im Archiv).
- Keine Migration, kein neues Modell, keine neue Abhängigkeit, kein neues Token, kein neues Symbol.

## 1. Bedienung

| Teil | Verhalten |
| --- | --- |
| Ansichten | Links wie Aufgaben und Notizen (`shared/planner-nav.scss`): **Aktiv** (aktiv + pausiert, Standard) · Alle · Projekte · Ziele · Abgeschlossen (abgeschlossen + abgebrochen) · Archiv (lädt beim ersten Öffnen). Zahlen je Ansicht. Unter 1200 px eine wischbare Zeile; im Detail ausgeblendet. Gewählte Ansicht merkt sich das Gerät (`4io-org-projekte-ansicht`). |
| Liste | Suche über Titel und Beschreibung; Karten (`app-planner-project-card`) mit Art, Status, Fortschritt, Zieldatum („Überfällig“ als Wort) und **nächstem Schritt** (erster offener Meilenstein mit Datum). Reihenfolge: laufend vor pausiert vor fertig, dann gespeicherte Position. |
| Detail | Öffnet an derselben Stelle; „‹ Projekte & Ziele“ führt zurück und setzt den Fokus auf die Karte. Kopf: Art, Status, Frist in Worten („noch 20 Tage“, „heute“, „3 Tage überfällig“), Titel ohne Rahmen (Enter speichert, Esc verwirft), Fortschritt. Links Beschreibung, Meilensteine, Aufgaben; rechts Eckdaten (Start, Zieldatum, Farbe), Notizen, Verknüpfungen. |
| Hauptaktion | „Abschließen“ bei aktiv/pausiert, „Wieder aufnehmen“ bei abgeschlossen/abgebrochen. Weitere im Menü: Pausieren/Fortsetzen, Abbrechen, In Ziel/Projekt umwandeln, Archivieren, Löschen. Abschließen mit offenen Meilensteinen ist erlaubt; die Meldung nennt die Zahl und bietet „Rückgängig“. |
| Meilensteine | Abhaken sofort (bei Fehler springt der Haken zurück), anlegen mit Enter, bearbeiten (Name, Fälligkeit), nach oben/unten (eine Anfrage `milestones/reorder/`), löschen mit Rückfrage. Überfällige Fälligkeit rot mit Datum. |
| Aufgaben | Hauptaufgaben des Projekts mit der gemeinsamen Aufgabenzeile: offene zuerst (Fälligkeit, Priorität), erledigte danach. Abhaken wie überall; Klick öffnet den Aufgaben-Dialog. „Aufgabe hinzufügen …“ legt sie direkt im Projekt an. „Vorhandene zuordnen“: Dialog mit Suche über offene Aufgaben ohne Projekt. „×“ nimmt eine Aufgabe heraus (mit „Rückgängig“). |
| Fortschritt | Meilensteine, wenn es welche gibt, sonst Hauptaufgaben ohne Archivierte (wie `services.project_progress`). Im Detail sofort nachgerechnet, in der Liste vom Server. Ohne beides: Hinweis „Fortschritt zählt, sobald …“. |
| Notizen | Notizen mit `project_id` des Projekts; „+ Notiz“ öffnet eine neue Notiz im Notizbereich, gleich mit dem Projekt verbunden (`NoteRequest.project_id`). |
| Verknüpfungen | `<app-connections objectType="PROJECT">` – Reise, Sparziel, Aufgabe, Notiz (bestehende Paare der Connection Engine). Verknüpfungen führen über `?kind=project&id=…` ins Detail. |
| Anlegen | Kopfknopf „Projekt anlegen“ (am Handy schwebend), in der Liste „Neues Ziel“/„Neues Projekt“, Übersicht „Schnell anlegen“ → „Mit Details anlegen“ für Projekt und Ziel. Dialog: Art (Projekt = „Ergebnis mit Etappen“, Ziel = „Wohin du willst“), Titel (Pflicht), Beschreibung, Zieldatum, Farbe. Danach öffnet sich das Detail. |
| Archiv | Archivieren nimmt das Projekt aus allen Ansichten außer „Archiv“, mit „Rückgängig“. Archivierte sind **nur lesbar** (Hinweis, keine Eingabefelder, Haken gesperrt); „Wiederherstellen“ im Hinweis und im Menü. |
| Löschen | Rückfrage nennt die Folgen: Meilensteine werden gelöscht, Aufgaben und Notizen bleiben ohne Projekt (Server: `SET_NULL`). Archivieren wird als Alternative genannt. |
| Übersicht | Klick auf ein Projekt im Block „Projekte & Ziele“ und auf ein Zieldatum unter „Demnächst“ öffnet das Detail. |

## 2. Speichern und Konflikte

- Jede Änderung am Projekt geht sofort mit `version` raus (`PATCH projects/<id>/`, `VersionedMixin`).
- **Eine Anfrage zur Zeit:** Was während einer laufenden Anfrage geändert wird (Titel, dann Beschreibung, dann Farbe),
  wird gesammelt und danach mit der **neuen** Version in einer Anfrage geschickt. Vorher gingen schnelle Folgeänderungen
  verloren – beim Abschluss gefunden und behoben (Unit-Test „queues changes …“).
- **409:** Hinweis „Inzwischen woanders geändert – der aktuelle Stand ist geladen“, Projekt und Meilensteine werden neu
  geladen; nichts wird still überschrieben. **400:** Meldung des Servers am Projekt; Entwürfe springen zurück.
- Ein neuer Stand vom Server überschreibt nicht, was gerade im Titel oder in der Beschreibung getippt wird.
- „Rückgängig“ nach Archivieren, Abschließen und Herausnehmen führt die Liste aus, nicht das Detail – so wirkt es
  auch, wenn man vorher zurückgegangen ist.
- Meilensteine tragen ebenfalls `version`; bei 409 werden sie neu geladen.

## 3. Backend (neu in Phase 08)

| Änderung | Regel | Test |
| --- | --- | --- |
| `next_milestone` im Projekt | erster offener Meilenstein in gespeicherter Reihenfolge `{id, title, due_date}` oder `null`; aus dem schon vorab geladenen `milestones` (keine Zusatzabfrage) | `test_next_milestone_is_the_first_open_one_in_order` |
| Archiv nur lesbar | `PATCH projects/<id>/` auf archiviertem Projekt → 400; Meilenstein anlegen/ändern/löschen/umsortieren im archivierten Projekt → 400; Lesen und `restore` gehen | `test_archived_project_is_read_only_until_restored` |
| `POST milestones/reorder/` | `{project_id, ids}`; die Liste muss genau die Meilensteine des eigenen Projekts enthalten (keine fremden, keine doppelten, nur Zahlen); geänderte Zeilen bekommen eine neue Version; in einer Transaktion | `test_reorder_milestones_in_one_step`, `test_reorder_rejects_*` |
| Isolation | fremde Projekte/Meilensteine 404 (lesen, ändern, archivieren, löschen, umsortieren), fremde `project_id` bei Meilenstein und Aufgabe 400 | `test_foreign_projects_and_milestones_are_invisible` |

Unverändert aus Phase 02: Modell, Statuswechsel (`PROJECT_TRANSITIONS`), `completed_at` passend zum Status
(Datenbank-Constraint), Zieldatum nicht vor dem Start, Löschen behält Aufgaben und Notizen, Filter und Suche.

## 4. Design

- Detail als eine ruhige Fläche (`--surface-card`, 1 px `--border-subtle`, `--radius-lg`), Projektfarbe nur als 3-px-Leiste
  oben (wie auf der Karte). Titel ohne Rahmen in `--fs-section`, Fokus als Linie in Organisationsfarbe (wie Notizen).
- Meilensteine als Zeilen mit rundem Haken (20 px in 44-px-Fläche), erledigt gefüllt in `--organization-fill` und
  durchgestrichen. Hinzufügen als gestrichelte Zeile „+ … hinzufügen“, die beim Fokus fest wird.
- Rechte Spalte (240–300 px) mit Karten auf `--surface-page`; Farbwahl als Punkte (20 px in 40-px-Fläche, gewählt mit
  Ring). Unter 1000 px eine Spalte, unter 720 px weniger Innenabstand.
- Anlegen-Dialog: Art als zwei große Optionen (`role="radio"`), Farbe als Punkte, Pflichtfeld mit Meldung am Feld.
- Gefüllte Knöpfe mit `--organization-fill`/`--organization-on`. Am Handy kein zweiter „Neues Projekt“-Knopf neben dem
  schwebenden Hauptknopf; im Detail kein Hauptknopf „Projekt anlegen“.
- Kein neues Token, kein neues Symbol (vorhandene: `folder`, `flag`, `trend-up`, `check-circle`, `archive`, `link`).

## 5. Barrierefreiheit

Detail als `article` mit Namen „Projekt …“/„Ziel …“; Abschnitte mit Überschriften; Meilenstein-Haken als
`role="checkbox"` mit `aria-checked` und Namen; Speichern-Status `role="status"`; Fehler `role="alert"`; Datumsfelder
über `aria-labelledby`; Farbpunkte mit Namen und `aria-pressed`; Fokus nach Öffnen im Titel, nach Zurück auf der
Karte, nach Umsortieren am verschobenen Meilenstein. axe ohne Verstöße bei 390/1440 px, hell und dunkel (Liste und
Detail).

## 6. Tests (11.12.2026)

| Ebene | Datei | Inhalt |
| --- | --- | --- |
| Backend | `organisation/test_planner_projects.py` (13) | nächster Meilenstein, Fortschritt aus Hauptaufgaben, Archiv nur lesbar, Umsortieren (gültig, 6 ungültige Listen), Isolation, Versionskonflikt, Statusregeln |
| Unit | `shared/project-logic.spec.ts` (7) | Ansichten und Zahlen, Fortschritt, Fristen in Worten (auch Jahreswechsel/Zeitumstellung), Statuswechsel, Aufgaben-Reihenfolge und Zuordnen, Umsortieren, Servermeldungen |
| Unit | `projects/org-projects.spec.ts` (12) | Karten mit Fortschritt/nächstem Schritt, Leer/Fehler, Ansicht merken + Archiv erst bei Bedarf, Anlegen mit Pflichtfeld, Öffnen per Auftrag, Abhaken mit Rücksprung bei Fehler, 409, Archiv nur lesbar, Aufgabe anlegen, Warteschlange |
| E2E | `e2e/planner-projects.spec.ts` (13) | Ansichten/Suche/Meilensteine (abhaken, anlegen, bearbeiten, umsortieren, löschen), sofortiges Speichern, Anlegen über Kopf und Übersicht, Aufgaben (anlegen, zuordnen, abhaken, herausnehmen, öffnen), Status mit Rückgängig, Archiv/Wiederherstellen/Löschen, Notiz zum Projekt + Übersicht + Deep-Link, nachgebauter Server (409, Fehler), Handy, axe 390/1440 hell/dunkel |

Ergebnisse der Läufe: § 8.

## 7. Bewusst nicht in Phase 08

Keine Unterprojekte, Abhängigkeiten, Gantt- oder Zeitleisten, keine geteilten Projekte, keine Zeiterfassung, kein
Ziehen zum Umsortieren (Menü „Nach oben/unten“ ist tastaturfreundlich und reicht), keine Meilenstein-Fristen unter
„Demnächst“ in der Übersicht (bleibt offen, `04-overview.md` § 6), keine Anzeige des Projekts im Notiz-Editor (die
Notiz ist verbunden und erscheint im Projekt). Geldziele bleiben `finanzen.SavingsGoal` (Verknüpfung). Phase 09 ist
nicht begonnen.

## 8. Ergebnisse der Läufe (11.12.2026)

Alle Läufe auf Testdatenbanken bzw. gegen Demo und nachgebaute Server – keine Nutzerdaten.

| Lauf | Ergebnis |
| --- | --- |
| Backend `pytest -q` (gesamt) + `manage.py check` + `makemigrations --check` | 2106 bestanden; check ohne Befund; keine Migration nötig |
| `npx ng test --watch=false` | 930/930 (126 Dateien). In einem Zwischenlauf schlugen `app.spec.ts` und `travel.spec.ts` je einmal fehl, einzeln 38/38 und im nächsten Gesamtlauf grün – Laufzeit-Wackler, nicht Phase 08 |
| `npx ng build` | ohne Warnungen |
| `check:architecture`, `check:brand`, `check:docs` | ohne Befund (gemeinsame Farben nach `shared/planner-colors.ts`, `TasksChanged` nach `shared/task-logic.ts` verschoben) |
| Playwright `planner-projects` | 13/13 |
| Playwright `organisation`, `planner-overview`, `planner-notes`, `planner-tasks`, `planner-calendar`, `connections-demo`, `note-attachments`, `persistence-audit` | alle bestanden; `planner-tasks` zählte zuerst eine neue überfällige Demo-Aufgabe mit – die Demo-Aufgabe liegt jetzt in der Zukunft |
| Browser (Demo, 800/1440 px, 390 px hell und dunkel) | Liste, Detail, Abhaken, Aufgabe anlegen, Deep-Link geprüft; gefunden und behoben: Rücksprung nach dem Öffnen unter die Kopfzeile, doppelter Anlegen-Knopf am Handy, „Projekt anlegen“ im Detail |

Gefunden und behoben beim Abschluss: schnelle Folgeänderungen gingen verloren (jetzt Warteschlange, § 2),
„Rückgängig“ nach Archivieren lief im schon geschlossenen Detail (jetzt in der Liste).
