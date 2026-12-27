# Planner Phase 01 – Existing System Audit

Stand: 08.12.2026. Auftrag: „Lumiknot Planner – Phase 01: Existing System Audit“ auf Grundlage von
[00-masterprompt.md](00-masterprompt.md). In dieser Phase wurde kein Anwendungscode und keine Nutzerdaten verändert.

> **Hinweis zur Nummerierung.** Vor diesem Auftrag entstanden bereits [01-bestandsanalyse.md](01-bestandsanalyse.md)
> (eigener Phasenvorschlag) und [02-farbtokens.md](02-farbtokens.md) (Planner-Farbtokens, im Arbeitsverzeichnis,
> nicht committet). Dieses Audit ist die verbindliche Phase 01. Der Code-Stand, auf den sich die Testergebnisse in § 7
> beziehen, enthält die Farbtoken-Änderungen aus 02-farbtokens.md; alle anderen Befunde sind davon unabhängig.

Legende Bewertung: **V** vollständig implementiert · **T** teilweise implementiert · **P** statischer Platzhalter ·
**F** fehlt. Priorität: **kritisch** · **hoch** · **mittel** · **optional**.

---

## 1. Technische Analyse

### 1.1 Angular: Komponenten, Routing, Services

Pfad: `frontend/src/app/features/organization/` (37 Dateien, ~3 800 Zeilen TS, ~3 400 Zeilen SCSS).

| Datei | Zeilen | Aufgabe |
| --- | --- | --- |
| `organization.ts` / `.html` / `.scss` | 859 / 270 / 389 | Seitenhülle: Reiter, Laden aller Daten, **alle** Formulare (Termin, Aufgabe, Notiz), Löschen, Verknüpfungen, Startleitfaden |
| `today/org-today.*` | 85 TS | Reiter „Heute“: Kopfkarte, Tageslinie, Aufgaben heute, angeheftete Notiz |
| `calendar/org-calendar.*` | 273 TS, 715 SCSS | Tag/Woche/Monat, Tagesstreifen am Handy |
| `calendar/org-calendars.*` | 211 TS | Filterleiste und Verwaltung gemeinsamer Kalender und Freigaben |
| `calendar/org-day-sheet.*` | 39 TS | Tagesblatt |
| `calendar/org-import*.ts` | 199 + 163 | ICS lesen (im Browser) und Import-Dialog |
| `calendar/org-subscriptions.*` | 132 TS | Kalender-Abos |
| `tasks/org-tasks.*` | 123 TS | Aufgabenansichten, Gruppierung Tag/Projekt |
| `tasks/org-household-tasks.*` | 114 TS | Haushaltsaufgaben (Connection Engine) |
| `notes/org-notes.*` | 68 TS | Notizliste |
| `shared/organization-logic.ts`, `org-day-logic.ts` | 321 / 103 | reine Rechenlogik (Raster, Wiederholung, Filter, Tageslinie) |
| `data/organization-api.service.ts` | 307 | REST-Client |
| `data/demo-organization-api.ts` | 504 | Demo-Daten (gleiche Schnittstelle) |

**Routing:** genau eine Route je Modus: `app-area.routes.ts:98` (`/organisation`) und `demo.routes.ts:79`
(`/demo/organisation`, `OrganisationApi` → `DemoOrganisationApi`). Unterseiten sind **keine** Routen, sondern
`?tab=today|calendar|tasks|notes` (`organization.ts:277–281`); unbekannte Werte führen zu „Heute“.
Seitenleisten-Untermenü gibt es nur für Reisen (`layout/app-shell.html:20–28`, `travelSubpages()`).

**Gemeinsame Bausteine genutzt:** `ModalForm`, `app-field`, Datums-/Zeitauswahl, `AppSelect`, `PlaceInput`,
`AttachmentField`, `ConnectionsSection`, `ScopeNote`, `SaveFeedback`, `StartGuide`, `MobileAction`, `AppShell`.
Cross-Area-Zugriffe laufen über `shared/features/connections/*` (`AutoLinksApi`), nicht über Fremdimporte;
`npm run check:architecture` ohne Verstoß.

