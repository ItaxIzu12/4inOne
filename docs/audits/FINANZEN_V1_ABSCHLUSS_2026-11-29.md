# Lumiknot Finanzen V1: abschließende Qualitäts-, Sicherheits-, Architektur- und Funktionsprüfung

Stand 29.11.2026. Grundlage sind `docs/FINANZEN_V1.md` (Zielarchitektur und Financial Calculation Standard,
freigegeben 28.11.2026, D21–D28) und die Arbeitsweise aus `AGENTS.md` § 1 („Definition of Done“: Tests geschrieben und
grün, Doku aktuell, Sicherheit, Leistung und Ressourcen geprüft, echte Ergebnisse übergeben). Die Vorlage nannte noch
„Veyora“; maßgeblich ist der Produktname **Lumiknot**. Es gab keine öffentliche Bereitstellung.

**Grundsatz dieses Berichts:** Als erfüllt gilt nur, was in dieser Prüfung tatsächlich gelaufen oder nachgelesen ist.
Was nicht prüfbar war, steht in § 10.

---

## 1. Ausgeführte Prüfungen und echte Ergebnisse

| Prüfung | Befehl | Ergebnis |
|---|---|---|
| Backend-Tests (PostgreSQL-Testdatenbank) | `backend/.venv/bin/python -m pytest -q` | vor den Korrekturen 1462 bestanden; nach den Korrekturen **1466 bestanden** (4 neue Tests, siehe § 2) |
| Django-Systemprüfung | `manage.py check` | keine Befunde |
| Fehlende Migrationen | `manage.py makemigrations --check --dry-run` | keine Änderungen |
| Produktionsprüfung | `manage.py check --deploy` mit lokaler Entwicklungsumgebung | 1 Fehler, 2 Hinweise, alle umgebungsbedingt: Konsolen-Mail, Rate-Limit je Prozess, Upload-Ordner im Programmverzeichnis. Produktion setzt diese Werte über `deploy/docker/env.example` bzw. `.env`. Keine Sicherheitswarnungen (HSTS, Cookies, SSL). |
| Python-Abhängigkeiten | `pip-audit -r requirements.txt` | keine bekannten Schwachstellen |
| Frontend-Struktur, Marke, Doku-Verweise | `npm run check:architecture`, `check:brand`, `check:docs` | keine Verstöße |
| Frontend-Unit-Tests | `npx ng test --watch=false` | 605 bestanden (91 Dateien) |
| Produktions-Build | `npx ng build` | erfolgreich |
| Pages-Build | `npm run build:pages` | erfolgreich |
| npm-Abhängigkeiten | `npm audit --omit=dev` | 0 Schwachstellen |
| Ungenutzter Code (statisch) | `tsc --noEmit --noUnusedLocals --noUnusedParameters` | 12 Befunde in Finanzen, davon 9 behoben (unbenutzte Importe). 3 sind Effekte (`loadYearSummary`, `resetRowLimit`, `loadReviewBudget`), die über Signale laufen, also kein toter Code. |
| E2E Finanzen und Connection Engine | `npx playwright test e2e/finance-*.spec.ts e2e/private-finance.spec.ts e2e/connections*.spec.ts e2e/mobile-domain-controls.spec.ts e2e/budget-year.spec.ts --project=chromium` | 142 bestanden, 14 übersprungen (visueller Audit nur mit `FINANCE_AUDIT=1`) |
| E2E gesamt (Chromium und WebKit/iPhone), Stand UX-Audit | `npx playwright test` | 572 bestanden, 9 an UX-Änderungen angepasst und danach grün (44/44), 18 übersprungen |
| Full-Stack (echtes Backend, frische SQLite-DB, alle Migrationen) | `npx playwright test -c playwright.fullstack.config.ts` | 15 bestanden |
| Betriebsdateien (Docker) | `deploy/ci/check-deploy.sh nginx compose` | `nginx -t` für beide Wege ok, `docker compose config` ok |

