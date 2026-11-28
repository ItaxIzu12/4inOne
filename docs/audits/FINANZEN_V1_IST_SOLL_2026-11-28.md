# Lumiknot Finance V1 — Ist-Soll-Analyse und Implementierungsplan

Stand: 28.11.2026. Phase „Bestandsanalyse“: **kein Anwendungscode und keine Datenbankstruktur verändert.**

## 0. Grundlage und Vorbehalt

- Auftrag: Bestandsanalyse auf Grundlage der „Finance Master Specification“ (vormals „Veyora Finance“, Produktname jetzt
  **Lumiknot Finance**, Entscheidung des Nutzers vom 28.11.2026).
- **Die Master-Spezifikation selbst liegt noch nicht vor.** Übermittelt wurden bisher nur die Arbeitsaufträge („als
  Referenz dokumentieren“, „Bestandsanalyse durchführen“). Das **Soll** in diesem Dokument stammt deshalb aus den
  verbindlichen Projektdokumenten:
  - `docs/PRODUCT_REQUIREMENTS.md` § 2 (Kernfunktionen Finanzen),
  - `docs/ROADMAP.md` Phase 3 (Finanzen fertigstellen und testen),
  - `docs/DATA_MODEL.md` (Finanzen), `docs/DECISIONS.md` (D11, D17, D18), `docs/ADR-001-OWNERSHIP.md`,
  - `docs/SECTION_IDENTITY.md` (Finanzen: Klarheit, eine große Zahl, Urteile in Worten),
  - `docs/AI_INTEGRATION.md` § 0 und § 4.5 (`categorize_expense`), `docs/CONNECTION_ENGINE.md`,
  - die Design-Referenzen des Nutzers vom 28.11.2026 (Screenshots „Spending Footprint“, „Bill Planner“, „Add
    Transaction“, Sparverlauf), bewertet gegen `AGENTS.md` § 6.
- Sobald die Master-Spezifikation vorliegt, wird die Soll-Spalte (§ 3) abgeglichen und dieses Dokument fortgeschrieben.

Legende Status: **V** vorhanden und tragfähig · **W** wiederverwendbar (Basis für Erweiterung) · **U** unvollständig ·
**F** fehlerhaft · **N** fehlt.

---

## 1. Ist-Zustand

### 1.1 Architektur im Überblick

| Schicht | Ort | Umfang |
|---|---|---|
| Django-App | `backend/finanzen` | ca. 2.900 Zeilen, 24 Migrationen, 27 Testdateien |
| REST privat (aktiv) | `/api/v1/finanzen/private/` → `finanzen/private_urls.py`, `finanzen/private_api.py` | Buchungen, Kategorien, Monatsbudgets, Sparziele, Monats- und Jahresübersicht, Import |
| REST Haushalt (eingefroren) | `/api/v1/finanzen/` → `finanzen/urls.py`, `finanzen/views.py` | nur lesbar (ADR-001, D18); Konten, Abzüge, Analysen, Berichte CSV/PDF |
| Angular | `frontend/src/app/features/finance` | ca. 10.500 Zeilen; eine Seite `/finanzen` mit vier Reitern |
| Demo | `/demo/finanzen` über `data/demo-private-finance-api.ts` | spiegelt Backend-Berechnungen im Browser |
| Datenbank | PostgreSQL 16 (Server, `docker-compose.yml` lokal), SQLite als Rückfall ohne `DATABASE_URL` | |

Abhängigkeiten der App: nur `core` (Haushalte, Berechtigungen, Idempotenz, Drosselung, Registry) und `reportlab`.
Andere Bereiche hängen sich über `core.registry`-Hooks und `connections` an — keine direkten Bereichsimporte. ✔

### 1.2 Datenmodelle (`backend/finanzen/models.py`)

