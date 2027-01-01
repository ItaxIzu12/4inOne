# Organisation V1 — Stand (eingefroren)

Stand: 08.10.2026, nachgeführt am 08.12.2026 (Abschnitt „Stand 08.12.2026“ und die angepassten Abschnitte Navigation,
APIs, Tests). Grundlage: „4inOne – ORGANISATION V1 – FINALER MASTER PROMPT“.
Organisation hilft, Termine, Aufgaben und Notizen schnell im Griff zu behalten — ohne zweite Produktivitätsplattform.

## Analyse

**Bereits vorhanden:** private Modelle `PersonalEvent`, `PersonalTask`, `PersonalNote` (je `owner`, fremde IDs → 404,
`Cache-Control: no-store`), Today-Aggregation für das Dashboard (`today/`), private Dateien (`PersonalFile`).

**Doppelt:** Reiter „Übersicht“ (das globale Dashboard beantwortet „Was ist heute wichtig?“) und „Dateien“ (Dateien
gehören später zu ihrem Kontext). Haushalt hatte eine eigene Wiederholungslogik — jetzt gemeinsam in `core/recurrence.py`.

**Wiederverwendung:** dieselben Modelle, APIs, Formulare (`ModalForm`, `app-field`, Datums-/Zeitauswahl),
Today-Aggregation, Verknüpfungsbereich (`app-connections`).

**Bewusst erhalten (ohne Reiter):** Dateien-Backend (`organisation/files/`) und der alte haushaltsgebundene
`CalendarEvent` (Onboarding-Zählung). Erinnerungen haben keinen eigenen Reiter.

## Navigation

Fünf Reiter (Planner Phase 03, 09.12.2026; vorher vier, V1 hatte drei): **Übersicht** (vorher „Heute“; seit
Planner Phase 04 die Tageszentrale mit Agenda, Tagesfokus, Aufgaben, Demnächst, Notizen, Projekten und Schnell
anlegen – `docs/planner/04-overview.md`; Standard) · **Kalender** (Tag · Woche · Monat · Agenda; seit Planner Phase 05 mit Zeitraster, Filtern,
Serienbearbeitung, eigenen Regeln, Zeitzonen, Push-Erinnerungen und ICS-Export – `docs/planner/05-calendar.md`) · **Aufgaben** (seit Planner Phase 06 Inbox · Heute · Anstehend · Überfällig · Alle · Erledigt · Archiv und eigene Listen, Schnellerfassung, Mehrfachauswahl mit Rückgängig, Unteraufgaben, Zeitblöcke im Kalender – `docs/planner/06-tasks.md`) ·
**Notizen** (seit Planner Phase 07 eigener Editor mit Überschriften, Listen, Checklisten und Links, Autosave mit Konfliktschutz, Ordner, Schlagwörter, Favoriten, Archiv, Export als Markdown/Text und Verknüpfungen – `docs/planner/07-notes.md`) · **Projekte & Ziele** (seit Planner Phase 08 Ansichten Aktiv · Alle · Projekte · Ziele · Abgeschlossen · Archiv, Detail mit Meilensteinen, Aufgaben, Notizen und Verknüpfungen, Anlegen, Status, Archiv – `docs/planner/08-projects.md`; seit dem Ausbau 14.12.2026 Ansicht Geplant, Ziele mit Motivation, Erfolgskriterien und zugeordneten Projekten, Fortschritt nach Meilensteinen, Gewicht, Messwert, Aufgaben oder Schätzung – § 9; seit Phase 09 Zieldaten und Meilensteine als Fristen im Kalender und unter „Demnächst“, verknüpfte Reise/Sparziel auf Karte und Übersicht – `docs/planner/09-time-coordination.md`). Seit 17.12.2026 (Phase 09, Cross-Domain) zeigen verknüpfte Einträge aus Finanzen, Haushalt und Reisen ihre Herkunft in einem Dialog (mit Ortszeit), lassen sich je Bereich filtern und nur im eigenen Kalender ausblenden; dazu Vertragsverlängerung, Garantieende und Ablauf von Reisedokumenten – `docs/planner/09-cross-domain.md`. Seit Planner Phase 10 lädt der Notizbereich (mit Editor) erst beim Öffnen des Reiters nach (`@defer`, eigener Chunk); Qualität, axe-Gesamtprüfung und Abfragezahl-Tests in `docs/planner/10-quality.md`..
`?tab=today|calendar|tasks|notes|projects`; ein unbekannter Wert führt zur Übersicht. Bausteine:
`docs/planner/03-design-system.md`.

## Models und Migration (`organisation/0005_organisation_v1`, nur additiv)