## 2. Gefundene Fehler und Korrekturen in dieser Prüfung

| # | Befund | Schwere | Korrektur | Test |
|---|---|---|---|---|
| 1 | **Migration `finanzen 0027_savings_ledger` brach auf PostgreSQL ab, sobald Sparbeiträge existierten** („pending trigger events“): Korrektur-Buchungen und der neue Check-Constraint liefen in einer Transaktion. Ein Server-Update mit echten Daten wäre gescheitert. | **kritisch** | Die Migration ist nicht mehr als Ganzes atomar, der Datenschritt läuft in eigener Transaktion vor dem Constraint. Schema und Name bleiben gleich, bereits migrierte Datenbanken sind nicht betroffen. | neu `finanzen/tests/test_migrations_v1.py`: 0025–0027 und `connections 0007` vor und zurück mit Altdaten, Sparbuch-Invariante |
| 2 | **N+1-Abfragen in der Monatsübersicht:** je verknüpfter Reise zwei Abfragen (verknüpfte Reisekosten), je letzter Transaktion eine (Belegzahl). Bei 8 Einträgen 93 statt 74 Abfragen. | hoch | `auto_links.linked_trip_spending_map` (zwei Abfragen für alle Reisen), Belegzahl als Annotation | neu `finanzen/tests/test_query_counts_v1.py`: Übersicht, Zeitraum, Liste und Kalender mit 1 und 8 Einträgen gleich viele Abfragen, Übersicht ≤ 80 |
| 3 | „Zeitraum in Zahlen“ verschwand still, wenn das Laden fehlschlug | mittel | Meldung mit „Erneut versuchen“ (`role="alert"`) | neu in `e2e/finance-ux-audit.spec.ts` (Fehler → Meldung → Wiederholen → Karte) |
| 4 | Kein Test, dass beim Löschen des Kontos die Beleg-**Dateien** entfernt werden | mittel (Testlücke) | Test ergänzt. Verhalten war korrekt: `post_delete` mit `on_commit`. | `test_account_deletion_removes_receipt_files_but_keeps_other_peoples` |
| 5 | Doppelbuchung nur über die API (409) getestet, nicht über den Datenbank-Constraint (parallele Anfragen) | mittel (Testlücke) | Test ergänzt | `test_the_database_itself_refuses_a_second_booking_of_the_same_occurrence` |
| 6 | Toter Code: `finance/shared/finance.i18n.ts`, `finance/data/category-api.service.ts` (nirgends verwendet), 9 unbenutzte Importe | niedrig | entfernt | Build und Unit-Tests grün |

Aus dem UX-Audit am selben Tag (`docs/audits/FINANZEN_V1_UX_AUDIT_2026-11-29.md`): 11 Darstellungs- und
Zugänglichkeitsfehler behoben.

## 3. Implementierte Funktionen (fünf Unterbereiche)

| Unterbereich | Funktionen |
|---|---|
| **Übersicht** | Noch verfügbar mit Tagessatz und Erklärung, Monat in Zahlen (Überschuss, Sparquote, reserviert, unverplant), Einnahmen/Ausgaben über sechs Monate, Anstehende Zahlungen (30 Tage), Budgetwarnungen, letzte Transaktionen, Sparziele, Tag/Woche/eigener Zeitraum mit „Zeitraum in Zahlen“, Beträge ausblenden, Rastersatz 1–3 Spalten |
| **Transaktionen** | Ausgabe, Einnahme, Erstattung (mit Bezug), Filter (Art, Kategorie, Suche, Sortierung), Paginierung, weich löschen und wiederherstellen (10 Min.), CSV-Import (Vorschau, max. 1000 Zeilen), CSV-Export, Belege (Foto/PDF, max. 5), wiederkehrende Zahlungen (Regeln, Vorkommen, Bestätigen/Aussetzen, aus Serie), Verknüpfen mit Reise/Gerät |
| **Verträge & Abos** | eine Quelle (Haushaltsordner, D27), Fixkosten pro Monat/Jahr, Fristen, Filter, „Zahlung in Finanzen planen“ als Regel mit Live-Daten des Vertrags |
| **Budgets** | Monatsbudget (Zeitraum, bis auf Weiteres), Kategorie-Budgets mit Status in Worten, Budgets mit eigenem Zeitraum (D28), Jahresansicht |
| **Sparziele** | Ziele mit Sparrate und Plan, Sparbuch (Beitrag, Entnahme, Korrektur, Anfangsstand; Stand = Summe, D25), Archivieren, letzte Einzahlungen, Hinweise, Verknüpfung mit Reise/Gerät/Aufgabe |