### 1.2 State Management

Lokale Angular-Signals in `organization.ts` (events, tasks, notes, calendars, shares, derivedEvents, subscribedEvents,
Ladezustände, Fehler). Kein Store; Reisen hat seit O3 einen Trip-Store. Zeitraum-Wechsel werden über
`this.range === range` gegen veraltete Antworten abgesichert – **außer** im Fehlerzweig von `loadEvents`
(`organization.ts:355`): ein alter Fehler kann über einer neuen, erfolgreichen Ansicht stehen. Gruppierung der Aufgaben
in `localStorage` mit `try/catch` (`tasks/org-tasks.ts:52–57, 117–121`).

### 1.3 Styles

- Globale Token-Kette: Primitive `shared/styles/tokens.css:79–90` → Semantik `src/styles.css:106–132` → Dunkel
  `shared/styles/theme-dark.css:35–41, 102–108` → Bereich `tokens.css:243–248` (`[data-area='organization']`).
- Lokal: `organization.scss` setzt `--accent`/`--accent-hover` aus Tokens. **66 feste Farbwerte** in den SCSS-Dateien
  des Bereichs, u. a. `light-dark(#e4d9f4, #3b3149)`, `#cdb8ec`, `color-mix(… #000)` in `organization.scss:13, 72, 83,
  85, 176`; die sechs Kalenderfarben (`organization.scss:266ff.`) sind bewusst fest (dokumentiert in `DESIGN.md`).
  Verstößt gegen „keine Hex-Werte in neuen Komponenten“ (`DESIGN_TOKENS.md` § 1) nur bei Altbestand – Aufräumbedarf.

### 1.4 Django: Modelle, Views, Serializer, Services

Pfad: `backend/organisation/` (3 273 Zeilen inkl. Tests).

| Datei | Inhalt |
| --- | --- |
| `models.py` | `PersonalEvent`, `EventShare`, `SharedCalendar`, `CalendarMember`, `CalendarShare`, `PersonalTask`, `PersonalNote`, `PersonalFile`, `CalendarSubscription`, `SubscribedEvent`, Altmodell `CalendarEvent` (haushaltsgebunden) |
| `views.py` | `OwnedViewSet` (Eigentümerfilter, `no-store`), `EventViewSet` (+ `import`), `TaskViewSet`, `NoteViewSet`, `FileViewSet`, `TodayView`, `SummaryView` |
| `calendar_views.py`, `calendars.py` | gemeinsame Kalender, Mitglieder, Freigaben; Regeln `visible_events`, `can_edit_event`, `check_move`, `set_audience` |
| `subscription_views.py`, `subscriptions.py` | Abos: Abruf mit SSRF-Schutz, ICS-Parser (RRULE-Teilmenge), Throttle |
| `services.py` | `events_between` (Wiederholungen), `complete_task`, `summary` |
| `serializers.py` | Validierung (Ende ≥ Beginn, Notiz: Titel oder Inhalt) |
| `core_hooks.py`, `signals.py` | Anbindung an Suche/Export/Registry |

### 1.5 REST-API (`/api/v1/organisation/`, `urls.py`)

`events/` (+ `?start&end&timezone`, max. 400 Tage) · `events/import/` · `tasks/` (`status`, `due_date`, `overdue`,
`recurring`) · `notes/` · `files/` (+ `storage`, `content`) · `calendars/…` · `shares/…` · `abos/…` · `today/` ·
`summary/`. Abgeleitete Kalendereinträge: `/api/v1/connections/…/calendar/` (`connections/auto_links.py:562`).

### 1.6 Datenmodell und Migrationen