| Modell | Zweck | Eigentum | Status |
|---|---|---|---|
| `Transaction` | Einnahme/Ausgabe, Datum, Kategorie, Notiz, `currency`, `recurring` (bool), Soft-Delete | **entweder** `owner` (privat) **oder** `account` (Haushalt), DB-Constraint `transaction_exactly_one_scope` | V |
| `Category` | Name, feste Farbe, Symbol, `monthly_goal` (Kategorie-Budget), `is_default` | `owner` oder `household`, Constraint | V |
| `MonthlyBudget` | Gesamtbudget ab Monat, `end_month`/`open_ended`, keine Datensätze pro Monat | `owner` | V |
| `SavingsGoal` | Ziel, Stand, Zieldatum, Status, Sparrate mit Zeitraum | `owner` | V |
| `SavingsContribution` | Einzahlung auf ein Sparziel | `owner` | V |
| `Account` | Haushaltskonto (technisch, eins pro Haushalt) | `household` | eingefroren |
| `Budget` | Kategorie-Budget je Haushalt und Monat | `household` | eingefroren |
| `RecurringDeduction` | wiederkehrende Haushaltsabzüge | `household` | eingefroren |

Geld: `DecimalField(max_digits=10, decimal_places=2)`, Grenze 999.999,99 €, Währung **nur EUR** (`CurrencyMixin`,
bewusst, damit keine Währungen vermischt werden). Indizes `(owner, datum)`, `(owner, date)`; Check-Constraints für
Beträge und Zeiträume.

### 1.3 REST-API und Services (privat)

| Endpunkt | Funktion |
|---|---|
| `transactions/` CRUD | Datum ±Grenzen (`booking_date_bounds`), idempotentes Anlegen, Soft-Delete |
| `transactions/import/` | CSV-Import bis 1.000 Zeilen, Dubletten-Erkennung, `dry_run`-Vorschau |
| `transactions/{id}/wiederherstellen/` | Rückgängig nach Löschen |
| `categories/`, `categories/setup/` | eigene Kategorien, Standardsatz, „Sonstiges“ als Auffang |
| `budgets/` | Monatsbudget mit Laufzeit |
| `goals/`, `goals/preview/`, `goals/{id}/preview/` | Sparziele, Vorschau der Planungsauswirkung |
| `summary/`, `summary/year/` | Monats-/Jahreszahlen: ausgegeben, gespart, geplant, verfügbar, Kategorien, Planwarnung (gedrosselt) |

Services: `savings.py` (`SavingsPlanner`, Reservierung von Sparraten, Planwarnung), `private_api.month_figures`,
`planned_expenses`, `recurring_planned`, `budget_categories`; Formel nach `docs/BUDGETS_V1.md`:
`verfügbar = Budget − Ausgaben − gespart`.

### 1.4 Frontend (`frontend/src/app/features/finance`)

| Reiter / Baustein | Dateien | Inhalt |
|---|---|---|
| Übersicht | `overview/finance-overview-tab.*`, `overview/finance-period.*` | Hero „Noch verfügbar“/„Ausgegeben“, letzte Buchungen, „Gut zu wissen“, Budgets, Sparziele, Jahresrückblick, Zeitraumwechsel, Top-Kategorien |
| Transaktionen | `transactions/*` | Liste nach Tagen, Import-Dialog |
| Budgets | `budgets/*` | Monatsbudget, Zeitleiste, Budgetjahr-Dialog, Kategorie-Verwaltung |
| Sparziele | `goals/*` | Ziele, Einzahlungen |
| Editor | `editor/finance-editor.*` | Buchung anlegen/ändern, Kategorie-Vorschlag aus Historie (`shared/category-suggestion.ts`) |
| Daten | `data/private-finance-api.service.ts`, `data/demo-private-finance-api.ts` | REST-Zugriff, Demo-Backend |
| Gemeinsam | `shared/finance-tabs.ts`, `shared/finance-periods.ts`, `shared/finance.i18n.ts` | Berechnungen, Zeiträume, Texte |

Wiederverwendete globale Bausteine: `app-shell`, `app-icon`, `app-field`, `app-select`, `app-date-picker`,
`app-modal`/`app-modal-form`, `app-save-feedback`, `app-mobile-action`, `app-term-hint`, `app-start-guide`,
`app-connections`, `app-auto-links`, `app-link-hints`, `app-spend-curve`. Layout über
`shared/styles/domain-layout` (gleiches Reiter-Muster wie Haushalt).

