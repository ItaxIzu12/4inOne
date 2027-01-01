# Planner Phase 04 – Persönliche Tagesübersicht

Stand 09.12.2026. Grundlage: `00-masterprompt.md`, `01-bestandsanalyse.md` (Entscheidung 2: „Übersicht = Heute
weiterentwickeln“), `02-backend-architecture.md`, `03-design-system.md`. Die Übersicht ist der erste Reiter der
Organisation (`/organisation`, `?tab=today`) und beantwortet in wenigen Sekunden: Was steht heute an? Was muss erledigt
werden? Was ist besonders wichtig? Welche Fristen kommen?

Code: `frontend/src/app/features/organization/today/org-today.*` (Komponente, Selektor unverändert `app-org-today`),
Auswahl-Regeln in `shared/org-overview-logic.ts`, Backend `organisation.DailyFocus` + `DailyFocusViewSet`.

Mit der neuen Navigation (`navigationV3`, 01.01.2027) zeigt `today/org-leaf.*` dieselben Daten als Kalenderblatt:
`docs/DESIGN_SYSTEM.md` „Organisation in der neuen Navigation“. Termine lädt die Seite dann für 7 Tage zurück und 14 voraus und
holt beim Blättern nach, was fehlt. Der Rest dieses Dokuments beschreibt den Stand ohne Schalter.

## 1. Funktionen

| Bereich | Was | Datenquelle |
|---|---|---|
| Kopf | Datum, „2 Termine · 2 Aufgaben“ bzw. „Heute ist nichts geplant“, „Als Nächstes: …“, Marken „n überfällig“ und „x Std. ohne Termin“ | Termine und Aufgaben des Tages |
| Schnell anlegen | Aufgabe, Termin, Notiz, Projekt, Ziel in einer Zeile; sichtbare Bestätigung mit „Ansehen“ | bestehende Services (siehe § 3) |
| Tagesagenda („Heute“) | ganztägige Einträge oben, Termine chronologisch, laufender Termin „jetzt“, vergangene gedämpft, freie Zeit antippbar (Termin eintragen), Herkunft als Marke (gemeinsamer Kalender, „Kalender von …“, Abo, „Aus Reisen“, „Aus Haushalt › Gerät“ …), Verknüpfungsmarken, „Kalender öffnen“ | eigene, gemeinsame, abonnierte und abgeleitete Termine (unabhängig vom Kalenderfilter) |
| Tagesfokus | bis zu drei bewusst gewählte Aufgaben, Abhaken direkt, „x von y erledigt“ mit Balken, herausnehmen, „Aufgabe wählen“ mit Vorschlägen (überfällig → heute → wichtig → mit Datum → Rest) | `DailyFocus` (neu) + Aufgaben |
| Aufgaben | Gruppen „Überfällig“ · „Heute fällig“ · „Wichtig, ohne Datum“ (hohe Priorität oder in Bearbeitung), Priorität als Balken + Wort, Abhaken; höchstens 7 Zeilen, Rest „n weitere in Aufgaben“; Fokus-Aufgaben stehen nicht doppelt da | Aufgaben der Seite |
| Demnächst | ab morgen: eigene Aufgaben (7 Tage), Zieldaten und offene Meilensteine laufender Projekte/Ziele (30 Tage, seit Phase 09 aus `deadlines/`), Einträge aus Finanzen, Haushalt, Reisen (14 Tage) mit Herkunft; höchstens 6; Klick öffnet Aufgabe, Projekte-Reiter bzw. die Quelle im anderen Bereich | Aufgaben, Projekte, `connections/auto/calendar/` |
| Zuletzt bearbeitet | drei Notizen nach Änderungszeit („heute“, „gestern“, Datum), angeheftete mit Stern | Notizen der Seite |
| Projekte & Ziele | bis zu drei aktive, nächstes Zieldatum zuerst, Fortschritt (Meilensteine, sonst Aufgaben), „Zieldatum überschritten“ als Wort | `projects/` |

Bewusst **nicht**: Produktivitäts-Punkte, Serien („5 Tage in Folge“), Diagramme, Statistik-Kacheln, eine zweite
Karte für dasselbe. Fortschritt ist nur eine Zählung („1 von 3 erledigt“).

