# Planner Phase 09 – Zeitliche Koordination

> Fortsetzung am 17.12.2026: `09-cross-domain.md` (Finanzen, Haushalt und Reisen im Planner, Ausblenden, Konsistenzprüfung).

Stand 11.12.2026. Grundlage: `01-bestandsanalyse.md` § 5 Zeile 10 („Projekt ↔ Reise/Sparziel verknüpfen, Quellen in
Übersicht – über Connection Engine, keine Duplikate“), `08-projects.md` (Projekte & Ziele), `04-overview.md` (Übersicht),
`05-calendar.md` (Kalender), `docs/CONNECTION_ENGINE.md` (Paare, „passt dazu“).

**Auftrag und Annahmen:** Der Auftrag war „Starte Phase 09“. Auf Rückfrage gewählt: „Zeitliche Koordination“
(Plan-Zeile 10). Die Paare Projekt ↔ Reise und Projekt ↔ Sparziel gibt es seit Phase 02, das Verknüpfen im
Projekt-Detail seit Phase 08. Phase 09 bringt die **Zeit** der Projekte in Kalender und Übersicht und macht die
**Quellen** (Reise, Sparziel) dort sichtbar, wo man plant. Keine neuen Paare, kein neues Modell, keine Migration.

## 1. Was dazukommt

| Teil | Verhalten |
| --- | --- |
| Fristen im Kalender | Zieldaten laufender Projekte/Ziele und offene Meilensteine erscheinen als ganztägige, nur lesbare Einträge mit Fahne in Organisationsfarbe – im Monat, im Raster (Tag/Woche, Zeile „ganztägig“) und in der Agenda mit der Marke „Zieldatum · Projekt/Ziel“ bzw. „Meilenstein · ‹Projekt›“. Klick öffnet das Projekt-Detail. Eigene Herkunft **„Projekte & Ziele“** im Filter (neben Eigene, Gemeinsam, Aus Bereichen, Abos); sie gehören zu „Alle“ und „Nur meine“. |
| „Demnächst“ | statt nur der Zieldaten jetzt auch offene Meilensteine (30 Tage, ab morgen) mit Herkunft „Meilenstein · ‹Projekt›“; Klick öffnet das Projekt. Damit ist der offene Punkt aus `04-overview.md` § 6 erledigt. |
| Heute in der Agenda | Eine Frist von heute steht ganztägig in der Tagesagenda der Übersicht (dieselbe Quelle). |
| Quellen am Projekt | Projektkarte und Projekt-Block der Übersicht zeigen die verknüpfte **Reise** und das verknüpfte **Sparziel** als Marke (`app-link-hints`, Farbe des Bereichs, „verknüpft mit …“ für Screenreader). Aufgaben und Notizen stehen im Projekt selbst und erscheinen nicht als Marke. Ein Abruf für die ganze Liste (`connections/summary/`); nach dem Schließen des Details wird neu geladen, damit eine eben verknüpfte Reise sofort auf der Karte steht. |
| „Passt dazu“ | Beim Verknüpfen stehen passende Einträge oben: Projekt ↔ Reise bei gleichem Stichwort, Reisebezug im Titel (wie bei Sparzielen: „Urlaub vorbereiten“) oder Zieldatum bis 30 Tage vor der Reise; Projekt ↔ Sparziel bei gleichem Stichwort oder Zieldaten höchstens 30 Tage auseinander. Alles andere bleibt über die Suche erreichbar. |
| Demo | Projekte stehen jetzt im Demo-Katalog der Verknüpfungen (vorher ließ sich im Projekt-Detail der Demo nichts verknüpfen – beim Bau gefunden). „Umzug vorbereiten“ ist mit dem Sparziel „Wohnung“ verknüpft. |

## 2. Keine Duplikate – warum

Fristen werden **bei jedem Lesen berechnet** (`services.project_deadlines`) und nie als Termin gespeichert, wie die
abgeleiteten Einträge der Connection Engine V2. Folgen:

- Ändert sich ein Zieldatum oder wird ein Meilenstein abgehakt, verschoben oder gelöscht, stimmt der Kalender beim
  nächsten Laden – es gibt keine Kopie, die veralten oder doppelt stehen kann.
- Geändert wird immer am Projekt; der Kalendereintrag ist nur lesbar (`can_edit: false`).
- Pausierte, abgeschlossene, abgebrochene und archivierte Projekte bringen keine Fristen; erledigte Meilensteine und
  Meilensteine ohne Datum auch nicht.
- Reise und Sparziel bleiben in ihrem Bereich; das Projekt verweist nur über eine Verknüpfung darauf (Eigentum bleibt
  dort, `registry.py`).

## 3. Backend

| Änderung | Regel | Test |
| --- | --- | --- |
| `GET organisation/deadlines/?start&end` | beide Daten nötig, höchstens 400 Tage (`MAX_RANGE_DAYS`), sonst 400; nur eigene Projekte; `Cache-Control: no-store`. Antwort je Frist `{key, kind: PROJECT_TARGET\|MILESTONE, date, title, milestone_id, project_id, project_title, project_kind, project_color}`, nach Datum, Zieldatum vor Meilenstein, dann Projekt und Position. Zwei Abfragen, unabhängig von der Zahl der Projekte. | `test_planner_deadlines.py` (13) |
| `connections/relevance.py` | Projekt ↔ Reise und Projekt ↔ Sparziel wie in § 1; neue Frist `PROJECT_GOAL_DAYS = 30` | `test_relevance.py` (+2), `test_demo_mirror.py` (Frist im Spiegel) |

Unverändert: Modelle, Paare (`ALLOWED_PAIRS`), Rechte der Connection Engine (beide Seiten sichtbar), `summary/`.

## 4. Frontend

- `data/organization-api.service.ts`: `PlannerDeadline`, `DeadlineKind`, `deadlines(range)`, `PersonalEvent.deadline`.
- `data/demo-organization-api.ts`: `deadlines()` mit denselben Regeln wie der Server.
- `shared/project-logic.ts`: `deadlineEvent()` (Frist → Kalendereintrag, eigene ID-Spannen −800 000 / −900 000),
  `deadlineLabel()`, `projectSources()`.
- `shared/calendar-logic.ts`: Herkunft `projects`.
- `organization.ts`: lädt Fristen mit dem Kalenderzeitraum (Fehler bleiben still – der Kalender funktioniert ohne),
  Klick auf eine Frist öffnet das Projekt.
- `calendar/org-calendar.*`, `calendar/org-time-grid.*`: Fahne und Organisationsfarbe (`.is-deadline`).
- `today/org-today.*` und `shared/org-overview-logic.ts`: „Demnächst“ aus `deadlines`, Quellen im Projekt-Block.
- `projects/org-projects.*`: Quellen auf der Karte.
- `shared/features/connections/link-hints.ts`: optionaler `refresh` für `connectionHints`.
- `shared/features/connections/connection-relevance.ts`, `demo-connections-api.ts`: Regeln und Projekte im Katalog.

## 5. Design

Kein neues Token, kein neues Symbol (`flag` gab es). Fristen nutzen `--organization-accent` als Kategorie-Farbe
(`--cat`) und für die Fahne; die Projektfarbe steht als Punkt an der Kalendermarke (`cal-tag[data-color]`). Quellen
nutzen die bestehenden Bereichsmarken (`app-link-hints`). Keine neuen Flächen.

## 6. Barrierefreiheit

Fristen sind Knöpfe wie Termine; die Agenda sagt „– Projekt öffnen“, das Raster liest die Herkunft vor
(„Meilenstein · Umzug vorbereiten: Umzugsfirma gebucht“). Die Fahne ist `aria-hidden`. Quellen-Marken lesen
„verknüpft mit Wohnung“. axe ohne Verstöße bei 390/1440 px, hell und dunkel (Kalender und Übersicht).

## 7. Tests (11.12.2026)