`organisation/migrations/0001–0009`, alle additiv seit V1 (`0005_organisation_v1`, `0006` gemeinsame Kalender,
`0007` Freigaben, `0008` Notiz-Anhänge, `0009` Abos). `makemigrations --check` ohne Änderungen.
Datenbank: PostgreSQL 16 in Betrieb (`docker-compose.yml`, `deploy/docker`), SQLite-Fallback lokal
(`config/settings.py:154`). Kein Modell für Projekte/Ziele/Meilensteine; `PersonalTask.project` ist Freitext
(`models.py:202`, max. 60).

### 1.7 Docker und Betrieb

`docker-compose.yml`: `postgres:16-alpine`, `redis:7-alpine` (Entwicklungsinfrastruktur). Betrieb über `deploy/docker`
und systemd: `deploy/systemd/4inone-calendars.service` (Abos stündlich), `4inone-reminders.service` (E-Mail-Erinnerung
07:00). Keine Planner-spezifischen Container nötig.

### 1.8 Authentifizierung und Berechtigungen

- Alle Views `IsAuthenticated`; Querysets nach `owner` bzw. `visible_events(user)` gefiltert; fremde IDs → 404;
  `Cache-Control: no-store` (`views.py:29–45`).
- Schreiben in gemeinsamen Kalendern nur mit Rolle OWNER/EDITOR (`calendars.py:26, 71ff.`).
- Abos: nur HTTPS/443, keine Zugangsdaten im Link, alle aufgelösten IPs öffentlich, Verbindung an geprüfte IP
  gebunden, Weiterleitungen neu geprüft, 3 MB, 10 s (`subscriptions.py:63–130`); Schreib-Throttle
  (`subscription_views.py:19`).
- **Keine** Default-Throttles in DRF (`settings.py:271`): `events/import/` (bis 1000 Zeilen, je Zeile eine
  Dubletten-Abfrage) und alle CRUD-Endpunkte sind ungedrosselt.
- Abo-Links (oft mit geheimem Schlüssel) liegen **im Klartext** in `CalendarSubscription.url`; nach außen wird nur der
  Rechnername gezeigt.

### 1.9 Connection Engine

`backend/connections/auto_links.py`: abgeleitete, nur lesende Einträge mit stabilem Schlüssel, je Quelle per
`AutoLink` ein-/ausschaltbar, protokolliert in `AutoLinkEvent`.

| Quelle | Einträge |
| --- | --- |
| Finanzen | Zahlungen (`PAYMENT_CALENDAR`), Sparziel (`SAVINGS_REMINDER`) |
| Haushalt | Kündigungsfrist, „Kündigung vorbereiten“, Vertragsende (`CONTRACT_REMINDER`), Wartung (`DEVICE_MAINTENANCE`), Haushaltsaufgaben (`HOUSEHOLD_TASKS`) |
| Reisen | Reise, Abflug, Check-in/-out, Mietwagen, Check-in-Frist, letzter Stornotag (`TRIP_CALENDAR`, `TRIP_ITINERARY`) |

Eigentum bleibt beim Fachbereich, keine Kopien, keine Rücksynchronisation → erfüllt die Masterprompt-Regeln.

### 1.10 Personal AI Integration Standard

`backend/integrations/ai/` (`client.py`, `capabilities.py`, `providers.py`, `fake.py`, `discovery.py`): Adapter,
Capability-Abgleich über `GET /v1/capabilities`, Mock-Provider. **Keine Fähigkeit registriert** (`capabilities.py`,
Stand 24.11.2026). Organisation ruft keine KI auf; alle Funktionen laufen ohne KI → konform.

### 1.11 Bestehende Tests

| Ebene | Dateien | Anzahl |
| --- | --- | --- |
| Backend Organisation | `test_private_api.py` (13), `test_shared_calendars.py` (15), `test_calendar_shares.py` (16), `test_subscriptions.py` (11), `test_event_import.py` (5), `test_notizen_dateien.py` (13), `tests.py` | 91 Tests (parametrisiert) |
| Backend Connection Engine | `connections/tests/test_auto_links.py` (25) u. a. | – |
| Frontend Unit | `organization-logic.spec.ts`, `org-day-logic.spec.ts`, `calendar/org-import.spec.ts` | 22 |
| E2E | `organisation.spec.ts`, `organisation-import.spec.ts`, `note-attachments.spec.ts`, `shared-calendars.spec.ts`, `connections-v2.spec.ts`, `dashboard-v1.spec.ts`, `start-guide.spec.ts` | s. § 7 |

