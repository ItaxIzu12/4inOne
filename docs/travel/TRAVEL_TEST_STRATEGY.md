# Lumiknot Travel — Teststrategie

Stand 27.12.2026 · Ergebnisse des letzten Laufs: `TRAVEL_TEST_REPORT.md` · Auswirkungen auf andere Bereiche:
`TRAVEL_REGRESSION_REPORT.md` · Fertig-Kriterien: `TRAVEL_DEFINITION_OF_DONE.md`.

## 1. Ebenen

| Ebene | Werkzeug (vorhanden) | Prüft | Ort |
|---|---|---|---|
| Backend | pytest, Django-Testdatenbank (PostgreSQL) | Regeln, Rechte, Rechnen, Zeiten, Dateien, Migrationen | `backend/reisen/test_*.py`, `backend/connections/tests/` |
| Unit | vitest über `ng test` | reine Logik und Komponenten ohne Browser | `*.spec.ts` neben dem Code |
| Browser | Playwright, Backend nachgestellt oder Demo | Bedienung, Zustände, Barrierefreiheit (axe), 390 px | `frontend/e2e/reisen*.spec.ts`, `boarding-pass.spec.ts` |
| Full Stack | Playwright gegen echtes Django | ganze Abläufe über mehrere Bereiche, zweites Konto | `frontend/e2e-fullstack/` |

Es wurde kein neues Testframework eingeführt. Eine Regel wird auf der **niedrigsten** Ebene geprüft, die sie
beweisen kann; Full Stack nur für Abläufe, die Frontend und Backend zusammen brauchen.

## 2. Regeln

- Nur erfundene Daten (Sophie, Max, Lena, Jonas; Bordkarten „MUSTER/…“, Beispiel-Airlines). Keine echten Buchungen,
  Bordkarten, Ausweise.
- Full Stack läuft fest in `Europe/Berlin` (Browser und Testprozess, `playwright.fullstack.config.ts`) wie das Backend;
  sonst weichen auf einem UTC-Rechner die Kalendertage kurz nach Mitternacht voneinander ab.
- Nie gegen die Entwicklungsdatenbank: pytest legt eigene Testdatenbanken an, Full Stack eine eigene SQLite-Datei.
- Jeder behobene Fehler bekommt einen bleibenden Test, der ohne die Korrektur scheitert.
- Ein Ladefehler sieht nie aus wie „nichts vorhanden“; ein gescheiterter Klick nie wie Erfolg.
- Zeiten immer mit Ortszeit **und** Zeitpunkt prüfen; Geld als Dezimalzahl, nie als Fließkommazahl.
- Fremd, unbekannt und gelöscht ergeben dieselbe Antwort.
- Ein nicht ausgeführter Test wird als „nicht ausgeführt“ berichtet, nie als bestanden.

## 3. Backend: Anforderung → Tests

| Anforderung | Tests (`backend/reisen/`, sonst angegeben) |
|---|---|
| Reiseerstellung, Zeiträume | `test_reisen_v1`, `tests`, `test_my_trips`, `test_qa_travel` (Schalttag, Jahreswechsel) |
| Statusübergänge | `test_lifecycle`, `test_qa_travel` (Statusmatrix) |
| Bearbeiten und Löschen | `test_my_trips`, `tests`, `test_reisen_v1` |
| Flugsegmente | `test_flights`, `test_flight_system` |
| Flugzeiten, Zeitzonen, Datumswechsel | `test_flight_system`, `test_qa_travel` (Datumsgrenze, halbe Stunden) |
| Unterkünfte, Transport, Aktivitäten | `test_planning`, `test_bookings` |
| Buchungsinformationen | `test_bookings`, `test_access_crypto` |
| Dokumentenberechtigungen | `test_documents`, `test_documents_checklists`, `test_security_audit` |
| Uploadvalidierung, PDF- und PKPASS-Import, Duplikate | `test_boarding_import`, `test_boarding`, `test_security` |
| Checklistenvorlagen und -fortschritt | `test_documents_checklists`, `test_qa_travel` |
| Budgetberechnung | `test_budget`, `test_split`, `test_qa_travel` |
| Währungsumrechnung | `test_reisen_fx` |
| Erstattungen | `test_budget_finance`, `connections/tests/test_trip_finance_refund` |
| Connection-Engine-Verbindungen | `connections/tests/` (27 Dateien), `test_extension_boundaries` |
| Erinnerungen | `test_reminders_inapp`, `test_reminders_r3`, `test_reminders_r6`, `test_trip_reminders`, `test_reminder_settings` |
| Rechte auf jeder Route | `core/test_permission_matrix.py`, `test_security`, `test_security_audit` |