- `PersonalEvent`: + `all_day`, + `recurrence` (`''`/daily/weekly/monthly/yearly). Beginn/Ende bleiben `starts_at`/`ends_at`
  (Datum + Uhrzeit in einem Feld); ganztägig = Mitternacht in der Zeitzone der Person.
- `PersonalTask`: + `recurrence_days`, + `recurrence_months`, + `last_done_at`. Status bleibt OPEN/IN_PROGRESS/DONE
  (DONE = erledigt), Priorität LOW/MEDIUM/HIGH (MEDIUM heißt jetzt „Normal“).
- `PersonalNote`: `title` optional; Inhalt oder Titel ist Pflicht.

Kein gemeinsames Task-Modell über Haushalt/Organisation/Reisen in V1: Haushalt-Aufgaben hängen am Haushalt
(gemeinsam), Organisation-Aufgaben an der Person (privat). Gemeinsam ist die Wiederholungslogik. Eine Konsolidierung
wäre eine riskante Datenmigration und ist als spätere Aufgabe dokumentiert.

## APIs (`/api/v1/organisation/`)

| Endpunkt | Zweck |
| --- | --- |
| `events/?start=JJJJ-MM-TT&end=JJJJ-MM-TT&timezone=` | Termine des Zeitraums (max. 400 Tage), Wiederholungen je Vorkommen mit `series_starts_at` |
| `events/`, `events/<id>/` | CRUD; vergangene Termine erlaubt; Ende vor Beginn → 400 |
| `tasks/?status=&due_date=&overdue=1&recurring=1&view=` | Aufgaben; `recurrence` setzt die Wiederholung; DONE auf wiederkehrender Aufgabe rückt sie weiter (mit Verlauf `completions/`); dazu `archive/`, `restore/`, `uncomplete/`, `bulk/` und `task-blocks/` (Phase 06) |
| `events/import/` | ICS-Datei übernehmen (im Browser gelesen, höchstens 1000 Zeilen, `dry_run` = Vorschau, Dubletten nach Titel + Beginn; höchstens 20 Importe je Stunde, Schreiben allgemein 120/min) |
| `notes/` | Notizen im Lumiknot-Markdown (`body_format`), Prüfung von Links und Länge auf dem Server, `version` (409), `archive/`, `restore/`, `export/?as=md\|txt` (Phase 07); Ordner über `note-folders/` |
| `files/` (`note=<id>`) | Anhänge an Notizen (Fotos, PDF); Speicherkontingent je Person |
| `calendars/`, `calendars/<id>/`, `calendars/<id>/members/<user_id>/` | gemeinsame Kalender und Mitglieder |
| `shares/`, `shares/given/<user_id>/`, `shares/received/<user_id>/` | Kalenderfreigaben wie Outlook |
| `abos/`, `abos/<id>/`, `abos/<id>/aktualisieren/`, `abos/termine/` | Kalender-Abos (nur lesend, siehe unten) |
| `today/` | Tagesübersicht fürs Dashboard (berücksichtigt Wiederholungen) |
| `summary/` | `events_today`, `tasks_today`, `overdue_tasks` in einer Antwort |

## Permissions

Privat als Standard: jede Abfrage filtert nach `owner`; fremde IDs liefern 404 ohne Inhalt; Listen, Zeitraum,
Today und Summary enthalten nur eigene Objekte. Teilen gibt es in V1 nicht — eine Gruppenmitgliedschaft gibt keinen
Zugriff auf persönliche Organisation-Daten.

## Tests

- Backend `organisation/test_private_api.py`: Event-CRUD, vergangene Termine, Ende vor Beginn (gleicher Tag/anderer
  Tag), ganztägig, Zeitraumfilter, wöchentliche/jährliche Wiederholung (auch über die Zeitumstellung), Aufgabenfilter,
  vergangene Fälligkeit, Erledigen einmalig/wiederkehrend, Notizen (Inhalt ohne Titel, anheften, lösen, Reihenfolge),
  kein Zugriff und keine Metadaten für andere Personen, Summary.
- Backend außerdem `test_shared_calendars.py`, `test_calendar_shares.py`, `test_subscriptions.py`,
  `test_event_import.py`, `test_notizen_dateien.py` (zusammen 91 Tests, Stand 08.12.2026).
- Frontend `organization-logic.spec.ts`: Monatsraster, Woche ab Montag, Zeiten, Wiederholungen im Zeitraum,
  Aufgabenansichten, Notiztitel und Datum; `org-day-logic.spec.ts` (Tageslinie), `org-import.spec.ts` (ICS lesen).
