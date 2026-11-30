# Lumiknot Reisen — Current State Audit

Stand: 30.11.2026 · Phase: Bestandsanalyse. **Kein Anwendungscode, keine Migration und kein Test verändert.**
Produkt: **Lumiknot** (vormals Veyora und 4inOne). Bereich: Reisen, technische ID `travel`.

Zusammengehörige Dokumente:

- `docs/reisen/REISEN_CURRENT_STATE_AUDIT.md`: dieses Dokument (Architektur, Befunde, Risiken)
- `docs/reisen/REISEN_FEATURE_INVENTORY.md`: jede Funktion mit Klassifizierung
- `docs/reisen/REISEN_DEVELOPMENT_STATUS.md`: Entwicklungsstand, Tests, technische Schulden, offene Entscheidungen
- Vorgänger: `docs/audits/REISEN_V1_BESTANDSANALYSE_2026-11-30.md` (erste Analyse am selben Tag, hier fortgeschrieben)
- Fachliche Referenz: `docs/REISEN_V1.md`, `docs/BORDKARTE_KONZEPT.md`

**Pfadkonvention:** Der Auftrag nannte `docs/travel/TRAVEL_*.md`. Bereichsdokumente heißen im Projekt deutsch und in
Großbuchstaben (`docs/REISEN_V1.md`, `docs/FINANZEN_V1.md`). Themenordner gibt es schon (`docs/qa/CONNECTION_V2_*.md`,
`docs/beta/`). Deshalb liegen die drei Dokumente unter `docs/reisen/REISEN_*.md`. Nur der Code-Ordner heißt
`features/travel` (`docs/NAMING_CONVENTIONS.md`).

---

## 0. Methode und Kennzeichnung

| Zeichen | Bedeutung |
|---|---|
| **[G]** | geprüfte Tatsache: Code gelesen, Befehl oder Test am 30.11.2026 ausgeführt |
| **[D]** | steht so in der Projektdokumentation, nicht einzeln nachgeprüft |
| **[A]** | Annahme oder fachliche Einschätzung |

Am 30.11.2026 ausgeführt (Ergebnisse in § 9):

- Backend: `pytest reisen connections/tests/test_trip_overview.py core/test_permission_matrix.py datenexport`,
  `manage.py check`, `manage.py makemigrations --check --dry-run`
- Frontend: `ng test --include=src/app/features/travel/**`, `npm run check:architecture`, `npm run check:brand`,
  `npm run check:docs`
- E2E: `e2e/reisen.spec.ts`, `e2e/boarding-pass.spec.ts` (Chromium, Demo) und `e2e-fullstack/bordkarte.spec.ts`
  (echtes Backend mit eigener Temp-SQLite, nie `backend/db.sqlite3`)
- eine Wegwerf-Probe gegen die API mit ungültigen Parametern (im Notizordner der Sitzung, nicht im Repository)

Nicht ausgeführt: volle Backend- und Frontend-Suite, `ng build`, Sichtprüfung im Browser, Tests auf echten Geräten
(iOS/Android, PWA-Installation).

---

## 1. Repository-Struktur des Bereichs

### 1.1 Backend `backend/reisen/` [G]

| Datei | Zeilen | Inhalt |
|---|---:|---|
| `models.py` | 367 | `Trip`, `TripScopedModel` (abstrakt), `PackingItem`, `TripTask`, `TripEvent`, `BudgetCategory`, `TripExpense`, `TripSettlement`, `TripBudgetCategory`, `TripParticipant`, `BoardingPass` |
| `serializers.py` | 421 | Validierung (Zeitraum, Ziel, Stornofrist, Gepäck, Zuständigkeit, Zahler/„für wen“, Begleichung), `TripScopedSerializer.validate_trip` (Schreibrecht) |
| `views.py` | 254 | `TripViewSet` (+ `summary`, `balances`, `overlaps`), `TripScopedViewSet` und fünf Ableitungen, `TripParticipantViewSet`, `trips_visible_to`, `annotate_trip_counts` |
| `permissions.py` | 60 | `TripAccessPermission`, `TripContentAccessPermission`, `TripParticipantManagePermission` |
| `boarding.py` / `boarding_views.py` | 280 / 122 | Bordkarten: `.pkpass`, Bild, PDF lesen, BCBP parsen, Verschlüsselung, API |
| `split.py` | 104 | Kosten teilen, wenigste Überweisungen |
| `expense_fx.py` | 93 | FX-Schnappschuss je Ausgabe, `backfill_pending` |
| `core_hooks.py` | 132 | Registrierung bei `core/registry.py` (Einladungen, Kontakte, Orte, Startleitfaden, Aufräumen, `TRIP_SOURCES`) |
| `urls.py` | 31 | Router unter `/api/v1/reisen/` |
| Migrationen | 15 | `0001_initial` … `0015_boarding_pass` |
| Tests | 7 Dateien | `tests.py`, `test_reisen_v1.py`, `test_boarding.py`, `test_split.py`, `test_reisen_fx.py`, `test_migration_0009/0011/0012.py` |

