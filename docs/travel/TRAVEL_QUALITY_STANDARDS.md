# Lumiknot Travel — Qualitätsstandards

Stand 04.12.2026 · verbindlich für alle weiteren Entwicklungsphasen im Bereich Reisen.

Dieses Dokument legt fest, **woran Qualität in Reisen gemessen wird**. Die Architektur steht in
`docs/travel/TRAVEL_ARCHITECTURE_PRINCIPLES.md`, die Abnahme je Phase in `docs/travel/TRAVEL_DEFINITION_OF_DONE.md`.
Allgemeine Regeln (`AGENTS.md`, `docs/BRAND_GOVERNANCE.md`, `docs/DESIGN_SYSTEM.md`) gelten weiter und werden hier
nicht wiederholt, sondern für Reisen konkretisiert.

---

## 1. Markenidentität

| Regel | Konkret in Reisen | Wo festgelegt |
|---|---|---|
| Nur das originale Lumiknot-Logo | ausschließlich über `<app-brand context="travel">`; keine Kopie, kein Nachbau als Bild oder SVG im Bereich | `docs/LOGO_USAGE.md` |
| Keine alternative Wortmarke | kein „Lumiknot Travel“-Schriftzug als eigene Grafik; „Lumiknot Travel“ ist ein Name im Text, kein Logo | `docs/BRAND_IDENTITY.md`, `docs/SECTION_IDENTITY.md` |
| Globale Navigation, Typografie, Icons, Komponenten | App-Shell, Schriften, `app-icon` und `shared/ui` bleiben; Reisen ändert nur Akzent und Flächen | `docs/DESIGN_SYSTEM.md` |
| Sektionsspezifische Travel-Tokens | `--travel-*` und Travel Editorial (`travel-editorial-theme.css`); keine Hex-Werte in Komponenten | `docs/DESIGN_TOKENS.md` |
| Kein paralleles Designsystem | neue Muster als Erweiterung des globalen Systems, dokumentiert in `docs/DESIGN_SYSTEM.md` und `DESIGN.md` | `AGENTS.md` § 6 |
| Fünf Unterkategorien | Übersicht · Meine Reisen · Entdecken · Flüge & Bordkarten · Dokumente & Checklisten | `docs/travel/TRAVEL_ARCHITECTURE_PRINCIPLES.md` § 3 |

Änderungen an Name, Logo, Markenfarben, primitiven Tokens, Schriften oder Bereichsnamen brauchen eine ausdrückliche
Freigabe (Stufe C, `docs/BRAND_GOVERNANCE.md` § 5).

## 2. Eigenständigkeit

- Designreferenzen (Figma, andere Apps) sind **Anregung**, keine Vorlage: kein Layout wird vollständig übernommen,
  keine fremden Texte, Symbole oder Bilder.
- **Kein generischer KI-Look:** keine Vorlagen-SaaS-Optik, keine Glaseffekte, keine Farbverläufe (Verlauf-Scrims nur
  mit Freigabe, E3), kein Neon/Glow, keine übergroßen Radien, keine Bento-Raster ohne Grund, keine Karten nur als
  Dekoration, keine Abzeichen ohne echten Status (`AGENTS.md` § 6).
- Reisen zeigt Freiheit über **Orte und Wege** (Ziel, Route, Bordkarte): typografische Flächen statt Stimmungsbilder
  (`docs/SECTION_IDENTITY.md`).

### 2.1 Bilder: nur rechtmäßig nutzbar, Quellen dokumentiert

Erlaubt sind nur:
1. **eigene Fotos der Nutzer** (Ideen, später Titelbild der Reise) – hochgeladen über `core/files.py`, Standort- und
   Kameradaten entfernt, privat;
2. **austauschbare Platzhalter:** typografische Fläche (Ort/Titel auf `--travel-hero-bg`) mit Symbol, keine Grafik;
3. **eigene Grafiken des Projekts** (Symbole aus `app-icon`);
4. **fremde Bilder nur mit geklärter Lizenz**, eingetragen im Register unten, **bevor** sie eingebunden werden.

Verboten: Stock- oder KI-generierte Bilder in Alltagsansichten, Vorschaubilder fremder Webseiten (Links werden nie
abgerufen), Screenshots als Hintergrund, Bilder ohne bekannte Herkunft.

**Bildquellen-Register (Reisen)**

