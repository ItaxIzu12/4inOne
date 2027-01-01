# Planner Phase 05 – Persönlicher Kalender

Stand 10.12.2026. Grundlage: `00-masterprompt.md`, `02-backend-architecture.md` (Wiederholung, Ausnahmen, Erinnerungen,
Zeitzonen), `03-design-system.md`, `04-overview.md`. Der Kalender ist der zweite Reiter der Organisation
(`/organisation?tab=calendar`). Phase 05 baut ihn zu einem vollwertigen persönlichen Kalender aus: Zeitraster, Agenda,
Filter, Serien mit „nur dieser / dieser und folgende / alle“, eigene Wiederholungsregeln, Zeitzonen, Erinnerungen per
Push und ICS-Export. Es gibt **keine** Pflichtanbindung an Google oder Microsoft.

Code:

- Frontend `frontend/src/app/features/organization/calendar/` – `org-calendar.*` (Ansichten, Navigation, Filter),
  `org-time-grid.*` (Zeitraster Tag/Woche), `org-recurrence-editor.*` (eigene Wiederholung), `org-reminder-picker.*`
  (Erinnerungen); Logik ohne Angular in `shared/calendar-logic.ts` und `shared/event-form-logic.ts`; Demo-Wiederholung in
  `shared/organization-logic.ts` (`expandEvents`); Formular und Serienbearbeitung in `organization.ts`.
- Backend `backend/organisation/` – `services.py` (Vorkommen, Serien teilen, Erinnerungszeitpunkt),
  `reminder_push.py` (fällige Erinnerungen verschicken), `ics_export.py`, `views.py`; Wiederholungsregeln in
  `backend/core/rrule.py`; Einstellungen in `core.UserPreference` (`week_start`, `push_calendar`).

## 1. Ansichten und Navigation

| Ansicht | Rechner (> 760 px) | Handy (≤ 760 px) |
|---|---|---|
| **Tag** | Zeitraster mit einer Spalte, ganztägige Zeile oben, Jetzt-Linie | **Startansicht**: Wochenstreifen (7 Tage, 44 px hoch) + Tagesagenda |
| **Woche** | Zeitraster mit 7 Spalten (Startansicht am Rechner) | Wochenstreifen + Agenda der Woche nach Tagen |
| **Monat** | Monatsraster (6 Wochen), mehrtägige Einträge als Balken | Monatsraster mit Punkten, darunter die Tagesagenda |
| **Agenda** | die nächsten 30 Tage als Liste nach Tagen | dasselbe |

- **Heute / zurück**: der Knopf springt je nach Ansicht auf den heutigen Tag, die Woche, den Monat bzw. „Ab heute“.
- **Vor / zurück** um einen Tag, eine Woche, einen Monat oder 30 Tage; **Datumssprung** über den globalen
  `app-date-picker`.
- **Wochenbeginn** einstellbar unter Profil › „Woche beginnt am“ (Montag · Samstag · Sonntag, `week_start`, Standard
  Montag). Wochenraster, Streifen, Monatsraster und Wochentagsnamen folgen ihm.
- **Filter** (Knopf „Filter“, Zähler „n aktiv“): Kategorien (Arbeit, Familie, Gesundheit, Freizeit, Sport, Sonstiges)
  und Herkunft (Eigene · Geteilt/gemeinsam · Aus Bereichen · Abos). Filter blenden nur aus; „Alle wieder zeigen“
  setzt zurück. Bleibt nach dem Filtern nichts übrig, erklärt ein eigener Leerzustand, dass Filter aktiv sind.
- Der bestehende Kalenderfilter (Alle · Nur meine · gemeinsame Kalender · „Kalender von …“) bleibt unverändert davor.

### Zeitraster

48 px je Stunde, beim Öffnen auf 07:00 gescrollt. Überschneidende Termine stehen nebeneinander (Spalten je Gruppe,
`layoutDay`), Termine ohne Ende sind 30 Minuten hoch, Termine über Mitternacht werden am Tagesrand abgeschnitten und
markiert (`is-cut-top` / `is-cut-bottom`). Kategoriefarbe als Tönung mit Kante (bestehende `--cat-*`-Farben).

