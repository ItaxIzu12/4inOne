# Lumiknot Home – Regeln für Bestandsbewegungen (Home Phase 06)

> Stand 12.12.2026. Umsetzung: `backend/haushalt/pantry.py` (verbindlich), gespiegelt für die Demo in
> `frontend/…/household/shared/pantry-rules.ts`. Überblick: [HOME_PANTRY_MANAGEMENT.md](HOME_PANTRY_MANAGEMENT.md).

## 1. Vorgänge

| Art | Wirkung | Wer |
|---|---|---|
| Zugang | Menge auf eine Charge; gibt es schon eine offene Charge mit gleichem Lagerort, gleicher Haltbarkeit und ohne Notiz, wird dort addiert, sonst entsteht eine neue | alle im Haushalt |
| Verbrauch | Menge aus einer gewählten Charge oder nach Vorschlag (§ 3) über mehrere Chargen | alle im Haushalt |
| Entsorgung | wie Verbrauch, schließt auch abgelaufene Chargen ein | Erwachsene |
| Bestandskorrektur | setzt eine Charge auf die tatsächlich gezählte Menge (auch 0) | Erwachsene |
| Umlagerung | verschiebt ganz oder teilweise an einen anderen Lagerort; passende Ziel-Charge (gleiche Haltbarkeit und Notiz) wird zusammengeführt | Erwachsene |
| Rücknahme | Gegenbuchung eines Vorgangs (siehe § 5) | Erwachsene alle; Kinder eigene Zugänge/Verbräuche |

Jeder Vorgang hat Zeitpunkt, Person (auch als Name gespeichert, falls das Konto später gelöscht wird), Art, Ursprung
(`manuell`, vorbereitet `einkauf`), optional Notiz und je betroffener Charge eine Bewegung mit Änderung und Menge
danach. Eine leere Charge wird als leer markiert, nicht gelöscht – der Verlauf bleibt vollständig.

## 2. Konsistenz

- **Nie negativ:** jede Entnahme prüft unter Sperre; zusätzlich verbietet die Datenbank negative Mengen.
- **Kein stiller Verlust bei gleichzeitigen Änderungen:** jeder Vorgang sperrt erst das Produkt, dann dessen Chargen
  (`select_for_update`, immer in dieser Reihenfolge – keine Verklemmung) und rechnet erst dann. Zwei gleichzeitige
  Entnahmen laufen nacheinander; die zweite sieht den neuen Stand.
- **Wiederholte Anfragen:** jede Öffnung eines Dialogs hat eine eigene `request_id` (UUID). Kommt dieselbe noch einmal
  (Doppeltipp, Netz bricht nach dem Senden ab), antwortet der Server mit dem schon gebuchten Vorgang und `replayed`.
  Treffen zwei gleiche Anfragen gleichzeitig ein, gewinnt die eindeutige Datenbankregel; die zweite liefert den ersten.
- **Korrektur auf gelesenem Stand:** der Dialog schickt die Menge mit, die er gezeigt hat (`expected`). Hat sich die
  Charge inzwischen geändert, antwortet der Server 409 mit dem neuen Stand; die Person sieht ihn und entscheidet neu.
- **Produktdaten:** Bearbeiten mit `version`; veraltete Stände werden mit 409 abgelehnt statt überschrieben.
- **Abgeschlossene Vorgänge sind unveränderlich:** kein PATCH/DELETE (405); Fehler werden durch Rücknahme oder
  Korrektur behoben, beides bleibt sichtbar.

## 3. Vorschlag beim Entnehmen

Reihenfolge: früheste Haltbarkeit zuerst, gleiche Daten nach Alter der Charge, Chargen ohne Datum zuletzt. Chargen mit
**überschrittenem Verbrauchsdatum** werden für den Verbrauch nie vorgeschlagen (für die Entsorgung schon). Reicht eine
Charge nicht, wird über mehrere entnommen; reicht alles zusammen nicht, wird nichts gebucht (`insufficient`, mit
vorhandener Menge).

**Handauswahl:** wer eine bestimmte Charge wählt, entnimmt genau aus dieser; der Vorgang trägt „Charge selbst gewählt“.
Eine Charge mit überschrittenem Verbrauchsdatum lässt sich nur nach ausdrücklicher Bestätigung als verbraucht
eintragen (`confirm_use_by`, sonst 400 `use_by_passed`) – der Dialog empfiehlt stattdessen „Entsorgt“.

## 4. Korrektur und Umlagerung

Korrektur: ±0 wird abgelehnt (`unchanged`), negative Werte (`negative`). Umlagerung an denselben Ort wird abgelehnt
(`same_location`); ein archivierter Lagerort ist nicht wählbar.

## 5. Rücknahme

Erzeugt einen Vorgang „Zurückgenommen“ mit den umgekehrten Bewegungen – das Original bleibt stehen und ist als
zurückgenommen markiert. Jeder Vorgang lässt sich **genau einmal** zurücknehmen; eine Rücknahme selbst nicht
(`not_reversible`). Würde eine Charge dabei unter null fallen (z. B. Zugang zurücknehmen, nachdem schon verbraucht
wurde), lehnt der Server mit 409 ab.
