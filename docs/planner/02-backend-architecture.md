# Lumiknot Planner – Phase 02: Backend & Data Foundation

Stand: 08.12.2026 · Grundlage: `00-masterprompt.md`, `01-existing-system-audit.md` · Bereich: `backend/organisation`
(technisch weiter „Organisation“, Produktname „Planner“). Diese Phase legt nur das Fundament: Modelle, Regeln, API und
Tests. Neue Oberflächen gibt es noch nicht. Einzige Frontend-Änderung: die Verbindungsart `PROJECT` ist als Typ
eingetragen, damit bestehende Verbindungsdialoge nicht brechen.

## 1. Entscheidungen

| Thema | Entscheidung | Begründung |
|---|---|---|
| Keine Parallelmodelle | Bestehende Modelle `PersonalEvent`, `PersonalTask`, `PersonalNote` wurden erweitert, nicht ersetzt. Kalender bleiben `SharedCalendar` (+ privat = `calendar=None`), Kategorien bleiben `PersonalEvent.category`. | Bestehende Daten, Freigaben, Abos und Verbindungen funktionieren weiter. |
| Projekte und Ziele | Ein Modell `PersonalProject` mit `kind = PROJECT \| GOAL`. Geldziele bleiben `finanzen.SavingsGoal` und werden nur über die Connection Engine verknüpft (`PROJECT ↔ SAVINGS_GOAL`). | Ziele und Projekte haben dieselbe Struktur (Status, Zeitraum, Meilensteine). Kein zweites Sparziel-Modell. |
| Wiederholungen | Eigene RFC-5545-Teilmenge in `core/rrule.py`, aus dem bestehenden Abo-Code herausgelöst und erweitert. Keine neue Abhängigkeit (`python-dateutil` ist nicht installiert). | Ein Code-Pfad für Abos und eigene Termine. Begrenzte, prüfbare Teilmenge statt einer vollen Bibliothek. |
| Zeit | Zeitpunkte in UTC (`USE_TZ`). `PersonalEvent.timezone` (IANA, Standard `Europe/Berlin`) ist die Zone, in der ein Termin gedacht ist; Serien behalten dort ihre Uhrzeit. | Sommerzeit verschiebt eine Serie nicht. |
| Ganztägig | `start_date`/`end_date` (lokale Daten, Ende einschließlich) sind die Quelle. `starts_at`/`ends_at` bleiben als Mitternacht dieser Tage in der Termin-Zone erhalten. | Alter API-Vertrag bleibt gültig. Ein Geburtstag ist in jeder Zone am selben Tag. |
| Nicht vorhandene und doppelte Uhrzeiten | `ZoneInfo` mit `fold=0`, also RFC 5545 § 3.3.5: In der Lücke (z. B. 29.03. 02:30) gilt der Offset vor der Lücke (02:30 MEZ = 03:30 MESZ). Bei Doppelung (25.10. 02:30) zählt das erste Auftreten (MESZ). | Eindeutig, standardkonform, getestet. |
| Keine unbegrenzte Erzeugung | Vorkommen werden nur für ein angefragtes Fenster berechnet; höchstens 1000 je Serie und 5000 Rechenschritte. Ohne `COUNT` wird zum Fenster vorgespult. `COUNT` ≤ 1000, `INTERVAL` ≤ 999. Zeitraum-Abfragen höchstens 400 Tage (unverändert). Es werden nie Datensätze je Vorkommen angelegt. | Schutz vor Speicher- und Rechen-Ausreißern. |
| Ausnahmen | `EventException` mit `original_start` (berechneter Beginn, UTC) entspricht EXDATE (`cancelled`) bzw. RECURRENCE-ID (geänderte Felder; `null` = wie die Serie). | Einzelne Vorkommen ändern, ohne die Serie zu kopieren. |
| „Dieses und alle folgenden“ | `POST events/{id}/split/`: Die alte Serie bekommt `UNTIL` (ein `COUNT` wird aufgeteilt, die Gesamtzahl bleibt), die neue beginnt am Vorkommen. Freigaben werden kopiert, spätere Ausnahmen wandern mit. Alles in einer Transaktion. | Üblicher Kalender-Ablauf (RFC 5545 kennt kein „THISANDFUTURE“ für Speicherung). |
| Konkurrierende Änderungen | Feld `version` an allen veränderbaren Planner-Objekten. Wer `version` mitschickt, ändert nur, wenn sie aktuell ist, sonst **409** mit `current_version` (Zahl). Ohne `version` gilt weiter „letzte Änderung gewinnt“. Prüfung mit Zeilensperre (`select_for_update`). | Optimistisches Sperren ohne Bruch des bisherigen Vertrags. |
| Archiv | `archived_at` an Aufgaben, Notizen, Listen, Ordnern und Projekten; Aktionen `archive`/`restore`. Listen zeigen ohne Angabe nur Aktives. | Nichts geht durch Aufräumen verloren. |
| Löschregeln | Projekt löschen: Meilensteine weg, Aufgaben und Notizen bleiben ohne Projekt (`SET_NULL`). Liste oder Ordner löschen: Einträge bleiben ohne Liste/Ordner. Schlagwort löschen: nur die Zuordnung verschwindet. Hauptaufgabe löschen: Unteraufgaben mit (`CASCADE`). Serie löschen: Ausnahmen und Erinnerungen mit. | Nutzerinhalte überleben das Löschen von Strukturen. |
| Freitext-Projekt | `PersonalTask.project` (Text) bleibt eine Version lang als Altfeld. Quelle ist `project_ref`; der Text wird beim Speichern auf den Projekttitel gesetzt. Schickt ein alter Client nur Text, wird ein gleichnamiges eigenes Projekt (ohne Groß/Klein) genutzt oder angelegt, in derselben Transaktion wie die Aufgabe. | Bestehende Clients (Heute, Aufgabenliste) funktionieren unverändert. |
| Erinnerungen | Nur Daten und Berechnung (`due_at`). Ein Versand kommt in einer späteren Phase. Aufgaben ohne Uhrzeit: 09:00 `Europe/Berlin`. | Fundament ohne neuen Dienst oder Hintergrundprozess. |
| Fehlerformat | Unverändert DRF: `{"feld": ["Meldung"]}` bzw. `{"detail": "…"}`, deutsche Meldungen. 409 ergänzt `current_version`. | Bestehende Fehleranzeige im Frontend greift weiter. |
| Pagination | Nur auf Wunsch (`?page=`/`?page_size=`, höchstens 200). Ohne diese Parameter bleibt die Antwort eine Liste. | Bestehender Listen-Vertrag bleibt. |

