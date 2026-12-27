# Lumiknot Travel – Erinnerungssystem

Stand 20.12.2026. **R1–R6 umgesetzt** (Stufen in § 5); Analyse und Plan vom 18.12.2026. Der Nutzer hat am 18.12.2026 entschieden: erst Analyse und
Doku, dann Schritte einzeln freigeben; In-App-Erinnerungen erscheinen **in der Glocke**. Die Regeln je
Erinnerungsart stehen in [`TRAVEL_NOTIFICATION_RULES.md`](TRAVEL_NOTIFICATION_RULES.md).

Leitlinie: das bestehende System erweitern, kein zweites daneben bauen. Keine neue Infrastruktur (kein Celery, kein
Redis, kein eigener Scheduler-Dienst). Es bleibt bei den vorhandenen systemd-Timern, die unter Docker
`run-task.sh` aufrufen.

## 1. Bestand

| Baustein | Wo | Was er heute tut |
|---|---|---|
| Takt | `deploy/systemd/4inone-push.timer`, `deploy/docker/systemd/4inone-docker-push.timer` (`OnCalendar=*:0/5`, `Persistent=true`) → `manage.py send_push_notifications` | alle 5 Minuten ein Lauf; Reisen, Kalender und Haushalt im selben Befehl |
| Reise-Push | `backend/reisen/push_reminders.py` | drei Themen: **CHECKIN** („Online-Check-in ist offen“, nur mit eingetragenem `checkin_opens_at`), **DEPARTURE** (Flug/Zug 3 Stunden vorher, nur mit Uhrzeit), **TRIP_START** (Vortag 18:00 in der Zeitzone des Servers) |
| Nie doppelt | `core.PushDelivery` (eindeutig je Person und Schlüssel, z. B. `checkin:<Buchung>:<Zeitpunkt>`) | gleichzeitige oder wiederholte Läufe schicken nichts zweimal; ein geänderter Zeitpunkt ergibt einen neuen Schlüssel, also eine neue Erinnerung |
| Abschaltbar | `core.UserPreference.push_checkin/push_departure/push_trip_start` (dazu `push_calendar`, `push_tasks`, `push_household`) | je Thema aus; ohne Datensatz gilt „an“ |
| Zustellung | `core/webpush.py`, `core/push_delivery.py`, `core.PushSubscription` | Web-Push nur mit VAPID-Schlüsseln und mindestens einem Gerät; ohne Schlüssel passiert nichts |
| Empfänger | `push_reminders._recipients` | Besitzer und Mitreisende mit Konto; „Nur ich“-Buchung nur die Person selbst |
| Lebenszyklus | `reisen/lifecycle.REMINDER_STATUSES` (= geplant, bestätigt) | abgesagte und abgeschlossene Reisen, stornierte Buchungen und Entwürfe lösen nichts aus |
| E-Mail | `connections/reminders.py`, `send_reminder_emails` (täglich 07:00) | freiwillige Zusammenfassung (täglich/wöchentlich) mit fälligen Reiseaufgaben; merkt sich den Versandtag |
| „Heute“ | `connections/today.py` + `reisen/booking_moments.py` | zeigt Abflug, „Check-in öffnet“, Hotel-Check-in/-out, Mietwagen, Programmpunkte und fällige Reiseaufgaben |
| Kalender | `connections/auto_links.py` (`TRIP_CALENDAR`) | Ablauf von Reisedokumenten und „Erneuern“ (`TravelDocument.remind_days_before`) als abgeleitete Kalendereinträge |
| Glocke | `core.Notification`, `core/notifications.py`, `/api/v1/notifications/`, `layout/notification-bell` | nur Einladungen und Kontaktanfragen; die Zeile speichert keine Inhalte, nur einen Verweis, gezeigt wird der aktuelle Stand der Quelle |
| Vorbild | `organisation/reminder_push.py`, `organisation.Reminder` | Planner: Erinnerung je Termin/Aufgabe mit `minutes_before`, ganztägig 09:00 Ortszeit, Serien je Vorkommen |

## 2. Lücken gegenüber dem Auftrag

