# Lumiknot Home – Aufgaben & Routinen (Home Phase 04)

> Stand 12.12.2026. Fachregeln: [HOME_RECURRENCE_RULES.md](HOME_RECURRENCE_RULES.md),
> Erinnerungen: [HOME_REMINDER_BEHAVIOR.md](HOME_REMINDER_BEHAVIOR.md). Aufgebaut auf dem bestehenden Modell
> `haushalt.Task` / `TaskCompletion` (additive Migrationen `haushalt 0014/0015`, `core 0028`). Nichts Bestehendes wurde
> ersetzt: Rotation, Last, Serie, Pause, „Heute“, Verbindungen und Demo arbeiten weiter.

## 1. Funktionsumfang

| Bedarf | Umsetzung |
|---|---|
| Anlegen, Bearbeiten, Löschen | Formular `shared/task-form.ts` (eines für Aufgaben und Routinen; seit Home Phase 09 in `household/shared/`, weil auch die Übersicht es nutzt) |
| Archivieren / Wiederherstellen | Zeilenmenü; Archiv unter „Erledigt“ |
| Titel, Beschreibung | wie bisher (Beschreibung unter „Mehr Angaben“) |
| Raum, Kategorie | Raum aus den Stammdaten; **Kategorie** neu: Bereich `aufgabe`, Startkategorien Reinigung · Wäsche · Haushaltsorganisation (beim Anlegen des Haushalts bzw. per Migration 0015, frei änderbar unter Einstellungen › Stammdaten) |
| Priorität, Fälligkeit, Uhrzeit | wie bisher |
| Erinnerung | Auswahl unter „Mehr Angaben“, braucht ein Datum |
| Einmalig / wiederkehrend | „Wie oft?“: Einmalig, Täglich, Wöchentlich, An bestimmten Wochentagen, Monatlich, Jährlich, Alle X Tage/Wochen/Monate, Nach dem Erledigen … |
| Erledigen / Rückgängig | Haken, danach „Rückgängig“ in der Meldung (jetzt auch bei Routinen) |
| Verschieben, Überspringen, Pausieren | Zeilenmenü „…“ |
| Verlauf | Zeilenmenü › Verlauf (erledigt/übersprungen, von wem, welcher Termin) |
| Eigene Routinen (Reinigung, Wäsche, Organisation, eigene) | Routine + Kategorie; eigene Kategorien in den Stammdaten |

## 2. Ansichten (Reiter Aufgaben & Routinen)

| Ansicht | Inhalt |
|---|---|
| Heute | heute fällig |
| **Anstehend** (Standard) | alles Offene, nach Tag gruppiert (Überfällig, Heute, Morgen, Diese Woche, Später, Ohne Datum). Früher „Alle“; `?ansicht=alle` leitet weiter. |
| Überfällig | Fälligkeit vor heute |
| Routinen | wiederkehrende Aufgaben mit „Wer macht wie viel“ und Pausierten (bestehender `routines-tab`) |
| Erledigt | erledigte einmalige Aufgaben (Wieder öffnen) und archivierte Aufgaben (Wiederherstellen) |

Darüber: Suche (Titel, Beschreibung, Raum, Person, Kategorie), Filter Raum und Kategorie, Sortierung nach Fälligkeit (gruppiert), Priorität oder Titel (ungruppiert). Pausierte Routinen erscheinen nur unter „Routinen“.

Erledigen braucht einen Klick, Rückgängig einen weiteren. Verschieben auf morgen oder eine Woche später und Überspringen brauchen zwei Klicks (Menü, Eintrag).

## 3. Backend

| Teil | Datei |
|---|---|
| Modell (Modus, Regel, Start, regulärer Termin, Kategorie, Archiv, Erinnerung; Verlauf mit Art und Vorher-Stand) | `haushalt/models.py`, Migrationen `0014_aufgaben_routinen`, `0015_aufgaben_routinen_bestand` (bestehende Routinen → „Nach Kalender“) |
| Regeln | `haushalt/recurrence.py` |
| Zustandswechsel (transaktionssicher, idempotent) | `haushalt/services.py` (`complete_task`, `skip_task`, `postpone_task`, `undo_completion`, `resume_date`, `history`) |
| API | `haushalt/views.py` `TaskViewSet`: `erledigt`, `ueberspringen`, `verschieben`, `rueckgaengig`, `wieder-oeffnen`, `verlauf`; `?status=open|done|archived|all` |
| Validierung | `haushalt/serializers.py` `TaskSerializer` (Modus/Intervall/Regel, Kategorie nur Bereich `aufgabe` und eigener Haushalt, Erinnerung braucht Datum) |
| Erinnerungen | `haushalt/reminders.py`, `haushalt/public.py`, Push-Thema `household` in `core/push_views.py` |
| Berechtigung | unverändert `HouseholdScopedPermission`: fremde Haushalte → 404, Kind-Konten dürfen Aufgaben abhaken und überspringen wie bisher |

