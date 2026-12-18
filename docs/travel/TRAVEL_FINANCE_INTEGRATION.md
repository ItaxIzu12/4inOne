# Reisen – Verbindung zu Finanzen

Stand 08.12.2026. Wie Reisebudget und Finanzen zusammenspielen, ohne dass etwas doppelt zählt. Budget-Regeln:
`TRAVEL_BUDGET_SYSTEM.md`. Grundlage: Reisen V2 E11 (`docs/DECISIONS.md` D36), Verbindungen
(`docs/CONNECTION_ENGINE.md`), Eigentum (`docs/ADR-001-OWNERSHIP.md`).

Nutzerentscheidung 08.12.2026: **Nur in Reisen.** Für Budget & Finanzen wurde an `backend/connections/` nichts
geändert; die Reise nutzt die vorhandenen Wege (§ 2). Weitere Verknüpfungen erst nach den vier Bereichen.

## 1. Wer ist maßgeblich?

| Was | Maßgeblich | Warum |
|---|---|---|
| Eigenes Geld (Konto, Ausgaben, Sparziele) | **Finanzen** | Privat je Person (ADR-001), dort wird gebucht und abgestimmt. |
| Gemeinsame Reisekosten, wer was ausgelegt hat | **Reise** (`TripExpense`) | Gehört allen Mitreisenden; „Wer schuldet wem“. |

- Eine Reiseausgabe ist **kein** Finanz-Eintrag. Sie kommt nur nach Finanzen, wenn die zahlende Person sie dort
  übernimmt oder mit einer vorhandenen Buchung verknüpft.
- Finanzen ändert nie Reiseausgaben; die Reise ändert nie Finanz-Buchungen außer der einen, die sie selbst angelegt hat
  (§ 3, Rückgängig).
- Darum zählt eine Finanz-Buchung nie automatisch im Reisebudget und eine Reiseausgabe nie automatisch in Finanzen.

## 2. Die Wege – alle vorhanden

| Weg | Wo | Was passiert |
|---|---|---|
| **Ausgabe in Finanzen übernehmen** (E11) | Budget › „In deine Finanzen“ › Übernehmen | Neue eigene Ausgabe in Euro in Finanzen, verknüpft mit der Reiseausgabe. |
| **Mit vorhandener Buchung verknüpfen** (E11) | dieselbe Karte, Vorschläge ±3 % / ±3 Tage | Eine schon erfasste oder importierte Finanz-Buchung wird der Reiseausgabe zugeordnet; nichts Neues entsteht. |
| **Sparziel verbinden** | Reise › „Gehört zu dieser Reise“ (Verbindungen) | Generische Verbindung Reise ↔ Sparziel; der Budget-Reiter zeigt den Fortschritt (`TRAVEL_BUDGET_SYSTEM.md` § 6). |
| **Reise in Finanzen „geplant“** (Finanzen R3) | Finanzen | Mit der Reise verbundene eigene Ausgaben minus Erstattungen mindern den Planwert (`docs/FINANZEN_V1.md`). |

Neu am 08.12.2026 ist nur das Lesen der Sparziele im Budget-Reiter
(`ConnectionsApi.tripSavings` → `GET connections/reisen/<id>/sparziel/`).

## 3. Doppelt geht nicht

- Je Person und Reiseausgabe **höchstens eine** Finanz-Buchung, je Finanz-Buchung **höchstens eine** Reiseausgabe
  (`TripExpenseBooking`, DB-Constraints, auch bei zwei gleichzeitigen Anfragen; sonst 409).
- Nur wer bezahlt hat (`paid_by`) kann übernehmen; ältere Ausgaben ohne Zahler nur die Person, der die Reise gehört.
- Die Übernahme legt zusätzlich die automatische Verbindung Reise → Transaktion („Finanziert durch“) an. Damit zählt
  die Buchung im Finanzen-Reisebudget (R3), und zwar dort einmal.