| Anforderung | Stand | Lücke |
|---|---|---|
| Bevorstehende Abreise | Push TRIP_START, Vortag 18:00 | 18:00 gilt in der Zone des **Servers**, nicht in der Zone der Person; keine In-App-Erinnerung |
| Offene Reisevorbereitungsaufgaben | nur E-Mail-Zusammenfassung und „Heute“ | kein Push, keine Glocke |
| Check-in-Fristen | Push CHECKIN | gut so: nur bestätigte, eingetragene Fristen; „schließt bald“ fehlt |
| Hotel-Check-in/-out | nur „Heute“ | keine Erinnerung |
| Anstehende Aktivitäten | nur „Heute“ | keine Erinnerung |
| Transportabschnitte | Push DEPARTURE nur Flug und Zug | Bus, Fähre, Transfer und Mietwagen (Abholen/Rückgabe) fehlen |
| Dokumentengültigkeit | Kalendereintrag „Läuft ab“/„Erneuern“ | keine Erinnerung; kein Abgleich „läuft vor Reiseende ab“ |
| Individuelle Reiseerinnerungen | – | fehlt ganz |
| Konfigurierbar/abschaltbar | drei Push-Themen | die neuen Arten und der In-App-Kanal fehlen |
| Verpasste Erinnerungen | festes Fenster von 30 Minuten | was der Server länger verpasst, geht verloren; `Persistent=true` holt nur **einen** Lauf nach |
| Nachvollziehbare Fälligkeit | Zeitpunkt steckt nur im Schlüssel | nirgends sichtbar, wann und warum eine Erinnerung fällig war |
| Datenschutz in Vorschauen | Push nennt Flugnummer, Strecke, Uhrzeit, Reisetitel | Regel fehlt, was auf dem Sperrbildschirm stehen darf (Abschnitt 3 der Regeln) |

## 3. Zielbild

```
Reisedaten (Reise, Buchung, Programmpunkt, Aufgabe, Dokument, eigene Erinnerung)
        │  bei jedem Lauf neu berechnet, nie als Kopie gespeichert
        ▼
reisen/reminders.py  ── occurrences(now, since) → Erinnerungs-Vorkommen
        │                Art · Schlüssel · fällig_um · gültig_bis · Reise · Empfänger-Regel · Ziel-URL
        ▼
Zustellung je Person (Einstellungen je Art und Kanal)
        ├── Glocke (In-App, Standard)  core.Notification: Verweis + Schlüssel + Fälligkeit, Text aus der Quelle
        └── Push (optional)            core.PushDelivery + webpush, nur wenn Gerät und Schlüssel vorhanden
```

- **Eine Berechnung für alle Kanäle.** `reisen/push_reminders.py` wird zu `reisen/reminders.py`. Die Funktion
  `occurrences()` liefert die fälligen Vorkommen. Glocke und Push nutzen dieselbe Liste, damit beide
  dieselbe Fälligkeit zeigen.
- **Nichts wird vorausgeplant.** Gespeichert wird nur, was zugestellt ist. Ändert sich eine Buchung, zählt beim
  nächsten Lauf der neue Zeitpunkt. Ein Neuplanen bei Änderungen entfällt, und veraltete Pläne kann es nicht geben.
- **Die Glocke bleibt ein Verweis.** Die Zeile speichert Art, Schlüssel, Fälligkeit und die IDs von Reise und Quelle,
  aber keinen Text. Die Glocke baut den Text beim Anzeigen aus der Quelle und blendet die Zeile aus, wenn
  die Quelle weg, storniert oder für die Person nicht mehr sichtbar ist (wie heute bei Einladungen).
- **Push hängt sich nur an.** Ohne Gerät, ohne VAPID-Schlüssel, mit iOS ohne Home-Bildschirm-App oder bei
  ausgeschaltetem Thema kommt nur die Glocke. Eine Zustellung per Push wird nirgends versprochen.
- **Nachholen:** Statt eines festen 30-Minuten-Fensters hat jede Art eine **Gültigkeit** („bis wann ist die
  Erinnerung noch sinnvoll?“). Ein Lauf nach einem Ausfall stellt alles zu, was seitdem fällig wurde und noch gilt.
  Was nicht mehr gilt, verfällt still. Ein Check-in, dessen Abflug vorbei ist, kommt also nicht mehr; ein
  Hotel-Check-in von morgen dagegen schon. Die Regeln je Art stehen in `TRAVEL_NOTIFICATION_RULES.md` § 2.
