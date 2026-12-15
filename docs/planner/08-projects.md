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
Ziehen zum Umsortieren (Menü „Nach oben/unten“ ist tastaturfreundlich und reicht), keine Anzeige des Projekts im Notiz-Editor (die
Notiz ist verbunden und erscheint im Projekt). Geldziele bleiben `finanzen.SavingsGoal` (Verknüpfung). Seit Phase 09 stehen
Meilenstein-Fristen unter „Demnächst“ und im Kalender (`09-time-coordination.md`).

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

## 9. Ausbau: Ziele und Fortschritt (14.12.2026)

Auftrag „Phase 08: Personal Projects & Goals“ (ausführliche Fassung). Abgleich mit dem Stand vom 11.12.: Projekte,
Meilensteine, Aufgaben, Notizen, Archiv und Verknüpfungen zu Reise/Sparziel waren da. Neu sind die fachliche Trennung
Ziel/Projekt mit Zuordnung, Motivation und Erfolgskriterien, wählbare Fortschrittsarten (Gewicht, Messwert,
Aufgaben, Schätzung), „Nicht messbar“ statt künstlicher Prozentzahl, der Status „Geplant“ und zwei neue
Verknüpfungen. Persönlich und leicht bleibt es: keine Kanban-Boards, kein Gantt, keine Ressourcen.

**Annahmen** (ohne Rückfrage, weil der Auftrag sie vorgibt oder sie Bestehendes erhalten):

- Archivieren bleibt eine eigene Aktion (`archived_at`), kein sechster Statuswert – so behält ein archiviertes Vorhaben
  seinen letzten Status und „Wiederherstellen“ bringt es genau dorthin zurück. In der Oberfläche heißt es „Archiv“.
- „Abgebrochen“ bleibt als Status (der Auftrag nennt Beispiele, keine abschließende Liste).
- Ein Projekt dient höchstens **einem** Ziel (`goal`); Ziele dienen keinem Ziel. Aufgaben und Meilensteine hängen wie
  bisher direkt am Projekt oder Ziel.
- Der Fortschritt eines Ziels zählt **nicht** den Fortschritt seiner Projekte mit – sonst würden Meilensteine doppelt
  gewichtet. Ein Ziel misst eigene Kriterien (Meilensteine, Messwert oder Schätzung).
- Bestehende Projekte, die bisher nach Aufgaben zählten (keine Meilensteine, aber Aufgaben), stehen nach der Migration auf
  „Erledigte Aufgaben“ – ihre Anzeige ändert sich nicht.

### 9.1 Datenmodell (Migration `organisation/0016_project_goals_progress`)

| Feld | Bedeutung |
| --- | --- |
| `PersonalProject.status` | zusätzlich `PLANNED` („Geplant“ = noch nicht begonnen) |
| `motivation`, `success_criteria` | Text (je höchstens 2 000 Zeichen); im Detail nur bei Zielen sichtbar |
| `progress_mode` | `MILESTONES` (Standard) · `WEIGHTED` · `METRIC` · `TASKS` · `MANUAL` |
| `metric_unit`, `metric_start`, `metric_target`, `metric_current` | Messwert (Dezimal, 2 Stellen); Start fehlt = 0; Ziel = Start wird abgelehnt |
| `manual_progress`, `manual_progress_at` | Schätzung 0–100 (Datenbank-Constraint) und Zeitpunkt, vom Server gesetzt |
| `goal` | eigenes, nicht archiviertes Ziel; `SET_NULL` beim Löschen des Ziels |
| `Milestone.weight` | 1–10, Standard 1; zählt nur bei `WEIGHTED` |

API: dieselben Endpunkte (`projects/`, `milestones/`), zusätzliche Felder plus `goal_id`, `goal_title` und im
`progress`-Objekt `basis`, `weight_total`, `weight_done`, `manual_at`. Fremde oder archivierte Ziele verhalten sich wie
nicht vorhanden (400 am Feld), fremde Projekte bleiben 404.

### 9.2 Fortschritt – Regeln und Beispiele

Immer **genau eine Quelle** (`organisation/services.py › project_progress`, gespiegelt in
`shared/project-logic.ts › progressFrom/progressOf` und in der Demo). Ohne passende Grundlage: `progress = null` –
leerer Balken, kein Prozentwert für Bildschirmleser, ein Satz, was fehlt. Nie 0 % als Ersatz.

| Art | Rechnung | Beispiel | Ergebnis |
| --- | --- | --- | --- |
| Erledigte Meilensteine | erledigte ÷ alle | „Umzug“: 2 von 5 Meilensteinen erledigt | **40 %** – egal, wie viele Aufgaben erledigt sind |
| Gewichtete Meilensteine | Gewicht der erledigten ÷ Gesamtgewicht | Angebote (1, erledigt), Umbau (6), Abnahme (3, erledigt) | 4 ÷ 10 = **40 %** (ungewichtet wären es 67 %) |
| Messwert, aufwärts | (aktuell − Start) ÷ (Ziel − Start) | Notgroschen 0 → 6 000 €, jetzt 2 250 € | **38 %** |
| Messwert, abwärts | dieselbe Formel | 80 kg → 72 kg, jetzt 76 kg | (76 − 80) ÷ (72 − 80) = **50 %** |
| Messwert, Grenzen | begrenzt auf 0–100 | 0 → 10 km, jetzt 12 km · 10 → 20, jetzt 5 | **100 %** · **0 %** |
| Erledigte Aufgaben | erledigte Hauptaufgaben ÷ alle Hauptaufgaben (ohne Unteraufgaben, ohne archivierte) | 1 von 2 erledigt; eine wird wieder geöffnet | 50 % → **0 %** |
| Selbst eingeschätzt | gespeicherter Wert | „Spanisch A2“: 40 | **40 % · geschätzt**, „Selbst eingeschätzt am … – nicht berechnet“ |
| ohne Grundlage | – | Meilensteine gewählt, aber keine; Messwert ohne Ziel oder ohne aktuellen Wert; Aufgaben gewählt, aber keine; Schätzung leer | **nicht messbar** + Hinweis |

