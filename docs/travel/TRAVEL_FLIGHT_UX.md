# Lumiknot Travel — Flüge (Oberfläche)

Stand 05.12.2026 · verbindlich für `/reisen/fluege`, `app-flight-card` und den Flugteil von `app-booking-editor`.
System: `TRAVEL_FLIGHT_SYSTEM.md`. Zeiten: `TRAVEL_FLIGHT_TIMEZONE_RULES.md`. Gestaltung: `DESIGN.md`,
`docs/DESIGN_SYSTEM.md`, `TRAVEL_DESIGN_SYSTEM.md`.

---

## 1. Haltung

Ruhig und präzise wie eine gute Anzeigetafel. Anregungen von hochwertigen Airline-Apps und Flighty (Strecke als
Hauptsache, Zeiten tabellarisch, Status knapp) – übernommen wird kein Layout, keine Farbe, kein Symbol. Verboten:
3D-Flugzeuge, Karten-Illustrationen, Verläufe, Glas, Live-Anmutung (pulsierende Punkte, „On time“), erfundene Angaben.

## 2. Seite „Flüge & Bordkarten“

1. Kopf, Untermenü, „Deine Flüge“ mit „+ Flug erfassen“, Auswahl der Reise für neue Flüge.
2. **Verbindungen:** Überschrift in Großbuchstaben „HINFLUG · DUS → VRN“ bzw. „RÜCKFLUG · VRN → DUS · 1 UMSTIEG“ (nur bei
   Abschnitt oder mehreren Segmenten); darunter die Flugkarten, zwischen zwei Segmenten die Zeile „Umstieg in **MUC** ·
   1 Std. 10 Min.“ an einer gestrichelten Linie. Der Reisename steht nur auf der ersten Karte einer Verbindung.
3. Bordkarten der gewählten Reise (wie bisher). Passt eine neue Bordkarte zu mehreren Flügen: „Sie passt zu mehreren
   Flügen dieser Reise – trag am richtigen Flug die Flugnummer ein …“.
4. **Flugarchiv** (aufklappbar): Kennzahlen Flüge · Flugzeit · Flughäfen, ggf. „Flugzeit nur aus Flügen mit Abflug- und
   Ankunftszeit (x von y)“, darunter die Jahresgruppen.

## 3. Flugkarte (`app-flight-card`)

Von oben nach unten:

- Reisename (optional), dann Kopfzeile: Bezeichnung oder „XY 1234 · Beispiel-Airline“ (fett), rechts Abschnitt als
  Umriss-Pille („Hinflug“, nicht wenn die Verbindung ihn nennt), Status (`app-status-label`), „Nur ich“.
- **Strecke** in drei Spalten: Abflug | Dauer · Linie mit Flugzeug-Symbol · „+1 Tag“ | Ankunft. Je Seite IATA-Code in
  der Display-Schrift (28–36 px), Uhrzeit tabellarisch mit Zonenkürzel klein dahinter („07:10 MESZ“), Tag klein
  („So., 11. Juli“). Ohne Ankunftszeit „Ankunft offen“ (kursiv, sekundär). Die grafische Strecke ist für
  Bildschirmleser versteckt; sie hören einen Satz („Abflug DUS So., 11. Juli, 07:10 Uhr Ortszeit MESZ. Ankunft …
  Flugdauer 1 Std. 15 Min.“).
- **Angaben** unter einer Haarlinie, nur vorhandene: Terminal · Gate · Sitz · Klasse · Gepäck. Fehlt alles, entfällt
  die Zeile.
- **Check-in-Leiste** (Fläche `--surface-pressed`, Radius `--radius-md`): Uhr- bzw. Haken-Symbol, Titel, Detail mit
  Quelle; rechts „Als eingecheckt markieren“ (Umrissknopf 44 px) bzw. „Zurücknehmen“ (leise), nur mit Schreibrecht
  und vor dem Abflug. Geöffnet und eingecheckt in `--success`; „Keine Check-in-Frist hinterlegt“ sekundär. Stornierte
  Flüge ohne Leiste, Codes durchgestrichen.
- **Fuß:** „Selbst eingetragen · kein Live-Status“ (Caption, sekundär); rechts „Bordkarte“ (Füllfläche) und Bearbeiten
  (44 px).

## 4. Formular (Flug)

Reihenfolge: Abflughafen · Zielflughafen (Code, Hinweis mit Flughafenname und übernommener Zone) · Bezeichnung · Abflug
(Ortszeit) + Uhrzeit · Zeitzone · ggf. **„Welche Uhrzeit ist gemeint?“** · Ankunft + Uhrzeit · Zeitzone am Ende · ggf.
dieselbe Wahl für das Ende · **Abschnitt** (Keine Angabe · Hinflug · Rückflug; Hinweis „Anschlussflüge erkennt Lumiknot
selbst …“) · Fluggesellschaft · Flugnummer · Terminal · Gate · Klasse · Sitzplatz · **Gepäck** · Check-in-Text („die
Frist hängt von Airline und Tarif ab … Lumiknot errechnet keine Frist“) · öffnet/schließt · **„Woher stammt die
Frist?“** (nur mit Frist) · **„Ich bin schon eingecheckt“** · Status · Anbieter · Buchungsnummer · Sichtbarkeit · Kosten
· Notiz.

Fehler erscheinen nach „Speichern“ am Feld: Ortszeit gibt es nicht, Wahl fehlt, Ankunft vor Abflug, Frist unvollständig.

## 5. Barrierefreiheit und Handy

Alle Ziele ≥ 44 px; Status nie nur über Farbe (immer Text); `aria-label` je Karte „Flug DUS nach VRN“; Fehler mit
`role="alert"`. Bei 390 px bleibt die Strecke dreispaltig ohne Querscrollen; Angaben brechen um. Geprüft mit axe hell
und dunkel (`e2e/reisen-fluege.spec.ts`).
