# Lumiknot Travel – Regeln für Erinnerungen und Benachrichtigungen

Stand 18.12.2026. **Verbindliche Regeln für die Stufen R1–R6**, Architektur und Plan in
[`TRAVEL_REMINDER_SYSTEM.md`](TRAVEL_REMINDER_SYSTEM.md). Ist etwas mit „heute“ markiert, gilt es schon im Code
(`backend/reisen/push_reminders.py`, seit R1 auch `backend/reisen/reminders.py` für die Glocke); alles andere ist
geplant.

## 1. Allgemeine Regeln

1. **Erkennen → erinnern, nie handeln.** Eine Erinnerung ändert keine Daten. Sie verweist auf die Stelle in der Reise.
2. **Nur bestätigte Angaben.** Fällig wird nur, was eingetragen ist: Zeitpunkt der Buchung, `checkin_opens_at`
   bzw. `checkin_closes_at` mit Quelle, Fälligkeit der Aufgabe, `valid_until` des Dokuments. Lumiknot rechnet **keine**
   Airline-Fristen aus („24 Stunden vorher“) und rät keine Hotelzeiten. Fehlt die Uhrzeit, gilt die tagesbezogene
   Regel der Art oder es gibt keine Erinnerung.
3. **Neu berechnet, nicht vorgeplant.** Jeder Lauf berechnet die Vorkommen aus den aktuellen Daten. Eine geänderte
   Zeit ist ein neues Vorkommen; die alte Erinnerung kommt nicht mehr, weil ihr Zeitpunkt nicht mehr vorkommt.
4. **Nie doppelt.** Je Person, Kanal und Schlüssel höchstens eine Zustellung, gesichert durch einen eindeutigen
   Datenbankschlüssel (Glocke: `Notification (user, key)`, Push: `PushDelivery (user, key)`). Der Schlüssel enthält
   Art, Quelle und Fälligkeit in Sekunden: `<art>:<quelle>:<unix-zeit>`.
5. **Lebenszyklus.** Nur Reisen mit Status geplant oder bestätigt (`lifecycle.REMINDER_STATUSES`). Absage,
   Abschluss, Entwurf ohne Termin, stornierte Buchung, erledigte Aufgabe, eingecheckter Flug: kein neues
   Vorkommen. Schon zugestellte Glocken-Einträge zu solchen Quellen blendet die Glocke beim Anzeigen aus, sie
   werden nicht gelöscht.
6. **Sichtbarkeit.** Nur wer die Quelle in Reisen sehen darf: Besitzer und Mitreisende mit Konto, „Nur ich“-Buchungen
   und private Dokumente nur die Person selbst. Wer die Reise verlässt, bekommt nichts mehr; vorhandene
   Glocken-Einträge zur Reise blendet die Glocke dann aus.
7. **Abschaltbar.** Jede Art lässt sich je Kanal (Glocke, Push) abschalten. Abgeschaltet heißt: kein Vorkommen für
   diese Person, auch nicht nachträglich, wenn sie später wieder einschaltet. Was beim Einschalten noch gilt,
   kommt beim nächsten Lauf. **Seit R4 (18.12.2026):** Einstellungen › Profil › „Reise-Erinnerungen“ hat je Art
   einen Haken für Glocke und einen für Push (Standard wie § 2). Abgeschaltet wird beim Zustellen geprüft; schon
   zugestellte Glocken-Zeilen bleiben stehen. Push für Check-in, Abfahrt und Abreise liegt weiter in den
   E8-Feldern (`push_checkin`, `push_departure`, `push_trip_start`), alles andere in
   `UserPreference.travel_reminders`. Push-Texte der neuen Arten nennen nur Art, Reisetitel und Ortszeit (§ 3);
   Dokumente nur „Ein Reisedokument läuft bald ab“.
8. **Nachvollziehbar.** Jede Glocken-Zeile zeigt, worauf sie sich bezieht und wann sie fällig war
   („fällig 17.07., 17:05 Ortszeit Verona“). Kommt eine Erinnerung nach einem Ausfall verspätet, steht dort
   „verspätet zugestellt“.
9. **Nachholen.** Ein Lauf stellt alles zu, was seit dem letzten Lauf fällig wurde und **noch gilt** (Gültigkeit je
   Art, § 2). Ältere oder nicht mehr gültige Vorkommen verfallen still und werden nur gezählt. Heute (R1): die
   Glocke schaut 24 Stunden zurück und prüft die Gültigkeit; seit R2 (18.12.2026) auch Push. Eine verspätet
   zugestellte Erinnerung nennt die Uhrzeit („Abflug um 09:00 Uhr“) statt einer Frist („in 3 Stunden“).
10. **Kanäle.** Die Glocke ist der Standard. Push ist zusätzlich und nur möglich mit eingerichteten VAPID-Schlüsseln,
    mindestens einem Gerät und eingeschaltetem Thema. Lumiknot verspricht keine Push-Zustellung und zeigt im Profil
    an, warum Push auf einem Gerät nicht geht (heute schon für iOS und fehlende Schlüssel).