## 4. Frontend

| Teil | Datei |
|---|---|
| Typen, API | `data/household-api.service.ts` |
| Datenquelle echt/Demo (gleiches Verhalten) | `data/real-household-data-provider.ts`, `data/demo-household-data-provider.ts` |
| Regeln, Beschriftung, Vorschau | `shared/recurrence-logic.ts` |
| Liste, Ansichten, Filter, Zeilenmenü, Verlauf, Archiv | `tasks/tasks-tab.ts/.html/.scss` |
| Formular mit Wochentagen, „Nach dem Erledigen“, Vorschau, Kategorie, Erinnerung | `shared/task-form.ts/.html/.scss` |
| Push-Schalter „Haushalt“ | `features/profile/push-settings.ts` |

## 5. Umsetzungsstand

| Teil | Stand |
|---|---|
| Einmalige Aufgaben, beide Wiederholungsmodelle, Grenzfälle | ✅ |
| Erledigen/Rückgängig/Überspringen/Verschieben/Pausieren/Archivieren, Verlauf | ✅ |
| Kategorien für Aufgaben | ✅ |
| Erinnerungen über Web Push, Thema „Haushalt“ | ✅ (Zustellung braucht VAPID-Schlüssel und den Push-Timer im Betrieb) |
| Ansichten, Suche, Filter, Sortierung | ✅ |
| Monatsregeln mit Wochentag („jeden 1. Montag“) im Formular | ⏳ API und Regeln können es (`rrule`), das Formular bietet nur Wochentage an |
| Verlauf als Gesamtansicht über alle Routinen | ⏳ Verlauf je Aufgabe |

## 6. Testmatrix

| Prüfung | Test |
|---|---|
| Monatsende, Schaltjahr, Parität „jede 2. Woche“, 1. des Monats, letzter Freitag, Sommerzeit, Erledigung + Monate, Regelprüfung, begrenzte Vorschau | `backend/haushalt/test_aufgaben_routinen.py`, `shared/recurrence-logic.spec.ts` |
| Kalender: verspätet erledigt verschiebt nicht, verpasste Termine nicht nachgeholt | `test_aufgaben_routinen.py` |
| Erledigung zählt ab Erledigungstag | `test_aufgaben_routinen.py`, `household.spec.ts` (Demo) |
| Doppelte Erledigung zählt einmal (Dienst und API) | `test_aufgaben_routinen.py`, `household.spec.ts` |
| Rückgängig: Termin, Serie, Rotation, „zuletzt erledigt“; nur jüngster Eintrag; 409 nach Änderung | `test_aufgaben_routinen.py`, `household.spec.ts`, `haushalt-routinen-phase04.spec.ts` |
| Überspringen, Verschieben (Rhythmus bleibt), Pause/Fortsetzen ohne Nachholen, Archiv | `test_aufgaben_routinen.py`, `household.spec.ts`, `haushalt-routinen-phase04.spec.ts` |
| Anlegen mit Wochenregel/Kategorie/Erinnerung, Validierungsfehler, Wechsel Regel → Erledigung | `test_aufgaben_routinen.py`, `haushalt-routinen-phase04.spec.ts` |
| Haushaltsgrenze (fremd → 404 für alle neuen Aktionen), Kategorie aus fremdem Haushalt/Bereich abgelehnt | `test_aufgaben_routinen.py` |
| Bestandsmigration → „Nach Kalender“ | `test_aufgaben_routinen.py` |
| Erinnerung: zuständige Person genau einmal, ohne Zuständige an Setzende, Thema aus, erledigt/pausiert/archiviert/kein Mitglied, Rotation, Sommerzeit, Push aus | `test_aufgaben_routinen.py` |
| Push-Thema „household“ lesen/schalten | `test_aufgaben_routinen.py` |
| Ansichten, Filter, Sortierung, Zeilenmenü, Verlauf, axe hell/dunkel 390 px | `haushalt-routinen-phase04.spec.ts`, `haushalt-aufgaben.spec.ts` |
| Bleibt nach Neuladen und erneutem Anmelden | `e2e-fullstack/haushalt-routinen.spec.ts` |
