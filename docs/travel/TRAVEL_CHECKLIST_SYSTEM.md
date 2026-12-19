# Reisen – Checklisten

Stand 05.12.2026. Vorlagen: `TRAVEL_CHECKLIST_TEMPLATES.md`. Dokumente: `TRAVEL_DOCUMENT_MANAGEMENT.md`.

## 1. Drei Listen, zwei Datensätze

| Liste | Datensatz | Wo |
|---|---|---|
| Vorbereitung (Aufgaben) | `TripTask` – Titel, Fälligkeit (Datum, optional Uhrzeit), Zuständige, Status offen/erledigt | Reise › Planung |
| Einzelne Aufgaben | dieselben `TripTask` – es gibt keinen zweiten Aufgabentyp | Reise › Planung |
| Packliste | `PackingItem` – Titel, Kategorie, Menge (1–99), gepackt ja/nein | Reise › Packliste |

Bewusst **kein neuer Checklisten-Typ**: Aufgaben und Packstücke gab es schon mit Kalender, „Heute“, Push und Offline.
Ein dritter Typ hätte dieselben Dinge doppelt verwaltet (`AGENTS.md` § 2.2).

## 2. Packkategorien

| Kategorie | Anzeige | Symbol |
|---|---|---|
| `KLEIDUNG` | Kleidung | `shirt` |
| `TECHNIK` | Technik | `smartphone` |
| `HYGIENE` | Hygiene | `bottle` |
| `GESUNDHEIT` | **Reiseapotheke** (vorher „Gesundheit“) | `pill` |
| `DOKUMENTE` | Wichtige Dokumente | `file-text` |
| `UNTERWEGS` | Unterwegs (bestehend) | `backpack` |
| `SONSTIGES` | Sonstiges | `package` |

Die Kategorie `GESUNDHEIT` behält ihren Wert, nur die Bezeichnung ist neu. Es gibt keine Datenmigration, nur die
Auswahlliste im Modell ändert sich. `UNTERWEGS` bleibt, weil bestehende Listen sie nutzen.

## 3. Fortschritt

- `progressOf(items, isDone)` (`shared/checklist-template-logic.ts`) liefert erledigt, gesamt, Prozent (gerundet)
  und „fertig“. Eine leere Liste ist 0 % und **nicht** fertig.
- **Packliste:** „n von m gepackt“, Balken, Filter Alle/Offen/Gepackt, „Alles gepackt – gute Reise!“ (bestehend).
- **Vorbereitung (neu):** „n von m erledigt“ mit Balken über der Aufgabenliste, als `progressbar` mit Wert.
- Zählt immer die ganze Liste, unabhängig vom gewählten Filter.

## 4. Fälligkeit und Status

- Aufgaben: optionales Datum und Uhrzeit, offen/erledigt, Zuständige (bestehend). Überfällige offene Aufgaben
  erscheinen nur bei offenen Reisen in „Heute“ und Push (Lebenszyklus).
- Packstücke haben keine Fälligkeit. Das ist bewusst so, denn gepackt wird kurz vor der Reise.

## 5. Mobile Nutzung

- Schnelleingabe oben in der Liste (Enter fügt hinzu), Häkchen direkt in der Zeile, Ziele ≥ 44 px.
- Offline: Abhaken und Hinzufügen gehen ohne Netz und werden später abgeglichen (Stufe 7).

## 6. Verbindungen zu anderen Bereichen

Nicht gebaut, bewusst (Memory „Bereiche vor Connections“):

| Idee | Weg | Schutz vor Dubletten |
|---|---|---|
| Fehlendes Packstück auf die Einkaufsliste | Connection Engine, Einkaufsliste im Haushalt | nur auf Knopfdruck, gleicher Titel einmal |
| Vorbereitungsaufgabe als allgemeine Aufgabe | Connection Engine, Aufgaben | Herkunft speichern, nicht kopieren |
| Reiseapotheke aus dem Haushalts-Vorrat | Connection Engine | nur Vorschlag |

Erst wenn alle vier Bereiche fertig sind. Heute verknüpft keine Reise etwas automatisch.

## 7. Tests

Frontend `shared/checklist-template-logic.spec.ts` (Fortschritt, Fälligkeit aus „Tage vorher“, Editorregeln).
Backend `reisen/test_documents_checklists.py` (Kategorie „Reiseapotheke“, Vorlagen ändern keine Reise).
Bestehend: Packliste und Aufgaben in `reisen/tests.py` und `e2e/reisen.spec.ts`.
