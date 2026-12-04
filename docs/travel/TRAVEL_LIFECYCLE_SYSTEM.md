# Lumiknot Travel — Lebenszyklus einer Reise

Stand 04.12.2026 · verbindlich. Fachliche Zustände, woher sie kommen, und was sie in Aktionen, Erinnerungen und der
Übersicht bewirken. Erlaubte Wechsel und ihre Regeln: `docs/travel/TRAVEL_STATUS_TRANSITIONS.md`.

Code: Backend `backend/reisen/lifecycle.py` (die einzige Stelle für Statusregeln), Frontend-Spiegel
`frontend/src/app/features/travel/shared/trip-lifecycle.ts`. Beide werden gegen dieselbe Tabelle getestet
(`reisen/test_lifecycle.py`, `shared/trip-lifecycle.spec.ts`).

---

## 1. Fünf fachliche Zustände

| Zustand (`lifecycle`) | Bedeutung | Oberfläche |
|---|---|---|
| `draft` | Entwurf ohne festen Zeitraum (E5) | „Entwurf“, unter Meine Reisen › Entwürfe ohne Termin |
| `planned` | Zeitraum steht, die Reise hat noch nicht begonnen | Status „In Planung“ oder „Bestätigt“ |
| `ongoing` | der erste Tag hat begonnen, der letzte ist noch nicht vorbei | „Unterwegs · Tag 2 von 4“ |
| `completed` | vorbei: per Hand abgeschlossen oder per Kalender | „Abgeschlossen“ bzw. „Vorbei“ |
| `cancelled` | storniert | „Abgesagt“ (seit V1 das Wort der Oberfläche für storniert) |

## 2. Zwei Ebenen: Entscheidung und Kalender

Gespeichert wird **nur, was eine Person entschieden hat** (`Trip.status`):

| gespeichert | Entscheidung |
|---|---|
| `DRAFT` | Idee ohne Zeitraum |
| `PLANNED` | geplant |
| `CONFIRMED` | geplant und bestätigt (Buchungen stehen) – eine Spielart von *geplant*, kein eigener Zustand |
| `DONE` | bewusst abgeschlossen, auch vorzeitig |
| `CANCELLED` | bewusst storniert |

Der fachliche Zustand wird bei jedem Lesen **abgeleitet**, nie gespeichert:

```
DRAFT oder kein Zeitraum   → draft
CANCELLED                  → cancelled      (Entscheidung gewinnt immer)
DONE                       → completed      (Entscheidung gewinnt immer, auch vor dem geplanten Ende)
PLANNED/CONFIRMED:
  letzter Tag vorbei       → completed      (Kalender)
  erster Tag begonnen      → ongoing        (Kalender)
  sonst                    → planned
```

Folgen dieser Trennung:

- **Kein Hintergrundprozess schreibt einen Status.** Kein Job setzt Reisen auf „laufend“ oder „abgeschlossen“. Darum
  kann keiner eine manuelle Entscheidung überschreiben, und keiner kann ausfallen und alte Zustände hinterlassen.
- **Zeitbasierte Vorschläge** sind die Ableitung selbst plus die eine passende Aktion in der Übersicht (§ 4): Läuft
  die Reise, schlägt Lumiknot „Reise beenden“ vor. Entscheiden muss die Person.
- **Geänderter Zeitraum:** Der Zustand folgt sofort, ohne dass etwas gespeichert wird. Ein bestätigter Termin, der auf
  heute vorgezogen wird, ist sofort *laufend* und bleibt *bestätigt*.
- **API:** `GET trips/` und `trips/<id>/` liefern zusätzlich `lifecycle`, `lifecycle_manual` (Abschluss oder Storno
  per Hand) und `allowed_statuses` (was jetzt wählbar ist). Alle drei sind nur lesbar und kommen nur hinzu.

## 3. Zeit, Zeitzonen, eintägige Reisen

- Ein Tag zählt ganz: Eine eintägige Reise ist am Reisetag *laufend* und ab dem Folgetag *abgeschlossen*.
- „Heute“ gibt es zweimal: am Wohnort (Backend `TIME_ZONE`, Frontend das Gerät) und am Ziel (`Trip.timezone`).
  - **laufend**, sobald der erste Tag an **einem** der beiden Orte begonnen hat;
  - **abgeschlossen**, erst wenn der letzte Tag an **beiden** Orten vorbei ist.

  Wer nach Tokio fliegt, ist dort schon unterwegs, auch wenn zu Hause noch der Vortag ist. Wer auf Hawaii den letzten
  Abend verbringt, ist nicht „vorbei“, nur weil in Berlin schon Mitternacht war.
