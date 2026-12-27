# Lumiknot Travel — Regressionsbericht

Stand 27.12.2026 · Lauf und Befehle: `TRAVEL_TEST_REPORT.md`. Frage: Wirken Reisen und die Korrekturen T-1 bis T-6 auf
Finanzen, Home, Planner und die Connection Engine zurück?

## 1. Ergebnis

Keine Regression gefunden. Alle vorhandenen Tests dieser Bereiche bestehen; ein Unit-Test in Haushalt ist unter Last
wacklig (`TRAVEL_TEST_REPORT.md` § 3).

| Bereich | Verhalten, das gleich bleiben muss | Nachweis |
|---|---|---|
| Finanzen | Eine Reiseausgabe wird erst nach Klick zur Buchung, einmal, und lässt sich zurücknehmen; Erstattungen mindern statt zu addieren | Full Stack `reise-szenarien` 5 und 9; `connections/tests/test_trip_finance*.py`; Suite `finanzen` |
| Home | Reise anlegen ändert weder Aufgaben noch Einkaufsliste; Packliste → Einkauf nur nach Klick | `test_qa_travel`, `test_trip_shopping`, Full Stack `home-verbindungen-phase08` |
| Planner | Reisen erzeugt keine Planner-Aufgaben von selbst; verknüpfte Einträge bleiben Verweise | `test_qa_travel`, `test_planner_cross_domain`, `planner-cross-domain.spec` |
| Connection Engine | Regeln, Rechte, Vorschläge und Absage-Folgen unverändert | `connections/tests/` (27 Dateien), Full Stack `reise-absage` |
| Startseite, Suche, Heute | Reise-Einträge richtig eingeordnet, fremde unsichtbar | `test_today`, `test_search`, `dashboard-*.spec`, Full Stack `uebersicht` |
| Offline, Anmeldung | gespeicherte Reise lesbar, beim Abmelden gelöscht | Full Stack `reise-offline`, `offline`, `sitzung-neuladen` |

## 2. Reichweite der Korrekturen

| Korrektur | Betroffen | Geprüft |
|---|---|---|
| T-1 Datumsgrenze | nur Flüge; andere Buchungsarten weiter streng. Ablauf, Kalender und Erinnerungen nutzen den Zeitpunkt, die Karte zeigt „−1 Tag“ | `test_qa_travel`, `test_flight_system`, `test_planning`, Erinnerungs-Tests |
| T-2, T-3, T-6 | nur Reisen, nur der Fehlerfall | `reisen-fehler`, alle `reisen*.spec` |
| T-4 | `app-boarding-pass-view`, auch in der Offline-Ansicht; dort ohne Fehlertext unverändert | `reisen-offline`, `boarding-pass` (Chromium und WebKit) |
| T-5 | zwei Knöpfe, einer davon im Profil („Konto löschen“); im hellen Modus gleiche Farbe | axe-Tests, Suite `account-menu`, `dark-mode-a11y` |

## 3. Migration

`reisen/0034_booking_arrival_across_date_line`: ersetzt eine Prüfregel durch eine weitere, die alles bisher Gültige
weiter erlaubt. Keine Datenänderung. Zurück geht es nur, solange kein Flug mit Ankunft am Vortag gespeichert ist.

## 4. Restrisiko

- Ältere App-Stände (Service Worker) lehnen die Ankunft am Vortag bis zur Aktualisierung weiter im Formular ab.
- Echte Geräte wurden nicht geprüft.
- Der wacklige Unit-Test kann auch im CI auftreten, wenn der Rechner dort überlastet ist.