## 4. Architekturentscheidungen

D21–D28 in `docs/DECISIONS.md`: Regeln statt kopierter Planbuchungen (D21), Erstattungen mindern Ausgaben (D22),
eine Rechenstelle `finanzen/calculation.py` (D23), Belege in privater Ablage (D26), Verträge eine Quelle und zwei
Ansichten (D27), Budgets mit Zeitraum neben dem Monatsbudget (D28), Sparbuch als Quelle des Sparstands (D25).
Bereiche greifen nur über `core.registry` (`CONTRACT_SOURCES`, `TRIP_SOURCES`, `PLANNED_EXPENSES`) und die Connection
Engine aufeinander zu, Finanzen importiert keine andere Fach-App direkt (geprüft durch `check:architecture` und die
Registry-Vertragstests).

## 5. Datenmodelle und Migrationen

| Modell | Kern | Integrität |
|---|---|---|
| `Transaction` | `owner`, `type` (EXPENSE/INCOME/REFUND), `amount` > 0, `datum`, `category`, `refund_of`, `source`, `rule` + `occurrence_date`, `deleted_at` | eine Buchung je Regel und Tag (Constraint `transaction_occurrence_booked_once`), Regel nur mit Tag (`transaction_rule_with_occurrence`), weiches Löschen über eigenen Manager |
| `PaymentRule`, `RuleException` | Rhythmus, Anker, Ende, aktiv, Vertragsbezug (`source_type`/`source_id`) | Ausnahme eindeutig je Regel und Tag |
| `Category`, `MonthlyBudget`, `PeriodBudget` | je Person | Namen je Person eindeutig, Zeiträume validiert |
| `SavingsGoal`, `SavingsContribution` | Status inkl. ARCHIVED; Buchungsart `kind`, Vermerk | Vorzeichen passt zur Art (Check-Constraint), Stand = Summe der Buchungen |
| `FinanceAttachment` | private Ablage ohne URL, Typ, Größe | Datei wird nach Commit mit dem Datensatz gelöscht |

Migrationen V1: `finanzen 0025_transactions_v1_refunds_rules_attachments`, `0026_period_budgets`,
`0027_savings_ledger` (mit Datenschritt und Rückweg), `connections 0007_finance_v1_object_types`. Alle additiv, vor und
zurück getestet (§ 2, Nr. 1).

## 6. REST-API (Basis `/api/v1/finanzen/private/`, nur angemeldet, nur eigene Daten)

`transactions/` (GET mit Filtern, POST idempotent) · `transactions/{id}/` · `…/wiederherstellen/` ·
`…/belege/` und `…/belege/{id}/` (Ansehen/Download mit `nosniff`, CSP `sandbox`, `no-store`) ·
`transactions/export/` (CSV, Formel-Schutz) · `transactions/import/` (max. 1000 Zeilen) · `categories/` (+ `impact/`,
`setup/`) · `budgets/` (+ `impact/`) · `period-budgets/` (+ `reisen/`) · `goals/` (+ `buchen/`, `buchungen/`,
`einzahlungen/`, `preview/`) · `rules/` (+ `vorkommen/`, `{id}/bestaetigen/` idempotent mit 409, `{id}/aussetzen/`,
`aus-serie/`) · `contracts/` (+ `{id}/zahlung/`) · `summary/?month=` · `summary/year/` · `summary/range/?from=&to=`
(max. 366 Tage). Fehler im DRF-Format mit deutschen Feldmeldungen, Beträge als Text mit zwei Nachkommastellen.