## 2. Erinnerungsarten

Zeitzone = Zone, in der die tagesbezogene Uhrzeit gilt. Gültigkeit = bis wann die Erinnerung nach einem Ausfall
noch zugestellt wird. **Seit R3 (18.12.2026) gebaut:** alle Arten außer „Check-in schließt“ (`checkinclose`) und
„Eigene“ (`custom`, R5). Themen-Namen im Code: `STAY_IN`, `STAY_OUT`, `CAR_PICKUP`, `CAR_DROPOFF`, `EVENT`,
`EVENT_RESERVATION`, `PREP_TASK`, `DOCUMENT`. Abweichung: Der Zug bleibt bei 3 Stunden Vorlauf wie bisher, nur
Bus, Fähre und Transfer haben 1 Stunde.

| Art (Schlüssel) | Auslöser | Fällig | Zeitzone | Gültig bis | Empfänger | Standard Glocke / Push |
|---|---|---|---|---|---|---|
| **Abreise** (`tripstart`) | Reise mit Startdatum | Vortag 18:00 (seit R2) | Zone der Reise (`Trip.timezone`), sonst Zone des ersten Abflugs, sonst Server | Reisebeginn 00:00 | alle der Reise | an / an |
| **Vorbereitung** (`preptask`) | offene Reiseaufgabe mit `due_date` | mit Uhrzeit: zur Fälligkeit; ohne: 09:00 am Fälligkeitstag | Zone der Reise | Ende des Fälligkeitstags | zuständige Person; ohne Zuständigkeit alle mit Schreibrecht | an / aus |
| **Check-in** (`checkin`, heute) | Flug mit eingetragenem `checkin_opens_at`, nicht eingecheckt | zur Öffnung | Abflugort (`start_tz`) für die Anzeige | `checkin_closes_at`, sonst Abflug | alle der Reise; „Nur ich“ nur selbst | an / an |
| **Check-in schließt** (`checkinclose`) | `checkin_closes_at` eingetragen, nicht eingecheckt | 3 Stunden vor Schluss | Abflugort | `checkin_closes_at` | wie Check-in | an / an |
| **Hotel-Check-in** (`stayin`) | Unterkunft gebucht/bestätigt | mit Uhrzeit 3 Stunden vorher; ohne: Vortag 18:00 | Ort der Unterkunft (`start_tz`) | Beginn | wie Buchung | an / aus |
| **Hotel-Check-out** (`stayout`) | Unterkunft mit Enddatum | mit Uhrzeit 2 Stunden vorher; ohne: 08:00 am Abreisetag | Ort der Unterkunft (`end_tz`, sonst `start_tz`) | Ende | wie Buchung | an / aus |
| **Abfahrt** (`departure`, heute für Flug und Zug) | Flug, Zug, Bus, Fähre, Transfer mit Uhrzeit | 3 Stunden vorher (Flug), sonst 1 Stunde vorher (heute: Zug auch 3 Stunden) | Abfahrtsort | Abfahrt | wie Buchung | an / an |
| **Mietwagen** (`carpick`, `cardrop`) | Mietwagen mit Uhrzeit | 1 Stunde vor Abholung bzw. Rückgabe | Abhol- bzw. Rückgabeort | Zeitpunkt | wie Buchung | an / aus |
| **Aktivität** (`event`) | Programmpunkt mit Uhrzeit (`untimed` = nein) | 1 Stunde vorher; „Reservierung nötig“: zusätzlich Vortag 18:00 | Zone des Programmpunkts | Beginn | alle der Reise | an / aus |
| **Dokument** (`document`) | eigenes Dokument mit `valid_until`, verknüpft mit einer kommenden Reise | `remind_days_before` vor Ablauf, sonst 30 Tage vor Reisebeginn, wenn es vor Reiseende abläuft | Zone der Person (Server) 09:00 | Reiseende | nur Besitzer des Dokuments | an / aus |
| **Eigene** (`custom`, R5 ✓ 19.12.2026) | `TripReminder` | zum eingetragenen Zeitpunkt | eingetragene Zone (Standard: Zone der Reise, ohne sie die des Geräts) | 24 Stunden danach | nur Besitzer | an / an |

Vorlaufzeiten sind zuerst feste Standards (Entscheidung R-E1 in `TRAVEL_REMINDER_SYSTEM.md` § 7). Eigene
Erinnerungen und Dokumente haben ihren Zeitpunkt schon in den Daten.

**„Heute“ und E-Mail (R6, 20.12.2026):** Sie folgen bei Vorbereitungsaufgaben und eigenen Erinnerungen denselben
Empfänger-Regeln wie diese Tabelle (`reisen/due_rules.py`): Aufgaben ohne Zuständigkeit nur mit Schreibrecht, eigene
Erinnerungen nur bei der Besitzerin und ohne Notiz. Die Schalter aus R4 gelten nur für Glocke und Push; „Heute“ ist ein
Überblick und zeigt alles, was ansteht.