### 1.5 Authentifizierung und Berechtigungen

- Alle Finanz-Endpunkte: `IsAuthenticated`. Private Daten werden über `get_queryset().filter(owner=request.user)`
  eingegrenzt → fremde IDs liefern 404. Kategorie-Feld einer Buchung nimmt nur eigene Kategorien an (IDOR geschützt).
- Haushaltsfinanzen: `HouseholdScopedPermission` + `LegacyHouseholdFinanceFrozen` (schreibt nur, wenn
  `LEGACY_HOUSEHOLD_FINANCE_WRITABLE`, in `config/settings.py` fest `False`).
- Finanzen werden nach `docs/PRODUCT_REQUIREMENTS.md` § 2 **nie standardmäßig geteilt** — erfüllt: es gibt keine
  Freigabe privater Finanzen.
- Schutz: Idempotenz beim Anlegen/Import, Drosselung der Übersichten (`FinanceSummaryRateThrottle`), Betrags- und
  Datumsgrenzen, CSV-Export gegen Formel-Injektion (`reports._text_cell`).

### 1.6 Connection Engine

- `SavingsGoal` ist als Objekttyp registriert (`connections/registry.py`), verknüpfbar mit anderen Bereichen.
- Automatische Verbindungen (`connections/auto_links.py`): aktive Verträge (Haushalt) und Reisen mit Budget erscheinen
  als **„Geplant“** im Zahlungs-/Abreisemonat und mindern „Noch verfügbar“ (D17); Sparziel-Erinnerungen auf „Heute“.
- Einkäufe aus dem Haushalt werden als private Ausgabe gebucht (`services.book_shopping_expense`).
- Globale Suche und „Heute“ beziehen Finanzdaten über die Registry.

### 1.7 Shared Personal AI Integration Standard

- Finanzen ruft **keine** KI auf. `insights.py` ist ausdrücklich regelbasiert.
- Im Fähigkeiten-Katalog vorgesehen: `categorize_expense` (Status „vorgeschlagen“, `docs/AI_INTEGRATION.md` § 4.5),
  Basis wäre der heutige Historien-Vorschlag. Nicht umzusetzen ohne Freigabe (`AGENTS.md` § 2.5).

### 1.8 Design-System und Marke

- Seite folgt dem Bereichsmuster (Kopf, Reiter, mobile Aktion), Akzent über `--finance-*`/`--area-*`.
- Semantische Tokens werden überwiegend genutzt (`--text-*`, `--surface-card`, `--radius-*`, `--fs-*`).
- **Abweichungen:** rund 60 Zeilen mit festen Farbwerten in 13 Finanz-SCSS-Dateien (z. B. `light-dark(#dcece3,
  #37443c)` in `private-finance.scss`), 42 feste `font-size: …px`, eigene Stilschichten `shared/_fin-look.scss`,
  `shared/finance-blocks.scss` (619 Zeilen), `shared/finance-blocks-late.scss`. `npm run check:brand` meldet sie nicht
  (siehe § 4).

### 1.9 Docker und Betrieb

- Lokal: `docker-compose.yml` mit PostgreSQL 16 und Redis 7, nur an `127.0.0.1` gebunden; Django und Angular laufen
  bewusst außerhalb von Containern.
- Server: `deploy/docker` (Backend-/Web-Dockerfile, `compose.yml`), alternativ systemd (`deploy/ANLEITUNG.md`).
- Finanzen braucht keine eigenen Dienste; `reportlab` für PDF ist die einzige Zusatzbibliothek.

---

## 2. Testbasis (ausgeführt am 28.11.2026)

