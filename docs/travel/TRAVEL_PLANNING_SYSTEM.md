# Lumiknot Travel — Planung und gemeinsamer Reiseablauf

Stand 05.12.2026 · verbindlich. Wie Aktivitäten geplant werden und wie Flüge, Unterkünfte, Transport und Aktivitäten
zu **einem** chronologischen Ablauf werden. Unterkünfte: `TRAVEL_ACCOMMODATION_SYSTEM.md`. Transport:
`TRAVEL_TRANSPORT_SYSTEM.md`. API: `TRAVEL_API_REFERENCE.md` § 3. Datenmodell: `TRAVEL_DATA_MODEL.md`.

---

## 1. Zwei Quellen, ein Ablauf

| Quelle | Modell | Wofür |
|---|---|---|
| Programmpunkt | `TripEvent` | eigene Pläne: Führung, Restaurant, Museum, Treffpunkt – auch ohne Buchung |
| Buchung | `TripBooking` | Gebuchtes mit Status und Buchungsnummer: Unterkunft, Flug, Zug, Bus, Fähre, Mietwagen, Transfer, Aktivität |

Der Reiter **Ablauf** (`itinerary/trip-itinerary.*`, Logik `shared/travel-logic.ts › itinerary`) mischt beide:
Programmpunkte direkt, Buchungen als **abgeleitete Momente** (`bookingMoments`, Backend `reisen/booking_moments.py`):

- Unterkunft → Check-in und Check-out,
- Mietwagen → Abholung und Rückgabe,
- Fahrten und Aktivitäts-Buchungen → ein Eintrag mit Spanne und Dauer.

Momente werden **nie gespeichert**; Quelle bleibt die Buchung. Darum gibt es keine doppelten Einträge: Wer eine
Buchung ändert, ändert Ablauf, Kalender („Tagesablauf im Kalender“, `connections/auto_links.py`) und „Heute“ zugleich.
Stornierte Buchungen erscheinen nicht. Doppelte Buchungen meldet der Buchungsdialog vor dem Speichern
(`bookings/duplicates/`).

## 2. Tagesübersicht

- Jeder Reisetag ist ein Abschnitt („Fr., 18. Dez. · Tag 2“), auch ohne Einträge („Noch nichts geplant“ +
  Hinzufügen). Was davor oder danach liegt, steht gesammelt „Vor der Reise“ bzw. „Nach der Reise“.
- Im Tag stehen **zuerst die Punkte ohne Uhrzeit** in ihrer eigenen Reihenfolge, dann alles mit Uhrzeit nach dem
  Zeitpunkt.
- Zeiten sind Ortszeit (Zone des Eintrags, sonst der Reise); weicht sie von der Gerätezeit ab, steht das Kürzel dabei.

## 3. Aktivitäten (Programmpunkte)

| Feld | Bedeutung |
|---|---|
| Titel, Art | Unterwegs, Unterkunft, Programm, Essen, Sonstiges |
| Tag | Pflicht |
| Ohne feste Uhrzeit (`untimed`) | nur der Tag zählt; intern 12:00 Ortszeit zum Sortieren, **nie ein Ende** (DB-Regel) |
| Beginn, Ende | Ortszeit; Ende vor Beginn = über Mitternacht (nächster Tag). **Dauer** steht als Hinweis im Dialog und im Ablauf |
| Ort, Adresse | frei, ohne Kartenanbieter |
| Reservierung | keine Angabe · „Reservierung nötig“ · „Reserviert“ |
| Kosten | optional, ≥ 0, mit Währung (DB-Regeln wie bei Buchungen); keine automatische Ausgabe |
| Notiz | bis 500 Zeichen, für alle Mitreisenden (die private Notiz ist „Meine Notiz“, `TRAVEL_TRIP_DETAIL.md`) |
| Reihenfolge (`position`) | nur für Punkte ohne Uhrzeit, je Tag |

**Umplanen:** Tag oder Uhrzeit im Dialog ändern; „Ohne feste Uhrzeit“ an/aus; Punkte ohne Uhrzeit mit
„nach oben/unten“ (44-px-Knöpfe) neu ordnen – es werden nur geänderte Positionen gespeichert (`PATCH position`), bei
einem Fehler springt die Anzeige zurück. Rechte wie jeder Reiseinhalt: Ersteller, Besitzer und Bearbeiter; „Ansehen“
sieht keine Knöpfe und bekommt `403`.

## 4. Überschneidungen

`shared/planning-logic.ts › overlaps` – **nur ein Hinweis**, nie eine Sperre (zwei Personen, zwei Pläne, ein
Restaurant am Bahnhof sind legitim):

- verglichen werden Programmpunkte mit Uhrzeit, Fahrten und Aktivitäts-Buchungen mit Uhrzeit – über Tage hinweg
  (Nachtzug);
- nicht verglichen werden Check-in/-out und Mietwagen-Übergaben (sie fallen legitim in andere Zeiträume) und Punkte
  ohne Uhrzeit;
- angrenzend (Ende 12:00, Beginn 12:00) ist keine Überschneidung; zwei Zeitpunkte zur selben Minute auch nicht;
- Anzeige unter dem Eintrag: „Überschneidet sich mit ICE nach Berlin“ (Info-Symbol in Bernstein, Text in
  `--text-primary`).

## 5. Widersprüchliche Zeitangaben

- Programmpunkt: Ende vor Beginn → `400 {"ends_at"}` (Backend) bzw. über Mitternacht (Dialog).
- Buchung: Ende vor Beginn über Zeitzonen hinweg (Ankunft 10:30 Paris vor Abfahrt 10:00 London) → `400 {"end_time"}`;
  Enddatum vor Startdatum → `400 {"end_date"}`. Der Dialog meldet „Der Check-out liegt vor dem Check-in“ schon vorher.
- Ohne Uhrzeit mit Ende ist durch eine Datenbankregel ausgeschlossen.

## 6. Bewusst nicht

Keine Kartenanbieter, keine Hotel- oder Preisabfragen, keine Buchungsdienste, keine automatische Routenberechnung;
kein Ziehen-und-Ablegen (Knöpfe sind bedienbar mit Tastatur und Screenreader). Kosten von Aktivitäten werden nicht
automatisch zu Ausgaben.

## 7. Tests

Backend `reisen/test_planning.py`; Unit `shared/planning-logic.spec.ts` (Nächte, Dauer über Zeitzonen,
Überschneidungen, Reihenfolge, gemeinsamer Ablauf ohne Dubletten); E2E `e2e/reisen-planung.spec.ts`; Full-Stack
`e2e-fullstack/planung.spec.ts`.
