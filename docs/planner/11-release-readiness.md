# Lumiknot Planner – Release Readiness Report (Phase 11)

Stand 18.12.2026. Auftrag „Veyora Planner – Phase 11: Final Quality Audit & Release Readiness“ (Produktname bleibt
**Lumiknot**). Maßstab: `00-masterprompt.md` und die Phasenberichte 01–10. Geprüft auf Branch
`reisen/verbindungen-analyse` (letzter Commit `7216389f`, dazu die nicht committeten Änderungen aus Phase 10 und 11).
Es gab keine Deployments, keine Pushes und keine Eingriffe in die Entwicklungsdatenbank. Destruktive Prüfungen liefen
nur in Testdatenbanken und in Wegwerf-Containern mit erzeugten Testkonten.

## 1. Zusammenfassung

**Einstufung: READY WITH LIMITATIONS** (R1 inzwischen behoben, § 5.5) – für den Betrieb als selbst gehostete, persönliche Anwendung (eine Person
oder ein Haushalt, Bestände in realistischer Größe).

Begründung:

- Alle fünf Unterseiten, Erinnerungen und die Connection Engine sind umgesetzt und mit echten Abläufen über API und
  Datenbank getestet.
- Fremdzugriffe sind mit drei Testbenutzern über alle Planner-Ressourcen geprüft: keine Lücke gefunden.
- Ohne KI ist alles voll nutzbar.

Einschränkungen:

- ~~**R1:** Wer im Browser zweimal schnell neu lädt, wird abgemeldet.~~ Am 18.12.2026 auf Auftrag behoben (§ 5.5).
- Die Listen laden den ganzen Bestand ohne Seiten. Bei Tausenden Einträgen wird das spürbar langsam (§ 8).
- Es gab keine Prüfung mit echten Screenreadern und echten Geräten.
- Es gab noch keine Wiederherstellung auf der Zielhardware.

Vollständige Produktionsreife wird **nicht** behauptet.

## 2. Implementierter Funktionsumfang

| Bereich | Umfang (Phase) |
| --- | --- |
| Übersicht | Kopfkarte mit Tageszahlen, Tagesablauf mit freien Zeiten, Tagesfokus, Aufgaben nach Dringlichkeit, Notizen, Projekte & Ziele, Schnellerfassung (04, 08, 09) |
| Kalender | Tag/Woche/Monat/Agenda, Zeitraster, eigene und gemeinsame Kalender, Freigaben, Abos (iCal), Serien mit RFC-5545-Regeln und Ausnahmen („nur dieser / folgende / alle“), Zeitzonen, ganztägig/mehrtägig, Ziehen + Formular-Alternative, ICS-Export/-Import (02, 05, 09) |
| Aufgaben | Status (offen, in Arbeit, erledigt, wiedereröffnet), Unteraufgaben (eine Ebene), wiederkehrende Aufgaben mit Verlauf, Listen, Schlagwörter, Ansichten Inbox/Heute/Anstehend/Überfällig/Alle/Erledigt/Archiv, Zeitblöcke, Mehrfachauswahl mit Rückgängig, Archiv/Wiederherstellen, Versionskonflikte (06) |
| Notizen | Markdown-Editor (TipTap), Autosave mit Wiederholung und Konflikterkennung, Ordner, Schlagwörter, Favoriten, Anhänge, Suche, Archiv, Export Markdown/Text (07) |
| Projekte & Ziele | Projekte und Ziele, Fortschritt über Meilensteine (auch gewichtet), Messwert, Aufgaben oder manuell; Status-Übergänge, Archiv, Verknüpfung mit Terminen, Reisen und Sparzielen (08) |
| Erinnerungen | Push über die bestehende Architektur für Termine (auch Serien, ganztägig 09:00) und Aufgaben, genau einmal je Vorkommen (05, 06) |
| Connection Engine | Fristen aus Finanzen, Wartungen/Aufgaben aus Haushalt, Flüge/Check-in/Aktivitäten aus Reisen im Kalender; Quelle bleibt Eigentümerin; Ausblenden, Pausieren, Konsistenzprüfung (09) |
| Responsive & Barrierefreiheit | 320–1920 px, Touch, Bildschirmtastatur, Tastatur, reduzierte Bewegung, axe hell/dunkel (10, `10-responsive-a11y.md`) |