| Ebene | Datei | Inhalt |
| --- | --- | --- |
| Backend | `organisation/test_planner_deadlines.py` (13) | Zieldaten + offene Meilensteine sortiert, nur laufende Projekte (4 Fälle), privat und nur angemeldet, Zeitraum Pflicht und begrenzt (5 Fälle), berechnet statt gespeichert, passende Sparziele zuerst + Verknüpfen über die Engine |
| Backend | `connections/tests/test_relevance.py` (+2), `test_demo_mirror.py` | Projekt ↔ Reise/Sparziel; Frist im Demo-Spiegel |
| Unit | `shared/project-logic.spec.ts` (+2), `shared/calendar-logic.spec.ts`, `today/org-today.spec.ts`, `data/demo-organization-api.spec.ts` (neu, 2), `connection-relevance.spec.ts` (+2), `demo-connections-api.spec.ts` (+1) | Kalendereintrag aus Frist, Quellen-Filter, Herkunft-Filter, „Demnächst“ mit Meilensteinen, Demo-Fristen wie der Server, Regeln, Projekte im Demo-Katalog |
| E2E | `e2e/planner-time-coordination.spec.ts` (10) | Kalender (Fahne, Herkunft-Filter, Klick ins Projekt), abgehakter Meilenstein verschwindet, Zieldatum genau einmal, Übersicht (Demnächst, Quellen-Marke), Reise verknüpfen → Karte, nachgebauter Server (Zeitraum, Fehler bleibt still), Handy 390 px, axe 390/1440 hell/dunkel |

Ergebnisse der Läufe: § 9.

## 8. Bewusst nicht in Phase 09

Keine Fristen pausierter Projekte, keine Erinnerungen/Benachrichtigungen zu Fristen (Erinnerungen werden in der App noch
nicht versendet, `04-overview.md` § 6), kein Ziehen von Fristen im Kalender (geändert wird am Projekt), keine
automatischen Verknüpfungen oder Vorschläge im Vorschlags-Kasten (nur Reihenfolge in der Auswahl), keine neuen Paare
(z. B. Projekt ↔ Haushaltsaufgabe), keine Anzeige der Projekte in Reise oder Sparziel außer dem bestehenden Abschnitt
„Verknüpft mit“. Phase 10/11 (Qualität und Abnahme) ist nicht begonnen.

## 9. Ergebnisse der Läufe (11.12.2026)

Alle Läufe auf Testdatenbanken bzw. gegen Demo und nachgebaute Server – keine Nutzerdaten.

| Lauf | Ergebnis |
| --- | --- |
| Backend `pytest -q` (gesamt) + `manage.py check` + `makemigrations --check` | 2121 bestanden; check ohne Befund; keine Migration nötig |
| `npx ng test --watch=false` | 937/937 (127 Dateien) |
| `npx ng build` | ohne Warnungen |
| `check:architecture`, `check:brand`, `check:docs` | ohne Befund |
| Playwright `planner-time-coordination` | 10/10, zweimal wiederholt 20/20 |
| Playwright `organisation`, `planner-projects`, `planner-overview`, `planner-calendar`, `planner-tasks`, `planner-notes`, `connections-demo`, `note-attachments`, `persistence-audit` | alle bestanden (nach den zwei Korrekturen unten) |
| Browser (Demo, 1440 px) | Kalender mit Fahnen, Klick ins Projekt, Karte mit „Wohnung“, Reise verknüpfen → Karte aktualisiert, Übersicht mit Meilenstein und Quelle |

Beim Abschluss gefunden und behoben:

- Fristen schoben in der Monatszelle (zwei Plätze) Termine hinter „+1 weitere“ – jetzt stehen Termine vor Fristen
  (`deadlinesLast`, Unit-Test).
- Der Wochen-Test in `organisation.spec.ts` hielt einen Tag mit ganztägiger Frist für leer; „leer“ prüft jetzt auch die
  ganztägige Zeile (die App öffnet an einem solchen Tag richtigerweise die Tagesansicht).
- Im Demo-Katalog der Verknüpfungen fehlten Projekte (Phase 08).
