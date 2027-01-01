# Planner Phase 06 – Persönliche Aufgaben

Stand 10.12.2026. Grundlage: `00-masterprompt.md`, `02-backend-architecture.md` (Modelle, Rechte), `03-design-system.md`
(Planner-Bausteine), `04-overview.md`, `05-calendar.md`. Die Aufgaben sind der dritte Reiter der Organisation
(`/organisation?tab=tasks`). Phase 06 baut ihn zu einer vollwertigen persönlichen Aufgabenverwaltung aus – ohne neuen
globalen Bereich. Funktional orientiert an Linear, Superlist und TickTick; gestalterisch ruhige Listen statt Karten.

Code:

- Frontend `frontend/src/app/features/organization/tasks/` – `org-tasks.*` (Ansichten, Listen, Schnellerfassung, Filter,
  Mehrfachauswahl, Ziehen), `org-task-details.ts` (Unteraufgaben, Zeitblöcke, Erledigt-Verlauf im Formular); Logik ohne
  Angular in `shared/task-logic.ts`; Zeile `shared/ui/planner-task-row.ts` (um Auswahl, Status-Wort, Zusatzangaben und
  Aktionsplatz erweitert); Formular, Rückmeldung mit „Rückgängig“ und Kalender-Zeitblöcke in `organization.ts`.
- Backend `backend/organisation/` – Modelle `PersonalTask`, `TaskCompletion`, `TaskTimeBlock` (`models.py`), Übergänge,
  Erledigen, Archiv und Ansichten (`services.py`), `TaskViewSet` (`views.py`), `TaskTimeBlockViewSet`
  (`planner_views.py`), Serialisierer (`serializers.py`, `planner_serializers.py`), Push (`reminder_push.py`).
- Migrationen: `organisation/0014_task_management.py` (Schema + Datenschritt), `core/0027_planner_task_push.py`.

## 1. Ansichten und Navigation

Am Rechner links eine schmale Spalte, am Handy (≤ 900 px) eine wischbare Zeile über der Liste:

| Ansicht | Inhalt (nur Hauptaufgaben; Unteraufgaben stehen unter ihrer Aufgabe) |
|---|---|
| Inbox | aktiv, ohne Liste und ohne Projekt/Ziel – „noch nicht einsortiert“ |
| Heute | aktiv, fällig heute oder früher; Gruppen „Überfällig“ (rot) und „Heute“ |
| Anstehend | aktiv, fällig ab morgen; je Tag eine Gruppe („Morgen“, „Montag, 14. Dezember“) |
| Überfällig | aktiv, fällig vor heute |
| Alle Aufgaben | alle aktiven |
| Erledigt | Status Erledigt, nicht archiviert; gruppiert nach Erledigungstag |
| Archiv | archiviert (lädt erst beim Öffnen: `tasks/?archived=1`) |
| eigene Listen | Aufgaben der Liste (aktiv und erledigt) |

„Aktiv“ = Offen, In Bearbeitung oder Wiedereröffnet. Zahlen neben den Ansichten zählen aktive Aufgaben (Überfällig rot).
Ansicht und Sortierung merkt sich das Gerät (`localStorage`: `4io-org-aufgaben-ansicht`, `4io-org-aufgaben-sortierung`).
Der Server kennt dieselben Ansichten als `tasks/?view=inbox|today|upcoming|overdue|all|done|archive&timezone=…`
(`services.filter_task_view`); die Seite filtert im Browser, weil sie alle Aufgaben ohnehin für Zähler und Übersicht lädt.

Mit `navigationV3` (01.01.2027) stehen Heute, Demnächst (Anstehend) und Alle vorn, die übrigen am Handy hinter „Mehr“. „Alle“ ist in
Überfällig, Heute, Demnächst und Ohne Datum gruppiert.

**Eigene Listen:** „Neue Liste“ legt eine Liste an (`task-lists/`); Menü je Liste: Umbenennen (in der Zeile), Liste
löschen (Rückfrage). Gelöschte Listen lassen ihre Aufgaben stehen – sie landen in der Inbox.

## 2. Statusmodell

| Von | Erlaubt nach |
|---|---|
| Offen (`OPEN`) | In Bearbeitung, Erledigt, Archiviert |
| In Bearbeitung (`IN_PROGRESS`) | Offen, Erledigt, Archiviert |
| Erledigt (`DONE`) | Wiedereröffnet, Archiviert |
| Wiedereröffnet (`REOPENED`) | In Bearbeitung, Erledigt, Archiviert |
| Archiviert (`ARCHIVED`) | – (nur über „Wiederherstellen“) |