| Prüfung | Befehl | Ergebnis |
|---|---|---|
| Backend gesamt | `backend/.venv/bin/python -m pytest -q` | **1.376 bestanden** (6:09 min) |
| davon Finanzen | `pytest -q finanzen` | 291 bestanden |
| Django | `manage.py check` | keine Befunde |
| Migrationen | `manage.py makemigrations --check --dry-run` | keine fehlenden Migrationen |
| Architektur / Marke / Doku | `npm run check:architecture`, `check:brand`, `check:docs` | alle ohne Verstoß |
| Frontend-Unit gesamt | `npx ng test --watch=false` | **574 bestanden** (85 Dateien) — siehe Hinweis |
| davon Finanzen | `--include='src/app/features/finance/**/*.spec.ts'` | 75 bestanden |
| Build | `npx ng build` | erfolgreich, 5 Routen vorgerendert |
| E2E Finanzen | 8 Specs, `--project=chromium` | **60 bestanden** (2,2 min) |

**Bestehender Fehler (nicht Finanzen):** Ein erster Lauf der Frontend-Unit-Tests, parallel zu `ng build` und Playwright,
endete mit **5 Fehlschlägen in 4 Dateien** (u. a. die Connections-Spec „shows each connection with what it will do …“).
Allein wiederholt: 574/574 grün. → Zeitabhängige, unter Last instabile Tests („flaky“); als eigener Befund zu beheben.

Nicht ausgeführt: Full-Stack-Specs (`playwright.fullstack.config.ts`), Firefox/WebKit, Deploy-Checks — in dieser Phase
ohne Änderung nicht nötig.

---

## 3. Ist-Soll-Abgleich

| # | Soll (Quelle) | Ist | Status |
|---|---|---|---|
| S1 | Einnahmen und Ausgaben (PR § 2) | `Transaction` privat, CRUD, Soft-Delete, Wiederherstellen, Import | V |
| S2 | Kategorien (PR § 2) | eigene Kategorien, feste Farben, Standardsatz, Auffang „Sonstiges“, Kategorie-Budget | V |
| S3 | Monatsbudgets (PR § 2, BUDGETS_V1) | Gesamtbudget mit Laufzeit, Kategorie-Limits, Budgetjahr | V |
| S4 | Wiederkehrende Kosten „where implemented“ (PR § 2) | nur Flag `recurring` + Erkennung über gleiche Notiz und Kategorie (`recurring_key`); kein Rhythmus, keine Fälligkeit, kein Enddatum | **U** |
| S5 | Sparziele (PR § 2) | Ziele, Sparrate, Zeitraum, Einzahlungen, Planwarnung | V |
| S6 | Überblick letzte Aktivität (PR § 2) | Übersicht mit letzten Buchungen und Zeiträumen | V |
| S7 | Explizite Währung, Decimal (PR § 2) | Decimal überall, Währungsfeld vorhanden, V1 nur EUR | V (Mehrwährung **N**, falls gefordert) |
| S8 | Nicht standardmäßig geteilt (PR § 2) | privat nach `owner`, keine Freigabe | V |
| S9 | Privatsphäre und Berechtigungen (Roadmap Ph. 3) | Owner-Filter, IDOR-Schutz, Tests vorhanden | V (Stilabweichung § 4.2) |
| S10 | Ruhige, vertrauenswürdige Darstellung (D11, SECTION_IDENTITY) | eine große Zahl, Status in Worten | W — Feinschliff und Token-Bereinigung offen |
| S11 | „Spending Footprint“: Ausgaben-Anteile als segmentierter Balken (Referenz) | Top-Kategorien als Liste, Kategoriefarben vorhanden | **N** (Darstellung), Daten **W** |
| S12 | „Bill Planner“: anstehende Zahlungen mit Fälligkeit (Referenz) | „Geplant“ aus Verträgen/Reisen und wiederkehrenden Buchungen, aber ohne eigene Fälligkeitsliste und ohne eigenes Datenobjekt | **U** |
| S13 | Sparverlauf Ist gegen Ziel als Kurve (Referenz) | `app-spend-curve` für Ausgaben; Sparziel-Verlauf nur als Zahlen/Monatsverlauf | **U** |
| S14 | „Add Transaction“: großer Betrag, Umschalter Einnahme/Ausgabe, Kategorie-Chips (Referenz) | Editor mit Feldern und Vorschlag; Aufbau formularlastig | **W** |
| S15 | Konten (Giro, Karte, Bar) | nur technisches Haushaltskonto, privat keine Konten | **N** (nur falls Spezifikation es fordert) |
| S16 | KI-Kategorisierung (AI § 4.5) | Historien-Vorschlag deterministisch | W — KI nur nach Freigabe |
| S17 | Verbindungen zu Reisen/Haushalt (CONNECTION_ENGINE) | Verträge, Reisen, Einkäufe, Sparziele | V |
| S18 | Export eigener Finanzdaten | globale Datenauskunft (`backend/datenexport`); Bericht CSV/PDF nur für eingefrorene Haushaltsfinanzen | **U** |
| S20 | Eine konsistente Rechnung für „Noch verfügbar“ und Warnungen (D17) | `savings.available_for_month` (Sparplan-Warnung) zieht nur wiederkehrende Posten ab, `private_api.month_figures` zusätzlich Verträge, Reisen und vorgemerkte Buchungen → Warnung kann „passt“ melden, obwohl die Übersicht weniger verfügbar zeigt | **F** |
| S19 | Responsiv, WCAG 2.2 AA, Dark Mode (AGENTS § 6) | E2E mit axe auf 360–1440 px für Budgets | V — für Redesign erneut prüfen |

