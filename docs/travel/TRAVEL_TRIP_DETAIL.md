# Lumiknot Travel — Reise-Detail › Übersicht

Stand 05.12.2026 · verbindlich. Der Reiter „Übersicht“ einer geöffneten Reise (`/reisen?trip=<id>`, Demo
`/demo/reisen?trip=<id>`) zeigt, was zu dieser Reise gerade zählt. Grundlage: `REISEN_PRODUCT_SPECIFICATION.md`
§ 3.2, § 4.1, § 4.8. Lebenszyklus: `TRAVEL_LIFECYCLE_SYSTEM.md`. Liste, Archiv, Titelbild: `TRAVEL_MY_TRIPS.md`.
API: `TRAVEL_API_REFERENCE.md` § 3.1. Datenmodell: `TRAVEL_DATA_MODEL.md` § 5.

---

## 1. Aufbau

```
[ Titelbild – nur wenn vorhanden, 21 : 8 ]
[ Bordkarte: Abreise → Ziel · Tage bis zur Abreise / Tag x von y · Marken in die Reiter ]
[ Lebenszyklus-Aktion (Reise beenden …) ]

links                                   rechts
  Heute unterwegs   (unterwegs)           Bordkarten (Flug / unterwegs)
  Rückblick         (danach)              Packliste (geplant) · Budget · Wer reist mit
  Noch zu klären    (≤ 14 Tage vorher)
  Bis zur Abreise   (vor/während)
  Meine Notiz       (immer)

Offline · Gehört zu dieser Reise · Reisedetails (Ziel, weitere Orte, Abreise, Transport, Unterkunft,
Stornierung, Reisenotiz · für alle Mitreisenden)
```

Komponente `features/travel/overview/trip-overview.*`, Logik `shared/overview-logic.ts` (`tripOpenPoints`).

## 2. Titelbild

Hat die Reise ein eigenes Titelbild (`has_cover`, `TRAVEL_MY_TRIPS.md` § 5), steht es randlos über der Bordkarte
(`app-trip-cover-image`, 21 : 8). Ohne Bild steht nichts – kein Ersatz aus Stock oder KI
(`TRAVEL_IMAGE_GUIDELINES.md`).

## 3. „Noch zu klären“

Nur für eine **geplante** Reise (Lebenszyklus `planned`) mit **höchstens 14 Tagen** bis zur Abreise
(`OPEN_POINTS_DAYS`). Inhalte – dieselben Regeln wie die Hinweise der Reisen-Übersicht (`attentionItems`), aber nur
für diese Reise:

| Punkt | Quelle | Reiter |
|---|---|---|
| Kostenlos stornieren bis … | Stornofrist der Reise oder einer Buchung (≤ 14 Tage) | Buchungen |
| Dokument läuft ab | eigene Dokumente der Reise oder ohne Reise, Ablauf vor Reiseende | Dokumente |
| Online-Check-in | Flug mit Check-in-Fenster | Buchungen |
| „<Buchung> noch nicht gebucht“ | Buchung mit Status „Geplant“ | Buchungen |

Jeder Punkt ist ein Knopf in seinen Reiter. Ohne Punkte entfällt die Karte. Rot = heute fällig oder abgelaufen,
sonst Bernstein.

## 4. „Meine Notiz“

- **Je Person und Reise genau eine**, nur für diese Person sichtbar – auch Mitreisende und der Besitzer sehen sie
  nicht. Jede beteiligte Rolle darf sie schreiben, auch „Ansehen“ (`VIEWER`): sie ändert die Reise nicht.
- **Direkt in der Karte bearbeiten:** „Notiz schreiben“ bzw. „Bearbeiten“ → Textfeld (Fokus), „Speichern“ /
  „Abbrechen“, Escape bricht ab. Leer speichern entfernt die Notiz („Notiz entfernt“). Höchstens 5000 Zeichen.
- **Kennzeichnung:** Schloss-Symbol und „Nur für dich sichtbar – auch deine Mitreisenden sehen sie nicht.“
- **Die gemeinsame Notiz** (`Trip.notes`) heißt in den Reisedetails jetzt „Reisenotiz · für alle Mitreisenden“,
  im Rückblick „Reisenotiz ergänzen/bearbeiten“.
- **Backend:** `TripPrivateNote` (`trip`, `user`, `text`, eindeutig je Reise und Person, `CASCADE` an Reise und
  Konto), Endpunkt `GET|PUT trips/<id>/my-note/`. Die Reise-Antwort enthält die Notiz nie. Datenexport:
  `meine_notizen` nur mit den eigenen Notizen. Demo: im Speicher, für „Berlin Wochenende“ mit Beispiel.

## 5. Rückblick nach der Reise

Bei abgeschlossener oder abgesagter Reise statt „Bis zur Abreise“:

- Zeitraum, tatsächlich ausgegeben (abgeschlossen), Erinnerungen (Reisenotiz).
- Links: Ausgaben ansehen, Ablauf ansehen, **„Ausgleich prüfen“** (nur mit mehr als einer Person und Ausgaben →
  Reiter Budget), Reisenotiz bearbeiten (Besitzer).
- **„Ins Archiv“** (Besitzer, noch nicht archiviert): legt die Reise ins Archiv von Meine Reisen. Ist sie archiviert:
  „Im Archiv seit <Datum> – in Meine Reisen unter „Archiv““ und (Besitzer) „Aus dem Archiv holen“. Fehler stehen
  über der Reise.

## 6. Reisedetails

Neu: **Weitere Orte** (`places`, durch „ · “ getrennt). Die Karte erscheint auch, wenn nur weitere Orte eingetragen
sind.

## 7. Rechte, Datenschutz, Leistung

- `my-note` prüft die Sichtbarkeit wie jede Reiseabfrage (`trips_visible_to`); fremde Reise → `404`.
- Eine Abfrage pro geöffneter Reise (`GET my-note/`); keine zusätzliche Abfrage für „Noch zu klären“ – Buchungen und
  Dokumente lädt die Reise ohnehin.

## 8. Tests

Backend `reisen/test_my_trips.py` (Notiz je Person, nie für andere, Rolle Ansehen, Löschen mit Reise), Unit
`overview-logic.spec.ts` (`tripOpenPoints`), E2E `e2e/reisen-reise-detail.spec.ts` (Demo, axe hell/dunkel, 390 px),
Full-Stack `e2e-fullstack/reise-detail.spec.ts`.

## 9. Bewusst nicht umgesetzt

- Keine Erinnerungen/Benachrichtigungen aus „Noch zu klären“ (bestehende Hinweise genügen).
- Kein Verlauf der privaten Notiz, keine Anhänge.