- **Klick in eine freie Stelle** öffnet „Termin hinzufügen“ zur angeklickten Viertelstunde, eine Stunde lang.
- **Klick auf einen Termin** öffnet ihn (Tastatur: Tab + Enter). Abgeleitete Einträge und Abos öffnen ihre Quelle.
- **Ziehen** (Maus, Stift, Finger) verschiebt in 15-Minuten-Schritten, in der Woche auch auf einen anderen Tag.
  Nur für **eigene, einzelne, zeitgebundene, änderbare** Termine (`canDrag`), weil nur dort eindeutig ist, was
  verschoben wird. Serien, ganztägige, geteilte, abgeleitete und abonnierte Termine ändert man über das Formular. Das
  Verschieben ist optimistisch, wird mit `version` gespeichert (409 bei paralleler Änderung → zurück + Hinweis) und
  mit „„Titel“ verschoben.“ bestätigt.
- Vorgelesen wird zuerst der sichtbare Titel, danach Zeit, „überschneidet sich …“ und „bearbeiten“ bzw.
  „Quelle öffnen“ (WCAG 2.5.3).

## 2. Termine anlegen und bearbeiten

Formular (bestehender `app-modal-form`, am Handy als Blatt): Titel, Beschreibung, Beginn/Ende (Datum und Uhrzeit),
ganztägig, mehrtägig, Ort, Kategorie, **Zeitzone**, Wiederholung, **Erinnerungen**, Sichtbarkeit (bestehend) und
Verknüpfungen (bestehend, optional).

- **Zeitzone**: standardmäßig die des Geräts, ausgeblendet hinter „Zeitzone ändern“. Bei einer anderen Zone als der
  des Geräts zeigt das Formular einen Hinweis. Uhrzeiten werden in der Zone des Termins eingegeben und angezeigt.
- **Überschneidung**: liegt der Termin über einem anderen (ganztägige ausgenommen), nennt ein leiser Hinweis die
  betroffenen Termine. Speichern bleibt möglich.
- **Prüfung**: Ende vor Beginn, Enddatum vor Startdatum und ungültige Regeln werden im Formular gemeldet
  (`eventTimes`, `draftError`) **und** auf dem Server abgelehnt (Serializer, `core/rrule.py`). Termine über
  Mitternacht sind erlaubt.

## 3. Wiederholung

Einfache Wiederholung: täglich, wöchentlich, monatlich, jährlich. **„Eigene …“** öffnet den Regel-Editor:

- alle *n* Tage/Wochen/Monate/Jahre (1–99);
- bei Wochen Wochentage als Umschalter (mindestens einer);
- Ende: nie · am Datum (`UNTIL`, 23:59:59 UTC des Tages) · nach *n* Terminen (`COUNT`, höchstens 1000);
- Zusammenfassung in Worten („alle 2 Wochen am Mo, Mi · 6×“) bzw. Fehler als `role=alert`.

Gespeichert wird eine RRULE (`recurrence: 'custom'`, `rrule: 'FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE;COUNT=6'`) in der
Architektur aus Phase 02 (`core/rrule.py`, `services.occurrences_for_event`). Regeln, die der Editor nicht darstellen
kann (z. B. `BYDAY=2TU` aus einem ICS-Import), bleiben unverändert erhalten und werden als „eigene Wiederholung“
beschrieben.

**Jährlich am 29. Februar:** die einfache Regel „jährlich“ fällt in Nicht-Schaltjahren auf den 28. Februar
(Entscheidung Phase 02); eine eigene Regel `FREQ=YEARLY` überspringt diese Jahre (RFC 5545).

### Serien bearbeiten

Beim Öffnen eines Vorkommens fragt das Formular „Wiederholender Termin – ändern für“:

| Auswahl | Speichern | Löschen |
|---|---|---|
| **Nur dieser Termin** | Ausnahme (`EventException`, RECURRENCE-ID) mit geänderter Zeit, Titel, Ort, Beschreibung | Ausnahme „abgesagt“ (EXDATE) |
| **Dieser und folgende** | Serie wird am Vorkommen geteilt (`POST events/{id}/split/`): alte Serie endet davor, neue beginnt mit den Änderungen; Erinnerungen werden mitkopiert | teilen, dann die neue Serie löschen |
| **Alle Termine** | die Serie selbst; eine geänderte Uhrzeit oder ein anderer Tag wird auf den Serienbeginn übertragen (`seriesTimes`, gleiche Ortszeit auch über die Zeitumstellung) | die ganze Serie samt Ausnahmen |