- Ohne oder mit ungültiger Zielzone gilt nur der Wohnort.
- Reisen ohne festes Datum sind Entwürfe. Sie haben keinen Kalender-Zustand, bekommen keine Erinnerungen und werden
  erst über „Zeitraum festlegen“ zu geplanten Reisen.

## 4. Was der Zustand steuert

### 4.1 Übersicht einer Reise (`overview/trip-overview`)

| Zustand | vorn | ausgeblendet | Aktion (nur `OWNER`) |
|---|---|---|---|
| `planned` | „Bis zur Abreise“ (Aufgaben bis zur Abreise-Marke), Packliste, Budget, Mitreisende; Bordkarten bei Flugreisen oben | – | – |
| `ongoing` | **Heute unterwegs** (Programm und Buchungen des Tages in Ortszeit, „Heute Nacht“ mit der Unterkunft), **Bordkarten oben**, offene Aufgaben, Budget | Packliste | „Reise beenden“ |
| `completed` | **Rückblick**: Zeitraum, *tatsächlich ausgegeben* gegenüber geplant, Notiz als persönliche Erinnerung mit „Notiz ergänzen“; Kachel „Ausgaben“ | Vorbereitung, Packliste, Bordkarten, Hinweis auf fehlende Stornofrist | „Abschluss zurücknehmen“ (nur, solange der Kalender die Reise nicht ohnehin als vorbei führt) |
| `cancelled` | „Abgesagte Reise“ mit Zeitraum und Notiz | wie `completed`, ohne Ausgaben-Vergleich | „Wieder aufnehmen“ (nur, solange sie nicht vorbei ist) |

Das Statusfeld im Reise-Dialog bietet nur an, was jetzt erlaubt ist (`allowed_statuses`).

### 4.2 Erinnerungen und „Heute“

Zentrale Abfrage `lifecycle.reminder_trips(queryset, today)`: nur `PLANNED`/`CONFIRMED` mit Ende ≥ heute.

| Stelle | Regel |
|---|---|
| Push „Check-in offen“, „Abflug in 3 Stunden“ (`push_reminders`) | nur Reisen mit offener Entscheidung; vorzeitig beendete und stornierte nie |
| Push „Morgen geht’s los“ | nur offene Reisen, deren erster Tag morgen ist |
| Startseite „Heute“ und E-Mail-Zusammenfassung (`connections/today`) | Reisen, fällige Reiseaufgaben und Programmpunkte nur von offenen Reisen; eine vergangene Reise meldet keine überfälligen Vorbereitungsaufgaben mehr |
| Vorschläge zu Reisen (`connections/suggestions`) | nur offene Reisen (`OPEN_STATUSES`) |
| Abwesenheit im Haushalt (`connections/auto_links`) | endet mit Storno oder vorzeitigem Abschluss |
| Offline-Kopie (Frontend) | nur offene Reisen; stornierte oder vorzeitig beendete Kopien verfallen sofort |

### 4.3 Listen

- Meine Reisen (`?scope=`): `upcoming` = geplant oder laufend, `past` = abgeschlossen (per Hand oder Kalender),
  `cancelled` = storniert. Eine vorzeitig beendete Reise steht unter „Vergangen“.
- Reisen-Übersicht: Die Fokus-Reise ist nur eine offene Reise.

## 5. Entscheidungen

| # | Entscheidung | Grund |
|---|---|---|
| L1 | `ongoing` und der Kalender-Abschluss werden abgeleitet, nicht gespeichert | kein Job, der Entscheidungen überschreibt oder ausfällt; kein Widerspruch zwischen Feld und Datum möglich |
| L2 | `CONFIRMED` bleibt als Spielart von *geplant* | bestehende Daten und Oberfläche unverändert; keine Datenmigration |
| L3 | vorzeitiges Beenden lässt den Zeitraum stehen | der geplante Zeitraum ist Teil der Geschichte; Erinnerungen enden über den Status; nichts wird stillschweigend umgeschrieben |
| L4 | Wiederaufnahme nach Storno nur für nicht vergangene Reisen, sonst zusammen mit einem neuen Zeitraum | eine „geplante“ Reise in der Vergangenheit wäre ein Widerspruch |
| L5 | Abschluss zurücknehmen ist immer erlaubt | Irrtum korrigieren; danach entscheidet wieder der Kalender |
| L6 | keine neue Migration, keine Datenänderung | alle bestehenden Werte haben eine eindeutige Bedeutung |
