# Phase 1 – Bestandsanalyse und Zielbild

Stand: 08.12.2026. Grundlage: [00-masterprompt.md](00-masterprompt.md). Diese Phase ändert keinen Code. Sie hält fest,
was der Bereich Organisation heute kann, wo er von der Planner-Vision abweicht, welche Entscheidungen vorab nötig sind,
und schlägt die elf Phasen vor. Jede Phase beginnt erst nach ausdrücklichem Auftrag.

## 1. Ausgangslage

Geprüft am 08.12.2026 (siehe `docs/ORGANISATION_V1.md` › Stand 08.12.2026): Backend 91/91 Tests grün, Frontend-Logik
22/22, E2E Organisation 28/28, axe ohne Verstöße auf allen Reitern (1440/390 px, hell/dunkel).

### Datenmodelle (`backend/organisation/models.py`)

| Modell | Zweck | Für Planner relevant |
| --- | --- | --- |
| `PersonalEvent` | Termin, privat; optional in `SharedCalendar`, einzeln geteilt über `EventShare` | Kalender, Übersicht |
| `SharedCalendar`, `CalendarMember`, `CalendarShare` | gemeinsame Kalender, Freigaben wie Outlook | Kalender |
| `PersonalTask` | Aufgabe, privat; Priorität LOW/MEDIUM/HIGH, Status, Fälligkeit mit Uhrzeit, Wiederholung, **`project` als freier Text (60 Zeichen)** | Aufgaben, Projekte |
| `PersonalNote` | Notiz, anheftbar, Anhänge über `PersonalFile.note` | Notizen |
| `CalendarSubscription`, `SubscribedEvent` | ICS-Abos, nur lesend | Kalender |
| `CalendarEvent` | alter haushaltsgebundener Termin (nur Onboarding-Zählung) | nein, bleibt |

Es gibt **kein** Modell für Projekte, Ziele oder Meilensteine. Verwandt, aber fachlich anders: `finanzen.SavingsGoal`
(Sparziel mit Betrag, Zieldatum, Status) gehört der Finanzen.

### APIs

`/api/v1/organisation/`: `events/` (Zeitraum mit Wiederholungen, Import), `tasks/`, `notes/`, `files/`, `calendars/`,
`shares/`, `abos/`, `today/`, `summary/`. Alle filtern nach Eigentümer bzw. Sichtbarkeit (`calendars.visible_events`),
fremde IDs → 404, `Cache-Control: no-store`.

### Oberfläche (`frontend/src/app/features/organization/`)

- Vier Reiter über `?tab=`: **Heute** (Kopfkarte, Tageslinie, Aufgaben heute, angeheftete Notiz), **Kalender**
  (Tag/Woche/Monat, Filter je Kalender, Tagesblatt, Import, Abos), **Aufgaben** (Alle/Heute/Überfällig/Wiederkehrend/
  Erledigt, Gruppierung „Nach Tag/Nach Projekt“, Haushaltsaufgaben), **Notizen**.
- Seitenhülle `organization.ts` (~860 Zeilen) hält Laden, alle Formulare und Dialoge; keine Komponenten-Tests.
- Wochenansicht am Rechner: sieben Spalten mit **gestapelten** Terminen, kein Zeitraster.
- Seitenleiste: Untermenü gibt es bisher nur für Reisen (`layout/app-shell.html`, `travelSubpages()`).

### Connection Engine (`backend/connections/auto_links.py › calendar_items`)

Deckt bereits alle im Masterprompt genannten Quellen ab, jeweils **abgeleitet, nur lesend, mit stabilem Schlüssel**
(keine Kopie, keine Rücksynchronisation):

| Quelle | Einträge im Kalender |
| --- | --- |
| Finanzen | Zahlungen aus Zahlungsregeln (`PAYMENT_CALENDAR`), Sparziel-Termin (`SAVINGS_REMINDER`) |
| Haushalt | Kündigungsfrist, „Kündigung vorbereiten“, Vertragsende (`CONTRACT_REMINDER`), Wartung (`DEVICE_MAINTENANCE`); Haushaltsaufgaben in der Aufgabenliste (`HOUSEHOLD_TASKS`) |
| Reisen | Reisezeitraum, Abflug, Check-in/-out, Mietwagen, Check-in-Frist, letzter Stornotag (`TRIP_CALENDAR`, `TRIP_ITINERARY`) |

Jede Verbindung schaltet die Person je Quelle ein oder aus (`AutoLink`), Änderungen werden protokolliert
(`AutoLinkEvent`). Damit sind die Masterprompt-Anforderungen „Eigentümer bleibt der Fachbereich, keine Duplikate,
keine zyklische Automatisierung“ bereits Architektur. Planner muss sie nur sichtbar und filterbar machen.

### KI