### Datumswechsel

„Jetzt“ wird alle 30 Sekunden und beim Zurückkehren in den Tab neu gesetzt. Dadurch wandern „jetzt“ und „vorbei“ in der
Agenda mit. Springt der Kalendertag (Mitternacht, Gerät aus dem Ruhezustand), lädt die Übersicht Fokus und „Demnächst“
für den neuen Tag, und die Seite lädt die Termine des neuen Tages (`dayChanged` → `loadToday()`).

### Schnell anlegen

- **Aufgabe:** sofort gespeichert, fällig **heute**, Priorität Normal (Hinweis unter der Zeile).
- **Notiz:** sofort gespeichert, der Text wird Titel.
- **Projekt / Ziel:** sofort gespeichert, nur mit Titel (Zieldatum und Meilensteine später im Reiter Projekte & Ziele).
- **Termin:** öffnet das bestehende Termin-Formular, Titel eingetragen, heute zur nächsten vollen Stunde, weil ein
  Termin Tag und Uhrzeit braucht.
- **„Mit Details anlegen“ (⋯):** öffnet für Aufgabe, Termin und Notiz das bestehende Formular mit dem Titel; seit
  Phase 08 auch für Projekt und Ziel (Dialog im Reiter Projekte & Ziele, `08-projects.md`).
- Keine Texterkennung von Datum oder Uhrzeit (wäre eine Parser-/KI-Funktion, nicht freigegeben).

## 2. Informationshierarchie

```
Rechner (≥ 961 px)                                   Handy (≤ 960 px, untereinander)
┌───────────────────────────────────────────────┐   Kopf (Datum, Zahlen, Als Nächstes)
│ Kopf: Datum · Zahlen · Als Nächstes · Marken  │   Schnell anlegen (Arten als eigene Zeile)
├───────────────────────────────────────────────┤   Heute (Agenda)
│ Schnell anlegen                               │   Tagesfokus
├─────────────────────────┬─────────────────────┤   Aufgaben
│ Heute (Agenda)          │ Tagesfokus          │   Demnächst
│                         │ Aufgaben            │   Zuletzt bearbeitet
├───────────────┬─────────┴─────┬───────────────┤   Projekte & Ziele
│ Demnächst     │ Zuletzt bearb.│ Projekte/Ziele│   + „Termin hinzufügen“ unten (bestehend)
└───────────────┴───────────────┴───────────────┘
```

- Primär (oben, größer): Agenda links (1,25 Anteile), Fokus und Aufgaben rechts (1 Anteil).
- Nachgeordnet (unten, Überschriften 16 px statt Kartenüberschrift): drei Spalten, unter 1100 px zwei, unter 960 px eine.
- Handy: Agenda zuerst, Schnellaktionen direkt unter dem Kopf in Daumenhöhe, dazu der bestehende Knopf „Termin
  hinzufügen“ unten. Kein waagerechtes Scrollen bis 320 px. Der Hinweistext unter „Schnell anlegen“ entfällt ≤ 560 px.
- Farbe: Violett nur für Auswahl, Fokus-Stern, Fortschritt und Links. „Überfällig“ in der Fehlerfarbe, immer mit Wort.

## 3. Schnittstellen

Neu (Backend, Migration `organisation/0013_daily_focus`):

| Methode | Pfad | Zweck |
|---|---|---|
| GET | `/api/v1/organisation/focus/?day=JJJJ-MM-TT` | Fokus eines Tages (ohne `day`: heute in `?timezone=`, Vorgabe Europe/Berlin); ungültiges Datum → 400 |
| POST | `/api/v1/organisation/focus/` `{day, task_id}` | anhängen; höchstens 3 je Tag, jede Aufgabe einmal je Tag, nur eigene, nicht archivierte, nicht erledigte Aufgaben (sonst 400 mit Meldung, fremde ID → „Nicht gefunden.“) |
| DELETE | `/api/v1/organisation/focus/<id>/` | herausnehmen; die Aufgabe bleibt |