- **Zeitzonen:** Zeitpunkte sind in UTC gespeichert. Fällig wird anhand der **Ortszeit des Ereignisses** (Abflugort,
  Hotel, Programmpunkt), also mit `start_tz` bzw. `timezone` an Buchung und Programmpunkt. Tagesbezogene
  Erinnerungen („Vortag 18:00“, „09:00 am Fälligkeitstag“) gelten in der Zone der Reise bzw. des Abreiseorts statt
  in der des Servers. Die Sommerzeit übernimmt `zoneinfo`. Für die doppelte und die fehlende Stunde gilt dieselbe
  Regel wie in `TRAVEL_FLIGHT_TIMEZONE_RULES.md`.

## 4. Datenmodell (additiv; R1 gebaut 18.12.2026)

| Änderung | App | Zweck |
|---|---|---|
| **gebaut (R1):** `Notification.Kind.REMINDER` (bereichsneutral statt `TRAVEL_REMINDER`); neue Felder `key` (≤ 120), `area` (`reisen`), `topic`, `due_at`, `ref_id` (Reise), `source_id` (Buchung bzw. Reise); eindeutig `(user, key)` für `key ≠ ''` (`one_notification_per_reminder_key`, Migration `core.0030`) | `core` | Glocke: Verweis und Fälligkeit, kein Text; „nie doppelt“ über die Datenbank. Den Text liefert der Bereich über den Anmeldepunkt `reminder_notices` (`core/registry.py`), `core` importiert Reisen nicht |
| Einstellungen je Art und Kanal: `travel_reminders` (JSON, z. B. `{"stayin": {"push": true}}`; seit R4 gebaut) | `core.UserPreference` | konfigurierbar und abschaltbar; ohne Eintrag gilt der Standard aus den Regeln § 2 (Entscheidung R-E2) |
| `TripReminder` (Reise, Besitzer, Titel ≤ 120, Datum + Uhrzeit in `timezone`, `remind_at` in UTC, Notiz ≤ 240; gebaut R5 ohne Status-Feld: nach dem Zeitpunkt gilt sie als vorbei) | `reisen` | eigene Reiseerinnerungen, nur für die Person selbst |
| `PushDelivery` bleibt | `core` | „Push ist raus“, unverändert |

Kontolöschung und Datenexport nehmen die neuen Felder und Modelle auf (`datenexport/export.py`). Für R1 nichts zu tun: `Notification` hängt mit `CASCADE` an der Person und steht schon als `benachrichtigungen` im Export (alle Felder).

## 5. Stufenplan

Jede Stufe einzeln, mit Tests, Doku und Statuszeile. Die Reihenfolge folgt dem Nutzen.