Abweichungen von der Zielskizze in § 7 der Spezifikation: deutsche Pfadnamen (`belege`, `bestaetigen`, `aussetzen`,
`vorkommen`, `aus-serie`, `buchen`) statt der englischen Arbeitsnamen; Paginierung über Seiten statt Cursor.
**Korrektur durch das Review (§ 12):** Diese Prüfung hatte zunächst behauptet, die Pfadnamen seien die einzige
Abweichung. Tatsächlich fehlten in `summary/` die Felder `refunds`, `actual_expenses` (auf Monatsebene),
`planned_income`, `unallocated_surplus` und `not_booked`. Sie sind jetzt ergänzt.

## 7. Berechnungsregeln (FCS, `finanzen/calculation.py`)

verfügbar = Budget − tatsächlich ausgegeben − geplant − gespart · tatsächliche Ausgaben = Ausgaben − Erstattungen
(nie unter 0) · Geplantes wird aus Regeln, Verträgen und Reisen abgeleitet, nie gespeichert · ein bestätigtes Vorkommen
ersetzt seinen Planwert genau einmal · verknüpfte Reisekosten mindern das geplante Reisebudget · Rundung kaufmännisch
(ROUND_HALF_UP) für Beträge, benötigte Sparraten aufgerundet (ROUND_UP), Prozente abgerundet · nur EUR. Prüfung:
`test_calculation.py` (FCS-Referenzfälle, Gleichheit Warnung/Übersicht, Isolation, Abfragezahl), `test_overview_v1.py`
(S1–S9), Demo-Spiegel in Vitest.

## 8. Connection-Engine-Verbindungen

Reise ↔ Transaktion (Reisekosten, Erstattung), Gerät ↔ Transaktion (Anschaffung), Reise/Gerät ↔ Sparziel,
Reisebudget als geplant (`TRIP_FINANCE`, nur der Rest), Zahlungstermine im Kalender (`PAYMENT_CALENDAR`),
Kündigungsfrist, Erinnerung und Vertragsende (`CONTRACT_REMINDER`). Eine Quelle je Datensatz, abgeleitete Einträge
legen nie etwas an (keine Zyklen), Lösen entfernt nur die Verbindung, Löschen räumt per Signal auf (keine Waisen),
Rechte serverseitig über `registry.KINDS`. Details: `docs/CONNECTION_ENGINE.md` § „Finance V1“. Tests:
`connections/tests/test_finance_integration.py` (10 Szenarien), Matrix, Registry-Vertrag, Demo-Spiegel.

## 9. Sicherheitsmaßnahmen (geprüft)

- **Isolation:** Alle Abfragen sind auf `owner=request.user` gefiltert, fremde IDs liefern 404. Fremdschlüssel auf
  Fremdes werden abgelehnt (Kategorie, Erstattung). Getestet in `test_private_v1.py`, `test_transactions_v1.py`,
  `test_security_hardening.py` und in der Berechtigungsmatrix in `core`.
- **Dokumente:** Typ wird am Inhalt erkannt (nicht an der Endung), max. 10 MB, 500 MB je Person, Bilder ohne
  Metadaten neu kodiert, Ablage außerhalb von `MEDIA_ROOT` ohne URL. Auslieferung nur über die View mit `nosniff`,
  CSP `sandbox` und `no-store`.
- **CSV:** Beim Export bekommt jede Textzelle mit `= + - @`, Tab oder CR ein führendes `'` (Formel-Injektion). Der
  Import ist auf 1000 Zeilen begrenzt, jede Zeile wird wie eine Einzelbuchung validiert.
