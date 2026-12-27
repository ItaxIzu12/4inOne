# Reisen – Checklisten-Vorlagen

Stand 05.12.2026. Gehört zu `TRAVEL_CHECKLIST_SYSTEM.md`.

## 1. Grundsatz: Vorlage ≠ Liste einer Reise

- Eine Vorlage (`ChecklistTemplate`) gehört **einer Person**, nicht einer Reise. Mitreisende sehen sie nicht.
- **Anwenden heißt kopieren.** Die Person wählt im Dialog aus, was sie übernimmt. Daraus entstehen normale Packstücke
  bzw. Aufgaben über die bestehenden Endpunkte (`packing-items/`, `tasks/`). Titel, die in der Reise schon stehen,
  werden ausgelassen.
- Es gibt **keine Verknüpfung**: Wird eine Vorlage geändert, dupliziert oder gelöscht, ändert sich keine Reise (Test
  `test_editing_a_template_never_changes_existing_trips`). Der Editor sagt das in Worten.

## 2. Arten und Einträge

| Art | Eintrag | Regeln |
|---|---|---|
| `PACKING` (Packliste) | `title`, `category`, `quantity` | Kategorie aus der Packliste, Menge 1–99 (ganze Zahl) |
| `TASKS` (Vorbereitung) | `title`, `days_before` | fällig so viele Tage **vor Reisebeginn**, 0–365; ohne = kein Termin |

- Je Vorlage 1–300 Einträge, je Person höchstens 100 Vorlagen.
- Der Server behält nur die Felder der jeweiligen Art. Eine Menge in einer Vorbereitungsvorlage fällt zum Beispiel weg.
- Die Art lässt sich nach dem Anlegen nicht ändern (400).

## 3. Relative Termine

- Beim Speichern aus einer Reise (`from_trip`) wird eine Fälligkeit **vor oder am** Reisebeginn zu `days_before`.
  Spätere oder fehlende Fälligkeiten werden nicht übernommen, denn sie passen in keine andere Reise.
- Beim Anwenden wird aus `days_before` ein Datum **dieser** Reise: `dueFromDaysBefore(start_date, days_before)`. Ohne
  Startdatum (Entwurf) bleibt die Aufgabe ohne Termin.
- Anzeige: „am Reisetag“, „1 Tag vorher“, „2 Wochen vorher“, „60 Tage vorher“ (`daysBeforeLabel`).

## 4. Bedienung

| Wo | Aktion |
|---|---|
| Reise › Packliste / Planung › „Eigene Vorlagen“ | anwenden (Auswahl im Dialog), aktuelle Liste als Vorlage speichern |
| Seite „Dokumente & Checklisten“ › „Eigene Vorlagen“ | **Neue Vorlage** je Art, **Bearbeiten** (Name, Einträge), **Duplizieren**, Löschen |

Editor: eine Zeile je Eintrag. Am Ende steht immer eine leere Zeile, so geht schnelles Tippen ohne Extra-Knopf. Leere
und doppelte Zeilen fallen beim Speichern weg. Packliste mit Kategorie und Menge, Vorbereitung mit „Tage vorher“. Auf
dem Handy steht der Name über die ganze Breite.

## 5. Duplizieren

`POST checklist-templates/<id>/duplicate/` legt eine eigenständige Kopie „Name (Kopie)“ an. Es gilt dieselbe Grenze
von 100 Vorlagen (400 mit `detail`). Fremde Vorlagen: 404.

## 6. API

| Endpunkt | Zweck |
|---|---|
| `GET checklist-templates/?kind=` | eigene Vorlagen |
| `POST checklist-templates/` `{kind, title, items}` oder `{kind, title, from_trip}` | anlegen |
| `PATCH checklist-templates/<id>/` `{title?, items?}` | ändern (nicht `kind`) |
| `DELETE checklist-templates/<id>/` | löschen |
| `POST checklist-templates/<id>/duplicate/` | **neu**: Kopie |

Keine Migration nötig (Einträge sind JSON). `days_before` ist ein neues, optionales Feld im Eintrag.

## 7. Tests

Backend `reisen/test_documents_checklists.py`: relative Termine aus einer Reise, Felder je Art, Art unveränderlich,
Vorlagen ändern keine Reise, Duplikat unabhängig und privat, Grenze gilt auch für Kopien. Frontend
`shared/checklist-template-logic.spec.ts`, `e2e/reisen.spec.ts` (bearbeiten, duplizieren, neue Vorbereitungsvorlage
mit „Tage vorher“; anwenden in einer anderen Reise).