## 3. Architekturübersicht

- **Backend:** Django-App `organisation` (Modelle, `services.py` für Vorkommen, Fristen und Erinnerungszeitpunkte,
  `reminder_push.py`, `ics_export.py`), REST unter `/api/v1/organisation/`. Ein `OwnedViewSet` filtert jede Abfrage
  auf die angemeldete Person.
- **Bereichsübergreifend:** ausschließlich über `backend/connections/`. Die Planner-App importiert nichts aus
  Finanzen, Haushalt oder Reisen; abgeleitete Einträge entstehen beim Lesen, Quelldaten bleiben im Fachbereich.
- **Frontend:** Angular 22 (zoneless, Signals, Standalone).
  - Bereich `features/organization/` mit Logik ohne Angular in `shared/*-logic.ts`;
  - API in `data/organization-api.service.ts`, Demo in `data/demo-organization-api.ts`;
  - der Notizbereich mit Editor lädt nachträglich (`@defer`).
  - `npm run check:architecture`: keine Verstöße.
- **Betrieb:** PostgreSQL 16, Docker Compose oder systemd, Erinnerungen über `send_push_notifications` (5 Minuten),
  Aufräumen über `prune_connections` (täglich), Prüfung von Hand über `check_connections`.
- **KI:** Der Planner hat keine Abhängigkeit zu `integrations/ai/`. Das ist der AI Service Adapter mit Capability-API
  nach `docs/AI_INTEGRATION.md`; er ist standardmäßig aus (`AI_ENABLED=False`). Es wurde keine KI-Infrastruktur
  hinzugefügt.

## 4. Tatsächlich ausgeführte Tests (18.12.2026, Apple M4, macOS)

| Suite | Befehl | Ergebnis |
| --- | --- | --- |
| Backend komplett | `.venv/bin/python -m pytest -q` (PostgreSQL-Testdatenbank) | **2468 passed** (vor den neuen Phase-11-Tests) |
| Neue Phase-11-Prüftests | `pytest organisation/test_planner_release_phase11.py` | **9 passed** |
| Export/Betriebsplan nach Korrektur | `pytest datenexport core/test_deploy_schedule.py` | 18 passed |
| Django | `manage.py check`, `makemigrations --check --dry-run` | keine Probleme, keine fehlenden Migrationen |
| Deploy-Prüfung | `manage.py check --deploy` mit Produktionswerten (DEBUG aus) | nur die erwarteten Hinweise auf die absichtlich fehlenden Werte der Probe (SQLite, Konsolen-Mail, Rate-Limit-Cache, Medienpfad); keine Warnungen zu HSTS, Cookies oder SSL |
| Frontend-Unit | `npx ng test --watch=false` | **143 Dateien bestanden** |
| Build | `npx ng build` | fehlerfrei, Start-Bundle 430,8 kB (119 kB übertragen) |
| Prüfskripte | `check:architecture`, `check:brand`, `check:docs` | sauber |
| E2E Planner (Demo) | 21 Planner-, Verbindungs- und A11y-Specs, chromium | **283 passed** |
| E2E nach Phase-11-Änderung | Kalender, A11y, Responsive, Dunkelmodus, chromium | 129 passed |
| E2E mobile-safari | alle Specs des Projekts | **74 passed, 2 skipped** |
| Full-Stack | `kernablauf.spec.ts` + neu `planner-phase11.spec.ts`, je zweimal | 6 passed |
| Full-Stack komplett | `-c playwright.fullstack.config.ts` | **31 passed** (nach Spec-Anpassung, § 4.1) |
| Abhängigkeiten | `pip-audit -r requirements.txt`, `npm audit --omit=dev` | keine bekannten Schwachstellen |
| Betrieb | `deploy/ci/check-deploy.sh nginx compose` | bestanden |
| Backup/Restore | Wegwerf-Postgres A → `pg_dump` → Wegwerf-Postgres B → `pg_restore` | Daten vollständig, Umlaute/Markdown erhalten, keine offenen Migrationen |
| Neustart | Postgres-Container mit Volume gestoppt und neu gestartet | Daten unverändert |
| Messung | § 8 | – |

