# Lumiknot Finance V1 — Zielarchitektur und Financial Calculation Standard

Stand: 28.11.2026 · Status: **freigegeben am 28.11.2026** (Zielarchitektur D21–D26) · Grundlage: `docs/audits/FINANZEN_V1_IST_SOLL_2026-11-28.md`

Dieses Dokument ist die zentrale Referenz für Lumiknot Finance V1 (vormals „Veyora Finance“). Die Master-Spezifikation
des Nutzers wird hier eingearbeitet, sobald ihr Inhalt vorliegt; bis dahin gelten die Quellen aus der Ist-Soll-Analyse
§ 0. `docs/BUDGETS_V1.md` bleibt gültig, soweit dieses Dokument nichts anderes festlegt.

**Diese Phase ändert keinen Code und keine Datenbank.** Alle Migrationen in § 9 sind additiv und werden je Schritt
freigegeben (`AGENTS.md` § 1).

---

Der Seitenkopf zeigt den gewählten Finanzreiter. „Vertrag hinzufügen“ ist die Hauptaktion im Kopf beziehungsweise am Handy der schwebende Knopf. Bearbeitungsdialoge verwenden Kreuz und Haken für Abbrechen und Speichern. Titel und Schließen-Kreuz bleiben beim Scrollen sichtbar.

Die visuelle Gestaltung der Finanzansichten ist in `DESIGN_SYSTEM.md` unter „Finance Evergreen“ beschrieben.

## 1. Grundsätze

1. **Weiterbauen statt neu bauen.** Bestehende Modelle (`Transaction`, `Category`, `MonthlyBudget`, `SavingsGoal`,
   `SavingsContribution`), `core/files.py`, `core.idempotency`, `core.registry` und die Connection Engine werden
   erweitert, nicht ersetzt.
2. **Eine Person besitzt ihre Finanzen.** Jeder private Finanzdatensatz trägt `owner`. Nichts wird standardmäßig
   geteilt (`docs/PRODUCT_REQUIREMENTS.md` § 2, ADR-001). Die alten Haushaltsfinanzen bleiben eingefroren (D18).
3. **Eine Rechenstelle.** Alle Kennzahlen entstehen in genau einem Modul `finanzen/calculation.py` (§ 6). Views,
   „Heute“, Dashboard, Warnungen und Export rufen es auf; niemand summiert selbst.
4. **Geplant wird abgeleitet, gebucht wird gespeichert.** Geplante Zahlungen sind keine Datensätze, sondern
   Vorkommen aus Regeln, Verträgen und Reisen. Erst die Buchung erzeugt eine `Transaction` — mit eindeutigem Bezug
   auf ihr Vorkommen (§ 7).
5. **Bereiche bleiben getrennt.** Finanzen importiert nur `core`. Verträge (Haushalt) und Reisen werden über
   `core.registry` und die Connection Engine referenziert, nie per Fremdschlüssel in eine andere App.
6. **Nur EUR in V1.** Das Feld `currency` bleibt; Mehrwährung ist ausdrücklich nicht Teil von V1.

---

## 2. Datenmodell (Ziel)

```mermaid
erDiagram
  USER ||--o{ TRANSACTION : besitzt
  USER ||--o{ CATEGORY : besitzt
  USER ||--o{ MONTHLY_BUDGET : besitzt
  USER ||--o{ SAVINGS_GOAL : besitzt
  USER ||--o{ PAYMENT_RULE : besitzt
  CATEGORY ||--o{ TRANSACTION : ordnet
  CATEGORY ||--o{ PAYMENT_RULE : ordnet
  SAVINGS_GOAL ||--o{ SAVINGS_CONTRIBUTION : "Beitrag / Entnahme"
  PAYMENT_RULE ||--o{ RULE_EXCEPTION : "ausgesetzt / geändert"
  PAYMENT_RULE ||--o{ TRANSACTION : "gebuchtes Vorkommen"
  TRANSACTION ||--o{ TRANSACTION : "Erstattung von"
  TRANSACTION ||--o{ FINANCE_ATTACHMENT : Beleg
```

| Modell | Status | Felder (neu **fett**) | Constraints |
|---|---|---|---|
| `Transaction` | erweitert | `owner`, `type`, `amount`, `currency`, `category`, `datum`, `description`, `recurring` (veraltet, § 9), **`refund_of`** (FK self, nullable), **`rule`** (FK `PaymentRule`, nullable, `SET_NULL`), **`occurrence_date`** (nullable), **`source`** (`MANUAL`·`IMPORT`·`RULE`·`SHOPPING`·`TRIP`), `deleted_at` | `amount > 0`; `refund_of` nur bei `type='REFUND'` (DB-Check), Ziel ist eine `EXPENSE` derselben Person (Serializer); `rule` und `occurrence_date` nur gemeinsam; **unique(`rule`, `occurrence_date`) wo `deleted_at IS NULL`** |
| `Category` | unverändert | `owner`, `name`, `color`, `icon_key`, `monthly_goal` (= Kategorie-Budget), `is_default` | bestehend: unique(`owner`, `name`), genau ein Scope |
| `MonthlyBudget` | unverändert | `owner`, `month`, `end_month`, `open_ended`, `amount`, `currency` | bestehend |
| `SavingsGoal` | erweitert | wie heute; `current_amount` wird **abgeleiteter Cache** (§ 4) | bestehend + Invariante § 4 |
| `SavingsContribution` | erweitert | `goal`, `amount` (± Vorzeichen), `date`, **`kind`** (`OPENING`·`CONTRIBUTION`·`WITHDRAWAL`·`CORRECTION`) | `amount ≠ 0` (bestehend); `kind=WITHDRAWAL` ⇒ `amount < 0`; `kind=CONTRIBUTION` ⇒ `amount > 0` |
| **`PaymentRule`** | neu | `owner`, `title`, `type` (`EXPENSE`·`INCOME`), `amount`, `currency`, `category`, `frequency`, `anchor_date`, `end_date`, `active`, `source_type`, `source_id`, `created_at`, `updated_at` | `amount > 0`; `end_date ≥ anchor_date`; unique(`owner`, `source_type`, `source_id`) wo `source_id IS NOT NULL` |
| **`RuleException`** | neu | `rule`, `occurrence_date`, `action` (`SKIP`·`AMOUNT`), `amount` | unique(`rule`, `occurrence_date`); `action=AMOUNT` ⇔ `amount > 0` |
| **`FinanceAttachment`** | neu | `owner`, `transaction` (FK, `CASCADE`), `file` (privater Speicher), `name`, `content_type`, `size`, `created_at` | höchstens 5 je Buchung; Prüfung über `core/files.py` |