- **Erstattungen werden als Erstattung übernommen** (Travel TC1, 18.12.2026, `TRAVEL_CONNECTION_ENGINE.md` § 4). Die
  Karte „In deine Finanzen“ listet auch Erstattungen, die ich bekommen habe (Feld „bezahlt von“), gekennzeichnet mit
  „Erstattung ·“. Übernehmen legt in Finanzen eine **Erstattung** an (`Transaction.type = REFUND`, Herkunft „Aus einer
  Reise“, `finanzen.public.book_trip_refund`), nie eine Ausgabe:
  - Steht die erstattete Reiseausgabe schon in meinen Finanzen, bezieht sich die Erstattung auf diese Buchung. Sie
    übernimmt deren Kategorie, und alle Erstattungen zusammen dürfen die Buchung nicht übersteigen (gleiche Regel wie
    in Finanzen; die Buchung wird dafür gesperrt).
  - Ohne gebuchte Ausgabe landet sie in der Kategorie „Reisen“.
  - Verknüpfen geht nur mit einer Buchung derselben Art. Die Vorschläge zeigen nur Erstattungen, für Ausgaben nur
    Ausgaben.
  - Im Reisebudget in Finanzen mindert sie „ausgegeben“ (`linked_trip_spending_map`, unverändert).
  - Wird die Ausgabe in Finanzen später rückgängig gemacht, bleibt die Erstattung stehen und zeigt weiter auf die weich
    gelöschte Buchung (wie in Finanzen selbst).
- Weich gelöschte Finanz-Buchungen gelten als nicht übernommen; die Ausgabe lässt sich dann neu übernehmen.

## 4. Nachvollziehbar und umkehrbar

- Die Karte zeigt je Ausgabe, ob und womit sie verknüpft ist („0 von 1 übernommen“, Betrag und Datum der Buchung).
- **Rückgängig** löst die Zuordnung:
  - Eine **hier angelegte** Finanz-Buchung wird weich gelöscht (wie Löschen in Finanzen).
  - Eine **nur verknüpfte** bleibt unverändert.
  - Die automatische Verbindung Reise → Transaktion fällt mit weg; eine von Hand angelegte bleibt.
- Sparziel-Verbindungen löst man dort, wo man sie angelegt hat (Verbindungen); das Sparziel selbst bleibt.
- Mitreisende sehen weder ob noch wie jemand übernommen hat (ADR-001). Der Sparziel-Fortschritt ist nur für die
  eigene Person sichtbar.

## 5. Offene Punkte (bewusst, Connections unverändert)

- ~~E11-Endpunkt nimmt eine Erstattung an und bucht sie als Ausgabe~~ behoben 18.12.2026 (TC1): `trip_finance.tx_type`
  wählt die Buchungsart, Erstattungen werden `REFUND` (§ 3).
- Kein Sparen aus der Reise heraus, keine automatische Verbindung neuer Ausgaben mit Sparzielen.
- Fremdwährung: Finanzen bucht in Euro. Der Dialog schlägt den Euro-Wert aus dem Schnappschuss vor
  (`amount_in_eur`: erst `amount_home`, dann `amount_trip` bei Euro-Reise, sonst heutiger EZB-Kurs;
  `TRAVEL_CURRENCY_RULES.md` § 5). Mit eigenem Kurs ist das der eigene Wert. Der tatsächlich abgebuchte Betrag bleibt
  änderbar.

## 6. Tests

- E11 (vorhanden): `connections/tests/test_trip_finance.py` – nur Zahler, einmal je Ausgabe/Buchung, Rückgängig,
  Sichtbarkeit.
- Sparziel-Karte im Budget-Reiter (Browser-Prüfung im Demo-Modus, leerer Zustand).
- TC1 (18.12.2026): `connections/tests/test_trip_finance_refund.py` – Erstattung wird `REFUND` (nie Ausgabe), bezieht
  sich auf die gebuchte Ausgabe (Kategorie, Reisebudget mindert sich), Obergrenze, Verknüpfen nur gleiche Art, nur wer
  sie bekommen hat, fremde Reise 404, Rückgängig, zweimal → 409; Frontend
  `features/travel/budget/trip-expense-finance.spec.ts` (Kennzeichnung, Hinweistext, Buchen).