Es gibt **keine** `services.py` und **kein** `public.py`. Die Geschäftslogik steckt in Serializern, Views und
Hilfsmodulen (`split.py`, `expense_fx.py`, `boarding.py`) [G].

### 1.2 Frontend `frontend/src/app/features/travel/` [G]

46 Dateien, rund 11.000 Zeilen.

| Ordner/Datei | Inhalt |
|---|---|
| `travel.ts` (1.641) / `travel.html` (718) | Seitenkomponente `Reisen`: Routing über Query-Parameter, Laden, **alle Dialoge** (Reise, Aufgabe, Packstück, Ausgabe, Programm, Budget, Teilnehmer, Vorschläge) |
| `travel.scss` (457) + `travel-late.scss` (454) + `trip-dialogs.scss` (176) | Bereichsstile. `travel-late.scss` gibt es nur wegen des 12-kB-Stilbudgets je Datei. |
| `list/` | `TripList` (Meine Reisen) |
| `overview/` | `TripOverview` (Countdown, Kacheln, Eckdaten, Stornofrist, Bordkarten) |
| `itinerary/` | `TripItinerary` (Ablauf je Tag) |
| `planning/` | `TripPlanning` (Aufgaben, Teilnehmer, Anreise/Unterkunft) |
| `packing/` | `TripPacking` |
| `budget/` | `TripBudget`, `TripSplit` |
| `shared/` | `travel-logic.ts` (489, reine Logik), `trip-suggestions.ts`, `trip-pass.*` (Bordkarten-Kachel „Demnächst“), `boarding/*` (Liste, Vollbild), `boarding-logic.ts`, `boarding-offline.ts` |
| `data/` | `travel-api.service.ts` (`ReisenApi`, 320), `demo-travel-api.ts` (`DemoReisenApi`, 601) |

### 1.3 Routing und State Management [G]

- Route `/reisen` in `frontend/src/app/app-area.routes.ts`: `loadComponent` (lazy), Titel über
  `brandTitle('Reisen')`. Schutz durch `authGuard` (`app.routes.ts`) und `onboardingGuard`. Alte `/app/reisen`-Links
  werden umgeleitet, auf GitHub Pages führt `/reisen` zu `/demo/reisen`.
- Navigation innerhalb der Reise über Query-Parameter `?trip=<id>&tab=ablauf|planung|packliste|budget`. Die
  Zurück-Taste funktioniert, alte Links werden übersetzt [D: `REISEN_V1.md`; G: Unit-Test „alte Links“ grün].
- **State:** Angular Signals in der Seitenkomponente (87 `signal`/`computed` in `travel.ts`). Es gibt keinen Store.
  Die Reiter bekommen Daten über Inputs, Änderungen laufen optimistisch mit Rücknahme bei Fehlern [D].
- **API:** `ReisenApi` (`providedIn: 'root'`, `HttpClient`). Die Demo tauscht den Dienst per DI aus
  (`demo.routes.ts`: `{ provide: ReisenApi, useClass: DemoReisenApi }`). Auch `dashboard`, `sharing` und
  `trip-split`/`boarding-passes` nutzen `ReisenApi`, und zwar über `data/`, wie die Architekturregel es verlangt.

---

## 2. Datenmodell (PostgreSQL) [G]