Indizes: bestehend `(owner, datum)`; neu `(owner, rule, occurrence_date)`, `(owner, type, datum)`,
`PaymentRule(owner, active)`.

---

## 3. Fachbegriffe

### 3.1 Transaktionsarten

| Art | Bedeutung | Wirkung |
|---|---|---|
| `INCOME` | Einnahme | erhöht Einnahmen; **nie** das Budget |
| `EXPENSE` | Ausgabe | zählt in tatsächliche Ausgaben |
| `REFUND` (neu) | Erstattung, Gutschrift, Rückzahlung | mindert tatsächliche Ausgaben der Kategorie im **Buchungsmonat** der Erstattung; mit `refund_of` übernimmt sie dessen Kategorie |

Sparbeiträge und Entnahmen sind **keine** Transaktionen, sondern `SavingsContribution` — sonst würden sie doppelt
(als Ausgabe und als Rücklage) zählen. Überweisungen zwischen eigenen Konten gibt es in V1 nicht.

### 3.2 Buchungsstatus

| Status | gespeichert? | Bestimmung |
|---|---|---|
| **geplant** | nein | Vorkommen einer `PaymentRule`, eines verbundenen Vertrags oder einer Reise, noch nicht gebucht, nicht ausgesetzt |
| **vorgemerkt** | ja | `Transaction` mit `datum > heute` (zählt wie heute bereits als „geplant“, `month_figures`) |
| **gebucht** | ja | `Transaction` mit `datum ≤ heute`, `deleted_at IS NULL` |
| **ausgesetzt** | ja | `RuleException(action=SKIP)` für das Vorkommen |
| **gelöscht** | ja | `deleted_at` gesetzt, wiederherstellbar (bestehend) |

„Heute“ ist immer `timezone.localdate()` in `Europe/Berlin`.

### 3.3 Kategorien

- Eine Kategorienliste je Person (bestehend), Auffang „Sonstiges“ nicht lösch- oder umbenennbar.
- `monthly_goal` ist das Kategorie-Budget je Kalendermonat. Erstattungen zählen gegen dieselbe Kategorie.
- Einnahmen dürfen eine Kategorie haben; sie fließen nie in Kategorie-Budgets.

### 3.4 Budgetzeiträume und Zuordnung

- **Zeitraum = Kalendermonat** (1. bis Monatsletzter, `Europe/Berlin`). Wochen- oder Jahresbudgets sind nicht Teil
  von V1; die Jahresansicht ist die Summe der zwölf Monate.
- Gesamtbudget: `MonthlyBudget` mit Laufzeit (bestehend, `MonthlyBudget.for_month`).
- Zuordnung einer Buchung zum Monat: nach `datum`; zur Kategorie: nach `category` (Erstattung: nach `refund_of.category`,
  sonst eigene Kategorie).

Im Budgetdialog füllt eine Reisezuordnung den Zeitraum und bei leerem Namen einen Vorschlag vor. Beim Wechsel
zu „Ohne“ oder „Haushalt“ werden reisebezogene Vorgaben zurückgesetzt und eigene Angaben übernommen.

### 3.5 Sparziele, Beiträge, Entnahmen

- Beitrag erhöht, Entnahme senkt den Sparstand. Der Stand darf nicht unter 0 fallen.
- Ein Ziel mit Sparrate reserviert die Rate im Monat vorab („für Sparraten eingeplant“). Eine Monatsrate
  in einem neuen Ziel wählt standardmäßig „Bis auf Weiteres“, solange der Zeitraum nicht ausdrücklich gewählt wurde.
  Über „Stand korrigieren“ wird der aktuelle Stand vorausgefüllt. Die API bucht die Differenz zum neuen Stand
  unter der bestehenden Datenbanksperre und akzeptiert weiterhin vorzeichenbehaftete Korrekturbeträge.
- Pausierte Ziele binden nichts (bestehend).

### 3.6 Verträge und Zahlungsintervalle

- **Verträge bleiben im Haushaltsordner** (`haushalt.FolderEntry`, auch für persönliche Verträge im eigenen
  Haushalt). Finanzen legt **kein zweites Vertragsmodell** an.
- Ein Vertrag kann mit genau einer `PaymentRule` verbunden werden (`source_type='CONTRACT'`). Dann ist die Regel die
  Quelle für „geplant“; der automatische Vertragsplan (`connections/auto_links.contract_planned`) entfällt für diesen
  Vertrag. Ohne Regel bleibt das heutige Verhalten.
- Intervalle `frequency`: `WEEKLY`, `MONTHLY`, `QUARTERLY`, `HALF_YEARLY`, `YEARLY`, `ONCE`. Abbildung aus
  `FolderEntry.BillingCycle`: MONTHLY→MONTHLY, QUARTERLY→QUARTERLY, YEARLY→YEARLY, ONE_TIME→ONCE.

### 3.7 Wiederkehrende Zahlungsregeln

- Vorkommen: ab `anchor_date` im Intervall bis `end_date` (einschließlich), solange `active`.
- **Monatsende-Regel:** Ein Ankertag, den der Monat nicht hat, fällt auf dessen letzten Tag (31. → 30.4., 28./29.2.);
  der nächste Monat kehrt zum Ankertag zurück.
- Eine `RuleException` setzt ein Vorkommen aus oder ändert dessen Betrag; spätere Vorkommen bleiben unberührt.
- Betragsänderung der Regel wirkt nur auf **künftige, ungebuchte** Vorkommen; Gebuchtes bleibt.
- Das heutige Flag `Transaction.recurring` mit Erkennung über Notiz und Kategorie (`recurring_key`) bleibt lesbar,
  bis die Person eine Serie in eine Regel umwandelt (§ 9).