**Lücke:** keine Komponenten-Tests für `organization.ts`, `org-today`, `org-calendar`, `org-tasks`, `org-notes`.

---

## 2. Funktionale Analyse

| Bereich | Funktion | Stand | Fundstelle / Bemerkung |
| --- | --- | --- | --- |
| **Übersicht** | Tagesübersicht (Kopfkarte, Tageslinie, Aufgaben heute, angeheftete Notiz) | **T** | Reiter „Heute“ (`today/org-today.*`); keine Prioritäten-Sicht, keine Notizenliste, kein Projekte-Block, kein Wochenausblick |
| | Kennzahlen fürs Dashboard | **V** | `summary/`, `today/` |
| **Kalender** | Tag / Woche / Monat | **V** | `calendar/org-calendar.*` |
| | Zeitraster (Stunden) in Tag/Woche | **F** | Termine werden je Spalte gestapelt |
| | Termin anlegen/bearbeiten/löschen, ganztägig, mehrtägig | **V** | Fehler am Feld, Löschen mit Bestätigung |
| | Gemeinsame Kalender, Freigaben, Filter | **V** | `calendars.py`, `org-calendars.*` |
| | Tagesblatt | **V** | `org-day-sheet.*` |
| | ICS-Import | **V** | Vorschau, Dubletten |
| | Kalender-Abos (lesend) | **V** | stündlich |
| | Schreibende Synchronisation (Google/Outlook/CalDAV) | **F** | bewusst nicht vorgesehen |
| | Drag & Drop / Verschieben im Raster | **F** | – |
| **Aufgaben** | CRUD, Status, Priorität, Fälligkeit (+Uhrzeit) | **V** | |
| | Ansichten Alle/Heute/Überfällig/Wiederkehrend/Erledigt | **V** | `org-tasks.*` |
| | Gruppierung nach Projekt | **T** | Freitext `project`, keine Projektverwaltung |
| | Prioritäten-Ansicht / Sortierung nach Priorität | **F** | Priorität nur als Marke |
| | Unteraufgaben / Checklisten | **F** | – |
| | Haushaltsaufgaben anzeigen/abhaken | **V** | `org-household-tasks.*` |
| **Notizen** | CRUD, anheften, Reihenfolge | **V** | |
| | Anhänge (Foto/PDF) | **V** | `PersonalFile.note` |
| | Suche in Notizen | **T** | nur über globale Suche (`core_hooks.py`), nicht im Reiter |
| | Verknüpfung mit Projekt | **F** | – |
| **Projekte & Ziele** | Projekte/Ziele, Meilensteine, Fortschritt | **F** | kein Modell, keine UI; nur Freitext an Aufgaben |
| **Erinnerungen** | Tägliche/wöchentliche E-Mail-Zusammenfassung (Termine, Aufgaben) | **V** | `connections/reminders.py`, opt-in |
| | Erinnerung je Termin/Aufgabe (Zeitpunkt, Push) | **F** | Push nur für Reisen (`reisen/push_reminders.py`) |
| | Startleitfaden verspricht „mit Erinnerung, wenn du möchtest“ | **P** | `organization.ts:140` – Text ohne passende Funktion am Termin |
| **Wiederholungen** | Termine täglich/wöchentlich/monatlich/jährlich | **V** | `core/recurrence.py`, Zeitumstellung getestet |
| | Aufgaben mit Rhythmus, Weiterrücken beim Erledigen | **V** | `services.complete_task` |
| | Ausnahmen für einzelne Vorkommen, „alle n Wochen“, Ende der Serie | **F** | Serie wird nur als Ganzes bearbeitet |
| **Fachbereichsverknüpfungen** | Abgeleitete Kalendereinträge Finanzen/Haushalt/Reisen | **V** | `auto_links.calendar_items` |
| | Manuelle Verknüpfungen an Objekten | **V** | `app-connections` |
| | Filter nach Quelle im Kalender | **F** | – |
| | Projekt ↔ Reise/Sparziel | **F** | hängt an Projekte & Ziele |