| Stufe | Inhalt | Migration |
|---|---|---|
| **R1 ✓ 18.12.2026** | Glocke für Reise-Erinnerungen: `Notification` erweitert, `reisen/reminders.py` (`deliver_inapp`, `notices`) nutzt dieselbe Berechnung wie Push (`push_reminders.due_reminders`) für die drei bestehenden Arten. Zustellung an alle Berechtigten, auch ohne Gerät und Push-Schlüssel; die Glocke zeigt Abschnitt „Erinnerungen“ mit Gelesen-Status, Fälligkeit in Ortszeit und „Zur Reise“. Push unverändert, aber ohne Flugnummer (R-E5). Aus R2 vorgezogen: Nachholen bis 24 Stunden zurück mit Gültigkeit je Art (Check-in bis `checkin_closes_at`/Abflug, Abfahrt bis Abfahrt, Reisebeginn bis 00:00 am Starttag) und „verspätet zugestellt“ ab 15 Minuten. Aufräumen nach 60 Tagen | ja, additiv (`core.0030`) |
| **R2 ✓ 18.12.2026** | Nachholen auch für Push: Glocke und Push teilen `push_reminders.still_valid` (24 Stunden zurück, Gültigkeit je Art, Verfallenes gezählt). „Vortag 18:00“ und „gültig bis 00:00“ in der Zone der Reise (`Trip.timezone`), sonst Abflugzone des ersten nicht stornierten Flugs, sonst Server (`trip_start_due`). Verspätet zugestellte Abfahrt heißt „Abflug um 09:00 Uhr“ statt „in 3 Stunden“, in Glocke und Push. Glocke nennt die Zone, wenn sie nicht die des Servers ist („18:00 Uhr Ortszeit Tokyo“) | nein |
| **R3 ✓ 18.12.2026** | Neue Arten aus vorhandenen Daten, alle in der Glocke: Hotel-Check-in (`STAY_IN`) und -out (`STAY_OUT`, nur gebuchte/bestätigte Unterkünfte), Mietwagen abholen/zurückgeben (`CAR_PICKUP`/`CAR_DROPOFF`), Programmpunkte 1 Stunde vorher (`EVENT`) und „Reservierung nötig“ am Vortag 18:00 (`EVENT_RESERVATION`), offene Vorbereitungsaufgaben (`PREP_TASK`, an die zuständige Person, sonst an alle mit Schreibrecht), Dokumente, die vor Reiseende ablaufen (`DOCUMENT`, nur Besitzer). Abfahrt (`DEPARTURE`) auch für Bus, Fähre und Transfer, 1 Stunde vorher; Zug bleibt bei 3 Stunden. Push nur für die drei bisherigen Themen (die neuen Arten stehen in den Regeln auf „Push aus“, Schalter mit R4); Bus/Fähre/Transfer laufen als Abfahrt auch per Push. Code: `push_reminders._r3_reminders` und die `*_due`-Funktionen, Texte in `reminders.py`; Tests `reisen/test_reminders_r3.py` | nein |
| **R4 ✓ 18.12.2026** | Einstellungen: je Art Glocke und Push getrennt ein/aus, im Profil unter „Reise-Erinnerungen“ (eigene Karte nach den Push-Mitteilungen, auch ohne Push auf dem Gerät nutzbar). Neun Arten: Abreise, Check-in, Abfahrt, Unterkunft Check-in/-out, Mietwagen, Programmpunkte, Vorbereitung, Dokumente. Speicher: `UserPreference.travel_reminders` (JSON, nur Abweichungen vom Standard, R-E2); Push für Check-in/Abfahrt/Abreise bleibt in den E8-Feldern (eine Quelle je Wert, `/push/preferences/` schaltet dasselbe). API `GET/PATCH /api/v1/reisen/reminder-settings/` (`reisen/reminder_views.py`, Logik `reisen/reminder_prefs.py`). Glocke und Push prüfen den Schalter beim Zustellen; Push geht jetzt für alle Arten, mit Texten ohne Details (Regeln § 3) und denselben Empfängern wie die Glocke (Vorbereitung ohne Zuständigkeit nur mit Schreibrecht). Tests `reisen/test_reminder_settings.py`, `travel-reminder-settings.spec.ts`, `e2e-fullstack/reise-erinnerungen-einstellungen.spec.ts` | ja, additiv (`core.0031`) |
| **R5 ✓ 19.12.2026** | Eigene Reiseerinnerungen: Karte „Meine Erinnerungen“ in Reise › Vorbereitung (Titel, Datum, Uhrzeit, Notiz; anlegen, bearbeiten, löschen), nur für die Person selbst, auch mit Rolle „Ansehen“. Uhrzeit in der Zone der Reise, ohne Zone der Reise in der Zone des Geräts (Backend: Server); gespeichert wird immer die tatsächlich genutzte Zone. Kein Zeitpunkt in der Vergangenheit, höchstens drei Jahre voraus, 100 je Reise und Person. API `trip-reminders/` (`reisen/own_reminder_views.py`, fremde Erinnerungen 404). Zustellung als Thema `CUSTOM` zum Zeitpunkt, 24 Stunden nachholbar, nur an die Besitzerin; Glocke zeigt Titel und Ortszeit, nie die Notiz; Push nur „Deine Reiseerinnerung“ mit Reisetitel und Ortszeit (Regeln § 3). Zehnte Art „Eigene Erinnerungen“ in den Einstellungen (an/an). Datenexport `reisen.json › meine_erinnerungen`; Kontolöschung über CASCADE. Tests `reisen/test_trip_reminders.py`, `trip-reminders.spec.ts`, `e2e/reisen-erinnerungen.spec.ts` (mit axe) | ja, additiv (`reisen.0032`) |
| **R6 ✓ 20.12.2026** | Abgleich: Die E-Mail baute schon auf „Heute“ auf (`connections/reminders.build_digest` nutzt `today._reisen`). Neu ist die gemeinsame Regeldatei `reisen/due_rules.py` für „Heute“, E-Mail und Erinnerungen: Vorbereitungsaufgaben ohne Zuständigkeit erscheinen in „Heute“ und in der E-Mail nur noch bei Personen mit Schreibrecht, wie die Erinnerung (vorher sahen sie auch Mitreisende mit „Ansehen“). Eigene Erinnerungen (R5) stehen am Tag ihres Zeitpunkts in „Heute“ (Hinweis „Deine Erinnerung · Reise“, führt in die Vorbereitung) und in der E-Mail („Erinnerung: …“); ohne Notiz, nur bei der Besitzerin, nicht für abgesagte oder abgeschlossene Reisen. Aufräumen: zusätzlich zu 60 Tagen (seit R1) entfernt jeder Lauf sofort Glocken-Zeilen gelöschter oder verlassener Reisen (`reminders.cleanup`, Ausgabe „… aufgeräumt“); sie waren schon unsichtbar, belegten aber Plätze im Glocken-Limit. Bewusst verschieden: „Heute“ zeigt Dokumente, die in 30 Tagen ablaufen, auch ohne Reise; die Erinnerung meldet nur solche, die vor dem Ende einer Reise ablaufen (Regeln § 2). „Heute“ hält sich nicht an die Schalter der Einstellungen (Überblick, keine Meldung). Tests `reisen/test_reminders_r6.py`, `dashboard.spec.ts` | nein |