Ein erster mobile-safari-Lauf über Nacht brach mit 5 Fehlern ab: „Importing a module script failed“, ein
Dev-Server-Abbruch nach 9 Stunden Laufzeit. Die Wiederholung lief ohne Fehler (oben).

### 4.1 Full-Stack komplett

Erster Lauf: 24 bestanden, 1 Fehler in `erstnutzer.spec.ts` („5 · Organisation“). Der Test klickt bei 390 px auf
„Neue Notiz“, den Phase 10 am Handy ausblendet (B4). Die Spec ist wie die Demo-Specs angepasst (Knopf „Notiz
erstellen“).

Zweiter Lauf, komplett: **31 passed**, 0 failed. Nach der R1-Behebung, mit dem neuen Sitzungstest: **32 passed**.

### 4.2 Nicht ausgeführt

- Screenreader (VoiceOver, NVDA, TalkBack);
- echte Telefone und Tablets;
- Browser-Zoom 200/400 % direkt (über 320 und 768 px abgedeckt);
- Lasttest mit mehreren gleichzeitigen Nutzern;
- systemd-Prüfung (`check-deploy.sh systemd` braucht Linux und läuft im CI-Job „deploy“);
- Wiederherstellung auf der Zielhardware.

## 5. Prüfbereiche und Befunde

### 5.1 Funktionsaudit

- **Knöpfe ohne Wirkung:** Ein Skript hat alle `<button>` in `features/organization/` geprüft. Jeder hat einen
  Klick-Handler, `type="submit"` oder einen Router-Link. Es gibt kein `href="#"`, keine leeren Handler und kein
  `TODO`/`FIXME` im Planner-Code (Front- und Backend).
- **Echte Daten:** Ein neues Konto im Full-Stack-Test legt Aufgabe, Notiz (Autosave) und Termin an. Alles kommt nach
  dem Neuladen aus der Datenbank, und eine zweite Person sieht nichts davon.
- **Veraltete offene Punkte:** `04-overview.md` § 6.3 sagt, Erinnerungen würden nicht versendet. Das stimmt seit
  Phase 05/06 nicht mehr (`reminder_push.py` im 5-Minuten-Lauf, Tests in `test_planner_calendar.py` und `test_planner_tasks.py`).

### 5.2 Kalenderlogik

Vorhandene Tests (u. a. `test_planner_rrule.py`, `test_planner_calendar.py`, `test_planner_refinements.py`):

- Sommerzeit (wöchentliche Serie behält die Ortszeit; nicht existierende und doppelte Ortszeit);
- `COUNT`/`UNTIL`;
- Monatsende (31. → letzter Tag) und Schaltjahr (29.02. → 28.02.);
- Ausnahmen wandern mit der Serie (Zeit, Datum, Zone, Regeländerung);
- ganztägig in jeder Zone gleich;
- Erinnerungen über Serien und Sommerzeit hinweg.

**Neu in Phase 11** (über die API):

- mehrtägiger Termin über den Jahreswechsel;
- überlappende Termine an Silvester;
- Zwei-Wochen-Serie über den Jahreswechsel mit einem abgesagten Vorkommen;
- ganztägiger Termin am 29.02.2028.

Alles bestanden.

### 5.3 Aufgaben und Ziele

Durch die Phasentests abgedeckt:

- Status-Übergänge;
- Unteraufgaben (eine Ebene, Kaskade);
- Wiederholung mit Verlauf;
- Überfällig nach dem Tag der Person;
- Zeitblöcke;
- Archiv und Wiederherstellen in den vorigen Zustand;
- Wiedereröffnen;
- Fortschritt (Meilensteine, gewichtet, Messwert, Aufgaben, manuell; ohne Kriterien „unbestimmt“ statt 0 %);
- Verknüpfungen.

Neu: Volltextsuche in Titel **und** Beschreibung, nur eigene Treffer.

### 5.4 Notizen

Autosave:

- immer nur eine Anfrage unterwegs;
- Versionskonflikt (409) wird erkannt und lässt wählen;
- ohne Verbindung und bei 5xx/429 wiederholt er mit wachsendem Abstand, der Text bleibt im Editor.

Sicherheit:

- Markdown wird ohne `innerHTML` in den Editor gelesen;
- `javascript:`-Links lehnt der Server ab;
- HTML bleibt Text.

Weiter geprüft:

- Archiv und Export nur für die Besitzerin (neu, über die API);
- Volltextsuche (neu, über die API).

**Lücke:** Wer den Tab offline schließt, verliert ungespeicherten Text. Es gibt keinen lokalen Entwurf und keine
Warnung vor dem Verlassen. Datenwiederherstellung gibt es über Archiv/Wiederherstellen und Backups; einen
Versionsverlauf je Notiz gibt es nicht.

### 5.5 Sicherheit

**Neu: IDOR-Durchlauf mit drei Testbenutzern über alle 13 Planner-Ressourcen.** Geprüft wurden jeweils:

- Liste, Detail, PATCH, PUT, DELETE;
- die Aktionen archive, restore, uncomplete, completions, split und export.

Ergebnis:

- Fremde Objekte erscheinen in keiner Liste und liefern immer 404 (nicht 403, also auch kein Hinweis auf ihre
  Existenz).
- Zwölf Versuche, fremde IDs im Request-Body zu verknüpfen, werden abgelehnt: Projekt, Liste, Schlagwort, Elternaufgabe,
  Ordner, Meilenstein, Erinnerung (Aufgabe und Termin), Ausnahme, Zeitblock, Fokus, Umhängen. Annas Daten bleiben
  unverändert.

Anonym:

- jeder Planner-Endpunkt gibt 401.

CSRF, passend zur Architektur:

- Die API nimmt nur das Access-Token im `Authorization`-Header an. Ein Sitzungscookie öffnet sie nicht (getestet: 401).
- Cookie-Routen unter `/auth/` prüfen CSRF (`core/test_auth_phase1.py`).

Weiter:

- Notizinhalte werden nicht geloggt (bestehender Test).
- Abhängigkeiten ohne bekannte Schwachstellen.
- Geheimnisse kommen aus Umgebung oder Datei. Compose bricht ohne `POSTGRES_PASSWORD` ab.

**R1 (neu gefunden, außerhalb des Planners):** Sendet der Browser während einer Seite einen Refresh und wird die
Seite in diesem Moment erneut geladen (zweimal F5), passiert Folgendes:

1. Der Server rotiert das Refresh-Token und sperrt das alte (`ROTATE_REFRESH_TOKENS`, `BLACKLIST_AFTER_ROTATION`).
2. Der Browser verwirft die Antwort mit dem neuen Cookie.
3. Der nächste Refresh schlägt mit 401 fehl, die Person ist abgemeldet.

Das ist im Full-Stack zweimal von zwei Versuchen nachgestellt worden. Es ist ein Bedienproblem, keine Sicherheitslücke.

**Behebung (18.12.2026, auf Auftrag):** Gnadenfrist für das gerade rotierte Token (`core/auth_views._graced_refresh`).

- Die Sitzung (`UserSession`) merkt sich das zuletzt ersetzte Token (`previous_jti`) und den Zeitpunkt der Rotation
  (`rotated_at`, Migration `core/0029`).
