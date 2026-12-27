# Lumiknot Travel — Testbericht

Lauf vom 27.12.2026 · Branch `reisen/verbindungen-analyse`, Ausgangsstand `8adab2a9` plus die hier beschriebenen
Korrekturen (noch nicht committet) · macOS, lokale Testdatenbanken · Strategie: `TRAVEL_TEST_STRATEGY.md`.

## 1. Ergebnis

| Prüfung | Befehl | Ergebnis |
|---|---|---|
| Django-Prüfung | `manage.py check` | bestanden, 0 Meldungen |
| Migrationen vollständig | `manage.py makemigrations --check --dry-run` | bestanden, keine Änderungen |
| Backend | `python -m pytest -q -p no:cacheprovider` (vier Teile) | **2.753 bestanden**, 0 gescheitert, 0 übersprungen |
| davon Reisen + `website` / `core` + `connections` + `config` | | 761 / 899 |
| davon `finanzen` + `monitoring` + `organisation` / `haushalt` + `datenexport` + `integrations` | | 686 / 407 |
| Struktur, Marke, Dokumente | `npm run check:architecture`, `check:brand`, `check:docs` | bestanden |
| Typprüfung | `npx tsc --noEmit -p tsconfig.app.json` und `tsconfig.spec.json` | bestanden |
| Unit | `npx ng test --watch=false` | **1.127 bestanden** im dritten Lauf; Lauf 1 und 2: 1 gescheitert (§ 3) |
| Build | `npx ng build` | bestanden, Startpaket 437 kB |
| Vorgerenderte Seiten | `npm run build:pages` | bestanden |
| Browser, ganze App | `npx playwright test --project=chromium --workers=3` | **1.070 bestanden**, 0 gescheitert, 16 übersprungen (§ 4) |
| Browser, WebKit | `npx playwright test --project=mobile-safari --workers=2` | **74 bestanden**, 0 gescheitert, 2 übersprungen (§ 4) |
| Full Stack | `npx playwright test -c playwright.fullstack.config.ts --workers=1` | **39 bestanden**, 0 gescheitert |
| Abhängigkeiten | `pip-audit` (Ausnahme CVE-2026-137940 wie im CI), `npm audit` | keine offenen Meldungen; 1 Ausnahme |

## 2. Gefundene und behobene Fehler

| # | Fehler | Korrektur | Test |
|---|---|---|---|
| T-1 | Flug über die Datumsgrenze mit Ankunft am Kalendertag davor (Auckland → Honolulu) wurde abgelehnt | Bei Flügen mit beiden Uhrzeiten zählt der Zeitpunkt; Formular, API und Datenbankregel (Migration `reisen/0034`) | `test_qa_travel`, `reisen-fehler` |
| T-2 | „Entwürfe ohne Termin“: Ladefehler sah aus wie „keine Entwürfe“ | Meldung und „Erneut versuchen“ | `reisen-fehler` |
| T-3 | Karte „Bordkarten“: Ladefehler sah aus wie „keine Bordkarte“ | wie T-2 | `reisen-fehler` |
| T-4 | Löschen oder Zuordnen einer Bordkarte scheiterte ohne sichtbare Meldung (Flüge: gar keine; Reise: hinter der Vollbild-Ansicht) | Meldung in der Ansicht | `reisen-fehler` |
| T-5 | Rote Löschen-Knöpfe im dunklen Modus kaum lesbar (2,15 : 1), Bordkarte und „Konto löschen“ | vorhandene Tokens `--button-danger-*` (6,54 : 1) | axe in `reisen-fehler` (Bordkarte); „Konto löschen“ ohne eigenen Test |
| T-6 | „Reise planen“ aus einer Idee, die nicht lädt: keine Rückmeldung | Meldung in der Liste | ohne eigenen Test |

**Gegenprobe:** `reisen-fehler.spec.ts` lief zusätzlich gegen den Ausgangsstand. Dort scheitern genau die sechs Tests zu
T-1 bis T-4, die übrigen sieben bestehen. Der Backend-Test zur
Datumsgrenze scheiterte vor der Korrektur ebenfalls.

## 3. Gescheiterte Tests

| Test | Ursache | Bewertung |
|---|---|---|
| Unit `household.spec.ts` › „old links land on the new tabs“ (2 von 3 Gesamtläufen) | Zeitgrenze 5 s überschritten; Rechner stark ausgelastet (Last 14–22, andere Projekte liefen mit). Einzeln 0,5 s | kein Produktfehler, aber lastabhängig wacklig; Zeitgrenze nicht verändert |

Beim Schreiben der neuen Tests scheiterten zunächst einige an falschen Annahmen im Test (Feldname, Kategorie, erwartete
Antwort 404 statt leerer Liste). Diese wurden im Test berichtigt.

## 4. Übersprungene Tests

| Tests | Anzahl | Grund |
|---|---|---|
| `finance-visual-audit.spec.ts` | 14 | erzeugt nur Bilder, läuft mit `FINANCE_AUDIT=1` |
| `place-input.spec.ts` (Reiseziel, Unterkunft) | 2 | Ortsvorschläge in Reisen auf Wunsch seit 13.11.2026 aus |
| WebKit `landing-journey.spec.ts` | 2 | Tastatur und Überfahren gibt es nur am Rechner |

## 5. Nicht ausgeführt

| Prüfung | Grund |
|---|---|
| Echtes iPhone oder Android, iOS-Simulator | kein Gerät angebunden, Xcode fehlt |
| Push auf Geräten, Kamera-Scan mit Kamera | braucht HTTPS und ein Gerät |
| Teilen einer Reise über zwei Konten im Browser | Link kommt per E-Mail; im Backend geprüft |
| `deploy/ci/check-deploy.sh` | keine Änderung an `deploy/` in diesem Auftrag |
| Migration `0034` auf der Entwicklungsdatenbank | nur auf Testdatenbanken angewendet |
| Lint | kein eigenes Lint-Werkzeug eingerichtet; ersetzt durch die Struktur-, Marken- und Typprüfung |
| Formatierung (`prettier --check`) | stichprobenartig gelaufen, meldet Abweichungen auch in unveränderten Dateien; im CI nicht verlangt, nichts umformatiert |
| CI für diesen Stand | noch nicht gepusht |

## 6. Neue Tests

- `backend/reisen/test_qa_travel.py`: 18 Fälle (Datumsgrenze, Jahreswechsel, halbe Stunden, Schalttag, Statusmatrix,
  Packfortschritt, gleiche Budgetsumme, keine Nebenwirkungen auf andere Bereiche).
- `frontend/e2e/reisen-fehler.spec.ts`: 13 Fälle (Laden, API-Fehler, Rechte, Datumsgrenze).
- `frontend/e2e-fullstack/reise-szenarien.spec.ts`: 4 Fälle (Szenarien 5, 6 + 7, 9, 10).