### 3.8 Dokumente und Belege

- `FinanceAttachment` an einer Buchung: Foto oder PDF (Kassenbon, Rechnung). Prüfung, Neukodierung ohne Metadaten,
  Größen- und Typgrenzen: `core/files.py`, privater Speicher, zufälliger Speichername — dasselbe Muster wie
  `haushalt.FolderAttachment` und `organisation.PersonalFile`.
- Auslieferung nur über eine geprüfte Download-View, nie über eine öffentliche URL.
- Löschen der Buchung (soft) behält den Beleg; endgültiges Löschen des Kontos löscht ihn (bestehender Kontolöschpfad).
- Belegerkennung (Scan) ist **nicht** Teil von V1 (Gedächtnis „Kein Smart Scan vor eigenem Test“).

---

## 4. Sparstand: eine Quelle

Heute werden `SavingsGoal.current_amount` und die Einzahlungen getrennt geführt. Ziel:

- **Invariante:** `current_amount = Σ SavingsContribution.amount` des Ziels.
- `current_amount` wird nur noch von `calculation.py`/`savings.py` geschrieben (Cache für Listen), nicht mehr über die
  API. Änderungen am Stand erfolgen ausschließlich über Beiträge, Entnahmen oder eine Korrektur (`kind=CORRECTION`).
- Migration: Wo die Summe abweicht, wird eine `OPENING`- bzw. `CORRECTION`-Einzahlung über die Differenz angelegt
  (additiv, keine Änderung bestehender Zeilen), datiert auf `created_at` des Ziels.

---

## 5. Modulübergreifende Referenzen

| Von | Nach | Mechanismus | Regel |
|---|---|---|---|
| `PaymentRule` | Vertrag (`FolderEntry`) | `source_type='CONTRACT'`, `source_id`; Sichtbarkeit über `connections/registry.py` | Person muss den Vertrag sehen dürfen (erwachsenes Mitglied); geht die Sichtbarkeit verloren, wird die Regel nicht gelöscht, sondern verliert den Bezug |
| Reise | Finanzen „geplant“ | `auto_links.trip_planned` (R3) | ✅ 29.11.: mit der Reise verknüpfte eigene Ausgaben minus Erstattungen mindern den Planwert (`linked_trip_spending`), geplant bleibt nur der Rest — über die Verbindung; die ältere Namensgleichheit (Notiz = Reisename) gilt weiter |
| `Transaction` | Reise, Gerät | ✅ 29.11.: Objekttyp `TRANSACTION`, Paare `TRIP`–`TRANSACTION` und `DEVICE`–`TRANSACTION` („Finanziert durch“) | nur eigene, nicht gelöschte Transaktionen; verknüpfen darf, wer die Reise bearbeiten darf bzw. erwachsenes Haushaltsmitglied ist |
| Einkauf (Haushalt) | `Transaction` | `services.book_shopping_expense`, ✅ `source='SHOPPING'` | idempotent je abgeschlossenem Einkauf |
| Reiseausgabe (Reisen, E11, 03.12.2026) | `Transaction` | `services.book_trip_expense` über `finanzen/public.py`, aufgerufen von `connections/trip_finance.py`, ✅ `source='TRIP'`, Kategorie „Reisen“ | nur wer bezahlt hat, höchstens einmal je Ausgabe (`connections.TripExpenseBooking`), sonst Verknüpfung einer vorhandenen Buchung; Grenzen wie in Finanzen (Betrag ≤ 999.999,99 €, Datum 10 Jahre zurück bis 1 Jahr voraus) |
| `SavingsGoal` | Reise, Gerät | bestehend Objekttyp `SAVINGS_GOAL` | unverändert |
| `PaymentRule` | Kalender (Organisation) | ✅ 29.11.: Objekttyp `PAYMENT_RULE`, abgeleitete Verbindung `PAYMENT_CALENDAR` | nur Anzeige der Fälligkeitstage; gebucht wird nur über „Bestätigen“ in Finanzen. Vertragsbezug bleibt `source_type='CONTRACT'` (kein zusätzliches Paar nötig) |
| Finanzen | „Heute“, Dashboard, Suche | `core_hooks.py`, nur über `calculation.py` | keine eigenen Summen in anderen Apps |

---

## 6. Financial Calculation Standard (FCS)

Verbindlich für Backend, Demo-Backend im Browser und alle Anzeigen. Einzige Implementierung im Backend:
`finanzen/calculation.py`; das Demo-Backend (`data/demo-private-finance-api.ts`) wird gegen dieselben
Referenzfälle (§ 6.6) getestet.

### 6.1 Größen eines Monats M für Person p

Alle Summen nur über `owner = p`, `currency = 'EUR'`, `deleted_at IS NULL`, `datum ∈ M`.

| Symbol | Name | Formel |
|---|---|---|
| `I` | Einnahmen | Σ `INCOME` |
| `E` | Ausgaben brutto | Σ `EXPENSE` mit `datum ≤ heute` |
| `F` | Erstattungen | Σ `REFUND` mit `datum ≤ heute` |
| `A` | **tatsächliche Ausgaben** | `E − F` (darf je Kategorie negativ sein, siehe 6.4) |
| `P` | **geplante Zahlungen** | Σ vorgemerkte `EXPENSE` (`datum > heute`) + Σ offene Vorkommen von Ausgaberegeln + Verträgen ohne Regel + Reisen, je nur für `M ≥ aktueller Monat` |
| `Pᵢ` | geplante Einnahmen | Σ offene Vorkommen von Einnahmeregeln (nur Anzeige, erhöht nichts) |
| `S` | gespart (netto) | Σ Beiträge − Σ Entnahmen in M (bestehende Simulation `SavingsPlanner`) |
| `Sₚ` | für Sparraten eingeplant | Σ noch nicht eingezahlte Monatsraten aktiver Ziele in M |
| `R` | **Rücklagen** | `S + Sₚ` |
| `B` | Monatsbudget | `MonthlyBudget.for_month(p, M).amount` oder leer |

### 6.2 Ergebnisgrößen

