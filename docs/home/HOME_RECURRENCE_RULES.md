# Lumiknot Home – Wiederholungsregeln (Home Phase 04)

> Verbindlich seit 12.12.2026. Code: `backend/haushalt/recurrence.py` (reine Funktionen), `backend/haushalt/services.py`
> (Zustandswechsel), `backend/haushalt/serializers.py` (`TaskSerializer._resolve_recurrence`). Frontend-Spiegel nur für
> Beschriftung, Formularvorschau und Demo: `frontend/src/app/features/household/shared/recurrence-logic.ts`.
> Die Regelrechnung selbst ist keine neue Engine: einfache Intervalle über `core/recurrence.py`, Kalenderregeln über
> `core/rrule.py` (dieselbe RFC-5545-Auswertung wie Organisation › Termine).

## 1. Zwei Modelle

| Modell | Feld `recurrence_mode` | Nächster Termin | Beispiel |
|---|---|---|---|
| Einmalig | `''` | – (Erledigen schließt die Aufgabe) | „Winterreifen-Termin vereinbaren“ |
| Nach Kalender | `kalender` | nächster **regulärer** Termin der Regel nach dem späteren von regulärem Termin und heute | jeden Montag, jede 2. Woche samstags, am 1. des Monats, alle 3 Tage |
| Nach Erledigung | `erledigung` | lokaler Erledigungstag + Intervall | 7 Tage nach dem letzten Wischen, 3 Monate nach dem Filterwechsel |

Kalender und Erledigung verhalten sich bei verspätetem Erledigen bewusst verschieden:

- **Kalender:** fällig Di 01.12., erledigt Do 03.12. → nächster Termin Di 08.12. Die Serie verschiebt sich nicht.
- **Erledigung:** fällig 01.12., erledigt 04.12. mit „7 Tage“ → nächster Termin 11.12.

## 2. Speicherung

Eine Zeile je Aufgabe (keine Vorkommen-Datensätze). Deshalb kann nichts doppelt oder unbegrenzt erzeugt werden.

| Feld | Bedeutung |
|---|---|
| `recurrence_days` / `recurrence_months` | Intervall (genau eines). Bei Wochenregeln steht hier der ungefähre Rhythmus (WEEKLY·n → 7·n Tage, MONTHLY·n → n Monate, YEARLY·n → 12·n Monate). So arbeiten Kennzahlen, Serie, Vorschläge und Verbindungen weiter, die nur „alle N Tage/Monate“ kennen. |
| `rrule` | Eigene Kalenderregel (nur bei `kalender`), z. B. `FREQ=WEEKLY;INTERVAL=2;BYDAY=SA`. Erlaubt: FREQ, INTERVAL (1–99), BYDAY (mit Rang wie `1MO`/`-1FR` nur bei MONTHLY/YEARLY), BYMONTHDAY, BYMONTH, BYSETPOS. **Nicht** erlaubt: COUNT, UNTIL. Eine Routine läuft, bis sie pausiert, archiviert oder gelöscht wird. |
| `recurrence_start` | Startpunkt der Kalenderserie. Bestimmt Parität („jede 2. Woche“) und Monatstag. |
| `series_date` | Regulärer Termin des aktuellen Vorkommens (Kalender). Weicht von `due_date` ab, solange ein Vorkommen verschoben ist. |
| `due_date` / `due_time` | Aktuelle Fälligkeit (was Listen, „Heute“ und Erinnerungen nutzen). |

Grenzen: Tage 1–365, Monate 1–24, Vorschau höchstens 12 Termine (`recurrence.MAX_PREVIEW`), Suche höchstens 10 Jahre. Eine Regel ohne Termin in dieser Zeit wird abgelehnt.

Ändert sich im Formular die Regel oder (bei Kalender) das Datum, beginnt die Serie neu ab diesem Datum: `recurrence_start = series_date = due_date`. Bei einer Wochenregel ist das der erste passende Tag ab dem Datum. Verlauf und Kennzahlen bleiben erhalten, denn `TaskCompletion` hängt an der Aufgabe und speichert Titel und Aufwand als Momentaufnahme.

## 3. Grenzfälle

