# Reisen – Reisebudget

Stand 05.12.2026. Reise-Detail › Reiter „Budget“ (`features/travel/budget/trip-budget.*`). Baut auf Reisen V1 (Budget,
Kategorien, Ausgaben mit Kurs-Schnappschuss) und „Wer schuldet wem“ auf (`docs/REISEN_V1.md`). Reise-Detail:
`TRAVEL_TRIP_DETAIL.md`. Seit 08.12.2026 erweitert um Erstattungen, Stornokosten, eigene Kurse, Flüge/Versicherung und
Sparziele: `TRAVEL_BUDGET_SYSTEM.md`, `TRAVEL_FINANCE_INTEGRATION.md`, `TRAVEL_CURRENCY_RULES.md`.

## 1. Ziel

Was kostet die Reise wirklich? Bisher zählten nur selbst erfasste Ausgaben. Kosten, die schon bei einer Buchung oder
einem Programmpunkt stehen (`cost_amount`), tauchten im Budget nicht auf, und wer sie als Ausgabe erfasste, tippte sie
doppelt. Jetzt:

- Gebuchte Kosten stehen unter **„Gebucht, noch nicht erfasst“** und lassen sich mit einem Klick **als Ausgabe
  übernehmen**.
- Die Prognose **„Mit Gebuchtem“** zeigt Ausgegeben + offene Kosten gegen das Budget.
- **Nichts zählt doppelt.** Eine Ausgabe merkt sich ihre Quelle, je Quelle gibt es höchstens eine Ausgabe.

Alle Regeln sind fest (`shared/budget-logic.ts`). Nichts wird geschätzt.

## 2. „Gebucht, noch nicht erfasst“

Hier stehen Buchungen und Programmpunkte der Reise, wenn alles davon gilt:

- Sie haben Kosten > 0 mit Währung.
- Sie sind **nicht storniert** (Buchungen). Seit 08.12.2026: eine stornierte Buchung mit Stornokosten steht hier als
  „Stornokosten: …“ (`TRAVEL_BUDGET_SYSTEM.md` § 5).
- Sie sind noch **keiner Ausgabe** zugeordnet.

| Quelle | Kategorie im Budget |
|---|---|
| Buchung Unterkunft | Unterkunft |
| Buchung Flug | Flüge (seit 08.12.2026; vorher Transport) |
| Buchung Zug, Mietwagen, Bus, Fähre, Transfer | Transport |
| Buchung Aktivität | Aktivitäten |
| Buchung Sonstiges | Sonstiges |
| Programm Unterwegs / Unterkunft / Programm / Essen / Sonstiges | Transport / Unterkunft / Aktivitäten / Essen / Sonstiges |

- Sortiert wird nach Tag, dann nach Titel. Es stehen höchstens 5 Einträge da, dazu „Alle n anzeigen“.
- Eine geplante Buchung trägt den Zusatz „noch nicht gebucht“ (in Worten).
- Fremde Währung: darunter steht „≈ … €“ zum Richtkurs, ohne Kurs „Umrechnung unbekannt“.
- „Nur ich“-Buchungen anderer Personen sieht man nicht (Sichtbarkeit wie in Buchungen), also stehen sie hier auch
  nicht.
- **Als Ausgabe übernehmen** öffnet den bekannten Dialog „Ausgabe hinzufügen“, vorausgefüllt mit Titel, Betrag,
  Währung und Kategorie. Als Datum steht heute, denn bezahlt wird meist beim Buchen, nicht am Reisetag. Alles bleibt
  änderbar. Der Dialog nennt die Quelle („Aus der Buchung „Mietwagen“ – wird damit verknüpft …“).
- Nur mit Schreibrecht sichtbar. Lesende sehen die Liste ohne Knopf.

## 3. Herkunft einer Ausgabe (Backend)

`TripExpense.booking` und `TripExpense.event` (beide optional, `SET_NULL`):

- Je Buchung bzw. Programmpunkt gibt es höchstens eine Ausgabe (DB: `trip_expense_one_per_booking`,
  `trip_expense_one_per_event`, bedingte Unique-Constraints). Die API antwortet vorher 400 mit „… ist schon als
  Ausgabe erfasst.“
