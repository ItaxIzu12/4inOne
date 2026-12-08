# Reisen – Währungsregeln

Stand 08.12.2026. Gilt für Reiseausgaben, Erstattungen, Buchungskosten und Stornokosten. Code:
`backend/reisen/expense_fx.py`, `backend/core/fx.py`, Frontend `shared/travel-logic.ts` (`expenseValue`),
`shared/budget-logic.ts` (`rateLabel`), `budget/trip-expense-editor.ts` (`parseRate`). Budget: `TRAVEL_BUDGET_SYSTEM.md`.

## 1. Grundsätze

1. **Exakte Beträge.** Alle Geldbeträge sind `Decimal` (Backend) bzw. Strings in der API. Beträge 2 Nachkommastellen,
   Kurse bis 10 (`DecimalField(20, 10)`). Gerundet wird kaufmännisch (`ROUND_HALF_UP`) auf Cent – erst am Ende.
2. **ISO 4217.** Währungen als dreistelliger Code (`EUR`, `JPY`, `CHF` …), Liste in `core/currencies.py`.
3. **Original bleibt.** `amount` + `currency` sind die tatsächliche Zahlung und werden nie umgerechnet überschrieben.
4. **Definierte Basiswährung.** Basis des Reisebudgets ist die **Reisewährung** (`Trip.currency`). Dazu kommt je
   Ausgabe ein Vergleichswert in der **Heimatwährung** der erfassenden Person (`home_currency`, `amount_home`).
5. **Nie roh addieren.** Summiert wird nur `amount_trip`. Ein Betrag ohne Kurs zählt **nicht** und das steht dabei
   („… ohne Kurs nicht eingerechnet“). Kein Kurs wird geraten, kein „1“ als Ersatz.

## 2. Der Schnappschuss je Ausgabe

| Feld | Bedeutung |
|---|---|
| `amount`, `currency` | Original |
| `amount_trip`, `rate_to_trip` | Wert und Kurs in Reisewährung; Grundlage für Ausgegeben, Kategorien, Split |
| `trip_rate_source` | `SAME` (gleiche Währung, Kurs 1), `ECB` (EZB-Referenzkurs), `MANUAL` (eigener Kurs), leer (kein Kurs) |
| `trip_rate_date` | Kursdatum der EZB-Tabelle bzw. Tag, an dem der eigene Kurs eingetragen wurde |
| `home_currency`, `amount_home`, `rate_to_home`, `rate_date` | Vergleichswert in der Heimatwährung (historisch) |

- Alle Felder sind **nur lesbar** (API); geschrieben wird nur `manual_rate` (§ 4).
- Neu berechnet wird nur, wenn sich Betrag, Währung, eigener Kurs oder die Reisewährung ändern. Ein späterer EZB-Kurs
  verschiebt gespeicherte Werte nicht.
- Erstattungen nutzen denselben Schnappschuss; das Vorzeichen kommt aus `kind` (`signed_trip_amount()`), nie aus dem
  Betrag (Beträge sind immer > 0).

## 3. EZB-Kurse (Standard)

- Quelle: die öffentlichen täglichen Euro-Referenzkurse der EZB (XML, kein API-Key, keine Nutzerdaten). Gespeichert je
  Kursdatum in `ExchangeRate`, damit jede Umrechnung nachvollziehbar bleibt.
- Geladen höchstens alle `REFRESH_AFTER`; eine Tabelle älter als 7 Tage (`MAX_AGE_DAYS`) gilt als nicht verfügbar.
- Kreuzkurse laufen über EUR (JPY→USD = USD je EUR ÷ JPY je EUR).
- Fällt die EZB aus, bleibt `amount_trip` leer; `backfill_pending` rechnet beim nächsten Laden nach, sobald ein Kurs da
  ist.
- Anzeige an der Ausgabe: „EZB-Kurs vom 05.12.2026“.

## 4. Eigener Kurs (V1-Alternative)