- Kommt genau dieses Token binnen `REFRESH_REUSE_GRACE_SECONDS` (Standard 30, `0` = aus), erhält der Browser das
  **aktuelle** Token der Sitzung noch einmal. Es wird kein neues ausgestellt: So bleibt kein zusätzliches gültiges
  Token übrig, und zwei Tabs im Wettlauf sperren sich nicht gegenseitig.
- Voraussetzungen: gültige Signatur und Laufzeit, Sitzung besteht noch, Passwort unverändert, Konto aktiv, aktuelles
  Token weder gesperrt noch abgelaufen.
- Die Frist läuft ab der Rotation und wird nicht verlängert. Ältere Tokens bekommen keine Gnadenfrist.
- Dabei gefunden: Wer sich mit dem gerade rotierten Cookie abmeldete, beendete die Sitzung nicht (das gesperrte Token
  wurde stillschweigend übergangen). Jetzt sperrt das Abmelden auch dann das aktuelle Token und löscht die Sitzung.
- Tests: 7 neue in `core/test_sessions.py` (Neuladen, Idempotenz, Frist abgelaufen, nur das vorige Token,
  Abmelden/Gerät abmelden/Passwortwechsel, gefälschte und fremde Tokens, abschaltbar).
- Full-Stack `e2e-fullstack/sitzung-neuladen.spec.ts`: 3 von 3 bestanden. Gegenprobe mit
  `REFRESH_REUSE_GRACE_SECONDS=0`: der Test scheitert wie erwartet auf der Anmeldeseite.
- Rest-Risiko: Ein gestohlenes, gerade ersetztes Refresh-Token wäre 30 s länger nutzbar. Es ist httpOnly, gilt nur
  für den Pfad `/api/v1/auth/` mit `SameSite=Strict` und nur für eine noch bestehende Sitzung. Übliche Praxis bei
  Token-Rotation (Wiederverwendungsintervall).

### 5.6 Connection Engine

289 Tests in `backend/connections/tests/` decken ab:

- Idempotenz (doppeltes Speichern, gleichzeitige Anlage → 409, Datenbank-Eindeutigkeit);
- Löschen der Quelle oder des Ziels ohne Folgeschäden;
- keine Zyklen (Termin ändert keine Wartung; Einkauf ↔ Vorrat);
- Pausieren und Fortsetzen;
- Ausblenden ohne Eingriff in die Quelle;
- Konsistenzprüfung und Reparatur;
- Rechte, auch bei Entzug der Freigabe.

Die gesamte Backend-Suite einschließlich Finanzen, Haushalt und Reisen ist grün: keine Regression.

**Gefunden und behoben:** Phase 09 hatte zwei Lücken, die beide Backend-Tests rot machten:

- Das Modell `HiddenDerivedItem` fehlte im Datenexport (DSGVO).
- Der Befehl `check_connections` fehlte im Betriebsplan.

### 5.7 Design und UX

Vergleich mit Figma (8-6 Übersicht, 8-125 Kalender-Woche; nur Desktop, hell, noch mit der alten Marke „veyora“)
anhand echter Browseransichten bei 1440 px:

- Aufbau, Hierarchie, Farbwelt und Typografie entsprechen dem Entwurf und dem globalen Designsystem.
- Es gibt keine Verläufe, kein Glas und kein Bento.
- Die Unternavigation ist ein Reiter statt Seitenleiste; das ist bewusst so (eine globale Navigation).

Abweichungen:

- Die Kopfkarte ist Organisations-Violett statt Deep Iris. Das bleibt bewusst offen bis zur Design-Runde des
  Nutzers (`04-overview.md` § 6.6).
- **U1:** In der Wochenansicht nimmt die Liste „Termine dieser Woche“ rechts rund 300 px ein. Die Spalten des Rasters
  werden dadurch schmal und Titel abgeschnitten („Teammee…“). Im Figma-Entwurf hat das Raster die volle Breite.
  **Empfehlung:** In der Wochenansicht die Liste ab ≤ 1440 px einklappbar machen oder weglassen.