```
Trip (owner → User)
├── TripParticipant (user, role OWNER|EDITOR|VIEWER, unique trip+user)
├── TripTask (assignee → User, SET_NULL)
├── TripEvent (kind, starts_at, ends_at ≥ starts_at)
├── PackingItem (category, packed_at)
├── TripBudgetCategory (unique trip+category, ≥ 0)
├── TripExpense (amount ≥ 0, currency, FX-Schnappschuss, paid_by, shared_with M2M)
├── TripSettlement (from ≠ to, amount > 0)
└── BoardingPass (owner → User, barcode_ciphertext, Klartext-Metadaten, pnr_hint gekürzt)
```

- Constraints: `trip_end_after_start`, `trip_budget_not_negative`, `trip_event_end_after_start`,
  `trip_expense_not_negative`, `trip_settlement_positive`, `trip_settlement_two_people`, Eindeutigkeiten. Indizes auf
  `owner+start_date` und `trip+status/date/starts_at`.
- Unterkunft und Transport sind **Freitextfelder** am `Trip` (`accommodation`, `accommodation_area`,
  `transport_type`, `transport_note`, `free_cancellation_until`). Es gibt kein eigenes Unterkunfts- oder Flugmodell.
- `TripEvent.starts_at`/`ends_at` sind `DateTimeField` ohne eigene Zeitzonenangabe je Ort. Bordkarten-Zeiten sind
  Text (`CharField(20)`).
- `makemigrations --check`: **No changes detected** [G]. Datenmigrationen 0009/0011/0012 sind getestet.

---

## 3. REST-API `/api/v1/reisen/` [G]

| Endpunkt | Methoden | Recht |
|---|---|---|
| `trips/` | GET (`?scope=`), POST | sichtbar = Ersteller oder Teilnehmer |
| `trips/<id>/` | GET, PUT/PATCH, DELETE | schreiben: Ersteller oder Rolle OWNER |
| `trips/<id>/summary/`, `trips/<id>/balances/` | GET | wie Lesen |
| `trips/overlaps/` | GET | nur sichtbare Reisen |
| `tasks/`, `events/`, `packing-items/`, `expenses/`, `budget-categories/` | CRUD, `?trip=` | schreiben: Ersteller, OWNER, EDITOR |
| `packing-items/zuruecksetzen/` | POST `?trip=` | Schreibrecht |
| `settlements/` | GET, POST, DELETE | Schreibrecht |
| `participants/` | GET, PATCH, DELETE (kein POST → Einladung) | verwalten: Ersteller/OWNER, sich selbst entfernen: alle |
| `boarding-passes/` | GET `?trip=`, POST (Datei oder JSON) | nur die eigene Person, Throttle `boarding_pass` |
| `boarding-passes/<id>/` | DELETE | nur die eigene Person |

Alle Antworten tragen `Cache-Control: no-store`. Die Ausgaben-Anlage ist idempotent (`@idempotent`).

---

## 4. Fachbereiche im Detail

Die Klassifizierung je Funktion steht in `docs/reisen/REISEN_FEATURE_INVENTORY.md`. Hier nur die tragenden Befunde.

### 4.1 Reiseverwaltung und Detailansicht

Vollständig und getestet [G]. Meine Reisen mit Bevorstehend/Vergangen/Abgesagt, Reise-Dialog in Schritten,
Überschneidungshinweis, Übersicht mit Countdown und Kennzahlen aus einem Endpunkt. Die Reiseliste zählt mit Subqueries
in einer Abfrage, die Query-Anzahl ist getestet [D].

### 4.2 Planung, Aktivitäten, Unterkünfte, Transport

- Aufgaben und Ablauf (Programmpunkte nach Art, Tag, Uhrzeit, Ort, Notiz) sind vollständig [G].
- **Unterkunft:** genau eine pro Reise, als Freitext, mit einer Stornofrist. Mehrere Hotels gehen nur als
  Programmpunkte ohne eigene Frist [G].
- **Transport:** Verkehrsmittel als Auswahl und eine Notiz. Fahrten stehen im Ablauf als „Unterwegs“ [G].

### 4.3 Flüge, Bordkarten, Buchungsinformationen

- **Bordkarte Schritt 1** ist vollständig: `.pkpass`, Screenshot (erst im Browser per `BarcodeDetector`, sonst auf dem
  Server mit `zxing-cpp`) und PDF (`pypdfium2`, drei Seiten). Bild und PDF werden nicht gespeichert, der Code nur
  verschlüsselt. Full-Stack-Test grün [G].
