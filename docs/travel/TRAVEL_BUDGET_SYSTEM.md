# Reisen – Budget-System (geplant, gebucht, bezahlt)

Stand 08.12.2026. Gilt für den Reiter „Budget“ im Reise-Detail (`features/travel/budget/*`, Backend `reisen/`).
Baut auf `TRAVEL_BUDGET.md` auf („Gebucht, noch nicht erfasst“, Herkunft einer Ausgabe, Prognose). Finanzen:
`TRAVEL_FINANCE_INTEGRATION.md`. Währungen: `TRAVEL_CURRENCY_RULES.md`.

Grundsatz: Das Reisebudget lebt **in der Reise**. Es gibt keine eigene Reise-Kategorie in Finanzen und kein zweites
Finanzsystem. Finanzen bleibt die maßgebliche Quelle für das eigene Geld (§ 6).

## 1. Drei Größen und wie sie zusammenhängen

| Größe | Was es ist | Woher |
|---|---|---|
| **Geplant** | Gesamtbudget der Reise und Planwerte je Kategorie | `Trip.budget_amount`, `TripBudgetCategory.planned_amount` |
| **Gebucht** | Kosten aus Buchungen und Programmpunkten, die **noch keine Ausgabe** sind | `TripBooking.cost_amount` bzw. `cancellation_fee`, `TripEvent.cost_amount` |
| **Bezahlt** („Ausgegeben“) | Erfasste Ausgaben **minus** Erstattungen, in Reisewährung | `TripExpense` (`kind`, `amount_trip`) |

- **Noch übrig** = Gesamtbudget − Ausgegeben.
- **Mit Gebuchtem** = Ausgegeben + Gebucht (Prognose, `TRAVEL_BUDGET.md` § 4).
- **Überschreitung**, immer in Worten, nicht nur farbig:
  - je Kategorie, wenn Ausgegeben > Plan („… darüber“);
  - gesamt, wenn Ausgegeben > Gesamtbudget (KPI „Über Budget“);
  - in der Prognose, wenn Ausgegeben + Gebucht > Gesamtbudget („… über Budget“).
- Eine Ausgabe ist immer genau eins: bezahlt. Ein Betrag wandert von „Gebucht“ nach „Bezahlt“, wenn er übernommen
  wird; er steht nie in beiden.

## 2. Doppelzählung – die Regeln

1. **Je Buchung bzw. Programmpunkt höchstens eine Ausgabe** (DB-Constraints `trip_expense_one_per_booking`,
   `trip_expense_one_per_event`). Übernommene Quellen verschwinden aus „Gebucht“.
2. **Stornierte Buchung**: zählt unter „Gebucht“ nur mit ihren **Stornokosten** (`cancellation_fee`), nicht mit dem
   ursprünglichen Preis. Ohne Stornokosten zählt sie gar nicht und kann nicht Quelle einer Ausgabe werden.
3. **Erstattung** ist eine eigene Zeile mit `kind = REFUND` und zählt **negativ**. Sie ändert die Original-Ausgabe
   nicht – der bezahlte Betrag bleibt nachvollziehbar.
4. **Verschiedene Währungen werden nie roh addiert.** Gezählt wird `amount_trip`; ohne Kurs zählt der Betrag nicht und
   das steht dabei (`TRAVEL_CURRENCY_RULES.md` § 3).
5. **Finanzen**: je Ausgabe höchstens eine Finanz-Buchung, je Finanz-Buchung höchstens eine Ausgabe
   (`TRAVEL_FINANCE_INTEGRATION.md` § 3).

## 3. Kategorien

Feste Liste (`BudgetCategory`), Reihenfolge im Budget:

| Wert | Anzeige | Farbe (vorhandener Token) |
|---|---|---|
| `FLUEGE` | Flüge | `--travel-graphic` |
| `UNTERKUNFT` | Unterkunft | wie bisher |
| `TRANSPORT` | Transport | wie bisher |
| `ESSEN` | Essen | wie bisher |
| `AKTIVITAETEN` | Aktivitäten | wie bisher |
| `VERSICHERUNG` | Versicherung | `--household-accent` |
| `SHOPPING` | Shopping | wie bisher |
| `SONSTIGES` | Sonstiges | wie bisher |
| `RESERVE` | Reserve | wie bisher |

- `FLUEGE` und `VERSICHERUNG` sind neu (08.12.2026). Bestehende Ausgaben behalten ihre Kategorie; alte Flug-Ausgaben
  bleiben unter Transport (keine Datenänderung).
- Neue Flug-Buchungen landen unter „Gebucht“ jetzt in **Flüge** (`BOOKING_BUDGET.FLIGHT`); Zug, Mietwagen, Bus, Fähre,
  Transfer weiter in Transport.
- Keine neuen Farb-Tokens; die beiden Farben kommen aus vorhandenen Bereichs-Tokens.

## 4. Erstattungen

