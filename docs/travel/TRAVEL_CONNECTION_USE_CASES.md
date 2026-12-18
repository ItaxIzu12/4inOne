# Travel-Verbindungen: Anwendungsfälle

Stand 18.12.2026. Bewertung des Bestands und Plan für jeden gewünschten Anwendungsfall. Bausteine B1–B5 und
Erweiterungen TC1–TC7: `docs/travel/TRAVEL_CONNECTION_ENGINE.md`. Es wurde kein Code geändert.

Legende:

- **vorhanden**: gebaut und getestet.
- **teilweise**: Grundlage da, aber eine Lücke.
- **fehlt**: nicht gebaut.

Jeder Fall folgt Erkennen → Erklären → Vorschlagen → Nutzer entscheidet.

## 1. Reisen ↔ Finanzen

| Fall | Stand | Heute | Lücke / Plan |
|---|---|---|---|
| Reisebudget | **vorhanden** | `AutoKind.TRIP_FINANCE`: Budget erscheint als Planwert in Finanzen, nur für die Person, der die Reise gehört, mit Hinweis bei Fremdwährung (`auto_links.trip_planned`). Vorschlag `TRIP_BUDGET` bei fehlendem Budget | – |
| Sparziel | **vorhanden** | Vorschlag `TRIP_SAVINGS_GOAL` legt ein Sparziel über `SavingsGoalSerializer` an und verknüpft es (`FUNDED_BY`). Bei Fremdwährung `TRIP_SAVINGS_GOAL_MANUAL`. Verknüpfungsvorschlag nach Wortgleichheit (`link_suggestions.rule_trip_goal`). Erinnerung `SAVINGS_REMINDER` | – |
| Flugkosten | **teilweise** | Preis an der Buchung (`TripBooking.cost_amount`). Reisen zeigt „Gebucht, noch nicht erfasst“ → „Als Ausgabe übernehmen“. Danach bucht E11 die Ausgabe in Finanzen | Kein Hinweis außerhalb des Budget-Tabs. Plan TC2: Vorschlag `TRIP_BOOKING_COST` in den Reise-Vorschlägen |
| Unterkunftskosten | **teilweise** | wie Flugkosten (dieselbe Buchungstabelle, Art Unterkunft) | TC2 |
| Ausgaben | **vorhanden** | E11 `trip_finance.book` / `unbook`: je Person und Ausgabe höchstens eine Buchung und umgekehrt. Neu anlegen oder mit vorhandener verknüpfen. Nur wer bezahlt hat. Verbindung `FUNDED_BY` | – |
| Erstattungen | **vorhanden** (TC1, 18.12.2026) | Karte „In deine Finanzen“ übernimmt eine erhaltene Erstattung als `REFUND`-Buchung, bezogen auf die gebuchte Ausgabe (Kategorie, Obergrenze). Verknüpfen nur mit gleicher Art. Vorher buchte ein direkter API-Aufruf sie als Ausgabe (O12) | – |

**Rechte:**

- Finanzen bleiben privat.
- Nur wer bezahlt hat, bucht. Bei alten Ausgaben ohne Zahler bucht die Person, der die Reise gehört.
- Mitreisende sehen keine Buchungen anderer.

## 2. Reisen ↔ Organisation (Planner)