## 4. Frontend: Anforderung → Tests

| Anforderung | Browser (`frontend/e2e/`) | Unit (`features/travel/`) |
|---|---|---|
| Routing | `reisen-navigation` | `travel.spec`, `shared/travel-subnav.spec` |
| Reiseübersicht | `reisen-dashboard`, `reisen-reise-detail` | `home/travel-home.spec`, `shared/overview-logic.spec` |
| Formulare und Validierung | `reisen`, `reisen-planung`, `reisen-fluege`, `reisen-fehler` | `travel.spec`, `shared/booking-logic.spec` |
| Suchen und Filtern | `reisen-meine-reisen`, `reisen-entdecken`, `reisen-fluege` | `list/trip-list-logic.spec`, `shared/idea-logic.spec` |
| Statusdarstellung | `reisen-absage`, `reisen-meine-reisen` | `shared/trip-lifecycle.spec` |
| Flugkarten | `reisen-fluege` | `shared/flight-logic.spec` |
| Dokumente, Bordkarten | `reisen`, `boarding-pass`, `reisen-offline` | `shared/document-logic.spec`, `shared/boarding-*.spec` |
| Checklisten | `reisen`, `reisen-einkauf` | `packing/trip-packing.spec`, `shared/checklist-template-logic.spec` |
| Laden und Leerzustände | `reisen-fehler`, `reisen` | – |
| API-Fehler | `reisen-fehler`, `error-notice` | `home/travel-home.spec` |
| Berechtigungsfehler | `reisen-fehler` (403 beim Speichern, nur Lesen) | – |
| Mobile Navigation | `reisen-navigation`, `reisen-responsive`, `mobile-domain-controls` | – |
| Tastatur, axe | `reisen-tastatur`, `reisen-a11y` | – |

## 5. End-to-End-Szenarien (echtes Backend)

| # | Szenario | Spec in `frontend/e2e-fullstack/` |
|---|---|---|
| 1 | Reiseidee speichern und in eine Reise übernehmen | `entdecken` |
| 2 | Reise anlegen, Flug hinzufügen | `buchungen`, `fluege` |
| 3 | Unterkunft und Aktivitäten planen | `planung` |
| 4 | Original-Bordkarte importieren und zuordnen | `bordkarte`, `fluege` |
| 5 | Reiseausgaben mit Finanzen verbinden | `reise-szenarien` |
| 6 | Vorbereitung und Packliste | `reise-szenarien` (Packliste), `erstnutzer` 6 (Aufgabe) |
| 7 | Check-in-Erinnerung | `reise-szenarien` (eigene Erinnerung) |
| 8 | Reise stornieren, Verknüpfungen behandeln | `reise-absage` |
| 9 | Reise abschließen, Ausgaben prüfen | `reise-szenarien` |
| 10 | Zugriff eines zweiten Kontos verhindern | `reise-szenarien`, `erstnutzer` 11 |

## 6. Befehle

```bash
# backend/
.venv/bin/python manage.py check
.venv/bin/python manage.py makemigrations --check --dry-run
.venv/bin/python -m pytest -q -p no:cacheprovider
# frontend/
npm run check:architecture && npm run check:brand && npm run check:docs
npx tsc --noEmit -p tsconfig.app.json && npx tsc --noEmit -p tsconfig.spec.json
npx ng test --watch=false
npx ng build && npm run build:pages
npx playwright test --project=chromium
npx playwright test -c playwright.fullstack.config.ts --workers=1
```

Unit-Tests allein laufen lassen: Auf einem stark ausgelasteten Rechner überschreiten einzelne Tests die 5 Sekunden.
Ein eigenes Lint-Werkzeug gibt es nicht; `check:architecture` und `check:brand` prüfen Struktur und Marke.

**Wann was:** bei jeder Änderung an Reisen die betroffenen Tests aller Ebenen; vor dem Pushen alle Reisen-Tests, Build
und Prüfungen; im CI (`.github/workflows/tests.yml`) alles einschließlich WebKit.

## 7. Bekannte Grenzen

- Echte Geräte (iPhone, Android), Push und Kamera-Scan am Gerät sind nur von Hand prüfbar.
- Teilen einer Reise über zwei Konten braucht einen Link aus einer E-Mail; geprüft wird es im Backend.
- Die Tests verwenden nachgebaute Bordkarten; Originale einzelner Airlines können abweichen.
- Lasttests gibt es nicht.