- **Flug als Objekt** gibt es nicht. Bordkarte und Programmpunkt „Unterwegs“ beschreiben denselben Flug unabhängig
  voneinander [G].
- **Buchungsinformationen** gibt es nur als Freitext in Notizen. „Buchung übernehmen“ (Schritt 2) und Live-Status
  (Schritt 3) sind nicht gebaut und brauchen eine Freigabe [D: `BORDKARTE_KONZEPT.md`].

### 4.4 Dokumente und Checklisten

- **Checklisten:** Packliste mit Kategorien, Vorlagen aus festen Regeln und Zurücksetzen ist vollständig. Aufgaben
  dienen als To-do-Liste [G].
- **Dokumentenverwaltung:** im Reisebereich nicht vorhanden. Es gibt nur die Packlisten-Kategorie „Wichtige
  Dokumente“ als Häkchen. `REISEN_V1.md` schließt Dokumente für V1 aus [D]. Für Uploads steht `core/files.py` bereit
  [G: vorhanden; A: Eignung für Reisedokumente nicht geprüft].

### 4.5 Reisebudget und Finanzverknüpfungen

- Budget, Kategorien, Ausgaben in Fremdwährung mit Backend-FX-Schnappschuss und „Wer schuldet wem“ sind vollständig [G].
- Reiseausgaben erzeugen **keine** Transaktion in Finanzen [D, laut `REISEN_V1.md` getestet].
- **`TRIP_FINANCE`** („Reisebudget in Finanzen planen“) gibt es nur für die Person, die die Reise angelegt hat, und
  **nur in EUR** (`connections/auto_links.py` `trip_finance_problem`: „Finanzen plant nur Beträge in Euro“) [G]. Das
  widerspricht dem Grundsatz „keine Währung bevorzugt, Ziel ist die Heimatwährung“ (`REISEN_V1.md`, Budget). Wer CHF als
  Heimatwährung hat oder eine Reise in JPY plant, kann die Funktion nicht nutzen [A: Bewertung]. Ob das an einer Grenze
  von Finanzen liegt oder an der Verbindung, ist nicht geprüft.
- Finanzen liest Reisen nur über den Hook `TRIP_SOURCES` [G].

### 4.6 Connection Engine [G]

- Registriert: `ObjectType.TRIP` in `connections/registry.py` mit Relationen zu Sparziel, Haushaltsaufgabe, Aufgabe,
  Termin, Vertrag und Transaktion.
- AutoLinks: `TRIP_CALENDAR` (Zeitraum und Stornofrist), `TRIP_ITINERARY` (Programmpunkte), `TRIP_FINANCE`. Alle sind
  abgeleitet, und die Rechte werden bei jedem Lesen geprüft.
- Heute/Startseite (`connections/today.py`), Suche (`connections/search.py`), Reise-Übersicht für Erinnerungen und
  Sparziel (`connections/trip_overview.py`, ohne Oberfläche im Reisebereich [D]).
- Reisen importiert weder `connections` noch andere Areale [G: grep, `check:architecture` grün].

### 4.7 Designsystem, Logo, Tokens

- Logo und Titel laufen zentral über die App-Shell (`<app-brand>`) und `brandTitle()`. `check:brand` ist grün [G].
- Bereichsakzent `--travel-accent` mit Hell/Dunkel-Varianten in `tokens.css`/`theme-dark.css` [G].
- **Abweichungen** [G]:
  - rund 15 feste Farbwerte in `travel-late.scss`;
  - `BUDGET_COLOR` mit 7 Hexwerten in `shared/travel-logic.ts`;
  - `color: #fff` für `.primary` in `travel.scss`.

  `check:brand` erkennt das nicht, weil es nur Namen und Konfiguration prüft.
- **Folge:** Im dunklen Modus haben primäre Knöpfe weiße Schrift auf `#6cc3e0`, Kontrast **1,99:1**. axe meldet das
  als serious, drei E2E-Tests schlagen fehl [G]. Ursache sehr wahrscheinlich `--accent` + `#fff` statt `--travel-on`
  [A: aus dem Code abgeleitet].
- Reisen hat die Stufe-1-Verfeinerung, die Finanzen am 29.11. bekam, noch nicht erhalten. Eine eigene Reise-Identität
  wie „Finance Evergreen“ wäre eine Markenentscheidung der Stufe C (`docs/BRAND_GOVERNANCE.md` § 5) [G/D].