- Im Dialog „Ausgabe hinzufügen“ wählt man unter **Art** „Ausgabe“ oder „Erstattung“ (nur bei neuen Einträgen ohne
  Quelle).
- **Erstattung zu** (optional) verweist auf eine Ausgabe derselben Reise (`refund_of`). Dann gilt:
  - Währung und Kategorie kommen von der Ausgabe (das Backend setzt sie, die Oberfläche sperrt die Währung).
  - Höchstens so viel, wie noch offen ist: Summe aller Erstattungen ≤ Betrag der Ausgabe
    („Mehr als bezahlt: höchstens noch 180,00 EUR erstattbar.“).
  - „Erhalten von“ und „Für wen“ übernimmt die neue Erstattung von der Ausgabe – so verteilt „Wer schuldet wem“ das Geld
    auf dieselben Personen zurück.
  - Die Ausgabe zeigt „davon … erstattet“, die Erstattung „Erstattung zu „…““.
- **Ohne Bezug** (z. B. Kaution zurück) ist ebenfalls erlaubt: frei in Währung und Kategorie.
- Regeln im Backend (`TripExpenseSerializer._validate_kind`):
  - Eine Erstattung hat keine Buchung und keinen Programmpunkt als Quelle (DB-Constraint
    `trip_expense_refund_without_source`).
  - `refund_of` nur bei `kind = REFUND` (DB-Constraint `trip_expense_refund_of_only_refund`), nie auf eine Erstattung,
    nie auf sich selbst, nie in eine andere Reise („Ausgabe nicht gefunden.“).
  - Eine Ausgabe mit Erstattungen bleibt eine Ausgabe und darf nicht unter die Summe ihrer Erstattungen sinken.
  - Wird die Ausgabe gelöscht, bleiben ihre Erstattungen als Erstattungen ohne Bezug (`SET_NULL`).
- Summen: `TripExpense.signed_trip_amount()` (Backend) und `expenseValue()` (Frontend) rechnen Erstattungen negativ;
  `budget_spent`, Kategorien und „Wer schuldet wem“ nutzen beide.
- Unter „Ausgegeben“ steht „Ausgegeben nach Erstattungen: … zurückbekommen.“, sobald es Erstattungen gibt.

## 5. Stornokosten

- Buchung › Status „Storniert“ blendet das Feld **Stornokosten (optional)** ein (`TripBooking.cancellation_fee`).
- > 0, in der Währung der Buchungskosten; ohne Kostenwährung gilt die Reisewährung
  (DB-Constraint `trip_booking_fee_positive_with_currency`).
- Unter „Gebucht, noch nicht erfasst“ steht dann „Stornokosten: <Titel>“ mit genau diesem Betrag; übernehmen legt eine
  Ausgabe mit der Buchung als Quelle an (einmal, wie jede Quelle).
- Wer die Buchung schon vorher als Ausgabe übernommen hatte und dann Geld zurückbekommt, erfasst eine Erstattung zu
  dieser Ausgabe – nicht Stornokosten.

## 6. Sparen für diese Reise

- Eigene Karte „Sparen für diese Reise“ im Budget-Reiter: Sparziele aus Finanzen, die mit der Reise **verbunden** sind
  (Verbindungen, „Gehört zu dieser Reise“), mit Fortschritt `current_amount / target_amount`.
- Nur die eigenen Sparziele (ADR-001); Mitreisende sehen sie nicht. Ohne Verbindung ein ruhiger Hinweis, wo man eines
  verbindet.
- Gelesen über den vorhandenen Endpunkt `GET connections/reisen/<id>/sparziel/`; kein neuer Endpunkt, keine Änderung
  an Verbindungen.

## 7. Bewusst nicht

- Kein automatisches Übernehmen von Buchungskosten und keine automatische Erstattung bei Storno – die Person
  entscheidet, was bezahlt bzw. zurückgekommen ist.
- Keine eigene Reise-Kategorie in Finanzen, kein Spiegeln der Reiseausgaben in Finanzen ohne Zutun.
- Kein Sparen direkt aus der Reise heraus (Einzahlungen bleiben in Finanzen).
- Keine frei definierbaren Kategorien.

## 8. Tests

- Backend `reisen/test_budget_finance.py` (11): Kategorien, Erstattung zählt negativ (Budget, Zusammenfassung, Split),
  Obergrenze und Untergrenze, Regeln, Stornokosten als Quelle, Kursquelle, eigener Kurs, Migration 0031.
- Frontend `shared/budget-logic.spec.ts` („Stornokosten und Flüge“, „Erstattungen“, „Kurse“),
  `budget/trip-split.spec.ts` (Erstattung im Ausgleich).
- `e2e/reisen-budget.spec.ts` (390/1440 px, axe): Stornokosten übernehmen, Erstattung mit Obergrenze und „davon …
  erstattet“, eigener Kurs.