---

## 4. Befunde

### 4.1 Technische Schulden

1. **Zwei Finanzsysteme in einer App.** `Transaction` und `Category` tragen privat **und** Haushalt (nullable `owner`/
   `account`/`household` mit Check-Constraints). Jede neue Funktion muss beide Scopes beachten.
2. **`private_api.py` (640 Zeilen)** vereint Serializer, Views und Berechnungen (`month_figures`, `planned_expenses`);
   **zirkulärer Import** `services` ↔ `private_api` (lokaler Import in `services.py`).
3. **Frontend-Großdateien:** `private-finance.ts` (709), `shared/finance-tabs.ts` (543), `editor/finance-editor.ts` (497).
4. **Doppelte Berechnungslogik:** Demo (`demo-private-finance-api.ts`, `finance-tabs.ts plannedItems/recurringItems`)
   spiegelt Backend-Formeln — Abweichungsrisiko bei jeder Formeländerung.
5. **Wiederkehrend über Notiztext erkannt** (`recurring_key`): Tippfehler oder geänderte Notiz trennt eine Serie.
6. **Bereichseigene Stilschicht** mit festen Farben und px-Schriftgrößen (§ 1.8) statt Tokens/Komponenten.
7. `docs/BUDGETS_V1.md` erklärt Budgets für **eingefroren** — muss durch die neue Spezifikation ausdrücklich abgelöst
   werden.
8. **Sparstand doppelt geführt:** `SavingsGoal.current_amount` wird gespeichert, Änderungen erzeugen zusätzlich
   `SavingsContribution`-Deltas (`private_api.py` `_record`). Zwei Quellen für denselben Wert können auseinanderlaufen.
9. **„Schon gebucht“ über Namensgleichheit:** geplante Verträge/Reisen verschwinden, wenn eine Buchung mit gleichem
   Namen existiert (`auto_links.py`, `casefold()`-Vergleich) — fehleranfällig bei abweichender Notiz.
10. Dev-Rückfall auf SQLite ohne `DATABASE_URL` — Unterschiede zu PostgreSQL (Sortierung, Constraints) nur in CI/Server
   sichtbar.

### 4.2 Sicherheitsrisiken (keins kritisch)

| Risiko | Bewertung |
|---|---|
| Private Endpunkte ohne Objekt-Berechtigungsklasse, nur Queryset-Filter | niedrig: 404 für fremde IDs, getestet. Weicht aber von der Regel in `core/permissions.py` ab („Queryset-Filter allein reicht nicht“). Empfehlung: eine kleine `OwnerScopedPermission` für neue Endpunkte. |
| `transactions/` ohne Paginierung (`pagination_class = None`) | niedrig/mittel: nur eigene Daten, aber Antwortgröße wächst über Jahre unbegrenzt (Leistung, Speicher). |
| `LEGACY_HOUSEHOLD_FINANCE_WRITABLE` | fest `False`; darf nie per Umgebung umschaltbar werden. |
| CSV-Import | begrenzt (1.000 Zeilen), gedrosselt, Dubletten; neue Kategorien entstehen nie aus Dateien. ✔ |