- **U2:** Am Rechner stehen bei leeren Notizen vier gleiche Aktionen gleichzeitig auf dem Bildschirm (Kopfknopf,
  „Neue Notiz“, Leerzustand, Editor-Platzhalter). **Empfehlung:** Kopfknopf oder Listenknopf weglassen.

Mobil, Barrierefreiheit und Zustände: siehe `10-responsive-a11y.md`.

**Hardcoding:** In den Planner-Styles stehen 71 feste Farbwerte, vor allem in den älteren Dateien
`org-common.scss` (21) und `org-today.scss` (14). Drei mit identischem Token wurden umgestellt
(`#fff` → `--text-on-accent`). Die übrigen sind technische Schuld; eine Umstellung kann das Aussehen ändern und
gehört in die Design-Runde.

### 5.8 Betrieb (Docker, Deployment)

- Compose hat Healthchecks für PostgreSQL, Redis und Backend, `restart: unless-stopped` und benannte Volumes.
  `POSTGRES_PASSWORD` ist Pflicht. Migrationen laufen bewusst von Hand vor dem Start.
- `check-deploy.sh nginx compose` ist bestanden.
- Backup (`deploy/scripts/backup.sh`: `pg_dump` + private Dateien, verschlüsselt mit `age`) deckt den Planner
  automatisch ab, weil er in derselben Datenbank liegt.
- Wiederherstellung und Neustart sind in Wegwerf-Containern geprüft (§ 4).
- Es gab kein öffentliches Deployment.

## 6. Behobene Fehler (Phase 10 und 11, nicht committet)

| # | Fehler | Behebung |
| --- | --- | --- |
| 1 | Datenexport ohne `HiddenDerivedItem` (Phase 09) | `ausgeblendete_kalendereintraege` im Export |
| 2 | `check_connections` weder im Betriebsplan noch als Werkzeug ohne Zeitplan geführt | Eintrag im Betriebstest, Abschnitt in `deploy/ANLEITUNG.md` |
| 3 | Kopfknopf bricht bei 768 px um | einzeilig |
| 4 | Kalender-Filterchips mit 36 px Trefferfläche | 44 px |
| 5 | Notiz-Suche bei 320 px abgeschnitten | bricht um |
| 6 | Doppelte Notiz-Aktion am Handy | Listenknopf ≤ 760 px aus |
| 7 | Feste Leisten über der Bildschirmtastatur | ausgeblendet, solange ein Textfeld den Fokus hat |
| 8 | Phase-10-Bericht behauptete, es gebe keine Figma-Entwürfe | korrigiert |
| 9 | `#fff` statt Token im Kalender | `--text-on-accent` |

## 7. Klassifizierung der Anforderungen

| Anforderung | Einstufung |
| --- | --- |
| Übersicht | Implementiert und getestet |
| Kalender: Ansichten, Serien, Ausnahmen, Zeitzonen, Sommerzeit, ganztägig/mehrtägig, Jahreswechsel, Schaltjahr, Überlappung, Absagen | Implementiert und getestet |
| Kalender: Ziehen mit Formular-Alternative | Implementiert und getestet |
| Erinnerungen (Push für Termine und Aufgaben) | Implementiert und getestet (Versand mit Testschlüsseln; echte Zustellung auf Geräten nicht geprüft) |
| Aufgaben: Status, Unteraufgaben, Wiederholung, Überfällig, Zeitblöcke, Archiv, Wiedereröffnen | Implementiert und getestet |
| Ziele: Fortschritt, gewichtete Meilensteine, Verknüpfungen | Implementiert und getestet |
| Notizen: Erstellen, Bearbeiten, Volltextsuche, Autosave, Konflikte, Rich-Text-Sicherheit, Archiv, Export | Implementiert und getestet |
| Notizen: Speicherung bei API-Fehlern | Implementiert, aber nicht vollständig getestet (Wiederholung getestet; offline geschlossener Tab verliert Text) |
| Notizen: Datenwiederherstellung | Teilweise implementiert (Archiv und Backup; kein Versionsverlauf) |
| Benutzerbezogene Datenisolation, IDOR | Implementiert und getestet (3 Testbenutzer) |
| Connection Engine (Finanzen, Haushalt, Reisen) | Implementiert und getestet |
| Responsive (320–1920 px) | Implementiert und getestet (Chromium-Emulation, mobile-safari) |
| Barrierefreiheit WCAG 2.2 AA | Implementiert, aber nicht vollständig getestet (axe, Tastatur, Bewegung, Textabstände; keine Screenreader) |
| Docker Compose, Healthchecks, Persistenz, Backup/Restore | Implementiert und getestet (isoliert; nicht auf der Zielhardware) |
| Performance bei realistischen Beständen | Implementiert und getestet (§ 8) |
| Pagination/Lazy Loading großer Listen im Frontend | Teilweise implementiert (Server kann `?page=`, das Frontend lädt alles) |
| Ohne KI voll nutzbar; Trennung zu AI Adapter | Implementiert und getestet (Suite mit `AI_ENABLED=False`) |
| PWA-Offline für den Planner | Nicht implementiert (offline nur Reisen) |
| Fokus umsortieren per Ziehen | Nicht implementiert (eigene Freigabe, `04-overview.md`) |
| Kopfkarte Deep Iris | Blockiert (Design-Runde des Nutzers) |