## 3. Datenschutz in Vorschauen

Push-Texte erscheinen auf dem Sperrbildschirm und in Benachrichtigungszentralen anderer Geräte. Darum:

| Darf in Push-Titel und -Text | Nie in Push-Titel und -Text |
|---|---|
| Art („Check-in ist offen“, „Abfahrt in 1 Stunde“), Strecke als Kürzel („DUS → VRN“), Ortszeit, Reisetitel | Buchungsnummer, Ticket- oder PNR-Hinweis, Sitzplatz, Gate, Adresse der Unterkunft, Hotelname, Dokumenttitel und -nummer, Namen anderer Mitreisender, Beträge, Notizen |

- **Dokumente** im Push nur als „Ein Reisedokument läuft bald ab“, Details erst in der App nach Anmeldung.
- **Eigene Erinnerungen** (R5) im Push nur als „Deine Reiseerinnerung“ mit Reisetitel und Ortszeit: Ihr Titel ist
  freier Text und kann Privates enthalten. Die Glocke zeigt den Titel, die Notiz nur die Reise selbst.
- **Glocke** zeigt mehr, weil sie nur angemeldet sichtbar ist: Titel der Quelle, Ortszeit, Ort. Notizen und
  Buchungsnummern zeigt sie trotzdem nicht; dafür öffnet sie die Quelle.
- Die Glocke speichert keinen Text, nur Verweis und Fälligkeit. Löscht jemand die Quelle, verschwindet der Inhalt.
- **Seit R1 (18.12.2026):** Der Check-in- und der Abfahrts-Push nennen keine Flugnummer mehr, nur die Strecke
  (Entscheidung R-E5). Die Glocke zeigt die Flugnummer.
- **Push-Payload:** nur Titel, Text, relative URL (`/reisen/meine-reisen?trip=…&tab=…`) und ein Tag zum
  Zusammenfassen; keine IDs fremder Personen.

## 4. Änderungen, Absagen, Abschluss

| Ereignis | Wirkung |
|---|---|
| Zeit einer Buchung, eines Programmpunkts oder einer Aufgabe geändert | neuer Schlüssel → neues Vorkommen zum neuen Zeitpunkt; die alte Glocken-Zeile blendet die Glocke aus (ihr Schlüssel passt nicht mehr zur Quelle), damit nie zwei Zeiten für dieselbe Sache dastehen (geändert mit R1 am 18.12.2026; vorher geplant: alte Zeile mit „jetzt 18:05“) |
| Zone geändert (z. B. Abflugort korrigiert) | wie Zeit geändert, weil sich der Zeitpunkt in UTC ändert |
| Buchung storniert | keine neuen Vorkommen; Glocke blendet offene Einträge dazu aus |
| Reise abgesagt oder abgeschlossen | keine neuen Vorkommen für die ganze Reise; Glocke blendet offene Einträge aus |
| Aufgabe erledigt, Flug eingecheckt | keine weiteren Vorkommen dieser Quelle |
| Person verlässt die Reise | keine Vorkommen mehr; Einträge ausgeblendet |
| Art abgeschaltet | ab dem nächsten Lauf nichts mehr in diesem Kanal; Vorhandenes bleibt lesbar |
| Quelle gelöscht | Glocken-Eintrag verschwindet beim Anzeigen; die Zeile wird beim Aufräumen entfernt (60 Tage) |

## 5. Tests (Pflicht je Stufe)

- **Zeitzonen und Sommerzeit:** Fälligkeit in Ortszeit (Lissabon, Tokio, New York), Vortag 18:00 über die
  Umstellung im März und Oktober, doppelte und fehlende Stunde.
- **Wiederholte Verarbeitung:** zwei Läufe hintereinander und zwei gleichzeitig ergeben je Person und Kanal eine
  Zustellung.
- **Geänderte Termine:** nach einer Verschiebung genau eine Erinnerung zum neuen Zeitpunkt, keine zum alten.
- **Stornierungen und Lebenszyklus:** stornierte Buchung, abgesagte und abgeschlossene Reise, eingecheckter Flug,
  erledigte Aufgabe: nichts.
- **Deaktivierte Erinnerungen:** Art in der Glocke aus, Push an, und umgekehrt; ohne Gerät nur die Glocke.
- **Nachholen:** Lauf nach 6 Stunden Pause stellt Gültiges zu, Verfallenes nicht, und zählt beides.
- **Rechte:** „Nur ich“-Buchung, privates Dokument, Person ohne Konto, Person, die die Reise verlassen hat.
- **Datenschutz:** Push-Payload ohne Buchungsnummer, Adresse, Sitz und Dokumentdetails.