## 2. Datenmodell

Alle Modelle in `backend/organisation/models.py`. IDs sind fortlaufende Primärschlüssel (stabil, nie wiederverwendet).

### Erweitert

| Modell | Neue Felder | Neue Regeln (Datenbank) |
|---|---|---|
| `PersonalEvent` | `rrule` (500), `timezone`, `start_date`, `end_date`, `version` · `recurrence` kennt zusätzlich `custom` | `end_date ≥ start_date`; `rrule` nur und immer bei `recurrence='custom'`; Index `(owner, recurrence)` |
| `PersonalTask` | `project_ref` → Projekt, `task_list` → Liste, `parent` → Hauptaufgabe (eine Ebene), `tags` (M2M), `position`, `archived_at`, `version` | Aufgabe ≠ eigene Hauptaufgabe; Indizes `(owner, archived_at)`, `(parent, position)` |
| `PersonalNote` | `folder` → Ordner, `project_ref` → Projekt, `tags` (M2M), `archived_at`, `version` | Index `(owner, archived_at)` |

### Neu

| Modell | Zweck | Wichtige Regeln |
|---|---|---|
| `EventException` | Ausnahme eines Vorkommens | eindeutig `(event, original_start)`; `ends_at ≥ starts_at` |
| `TaskList` | Aufgabenliste | Name je Person eindeutig unter den aktiven (ohne Groß/Klein) |
| `Tag` | Schlagwort für Aufgaben und Notizen | Name je Person eindeutig (ohne Groß/Klein), führendes `#` wird entfernt |
| `NoteFolder` | Notizordner (eine Ebene) | Name je Person eindeutig unter den aktiven |
| `PersonalProject` | Projekt oder Ziel | `target_date ≥ start_date`; `completed_at` genau dann gesetzt, wenn `status = COMPLETED` |
| `Milestone` | Meilenstein eines Projekts | gehört über das Projekt der Person; bleibt bei seinem Projekt |
| `Reminder` | Erinnerung an Termin oder Aufgabe | genau ein Ziel; Vorlauf ≤ 4 Wochen; je Ziel und Person jeder Vorlauf nur einmal |

