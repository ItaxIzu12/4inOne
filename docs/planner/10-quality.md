# Planner Phase 10 – Qualität

> Fortsetzung am 18.12.2026: `10-responsive-a11y.md` (Responsive & Barrierefreiheit, sieben Breiten, Bericht).
> Abschlussprüfung (Phase 11): `11-release-readiness.md`.

Stand 11.12.2026. Grundlage: `01-bestandsanalyse.md` § 5 Zeile 11 („Qualität: Regression (alle Suiten), axe,
Performance, Demo-Daten, Doku, Release-Notiz“), die Phasen-Dokumente 02–09.

**Auftrag und Annahmen:** Der Auftrag war „Starte Phase 10“. Die Zeilen 8 und 9 des Plans sind in Phase 08
zusammengefallen, darum bleiben für Zeile 11 zwei Nummern. Annahme: **Phase 10 = Qualität** (Regression, axe,
Performance, Demo-Daten, offene Punkte), **Phase 11 = finaler Audit, Doku-Abgleich und Release-Notiz**. Phase 11 beginnt
nur auf ausdrücklichen Auftrag. Keine neuen Funktionen, kein neues Modell, keine Migration.

## 1. Regression über alle Suiten

Der Gesamtlauf aller Playwright-Specs (chromium und mobile-safari) zeigte 43 Fehler bei 688 bestandenen Tests. Jeder
Fehler wurde einzeln nachgestellt und mit demselben Lauf auf dem Stand **vor dem Planner** (`760063b6`, eigener Worktree,
eigener Port) verglichen.

**Vom Planner verursacht – behoben:**

| Befund | Ursache | Behebung |
| --- | --- | --- |
| Organisation stürzt mit „Cannot read properties of undefined (reading 'title')“ ab, wenn der Server für Zeitblöcke etwas anderes als Zeitblöcke liefert (z. B. ein älterer Server-Stand oder ein Test-Server mit Sammelantwort) | `blockEvent` las `block.task.title` ohne Prüfung; ein Fehler brach das Laden des ganzen Kalenders ab | `organization.ts`: Zeilen ohne Aufgabe werden übersprungen. `deadlineEvent` nimmt nur echte Fristen (`PROJECT_TARGET`/`MILESTONE` mit `project_id`), sonst `null` (Unit-Test) |
| Datumsleiste verliert nach PageUp/PageDown den Tastaturfokus | `queueMicrotask` fokussierte vor dem Rendern; bei Wochenwechsel gab es den Knopf des neuen Tags noch nicht | `planner-date-selector.ts`: Fokus mit `afterNextRender`. Neuer Unit-Test (schlägt mit dem alten Code fehl) |
| Unterstreichung des gewählten Reiters (`app-area-tabs`) 1 px zu dünn, bei 320 px als „nicht ganz sichtbar“ gemessen | `margin-bottom: -1px` am Reiter über dem Rahmen der Leiste; `overflow-x: auto` schnitt das untere Pixel ab | `area-tabs.ts`: Trennlinie als innerer Schatten, kein negativer Rand mehr. Gilt für alle vier Bereiche |

**Tests an den Planner angepasst** (das Verhalten ist gewollt, der Test war älter):

- `connections.spec.ts`: Die Sammelattrappe für `/organisation/**` lieferte jedem Endpunkt eine Aufgabe – auch Zeitblöcken,
  Fristen und Fokus. Jetzt nur `tasks/` mit Aufgabe, andere Listen leer.
- `dashboard-v1.spec.ts`: Schnellerfassung „Notiz“ öffnet seit Phase 07 den Editor (Titel hat den Fokus), keinen Dialog.
- `shared-calendars.spec.ts`: Zeitblöcke (Phase 06) und Fristen (Phase 09) tragen auch eine Marke; der Test zählt nur
  Marken geteilter Kalender (`Familie`, `Kalender von …`).
- `finance-overview-v1.spec.ts` (320 px): Seit Phase 03 ist die Reiterleiste am Handy wischbar. Geprüft wird: gewählter
  Reiter sichtbar, jeder andere lässt sich hineinschieben, die Seite scrollt nicht quer.
- `planner-catalog.spec.ts`: wartet nach jedem PageDown auf den Fokus (deckte den Fokusfehler oben auf).

**Unter Last flackernd, einzeln stabil:** `start-guide.spec.ts:109`, `landing.spec.ts:116` (mobile-safari) – je mehrfach
einzeln grün.

**Schon vor dem Planner rot** (gleiches Ergebnis auf `760063b6`) – am 12.12.2026 nachgezogen:

| Spec | Befund | Behebung |
| --- | --- | --- |
| `start-guide:61`, `beta-feedback:35` | Kontrast im Dunkelmodus (2,07 : 1 bzw. 1,58 : 1) | App: `52fc41b7` (Schrift über das „on“-Token des Bereichs, `--text-on-accent`) |
| `private-finance`, `demo-pages` | Erwartungen älter als Finanzen-Verfeinerung Stufe 1 und Reisen-Übersicht | Test: `52fc41b7` |
| `finance-overview-v1` „Beträge … ausblenden“ | **App-Fehler:** auf Sparziele blieben die Fortschrittsbalken bei „Beträge ausblenden“ sichtbar – die gekapselte Regel `.goal-cards .goal__progress { display: block }` war spezifischer als die Ausblende-Regel | App: `finance-evergreen-theme.css`, Ausblende-Regel mit `!important` (Datenschutz-Zustand schlägt jedes Layout) |
| `finance-navigation` Sparbuch | **App:** zwei verschachtelte Bereiche „Sparbuch“ (Hülle und Karte) – Screenreader sagten den Namen doppelt | App: Hülle in `finance-goals-tab.html` ist nur noch Sprungziel ohne Namen; Test prüft Fokus und genau einen Bereich |
| `finance-navigation` „Alle anzeigen“ | „Letzte Transaktionen“ zeigt Einnahmen und Ausgaben, der Link führt zu „Alle“ | Test |
| `budget-year` | Kopfkarte seit `2814812f` mit einer Hauptzahl „Im Budget übrig“; der gewählte Monat steht in der Monatsauswahl; Säulen haben zwei sr-only-Teile | Test |
| `finance-periods`, `finance-overview-v1` (Zeitraum) | Wortlaut seit `2814812f` („Im Budget übrig“ ohne „·“, Hinweis auf die Monatsansicht) | Test |
| `landing-journey` tote Links | Rundgang über 13 Seiten passt parallel und in Safari nicht in 30 s | Test: eigenes Zeitlimit 90 s |