| Größe | Formel | Hinweis |
|---|---|---|
| **Budget gebunden** | `A⁺ + P + R` mit `A⁺ = max(A, 0)` | |
| **Noch verfügbar** | `B − A⁺ − P − R` | nur wenn `B` gesetzt; negativ = „über dem Monatsbudget“ |
| **Unverplanter Überschuss** | `I − A⁺ − P − R` | unabhängig vom Budget; negativ heißt „Fehlbetrag“; Einnahmen **erhöhen nie** „Noch verfügbar“ (BUDGETS_V1) |
| Kategorie k verbraucht | `max(Eₖ − Fₖ, 0) + Pₖ` | `Pₖ`: geplante Posten mit Kategorie k |
| Kategorie k verfügbar | `goalₖ − verbraucht` | nur mit `monthly_goal` |
| Sparziel-Fortschritt | `current_amount / target_amount` | |

Jede Ausgabe steht in **genau einem** Topf: `A` (gebucht) oder `P` (geplant/vorgemerkt).

### 6.3 Rundung

- Gespeichert wird exakt mit 2 Nachkommastellen (`Decimal`, nie `float`). Summen gespeicherter Beträge sind exakt
  und werden nicht gerundet.
- Entsteht beim Rechnen eine dritte Nachkommastelle (Monatsanteil einer Jahreszahlung, Aufteilen), wird
  **kaufmännisch** gerundet: `quantize(Decimal('0.01'), ROUND_HALF_UP)` — und zwar **erst am Ende**, nicht in
  Zwischenschritten.
- **Ausnahme Sparrate aus Ziel:** Eine vorgeschlagene Rate, die ein Ziel erreichen soll, wird **aufgerundet**
  (`ROUND_UP`), damit das Ziel sicher erreicht wird (bestehend `connections/suggestions.py`).
- Prozentwerte: auf ganze Zahlen **abgerundet** (`ROUND_FLOOR`), damit „100 %“ erst bei tatsächlich ausgeschöpftem
  Budget erscheint; Werte über 100 % werden angezeigt, nicht gekappt. (Heute runden die privaten Prozentwerte im
  Frontend kaufmännisch, `Math.round` in `shared/finance-tabs.ts` und `private-finance.ts` — Umstellung mit den
  Oberflächen in Schritt 6; Sparziel-Fortschritt bleibt bei 100 % gekappt, weil der Stand das Ziel nicht übersteigen kann.)
- Monatsäquivalente („entspricht 12,50 € im Monat“) sind **nur Anzeige** und gehen nie in Monatssummen ein;
  Monatssummen nutzen die tatsächlichen Vorkommen.

### 6.4 Sonderfälle

| Fall | Regel |
|---|---|
| Kein Budget im Monat | „Noch verfügbar“ und „Budget gebunden“ leer; `A`, `P`, `R`, Überschuss werden gezeigt |
| Vergangener Monat | `P = 0`; ungebuchte Vorkommen erscheinen als „nicht gebucht“ (Hinweis), zählen nicht |
| Laufender Monat, überfälliges Vorkommen | bleibt in `P` bis Monatsende oder Buchung/Aussetzen |
| Erstattung höher als Ausgaben der Kategorie | `Eₖ − Fₖ < 0` → Kategorie zeigt 0 verbraucht und „Erstattungen übersteigen Ausgaben um x“; der Überhang mindert `A` nicht unter 0 |
| Erstattung mit `refund_of` | Summe aller Erstattungen ≤ Betrag der ursprünglichen Ausgabe; gleiche Person; Original darf nicht gelöscht sein |
| Ausgabe in der Zukunft | „vorgemerkt“, in `P` |
| Monatsende/Schaltjahr | § 3.7 Monatsende-Regel |
| Pausiertes Sparziel | bindet nichts |
| Entnahme größer als Sparstand | abgelehnt |
| Gelöschte Buchung | zählt nirgends; Wiederherstellen stellt die Zählung her; ein Regelvorkommen wird wieder „geplant“ |
| Fremde Währung | abgelehnt (V1 nur EUR) |
| Beträge | `0,01 € ≤ amount ≤ 999.999,99 €` (bestehend `MAX_AMOUNT`) |

### 6.5 Doppelte Buchungen und fehlerhafte Aggregation verhindern

1. **Idempotenz** beim Anlegen, Import und Buchen eines Vorkommens (`core.idempotency`, bestehend).
2. **Eindeutigkeit in der Datenbank:** unique(`rule`, `occurrence_date`) für nicht gelöschte Buchungen; ein Vorkommen
   kann nur einmal gebucht werden.
3. **Explizite Verknüpfung statt Namensvergleich:** Ein Vertrag oder eine Reise gilt als gebucht, wenn eine
   Transaktion per Regel oder Verbindung darauf zeigt — der heutige `casefold()`-Abgleich der Notiz
   (`auto_links.contract_planned`) wird ersetzt.
4. **Eine Quelle je Vertrag:** unique(`owner`, `source_type`, `source_id`) auf `PaymentRule`; mit Regel entfällt der
   automatische Vertragsplan.
5. **Import-Dubletten** (gleiches Datum, Betrag, Art, Text) werden übersprungen (bestehend).
6. **Eine Rechenstelle:** `finanzen/calculation.py` (umgesetzt 28.11.2026). Die frühere zweite Rechnung der
   Sparplan-Warnung (`available_for_month`) berücksichtigte **Verträge und Reisen nicht als geplant** — Warnung und
   „Noch verfügbar“ konnten auseinanderlaufen. Jetzt nutzen beide `month_spending` + `available_amount`
   (Regression: `backend/finanzen/tests/test_calculation.py`).
7. **Sparen ist keine Ausgabe** (§ 3.1); Sparstand hat eine Quelle (§ 4).

### 6.6 Referenzfälle (gemeinsam für Backend und Demo)

Als JSON-Fixtures unter `backend/finanzen/tests/fcs_cases.json`, gelesen von pytest und von der Demo-Spec:

| Fall | Eingabe | Erwartung |
|---|---|---|
| FCS-01 BUDGETS_V1-Beispiel | B 3.000, A 1.272,71, R 1.025 | verfügbar 702,29; gebunden 2.297,71 |
| FCS-02 Erstattung | E 100 (Kat. Kleidung), F 30 mit `refund_of` | A 70, Kategorie 70 |
| FCS-03 Erstattung > Ausgaben | Eₖ 20, Fₖ 50 | Kategorie 0, Hinweis 30, A ≥ 0 |
| FCS-04 Regel 31. | Anker 31.01., monatlich | 28.02./29.02., 31.03., 30.04. |
| FCS-05 doppelt buchen | Vorkommen 01.12. zweimal | zweite Buchung abgelehnt (409) |
| FCS-06 Vertrag mit Regel | Vertrag 40 €/Monat + Regel | P enthält 40 € **einmal** |
| FCS-07 vergangener Monat | ungebuchtes Vorkommen | P = 0, Hinweis „nicht gebucht“ |
| FCS-08 kein Budget | B leer | verfügbar leer, Überschuss berechnet |
| FCS-09 Rundung | Jahreszahlung 100 € | Anzeige 8,33 €/Monat, Monatssumme Dezember 100 € |
| FCS-10 Prozent | 99,6 % genutzt | Anzeige 99 % |

---

## 7. REST-API-Verträge (Ziel)

Basis `/api/v1/finanzen/private/`. Alle Änderungen sind **additiv**; bestehende Felder und Endpunkte bleiben.
Geldbeträge als String mit 2 Nachkommastellen (bestehend `money()`), Daten ISO 8601.

| Methode und Pfad | Zweck | Neu/Änderung |
|---|---|---|
| `GET transactions/?from=&to=&cursor=` | Buchungen im Zeitraum | **neu:** Zeitraum-Filter und Cursor-Paginierung (Standard: aktueller Monat ± 1); ohne Parameter wie heute bis zur Umstellung des Frontends |
| `POST transactions/` | Buchung | **neu:** `type='REFUND'`, `refund_of`, `source` (nur lesbar außer `MANUAL`) |
| `GET/POST rules/`, `GET/PATCH/DELETE rules/{id}/` | Wiederkehrende Zahlungen | neu |
| `GET rules/occurrences/?from=&to=` | Vorkommen aller Regeln mit Status `planned`·`booked`·`skipped` | neu |
| `POST rules/{id}/book/` `{occurrence_date, amount?, datum?}` | Vorkommen buchen → `Transaction` | neu, idempotent, 409 bei Doppelbuchung |
| `POST rules/{id}/skip/` `{occurrence_date}` / `DELETE …` | aussetzen / zurücknehmen | neu |
| `POST rules/from-series/` `{transaction_ids}` | Serie (Flag `recurring`) in Regel umwandeln | neu, nur auf Wunsch der Person |
| `POST goals/{id}/contributions/` `{amount, kind, date}` | Beitrag/Entnahme | erweitert um `kind` |
| `PATCH goals/{id}/` | Sparziel | `current_amount` **nur lesbar** (§ 4) |
| `GET/POST transactions/{id}/attachments/`, `GET/DELETE attachments/{id}/` | Belege | neu, Download nur über View |
| `GET summary/?month=` | Monatskennzahlen | **erweitert:** `actual_expenses`, `refunds`, `planned`, `planned_income`, `reserved`, `unallocated_surplus`, `not_booked` — ✅ 29.11.2026 (`calculation.rule_hints`; `reserved` unter `overview`) |
| `GET summary/year/` | Jahr | erweitert wie oben |

Fehlerformat: bestehendes DRF-Format mit deutschen Feldmeldungen. Drosselung: Summary wie heute
(`FinanceSummaryRateThrottle`), Uploads mit eigener Drossel (`core/files.py`-Grenzen).

---

## 8. Berechtigungen und Datenisolation

Die Vertragsansicht und der Speicherdialog zeigen, wer die Vertragsdetails im Haushalt und wer den Betrag sehen kann.
Der Anzeigemodus „Beträge ausblenden“ verbirgt auch die Finanzdiagramme und Fortschrittsbalken.

| Regel | Umsetzung |
|---|---|
| Nur angemeldete Personen | `IsAuthenticated` (bestehend) |
| Nur eigene Datensätze | Queryset `owner=request.user` **und** neue `OwnerScopedPermission` (Objektprüfung) für alle neuen Endpunkte — fremde IDs → 404 |
| Fremdschlüssel nur auf Eigenes | Serializer-Querysets für `category`, `refund_of`, `rule`, `goal` auf `owner=request.user` begrenzt (wie heute `category`) |
| Vertragsbezug | nur Verträge, die die Person laut `connections/registry.py` sehen darf; Kind-Konten haben keinen Zugriff |
| Schreibschutz Altbestand | `LegacyHouseholdFinanceFrozen` bleibt; `LEGACY_HOUSEHOLD_FINANCE_WRITABLE` fest `False` |
| Belege | nur Eigentümer lädt hoch, sieht, löscht; private Speicherung; Inhaltsprüfung |
| Keine Freigaben | private Finanzen erscheinen nie in Haushalts- oder Gruppenansichten |
| Datenexport/Kontolöschung | neue Modelle in `backend/datenexport` und Kontolöschung aufnehmen |

---

## 9. Migrationsstrategie

Alle Schritte **additiv und umkehrbar**; keine Spalte und keine Zeile wird gelöscht. Jede Migration wird auf
PostgreSQL 16 (CI) und SQLite (lokale Tests) geprüft.

| # | Migration | Art | Daten |
|---|---|---|---|
| M1 | `Transaction`: `refund_of`, `rule`, `occurrence_date`, `source` (Default `MANUAL`), Typ `REFUND`, Constraints, Indizes | Schema | bestehende Zeilen gültig |
| M2 | `PaymentRule`, `RuleException` | Schema | keine |
| M3 | `SavingsContribution.kind` (Default `CONTRIBUTION`, negative → `WITHDRAWAL`) | Schema + Daten (nur neues Feld befüllen) | additiv |
| M4 | Ausgleichs-Einzahlung `OPENING`/`CORRECTION` je Ziel mit abweichender Summe (§ 4) | Daten, additiv | rückwärts: genau diese Zeilen entfernen |
| M5 | `FinanceAttachment` | Schema | keine |
| M6 | `Transaction.source` für Einkaufsbuchungen nachtragen, soweit eindeutig erkennbar | Daten, optional | sonst `MANUAL` |