### Status

- Aufgabe (seit Phase 06, `06-tasks.md` § 2): `OPEN → IN_PROGRESS | DONE | ARCHIVED`, `IN_PROGRESS → OPEN | DONE |
  ARCHIVED`, `DONE → REOPENED | ARCHIVED`, `REOPENED → IN_PROGRESS | DONE | ARCHIVED`; Archiviert nur über
  Wiederherstellen. `DONE → OPEN` per PATCH wird `REOPENED`. Ungültig: 400 `status`.
- Projekt/Ziel: `ACTIVE ⇄ PAUSED`, beide `→ COMPLETED | CANCELLED`, abgeschlossen oder abgebrochen `→ ACTIVE`.
  `completed_at` setzt und leert der Server.
- Fortschritt (`progress`) wird nie gespeichert: Meilensteine, wenn es welche gibt, sonst nicht archivierte
  Hauptaufgaben.

### Domain-Verweise

`ObjectType.PROJECT` in der Connection Engine (`connections/registry.py`): sichtbar sind eigene, nicht archivierte
Projekte. Neue Paare `PROJECT ↔ TRIP` („Gehört zusammen“) und `PROJECT ↔ SAVINGS_GOAL` („Finanziert durch“). Demo,
Matrix-, Vertrags- und Spiegeltests sind nachgezogen (jetzt 16 Paare).

## 3. API (`/api/v1/organisation/`)

Alle Endpunkte: angemeldet, `Cache-Control: private`, nur eigene Daten (Termine zusätzlich wie bisher über gemeinsame
Kalender und Freigaben).

| Route | Methoden | Filter / Besonderes |
|---|---|---|
| `events/` | wie bisher + `POST {id}/split/` | neue Felder `rrule`, `timezone`, `start_date`, `end_date`, `version`. Zeitraum (`?start&end&tz`) liefert je Vorkommen zusätzlich `original_start`, `exception_id`, bei ganztägig `start_date`/`end_date`; Ausnahmen sind angewendet. |
| `event-exceptions/` | CRUD | `?event=`. Lesen: sichtbare Serien; schreiben: nur mit Bearbeitungsrecht (sonst 403). `original_start` muss ein echtes Vorkommen sein. Löschen stellt das Vorkommen wieder her. |
| `tasks/` | wie bisher + `archive`/`restore` | neu `project_id`, `list_id`, `parent_id`, `tag_ids`, `subtasks {total, done}`, `position`, `archived_at`, `version`. Filter `?project= &list= &tag= &parent=<id>\|none &priority= &archived=1\|all &search= &ordering= &page= &page_size=` |
| `notes/` | wie bisher + `archive`/`restore` (Phase 07: + `export`) | neu `folder_id`, `project_id`, `tag_ids`, `archived_at`, `version`; Phase 07: `body_format` und Prüfung des Inhalts (`docs/planner/07-notes.md` § 2, § 5). Filter `?folder=<id>\|none &project= &tag= &pinned=1 &archived= &search= &ordering= &page=` |
| `task-lists/` | CRUD + `archive`/`restore` | `open_task_count`; `?search= &ordering= &archived=` |
| `tags/` | CRUD | `?search= &ordering=` |
| `note-folders/` | CRUD + `archive`/`restore` | `note_count`; `?search= &ordering= &archived=` |
| `projects/` | CRUD + `archive`/`restore` | `progress`; Phase 08: `next_milestone`, archivierte nur lesbar. `?kind= &status= &archived= &search= &ordering= &page=` |
| `deadlines/` | GET (Phase 09) | `?start= &end=` (Pflicht, ≤ 400 Tage): Zieldaten laufender Projekte und offene Meilensteine, berechnet, nur lesend (`services.project_deadlines`) |
| `milestones/` | CRUD + `reorder` (Phase 08) | `?project=`; `done` (schreiben) setzt `done_at`; `POST reorder/ {project_id, ids}`; im archivierten Projekt gesperrt |
| `reminders/` | CRUD | `?event= &task=`; `due_at` (nächster Zeitpunkt, UTC) |