### 4.8 Responsive Design und PWA

- E2E prüft 360, 390, 430 px, Tablet und Desktop ohne Querscrollen, dazu axe, Tastatur und 44-px-Ziele [G: Tests
  gelaufen; nur der Kontrast schlägt fehl].
- PWA: `frontend/public/manifest.webmanifest`, `ngsw-config.json` (App-Shell prefetch, Assets lazy, **keine
  `dataGroups`**) [G]. Offline gibt es nur Bordkarten (`localStorage`, Seite `/offline`). Ablauf, Packliste und
  Unterkunft fehlen offline [G].
- Installation und Wake Lock auf echten Geräten: **nicht überprüfbar** in dieser Umgebung.

### 4.9 Authentifizierung, Autorisierung, Datenisolation [G]

- Alle Endpunkte verlangen `IsAuthenticated`. Fremde bekommen 404, auch für Summary, Inhalte, Überschneidung und
  Bordkarten. Die Permission-Matrix (`core/test_permission_matrix.py`) deckt Reise, Packliste, Aufgabe, Programmpunkt
  und Ausgabe ab, jeweils mit einer privaten Gegenprobe. Sie ist grün.
- Rollen: Die Reise selbst ändern nur Ersteller und OWNER. Inhalte ändern zusätzlich EDITOR, VIEWER liest nur.
  Teilnahme gibt keinen Zugriff auf andere Bereiche [D: getestet laut `REISEN_V1.md`].
- Bordkarten gehören immer genau einer Person, auch in geteilten Reisen.
- **Lücken:** siehe § 6 (500 bei ungültigem `?trip=`, kein Schreib-Throttle, Klartext-Bordkarte im Browser).

### 4.10 Shared Personal AI Integration Standard [G]

- Reisen ruft den Adapter `backend/integrations/ai` nirgends auf und bringt keine eigenen Modelle oder SDKs mit. Das
  entspricht `AGENTS.md` § 2.5/2.6.
- Im Katalog (`docs/AI_INTEGRATION.md` § 4.5) stehen für Reisen `suggest_packing`, `extract_document` und `ocr` als
  „vorgeschlagen“. Smart Scan und Bordkarte Schritt 2 sind zurückgestellt [D]. Die deterministische Basis für
  `suggest_packing` ist `shared/trip-suggestions.ts` [G].
- Für den künftigen Anschluss vorbereitet: Kontext `area='reisen'` im Client [G: `integrations/ai/client.py`].

---

## 5. Abhängigkeiten

| Von → Nach | Art | Beleg |
|---|---|---|
| Reisen → `core` | Kontakte, Einladungen, Heimatwährung, FX, Idempotenz, Throttling, Registry-Hooks | `reisen/core_hooks.py` |
| Finanzen → Reisen | Hook `TRIP_SOURCES` (Budgets) | `core_hooks.trip_sources` |
| `connections` → Reisen | Registry, AutoLinks, Today, Suche, `trips_visible_to` | `connections/registry.py`, `auto_links.py`, `today.py` |
| `datenexport` → Reisen | Export aller Modelle, Bordkarte ohne Chiffretext | `datenexport/export.py` |
| `cleanup_expired` → Reisen | Bordkarten zwei Tage nach Flug/Reise | `core_hooks.cleanup_rules` |
| Frontend `dashboard`, `offline`, `sharing` → Reisen | über `data/` und `shared/` | `check:architecture` grün |
| Python-Pakete | `zxing-cpp` 3.1.1, `pypdfium2` 5.14.0 | [D] `BORDKARTE_KONZEPT.md` |
| npm | `bwip-js` (Codeanzeige) | [D] |

---

## 6. Risiken