- Die Quelle muss zur **selben Reise** gehören. Eine Buchung muss die Person **sehen** dürfen (Für Mitreisende oder
  selbst angelegt). Sonst kommt „Buchung nicht gefunden.“, dieselbe Meldung wie bei einer unbekannten ID, damit keine
  fremden IDs verraten werden.
- Stornierte Buchungen werden abgelehnt, außer sie haben Stornokosten (seit 08.12.2026). Nie Buchung und Programmpunkt zugleich.
- Wird die Quelle gelöscht, **bleibt die Ausgabe** und nur die Verknüpfung fällt weg. Dann steht der Betrag nicht
  wieder unter „offen“.
- Ausgaben sehen alle Mitreisenden. Stammt eine Ausgabe aus der „Nur ich“-Buchung einer anderen Person, liefert die API
  `booking: null`. Die Verknüpfung bleibt gespeichert, auch wenn eine andere Person die Ausgabe ändert.
- Die Zeile der Ausgabe zeigt „aus Buchung“ bzw. „aus dem Programm“.

**Mit behoben:** Die Umrechnungsfelder (`amount_trip`, `rate_to_trip`, `home_currency`, `amount_home`,
`rate_to_home`, `rate_date`) waren entgegen der Absicht schreibbar, weil `read_only_fields` hinter einem `return` stand.
Ein PATCH konnte so Werte im Budget verfälschen. Jetzt stehen die Felder in `Meta`
(Test `test_conversion_fields_are_read_only`).

## 4. Prognose und pro Tag

- **Mit Gebuchtem** = Ausgegeben + Summe der offenen Kosten in Reisewährung.
  - Fremde Währungen werden zum Richtkurs umgerechnet (wie „≈“).
  - Ohne Kurs wird ein Betrag nicht eingerechnet. Das steht dabei („1 gebuchter Betrag ist ohne Kurs nicht
    eingerechnet“).
  - Mit Gesamtbudget steht dahinter „… frei“ oder „… über Budget“, in Worten.
  - Die Zeile erscheint nur, wenn es offene Kosten gibt.
- Wer eine offene Buchung übernimmt, ändert die Prognose nicht. Der Betrag wandert nur von „offen“ nach „Ausgegeben“
  (e2e).
- **Pro Reisetag:** Gesamtbudget ÷ Reisetage (Ende − Beginn + 1). Nur mit Budget und Termin.
- Kein vierter KPI: Die Prognose ist eine ruhige Zeile unter der Rechnung. „Noch übrig“ bleibt die große Zahl.

## 5. API

| Endpunkt | Neu |
|---|---|
| `GET/POST/PATCH expenses/` | Felder `booking`, `event` (ID oder `null`); Prüfungen wie § 3. Umrechnungsfelder nur lesbar. |

Migration `reisen/0030_budget_sources` (rein additiv: zwei Nullable-Fremdschlüssel und zwei Constraints, bestehende
Ausgaben bleiben ohne Quelle). Keine neuen Endpunkte.

## 6. Bewusst nicht

- Keine automatische Übernahme. Eine Buchung ist kein Zahlungsnachweis (Anzahlung, Zahlung vor Ort, Erstattung),
  deshalb entscheidet die Person.
- Kein Abgleich bei späteren Kostenänderungen der Buchung. Die Ausgabe ist ein eigener Betrag, so wie er bezahlt wurde.
- Keine Prognose aus bisherigem Tagesverbrauch (das wäre eine Schätzung).
- Verbindungen zu Finanzen bleiben wie bisher (`trip-expense-finance`, je Ausgabe höchstens einmal, E11). Mehr erst nach
  den vier Bereichen.

## 7. Tests

- Backend `reisen/test_budget.py`:
  - Buchung und Programmpunkt je einmal, nicht beides;
  - andere Reise, unsichtbar oder storniert wird abgelehnt;
  - private ID wird ausgeblendet, die Verknüpfung bleibt beim Ändern;
  - Löschen der Quelle behält die Ausgabe;
  - Umrechnungsfelder nur lesbar.
- Frontend `shared/budget-logic.spec.ts`: offene Kosten, Filter, Prognose mit fehlendem Kurs, pro Tag, Herkunft.
- `e2e/reisen-budget.spec.ts` (390 und 1440 px, axe): übernehmen, Dialog vorausgefüllt, Eintrag verschwindet aus
  „offen“, Prognose unverändert, Zeile „aus Buchung“.