---

## 3. UX-Analyse

| Thema | Befund |
| --- | --- |
| Informationsarchitektur | Vier Reiter; „Heute“ zuerst. Zielbild hat fünf Unterseiten mit „Übersicht“ und „Projekte & Ziele“. Doppelte Einstiege für Termine (Kopfknopf, Tagesblatt, „+“ in der Woche, Tageslinie) sind gewollt und konsistent. |
| Navigation | Reiter oben im Inhalt; Untermenü in der Seitenleiste fehlt (Reisen hat es). Unterseiten nicht als Routen verlinkbar (nur `?tab=`). |
| Designkonsistenz | nutzt globales Designsystem, Bereichsfarbe über Tokens; Altbestand mit 66 festen Farbwerten in SCSS (§ 1.3). |
| Benutzerfreundlichkeit | Fehler am Feld, Empty States, Bestätigung beim Löschen, Speicher-Feedback; Startleitfaden. Wochenansicht ohne Zeitraster erschwert das Erkennen freier Zeit am Rechner. |
| Mobile | Tagesstreifen + Agenda, `MobileAction`-Knopf, kein seitliches Scrollen bei 360/390/430 px (E2E + eigene Prüfung). |
| Dark Mode | vollständig über Tokens; axe ohne Verstöße auf allen Reitern (dunkel 1440/390). Behobener Fehler 08.12.2026: Anhang-Badge im Dunkelmodus (Commit `760063b6`). |
| Barrierefreiheit | axe in `organisation.spec.ts` (360–1440 px) und eigene Prüfung ohne Verstöße; Tageskopf-Knöpfe mit `sr-only`-Beschreibung, `aria-pressed`, `aria-live` am Kalendertitel. |

### Designreferenzen

| Referenz | Zugänglich | Abgleich |
| --- | --- | --- |
| Figma `y7qDyH3yCcLV0AtDnjdSkw` node 8-6 (Übersicht) | **ja** (Figma MCP, 08.12.2026) | Kopfkarte Deep Iris, Tageslauf, Prioritäten, Notizen, Projekte & Ziele mit Meilenstein-Fortschritt und Reise-Verknüpfung. Bestand deckt Kopfkarte/Tageslinie/Aufgaben/Notiz ab. Zeigt noch Marke „veyora“ und nur Hellmodus. |
| Figma node 8-125 (Kalender Woche) | **ja** | Stundenraster 08–17 Uhr, Blöcke nach Dauer, Quellenfarben. Bestand ohne Raster. |
| Figma node 8-321 (UI Patterns) | **ja** | Farbwelt, Aufgabenzeile, Termin mit Quelle, Knöpfe, Connect-Kachel – entspricht vorhandenen Bausteinen. |
| linear.app | ja | dichtes, ruhiges Produkt-UI (Issue-Boards); Typografie/Präzision als Referenz, keine Kalenderfunktion. |
| a1.gallery | ja | Inspirationsgalerie, kein Planungsprodukt. |
| amie.so | ja | Kalender + To-dos mit KI-Zeitplanung – KI-Teil nicht übertragbar (Masterprompt). |
| sunsama.com | ja | ruhiger Tagesplaner: Tagesplanung, Timeboxing, Wochenziele, Fokus. Nächste Referenz für Übersicht/Ziele. |
| superlist.com | ja | Aufgaben mit Erinnerungen, Wiederholungen, „Prioritäten heute“. |
| ticktick.com | ja | Kalenderansichten, Eisenhower, Habits, Pomodoro – Gamification/Dichte bewusst nicht übernehmen. |
| dribbble.com | **nicht zugänglich** (HTTP 202 ohne Inhalt) | – |
| behance.net | **nicht zugänglich** (HTTP 403) | – |

