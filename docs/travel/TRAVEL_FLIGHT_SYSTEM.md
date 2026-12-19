# Lumiknot Travel — Flight Management (System)

Stand 05.12.2026 · verbindlich für Flüge in Reisen (`/reisen/fluege`, Reiter Buchungen, Übersicht). Zeitregeln:
`TRAVEL_FLIGHT_TIMEZONE_RULES.md`. Oberfläche: `TRAVEL_FLIGHT_UX.md`. Produkt: `docs/reisen/REISEN_PRODUCT_SPECIFICATION.md`
§ 4.4. API: `TRAVEL_API_REFERENCE.md` § 3.2/3.3. Datenmodell: `TRAVEL_DATA_MODEL.md`.

---

## 1. Grundsätze

1. **Nur was die Person angibt.** Flüge werden von Hand erfasst (oder aus einer Bordkarte vorgeschlagen und bestätigt).
   Fehlende Angaben bleiben leer und erscheinen nicht – kein „Gate folgt“, keine geschätzte Ankunft, keine
   airlineabhängigen Check-in-Fristen, keine Entfernung.
2. **Kein Live-Status.** Verspätungen, Gate-Änderungen oder Annullierungen gibt es erst mit einer zuverlässigen,
   ausdrücklich aktivierten Datenquelle (neue Außenverbindung → Freigabe nach `AGENTS.md` § 1). Bis dahin trägt jede
   Flugkarte „Selbst eingetragen · kein Live-Status“.
3. **Ein Flug = ein Segment = eine Buchung** (`TripBooking` mit `kind=FLIGHT`, Entscheidung A2). Verbindungen mit
   Umstieg werden **abgeleitet**, nicht gespeichert (§ 3).
4. **Eine Quelle:** Der Flug erscheint in Flugliste, Ablauf, Kalender, „Heute“, Erinnerungen und Archiv aus derselben
   Buchung.

## 2. Was gespeichert wird

| Angabe | Feld | Regeln |
|---|---|---|
| Abflug-/Zielflughafen | `from_place`, `to_place` | Pflicht; drei Zeichen werden als IATA-Code großgeschrieben |
| Abflug (Ortszeit) | `start_date`, `start_time`, `start_tz`, `start_fold` | Uhrzeit Pflicht; Zone aus der lokalen Flughafenliste, wenn keine gewählt (Vorschlag) |
| Ankunft (Ortszeit) | `end_date`, `end_time`, `end_tz`, `end_fold` | optional; liegt die Ankunft vor dem Abflug → `400` |
| Zeitpunkte | `starts_at`, `ends_at` | berechnet (UTC), nie vom Client |
| Dauer | `duration_minutes` | nur lesen; `ends_at − starts_at`, nur wenn beide Uhrzeiten bekannt |
| Fluggesellschaft, Flugnummer | `airline`, `flight_number` | Freitext; „LH 0716“ und „LH716“ gelten als gleich (Dubletten, Bordkarten) |
| Abschnitt | `flight_leg` | `OUTBOUND` Hinflug · `RETURN` Rückflug · leer; nur bei Flügen, sonst geleert |
| Terminal, Gate, Sitz, Klasse | `terminal`, `gate`, `seat`, `cabin` | optional |
| Gepäck | `baggage` | Freitext bis 80 Zeichen („1 × 23 kg, Handgepäck 8 kg“) |
| Buchungsreferenz | `reference` (schreiben) | verschlüsselt, gekürzt gezeigt, ganz nur für die eintragende Person |
| Buchungsstatus | `status` | Geplant (noch nicht gebucht) · Gebucht · Bestätigt · Storniert |
| Check-in-Frist | `checkin_opens_local`, `checkin_closes_local` | Ortszeit des Abflugs; schließt nicht vor dem Öffnen und spätestens beim Abflug |
| Quelle der Frist | `checkin_source` | `AIRLINE` (laut Bestätigung/App/Webseite) · `OWN` (eigene Erinnerung) · leer ohne Frist; mit Frist und ohne Angabe `OWN` – nie „laut Airline“ geraten |
| Eingecheckt | `checked_in` (schreiben) → `checked_in_at` | den Zeitpunkt setzt der Server; erneutes `true` behält ihn, `false` löscht ihn |
| Sichtbarkeit | `visibility` | Standard bei Flügen „Nur ich“ |

**Gespeichert, geplant, bestätigt:** Jede Flugkarte zeigt den Buchungsstatus (Geplant/Gebucht/Bestätigt/Storniert)
und dass die Angaben selbst eingetragen sind. „Bestätigt“ heißt: Die Person hat eine Bestätigung der Airline – Lumiknot
prüft das nicht.

## 3. Segmente und Verbindungen

`shared/flight-logic.ts › flightJourneys` ordnet Flüge zeitlich und verbindet zwei aufeinanderfolgende Segmente zu
einer Verbindung, wenn **alle** Bedingungen gelten:

- gleiche Reise, beide nicht storniert;
- Zielflughafen des ersten = Abflughafen des zweiten (IATA, Groß/klein egal);
- Ankunftszeit des ersten und Abflugzeit des zweiten bekannt;
- Umstieg zwischen 0 Minuten und 24 Stunden (Anzeige-Regel, keine Airline-Regel – keine Mindestumsteigezeit);
- kein Wechsel zwischen Hin- und Rückflug (wenn beide angegeben).

Die Verbindung heißt „Rückflug · VRN → DUS · 1 Umstieg“ (nur bekannte Teile); zwischen den Karten steht „Umstieg in
MUC · 1 Std. 10 Min.“. Der Abschnitt einer Verbindung kommt aus dem ersten Segment mit Angabe.

## 4. Check-in

Zustände (`checkinInfo`): **keine Frist** („Keine Check-in-Frist hinterlegt – steht in der Buchungsbestätigung oder bei
der Airline“), **öffnet** (Ortszeit + Zone, ggf. „schließt …“), **geöffnet** („bis …“), **geschlossen** (Frist vorbei
oder Flug gestartet), **eingecheckt** (mit Zeitpunkt der Markierung). Die Quelle steht dabei („laut Airline“ /
„eigene Erinnerung“). „Als eingecheckt markieren“ geht bis zum Abflug, auch ohne Frist; Online-Check-in selbst findet
nicht in Lumiknot statt.

Erinnerung „Online-Check-in ist offen“ (`push_reminders.py`) nur für Flüge mit eingetragener Öffnung, die noch nicht
als eingecheckt markiert sind. „Eingecheckt“ gilt für die Buchung (alle, die sie bearbeiten dürfen).

## 5. Bordkarten nur zum richtigen Flug

`reisen/boarding_match.py` (beim Lesen, keine gespeicherte Verknüpfung):

1. gleiche Reise, nicht stornierter Flug, Flugtag = `start_date` (wenn die Bordkarte einen Tag hat);
2. haben **beide** eine Flugnummer, entscheidet nur sie – verschiedene Nummern passen nie, auch nicht über die Strecke;
3. sonst die Strecke (IATA von/nach);
4. passt ein Flug über die Nummer, zählen nur solche Treffer;
5. bleibt **genau ein** Flug, wird zugeordnet; bei mehreren keiner (`ambiguous: true` beim Hinzufügen, kein Vorschlag
   für einen weiteren Flug). Die Oberfläche bittet dann, am richtigen Flug die Flugnummer einzutragen.

`flights/` ordnet gegen alle sichtbaren Flüge der Reise zu, nicht nur gegen die angezeigte Liste.

Seit dem Original-Import (`TRAVEL_BOARDING_PASS_IMPORT.md` § 5) bestätigt die Person die Zuordnung selbst: Für solche
Bordkarten (`confirmed_at`) gilt nur der gespeicherte Flug (`booking`, auch „keiner“), nie die automatische Regel oben;
ersetzte Versionen hängen an keinem Flug (`boarding_match.assigned_booking`).

## 6. Dubletten

`GET bookings/duplicates/` (§ 3.4 der API-Referenz) vergleicht Flugnummern normalisiert (`flight_no`: Leerzeichen,
Groß/klein und führende Nullen egal). Der Dialog fragt „Buchung schon vorhanden?“ – „Trotzdem speichern“ legt an
(Hin- und Rückflug am selben Tag sind erlaubt).

## 7. Rechte und Reisezuordnung

Flüge gehören immer zu genau einer Reise. Anlegen und Ändern nur mit Schreibrecht (`OWNER`/`EDITOR`,
`TripScopedSerializer.validate_trip`); `VIEWER` und Fremde nicht. Eine Buchung lässt sich nicht in eine fremde Reise
verschieben. „Nur ich“-Flüge sehen Mitreisende nirgends (Liste, Kalender, „Heute“, Erinnerungen, Export).

## 8. Flugarchiv

`flights/?archive=1`: Flüge nach dem Ankunftstag, neueste zuerst, nach Jahr gruppiert. Kennzahlen: Anzahl Flüge,
Flugzeit (Summe nur aus Flügen mit beiden Uhrzeiten, mit Hinweis „x von y“), verschiedene Flughäfen – ohne Stornierte.
Keine Entfernungen oder CO₂-Werte (keine Koordinaten, keine Schätzung).

## 9. Tests

Backend `reisen/test_flight_system.py` (Zeitumstellung, Datumswechsel, Dauer, Abschnitt/Gepäck, Check-in-Quelle und
„Eingecheckt“, Erinnerung, Dubletten, Bordkarten-Zuordnung, Rechte) und `test_flights.py`, `test_boarding.py`,
`test_bookings.py`; Unit `shared/flight-logic.spec.ts`; E2E `e2e/reisen-fluege.spec.ts`, `e2e/reisen.spec.ts`.
