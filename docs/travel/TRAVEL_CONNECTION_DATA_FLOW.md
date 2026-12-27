# Travel-Verbindungen: Datenfluss

Stand 18.12.2026. Beschreibt, wie Daten zwischen Reisen und den anderen Bereichen fließen. Der Ist-Zustand ist im Code
geprüft; die geplanten Erweiterungen TC1–TC7 sind markiert. Die Bausteine B1–B5 stehen in
`docs/travel/TRAVEL_CONNECTION_ENGINE.md`.

## 1. Richtung und Quelle der Wahrheit

```
                  ┌──────────── abgeleitet beim Lesen (B3, keine Kopie) ───────────┐
                  │                                                               ▼
  reisen (Quelle) ─┼── Vorschlag (B2) ── Person entscheidet ── Zieldatensatz + Zuordnung (B4) ── Connection (B1)
                  │                                                               │
                  └──────────── Protokoll ohne Inhalte (B5) ◄──────────────────────┘
```

- Die Reise ist die Quelle für:
  - Zeitraum, Orte, Buchungen und Programmpunkte;
  - Packliste und Reiseaufgaben;
  - Reiseausgaben.
- Ein Zieldatensatz gehört nach dem Anlegen seinem Bereich. Beispiele: eine Buchung in Finanzen, eine
  Haushaltsaufgabe, ein Eintrag auf der Einkaufsliste (TC5).
  - Die Reise schreibt nur noch hinein, solange er unberührt ist.
  - Der Bereich schreibt nie in die Reise zurück.
  - Einzige Ausnahme: ein **Status-Rückmelder** über die Zuordnung, z. B. „Einkaufsposten abgehakt → Packlisten-Punkt
    gekauft“ (TC5). Er läuft nur über die Zuordnungstabelle und ändert genau ein Merkmal.

## 2. Abgeleitete Einträge (B3) – vorhanden

| Art | Quelle | Schlüssel | Ziel | Wer sieht es |
|---|---|---|---|---|
| `TRIP_CALENDAR` | `Trip`, `Trip`/`TripBooking.free_cancellation_until`, `TravelDocument.valid_until` | `trip:{id}`, `trip-cancel:{id}`, `booking-cancel:{id}`, `document:{id}`, `document-remind:{id}` | Planner-Kalender | Person mit Sicht auf die Reise und eingeschalteter Verknüpfung |
| `TRIP_ITINERARY` | `TripEvent` mit Uhrzeit, `TripBooking` (`booking_moments`) | `trip-event:{id}`, `booking-in:{id}`, `booking-checkin:{id}` … | Planner-Kalender, Tag des Ortes, IANA-Zone | wie oben |
| `TRIP_FINANCE` | `Trip.budget_amount` | je Reise und Monat | Finanzen › Planung | nur die Person, der die Reise gehört |
| `TRIP_ABSENCE` | `Trip` (Zeitraum) | je Reise | Haushalt | Haushaltsmitglieder: nur Name und Zeitraum |

Sie werden bei jedem Lesen neu berechnet. Ändert sich die Reise, ändert sich der Eintrag sofort; es gibt nichts zu
synchronisieren. Ausblenden (`HiddenDerivedItem`) wirkt nur für die eigene Person und lässt die Quelle unverändert.
Pausieren und Trennen der `AutoLink` stoppt die Anzeige.

## 3. Echte Datensätze mit Zuordnung (B4)

| Fluss | Zuordnung (Eindeutigkeit) | Angelegt durch | Stand |
|---|---|---|---|
| Reiseausgabe → Buchung in Finanzen | `TripExpenseBooking` (owner, expense_id) und (owner, transaction_id) | `trip_finance.book` | vorhanden; Erstattung TC1 |
| Reise → Vorbereitungsaufgabe im Haushalt | `TripHomeTask` (trip_id, household_id, template) | `trip_home.create` | vorhanden |
| Vorschlag Sparziel → Sparziel | `Connection` (Paar-Constraint) | `suggestions.accept` | vorhanden |
| Haushaltsaufgabe in der Reise → verschoben/übergeben | `Connection` `AFFECTS` | `suggestions.accept` | vorhanden |
| Flug mit Check-in → Reiseaufgabe | `TripCheckinTask` (booking_id) | Vorschlag TC3 | geplant |
| Packlisten-Punkt → Einkaufsposten | `TripShoppingItem` (packing_item_id) | Knopf TC5 | ja (20.12.2026) |

## 4. Änderung, Absage, Löschen

