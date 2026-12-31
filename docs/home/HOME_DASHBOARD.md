# Lumiknot Home – Haushaltsübersicht als Dashboard (Home Phase 09)

Stand 13.12.2026. Auftrag: „Lumiknot Home – Action-Oriented Household Dashboard“ ([00-auftrag.md](00-auftrag.md)).
Datenquellen, Abfragen, Zeitzone und Rechte je Karte: [HOME_DASHBOARD_DATA_SOURCES.md](HOME_DASHBOARD_DATA_SOURCES.md).

Die Übersicht (Haushalt › Übersicht, `?tab=uebersicht`) beantwortet eine Frage: **Was steht in meinem Zuhause gerade
an – und was kann ich sofort tun?** Sie zeigt nur echte Daten, keine Zierdiagramme und keine Kennzahlen ohne Handlung.
Jede Zeile führt entweder direkt zu einer Handlung (erledigen, auf die Liste, verbrauchen, entsorgen) oder zum
verknüpften Datensatz.

## 1. Aufbau

Mit der neuen Navigation (`navigationV3`, 31.12.2026) sind dieselben Daten anders angeordnet: `docs/DESIGN_SYSTEM.md` „Haushalt in der
neuen Navigation“. Die Tabelle beschreibt den Stand ohne Schalter.

| Bereich | Inhalt | Handlungen |
|---|---|---|
| Kopf „Dein Zuhause heute“ | offene Aufgaben (heute + überfällig) mit geschätzter Dauer, Tagesfortschritt, Hinweis „N überfällig“, Verteilung im Monat | – (die Aufgaben stehen direkt darunter in „Heute“) |
| Schnellaktionen | Aufgabe · Einkaufsartikel · Vorrat erfassen · Gegenstand (Kinder: ohne Gegenstand) | öffnen die bestehenden Formulare (§ 3) |
| Heute | fällige und überfällige Aufgaben (höchstens 8, überfällige zuerst), Raum, Dauer, Wiederholung, Reise-Hinweis | abhaken (mit Rückgängig), „+N weitere“ → Aufgaben |
| Nach Räumen | Räume mit offenen Aufgaben, dringendste zuerst, Zustand in Worten | Raum → Aufgaben, gefiltert auf den Raum |
| Anstehende Routinen | wiederkehrende Aufgaben der nächsten 14 Tage (höchstens 5), Datum, Raum, Rhythmus, Person | „schon jetzt erledigen“; „N Routinen verwalten“ |
| Einkaufslisten | bis zu 4 Listen, zuletzt verwendete zuerst, offene Artikel je Liste, Vorschau der zuletzt verwendeten Liste | Liste öffnen, „Einkaufsmodus starten“ (öffnet die Liste direkt im Einkaufsmodus), „+N weitere Listen“ |
| Vorräte | höchstens 6 Produkte, die Aufmerksamkeit brauchen: Verbrauchsdatum überschritten → MHD überschritten → leer → läuft bald ab → wenig da | „Auf die Liste“ (knapp/leer, noch nicht auf einer Liste), „Verbrauchen“ (läuft bald ab / MHD überschritten), „Entsorgen“ (Verbrauchsdatum überschritten, nur Erwachsene) |
| Inventar & Wartung | Wartungen in 30 Tagen inkl. überfälliger, Garantien/Gewährleistungen, die in 60 Tagen enden (je höchstens 5) | Zeile öffnet den Gegenstand (`?tab=inventar&gegenstand=…`) |
| Reisevorbereitung | Reisen der nächsten Zeit mit Haushaltsvorbereitung (höchstens 3): offen/erledigt, nächste Aufgabe | öffnet die Reise |
| Unterwegs | Abwesenheiten aus Reisen (wie bisher) | – |
| Verträge | laufende Verträge, Kündigungsfristen | öffnet die Verträge |

Karten ohne Inhalt erscheinen nicht – außer als Fehlerzustand (§ 4). Die Karten stehen im Raster aus zwei Spalten
(`dashboard.scss`), ab 960 px Breite einspaltig; „Heute“ und „Nach Räumen“ nehmen die volle Breite.