- E2E `organisation-import.spec.ts` (ICS-Import), `note-attachments.spec.ts` (Anhänge an Notizen),
  `connections-v2.spec.ts` (Haushaltsaufgaben, abgeleitete Kalendereinträge).
- E2E `organisation.spec.ts`: leeres Konto (Empty States, keine Demo-Daten), Kalender lädt nur den Zeitraum,
  Termin mit Fehler am Feld + Wiederholung, Schnelleingabe, Erledigen/Wieder öffnen, Notiz, Löschen mit Bestätigung,
  Demo-Ansichten, axe bei 360/390/430/820/1440 px, Tagesstreifen am Handy.

## Manuell testen

1. Neues Konto → Organisation: drei Reiter, leere Zustände, keine Demo-Daten.
2. Termin „Teammeeting“, heute 09:30–10:30 → in Heute/Woche/Monat.
3. Termin im September → erlaubt. Gleicher Tag 10:00 → 09:00 → Fehler am Feld „Ende“.
4. Aufgabe „Präsentation vorbereiten“ heute → unter „Heute“; mit vergangenem Datum → unter „Überfällig“.
5. „Wochenplanung“ wöchentlich → erledigen → nächste Fälligkeit +7 Tage, bleibt offen.
6. Notiz nur mit Inhalt anlegen, bearbeiten, anheften.
7. Zweite Person: kein Zugriff auf Termine, Aufgaben, Notizen der ersten.
8. 360 px: Kalender (Tagesstreifen), Aufgaben, Notizen, Formulare ohne seitliches Scrollen.

## Bewusst nicht implementiert

Suggestions, Automationen, Schreiben in externe Kalender (Google/Outlook/Apple/CalDAV-Sync; lesende Abos gibt es,
siehe unten), Dateien-Reiter, AI, Teilen von Aufgaben und Notizen, Projektmanagement. (Connections und das Teilen von
Terminen über gemeinsame Kalender und Freigaben kamen nach V1 hinzu, siehe unten.)

## Technische Schulden

- Wiederkehrende Termine werden als Serie bearbeitet (keine Ausnahme für ein einzelnes Vorkommen).
- Kein gemeinsames Task-Modell (siehe oben).
- Dateien-Backend ohne Oberfläche, bis es kontextbezogen eingebunden wird.

## Eingefroren

Organisation V1 wurde am 08.10.2026 eingefroren. Danach kamen mit Freigabe dennoch Funktionen hinzu (Reiter „Heute“,
gemeinsame Kalender, Freigaben, Tagesblatt, ICS-Import, Kalender-Abos, Haushaltsaufgaben, Notiz-Anhänge); sie sind in
den Abschnitten unten beschrieben. Weitere neue Reiter oder Funktionen nur nach Freigabe.


## Design System V3 (10.10.2026)

Organisation nutzt das globale Design System (docs/DESIGN_SYSTEM.md); Bereichsfarbe ist das Token
`--organization-accent`. Reiter (Kalender · Aufgaben · Notizen), Untertitel und Hauptaktionen unverändert. Aufgaben-
Kästchen wie im Haushalt (abgerundetes Quadrat statt Kreis).

## Gemeinsame Kalender (31.10.2026)

Termine können privat bleiben („Nur ich“) oder in einem gemeinsamen Kalender stehen (z. B. „Familie“). Mitglieder
kommen über Einladungen aus „Dein Kreis“ (Rolle „Kann bearbeiten“ oder „Kann ansehen“). Private Termine sieht niemand
sonst — auch nicht als „beschäftigt“. Regeln und Tests: `docs/AUTH_AND_PERMISSIONS.md › Gemeinsame Kalender`.
Aufgaben und Notizen bleiben privat.

**Kalenderfreigabe wie Outlook:** Unter „Kalender teilen“ gibst du deinen eigenen Kalender für Personen frei (Rolle
„Kann ansehen“ oder „Kann bearbeiten“, wirkt nach dem Annehmen). Neue Termine sind privat; im Termin-Dialog wählst du
unter „Wer sieht den Termin?“ „Nur ich“, einen gemeinsamen Kalender und/oder einzelne Personen mit Freigabe. Für dich
freigegebene Kalender erscheinen als Filter „Kalender von …“ und lassen sich wieder entfernen.

**Tagesblatt:** Ein Klick auf einen Tag (Monat, Woche, Tagesstreifen) zeigt dessen Termine; von dort öffnest du einen
Termin oder legst mit „Termin an diesem Tag“ weitere an — nach dem Speichern kehrst du zum Tagesblatt zurück. Leere
Tage öffnen direkt „Termin hinzufügen“. In der Woche legt die freie Fläche einer Spalte („+“) einen Termin an.