- **Idempotenz:** Anlegen, Buchen und Sparbuch tragen einen Idempotenz-Schlüssel, Doppelbuchungen verhindert die
  Datenbank.
- **Drosselung:** Summary und Datenexport haben eigene Raten.
- **Datenexport und Löschung:** Der Datenexport enthält alle Finanztabellen, auch weich gelöschte Buchungen und
  Belegdateien. Kontolöschung kaskadiert, Dateien werden nach Commit entfernt, Verbindungen per Signal.
- **Keine KI:** Finanzen nutzt den KI-Adapter nicht und hat keine KI-Abhängigkeit (geprüft in `requirements.txt` und
  `package.json`). Die App funktioniert vollständig ohne KI-Dienst. Kompatibel zum Shared Personal AI Integration
  Standard: Eine künftige Fähigkeit `categorize_expense` (`docs/AI_INTEGRATION.md` § 4.5) liefe nur über
  `integrations/ai`. Heute gibt es die deterministische Kategorie-Regel aus der eigenen Historie.
- **Demo-Daten** gibt es nur unter `/demo` (Provider ausschließlich in `demo.routes.ts`), nie in angemeldeten
  Ansichten.

## 10. Bekannte Einschränkungen und nicht Geprüftes

1. **Monatsübersicht: 74 Abfragen je Aufruf** (konstant, kein N+1). Der Großteil entsteht durch die Planwarnung, die
   12 Monate vorausrechnet. Eine Zwischenspeicherung innerhalb der Rechenstelle wäre ein Architekturschritt und braucht
   Freigabe.
2. **Backup und Wiederherstellung:** `deploy/scripts/backup.sh` sichert verschlüsselt Datenbank und private Dateien
   (inkl. Belege), der Rückweg steht in `deploy/ANLEITUNG.md`. Eine echte Wiederherstellung wurde in dieser Prüfung
   **nicht** ausgeführt (braucht einen PostgreSQL-Server mit Sicherung). `shellcheck` und `systemd-analyze` liefen lokal
   nicht (kein shellcheck, kein Linux), sie laufen im CI-Job `deploy`.
3. **Docker-Images** wurden nicht gebaut, geprüft sind nur die Konfigurationen (§ 1).
4. **Echte Screenreader**, echte Geräte, Safari für die Finanz-Specs und 200-%-Textzoom: siehe UX-Audit § 6.
5. **`check --deploy`** lief nur mit der lokalen Umgebung, nicht mit den Produktionswerten.
6. Nur **EUR**, Fremdwährungsbuchungen werden in Summen nicht mitgezählt.
7. Reiseausgaben aus Reisen › Budget werden **nicht** automatisch zu privaten Transaktionen (Anteil einer
   Gruppenausgabe ungeklärt).
8. Einige Demo-Ausgaben tragen noch die alte Markierung „kommt jeden Monat wieder“ (älteres Modell neben den Regeln).

## 11. Bewusst verschobene Erweiterungen

Mehrwährung · Bankanbindung/automatischer Kontoabruf · Smart Scan von Belegen und Buchungsbestätigungen (Phase 6+, erst
nach eigenem Test der Person; Bordkarte Schritt 1 ist freigegeben) · KI-Kategorievorschlag über den Adapter (Freigabe
nötig, kein lokales Modell) · geteilte Kosten und Gruppenausgleich · regelbasierte Verknüpfungs-Vorschläge für
Transaktionen · Zwischenspeicherung der Rechenstelle (siehe § 10 Nr. 1) · Bereichssymbol „Haushalt“ ≠ „Start“
(Markenentscheidung).

---

## 12. Kritisches Review der Abschlussprüfung (29.11.2026, danach)

Durchgesehen wurde der Commit `002b620` gegen die Spezifikation `docs/FINANZEN_V1.md` und die Anforderungen der Phase.

