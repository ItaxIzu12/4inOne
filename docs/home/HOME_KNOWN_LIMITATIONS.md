# Lumiknot Home – Bekannte Einschränkungen und technische Schulden

Stand 14.12.2026. Nichts davon ist ein kritischer oder hoher Fehler; Sicherheitsrisiken mit Schweregrad stehen in
[HOME_SECURITY_REPORT.md](HOME_SECURITY_REPORT.md) § 2.

## Fachlich

| Einschränkung | Auswirkung | Möglicher nächster Schritt |
| --- | --- | --- |
| Ein Haushalt je Konto | Ferienwohnung oder WG + Familie nicht getrennt führbar | Haushaltswechsel (Roadmap) |
| Offline nur in der Einkaufsliste | Aufgaben, Vorräte, Inventar brauchen Netz; ohne Netz klare Fehlermeldung | Offline-Ausbau mit `client_id` und `version` |
| Keine gesetzlichen Gewährleistungsfristen | bewusst: Lumiknot speichert nur, was eingetragen wird | – |
| Haltbarkeit nur als Datum | Lumiknot beurteilt nicht, ob ein Lebensmittel noch gut ist (steht in der App) | – |
| Wartung → Planner nur im eigenen Kalender je Person | kein gemeinsamer Haushaltskalender | gemeinsamer Kalender (Organisation) |
| Reisevorbereitung mit festen Vorlagen | keine eigenen Vorlagen | Vorlagenverwaltung |

## Technisch

| Schuld | Begründung | Maßnahme |
| --- | --- | --- |
| Anlegen von Aufgabe/Liste/Produkt/Gegenstand nicht idempotent | siehe Sicherheitsbericht S1 | `client_id` für alle Anlege-Endpunkte |
| Alte Textspalten `room`/`category` (V1) parallel zu Stammdaten | Freigabe zum Entfernen fehlt (Entscheidung 11.12.2026) | Datenmigration + Entfernen nach Freigabe |
| Reiterleisten ohne Pfeiltasten | bereichsübergreifendes Muster | gemeinsamer Baustein `tabs` mit Roving Tabindex |
| Touch-Flächen 32–38 px an einzelnen Chips | AA erfüllt, AAA nicht | bei der visuellen Premium-Phase |
| Backup/Restore nur isoliert ohne `age` geprüft | `age` lokal nicht vorhanden | Probe-Restore auf dem Heimserver |
| Full-Stack-Specs lokal langsam/instabil bei hoher Last | Webserver-Start-Timeout auf dem Entwicklungsrechner | in CI stabil; lokal einzeln laufen lassen |
| Fehlgeschlagene Finanzbuchung → HTTP 500 | korrekt zurückgerollt, aber allgemeine Meldung | 503 mit eigener Meldung |

## Nicht geprüft

Echte Geräte (iOS/Android), Screenreader, Push-Zustellung an echte Geräte, Lasttests, Betrieb auf der Zielhardware
(siehe [HOME_TEST_REPORT.md](HOME_TEST_REPORT.md) § 4).