Nicht in V1: Umwandlung alter `recurring`-Serien ohne Zutun der Person, Auflösung der Haushaltsfinanzen, Mehrwährung.

---

## 10. Architekturentscheidungen

Kurzfassung; Einträge in `docs/DECISIONS.md` (D21–D26).

| ID | Entscheidung | Alternative verworfen |
|---|---|---|
| D21 | Geplante Zahlungen werden abgeleitet, nicht gespeichert; Buchung referenziert ihr Vorkommen | Plan-Datensätze je Monat (Doppelpflege, Altlasten bei Regeländerung) |
| D22 | Eine Rechenstelle `finanzen/calculation.py` mit Referenzfällen für Backend und Demo | Formeln in Views/Frontend (heute zwei abweichende Rechnungen) |
| D23 | Erstattung als eigener Typ `REFUND`, wirkt im Buchungsmonat | negative Ausgabe (verfälscht Statistik), Wirkung im Ursprungsmonat (ändert abgeschlossene Monate) |
| D24 | Verträge bleiben im Haushaltsordner; Finanzen verknüpft per `PaymentRule.source` | zweites Vertragsmodell in Finanzen |
| D25 | Sparstand aus Einzahlungen abgeleitet | gespeicherter Stand + Historie (zwei Quellen) |
| D26 | Belege als eigenes Finanzmodell auf `core/files.py` | FK auf `organisation.PersonalFile` (Bereichsimport) |

---

## 11. Testmatrix

| Bereich | Fall | Ebene | Datei (geplant) |
|---|---|---|---|
| Rechenstandard | FCS-01…10 | pytest + Vitest (Demo) | `finanzen/tests/test_calculation.py`, `data/demo-private-finance-api.spec.ts` |
| Rechenstandard | Planwarnung = „Noch verfügbar“ (Verträge, Reisen) | pytest | `test_calculation.py` |
| Erstattung | Summe ≤ Original, fremdes Original 400, gelöschtes Original 400 | pytest | `test_refunds.py` |
| Regeln | Intervalle, Monatsende, Schaltjahr, Enddatum, inaktiv | pytest | `test_payment_rules.py` |
| Regeln | doppelt buchen → 409; parallel buchen → genau eine Buchung | pytest (Transaktion/Constraint) | `test_payment_rules.py` |
| Regeln | aussetzen/zurücknehmen; Betragsänderung nur künftig | pytest | `test_payment_rules.py` |
| Vertrag | mit Regel genau einmal geplant; ohne Regel wie heute; Sichtbarkeit verloren | pytest | `connections/tests/…`, `test_payment_rules.py` |
| Sparziele | Beitrag, Entnahme, Entnahme > Stand abgelehnt, Invariante, Migration M4 | pytest | `test_savings_ledger.py` |
| Isolation | fremde IDs in allen neuen Endpunkten → 404; FKs auf Fremdes → 400 | pytest | `test_permissions.py` (erweitert) |
| Belege | Typ/Größe, fremder Download 404, Kontolöschung räumt auf | pytest | `test_attachments.py` |
| API | Paginierung/Zeitraum, additive Felder, Altclients | pytest | `test_private_v1.py` (erweitert) |
| Migration | M1–M6 vor/zurück auf Kopie mit Altdaten | pytest (migrator) | `test_migrations_v1.py` |
| Frontend | Anzeige der neuen Summary-Felder, Status in Worten | Vitest | `shared/finance-tabs.spec.ts` |
| E2E | Regel anlegen → geplant → buchen → gebucht; Erstattung; Beleg | Playwright, 390 px + Desktop, axe | `e2e/finance-rules.spec.ts` |
| Full-Stack | Vertrag + Regel + „Heute“ + Dashboard konsistent | Playwright fullstack | `e2e-fullstack/finance-consistency.spec.ts` |

---

## 12. Umsetzungsreihenfolge (je Schritt Freigabe, volle Testsuite)

1. ✅ **28.11.2026:** `finanzen/calculation.py` herausgelöst (aus `private_api.py` und `savings.py`, Formeln
   unverändert), Sparplan-Warnung und Sparziel-Vorschau rechnen jetzt wie „Noch verfügbar“ (inkl. Verträge, Reisen,
   spätere Buchungen). Tests: `finanzen/tests/test_calculation.py` (FCS-01, FCS-08, Gleichheit Warnung/Übersicht in
   sechs Szenarien, Isolation, Abfragezahl). **Offen aus Schritt 1:** gemeinsame JSON-Referenzfälle für Backend und
   Demo (§ 6.6) — sinnvoll erst mit Erstattungen und Regeln (Schritt 2/3), dort mit anlegen. Prozent-Abrundung (§ 6.3)
   rechnet für private Finanzen das Frontend — Umstellung in Schritt 6.
2. ✅ **28.11.2026 — Unterseite Transaktionen:** Migration `0025_transactions_v1_refunds_rules_attachments` (M1, M2, M5,
   additiv). Erstattungen (`REFUND`, `refund_of`, Kategorie wird übernommen, Summe ≤ Ausgabe), wiederkehrende Zahlungen
   (`PaymentRule`, `RuleException`, `finanzen/recurrence.py`, API `rules/`, `rules/vorkommen/`, `…/bestaetigen/`
   idempotent + DB-Eindeutigkeit, `…/aussetzen/`, `rules/aus-serie/`), Suche/Filter/Sortierung/Seiten
   (`transactions/?q=&type=&status=&category=&from=&to=&ordering=&page_size=`; ohne Parameter vollständig wie bisher),
   CSV-Export `transactions/export/` mit Formel-Schutz, Belege `transactions/{id}/belege/` (Foto/PDF, max. 5, privat,
   Datei wird mit gelöscht). Rechenstelle: Erstattungen mindern „ausgegeben“ und Kategorien, offene Regel-Vorkommen
   sind „geplant“ (nur laufender/künftiger Monat). Datenauskunft um Regeln, Ausnahmen und Belege ergänzt.
   Frontend: Karte „Wiederkehrende Zahlungen“ (`features/finance/transactions/finance-recurring.ts`), Erstattung im
   Editor, Belege im Editor (`finance-receipts.ts`, nicht in der Demo), Sortierung, „Als CSV exportieren“, Regel-Zeilen
   in der Liste; Demo-Backend spiegelt Regeln, Erstattungen und Export (`shared/recurrence.ts`, `shared/finance-csv.ts`).
   Korrekturen: über Bearbeiten (Autor und Zeitpunkt werden mitgeschrieben, `updated_by`) oder als Erstattung.
   Tests: `finanzen/tests/test_transactions_v1.py`, `shared/transactions-v1.spec.ts`, `e2e/finance-transactions-v1.spec.ts`.