| # | Befund | Art | Korrektur | Test |
|---|---|---|---|---|
| R1 | **„Letzte Transaktionen“ (Übersicht und Dashboard) waren beliebige fünf Buchungen des Monats.** `recent` kam aus einer unsortierten Abfrage, PostgreSQL liefert dann keine feste Reihenfolge. Die Demo sortierte richtig, das Backend nicht. | Datenintegrität (schon vor V1 vorhanden, im geprüften Bereich) | sortiert nach Datum, dann ID absteigend (wie die Demo) | `test_s13_recent_are_the_five_newest_bookings_newest_first` |
| R2 | „Zeitraum in Zahlen“: Beim schnellen Blättern konnte eine ältere Antwort eine neuere überschreiben, und während des Ladens standen die Zahlen des vorigen Zeitraums unter der neuen Überschrift | Datenanzeige (in `002b620` mitgeändert) | Anfragezähler wie bei der Jahresansicht, beim Wechsel wird geleert | bestehende Übersichts-E2E und Fehlerzustands-E2E |
| R3 | Spezifikation § 7: `summary/` ohne `refunds`, `actual_expenses`, `planned_income`, `unallocated_surplus`, `not_booked`. Der Bericht hatte Vollständigkeit behauptet (siehe § 6). | Vollständigkeit | neu `calculation.rule_hints` (Pᵢ nur ab dem laufenden Monat, FCS-07 nur in vergangenen Monaten), Felder additiv in `summary/`, Typen im Frontend, Demo gespiegelt, Hinweis „… nicht bestätigt“ in „Gut zu wissen“ | `test_s10`–`test_s12`, Vitest „FCS-07“, Abfragezahl weiter konstant (`test_query_counts_v1.py`) |

**Geprüft und in Ordnung:**

- `linked_trip_spending_map` zählt nur eigene Transaktionen und mischt keine Reisen.
- Fehlt eine Reise, liefert `linked_trip_spending` 0.
- Die Belegzahl-Annotation verändert die Zeilen nicht (kein Join-Doppel).
- Die Fehlerzustands-Logik wird beim Monatswechsel zurückgesetzt.
- Die neuen Tests prüfen das Verhalten: Der R1-Test schlägt mit der alten, unsortierten Abfrage nachweislich fehl
  (einmal zurückgedreht und ausgeführt). Der Migrationstest schlug vor der Korrektur mit genau dem PostgreSQL-Fehler fehl.

**Architektur:** Die neuen Kennzahlen entstehen in der einen Rechenstelle (`calculation.py`, D23). Die View ruft nur
auf, die Demo spiegelt dieselbe Regel. Keine neue App, keine Migration, keine neue Abhängigkeit.

**Verbleibende Einschränkungen (zusätzlich zu § 10):**

- **`0027` ist nicht atomar.** Bricht der Datenschritt auf einem Server ab, bleiben die beiden neuen Spalten stehen,
  und ein erneutes `migrate` scheitert an „Spalte existiert“. Dann muss man von Hand zurückrollen
  (`ALTER TABLE … DROP COLUMN kind, note`). Der Datenschritt selbst ist einfach und getestet.
  **Vor dem Server-Update eine Sicherung ziehen** (`deploy/scripts/backup.sh`).
- `not_booked` zeigt nur fällige Vorkommen vergangener Monate. Im laufenden Monat zählen fällige, unbestätigte
  Vorkommen weiter als geplant (FCS § 6.1).
- Die Paginierung arbeitet mit Seiten statt Cursor (Spezifikation § 7). Das funktioniert gleich, ist aber dokumentiert.

**Tests nach dem Review:**

| Prüfung | Ergebnis |
|---|---|
| Backend (`pytest -q`), `check`, `makemigrations --check` | 1470 bestanden, keine Befunde, keine fehlenden Migrationen |
| Frontend-Unit | 606 bestanden |
| Build, `check:architecture` | ok |
| E2E Finanzen, Connections, Demo-Dashboard (`--project=chromium`) | 140 bestanden, 14 übersprungen (visueller Audit, opt-in) |
| Full-Stack | 15 bestanden |