| Fall | Regel |
|---|---|
| Monatsende | Monatsintervalle zählen immer vom Startdatum und werden auf das Monatsende begrenzt: 31.01. → 28./29.02. → 31.03. → 30.04. (keine Drift auf den 28.). |
| Schaltjahr | Jährlich ab 29.02.: in Nicht-Schaltjahren der 28.02., im nächsten Schaltjahr wieder der 29.02. „Erledigung“ + 1 Monat ab 31.01. = 28./29.02. |
| Zeitzone | Alle Kalendertage in `settings.TIME_ZONE` (Europe/Berlin). Der Erledigungstag ist der lokale Tag von `done_at`. |
| Sommerzeit | Termine sind Kalendertage. Für die Regelauswertung gilt intern 12:00 Uhr, damit keine Umstellung einen Tag verschiebt. Erinnerungen siehe `HOME_REMINDER_BEHAVIOR.md`. |
| Verpasste Termine | Werden nicht nachgeholt und nicht als Rückstau angelegt. Nach Wochen ohne Erledigen springt die Kalenderserie beim nächsten Erledigen auf den ersten regulären Termin nach heute. |
| Mehrfaches Erledigen | Zeilensperre (`select_for_update`) und `expected_due`: der Client schickt den Termin mit, den er abhakt. Eine zweite Anfrage für denselben Termin zählt nicht noch einmal und liefert den aktuellen Stand. Auch eine erledigte einmalige Aufgabe zählt nur einmal. |
| Vorzeitig abhaken | Wie bisher (H1): Routinen bis zwei Tage vor dem Termin, nie so früh, dass man sich Erledigungen „vorarbeiten“ könnte. Nur im Frontend begrenzt. Der Server rechnet bei Kalender vom späteren von regulärem Termin und heute. |

## 4. Zustandswechsel

| Aktion | Endpunkt | Wirkung |
|---|---|---|
| Erledigen | `POST aufgaben/{id}/erledigt/` `{due_date}` | Verlaufseintrag `erledigt` mit Vorher-Stand. Routine rückt weiter (Rotation wechselt), einmalige Aufgabe wird erledigt. |
| Überspringen | `POST …/ueberspringen/` `{due_date}` | Nur Routinen. Verlaufseintrag `uebersprungen` (zählt nicht in Last, Woche, Rate, Serie). Kalender: nächster regulärer Termin nach dem aktuellen, frühestens heute. Erledigung: ein Intervall nach dem späteren von Termin und heute. Rotation wechselt. |
| Verschieben | `POST …/verschieben/` `{due_date}` | Nur dieses Vorkommen, heute bis 365 Tage. Kalender: `series_date` bleibt, der Rhythmus auch. Nach dem Erledigen geht es beim nächsten regulären Termin weiter. |
| Rückgängig | `POST …/rueckgaengig/` `{completion_id?}` | Nur der jüngste Verlaufseintrag. Termin, regulärer Termin, Zuständigkeit und „zuletzt erledigt“ wie vorher; der Eintrag verschwindet. 409, wenn ein anderer Eintrag jünger ist, die Aufgabe seitdem geändert wurde oder es eine Erledigung von vor Phase 04 ist (ohne Vorher-Stand). |
| Wieder öffnen | `POST …/wieder-oeffnen/` | Älterer Endpunkt für erledigte einmalige Aufgaben, derselbe Schritt wie Rückgängig. |
| Pausieren / Fortsetzen | `PATCH {is_paused}` | Pausierte Routinen erscheinen nirgends als fällig, lassen sich nicht erledigen und erinnern nicht. Fortsetzen holt nichts nach. Kalender: nächster regulärer Termin ab heute. Erledigung: heute. |
| Archivieren / Wiederherstellen | `PATCH {archived}` | Archivierte Aufgaben fehlen in allen offenen Listen, „Heute“, Verbindungen und Erinnerungen und zählen nicht zum Limit offener Aufgaben. `?status=archived` listet sie. |
| Löschen | `DELETE` | Wie bisher. Der Verlauf bleibt als Momentaufnahme für die Lastanzeige (`task` → NULL). |

Alle Wechsel laufen in einer Transaktion mit gesperrter Zeile.