Die Webseiten wurden nur gelesen; es wurden keine Inhalte oder Bilder übernommen.

---

## 4. Gap-Analyse: Ist ↔ Ziel

| Ziel (Masterprompt) | Ist | Lücke |
| --- | --- | --- |
| 5 Unterseiten | 4 Reiter über `?tab=` | Routen, Untermenü, Übersicht, Projekte & Ziele |
| Übersicht | „Heute“ | Prioritäten, Notizen, Projekte, Wochenausblick |
| Kalender | vollständig ohne Raster | Zeitraster, Quellenfilter |
| Aufgaben | vollständig | Prioritäten-Sicht, Projektzuordnung, ggf. Unteraufgaben |
| Notizen | vollständig | Suche im Reiter, Projektbezug |
| Projekte & Ziele | fehlt | Modell, API, UI, Datenübernahme aus Freitext |
| Erinnerungen | E-Mail-Zusammenfassung | Erinnerung je Termin/Aufgabe (Push/E-Mail) |
| Wiederholungen | einfache Rhythmen | Ausnahmen, Intervalle, Serienende |
| Koordination Finance/Home/Travel | vollständig abgeleitet | Sichtbarkeit/Filter, Projekt-Verknüpfung |
| Calm-Productivity-Design | Tokens, ruhige Bausteine | Deep Iris, Raster, feste Farbwerte abbauen |
| Ohne KI, AI-Adapter erhalten | erfüllt | – |
| Datenisolation | erfüllt | Throttling, Verschlüsselung der Abo-Links |

## 5. Technische Schulden, Risiken, Redundanzen

| # | Befund | Art | Priorität |
| --- | --- | --- | --- |
| R1 | Startleitfaden verspricht Termin-Erinnerung, die es nicht gibt (`organization.ts:140`) | UX / Vertrauen | **hoch** |
| R2 | Keine Throttles auf Organisation-Endpunkten; Import bis 1000 Zeilen mit je einer Dubletten-Abfrage (`views.py:118–156`, `settings.py:271`) | Sicherheit (Missbrauch, Last) | **hoch** |
| R3 | Abo-Links mit geheimen Schlüsseln im Klartext in der DB (`models.py:286`) | Sicherheit (Datenabfluss bei DB-Leck) | **hoch** |
| R4 | `organization.ts` 859 Zeilen, alle Formulare in einer Komponente, keine Komponenten-Tests | Wartbarkeit | **hoch** (vor neuen Unterseiten) |
| R5 | Unterseiten nicht routbar (`?tab=`) | Architektur / Navigation | **hoch** |
| R6 | `overdue=1` und `complete_task` mit Server-Zeitzone, „Heute“ mit Personen-Zeitzone (`views.py:195`, `services.py:61`) | Korrektheit | **mittel** |
| R7 | Veralteter Fehler beim schnellen Blättern (`organization.ts:355`) | Korrektheit | **mittel** |
| R8 | 66 feste Farbwerte in Organisation-SCSS | Designsystem | **mittel** |
| R9 | Freitext `project` statt Modell | Datenmodell | **mittel** (wird mit Projekten gelöst) |
| R10 | Altmodell `CalendarEvent` nur für Onboarding-Zählung | Redundanz | **optional** |
| R11 | Dateien-Backend `files/` außerhalb von Notizen ohne Oberfläche | Redundanz | **optional** |
| R12 | Benennung `organisation` (Backend, E2E, Route) vs. `organization` (Frontend, Token) | Konsistenz | **optional** (bewusst, `NAMING_CONVENTIONS.md`) |

Kritische Befunde: **keine** (keine Datenlecks zwischen Personen, SSRF-Schutz vorhanden, alle Tests grün).

## 6. Abhängigkeiten

- **Marke:** Farbänderungen sind Stufe C (`docs/BRAND_GOVERNANCE.md` § 5) – freigegeben 08.12.2026, umgesetzt im
  Arbeitsverzeichnis (02-farbtokens.md).