`backend/integrations/ai`: Adapter mit `request(capability, …)`, Capability-Abgleich über `GET /v1/capabilities`,
Mock-Provider. Seit 24.11.2026 ist **keine** Fähigkeit registriert. Planner braucht in keiner Phase KI. Mögliche
spätere Fähigkeiten werden nur im Katalog `docs/AI_INTEGRATION.md` § 4.5 beschrieben, nicht gebaut (`AGENTS.md` § 2.5).

## 2. Figma-Referenzen (gesichtet 08.12.2026)

| Frame | Inhalt | Abgleich mit dem Bestand |
| --- | --- | --- |
| 8-6 „Organisation / Übersicht“ | Kopfkarte in Deep Iris („Dein Tag im Blick“, Datum groß), „Heute“ als Tageslauf, „Prioritäten“ (heute/später), „Notizen“, „Projekte & Ziele“ mit Meilenstein-Fortschritt und Hinweis „Mit Reisen verknüpft“ | Heute-Reiter hat Kopfkarte, Tageslinie, Aufgaben heute, angeheftete Notiz → Übersicht ist eine Weiterentwicklung von „Heute“. Neu: Prioritäten-Block, Notizen-Liste, Projekte-Karte |
| 8-125 „Kalender / Woche“ | Wochenraster mit Stundenzeilen 08–17 Uhr, Termine als Blöcke nach Dauer, Quellenfarbe (Wartung orange, Reise blau) | Bestand stapelt Termine je Spalte ohne Zeitraster → größte sichtbare Lücke |
| 8-321 „UI Patterns“ | Farbwelt, Aufgabenzeile, Termin mit Quellenzeile („Haushalt“), Primär-/Sekundärknopf, Connect-Kachel | entspricht weitgehend vorhandenen Bausteinen (`app-check`, Kalendereintrag, Knöpfe, `app-connections`) |

Die Frames zeigen die alte Marke „veyora“ und nur den hellen Modus. Für die Umsetzung gelten die Bildmarke über
`<app-brand>`, der Name Lumiknot und ein eigens geprüfter Dunkelmodus. Die Seitenleiste mit Unterseiten
(Übersicht · Kalender · Aufgaben · Notizen · Projekte & Ziele) entspricht dem Untermenü, das Reisen schon hat.

## 3. Lücken zur Planner-Vision

| Vision | Bestand | Lücke | Art |
| --- | --- | --- | --- |
| Fünf Unterseiten | vier Reiter über `?tab=` | eigene Routen, Untermenü in der Seitenleiste, Reiter auf Tablet/Handy; alte `?tab=`-Links weiterleiten | Frontend |
| Übersicht | Heute | Prioritäten, Notizen, Projekte-Block; kein zweites Dashboard | Frontend, ggf. `today/` erweitern |
| Kalender mit Zeitraster | gestapelte Wochenspalten | Zeitraster für Tag/Woche (Desktop), Handy-Agenda bleibt | Frontend |
| Aufgaben mit Prioritäten | Priorität vorhanden, nicht hervorgehoben | Prioritäten-Ansicht, Zuordnung zu Projekten statt Freitext | Frontend + Backend |
| Notizen | vorhanden | Feinschliff (Suche, Verknüpfung mit Projekt) | Frontend |
| Projekte & Ziele | nur Freitext `project` | Modell, API, Rechte, Oberfläche, Fortschritt (Meilensteine/Aufgaben) | Backend + Frontend, Migration |
| Planner-Farbwelt | Organisationsfarben als Primitive | Abgleich, ggf. neue Primitive und Dunkelwerte | Marke (Stufe C) |
| Zeitliche Koordination | Connection Engine vollständig | Filter nach Quelle, Quellenfarben im Raster, Projekt ↔ Reise | Frontend, wenig Backend |
| Ohne KI | erfüllt | – | – |

## 4. Entscheidungen, die vorab nötig sind

1. **Farbwelt (Stufe C, `BRAND_GOVERNANCE.md` § 5).** Bestand: `--lk-organization-brand #7864e7`, `-ink #6a59cc`,
   `-tint #efecfc`, Dunkel `-ink-dark #a99bf2`, `-tint-dark #25213d`, `-fill-dark #5b4bc0`. Vorschlag: Primary
   `#5843C6` → `-ink`, Accent `#7865E9` ≈ heutiges `-brand` (fast gleich), Lavender `#F0EDFF` → `-tint`, Deep Iris
   `#30264F` als neue Kopfkarten-Fläche. Canvas, Text und Border sind globale Farben und bleiben global. Freigabe
   nötig, bevor Phase 2 Primitive ändert. **Freigegeben 08.12.2026.**
2. **Übersicht = Heute weiterentwickeln.** Kein zusätzlicher Reiter neben „Heute“; die Startseite bleibt das globale
   Dashboard.