| Datei / Verwendung | Quelle | Lizenz | Eingetragen |
|---|---|---|---|
| – | Reisen verwendet derzeit **keine** fremden Bilder: Nutzerfotos, typografische Flächen, `app-icon` (geprüft 04.12.2026) | – | 04.12.2026 |

Neue Einträge: Pfad, Urheber/Quelle mit Link, Lizenz (Name und Version), Bedingungen (Namensnennung?), Datum, wer
geprüft hat. Bilder in der Demo folgen denselben Regeln.

## 3. Datenintegrität

- **Vorhandene Nutzerdaten bleiben erhalten.** Kein Feature löscht, überschreibt oder verschiebt Daten als
  Nebeneffekt.
- **Keine doppelten Datensätze:** Eindeutigkeit in der Datenbank absichern (UniqueConstraint), nicht nur in der
  Oberfläche. Wiederholte Anfragen idempotent machen (`@idempotent`, `get_or_create`, Zuordnungstabellen wie
  `TripExpenseBooking`, `PushDelivery`). Vor dem Anlegen vorhandene Treffer vorschlagen, wo Dubletten wahrscheinlich
  sind (Beispiel: Buchung in Finanzen verknüpfen statt neu anlegen).
- **Sichere Migrationen:** nur hinzufügend, mit sinnvollen Standardwerten; Datenumschreibungen mit Freigabe und
  Rückweg. `makemigrations --check` vor jeder Übergabe.
- **Stabile IDs:** Primärschlüssel ändern sich nie; aus einem Entwurf wird eine Reise mit derselben ID; Links
  (`?trip=<id>`) bleiben gültig.
- **Löschen und Archivieren nachvollziehbar** (siehe Tabelle). Wer löscht, sieht vorher, was mitgeht.
- **Geld exakt:** `DecimalField` mit zwei Nachkommastellen, Übertragung als String, Rundung `ROUND_HALF_UP` nur an
  definierter Stelle; Originalbetrag und Originalwährung werden nie überschrieben; Umrechnungen mit festgehaltenem
  Kurs und Kursdatum; ohne Kurs wird nichts geraten.

| Objekt | Löschen / Archivieren | Was passiert mit Verbundenem |
|---|---|---|
| Reise | „Absagen“ (Status `CANCELLED`, bleibt sichtbar) oder endgültig löschen mit Bestätigung | Inhalte der Reise werden mitgelöscht; Verbindungen und abgeleitete Kalendereinträge verschwinden; Buchungen in Finanzen bleiben (eigene Daten) |
| Abgeschlossene Reise | Status `DONE`, bleibt unter „Vergangene Reisen“ | Bordkarten werden nach der Reise serverseitig entfernt (`cleanup_expired`), die Offline-Kopie auf dem Gerät beim nächsten Öffnen |
| Entwurf | löschen mit Bestätigung | gemerkte Ideen bleiben, nur die Zuordnung fällt weg |
| Idee | löschen mit Bestätigung | Kopien anderer bleiben (sie gehören ihnen) |
| Ausgabe | löschen mit Bestätigung | Zuordnung zu Finanzen fällt weg, die Buchung in Finanzen bleibt |
| Buchung in Finanzen aus Reise | „Rückgängig“ | nur hier angelegte Buchung wird weich gelöscht; verknüpfte bleibt |
| Dokument | löschen mit Bestätigung | Datei wird entfernt, Offline-Kopie auf dem Gerät beim nächsten Abgleich |
| Push-Gerät | entfernen bzw. beim Abmelden | keine weiteren Mitteilungen; Versandprotokoll nach 60 Tagen gelöscht |
| Konto | Konto löschen (DSGVO) | alle eigenen Reisedaten; Teilnahme an fremden Reisen endet |

## 4. UX-Qualität

### 4.1 Zustände – jede Ansicht und jede Aktion hat alle sechs

| Zustand | Pflicht |
|---|---|
| Loading | sichtbarer Hinweis mit `role="status"` („Wird geladen …“), keine leere Fläche, kein Layoutsprung |
| Empty | erklärt in einem Satz, was hierher gehört, und bietet die passende Aktion |
| Error | sagt, was nicht ging, in Alltagssprache, mit „Erneut versuchen“; `role="alert"`; nie technische Fehlertexte |
| Success | knappe Bestätigung (`role="status"`) oder sichtbares Ergebnis an Ort und Stelle |
| Disabled | Grund erkennbar (Text oder Hinweis), Knopf während des Speicherns mit Verlaufstext („Wird gespeichert …“), keine Doppelabsendung |
| Offline | was offline verfügbar ist, bleibt nutzbar und zeigt seinen Stand; Schreibaktionen erklären, dass Netz nötig ist |

