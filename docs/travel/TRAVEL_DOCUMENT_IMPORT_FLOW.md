# Reisen – Ablauf beim Import einer Original-Bordkarte

Stand 05.12.2026. Fachliche Regeln: `TRAVEL_BOARDING_PASS_IMPORT.md`. Sicherheit: `TRAVEL_BOARDING_PASS_SECURITY.md`.

## Die zehn Schritte

| # | Schritt | Wo | Umsetzung |
|---|---|---|---|
| 1 | Originaldatei auswählen | Browser | „Bordkarte hinzufügen“ (Reise-Übersicht und „Flüge & Bordkarten“). PDF/`.pkpass` → Import-Dialog; Bilder → bisheriger Weg (nur Code) |
| 2 | Typ, Größe, Struktur serverseitig prüfen | `POST preview/` | `boarding_import.analyse`: Größe ≤ 10 MB, Typ am Inhalt + passende Endung, PDF ohne aktive Inhalte, ZIP nach `archive_is_safe`, `pass.json` begrenzt |
| 3 | zuverlässig erkennbare Angaben lesen | Server | BCBP aus dem Code (auch mehrere Segmente), Wallet-Anzeigefelder; Text nur zur Unterscheidung Buchungsbestätigung/Bordkarte |
| 4 | überprüfbare Vorschau | Dialog „Bordkarte prüfen“ | Datei (Name, Art, Größe, Codeformat), je Segment alle Angaben |
| 5 | unsichere/fehlende Felder kennzeichnen | Dialog | Text unter jedem Feld („Aus dem Code“, „Jahr ergänzt – bitte prüfen“, „Fehlt – bitte ergänzen“) und Randstrich |
| 6 | manuelle Korrektur | Dialog | Felder direkt änderbar; Server prüft (IATA = 3 Buchstaben, Datum, Längen) |
| 7 | Flug vorschlagen | Server → Dialog | `suggested_booking` je Segment, sonst Hinweis „mehrere passen“ oder „keiner passt“ |
| 8 | Zuordnung bestätigen | Dialog → `POST import/` | Auswahl „Flug in dieser Reise“; „Bestätigen und speichern“ |
| 9 | Original geschützt speichern | Server | Datei erneut geprüft, unverändert verschlüsselt abgelegt (`BoardingPassFile`), erst dann Datensätze |
| 10 | Bordkartenstatus aktualisieren | Liste, Flugseite | Liste zeigt Stand in Worten („Original-PDF · Flug zugeordnet“), „Frühere Versionen“, Flugkarte zeigt die Karte |

## Warum zwei Aufrufe mit derselben Datei

Die Vorschau speichert **nichts** – keine Zwischenablage, keine Quarantäne, keine temporäre Datei. Beim Bestätigen
schickt der Browser die Datei noch einmal; der Server prüft und liest sie erneut (deterministisch, gleiches Ergebnis)
und vergleicht Dubletten neu. So liegt nie eine unbestätigte Datei auf dem Server, und eine zwischendurch veränderte
Datei kann die Prüfung nicht umgehen.

## Antworten und Zustände im Dialog

| Zustand | Anzeige | Aktion |
|---|---|---|
| wird geprüft | „Datei wird geprüft …“ | – |
| abgelehnt (Typ, Größe, beschädigt, aktiv, keine Bordkarte, Buchungsbestätigung) | Meldung oben im Dialog | „Schließen“ |
| Datei schon gespeichert | Warnfläche „schon gespeichert“ | nur „Schließen“ |
| lesbar | Segmente mit Feldern und Flugwahl | „Bestätigen und speichern“ |
| nicht lesbar | Titel „Original von Hand zuordnen“, Hinweis | Flug wählen **oder** Strecke + Datum eintragen |
| Fehler beim Speichern | Meldung + Fehler unter dem betroffenen Segment | korrigieren, erneut bestätigen |

Nach dem Speichern: Meldung „Bordkarte mit Original gespeichert.“, bei einem Segment öffnet sich die Karte im Vollbild;
fehlt ein Flug, erscheint „Als Flug übernehmen?“.

## Kompatibilität

- `POST boarding-passes/` (Datei oder `{trip, format, message}`) bleibt unverändert – Screenshots, ältere Clients und
  der Code-Import aus dem Browser (BarcodeDetector) laufen weiter. Der alte Weg speichert nie ein Original.
- Bordkarten ohne `confirmed_at` werden weiter automatisch zugeordnet.
- Die Demo hat keinen Server: Der Dialog öffnet sich und erklärt, dass erst die echte App Originale prüft.
