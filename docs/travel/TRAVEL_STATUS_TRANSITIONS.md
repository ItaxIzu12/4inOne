# Lumiknot Travel — Statusübergänge

Stand 04.12.2026 · verbindlich. Welche gespeicherten Status (`Trip.status`) ineinander übergehen dürfen und unter
welcher Bedingung. Zustände und Wirkung: `docs/travel/TRAVEL_LIFECYCLE_SYSTEM.md`. Umsetzung:
`reisen/lifecycle.py` (`TRANSITIONS`, `transition_error`), geprüft in `TripSerializer.validate` bei jedem Anlegen und
Ändern, auch wenn sich nur der Zeitraum ändert.

---

## 1. Übergangstabelle

„heute“ = früherer bzw. späterer Tag aus Wohnort und Ziel (`TRAVEL_LIFECYCLE_SYSTEM.md` § 3).

| von ↓ / nach → | `PLANNED` | `CONFIRMED` | `DONE` | `CANCELLED` | `DRAFT` |
|---|---|---|---|---|---|
| neu (anlegen) | ✅ | ✅ | ❌ `create` | ❌ `create` | ❌ (nur `drafts/`) |
| `DRAFT` | ✅ nur über `drafts/<id>/plan/` (Zeitraum entsteht dort) | ❌ | ❌ | ❌ | – |
| `PLANNED` | – | ✅ immer | ✅ ab dem ersten Reisetag | ✅ immer | ❌ |
| `CONFIRMED` | ✅ immer | – | ✅ ab dem ersten Reisetag | ✅ immer | ❌ |
| `DONE` | ✅ immer (Abschluss zurücknehmen) | ✅ immer | – | ❌ | ❌ |
| `CANCELLED` | ✅ wenn das Ende nicht vorbei ist (Wiederaufnahme) | ✅ ebenso | ❌ | – | ❌ |

Unverändert bleiben ist immer erlaubt, solange der Zeitraum nicht widerspricht (§ 2).

## 2. Geschäftsregeln

| Code | Regel | Meldung |
|---|---|---|
| `create` | Eine neue Reise ist geplant oder bestätigt. | „Eine neue Reise ist geplant oder bestätigt – abschließen oder stornieren geht erst danach.“ |
| `draft` | Eine Reise mit Zeitraum wird nie wieder Entwurf. | „Eine Reise mit Zeitraum kann kein Entwurf sein.“ |
| `not_allowed` | Übergang steht nicht in der Tabelle (z. B. abgeschlossen → storniert). | „Dieser Statuswechsel ist nicht möglich.“ |
| `done_before_start` | Abschließen erst ab dem ersten Reisetag. Gilt auch, wenn eine abgeschlossene Reise in die Zukunft verschoben werden soll. | „Abschließen geht erst ab dem ersten Reisetag. Soll die Reise nicht stattfinden, storniere sie.“ |
| `resume_past` | Wiederaufnahme nach Storno nur, wenn das Ende nicht vorbei ist. Ein neuer Zeitraum im selben Aufruf ist erlaubt. | „Diese Reise liegt in der Vergangenheit. Lege einen neuen Zeitraum fest, um sie wieder aufzunehmen.“ |

Fehler kommen als `400 {"status": ["Meldung"]}`. Die Oberfläche zeigt die Meldung unverändert.

## 3. Fälle aus der Praxis

| Fall | Ablauf |
|---|---|
| Reise ohne festes Datum | Entwurf (`drafts/`), später „Zeitraum festlegen“ → `PLANNED` mit derselben ID |
| eintägige Reise | am Tag *laufend*, ab dem Folgetag *abgeschlossen* (Kalender) |
| Zeitraum verschoben | Status bleibt; der Zustand folgt dem neuen Zeitraum. Nur `DONE` in die Zukunft ist verboten. |
| vorzeitig zurück | „Reise beenden“ → `DONE`; Zeitraum bleibt; Erinnerungen enden sofort |
| Abschluss war ein Irrtum | „Abschluss zurücknehmen“ → `PLANNED`; der Kalender entscheidet wieder |
| Flug gestrichen am Abreisetag | stornieren ist auch während der Reise möglich |
| Reise fand nicht statt, Storno vergessen | stornieren ist auch nachträglich möglich |
| stornierte Reise doch machen | „Wieder aufnehmen“, wenn sie noch nicht vorbei ist; sonst neuen Zeitraum mitschicken |
| Reise über die Datumsgrenze | läuft ab dem früheren Ort, endet mit dem späteren |
| mehrere Personen | nur `OWNER` und Ersteller ändern den Status (`TripAccessPermission`); Mitreisende sehen den Zustand |

## 4. Tests

| Bereich | Tests |
|---|---|
| Ableitung inkl. Grenzfälle und Zeitzonen | `reisen/test_lifecycle.py::test_derive`, `test_timezones_*`, `test_trip_days_*` |
| vollständige Übergangsmatrix (5 × 5 Status × vorher/laufend/vorbei) | `reisen/test_lifecycle.py::test_transition_matrix`, Frontend `shared/trip-lifecycle.spec.ts` |
| API: Felder, vorzeitig beenden, Widersprüche, Wiederaufnahme, verschobener Zeitraum, Listen | `reisen/test_lifecycle.py::test_api_*`, `test_changed_period_*`, `test_my_trips_scope_*` |
| Erinnerungen: Push Check-in/Reisebeginn, „Heute“-Aufgaben | `reisen/test_lifecycle.py::test_push_*`, `test_today_tasks_*` |
| Oberfläche: Heute unterwegs, Reise beenden, Rückblick, zurücknehmen, axe, 390 px | `e2e/reisen-erweiterungen.spec.ts` › „Lebenszyklus …“ |