| Fall | Stand | Heute | Lücke / Plan |
|---|---|---|---|
| Reisezeitraum im Kalender | **vorhanden** | `AutoKind.TRIP_CALENDAR`: Zeitraum als abgeleiteter Eintrag (`trip:{id}`), dazu letzter Tag zum kostenlosen Stornieren (Reise und Buchung) und Ablauf/Erinnerung von Reisedokumenten. Einzelne Einträge lassen sich im eigenen Kalender ausblenden (`HiddenDerivedItem`) | – |
| Urlaubstage | **fehlt** | Kein Begriff „Urlaubstag“ in Planner oder Reisen | TC4: abgeleitete Zahl der Werktage im Zeitraum. Feiertage nur nach Entscheidung E3 |
| Flugzeiten | **vorhanden** | `AutoKind.TRIP_ITINERARY` + `reisen/booking_moments.py`: Abflug/Ankunft, Check-in/Check-out am Tag des Ortes mit IANA-Zone | – |
| Aktivitäten als Termine | **vorhanden** | `TRIP_ITINERARY`: Programmpunkte mit Uhrzeit (`trip-event:{id}`). Verknüpfungsvorschlag Reise ↔ vorhandener Termin (`rule_trip_event`) | – |
| Check-in-Erinnerung als Aufgabe | **teilweise** | Abgeleiteter Kalendereintrag „Check-in öffnet: …“ bei Flügen mit `checkin_opens_at`. Eine Aufgabe dazu legt die Person heute von Hand an | TC3: Vorschlag `TRIP_CHECKIN_TASK` → `TripTask` in Reisen, die über „Heute“ und die Erinnerungs-E-Mail erscheint. Eine Aufgabe je Buchung |
| Vorbereitungsaufgaben | **teilweise** | Reiseaufgaben (`TripTask`) erscheinen in „Heute“ und in der Erinnerungs-E-Mail. Paar Reise ↔ Planner-Aufgabe (`TASK_FOR`) mit Vorschlag nach Wortgleichheit (`rule_trip_task`) | Kein Vorschlag für typische Vorbereitung. Möglicher Plan mit TC3: weitere feste Vorlagen (Pass prüfen, Versicherung). Erst nach TC3 entscheiden |

**Rechte:** Abgeleitete Einträge sieht nur, wer die Reise sehen darf und die automatische Verknüpfung selbst
eingeschaltet hat. Es gibt keine Kopie, also auch keinen Zugriff über den Kalender.

## 3. Reisen ↔ Haushalt (Home)

| Fall | Stand | Heute | Lücke / Plan |
|---|---|---|---|
| Einkaufsvorschlag für fehlende Reisesachen | **fehlt** | Vorschlag `TRIP_PACKING` öffnet nur die leere Packliste. Packlisten-Punkte kennen kein „muss gekauft werden“ | TC5: Merkmal `to_buy` am Packlisten-Punkt, Knopf „Auf Einkaufsliste“, Zuordnung `TripShoppingItem` |
| Zuhause vor der Abreise vorbereiten | **vorhanden** | `trip_home.py`: fünf feste Vorlagen (Müll, Lebensmittel, Wäsche, Pflanzen, Fenster). Fälligkeit relativ zur Abreise. Nie doppelt (`TripHomeTask`). Wandert mit, wenn sich die Reise verschiebt | TC6: zusätzlich ein Vorschlag sieben Tage vor Abreise, solange nichts angelegt ist |
| Abwesenheiten | **vorhanden** | `AutoKind.TRIP_ABSENCE`: Der Haushalt sieht Name und Zeitraum, sonst nichts (`household_absences`) | – |
| Reisebezogene Haushaltsaufgaben | **vorhanden** | Vorschlag `TRIP_HOUSEHOLD_TASK`: Eine Aufgabe fällt in die Reise → verschieben auf den Tag nach der Rückkehr, an ein anderes Haushaltsmitglied übergeben oder nur merken (`AFFECTS`). Verknüpfungsvorschlag `rule_trip_household_task` | – |
| Bestehende Routinen | **vorhanden** | Dieselbe Regel prüft wiederkehrende Aufgaben (`occurs_between`, Text „ist alle … dran“). Pausierte Routinen werden ausgelassen | Kein Vorschlag „Routine während der Reise pausieren“. Bewusst offen: Verschieben und Übergeben decken den Fall ab |

**Rechte:**

- Haushaltsdaten gehören dem Haushalt.
- Kind-Konten legen keine Vorbereitung an.
- Fremder Haushalt → 404.
- Eine abgesagte oder gelöschte Reise löscht nie Haushaltsdaten.

## 4. Zusammenfassung

| | vorhanden | teilweise | fehlt |
|---|---|---|---|
| Finanzen (6) | 4 | 2 | 0 |
| Organisation (6) | 3 | 2 | 1 (Urlaubstage) |
| Haushalt (5) | 4 | 0 | 1 (Einkauf) |

Empfohlene Reihenfolge (Begründung in `TRAVEL_CONNECTION_ENGINE.md` § 7):

1. ~~TC1~~ gebaut 18.12.2026;
2. TC2;
3. TC3;
4. TC6;
5. TC7;
6. TC5;
7. TC4.