### 4.3 Abhängigkeiten

- Haushalt (Verträge, Einkäufe) und Reisen (Budget) speisen „Geplant“ — Änderungen an `planned_expenses` brauchen
  Tests in `connections` und `reisen`.
- Dashboard und „Heute“ lesen Finanzzahlen über die Registry (`core_hooks.py`).
- Demo-Daten (Sophie/Max/Lena/Jonas) müssen jede neue Funktion mitbekommen.
- KI-Kategorisierung hängt am Personal AI Core (nicht in diesem Projekt zu entwickeln).

### 4.4 Mögliche Datenmigrationen

| Auslöser | Migration |
|---|---|
| Wiederkehrende Zahlungen / „Bill Planner“ als eigenes Objekt | neues Modell (Rhythmus, nächste Fälligkeit, Betrag, Kategorie); optionale Übernahme bestehender `recurring=True`-Serien — **nur nach Freigabe**, Altdaten bleiben unverändert |
| Konten privat | neues Modell + nullable FK an `Transaction`; bestehende Buchungen ohne Konto gültig lassen |
| Mehrwährung | Umrechnungslogik und Summen je Währung; heute bewusst ausgeschlossen |
| Altes Haushaltssystem auflösen | Lösch- oder Umzugsmigration — **destruktiv, nur mit ausdrücklicher Zustimmung** (ADR-001: „nichts gelöscht“) |

---

## 5. Implementierungsplan (Vorschlag, je Schritt Freigabe)

Jeder Schritt: kleine Änderung, Tests, volle Testsuite, Doku (`docs/FINANZEN_V1.md`, Design-Doku bei UI).

| Schritt | Inhalt | Art | Migration |
|---|---|---|---|
| 0 | Master-Spezifikation als `docs/FINANZEN_V1.md` ablegen, `BUDGETS_V1.md` als abgelöst markieren, dieses Dokument abgleichen | Doku | nein |
| 1 | **Design-Grundlage Finanzen:** feste Farben und px-Größen in Tokens überführen, Stilschichten auf globale Komponenten reduzieren — rein visuell, keine Logik | Frontend | nein |
| 2 | **Übersicht neu gewichten:** eine große Zahl, „Spending Footprint“-Balken (Kategorie-Anteile, Werte in Text, nicht nur Farbe), Einnahmen/Ausgaben als zwei Kennzahlen | Frontend, Daten aus `summary/` | nein |
| 3 | **Buchung erfassen:** Betrag groß, Umschalter Einnahme/Ausgabe, Kategorie-Chips, Notiz optional — auf `app-modal-form` und bestehendem Editor | Frontend | nein |
| 4 | **Anstehende Zahlungen** („Bill Planner“): Liste aus vorhandenem „Geplant“ (Verträge, Reisen, wiederkehrend) mit Fälligkeit | Frontend + ggf. kleines Feld im Summary | nein |
| 5 | **Wiederkehrende Zahlungen als Objekt** (Rhythmus, Fälligkeit) — nur wenn die Spezifikation es fordert | Backend + Frontend | **ja** |
| 6 | **Sparverlauf** Ist gegen Plan als ruhige Kurve | Frontend | nein |
| 7 | Technik: Paginierung/Zeitraum für `transactions/`, `OwnerScopedPermission`, `private_api.py` aufteilen (Architekturverbesserung, eigene Freigabe) | Backend | nein |
| 8 | Abschluss: E2E Finanzen + Full-Stack, axe, 390 px/Desktop, hell/dunkel, Demo-Daten | Tests | nein |

Nicht Teil von V1 ohne Freigabe: KI-Kategorisierung, Mehrwährung, private Konten, Auflösung der Haushaltsfinanzen.