Aufgaben zählen nur, wenn „Erledigte Aufgaben“ gewählt ist. Wechselt man die Art, bleibt alles andere gespeichert
(Messwert, Schätzung, Gewichte) und zählt wieder, sobald man zurückwechselt.

### 9.3 Status und Übergänge

| von → | Geplant | Aktiv | Pausiert | Abgeschlossen | Abgebrochen |
| --- | --- | --- | --- | --- | --- |
| Geplant | – | ja („Beginnen“) | – | – | ja |
| Aktiv | ja („Auf später verschieben“) | – | ja | ja | ja |
| Pausiert | – | ja („Fortsetzen“) | – | ja | ja |
| Abgeschlossen | – | ja („Wieder aufnehmen“) | – | – | – |
| Abgebrochen | ja | ja | – | – | – |

- Neu angelegt wird **geplant** oder **aktiv** (Dialog: „Erst geplant“), nie gleich fertig.
- Abschließen setzt `completed_at`, Wiederaufnehmen löscht es; Meilensteine und Schätzung bleiben unverändert.
- Ein erreichtes oder überschrittenes Zieldatum schließt **nie** ab – auch nicht bei 100 % (Test
  `test_passing_the_target_date_never_completes_a_goal`). Überfällig gilt nur für Aktiv und Pausiert.
- Fristen im Kalender (Phase 09) kommen weiter nur von aktiven Vorhaben; geplante noch nicht.
- Archivieren geht aus jedem Status, macht nur lesbar und entfernt aus allen Ansichten außer „Archiv“.

### 9.4 Oberfläche

- Ansicht **Geplant** zwischen Aktiv und Alle; Reihenfolge: aktiv, pausiert, geplant, abgeschlossen, abgebrochen.
- Karte: Fortschritt nach Art („2.250 / 6.000 €“, „40 % · geschätzt“, „nicht messbar“), Zeile „Für Ziel …“.
- Detail: „Fortschritt messen“ (Art mit Erklärung; Messwert-Felder oder Schätzung), bei Zielen Motivation und
  Erfolgskriterien, Gewicht „×n“ an Meilensteinen (nur bei gewichteter Art, im Bearbeiten 1–10), „Dient dem Ziel“ in
  den Eckdaten, Karte „Projekte zu diesem Ziel“ (öffnet das Projekt). Zahlen deutsch („3.000,50“), Unsinn wird am Feld
  abgelehnt. Übersicht: dieselbe Fortschrittsanzeige im Block „Projekte & Ziele“.

### 9.5 Verknüpfungen

Neu: Projekt ↔ **Termin** („relevante Termine“) und Projekt ↔ **Haushaltsaufgabe** (z. B. Wartung eines
Haushaltsprojekts), beide `RELATED_TO` über die Connection Engine (`docs/CONNECTION_ENGINE.md`). Weiter: Reise,
Sparziel (z. B. Ziel „Notgroschen“ ↔ Sparziel), Notiz. Der ursprüngliche Bereich bleibt Eigentümer; das Projekt
verweist nur. Lernziele laufen über Meilensteine oder einen Messwert (z. B. Lektionen, Vokabeln).

### 9.6 Tests (14.12.2026)

| Ebene | Datei | Inhalt |
| --- | --- | --- |
| Backend | `organisation/test_planner_goals.py` (38) | Anlegen mit Motivation/Kriterien/Messwert, nur geplant/aktiv beim Anlegen, keine Doppelzählung, Gewichte (Rechnung + 1–10), Messwert (7 Fälle inkl. abwärts, Grenzen, fehlend), Ziel = Start abgelehnt, „nicht messbar“ für alle fünf Arten, Aufgaben nur auf Wahl + Wiedereröffnung, Schätzung (Grenze, Zeitpunkt, leeren), Migration erhält Aufgaben-Fortschritt, 10 Statusübergänge, Zieldatum schließt nie ab, Wiederaufnehmen, Ziel-Zuordnung (fremd, archiviert, kein Ziel, sich selbst, Ziel→Ziel, Ziel mit Projekten nicht umwandeln, Löschen löst), Ziel zählt Projekte nicht, Archiv nur lesbar, Projekt ↔ Termin, Isolation |
| Backend | `connections/tests/test_matrix.py` | die zwei neuen Paare automatisch (anlegen beidseitig, fremd abgelehnt) |
| Unit | `shared/project-logic.spec.ts` | Ansicht Geplant, eine Quelle, Gewicht, Messwert (auch abwärts, Grenzen), Schätzung gekennzeichnet, Server-Wert gilt, Übergänge |
| Unit | `projects/org-projects.spec.ts` (+4) | Motivation/Kriterien speichern, Projekte eines Ziels öffnen, Messwert deutsch/ungültig, „Noch nicht messbar“ ohne `aria-valuenow`, Schätzung gekennzeichnet, Gewicht-Marken, „Beginnen“ |
| E2E | `e2e/planner-projects.spec.ts` (+1, axe erweitert) | Messwert ändern und ablehnen, Art auf Schätzung, Geplant-Ansicht, Beginnen, Projekt dient Ziel; axe zusätzlich am Ziel-Detail (390/1440, hell/dunkel) |

Nebenbei behoben: `e2e/planner-calendar.spec.ts` klickte dienstags um 15 Uhr auf den Demo-Zeitblock von heute
(datumsabhängig rot) – der Test nimmt jetzt einen anderen Tag.