Ist das Vorkommen das erste der Serie, wirkt „dieser und folgende“ wie „alle“. Hat das Vorkommen schon eine Ausnahme,
ist „nur dieser Termin“ vorgewählt. Bei „nur dieser Termin“ sind Wiederholung und Kategorie ausgeblendet (sie gelten
für die Serie).

Mit `navigationV3` (01.01.2027) ist immer „nur dieser Termin“ vorgewählt, damit eine kleine Änderung nicht die ganze Serie trifft.
Die Auswahl nennt den Tag („Nur Montag, 21. Dezember“); Speichern und Löschen wirken wie in der Tabelle.

## 4. Zeitzonen und Kalenderlogik

- **Speichern**: zeitgebundene Termine als UTC (`starts_at`, `ends_at`) plus IANA-Zone (`timezone`). Serien werden in
  der Zone des Termins entfaltet: ein wöchentlicher Termin um 10:00 Europe/Berlin bleibt auch nach der Zeitumstellung um
  10:00 Ortszeit (in UTC verschiebt er sich um eine Stunde).
- **Ganztägige Termine** speichern reine Daten (`start_date`, `end_date` inklusiv; in ICS exklusiv). Sie verschieben
  sich zwischen Zonen **nicht** – der 24.12. bleibt der 24.12., egal wo man ist (Test für mehrere Zonen).
- **Zeitumstellung**: eine Uhrzeit in der Frühjahrslücke (z. B. 02:30 am 28.03.2027 in Berlin) gilt als die Zeit
  danach (03:30 MESZ), eine doppelte Stunde im Herbst als die erste – im Frontend (`zonedToIso`) wie im Backend.
- **Reisen zwischen Zonen**: Termine zeigen sich in der Zone des Geräts an der richtigen Stelle; im Formular stehen sie
  in ihrer eigenen Zone, damit „10:00 in New York“ beim Bearbeiten 10:00 bleibt.
- **Grenzen**: Monats- und Jahreswechsel, Schaltjahre (29.02.), Monatsende (eigene Regel `BYMONTHDAY=-1`: 31.01., 28.02.,
  31.03.) und Termine über Mitternacht sind getestet. Abfragen sind auf 400 Tage begrenzt, Serien auf 1000
  Vorkommen je Abfrage.

## 5. Erinnerungen

Vorlaufzeiten als Chips: zum Beginn · 10 Min. · 30 Min. · 1 Std. · 1 Tag · 1 Woche vorher (mehrere möglich). Ganztägige
Termine erinnern um **9:00 Uhr in der Zone des Termins** am Tag bzw. am Vortag (`ALL_DAY_REMINDER_AT`).

- **Kanal**: Web Push über die bestehende Architektur (`core.webpush`, `core.push_delivery.deliver`). Neues Thema
  „Termin-Erinnerungen“ (`push_calendar`) unter Profil › Push-Mitteilungen.
- Das Formular zeigt **nur Kanäle, die wirklich funktionieren**: ist Push auf dem Server nicht eingerichtet, kein Gerät
  angemeldet oder das Thema aus, erklärt ein Hinweis mit Link zu den Einstellungen, dass Erinnerungen gespeichert, aber
  nicht zugestellt werden. In der Demo wird nichts verschickt.
- **Versand**: `manage.py send_push_notifications` (alle 5 Minuten, wie bisher für Reisen) ruft zusätzlich
  `organisation.public.send_due_calendar_reminders` auf. Fällig ist eine Erinnerung, wenn ihr Zeitpunkt in den letzten
  30 Minuten liegt. Text z. B. „heute um 10:00 Uhr · Praxis Dr. Weber“, Link öffnet den Termin.
- **Keine Doppelten**: jede Zustellung wird als `PushDelivery` (Schlüssel `cal:<reminder>:<zeitpunkt>`, eindeutig je
  Nutzer) vermerkt; parallele oder wiederholte Läufe schicken nichts doppelt.
- **Änderungen**: verschobene Termine erinnern zur neuen Zeit (Zeitpunkt wird bei jedem Lauf neu berechnet), gelöschte
  und abgesagte Vorkommen gar nicht, geänderte Vorkommen mit ihrem eigenen Titel und Ort. Wer einen gemeinsamen Kalender
  verlassen hat, bekommt keine Erinnerungen mehr (Sichtbarkeit wird je Lauf geprüft).

## 6. Erweiterbarkeit: ICS und Kalenderanbindung