Versionsprüfung: `PATCH/PUT` mit `"version": n` sowie `archive`, `restore` und `split` mit `version` im Body.

**Isolation:** Verweise im Body (`project_id`, `list_id`, `parent_id`, `tag_ids`, `folder_id`, Meilenstein-`project_id`,
Erinnerungs-`task_id`) lösen nur gegen eigene Objekte auf (`OwnedRelatedField`). `event_id` löst gegen sichtbare
Termine auf. Eine fremde ID ergibt dieselbe Meldung „Nicht gefunden.“ wie eine nicht vorhandene. Detail-Routen
fremder Objekte geben 404. Archivierte Projekte, Listen und Ordner lassen sich nicht neu zuweisen. Erinnerungen an
Terminen gemeinsamer Kalender gehören der Person, die sie setzt; andere Mitglieder sehen sie nicht.

**Datenexport (DSGVO):** `datenexport/export.py` exportiert alle neuen Modelle samt Schlagwort-Zuordnungen in
`organisation.json`. **Rechte-Matrix:** alle neuen Detail-Endpunkte sind in `core/test_permission_matrix.py`
eingetragen, mit Verweis auf ihre Tests.

## 4. Migrationen

| Migration | Inhalt | Art |
|---|---|---|
| `organisation/0010_planner_foundation` | 7 neue Tabellen, 26 neue Felder (alle nullable oder mit Standard), 11 Indizes, 14 Constraints; `recurrence`-Auswahl um `custom` erweitert | additiv, schema-only |
| `organisation/0011_planner_data` | Ganztägige Termine bekommen `start_date`/`end_date` aus `starts_at`/`ends_at` (Europe/Berlin). Freitext-Projekte werden je Person und Text (ohne Groß/Klein, Leerzeichen getrimmt) zu `PersonalProject`, Aufgaben verweisen darauf. Der Text bleibt unverändert. | Daten, nur ergänzend |
| `connections/0010_object_type_project` | `PROJECT` in die Auswahl und die Check-Constraints der Verbindungen | additiv |

Rückweg: `0011` rückwärts leert nur die neuen Felder. `0010` rückwärts entfernt die neuen Tabellen, und damit in der
neuen API angelegte Projekte, Listen, Schlagwörter, Ordner, Ausnahmen und Erinnerungen. Vor einem Rückweg sichern.
Getestet nur auf Testdatenbanken (pytest, PostgreSQL bzw. SQLite im Full-Stack-Lauf), nie auf Entwicklungs- oder
Produktivdaten.

## 5. Tests

Neu:

| Datei | Tests | Inhalt |
|---|---|---|
| `organisation/test_planner_rrule.py` | 18 | Normalisierung, ungültige Regeln, Sommerzeit (Uhrzeit bleibt), Lücke und Doppelung, COUNT ab Serienbeginn, UNTIL inklusiv in UTC, `-1FR`, Monatsende, 29. Februar, Begrenzung und Vorspulen |
| `organisation/test_planner_calendar.py` | 17 | ganztägig in drei Zonen, alter Vertrag, Validierung, eigene Regeln, DB-Constraint, alte Serie begrenzt, Ausnahmen (absagen, verschieben, Eindeutigkeit, fremd), Split (mit COUNT, Version, fremd), 409, Lese- und Bearbeitungsrecht in gemeinsamen Kalendern |
| `organisation/test_planner_api.py` | 19 | Projekte (CRUD, Fortschritt, Status, Filter, Archiv, Constraint, Löschregeln), Freitext-Projekt, keine verwaisten Projekte bei Fehlern, Listen, Tags, Filter, Suche, Pagination, Unteraufgaben, Status, Versionen, Notizen, Erinnerungen, Isolation aller Verweise und Detail-Routen |
| `organisation/test_planner_migration.py` | 1 | 0011 vorwärts (Daten, Projekte je Person, Text unverändert), rückwärts, wieder vorwärts |

Angepasst (erwartete Folgen von `PROJECT`): `connections/tests/test_connections.py`, `test_matrix.py`,
`test_registry_contract.py`, Frontend `demo-connections-api.spec.ts`.

Ergebnisse vom 08.12.2026 (echte Läufe):

- `pytest -q` (gesamtes Backend, Testdatenbank): **2016 bestanden**, 0 fehlgeschlagen (395 s).
- `manage.py check`: keine Probleme. `makemigrations --check --dry-run`: keine Änderungen.
- Frontend: `check:architecture`, `check:brand`, `check:docs` ohne Befund. `ng test`: 114 Dateien, 821 Tests bestanden.
  `ng build`: erfolgreich, damals mit Warnung „initial bundle 514,19 kB > Budget 512 kB“ (behoben in § 7).
- Playwright (chromium): `connections-v2`, `connections`, `connections-demo`, `organisation`: 41 bestanden.
  Full-Stack (frische SQLite, migriert 0010/0011/connections 0010): `kernablauf`, `erstnutzer`: 13 bestanden.

## 6. Offene Punkte und Grenzen

- **Keine Oberflächen** für Projekte, Listen, Schlagwörter, Ordner, Ausnahmen, Split und Erinnerungen (ab Phase 03).
  Die Verbindung „Projekt“ zeigt bis dahin in den Dialogen nur Projekte, die aus Freitext entstanden sind. In der Demo
  gibt es noch keine Demo-Projekte, die Auswahl ist dort leer.
- **Kein Versand von Erinnerungen** (späterer Phase, braucht Hintergrundjob).
- **RRULE-Teilmenge:** `FREQ` DAILY/WEEKLY/MONTHLY/YEARLY mit `INTERVAL`, `COUNT`, `UNTIL`, `BYDAY` (mit Rang),
  `BYMONTHDAY`, `BYMONTH`, `BYSETPOS`, `WKST`. Nicht: `BYHOUR`/`BYMINUTE`/`BYWEEKNO`/`BYYEARDAY`, Unter-Tages-Frequenzen,
  `RDATE`. Unbekannte Teile lehnt die API ab (Abos ignorieren sie wie bisher).
- Erledigt am 09.12.2026: Ausnahmen bei Serienänderung, Zeitzone der Aufgaben, Rate-Limits, Start-Bundle (§ 7).
- Das Freitextfeld `PersonalTask.project` soll nach der Umstellung der Oberfläche entfallen (eigene Migration, nach
  Freigabe).

## 7. Verfeinerungen (09.12.2026)

Die vier offenen Punkte aus § 6 sind umgesetzt, weiterhin ohne neue Oberfläche.