## 8. Performance – Messbedingungen und Ergebnisse

**Bedingungen:**

- Apple M4, macOS;
- PostgreSQL 16 (Docker, Wegwerf-Container);
- Django im Prozess über den DRF-Testclient (ohne Netz, ohne nginx), `DEBUG=False`;
- je Endpunkt 7 Aufrufe, Median und Maximum ohne den ersten.

**Bestand je Person (zwei Personen, gemessen für eine):**

- 5000 Aufgaben (2000 mit Schlagwort), 40 Projekte, 10 Listen;
- 1000 Notizen à ~6,8 kB;
- 3000 Einzeltermine und 100 Serien (50 täglich, 50 wöchentlich).

Das ist bewusst weit über einem persönlichen Bestand.

| Endpunkt | Median ms | max ms | Abfragen | Einträge | Antwort KB |
| --- | ---: | ---: | ---: | ---: | ---: |
| Aufgaben, Seite 1 | 21 | 24 | 5 | 50 | 40 |
| Aufgaben „Heute“ | 112 | 206 | 4 | 740 | 599 |
| Aufgaben „Alle“ | 786 | 889 | 4 | 4285 | 3461 |
| Aufgaben-Suche | 34 | 281 | 4 | 100 | 81 |
| Notizen (Liste) | 147 | 348 | 3 | 1000 | 6908 |
| Notizen-Volltextsuche | 97 | 98 | 3 | 10 | 69 |
| Kalender Woche | 216 | 332 | 5 | 424 | 253 |
| Kalender Monat | 1312 | 1497 | 5 | 1877 | 1120 |
| Projekte | 26 | 30 | 3 | 40 | 28 |
| Heute | 41 | 43 | 8 | – | 114 |
| Fristen | 4 | 5 | 2 | 0 | 0 |

**Bewertung:**

- Die Zahl der Abfragen ist konstant: kein N+1. Das bestätigt `test_planner_performance.py`.
- Langsam wird es nur bei extremen Mengen. Der Monat mit 50 täglichen Serien ergibt 1877 Vorkommen. Die Notizliste
  überträgt jeden vollen Text (6,9 MB bei 1000 langen Notizen). „Alle Aufgaben“ hat keine Seiten.
- Bei realistischem Bestand bleiben die Antworten klein, erwartet unter 100 ms. Gemessen wurde das nicht, nur
  hergeleitet aus der linearen Größe.
- Die Suche nutzt `icontains` ohne Volltextindex. Für persönliche Bestände reicht das.
- Frontend: Start-Bundle 430,8 kB; Notizbereich und Editor laden nachträglich.

## 9. Bewertung