## 2. Barrierefreiheit

Neu `e2e/planner-a11y.spec.ts`: eine axe-Prüfung (WCAG 2.0–2.2 A/AA inkl. Kontrast) über alle fünf Planner-Reiter, die
Kalenderansichten Monat/Woche/Tag und die Dialoge Termin, Aufgabe, Projekt anlegen sowie das Projektdetail – **hell und
dunkel, je 390 px und 1440 px** (48 Fälle). Vorher waren der Reiter Projekte und die Planner-Dialoge im Dunkelmodus nur
teilweise und der helle Modus nur stellenweise abgedeckt. Alle 48 grün.

Tastatur: Fokusfehler der Datumsleiste behoben (§ 1). Die Notizen zeigen beim Nachladen einen Status („Notizen werden
geladen …“, `role="status"`) und bei einem Ladefehler einen Hinweis (`role="alert"`).

## 3. Performance

**Datenbankabfragen:** Neu `backend/organisation/test_planner_performance.py`. Für zwölf Planner-Endpunkte (tasks,
notes, projects, milestones, deadlines, task-blocks, focus, tags, task-lists, note-folders, events, today) wird die
Anzahl der Abfragen bei 2 und bei 8 Einträgen (mit Schlagwörtern, Listen, Projekten, Unteraufgaben, Meilensteinen,
Zeitblöcken, Ordnern, Fokus) verglichen. Sie ist gleich – kein N+1.

**Bundle:** Der Notizbereich mit dem TipTap-Editor lädt erst, wenn der Reiter Notizen offen ist (`@defer (on immediate)`
in `organization.html`, `import type` für die Typen):

| Chunk | vorher (roh / übertragen) | nachher (roh / übertragen) |
| --- | --- | --- |
| organization | 891 kB / 194 kB | 412 kB / 74 kB |
| org-notes (neu, nur bei Bedarf) | – | 474 kB / 125 kB |

Wer Übersicht, Kalender, Aufgaben oder Projekte öffnet, lädt rund 120 kB weniger. Das Start-Bundle bleibt bei 429 kB
(Budget-Warnung 512 kB).

## 4. Demo-Daten

- Besetzung einheitlich (Sophie, Max, Lena, Jonas; `DESIGN_SYSTEM.md` › Demo-Besetzung). „Geburtstag Emma“ und „Abendessen
  bei Oma“ sind Termintitel, keine Kontopersonen – bewusst unverändert.
- Alle Planner-Demo-Daten rechnen relativ zu heute (kein festes Datum in `demo-organization-api.ts` und den
  Demo-Verknüpfungen).
- Sichtprüfung: Notizen (Liste, Editor) am Rechner hell, Projekte bei 375 px dunkel.

## 5. Offene Punkte – unverändert, für Phase 11

Die Liste in `04-overview.md` § 6 bleibt gültig (Erinnerungen werden nicht versendet, Unteraufgaben/Listen/Schlagwörter
nicht in der Übersicht, archivierte Notizen nicht in der Liste, Fokus nur über Herausnehmen umsortieren, Kopfkarte
weiter `--organization-fill`, globales Dashboard kennt den Tagesfokus nicht).

## 6. Bewusst nicht in Phase 10

- keine neuen Funktionen (die Finanz- und Landing-Specs aus § 1 wurden am 12.12.2026 als eigene Aufgabe nachgezogen);
- keine Änderung an Marke, Farben oder Tokens;
- keine Release-Notiz und kein finaler Doku-Abgleich (Phase 11).

## 7. Ergebnisse der Läufe (11.12.2026)

- Backend: `pytest -q` 2133 bestanden (inkl. 12 neue Abfragezahl-Tests); `manage.py check` ohne Befund;
  `makemigrations --check --dry-run` „No changes detected“.
- Frontend: `check:architecture`, `check:brand`, `check:docs` ohne Befund; `ng test` 938/938 (127 Dateien); `ng build`
  sauber (Start 428,6 kB, organization 411,6 kB, org-notes 473,8 kB).
- Playwright gesamt (chromium + mobile-safari), 11.12.: 748 bestanden, 18 übersprungen, 31 rot (29 vor dem Planner rot,
  2 nur unter Last). Nach dem Nachziehen am 12.12. (§ 1), geprüft in einem eigenen Worktree mit HEAD plus nur diesen
  Änderungen: **797 bestanden, 18 übersprungen, 0 rot**; `ng test` dort 954/954, `ng build` sauber.
- Planner-Specs (chromium, 12 Dateien inkl. `dark-mode-a11y`): 150/151, der eine Fehler (Datumsleiste) ist behoben, danach
  `planner-catalog` 21/21 bei dreifacher Wiederholung; `planner-a11y` 48/48.
- Sichtprüfung im Browser: Notizen am Rechner hell (Liste und Editor nachgeladen), Projekte bei 375 px dunkel.