## 2. Tagesfortschritt

`erledigt heute / (erledigt heute + heute fällig + überfällig)`. „Erledigt heute“ zählt jede Aufgabe einmal, die heute
(Haushalts-Datum, `timezone.localdate()`) mindestens einmal **erledigt** wurde – Überspringen zählt nicht, eine
zurückgenommene Erledigung fällt heraus. Steht heute nichts an und wurde nichts erledigt, gibt es **keinen** Balken
(kein erfundener Wert, kein „0 %“). Der Balken ist ein `role="progressbar"` mit `aria-valuenow`/`aria-valuemax`.

## 3. Schnellaktionen

Alle nutzen die vorhandenen Formulare und Dienste, keine Sonderwege:

| Aktion | Formular | Nach dem Speichern |
|---|---|---|
| Aufgabe | `app-task-form` (wie im Tab Aufgaben) | Meldung „Aufgabe angelegt.“, Übersicht lädt neu |
| Einkaufsartikel | `app-quick-shopping-item` auf `app-modal-form`: Artikel, Menge, Liste (Auswahl nur bei mehr als einer Liste; alle aktiven Listen) | Meldung „„X“ steht auf „Liste“.“, Übersicht lädt neu |
| Vorrat erfassen | wechselt in den Tab Vorräte und öffnet dort „Vorrat erfassen“ | – |
| Gegenstand | `app-inventory-item-form` (nur Erwachsene) | Übersicht lädt neu |
| Verbrauchen/Entsorgen | `app-pantry-stock-dialog` im Modus „take“ (Charge, Menge, Rücknahme wie im Tab Vorräte) | Meldung, Übersicht lädt neu |
| Auf die Liste | `POST vorraete/einkaufsvorschlaege/` (Phase 08: nie doppelt, nie Mengenerhöhung) auf die Standardliste | Meldung, Übersicht lädt neu |

Eine Erfolgsmeldung erscheint erst nach der Antwort des Servers. Fehler bleiben im Dialog bzw. als Meldung über den
Karten stehen. Ohne Einkaufsliste nimmt „Auf die Liste“ die Standardliste, die dann wie beim Eintragen eines
Artikels als „Wocheneinkauf“ entsteht. Das Lesen der Übersicht legt dagegen nie eine Liste an.

## 4. Zustände

| Zustand | Darstellung |
|---|---|
| Laden | Ladeanzeige wie bisher |
| Leerer Haushalt | neue Konten: Startanleitung „So startest du mit Haushalt“; danach (Anleitung ausgeblendet) „Dein Zuhause im Blick“ mit Einstiegen Aufgabe, Einkaufsartikel, Vorrat, Gegenstand, Vertrag |
| Fehler ohne Daten | „Die Übersicht konnte nicht geladen werden.“ mit „Erneut versuchen“ – nie ein leerer oder alter Stand |
| Teilausfall | eine Karte meldet „… konnten nicht geladen werden.“ mit „Erneut versuchen“, die anderen bleiben gültig; ein Fehler gilt nie als „leer“ |
| Neu laden fehlgeschlagen | alter Stand bleibt lesbar, darüber „Nicht aktuell – … Stand von HH:MM Uhr“ mit „Neu laden“ |
| Kind-Konto | keine Inventar- und Vertragskarte (Server liefert `hidden`), keine Schnellaktion Gegenstand, kein Entsorgen |

Nach jeder Änderung lädt die Übersicht vollständig neu (eine Anfrage), statt Zahlen im Browser fortzuschreiben.

## 5. Navigation zu verknüpften Datensätzen

Inventarzeile → `?tab=inventar&gegenstand=<id>` (ein Navigationsschritt, Detail öffnet sich), Liste → Tab
Einkaufslisten mit dieser Liste, „Einkaufsmodus starten“ → dieselbe Liste im Einkaufsmodus, Raum → Aufgaben mit
Filter, Reise → Reisedetail, Verträge → Verträge.