Kein Zwang zu einer externen Quelle: Wer zum Kurs der Wechselstube oder der Karte bezahlt hat, trägt ihn selbst ein.

- Feld **„Eigener Kurs in <Reisewährung>“** im Ausgaben-Dialog, nur bei fremder Währung. Hinweis
  „1 JPY = … EUR. Leer = EZB-Referenzkurs.“
- Eingabe mit Komma oder Punkt, > 0, höchstens 10 Nachkommastellen, höchstens 1.000.000.000
  (`parseRate`, Backend `manual_rate` `min 1e-10`, `max 1e9`). Das Feld hat bewusst kein `inputmode="decimal"`: die
  Betragseingabe würde „0.007“ als Tausender lesen.
- In der Reisewährung lehnt das Backend einen Kurs ab („In der Reisewährung braucht es keinen Kurs.“).
- Gespeichert: `rate_to_trip` = eigener Kurs, `amount_trip` = Betrag × Kurs (Cent, `ROUND_HALF_UP`),
  `trip_rate_source = MANUAL`, `trip_rate_date` = heute. Anzeige: „eigener Kurs vom 08.12.2026“.
- Ist die Heimatwährung gleich der Reisewährung, gilt der eigene Wert auch dort (`amount_home = amount_trip`), damit
  „≈“ und Budget dieselbe Zahl zeigen.
- Lebenszyklus:
  - Betrag ändern → gleicher Kurs, neu gerechnet; Datum bleibt.
  - Kurs ändern → neuer Kurs, Datum heute.
  - Feld leeren (`manual_rate: null`) oder Währung wechseln → zurück zum EZB-Kurs.
  - Reisewährung ändern → alle eigenen Kurse dieser Reise fallen auf EZB zurück (ein Kurs gilt nur für ein
    Währungspaar).

## 5. Andere Stellen

- **Buchungs- und Programmkosten** (`cost_amount`, `cost_currency`) und **Stornokosten** (`cancellation_fee`, Währung
  der Buchungskosten, sonst Reisewährung) haben keinen Schnappschuss: unter „Gebucht“ werden sie zum aktuellen
  Richtkurs gezeigt („≈ … €“) und ohne Kurs nicht eingerechnet. Erst als Ausgabe bekommen sie einen Schnappschuss.
- **Finanzen** bucht in Euro: der Vorschlag nimmt `amount_home` bzw. `amount_trip` (Euro-Reise), sonst den heutigen
  EZB-Kurs; der Betrag bleibt änderbar (`TRAVEL_FINANCE_INTEGRATION.md` § 5).
- **Erstattung zu einer Ausgabe** hat immer deren Währung – sonst wäre „höchstens so viel wie bezahlt“ nicht exakt
  prüfbar.
- **Demo-Modus:** ohne Backend gibt es keine EZB-Tabelle. Die Demo rechnet mit festen Beispielkursen (`DEMO_RATES`)
  und zeigt dafür bewusst keine Quelle an (sonst stünde fälschlich „EZB-Kurs“ dabei); ein eigener Kurs funktioniert
  wie im Backend.

## 6. Migration

`reisen/0031_budget_finance` füllt `trip_rate_source` für bestehende Ausgaben: gleiche Währung → `SAME`; fremde
Währung mit `amount_trip` → `ECB` mit `trip_rate_date = rate_date`; ohne Wert bleibt die Quelle leer. Rein additiv.

## 7. Tests

- Backend `reisen/test_budget_finance.py`: Quelle SAME/ECB, eigener Kurs (setzen, Betrag ändern, entfernen,
  Heimatwert), Regeln, Reisewährung wechseln, Migration; `reisen/test_reisen_fx.py` (EZB, Schnappschuss, Nachrechnen).
- Frontend `budget-logic.spec.ts` „Kurse“ (`rateLabel`, `parseRate`), Erstattung ohne Kurs wird nicht roh addiert.
- `e2e/reisen-budget.spec.ts`: eigener Kurs mit Fehlermeldung und gespeicherter Quelle.