- Ungültige Übergänge: 400 `status` mit deutscher Meldung („Von „Erledigt“ geht es nicht zu „In Bearbeitung“.“).
- Neue Aufgaben nur als Offen oder In Bearbeitung. `DONE → OPEN` per PATCH wird als `REOPENED` gespeichert, damit sichtbar
  bleibt, dass eine Aufgabe schon einmal erledigt war.
- **`completed_at`** setzt der Server beim Erledigen, leert es beim Wiedereröffnen. Archivieren setzt `archived_at` und
  Status Archiviert (Unteraufgaben folgen); Wiederherstellen gibt Erledigt zurück, wenn `completed_at` gesetzt ist, sonst
  Offen. Unteraufgaben, die mit der Hauptaufgabe archiviert wurden (gleiches `archived_at`), kommen mit zurück. Eine
  Unteraufgabe lässt sich nicht vor ihrer archivierten Hauptaufgabe wiederherstellen (400 `parent_id`).
- Datenschritt der Migration: bestehende erledigte Aufgaben bekommen `completed_at` aus `last_done_at` bzw.
  `updated_at`; bereits archivierte bekommen Status Archiviert. Rückwärts wird zurückgemappt.

Im Formular zeigt „Status“ nur den aktuellen Status und seine erlaubten Ziele (ohne Archiviert – dafür gibt es den
Knopf „Archivieren“). Der Haken in der Zeile erledigt aktive Aufgaben und öffnet erledigte wieder (Wiedereröffnet).

## 3. Wiederholung und einzelne Erledigungen

- Wiederholung wie bisher über `recurrence` (täglich, wöchentlich, monatlich, jährlich); eine wiederkehrende Aufgabe
  braucht ein Fälligkeitsdatum.
- **Erledigen** (`services.complete_task`) legt jedes Mal eine `TaskCompletion` an (`occurrence_date` = die erledigte
  Fälligkeit, `completed_at`, dazu der Stand davor: Status, Fälligkeit, `last_done_at`).
  - Einmalige Aufgabe: Status Erledigt, `completed_at` gesetzt.
  - Wiederkehrende Aufgabe: Fälligkeit rückt zum nächsten Termin, Status Offen, erledigte Unteraufgaben werden wieder
    offen. Sie erscheint nicht unter „Erledigt“; der Verlauf steht im Formular („Erledigt-Verlauf“, letzte zehn).
- **Rückgängig** (`tasks/{id}/uncomplete/`) nimmt die letzte Erledigung zurück und stellt Status, Fälligkeit und
  `last_done_at` exakt wieder her; ohne Erledigung 400.
- `tasks/{id}/completions/` listet den Verlauf (neueste zuerst).

## 4. Zeitblöcke (Time Blocking)

Vier Dinge bleiben getrennt: **Fälligkeit** (bis wann), **geschätzte Dauer** (`estimated_minutes`, 1 Min. bis 7 Tage),
**eingeplante Arbeitszeit** (Zeitblöcke) und **Erledigt-Status**.

- `TaskTimeBlock`: Aufgabe, Beginn, Ende (nach Beginn, höchstens 24 Std.), Zeitzone, Version. Eine Aufgabe kann beliebig
  viele Blöcke haben – die Aufgabe wird dabei nie kopiert.
- Löschen eines Blocks löscht nur den Block. Löschen der Aufgabe löscht ihre Blöcke (CASCADE).
- Blöcke archivierter Aufgaben erscheinen nicht im Kalender; neue Blöcke nur für aktive Aufgaben.
- `planned` an jeder Aufgabe: Anzahl, Minuten und nächster Block – in der Zeile als „~2 Std. · 1 Std. 30 Min. eingeplant“.
- Kalender: Blöcke laden mit dem sichtbaren Zeitraum (`task-blocks/?start&end&timezone`), erscheinen als eigene
  Einträge (helle Fläche, gepunkteter Rahmen, Vorlesetext „eingeplante Aufgabe, Aufgabe öffnen“), lassen sich wie
  Einzeltermine in 15-Min.-Schritten ziehen (`PATCH task-blocks/{id}/` mit `version`, 409 bei Konflikt) und öffnen per
  Klick die Aufgabe. Auch die Tagesagenda der Übersicht zeigt die Blöcke des Tages.