| Kriterium | Bewertung | Begründung |
| --- | --- | --- |
| Designqualität | gut | ruhig, konsistent mit dem globalen System, keine generischen Muster (§ 5.7); Abzüge für U1, U2 und 71 feste Farbwerte |
| UX | gut | vollständige Zustände (Laden, Leer, Fehler, Speichern, Rückgängig), Touch- und Tastaturbedienung; Abzug für U1 und U2 |
| Architektur | sehr gut | klare Bereichsgrenzen (Prüfskript ohne Verstöße), Connection Engine statt Querimporte, Logik ohne Angular testbar, keine neue Abhängigkeit |
| Sicherheit | gut | IDOR-frei mit 3 Testbenutzern, Header-Token statt Cookie für die API, XSS-sichere Notizen, Abhängigkeiten ohne Befund, Abmelden auch mit rotiertem Token wirksam; kein externer Penetrationstest |
| Performance | gut für persönliche Bestände | konstante Abfragezahlen; Grenzen bei Tausenden Einträgen (§ 8) |
| Wartbarkeit | gut | rund 200 Planner-Backend-Tests, 289 Verbindungs-Tests, 21 E2E-Specs für Planner und Verbindungen, Phasendokumentation; technische Schuld bei Farbwerten und dem großen `organization.ts` |
| Erweiterbarkeit | sehr gut | Registry der Connection Engine, Capability-API vorbereitet, Pagination serverseitig vorhanden |

## 10. Verbleibende Risiken

1. ~~**R1 – Abmeldung bei schnellem Neuladen**~~ behoben (§ 5.5); verbleibend das kurze Wiederverwendungsfenster.
2. **Pagination im Frontend fehlt** (niedrig bei realistischem Bestand, hoch bei Importen von Tausenden Einträgen).
3. **Offline-Verlust von Notiztext beim Schließen des Tabs** (niedrig bis mittel).
4. **Wiederherstellung nie auf der Zielhardware geübt** (mittel; organisatorisch).
5. **Barrierefreiheit nur automatisch und per Tastatur geprüft** (mittel).

## 11. Bekannte Einschränkungen und offene Anforderungen

- Keine Offline-Nutzung des Planners;
- kein Versionsverlauf für Notizen;
- Fokus nicht per Ziehen sortierbar;
- Kopfkarte Deep Iris offen (Design-Runde);
- Figma-Vorlagen nur für Desktop hell;
- Smart Scan und KI-Funktionen bewusst nicht gebaut (Freigabe ausstehend).

## 12. Empfehlungen

1. ~~R1 beheben~~ erledigt (§ 5.5).
2. Notizliste mit Textauszug statt vollem Text und Detailabruf beim Öffnen. Aufgaben in großen Ansichten seitenweise
   laden.
3. Lokaler Entwurf für Notizen (z. B. IndexedDB) und Warnung vor dem Verlassen bei ungespeichertem Text.
4. Wochenansicht: Liste rechts einklappbar (U1); doppelte Notiz-Aktionen am Rechner reduzieren (U2).
5. Feste Farbwerte in `org-common.scss` und `org-today.scss` auf Tokens umstellen, zusammen mit der Design-Runde.
6. Einmal Backup und Wiederherstellung auf dem Zielgerät üben (wie Home, `docs/home/HOME_PRODUCTION_READINESS.md`).
7. Prüfung mit VoiceOver/TalkBack und auf einem echten Telefon.

## 13. Neue Tests dieser Phase

- `backend/organisation/test_planner_release_phase11.py` (9): IDOR mit drei Personen über alle Ressourcen, fremde IDs
  im Body, Jahreswechsel/mehrtägig/Überlappung, Serie mit Absage über den Jahreswechsel, Schalttag, Volltextsuche,
  Notiz-Sicherheit/Archiv/Export, anonym, Cookie öffnet die API nicht.
- `frontend/e2e-fullstack/planner-phase11.spec.ts` (1): Notiz mit Autosave und Termin über das echte Backend, nach
  dem Neuladen vorhanden, für eine zweite Person unsichtbar.