2a. ✅ **28.11.2026 — Unterseite Verträge & Abos (D27), ohne Migration:** Haushalt meldet sich mit
   `core.registry.CONTRACT_SOURCES` an (`haushalt/core_hooks.py contract_sources`: Verträge aus Haushalten, in denen
   die Person erwachsenes Mitglied ist; Beträge nur für die erfassende Person). `finanzen/contracts.py`: normalisierte
   Kosten (Jahr = Betrag × 12 / Monate je Zahlung, Monat = Jahr / 12, kaufmännisch), Zahlungsplan **live aus dem
   Vertrag** (Rhythmus, Beginn, Ende bei Kündigung/ohne Verlängerung, angekündigter Preis ab Stichtag). Vertragsregeln:
   Betrag/Rhythmus/Laufzeit sind in der Regel gesperrt (nur im Vertrag änderbar), Kategorie frei. Zahlungsstatus:
   geplant · fällig · bestätigt · übersprungen · **storniert** (nach Kündigung/Vertragsende). CON-01
   (`auto_links.contract_planned`) plant einen Vertrag mit Regel nicht mehr zusätzlich ein. API: `contracts/` (Liste +
   Summen), `contracts/{id}/zahlung/` (POST planen, idempotent und je Vertrag eine Regel per DB-Constraint; DELETE
   lösen, bestätigte Transaktionen bleiben). Frontend: Reiter „Verträge & Abos“ (`features/finance/contracts/`),
   Daten über `HAUSHALT_DATA_PROVIDER` (echt Haushalts-API, Demo Demo-Haushalt), Anlegen/Bearbeiten/Löschen im selben
   Haushaltsordner, Vertragslink zur markierten Vertragszeile unter Haushalt › Zuhause › Verträge, Kündigungserinnerung im Kalender über die Connection Engine (`CONTRACT_REMINDER`), Dokumente bleiben
   im Haushaltsordner (sichtbar für Erwachsene im Haushalt, im Ein-Personen-Haushalt privat). Tests:
   `finanzen/tests/test_contracts_v1.py`, `shared/contracts-finance.spec.ts`, `e2e/finance-contracts.spec.ts`.
2b. ✅ **28.11.2026 — Unterseite Budgets (D28):** Migration `0026_period_budgets` (additiv): `PeriodBudget` (Titel,
   Von–Bis bis zwei Jahre, Betrag, Kategorien optional = sonst alle Ausgaben, Zuordnung Reise über
   `core.registry.TRIP_SOURCES` oder Haushalt, Warnschwelle). Rechnung `calculation.period_budget_figures`: verbraucht =
   max(0, bis heute gebuchte Ausgaben − Erstattungen im Zeitraum und in den Kategorien), geplant = spätere Ausgaben +
   offene Regel-Vorkommen ab dem laufenden Monat, übrig = Budget − verbraucht − geplant; Zustände `ok` · `warning`
   (Schwelle) · `at_risk` (mit Geplantem darüber) · `over` · `upcoming`; Verlauf Tag für Tag (`?verlauf=1`). Gelöschte
   Transaktionen und Kategoriewechsel wirken sofort (live gerechnet). **Überschneidungen:** Budgets mit Zeitraum sind
   voneinander und vom Monatsbudget unabhängige Sichten — jede Transaktion zählt je Budget höchstens einmal und nie
   zusätzlich zum Monatsbudget; Summen über Budgets werden nicht gebildet. Monats- und Kategorie-Budgets wie bisher
   (Kategorie-Budgets ziehen jetzt Erstattungen ab), Entwicklung über „Dein Jahr“. API `period-budgets/` (CRUD,
   idempotentes Anlegen, `reisen/`). Frontend: Karte „Budgets mit eigenem Zeitraum“ im Reiter Budgets
   (`budgets/finance-period-budgets.ts`), Demo mit derselben Rechnung. Tests: `finanzen/tests/test_budgets_v1.py`,
   `shared/period-budgets.spec.ts`, `e2e/finance-budgets-v1.spec.ts`.
2c. ✅ **29.11.2026 — Unterseite Sparziele (D25):** Migration `0027_savings_ledger` (additiv): Buchungsart `kind`
   (Sparbeitrag · Entnahme · Korrektur · Anfangsstand) und Notiz je `SavingsContribution`, DB-Check Vorzeichen ↔ Art,
   Status `ARCHIVED`; Datenschritt ordnet negative Altbuchungen als Entnahme ein und gleicht abweichende Stände mit
   genau einer Korrektur aus (umkehrbar). **Sparbuch:** Stand = Summe der Buchungen; `POST goals/{id}/buchen/`
   (idempotent, Grenzen 0 … Zielbetrag, Erreicht ↔ Aktiv automatisch, archiviert gesperrt, Datum nicht in der Zukunft),
   `GET goals/{id}/buchungen/` (Verlauf mit Stand), Bearbeiten des Stands erzeugt eine Korrektur, Anlegen einen
   Anfangsstand. `calculation.savings_rates`: benötigte Rate = fehlender Betrag / Monate bis einschließlich Zielmonat,
   aufgerundet; Termin vorbei = ganzer Rest; Vergleich mit der geplanten Rate. Archivierte Ziele binden wie pausierte
   nichts und stehen nur unter `?archiv=1`. Sparbeiträge sind nie Ausgaben (eigenes Modell). Verknüpfungen zu Reisen
   und Anschaffungen (Geräte) über die bestehende Connection Engine (`SAVINGS_GOAL`, „Finanziert durch“). Keine
   Bankguthaben, keine Überweisungen — nur Vermerke. Frontend: Karte „Sparbuch“ im Reiter Sparziele
   (`goals/finance-goal-ledger.ts`, `shared/savings-rates.ts`), Demo mit denselben Regeln (Startstand als
   „Anfangsstand“ im Verlauf). Tests: `finanzen/tests/test_savings_v1.py`, `shared/savings-v1.spec.ts`,
   `e2e/finance-savings-v1.spec.ts`.