| Punkt | Umsetzung | Ort |
|---|---|---|
| **Ausnahmen bei Serienänderung** | Ändert eine Bearbeitung Beginn, Zeitzone, Ganztägig, Startdatum oder Regel, wandern die Ausnahmen mit: ihr Schlüssel verschiebt sich um dieselbe Ortszeit-Spanne (andere Uhrzeit, anderes Startdatum, andere Zone bei gleicher Ortszeit). Passt der verschobene Schlüssel nicht, bleibt der alte, wenn er noch ein Vorkommen ist (z. B. Regel „Mo + Mi“ → „Mo“). Sonst entfällt die Ausnahme; die Antwort meldet dann `dropped_exceptions: n`. Ohne Wiederholung entfallen alle Ausnahmen. Ausdrücklich verschobene Zeiten (`starts_at`/`ends_at` der Ausnahme) bleiben unverändert, IDs bleiben erhalten. Alles in der Transaktion der Änderung. | `services.realign_exceptions`, `EventViewSet.perform_update` |
| **Zeitzone der Aufgaben** | Neues Feld `PersonalTask.timezone` (IANA, Migration `0012_task_timezone`, Bestand = `Europe/Berlin`). Beim Anlegen gilt die Zone aus dem Body, sonst `?timezone=` der Anfrage (das Frontend schickt die Browser-Zone mit), sonst Berlin. Das Weiterrücken wiederkehrender Aufgaben und die 09:00-Erinnerung rechnen in dieser Zone; `tasks/?overdue=1` nimmt „heute“ aus `?timezone=` (wie `today/` und `summary/`). | `models.py`, `serializers.py`, `views.py`, `services.complete_task`, `services.reminder_due_at`, `organization-api.service.ts` |
| **Rate-Limits (Audit R2)** | `organisation_write` (120/min je Person, `RATE_LIMIT_ORGANISATION_WRITE`) für alle schreibenden Anfragen auf Terminen, Aufgaben, Notizen, Dateien, Listen, Schlagwörtern, Ordnern, Projekten, Meilensteinen, Erinnerungen, Ausnahmen und gemeinsamen Kalendern; Lesen bleibt frei. `organisation_import` (20/h je Person, `RATE_LIMIT_ORGANISATION_IMPORT`) zusätzlich für den ICS-Import (auch Vorschau). Kalender-Abos behalten ihr eigenes Limit. Überschreitung: 429 wie überall. | `organisation/throttling.py`, `config/settings.py` |
| **ICS-Import** | Ganztägige Importe bekommen jetzt `start_date`/`end_date` (vorher übersprang `bulk_create` die Ableitung). Dubletten gegen den Bestand: eine Abfrage für alle Zeilen statt einer je Zeile. | `EventViewSet.import_events` |
| **Start-Bundle** | Ursache: Das app-weite Einladungsfenster war fest in `app.html` eingebunden und zog Angular Forms, Auswahlfeld und Modal in das Start-Bundle. Es lädt jetzt per `@defer (when inviteModal.isOpen())` erst beim ersten Öffnen. Start-Bundle: **514,19 → 423,77 kB** (übertragen 137,70 → 117,46 kB), keine Budget-Warnung mehr. | `app.html`, `app.ts`, `app.spec.ts` |

Tests: `organisation/test_planner_refinements.py` (14: Ausnahmen bei Uhrzeit-, Datums-, Zonen- und Regeländerung,
Ende der Wiederholung, unbeteiligte Änderungen, Tausch ohne Constraint-Verletzung; Zone beim Anlegen, `overdue` je
Zone, Weiterrücken, Erinnerung; Import- und Schreib-Limit je Person, Lesen frei; Import mit ganztägigen Daten und einer
Dubletten-Abfrage), Frontend `app.spec.ts` (Einladung lädt erst beim Öffnen).

Ergebnisse vom 09.12.2026 (echte Läufe):

- Backend `pytest -q` (Testdatenbank): **2030 bestanden**, 0 fehlgeschlagen (402 s). `manage.py check` ohne Befund, `makemigrations --check` ohne Änderungen.
- Frontend: `check:architecture`, `check:brand` ohne Befund; `ng test`: 114 Dateien, 822 Tests bestanden; `ng build`
  ohne Warnung (423,77 kB).
- Playwright (chromium): `organisation`, `organisation-import`, `household-people`, `shared-calendars`: 32 bestanden.
  Full-Stack (frische SQLite, inkl. Migration 0012): `kernablauf`, `erstnutzer`: 13 bestanden.
- Das Einladungsfenster mit eigenem Konto ist nur im Komponententest geprüft (die Demo zeigt den Knopf nicht, kein
  E2E-Test öffnet es).