### 4.2 Formulare
- Vollständige Validierung im Backend; im Frontend dieselben Regeln als Hilfe – Fehler **erst nach dem ersten Absenden**,
  danach live korrigiert; Fehlermeldung am Feld, verständlich und mit Lösung („Bitte einen Betrag wie 84,50 angeben.“).
- Pflichtfelder sparsam; optionale Felder als „optional“ gekennzeichnet.
- Beträge mit Komma oder Punkt; Datumsauswahl über `app-date-picker` mit sinnvollen Grenzen.

### 4.3 Bestätigungen
- Bestätigungsdialog vor allem, was Daten löscht, Dritte betrifft oder nicht rückgängig zu machen ist; der Dialog
  nennt Objekt und Folge. Rückgängig-Möglichkeit, wo sinnvoll, statt Rückfrage.

### 4.4 Keine Attrappen
- Keine funktionslosen Knöpfe, keine vorgetäuschten Funktionen, keine „bald verfügbar“-Elemente in der echten App.
- Nicht verfügbare Funktionen werden nicht angezeigt oder mit ehrlichem Grund erklärt (Beispiel Push: „In diesem
  Browser nicht verfügbar“ statt eines wirkungslosen Knopfes).
- Die Demo verhält sich wie die echte App; was die Demo nicht kann (z. B. Fotos speichern), sagt sie.

### 4.5 Barrierefreiheit (WCAG 2.2 AA) und ältere Nutzer
- Kontrast ≥ 4,5:1 für Text, ≥ 3:1 für Bedienelemente und Fokus; sichtbarer Fokus überall.
- Bedienziele ≥ 44 × 44 px (WCAG 2.5.8 mindestens 24 px – Reisen verlangt mehr), ausreichend Abstand dazwischen.
- Vollständig per Tastatur bedienbar; Dialoge halten den Fokus und geben ihn zurück.
- Text vergrößerbar bis 200 % ohne Verlust; keine Information nur über Farbe, Hover oder Bewegung.
- Für ältere Nutzer: Grundschrift nicht kleiner als die globale Textgröße, klare Begriffe statt Fachjargon
  („Online-Check-in ist offen“), Datums- und Uhrzeitangaben ausgeschrieben, wenige Schritte, keine Zeitlimits,
  Bestätigung nach jeder wichtigen Aktion, keine überraschenden Bewegungen (`prefers-reduced-motion`).
- Geprüft mit axe (`@axe-core/playwright`, Tags `wcag2a`, `wcag2aa`) hell und dunkel bei 390 px und Desktop, dazu
  stichprobenhaft bei 320 px und mit 200 % Zoom.

## 5. Entwicklungsregeln

- **Vorher analysieren:** bestehenden Code, Doku und Tests der betroffenen Stelle lesen; prüfen, ob es das Verhalten
  schon gibt (`AGENTS.md` § 1, Schritte 1–4).
- **Nach jeder Phase testen:** die relevanten Tests laufen lassen und nur tatsächlich gelaufene Ergebnisse berichten
  (Umfang: `docs/travel/TRAVEL_DEFINITION_OF_DONE.md` § 3).
- **Andere Bereiche nur berühren**, wenn ein gemeinsamer Baustein oder eine Integration es erfordert; dann deren Tests
  mitlaufen lassen und die Änderung im Bericht nennen.
- **Gesonderte Freigabe** für destruktive Migrationen, grundlegende API-Brüche und umfangreiche Änderungen außerhalb
  von Reisen (`docs/travel/TRAVEL_ARCHITECTURE_PRINCIPLES.md` § 5).
- **Dokumentieren:** Entscheidungen in `docs/DECISIONS.md`, Umsetzung in `docs/REISEN_V1.md`, Design in
  `docs/DESIGN_SYSTEM.md`/`DESIGN.md`, Stand in `docs/reisen/REISEN_DEVELOPMENT_STATUS.md` – mit Einschränkungen und
  echten Testergebnissen.