- **Connection Engine:** Projekt-Verknüpfungen nutzen `connections/` (Registry, `AutoLink`), keine neuen Kopien.
- **Reisen:** Untermenü-Baustein in `layout/app-shell.html` ist heute reisenspezifisch → verallgemeinern.
- **Finanzen:** `SavingsGoal` bleibt Eigentum der Finanzen; Ziele im Planner verknüpfen nur.
- **Push:** Erinnerung je Termin bräuchte die vorhandene Web-Push-Infrastruktur (`core/webpush.py`,
  `core/push_delivery.py`) und einen Zeitplan-Job – Infrastrukturentscheidung, Freigabe nötig.
- **KI:** keine.

## 7. Testergebnisse (08.12.2026)

| Lauf | Ergebnis | Code-Stand |
| --- | --- | --- |
| `pytest -q organisation` | 91 passed | vor Farbtokens |
| `npx ng test --watch=false` (gesamt) | 114 Dateien, 821 passed | mit Farbtokens |
| `npx ng build` | erfolgreich | mit Farbtokens |
| `check:architecture`, `check:brand`, `check:docs` | ohne Befund | mit Farbtokens |
| Playwright `organisation`, `organisation-import`, `note-attachments`, `connections-v2`, `accessibility`, `dark-mode-a11y`, `landing` | 109 passed | mit Farbtokens |
| Playwright `visual-refactor` | 3 passed | mit Farbtokens |
| Playwright `organisation.spec.ts:361` (früher flaky) | 10/10 passed (4 Worker) | nach Test-Fix `760063b6` |
| axe + Overflow, 4 Reiter × 1440/390 px × hell/dunkel (eigenes Skript, Demo) | 0 Verstöße, kein seitliches Scrollen | vor Farbtokens |
| Backend gesamt `pytest -q` | 1955 passed (7:58 min) | mit Farbtokens (betrifft Backend nicht) |
| `manage.py check`, `makemigrations --check --dry-run` | keine Probleme, keine Änderungen | – |

Nicht gelaufen: Fullstack-Specs (`playwright.fullstack.config.ts`), `mobile-safari`-Projekt, `deploy/ci/check-deploy.sh`.

## 8. Implementierungsplan (Maßnahmen nach Priorität)

**Hoch**
1. R1 Startleitfaden-Text korrigieren oder Erinnerung je Termin planen (Entscheidung nötig).
2. R2 Throttles für Organisation (Import eigener, enger Satz) nach Vorbild `SubscriptionWriteThrottle`.
3. R3 Abo-Links verschlüsselt speichern (vorhandenes Verschlüsselungsmuster prüfen; additive Migration mit
   Datenübernahme → Freigabe, Nutzerdaten betroffen).
4. R4 Seitenhülle entflechten (Formulare/Dialoge, Store wie Reisen O3, Komponenten-Tests) – vor neuen Unterseiten.
5. R5 Routen je Unterseite + Untermenü (Baustein aus Reisen verallgemeinern), `?tab=` weiterleiten.

**Mittel**
6. Übersicht aus „Heute“ (Prioritäten, Notizen, Projekte-Block, Deep Iris).
7. Kalender-Zeitraster für Tag/Woche am Rechner, Quellenfarben und -filter.
8. Projekte & Ziele: Modell `PersonalProject`, API, Rechte, additive Migration mit Übernahme des Freitexts (R9).
9. Projekte & Ziele: Oberfläche, Fortschritt, Verknüpfung Reise/Sparziel über Connection Engine.
10. R6/R7 Zeitzone und Fehlerzweig korrigieren; R8 feste Farbwerte auf Tokens.

**Optional**
11. Wiederholungs-Ausnahmen, Intervalle, Serienende; Unteraufgaben; Notizsuche im Reiter.
12. R10/R11 Altbestand bereinigen (nur nach Freigabe, Datenbezug prüfen).

Die Einordnung in die nachfolgenden Phasen 02 ff. erfolgt mit deren Aufträgen.