- Im Formular: Liste der Blöcke, „Einplanen“ mit Tag, Beginn und Dauer (Vorschlag: Schätzung), Entfernen mit Rückgängig.

## 5. Bedienung

- **Schnellerfassung** oben in jeder Ansicht (außer Erledigt/Archiv): „heute“, „morgen“, „übermorgen“, „!hoch“/„!!“,
  „!niedrig“, „#schlagwort“ (wird angelegt, falls neu), „~30m“/„~1,5h“. Erkannte Wörter zeigt die Zeile als Marken. Die
  Ansicht gibt Standardwerte mit (Liste; „Heute“ = heute fällig; „Anstehend“ = morgen); Wörter im Text gewinnen.
- **Schnelle Statusänderung:** Haken (mit kurzem Erledigt-Moment, ohne bei reduzierter Bewegung) und Menü je Zeile:
  In Bearbeitung, Heute erledigen, Auf morgen, Ohne Datum, Priorität, Zum Tagesfokus, Umbenennen, Archivieren
  (erledigt: Wieder öffnen; Archiv: Wiederherstellen, Endgültig löschen).
- **Inline:** Umbenennen direkt in der Zeile (Enter speichert, Esc bricht ab), Unteraufgaben im Formular abhaken,
  anlegen, löschen; Unteraufgaben in der Liste aufklappbar.
- **Suche, Filter, Sortierung:** Suche über Titel, Beschreibung, Projekt und Schlagwörter; Chips Hohe Priorität, In
  Bearbeitung, Wiederkehrend, Ohne Datum und je Schlagwort (alle aktiven müssen passen); Sortierung Empfohlen (In
  Bearbeitung → Fälligkeit → Priorität), Fälligkeit, Priorität, Titel, Zuletzt geändert, Eigene Reihenfolge.
- **Mehrfachauswahl** („Auswählen“): Erledigen, In Bearbeitung, Fällig (Heute, Morgen, Nächste Woche, Ohne Datum),
  Priorität, Liste, Archivieren, Löschen (Rückfrage). Im Auswahlmodus ersetzt das Auswahlkästchen den Haken, ein Klick
  auf die Zeile wählt aus.
- **Rückgängig** in der Rückmeldung der Seite für Erledigen, Statuswechsel, Feldänderungen (jede Aufgabe zurück auf ihren
  eigenen Stand), Archivieren/Wiederherstellen, Umbenennen, Reihenfolge und entfernte Zeitblöcke/Unteraufgaben.
  Endgültiges Löschen ist nicht umkehrbar und fragt deshalb vorher.
- **Ziehen nur als Ergänzung** (natives HTML5 am Rechner): Zeile auf eine Liste, „Inbox“, „Heute“, „Anstehend“ oder
  „Archiv“; in „Eigene Reihenfolge“ zwischen Zeilen. Jede Zieh-Aktion gibt es auch über Menü oder Pfeil-Knöpfe.
- **Detailansicht:** dasselbe Formular wie bisher, ergänzt um Liste, Projekt oder Ziel (`project_id`), geschätzte Dauer,
  Kategorie, Schlagwörter, Status nach Übergängen, Erinnerungen (wie im Kalender), Unteraufgaben, Zeitblöcke, Verlauf und
  „Archivieren“. Das alte Freitext-Projekt bleibt nur sichtbar, wenn eine Aufgabe noch eines hat.

## 6. Integration

- **Übersicht:** Tagesagenda mit Zeitblöcken; „Zum Tagesfokus“ aus dem Zeilenmenü (Tagesfokus nimmt nur aktive Aufgaben);
  Haken in der Übersicht öffnet erledigte Aufgaben als Wiedereröffnet.
- **Kalender:** Zeitblöcke als eigene Einträge (Abschnitt 4).
- **Projekte & Ziele:** `project_id` verbindet eine Aufgabe mit Projekt oder Ziel; der Fortschritt zählt weiter über den
  Server.
- **Connection Engine:** Verknüpfungshinweise in jeder Zeile (`connectionHints('TASK')`), Verbindungen im Formular;
  Untertitel archivierter Aufgaben „Archiviert“; Vorschläge und Reiseübersicht berücksichtigen nur aktive, nicht
  archivierte Aufgaben.