| Ereignis | Abgeleitete Einträge (B3) | Zieldatensätze (B4) | Verbindungen (B1) |
|---|---|---|---|
| Reise geändert (Zeitraum verschoben) | sofort neu berechnet | **unberührte** offene Haushaltsaufgaben wandern um dieselbe Spanne, nie vor heute (`trip_home.trip_changed`); von Hand geänderte bleiben. Buchungen in Finanzen bleiben (Betrag und Datum gehören Finanzen). Plan TC3: unberührte Check-in-Aufgabe folgt `checkin_opens_at` | bleiben |
| Buchung geändert (Check-in-Zeit, Preis) | sofort neu | TC3 wie oben; Preis ändert keine gebuchte Ausgabe, Reisen zeigt die Abweichung | bleiben |
| Reise abgesagt (`CANCELLED`) | alle Kalendereinträge der Reise verschwinden (`trip_problem`: „Die Reise ist abgesagt.“), die Verknüpfung zeigt den Grund | nichts wird gelöscht. Die Reise zeigt „Vorbereitung entfernen“ (archiviert nur offene Aufgaben). Seit TC7 (27.12.2026) steht das in der Folgenliste „Was hängt an dieser Reise?“ (`trip_cancel.py`) mit einem Knopf je Folge; sie ersetzt bei abgesagten Reisen die Karte „Zuhause vorbereiten“ | bleiben, bis die Person trennt |
| Buchung storniert | Termin verschwindet | Ausgabe und Buchung in Finanzen bleiben; eine Erstattung wird als eigene Ausgabe der Art Erstattung erfasst und nach TC1 als `REFUND` gebucht | bleiben |
| Reise gelöscht | weg | Zieldatensätze bleiben; nur Zuordnungen werden per Signal gelöscht (`signals.py`) | per Signal gelöscht; `AutoLinkEvent SOURCE_GONE` |
| Reiseausgabe gelöscht | – | Buchung in Finanzen bleibt, Zuordnung weg | Verbindung bleibt, solange die Reise existiert |
| Zieldatensatz im Zielbereich gelöscht | – | Zuordnung weg; neu anlegbar (Vorlage, Buchung) | per Signal gelöscht |
| Person trennt | Anzeige stoppt | Zuordnung weg; nur eine in diesem Schritt neu angelegte Buchung (`created_transaction`) wird beim Rückgängigmachen weich gelöscht | gelöscht |
| Konto gelöscht | – | eigene Zuordnungen per `CASCADE` | `prune_orphans`, `check_connections --fix` |

Grundsatz: **Kein stiller Datenverlust in einem anderen Bereich.** Was dort entstanden ist, entfernt nur die Person
selbst, entweder dort oder über einen ausdrücklichen Knopf mit Erklärung.

## 5. Transaktionsgrenzen

- **Vorschlag annehmen**:
  - Zieldatensatz, Zuordnung und `Connection` entstehen in einer `transaction.atomic` (`suggestions.accept`).
  - Der Vorschlag wird vorher neu berechnet (`_current`). Ein veralteter Schlüssel liefert 404/409.
- **E11 buchen**: äußere `atomic`, `select_for_update` auf vorhandene Zuordnung, innere `atomic` um das Anlegen der
  Zuordnung. `IntegrityError` → 409, die neu angelegte Buchung wird mit zurückgerollt.
- **Vorbereitung anlegen**: je Vorlage eigene `atomic`, `IntegrityError` → vorhandene zurückgeben (idempotent).
- **Signale** (`post_delete`) räumen nur Zuordnungen und Verbindungen auf, nie Zieldaten.
- Geplante Erweiterungen übernehmen dieses Muster unverändert.

## 6. Rechte im Datenfluss

1. Lesen der Quelle: `registry.KINDS[TRIP].visible(user)`. Schreiben über die Reise: `editable(user)`
   (Eigentümer, Bearbeiter).
2. Ziel prüft eigene Regeln:
   - Finanzen: nur eigene Buchungen;
   - Haushalt: eigener Haushalt, keine Kind-Konten;
   - Planner: eigene Aufgaben und Termine.
3. Eine `Connection` oder Zuordnung gibt nie Zugriff. Wer die Reise nicht mehr sieht, sieht auch die abgeleiteten
   Einträge nicht mehr; Zieldatensätze bleiben für ihre Eigentümer.
4. Schreibzugriffe sind gedrosselt (`connections/throttling.py`).
5. Protokolle enthalten keine Inhalte (keine Titel, Beträge, Orte).