## 6. Bewusst nicht enthalten

Keine Diagramme, Punktestände oder Vergleiche zwischen Personen über die bestehende Monatsverteilung hinaus. Keine
Schätzungen ohne Daten (Dauer nur aus eingetragenen Minuten). Keine KI, kein Smart Scan, keine neue Ereignis-Infrastruktur.

## 7. Umsetzungsstand

| Teil | Stand |
|---|---|
| Backend `GET /api/v1/haushalt/dashboard/` (`backend/haushalt/dashboard.py`) | ✅ |
| Backend `GET /api/v1/connections/home/vorbereitung/` (`backend/connections/trip_home.py`) | ✅ |
| „Auf die Liste“ ohne Liste → Standardliste (`backend/haushalt/home_links_api.py`) | ✅ |
| Übersicht `frontend/src/app/features/household/today/today-tab.ts` mit `dashboard.scss` | ✅ |
| Schnelldialog `frontend/src/app/features/household/today/quick-shopping-item.ts` | ✅ |
| Demo (`DemoHomeDashboardApi`, gleiche Regeln im Speicher) | ✅ |
| Einkaufsmodus direkt aus der Übersicht (`startList`/`startShopping` im Tab Einkaufslisten) | ✅ |
| Gemeinsame Formulare nach `household/shared/` verschoben (`task-form`, `inventory-item-form`, `pantry-stock-dialog`), weil Übersicht und Reiter sie nutzen (Architekturregel: kein Reiter importiert einen anderen) | ✅ unverändert im Verhalten |

## 8. Testmatrix

| Fall | Backend (`haushalt/test_dashboard_phase09.py`) | Frontend-Unit (`today-tab.spec.ts`, `dashboard-logic.spec.ts`, `household.spec.ts`) | E2E Demo (`haushalt-dashboard-phase09.spec.ts`) | Full-Stack (`e2e-fullstack/haushalt-dashboard-phase09.spec.ts`) |
|---|---|---|---|---|
| Ohne Haushalt / leerer Haushalt (legt nichts an) | ✅ | ✅ Einstiege | – | ✅ Startanleitung, `list_count` 0 |
| Voll eingerichteter Haushalt | ✅ | ✅ | ✅ inkl. axe | – |
| Überfällige Aufgaben, Reihenfolge | ✅ | ✅ | ✅ | – |
| Tagesfortschritt, Erledigen/Rückgängig | ✅ | ✅ (kein Balken ohne Aufgaben) | ✅ | ✅ |
| Pausiert/archiviert ausgeblendet | ✅ | – | – | – |
| Räume, Routinen (14 Tage) | ✅ | ✅ Logik | ✅ Raum → Aufgaben | – |
| Einkaufslisten, zuletzt verwendet | ✅ | ✅ | ✅ Einkaufsmodus | ✅ |
| Niedriger Vorrat, auf der Liste | ✅ | ✅ Auf die Liste → neu laden | ✅ | ✅ ohne vorhandene Liste |
| Ablaufwarnungen (Verbrauch/MHD/bald) | ✅ Reihenfolge | ✅ Text | ✅ Verbrauchen-Dialog | – |
| Wartungs- und Garantiefristen, archiviert | ✅ | ✅ | ✅ Gegenstand öffnen | ✅ Gegenstand öffnen |
| Aktualisierung nach Schnellaktionen | – | ✅ erst nach Antwort | ✅ Aufgabe, Artikel | ✅ Aufgabe |
| API-Fehler, Teilausfall, veralteter Stand | ✅ Teilausfall | ✅ alle drei | – | ✅ Fehler + Erneut |
| Trennung je Haushalt/Person | ✅ fremder Haushalt, Kind, Reisen nur sichtbare | ✅ Kind | – | ✅ zweites Konto |
| Anmeldung nötig | ✅ | – | – | – |
| Keine N+1-Abfragen | ✅ feste Obergrenze | – | – | – |
| 390 px, dunkel, Barrierefreiheit | – | – | ✅ axe, kein Querscrollen | – |