| # | Risiko | Beleg | Gewicht |
|---|---|---|---|
| R1 | **Kontrastfehler** (WCAG 2.2 AA) im dunklen Modus, drei E2E-Tests rot | [G] axe | hoch (Barrierefreiheit, CI rot) |
| R2 | **Klartext-Bordkarte in `localStorage`** mit vollem Namen und Buchungscode. Mit beidem lässt sich oft umbuchen. Gelöscht erst beim Abmelden. | [G] `shared/boarding-offline.ts` | mittel |
| R3 | **HTTP 500 bei `?trip=abc`** auf `tasks/`, `expenses/`, `participants/` (vermutlich alle Reiseinhalte) | [G] Probe; [A] für `events/`, `packing-items/` usw. gleicher Codepfad | mittel |
| R4 | **Schreibzugriffe bei jedem GET** (`backfill_pending` in `TripViewSet.get_queryset` und `TripExpenseViewSet.list`) | [G] `views.py` | mittel |
| R5 | **Kein Schreib-Throttle und keine Mengengrenzen** für Reiseinhalte (Finanzen hat `finanzen_write`) | [G] `config/settings.py` | niedrig–mittel |
| R6 | **`TRIP_FINANCE` nur in EUR** | [G] `connections/auto_links.py` | mittel (fachlich) |
| R7 | **`travel.ts` mit 1.641 Zeilen**: Änderungsrisiko bei jeder UI-Arbeit | [G] | mittel |
| R8 | Feste Farbwerte außerhalb der Tokens | [G] | mittel |
| R9 | Doppelte Logik Demo ↔ Backend (`computeBalances`/`split.py`, FX-Vorschau) | [G] | niedrig |
| R10 | Zeiten ohne Zeitzone (Flüge über Zeitzonen) | [G] Model; [A] Wirkung | niedrig, wächst mit Flugfunktionen |
| R11 | Doku-Drift: `REISEN_V1.md` nennt `e2e/travel.spec.ts` (heißt `e2e/reisen.spec.ts`), `docs/BETA_TEST_PLAN.md` einen alten Konflikt, der Kopf „eingefroren“ ist überholt | [G] | niedrig |
| R12 | Rennbedingung beim Limit von 20 Bordkarten | [G] | sehr niedrig |

## 7. Verbesserungspotenziale

Priorisiert, **nicht begonnen**. Details und Freigabebedarf in `docs/reisen/REISEN_DEVELOPMENT_STATUS.md` § 5.

1. Kontrast und Tokens: `.primary` auf `--travel-on`/Bereichs-Tokens umstellen, Hexwerte ersetzen (R1, R8).
2. `?trip=` validieren (R3) und `backfill_pending` nur bei Bedarf ausführen (R4).
3. Throttle `reisen_write` und Obergrenzen je Reise (R5).
4. Offline-Bordkarte: lokal nach dem Flugtag löschen, Hinweis, Speicherumfang prüfen (R2, Entscheidung nötig).
5. `travel.ts` zerlegen: Dialoge in eigene Komponenten (R7).
6. `TRIP_FINANCE` auf die Heimatwährung erweitern (R6, Finanzen betroffen, Freigabe nötig).
7. Fachlich, je mit Freigabe: Reiseinhalte offline, mehrere Unterkünfte, Flug als Objekt mit Bordkarte, Reisedokumente.

## 8. Was ausdrücklich gut ist [G]

Klare Trennung der Areale, ein abgeleitetes und nicht kopiertes Verbindungsmodell, Decimal und Backend-FX ohne
geratene Kurse, Rechte an jeder Stelle mit 404 statt 403 für Fremde, Einladungen statt Nutzer-Enumeration,
Bordkarten-Verschlüsselung mit Schlüsselrotation und Löschfrist, vollständiger Datenexport, eine Demo nah an echtem
Verhalten und breite Tests (Backend, Unit, E2E inkl. axe und fünf Breiten).

## 9. Testergebnisse vom 30.11.2026 [G]

| Lauf | Ergebnis |
|---|---|
| `pytest reisen connections/tests/test_trip_overview.py core/test_permission_matrix.py datenexport` | 177 bestanden |
| `manage.py check` | keine Probleme |
| `makemigrations --check --dry-run` | No changes detected |
| `ng test` (Reisen, 6 Dateien) | 78 bestanden |
| `check:architecture` / `check:brand` / `check:docs` | grün |
| `e2e/reisen.spec.ts` + `e2e/boarding-pass.spec.ts` (Chromium) | 34 bestanden, **3 fehlgeschlagen** (`reisen.spec.ts:167`, `:461`, `:592`, alle `color-contrast`) |
| `e2e-fullstack/bordkarte.spec.ts` | 1 bestanden |
| API-Probe `?trip=abc` | 500 auf `tasks/`, `expenses/`, `participants/`. `?scope=xyz` und `overlaps?exclude=abc` antworten 200. |
