# Lumiknot Travel — Flugzeiten und Zeitzonen

Stand 05.12.2026 · verbindlich für Buchungen (Flüge zuerst, gilt für alle Arten mit Uhrzeit). Umsetzung: Backend
`reisen/timezones.py` + `TripBookingSerializer`, Frontend `shared/trip-time.ts` (`localCandidates`, `localTimeKind`,
`zonedToIso`). System: `TRAVEL_FLIGHT_SYSTEM.md`.

---

## 1. Was gespeichert wird

Jede Seite eines Flugs hat **Ortszeit** (Datum, Uhrzeit), **IANA-Zone** (`Europe/Berlin`, nie ein Kürzel wie „MEZ“)
und – nur bei doppelter Ortszeit – die Wahl `*_fold`. Daraus berechnet der Server den **eindeutigen Zeitpunkt** in UTC
(`starts_at`, `ends_at`). Die Ortszeit bleibt die führende Angabe: Sie wird nie aus dem Zeitpunkt zurückgerechnet und
nie still umgerechnet.

## 2. Zonen

- Abflug in der Zone des Abflughafens, Ankunft in der des Zielflughafens. Ohne eigene Wahl schlägt die lokale
  Flughafenliste (`airportsdata`, ohne Abruf) die Zone vor; die Oberfläche zeigt „Zeitzone … übernommen – bitte prüfen“.
- Ohne Zone gilt die Zone der Reise, sonst die des Servers (ältere Einträge unverändert).
- Kürzel in der Anzeige („MESZ“, „JST“, „GMT+9“) kommen aus `Intl` für den jeweiligen Zeitpunkt – im Sommer „MESZ“,
  im Winter „MEZ“.

## 3. Zeitumstellung

| Fall | Beispiel | Regel |
|---|---|---|
| Ortszeit gibt es nicht (Uhr springt vor) | 28.03.2027 02:30 `Europe/Berlin` | `400` am Uhrzeitfeld: „Diese Ortszeit gibt es nicht …“; das Formular zeigt es schon vor dem Speichern |
| Ortszeit gibt es zweimal (Uhr springt zurück) | 31.10.2027 02:30 `Europe/Berlin` | Pflichtwahl „Das erste Mal (UTC+02:00, noch Sommerzeit)“ / „Das zweite Mal (UTC+01:00, schon Winterzeit)“; ohne Wahl `400` mit `start_fold: ["required"]` |
| Bearbeiten ohne Zeitänderung | Sitz nachtragen | die gespeicherte Wahl bleibt |
| Zeit geändert, jetzt eindeutig | 06:00 statt 02:30 | Wahl wird zurückgesetzt |

Erkennung: `timezones.classify` (Python, `fold=0/1` und Rückrechnung) bzw. `localCandidates` (Browser, `Intl`) – beide
liefern null, einen oder zwei mögliche Zeitpunkte. Check-in-Fristen in einer Lücke werden ebenso abgelehnt; bei
doppelter Frist gilt das erste Vorkommen (die Frist ist eine Erinnerung, kein Abflug).

## 4. Datumswechsel und Dauer

- Ankunft an einem anderen Kalendertag (Ortszeit) erscheint als „+1 Tag“ bzw. „−1 Tag“ (Datumsgrenze), berechnet aus
  den Ortsdaten (`dayShift`).
- Die **Dauer** ist immer `ends_at − starts_at` und damit unabhängig von Zonen und Sommerzeit: FRA 13:25 MESZ → HND
  08:50 JST (+1) = 12 Std. 25 Min.; JFK 22:00 EDT → FRA 11:00 MEZ in der Nacht der Zeitumstellung = 8 Std.
- **Ankunft am Kalendertag davor** (27.12.2026): Nur bei Flügen und nur mit beiden Uhrzeiten erlaubt; es zählt der
  Zeitpunkt (AKL 10.07. 08:00 → HNL 09.07. 18:45 = 8 Std. 45 Min.). Ohne Uhrzeiten: „Ankunft vor dem Abflugtag geht nur
  über die Datumsgrenze – bitte beide Uhrzeiten angeben.“ Für alle anderen Buchungsarten bleibt das Ende am oder nach
  dem Beginn. Datenbankregel `trip_booking_end_after_start` (Migration `0034`) prüft dasselbe.
- Ohne Ankunftszeit keine Dauer („Ankunft offen“).
- Liegt die Ankunft als Zeitpunkt vor dem Abflug, wird gespeichert nichts: „Die Ankunft liegt vor dem Abflug – bitte
  Datum, Uhrzeit und Zeitzone prüfen.“ Westwärts kann die Ankunft nach Ortsuhr früher sein (FRA 10:30 → JFK 13:05) –
  das ist gültig.

## 5. Tests

Backend `test_flight_system.py` (`test_classify_*`, `test_long_haul_*`, `test_westbound_*`, `test_overnight_*`,
`test_nonexistent_*`, `test_double_local_time_*`); Unit `flight-logic.spec.ts` („Ortszeit an Tagen der
Zeitumstellung“); E2E `reisen-fluege.spec.ts` (Formular),
`reisen-fehler.spec.ts` (Datumsgrenze); Backend `test_qa_travel.py` (Datumsgrenze, Jahreswechsel, halbe Stunden).