`DailyFocus` speichert nur den Verweis (`owner`, `day`, `task`, `position`). Titel, Status und Priorität kommen aus der
Aufgabe (eingebettet als `task`). Der Eintrag verschwindet mit der Aufgabe (CASCADE). Ändern (PATCH/PUT) gibt es nicht:
zum Umstellen herausnehmen und neu wählen. Die Grenze „drei“ prüft der Serializer und noch einmal unter Zeilensperre
beim Anlegen. Antworten sind privat (`Cache-Control: private, no-store`), Schreibzugriffe laufen über
`organisation_write` (120/min). Der Datenexport enthält `tagesfokus`.

Weiterverwendet (unverändert):

- `GET /organisation/tasks/`, `GET /organisation/notes/`, `GET /organisation/events/?start&end`, Abo-Termine:
  Listen der Seite.
- `PATCH /organisation/tasks/<id>/` `{status}`: Abhaken, im Fokus und in der Liste dieselbe Speicherung (`toggle`
  der Seite, sofort sichtbar, bei Fehler zurück).
- `POST /organisation/tasks/`, `POST /organisation/notes/`, `POST /organisation/projects/` `{kind, title}`:
  Schnell anlegen.
- `GET /organisation/projects/`: aktive Projekte und Ziele, Fortschritt vom Server gezählt.
- `GET /connections/auto/calendar/?start&end`: Einträge aus Finanzen, Haushalt, Reisen (heute in der Agenda,
  morgen bis +14 Tage unter „Demnächst“).
- `connections` (Verknüpfungsmarken) wie bisher.

Frontend: `OrganisationApi.focus/addFocus/removeFocus/createProject`, Demo-Gegenstück in
`DemoOrganisationApi` (In-Memory, heute zwei von drei Plätzen belegt, gleiche Regeln). Die Beschriftung der Herkunft
(`derivedLabel`) teilen Kalender und Übersicht (`shared/org-overview-logic.ts`).

## 4. Zustände

| Bereich | Laden | Leer | Fehler |
|---|---|---|---|
| Agenda | Skelett (Liste) | „ab hier kein Termin“ (antippbar) bzw. „Heute keine Termine.“ / „Der Tag ist vorbei.“ + „Termin eintragen“ | Meldung der Seite über der Übersicht |
| Tagesfokus | Skelett | „Was soll heute wirklich passieren? Wähle bis zu drei Aufgaben.“ | „Tagesfokus nicht geladen“ + Erneut versuchen; abgelehnte Wahl zeigt die Servermeldung |
| Fokus-Auswahl | Skelett | „Keine offene Aufgabe. Leg oben eine an …“ | wie Fokus |
| Aufgaben | Skelett | „Für heute ist keine Aufgabe fällig.“ bzw. „Außer dem Tagesfokus ist heute nichts fällig.“ | Meldung der Seite + Erneut versuchen |
| Demnächst | Skelett, bis Aufgaben, Projekte und verbundene Einträge da sind | „In den nächsten Tagen ist nichts fällig.“ | „Nicht alles geladen“ + Erneut versuchen (lädt nur, was fehlte) |
| Notizen | Skelett | „Noch keine Notizen.“ + „Notiz schreiben“ | Meldung der Seite |
| Projekte | Skelett | „Kein aktives Projekt oder Ziel …“ | „Projekte nicht geladen“ + Erneut versuchen |
| Schnell anlegen | Feld gesperrt, Ansage „Wird angelegt …“ | Knopf inaktiv | Meldung unter dem Feld, Text bleibt |

Neues Konto mit Startleitfaden: der Kopf entfällt wie bisher (`intro`). Alles andere zeigt seine Leerzustände.

## 5. Tests