2d. ✅ **29.11.2026 — Zentrale Übersicht:** `calculation.overview_figures` liefert über `summary/ › overview`:
   tatsächliche Ausgaben, Überschuss (Einnahmen − tatsächliche Ausgaben), gespart im Monat (Beiträge − Entnahmen),
   Sparquote (abgerundet, ohne Einnahmen leer), für Sparziele reserviert, unverplanter Überschuss
   (Einnahmen − Ausgaben − Geplantes − Reserviertes), Verlauf der letzten sechs Monate (nur Erfasstes), anstehende
   Zahlungen der nächsten 30 Tage (geplant), Budgetwarnungen (Kategorie-Budgets ab 80 % inkl. Geplantem, Budgets mit
   Zeitraum mit Warnung/Überschreitung, Überschritten zuerst). Keine Kontostände oder Vermögenswerte. Frontend:
   Karten „Monat in Zahlen“, „Einnahmen und Ausgaben“, „Anstehende Zahlungen“, Warnungen in „Budgets“
   (`overview/finance-overview-cards.ts`); bestehende Kopfkarte (Noch verfügbar, Einnahmen, Ausgaben, Gespart,
   Ausgabenkurve), letzte Transaktionen, Sparziele und Zeitraumwahl bleiben — keine Kennzahl doppelt. „Beträge
   ausblenden“ (`data/amount-privacy.ts`, je Gerät gemerkt) maskiert alle Finanz-Formatierer. Schnellzugriff: Hauptaktion
   „Transaktion“ im Kopf bzw. unten am Handy (bestehend). Tests: `finanzen/tests/test_overview_v1.py` (Szenarien S1–S7),
   `e2e/finance-overview-v1.spec.ts`.
   **Ausbau 29.11.2026:** Tag/Woche/eigener Zeitraum zeigen „Zeitraum in Zahlen“ aus `summary/range/?from=&to=`
   (`calculation.range_figures`: Überschuss, Sparquote, Geplantes im Zeitraum; Reserviertes/Unverplantes nur je Monat,
   so beschriftet). Monatsansicht als durchgehendes Raster (`.ov-grid`): ab 1200 px drei Spalten (Kopfkarte über zwei
   Spalten | Monat in Zahlen; Transaktionen | Entwicklung | Anstehendes, Budgets, Sparziele), ab 900 px zwei, am Handy
   eine Spalte in der Reihenfolge Kopfkarte → Zahlen → Anstehendes → Transaktionen → Entwicklung. Szenarien S8–S9.
2e. ✅ **29.11.2026 — Connection Engine:** Finanzen hängt sich freiwillig und transparent an Reisen, Haushalt und
   Organisation (docs/CONNECTION_ENGINE.md § „Finance V1“). Migration `connections 0007_finance_v1_object_types`
   (nur Auswahl/Constraints). Tests: `connections/tests/test_finance_integration.py` plus Matrix und Registry-Vertrag.
3. ✅ M2 + Regeln, Vorkommen, Buchen/Aussetzen; Vertragsbezug — umgesetzt in Schritt 2/2a.
4. ✅ M3/M4 Sparbuch mit Entnahmen — umgesetzt in Schritt 2c.
5. ✅ M5 Belege — umgesetzt in Schritt 2.
6. ✅ Oberflächen (Übersicht, Erfassen, anstehende Zahlungen, Sparverlauf) — Schritte 2–2d, UX-Audit 29.11.2026.
7. ✅ **29.11.2026 — Abschlussprüfung:** `docs/audits/FINANZEN_V1_ABSCHLUSS_2026-11-29.md` (Migration 0027 auf
   PostgreSQL mit Altdaten repariert, N+1 behoben, fehlende Tests ergänzt, toter Code entfernt).

### Navigation in der Finanzansicht (29.11.2026)

Die Monatsansicht zeigt Budgetrest, nächste Zahlungen und aktuelle Buchungen zuerst. Die Links in den Vorschauen öffnen
die vollständigen Listen. Bei Verträgen stammt „Nächste Zahlung“ aus dem frühesten noch offenen Vorkommen der
zugehörigen Zahlungsregel. Bei Kategorie-Budgets und Budgets mit eigenem Zeitraum bleiben Sprünge im aktuellen Monat
und Reiter. „Sparbuch öffnen“ wählt das Ziel vor, ohne eine Buchung auszulösen.

### Tagesverlauf in der neuen Navigation (30.12.2026)

`overview/remaining-days.ts` verteilt die Monatszahlen des Servers auf Tage, es entsteht keine zweite Berechnung von „verfügbar“:
Budget − `saved` − max(0, Ausgaben − Erstattungen bis zum Tag) − `planned_items` bis zum Tag. Künftig datierte Transaktionen zählen
nur über `planned_items`, Fälliges ohne Bestätigung zählt ab heute. Der letzte Tag entspricht `available`
(`remaining-days.spec.ts`, `e2e/finanzen-v3.spec.ts`).

## Frontend-Abgleich 15.12.2026

Die aktuelle Darstellung und der Umsetzungsstand sind in `docs/FRONTEND_CURRENT_STATE.md` und
`docs/IMPLEMENTATION_PROGRESS.md` nachgeführt. Die Refinement-Freigabe ist erfolgt; Evergreen und die
Korrekturen für Startleitfaden, Sparbuch-Benennung und ausgeblendete Diagramme sind bereits im Code enthalten.
Dieser Schritt ändert ausschließlich Dokumentation. Keine Änderung an Berechnungen, Backend, Datenmodellen,
Berechtigungen, Connection Engine oder Migrationen. Aktuelle Testergebnisse und Grenzen:
`docs/audits/FINANCE_ALIGNMENT_2026-12-15.md`.