## 6. Betrieb: Docker, Self-Hosting, 24/7

- Kein neuer Dienst: Alles läuft im bestehenden 5-Minuten-Lauf `send_push_notifications`. Der Name bleibt aus
  Kompatibilitätsgründen, der Befehl stellt dann auch In-App-Erinnerungen zu.
- **Last:** ein Lauf liest nur Vorkommen mit Fälligkeit im Zeitraum seit dem letzten Lauf bis jetzt. Dafür
  reichen die Indizes auf Zeitpunkt und Reise; je Art wird eine Abfrage erwartet, keine je Reise.
- **Ausfall:** `Persistent=true` holt einen verpassten Timer-Lauf nach dem Hochfahren nach. Der Lauf deckt durch
  die Gültigkeit je Art auch längere Lücken ab.
- **Wiederholung:** Doppelte oder gleichzeitige Läufe sind sicher, weil eindeutige Schlüssel in `Notification` und
  `PushDelivery` jedes Vorkommen nur einmal zulassen.
- **Ohne Push-Schlüssel** läuft alles über die Glocke. Das ist der Normalfall für eine frische Self-Hosting-Installation.
- **Beobachtung:** Der Befehl gibt je Lauf eine Zeile mit „fällig / zugestellt / schon zugestellt / verfallen /
  fehlgeschlagen“ aus, ohne Inhalte. So bleibt er wie die übrigen Befehle im Journal (`journalctl`) nachvollziehbar.

## 7. Offene Entscheidungen

| Nr. | Frage | Empfehlung |
|---|---|---|
| R-E1 | Sollen Vorlaufzeiten (z. B. Hotel 18:00 am Vortag, Aktivität 1 Stunde vorher) je Art einstellbar sein oder feste Standards haben? | zuerst feste Standards (Regeln § 2), einstellbar nur bei eigenen Erinnerungen und Dokumenten (gibt es dort schon) |
| R-E2 | Einstellungen als JSON-Feld oder als einzelne Felder? | JSON mit festem Schlüsselsatz und Prüfung im Serializer: acht Arten mal zwei Kanäle wären 16 Felder. **Umgesetzt mit R4** (Prüfung in `reminder_prefs.validate`) |
| R-E3 | Sollen Mitreisende Erinnerungen an gemeinsame Buchungen bekommen oder nur, wer sie angelegt hat? | alle Mitreisenden mit Konto, wie heute bei Push; „Nur ich“ nur die Person selbst |
| R-E4 | Darf der Sperrbildschirm (Push) Ziel und Uhrzeit zeigen? | Ziel und Uhrzeit ja, keine Buchungsnummern, Sitzplätze, Adressen, Dokumentnummern oder Namen anderer (Regeln § 3) |
| R-E5 | Bestehende Push-Texte mit Flugnummer kürzen (Datenschutz)? | ja, mit R1: Flugnummer nur in der Glocke, im Push nur die Strecke |

## 8. Bewusst nicht

- Keine airlineabhängigen Check-in-Fristen ohne eingetragene Angabe. Es zählt nur `checkin_opens_at` bzw.
  `checkin_closes_at` mit Quelle, wie bisher.
- Keine Live-Flugdaten und keine Wetter- oder Verkehrsdienste.
- Kein SMS- oder Messenger-Kanal. E-Mail bleibt die bestehende Zusammenfassung; einzelne E-Mails je Erinnerung
  kommen nur nach eigener Entscheidung.
- Keine KI.