- **Export**: „Als ICS-Datei exportieren“ unter dem Kalender lädt `GET /api/v1/organisation/events/export/` als
  `lumiknot-kalender-JJJJ-MM-TT.ics` herunter – **nur eigene Termine**, keine geteilten oder abgeleiteten. Einzeltermine in UTC, Serien mit `TZID` und
  Ortszeit, ganztägige als `VALUE=DATE`, abgesagte Vorkommen als `EXDATE`, geänderte als eigenes `VEVENT` mit
  `RECURRENCE-ID`. Gedrosselt wie der Import.
- **Import** (bestehend, ICS-Datei) und **Abos** (bestehend, nur lesend) bleiben unverändert.
- **Anbindung an externe Kalender** (Google, Microsoft, CalDAV) ist vorbereitet, aber **nicht gebaut**: Termine tragen
  eine stabile ID, `version` und RRULE/EXDATE/RECURRENCE-ID im ICS-Modell, sodass ein späterer Abgleich darauf aufsetzen
  kann. Ein Bau braucht eine eigene Freigabe (externer Dienst, `AGENTS.md` § 1).

## 7. Grenzen (bewusst)

- ICS-Export ohne `VTIMEZONE`-Blöcke: die meisten Programme kennen IANA-Namen; strenge Leser könnten Serien in UTC zeigen.
- Ganztägige Ausnahme „nur dieser Termin“ ändert Titel, Ort und Beschreibung, nicht das Datum.
- Ziehen nur für eigene Einzeltermine mit Uhrzeit (siehe § 1); kein Ziehen der Dauer (Größe ändern) – Ende über das
  Formular.
- Erinnerungen nur per Web Push; keine E-Mail, keine Erinnerungen in der Nur-Ansehen-Ansicht fremder Termine.
- Aufgaben-Erinnerungen verschickt seit Phase 06 derselbe Lauf (`docs/planner/06-tasks.md` § 6).

## 8. Tests (10.12.2026)

| Ebene | Datei | Inhalt |
|---|---|---|
| Backend | `backend/organisation/test_planner_calendar.py` (19) | Erinnerungsfenster und keine Doppelten, Text und Link, verschobene/gelöschte Termine, Serien mit Ausnahmen, Zeitumstellung, ganztägig um 9 Uhr, Thema aus / kein Gerät / Kalender verlassen, Push nicht eingerichtet, Befehl, Teilen kopiert Erinnerungen, ICS (nur eigene, TZID/EXDATE/RECURRENCE-ID, ganztägig exklusives Ende, Zeilenumbruch, Anmeldung), Wochenbeginn, Serverprüfung, Schalttag und Monatsende, ganztägig in jeder Zone gleich |
| Unit | `shared/calendar-logic.spec.ts`, `shared/event-form-logic.spec.ts` (23) | Wochenbeginn, Monatsraster im Schaltjahr, RRULE hin und zurück, Validierung, eigene Regeln und Ausnahmen in der Demo, Überschneidungs-Spalten, Mitternacht, Filter, Zeitzonen inkl. Frühjahrslücke und doppelter Stunde, Formularzeiten, Serie über die Zeitumstellung verschieben, Erinnerungs-Differenz |
| Komponente | `calendar/org-time-grid.spec.ts` (6) | Position im Raster, Überschneidung, Tastatur, Ziehen um 1,5 Std., Klick in freie Viertelstunde, Regel-Editor, Erinnerungs-Chips |
| E2E | `frontend/e2e/planner-calendar.spec.ts` (8) | Anlegen per Klick ins Raster, Ziehen, Serie „nur dieser“ ändern und absagen, eigene Regel über den Jahreswechsel, Agenda/Filter/Sprung, Handy-Tagesansicht, axe bei 390 und 1440 px in allen Ansichten und im Formular |
| E2E | `frontend/e2e/organisation.spec.ts` | angepasst: am Handy startet der Kalender mit **Tag** statt Woche |

Ergebnisse: siehe Abschlussbericht der Phase (Backend-Suite, Frontend-Suite, Build, Architektur-, Marken- und
Dokumentprüfung, Playwright chromium).

## 9. Bewusst unverändert

Kalenderfilter, gemeinsame Kalender und Freigaben, Abos, ICS-Import, Tagesblatt, abgeleitete Einträge aus anderen
Bereichen, Monatsbalken und Kategoriefarben bleiben wie sie waren. Kein neues Token, keine neue Bibliothek.
