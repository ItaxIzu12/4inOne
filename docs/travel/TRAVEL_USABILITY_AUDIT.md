# Lumiknot Travel – Usability-Audit

Stand: 19.12.2026. Gehört zum Auftrag „Lumiknot Travel – Accessibility & Usability Audit“. Die technische
Barrierefreiheit steht in `TRAVEL_ACCESSIBILITY_AUDIT.md`. Getestet hat kein Mensch aus der Zielgruppe: Die Aufgaben
sind in der Demo mit Playwright bei 390 × 844 durchgespielt (Klicks, Tastatur, Bildschirmfotos). Wo ein Urteil nötig
war, ist es als Einschätzung markiert.

## 1. Methode

Je Aufgabe: Start auf der Seite, auf der man sie im Alltag beginnt; Weg zählen (Schritte bis zum Ziel); prüfen, ob der
nächste Schritt ohne Vorwissen sichtbar ist; Fehlerfall ausprobieren, wo es einen gibt; Bildschirmfoto bei 390 px.

## 2. Szenarien

| # | Aufgabe | Weg | Ergebnis |
|---|---|---|---|
| S1 | Am Flughafen die Original-Bordkarte öffnen | Reisen → „Flüge & Bordkarten“ → „Bordkarte“ (2 Schritte) | Gut. Vollbild mit großem Code auf Weiß, Hinweis „Bildschirm nicht sperren lassen, hell stellen“. Seit A4 heißt der Dialog für Screenreader „Bordkarte Düsseldorf nach Verona“ und hält den Fokus |
| S2 | Unterkunft und Adresse finden | Reise → Reiter „Buchungen“ (1 Schritt) | Gut. Adresse in eigener Zeile unter dem Zeitraum, daneben „Adresse kopieren“ (seit 19.12.2026, U1). Kein Kartenlink (U1) |
| S3 | Reisedaten ändern | Reise → „Reise bearbeiten“ → Kalenderfeld (2 Schritte) | Gut. Felder beschriftet, Zeitraum im Kalender wählbar. Die Verknüpfungen (Kalender, Finanzen, Haushalt) erklären in einer Zeile, was sich dort ändert |
| S4 | Reise erstellen | Hauptknopf „Reise erstellen“ → Ziel, Zeitraum, Name → „Reise erstellen“ | Gut. Leer abgeschickt: vier Fehler direkt unter den Feldern, Fokus springt auf „Reiseziel“, jedes Feld mit `aria-invalid` und verknüpfter Meldung. Nach Abbrechen steht der Fokus wieder auf dem Hauptknopf (A3) |
| S5 | Packliste abhaken | Reise → Reiter „Packliste“ → Kästchen (1 Schritt) | Gut. Ganze Zeile ist Klickfläche (52 px hoch), Leertaste schaltet um, Name des Kästchens ist der Gegenstand („Reisepass“) |
| S6 | Dokument hochladen | Reise → „Dokumente“ → „Dokument“ → Art wählen, Datei wählen, speichern | Gut. Art als Auswahl, Datei „PDF oder Foto“ (PDF, PNG, JPEG, WebP), Sichtbarkeit „Nur ich“ als Standard, Ablaufdatum optional mit Erklärung |
| S7 | Budget verstehen | Reise → Reiter „Budget“ (1 Schritt) | Gut. Rechnung als Satz („700 € − 420 € ausgegeben = 280 €“), pro Reisetag, je Kategorie „240 € von 300 € · 60 € übrig“. Farbe nie allein, Balken mit Legende |

## 3. Befunde

| # | Befund | Einschätzung | Stand |
|---|---|---|---|
| U1 | Unterkunftsadresse auf der Buchungskarte nicht kopierbar, kein Link zur Karte | Am Taxi-Stand oder an der Rezeption die häufigste Aufgabe nach der Bordkarte | **erledigt** 19.12.2026: Adresse in eigener Zeile mit Knopf „Adresse kopieren“ (zeigt kurz „Kopiert“, Ansage über `role=status`, Fehlerhinweis zum Abschreiben). Kartenlink bleibt offen: nur mit Freigabe (externer Dienst) |
| U2 | Kopfleiste am Handy 156 px hoch (Marke, Profil, Suche); auf 844 px Höhe bleibt mit Navigation und Hauptknopf gut die Hälfte für Inhalt | Spürbar auf kleinen Geräten | offen, gehört zur Navigation (parallel in Arbeit) |
| U3 | Fokus und gewählte Einträge verschwanden am Handy unter Kopfleiste und Navigation | Behoben (A5) | erledigt |
| U4 | Zeilenmenü per Tastatur schloss sich sofort | Behoben (A1, A2) | erledigt |
| U5 | „Buchung“ und „Dokument“ als kurze Knopftexte | Im Zusammenhang klar; die Knöpfe an Buchungen sagen Screenreadern schon „Dokument zu Hotel Central hinzufügen“ | bleibt |
| U6 | Kalenderblätter in Meine Reisen mit 10–11 px Monatskürzel | Behoben, jetzt 12 px (A8) | erledigt |

## 4. Grenzen

- Keine Tests mit echten Nutzerinnen und Nutzern, keine Messung von Zeit oder Fehlerquote.
- Nur Demo-Daten (Sophie, Max, Lena, Jonas); sehr lange Namen, viele Reisen oder viele Buchungen nur in den bestehenden
  E2E-Tests abgedeckt.
- Nur Chromium; Safari und Firefox laufen nicht in dieser Prüfung.