3. **Projekte & Ziele: Umfang.** Vorschlag: ein Modell `PersonalProject` (Titel, Beschreibung, optional Zieldatum,
   Status aktiv/pausiert/erreicht/archiviert, Art „Projekt“ oder „Ziel“), Aufgaben per Fremdschlüssel zugeordnet,
   Fortschritt = erledigte Aufgaben / alle; Meilensteine als Aufgaben mit Kennzeichen statt eigenem Modell. Privat wie
   alle Organisation-Daten, kein Teilen in der ersten Version. Abgrenzung: Geldziele bleiben `SavingsGoal` in Finanzen;
   ein Projekt kann ein Sparziel oder eine Reise nur **verknüpfen** (Connection Engine), nie kopieren.
4. **Datenübernahme `project`-Freitext.** Vorschlag: additive Migration legt je Person und eindeutigem Text ein Projekt
   an und setzt den Fremdschlüssel; das Textfeld bleibt eine Version lang erhalten (Rückweg möglich). Betrifft
   bestehende Nutzerdaten → braucht Freigabe.
5. **Navigation.** Untermenü in der Seitenleiste wie bei Reisen (Baustein verallgemeinern statt zweites Muster),
   Routen `/organisation/uebersicht|kalender|aufgaben|notizen|projekte`; `?tab=` leitet weiter.

### Freigabe

Am 08.12.2026 von der Produktverantwortung freigegeben: der Phasenplan (§ 5) und die Entscheidungen 1–5 wie oben
vorgeschlagen. Die Farbfreigabe steht im Entscheidungslog `docs/BRAND_IDENTITY.md` § 12. Jede Phase beginnt weiterhin
erst mit eigenem Auftrag.

## 5. Die elf Phasen (freigegeben 08.12.2026)

| Phase | Inhalt | Ergebnis | Freigaben |
| --- | --- | --- | --- |
| 1 | Bestandsanalyse und Zielbild | dieses Dokument | – |
| 2 | Planner-Farbtokens hell/dunkel, Kontrastprüfung | Tokens in `DESIGN_TOKENS.md`, `brand:assets` | Entscheidung 1 |
| 3 | Navigation: Routen, Untermenü (Baustein aus Reisen verallgemeinert), Weiterleitungen | fünf Unterseiten, Projekte zunächst leer mit echtem Empty State | Entscheidung 5 |
| 4 | Seitenhülle entflechten: Formulare/Dialoge aus `organization.ts`, Store wie Reisen O3, Komponenten-Tests | gleiches Verhalten, kleinere Teile | mit dem Plan erteilt |
| 5 | Übersicht (aus Heute): Prioritäten, Notizen, Platz für Projekte | Übersicht mit echten Daten | Entscheidung 2 |
| 6 | Kalender: Zeitraster für Tag/Woche am Rechner, Quellenfarben, Filter nach Quelle | Raster wie Figma 8-125 | – |
| 7 | Aufgaben und Notizen: Prioritäten-Ansicht, Feinschliff, Zeitzonen-Fix für Überfällig | – | – |
| 8 | Projekte & Ziele Backend: Modell, API, Rechte, additive Migration, Datenübernahme | Tests für Rechte und Übernahme | Entscheidungen 3 und 4 |
| 9 | Projekte & Ziele Oberfläche: Liste, Detail, Fortschritt, Aufgaben zuordnen, Übersicht-Block | – | – |
| 10 | Zeitliche Koordination: Projekt ↔ Reise/Sparziel verknüpfen, Quellen in Übersicht | über Connection Engine, keine Duplikate | – |
| 11 | Qualität: Regression (alle Suiten), axe, Performance, Demo-Daten, Doku, Release-Notiz | Abnahme | – |

Jede Phase bekommt `docs/planner/NN-<thema>.md`, hält das Feature-Protokoll aus `AGENTS.md` § 1 ein und endet mit der
vollen Testsuite. Phase 4 (Entflechtung) ist mit dem Plan freigegeben; sie ändert kein Verhalten.

## 6. Risiken und Grenzen

- **Nutzerdaten:** nur Phase 8 berührt bestehende Daten (Freitext → Projekt). Additiv, mit Rückweg, getestet auf
  Testdatenbanken.
- **Doppelte Muster:** Untermenü, Kopfkarte, Aufgabenzeile, Verknüpfungen existieren schon und werden erweitert,
  nicht neu gebaut.
- **Marke:** Ohne Freigabe von Entscheidung 1 nutzt Planner die heutigen Organisationsfarben; alle anderen Phasen
  funktionieren damit.
- **Größe:** `organization.ts` wächst mit jeder Unterseite weiter, wenn Phase 4 entfällt.
- **Bewusst nicht vorgesehen:** Teamfunktionen, Gantt/Kanban-Projektmanagement, Gamification, KI, externe
  Kalender-Synchronisation in Schreibrichtung.