## Stand 08.12.2026 — was nach V1 dazukam

- **Reiter „Heute“** (31.10.2026, `today/org-today.*`, Rechnungen in `shared/org-day-logic.ts`): Kopfkarte mit Terminen
  und Aufgaben des Tages, darunter die Tageslinie (Termine in Folge, dazwischen Zeit ohne Termin — antippen legt dort
  einen Termin an), daneben die Aufgaben für heute und die angeheftete Notiz. Design: `docs/DESIGN_SYSTEM.md` › Heute.
  Seit 09.12.2026 (Planner Phase 04) „Übersicht“ mit Tagesfokus (`organisation.DailyFocus`, `focus/`, Migration
  `0013_daily_focus`, höchstens drei Aufgaben je Tag); die angeheftete Notiz ist in „Zuletzt bearbeitet“ aufgegangen.
- **Neue Navigation** (`navigationV3`, 01.01.2027): Übersicht als Kalenderblatt (`today/org-leaf.*`), kurzes Formular, Aufgabenliste nach
  Dringlichkeit. Daten, Rechte und Endpunkte unverändert; `docs/DESIGN_SYSTEM.md` „Organisation in der neuen Navigation“.
- **ICS-Import** (`calendar/org-import*.ts`): Die Datei wird im Browser gelesen; der Server prüft jede Zeile mit
  demselben Serializer wie einen Termin von Hand, zeigt erst eine Vorschau (neu · schon vorhanden · fehlerhaft) und
  legt dann alles Gültige in einem Schritt an. Importierte Termine sind privat.
- **Kalender-Abos** (O3, 22.11.2026; `CalendarSubscription`, Migration `0009`, `subscriptions.py`,
  `calendar/org-subscriptions.*`): fremder Kalender per `https://`/`webcal://`-Link, nur lesend, nur für die Person,
  die abonniert hat. Höchstens 5 Abos, 3 MB, 2000 Termine (60 Tage zurück, 366 voraus); stündlich per
  `refresh_calendar_subscriptions` (systemd-Timer, `docs/ARCHITECTURE.md`). Schutz: nur HTTPS auf Port 443, keine
  Zugangsdaten im Link, alle aufgelösten Adressen müssen öffentlich sein (Verbindung an die geprüfte IP gebunden,
  jede Weiterleitung neu geprüft, höchstens 3), 10 s Timeout. Der Link wird nie vollständig zurückgegeben.
  Abo-Termine erscheinen als „Abo · <Name>“ und lassen sich nicht bearbeiten.
- **Haushaltsaufgaben in Organisation** (Connection Engine V2, `tasks/org-household-tasks.*`): dieselben Datensätze
  wie im Haushalt (keine Kopie), höchstens 100, zugewiesen an mich oder niemanden
  (`docs/CONNECTION_ENGINE_V2_TEST_REPORT.md`).
- **Abgeleitete Kalendereinträge** (Connection Engine V2): Kündigungsfristen, Wartungen, Reisen, Sparziele erscheinen
  nur lesend im Kalender und öffnen ihre Quelle.
- **Anhänge an Notizen** (`PersonalFile.note`, Migration `0008`, `shared/features/attachments/attachment-field.*`):
  Fotos und PDF, Upload über `files/` mit `note=<id>`; Regeln in `docs/AUTH_AND_PERMISSIONS.md`.
- **Planner-Fundament** (Phase 02, 08.12.2026; Migrationen `0010`, `0011`, `connections/0010`): eigene RFC-5545-Regeln,
  Zeitzone je Termin, ganztägig als lokale Daten, Ausnahmen und „ab hier ändern“, Listen, Schlagwörter, Unteraufgaben,
  Notizordner, Projekte/Ziele mit Meilensteinen, Erinnerungsdaten, Archiv und Versionsprüfung (409). Nur Backend und
  API, noch ohne Oberfläche: `docs/planner/02-backend-architecture.md`.

Offene Punkte aus der Prüfung vom 08.12.2026 (nicht behoben):

- ~~`tasks/?overdue=1` und das Weiterrücken wiederkehrender Aufgaben rechnen mit der Server-Zeitzone~~ — behoben am
  09.12.2026: Aufgaben haben eine eigene Zone, `overdue` nimmt `?timezone=` (`docs/planner/02-backend-architecture.md`
  § 7).
- `organization.ts` ist mit rund 860 Zeilen groß und hat keine Komponenten-Tests; Kandidat für eine Aufteilung wie
  Reisen O3 (nur nach Freigabe).
