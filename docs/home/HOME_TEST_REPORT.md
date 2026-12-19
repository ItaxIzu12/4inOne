# Lumiknot Home – Testbericht (Phase 11)

Stand 14.12.2026, Branch `reisen/verbindungen-analyse` (PR ItaxIzu12/4inOne#21). Nur Befehle, die tatsächlich liefen,
mit ihrem echten Ergebnis. Alle Tests gegen Testdatenbanken bzw. Wegwerf-Instanzen – **nie** gegen die
Entwicklungsdatenbank oder echte Nutzerdaten.

## 1. Lokal ausgeführt (macOS, 14.12.2026)

| Suite | Befehl | Ergebnis |
| --- | --- | --- |
| Backend komplett (Unit, API, Integration, Connection Engine, Sicherheit; PostgreSQL-Testdatenbank) | `backend/.venv/bin/python -m pytest -q -p no:cacheprovider` | **2405 passed** in 9:39 min (vor den neuen Use-Case-Dateien) |
| Use Cases A–E, G, H (neu) | `pytest haushalt/test_use_cases_phase11.py` | **8 passed** |
| Use Case F mit echtem Serverneustart (neu) | `pytest haushalt/test_persistence_restart.py` | **1 passed** (≈ 29 s; eigene SQLite + Dokumentenordner im Temp-Verzeichnis) |
| Django-Systemcheck | `manage.py check` | keine Probleme |
| Migrationen vollständig | `manage.py makemigrations --check --dry-run` | „No changes detected“ |
| Produktions-Systemcheck (Testumgebung) | `manage.py check --deploy` mit `DEBUG=False` | nur erwartete Meldungen der Testumgebung (SQLite, Konsolen-Mail, Upload-Pfad, Rate-Limit-Cache) – genau die Fehlkonfigurationen, die die eigenen Checks in Produktion verhindern sollen |
| Backup und Wiederherstellung (isoliert) | Skript mit zwei Wegwerf-Containern `postgres:16-alpine`: Migrieren, Daten + Dokument anlegen, `pg_dump --format=custom`, `pg_restore --clean --if-exists --no-owner` in leere Instanz, Dokument-tar zurückspielen | **bestanden**: keine offenen Migrationen, Passwort gültig, Aufgabe, Einkauf, Vorrat 750 g, Rechnung Byte für Byte; Container danach entfernt. **Ohne** `age`-Verschlüsselung (lokal nicht installiert) |
| Python-Abhängigkeiten | `pip-audit -r requirements.txt` | keine bekannten Lücken |
| npm-Abhängigkeiten | `npm audit` | vorher 1 mittel (`css-what`, Build-Werkzeug) → `npm audit fix` (8.0.0 → 8.1.0) → **0** |
| Frontend-Unit- und Komponententests | `npx ng test --watch=false` | **1047 passed** (142 Dateien) |
| Angular-Build (AOT, strikte Typen) | `npx ng build` | erfolgreich |
| Architekturregeln | `npm run check:architecture` | keine Verstöße |
| Responsiv/Barrierefreiheit Haushalt (Phase 10, gleicher Code) | `npx playwright test e2e/haushalt-audit-phase10.spec.ts` u. a. 13 Haushalts-/A11y-Specs | **391 passed** (14.12.2026, Phase 10) |

## 2. In CI ausgeführt (GitHub Actions, Head `5764410f`)

| Job | Inhalt | Ergebnis |
| --- | --- | --- |
| backend | komplette pytest-Suite | pass (13:38 min) |
| frontend | Vitest, Build, Struktur-/Marken-/Doku-Checks | pass |
| fullstack | 19 Specs echte Oberfläche gegen echtes Django (Routinen, Einkauf mit Offline, Vorräte, Inventar, Verbindungen, Dashboard, Reisen, Erstnutzer) | pass (3:44 min) |
| deploy | Deploy-Prüfungen | pass |
| browser | alle Playwright-Specs Chromium + Mobile Safari (WebKit), 1078 Tests | **1059 passed, 1 failed**: `finance-transactions-v1.spec.ts` „Sortierung nach Betrag“ las die Beträge, bevor die Liste neu sortiert war (im Lauf davor bestanden – Timing). Test wartet jetzt auf die Sortierung; lokal 5 × hintereinander bestanden. Kein Fehler in der App |

Die neuen Phase-11-Tests laufen in CI automatisch mit (gleicher pytest-Aufruf), sobald sie gepusht sind.

## 3. Use Cases → Tests

| Use Case | Automatisierter Test | Was durchläuft |
| --- | --- | --- |
| A Haushaltsroutine | `test_use_case_a_weekly_cleaning_routine_completed_late_and_undone` | wöchentliche Reinigung (Kalender) verspätet erledigt → nächster regulärer Termin, Ben sieht den Stand, Rückgängig; erledigungsbasiert → +7 ab heute, Rückgängig, doppeltes Rückgängig = 409 |
| B Vollständiger Einkauf | `test_use_case_b_full_shopping_with_pantry_and_finance_without_duplicates` | Liste, 4 Artikel, 3 abgehakt, Abschluss mit Betrag → 1 Einkauf + 1 Buchung; gleiche Anfrage erneut → `replayed`; neue Anfrage → 400; Rest bleibt offen; Buchung privat; Übernahme in Vorrat einmal |
| C Vorratsverwaltung | `test_use_case_c_batches_consume_move_correct_minimum_and_refused_withdrawal` | 3 Chargen, FEFO-Verbrauch, Umlagern, Inventur, Mindestbestand → „niedrig“ + Einkaufsvorschlag, Überentnahme 400, Bewegungen = Bestand |
| D Inventar und Wartung | `test_use_case_d_item_with_invoice_maintenance_calendar_and_archive` | Gerät mit Kaufdatum, Rechnung, Garantie, Wartungsplan, Planner-Termin, Finanzbuchung; Erledigt → +3 Monate, Termin zieht nach; Archivieren → Termin/Buchung/Dokument bleiben, Status „Quelle archiviert“; Wiederherstellen |
| E Reisevorbereitung | `test_use_case_e_trip_preparation_follows_date_change_without_duplicates` | 3 Aufgaben aus Reise, Datum über Reisen-API verschoben → Aufgaben ziehen mit, erneut anstoßen → keine Duplikate |
| F Persistenz | `test_use_case_f_data_and_documents_survive_logout_login_and_restart` | echte Registrierung mit CSRF, Daten + PDF, Abmelden (Token sofort ungültig), **Serverprozess beendet und neu gestartet**, Anmelden, alles da, PDF Byte für Byte, anonym 401 |
| G Datenisolation | `test_use_case_g_second_user_cannot_reach_anything_of_the_first_household` | 25 Lese-/Schreib-/Löschversuche auf fremde Aufgaben, Listen, Einträge, Vorräte, Chargen, Gegenstände, Dokumente, Wartungen, Planner-, Finanz-, Reise- und Engine-Verbindungen → 404; fremde IDs in eigenen Anfragen abgelehnt; nichts verändert; anonym 401 |
| H Fehler und Wiederherstellung | `test_use_case_h_failed_call_reports_failure…`, `test_use_case_h_simultaneous_changes_stay_consistent` | Buchung schlägt fehl → kein Erfolg, nichts halb gespeichert, Wiederholung gelingt einmal; doppelter Offline-Eintrag → einer; veralteter Stand → 409; parallel: Erledigung, Abschluss, Verbrauch je genau einmal |

Verbindungsabbruch im Browser (offline/online, Warteschlange) prüfen die Full-Stack-Specs `offline.spec.ts` und
`einkauf-phase05.spec.ts` (CI fullstack: pass).

## 4. Nicht ausgeführt und warum

| Test | Grund |
| --- | --- |
| komplette Playwright-Suite lokal | läuft in CI (Job „browser“, § 2); lokal nur die Haushalts-/A11y-Specs (Phase 10) und der korrigierte Finanz-Test |
| Full-Stack-Specs lokal | lokal zuletzt an der Maschinenlast gescheitert (Webserver-Start-Timeout); in CI bestanden |
| Restore mit `age`-Entschlüsselung | `age` lokal nicht installiert |
| Betrieb auf dem Ziel-Heimserver (GEEKOM, Linux), systemd-Timer real, TLS-Zertifikate | kein Zugriff auf die Zielumgebung; ausdrücklich keine produktiven Deployments |
| `deploy/ci/check-deploy.sh` lokal | keine Änderung an `deploy/`; der CI-Job „deploy“ ist grün |
| Echte Geräte, Safari/Firefox von Hand, Screenreader | siehe [HOME_ACCESSIBILITY_AUDIT.md](HOME_ACCESSIBILITY_AUDIT.md) § 5 |
| Push-Zustellung an echte Geräte | nur der Versand-Code ist getestet (Web-Push-Dienst gemockt) |
| Lasttest | nicht beauftragt; Abfragezahlen sind für Listen/Übersichten fest geprüft |