| Ebene | Datei | Was |
|---|---|---|
| Backend | `backend/organisation/test_planner_focus.py` (9) | Anlegen/Listen/Entfernen, höchstens drei, jede Aufgabe einmal je Tag, freier Platz, erledigte/archivierte abgelehnt, Statusänderung schlägt durch, Löschen der Aufgabe entfernt den Eintrag, Datumswechsel über Zeitzone (23:30 UTC = nächster Tag in Berlin), ungültiges Datum, **Benutzerisolation** (fremder Fokus unsichtbar, fremde Einträge 404, fremde Aufgabe „Nicht gefunden.“, eigene drei Plätze je Person), kein PATCH, anonym abgelehnt |
| Backend | `core/test_permission_matrix.py` | `DailyFocusViewSet` in der Matrix |
| Unit | `today/org-today.spec.ts` (14) | Auswahl-Regeln (Gruppen, Vorschläge, Fokus-Fortschritt, Demnächst-Fenster und Herkunft, Notizen, Projekte); **leerer Tag**, **umfangreicher Tagesplan** (Reihenfolge, 7 Zeilen + „5 weitere“), „jetzt“ wandert mit, **Datumswechsel** um Mitternacht (Fokus und Demnächst neu, `dayChanged`), **Statusänderung** im Fokus (Zählung aus der Liste der Seite, keine Doppelung), drei Plätze dann Schluss, **API-Fehler** (Fokus + Retry, Servermeldung, Demnächst), Schnell anlegen (Aufgabe heute, Ziel, Termin → Formular) |
| E2E | `e2e/planner-overview.spec.ts` (8) | Demo: Fokus wählen bis drei, Abhaken zählt, herausnehmen; Agenda-Reihenfolge, Demnächst, Notizen, Projekte, Wege in die Reiter; Schnell anlegen aller fünf Arten; 390 px und 1440 px, hell und dunkel: kein Querscrollen, Reihenfolge, axe ohne Verstöße. Nachgebaute API: Fokus-Ladefehler mit Retry, abgelehnte Wahl mit Servermeldung, **überfällige Aufgabe** unter „Überfällig“ |
| E2E | `e2e/organisation.spec.ts` | angepasst: Überschrift der Agenda heißt „Heute“ |

## 6. Offene Abhängigkeiten (im finalen Audit erneut prüfen)

1. **Projekte & Ziele (Phase 08/09 erledigt, `08-projects.md`, `09-time-coordination.md`):** „Mit Details anlegen“,
   Klick ins Detail, Meilenstein-Fristen unter „Demnächst“ und verknüpfte Reise/Sparziel im Projekt-Block gibt es.
2. **Aufgaben (Phase 06 erledigt, `06-tasks.md`):** Die Tagesagenda zeigt jetzt Zeitblöcke. Unteraufgaben, Listen und
   Schlagwörter erscheinen in der Übersicht weiterhin nicht; „Wichtig, ohne Datum“ nutzt nur Priorität und Status.
3. **Kalender (Phase 05/06):** Erinnerungen (`Reminder`) werden seit Phase 05/06 per Push versendet (Stand Phase 11,
   `11-release-readiness.md`); eine Erinnerungsmarke in der Agenda gibt es weiterhin nicht; Serien-Ausnahmen zeigt die Agenda so, wie `events/?start&end` sie liefert.
4. **Notizen (Phase 07 erledigt, `07-notes.md`):** Ordner und Schlagwörter fehlen in „Zuletzt bearbeitet“; archivierte Notizen liefert die
   Liste derzeit nicht mit, also erscheinen sie auch nicht.
5. **Fokus umsortieren:** nur über Herausnehmen und neu Wählen. Ziehen zum Umsortieren wäre eine eigene Freigabe.
6. **Kopfkarte:** Fläche weiter `--organization-fill`. `03-design-system.md` sieht Deep Iris für die Kopfkarte der
   Übersicht vor; die Umstellung bleibt der Design-Runde vorbehalten (der Nutzer gestaltet später).
7. **Globales Dashboard:** `/api/v1/today/` und das Start-Dashboard sind unverändert und kennen den Tagesfokus nicht.

## 7. Bewusst unverändert

- Formulare (Termin, Aufgabe, Notiz) und ihre Validierung liegen weiter auf der Seite `organization.ts`.
- `GET /organisation/today/` und `summary/` (genutzt vom Dashboard) sind unverändert.
- Tageslinien-Rechnung (`org-day-logic.ts`) unverändert, nur mit wanderndem „jetzt“.
- Kein neues Token, keine neue Farbe; Bausteine aus Phase 03 (`app-planner-task-row`, `app-planner-progress`,
  `app-planner-quick-create`) und `app-state-block`.