- **Erinnerungen:** Aufgaben-Erinnerungen werden jetzt per Push verschickt (`reminder_push.due_task_reminders`):
  Zeitpunkt = Fälligkeit (mit Uhrzeit, sonst 9 Uhr in der Zeitzone der Aufgabe) minus Vorlauf; nur für aktive,
  nicht archivierte Aufgaben; je Erinnerung und Fälligkeit genau einmal (`PushDelivery`-Schlüssel
  `task:<reminder>:<zeitpunkt>`), nach Verschieben der Fälligkeit erneut. Eigenes Thema „Aufgaben“ in den
  Push-Einstellungen (`UserPreference.push_tasks`, Standard an).

## 7. API-Verträge

Alle Endpunkte unter `/api/v1/organisation/`, nur eigene Daten (fremde IDs: 404 bzw. „Nicht gefunden.“).

| Endpunkt | Zweck |
|---|---|
| `GET tasks/?view=&timezone=` | Ansicht (s. Abschnitt 1); unbekannte Ansicht 400 |
| `GET tasks/?archived=1` | Archiv |
| `POST/PATCH tasks/` | neue Felder `estimated_minutes`, `category`, `list_id`, `project_id`, `tag_ids`, `parent_id`; nur lesbar `completed_at`, `planned` |
| `POST tasks/{id}/archive/`, `restore/` | Archivieren (mit Unteraufgaben) / Wiederherstellen |
| `POST tasks/{id}/uncomplete/` | letzte Erledigung zurücknehmen |
| `GET tasks/{id}/completions/` | Erledigt-Verlauf |
| `POST tasks/bulk/` | `{action, ids, changes}` oder `{action: 'update', items: [{id, changes}]}`; Aktionen `complete`, `uncomplete`, `reopen`, `start`, `archive`, `restore`, `delete`, `update`; höchstens 200; alles oder nichts (eine fremde ID → 404, eine ungültige → 400, nichts geändert); Antwort `{tasks, deleted}` |
| `GET/POST/PATCH/DELETE task-blocks/` | Zeitblöcke; Filter `?task=` oder `?start&end&timezone` (≤ 400 Tage); `task_id` nur beim Anlegen; `version` gegen Überschreiben |
| `GET/POST/PATCH/DELETE task-lists/`, `tags/` | Listen und Schlagwörter (seit Phase 02) |
| `GET/POST reminders/?task=` | Erinnerungen an Aufgaben (`task_id`, `minutes_before`) |

`update` in `bulk` darf `due_date`, `due_time`, `priority`, `list_id`, `project_id`, `category`, `status`, `tag_ids`,
`estimated_minutes`, `position` ändern – über denselben Serialisierer wie PATCH, also mit denselben Prüfungen.

## 8. Grenzen (bewusst)

- Drag-and-drop nur am Rechner und nur als Ergänzung; am Handy über Menüs.
- Keine eigenen Ansichtsfilter speichern („gespeicherte Filter“), keine Kanban-Ansicht.
- Die Schnellerfassung erkennt nur die genannten Wörter, keine Wochentage oder Uhrzeiten.
- Zeitblöcke kennen keine Wiederholung; wiederkehrende Aufgaben werden je Termin eingeplant.
- Haushaltsaufgaben bleiben eigene, gemeinsame Aufgaben (`ORGANISATION_V1.md`).

## 9. Tests (10.12.2026)

Läufe zum Abschluss der Phase (10.12.2026): `ng test` 898 bestanden; `ng build` ohne Warnungen;
`e2e/planner-tasks.spec.ts` 10/10 (mit `--repeat-each 2` 20/20); `organisation`, `connections-demo`,
`planner-overview` 30/30; `check:architecture`, `check:brand`, `check:docs` ohne Befund; `manage.py check` ohne Befund,
`makemigrations --check` ohne Änderungen; Backend-Gesamtlauf 699 bestanden, 1 Fehler im Datenexport (neue Felder) –
behoben und einzeln bestätigt. Gemeinsamer Gesamtlauf mit Phase 07: `07-notes.md` § 11.

## 10. Bewusst unverändert

- Kein neuer globaler Bereich, keine neue Farbe, kein neues Token, keine zweite Icon-Bibliothek, keine neue Abhängigkeit.
- Haushaltsaufgaben-Einblendung („Aus dem Haushalt“) unverändert.
- Projekte & Ziele und Notizen (Phase 07) nicht angefasst.
