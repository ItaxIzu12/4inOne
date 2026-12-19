# Lumiknot Travel – Accessibility-Audit

Stand: 19.12.2026. Auftrag „Lumiknot Travel – Accessibility & Usability Audit“. Maßstab ist WCAG 2.2 AA. Dieses Audit
behauptet **keine vollständige WCAG-Konformität**: Es prüft Travel automatisch und von Hand im Browser (Chromium), nicht
mit echten Screenreadern und nicht mit Menschen mit Behinderung. Die Usability-Seite steht in
`TRAVEL_USABILITY_AUDIT.md`.

## 1. Umfang

Alle Travel-Seiten der Demo (`/demo/reisen…`): Start, Meine Reisen, Flüge & Bordkarten, Dokumente, Entdecken, eine Reise
mit allen Reitern (Übersicht, Ablauf, Buchungen, Vorbereitung, Packliste, Budget, Dokumente), eine zweite Reise, alle
Dialoge und Blätter (Reise anlegen/bearbeiten, Buchung, Programmpunkt, Aufgabe, Dokument, Ausgabe, Bordkarte, Teilen,
Einladen, Löschen) und die Offline-Seite. Dazu die Profil-Karte „Reise-Erinnerungen“ (R4).

## 2. Methoden

| Methode | Werkzeug | Was |
|---|---|---|
| Automatisch | axe-core (`wcag2a`, `wcag2aa`, `wcag21a`, `wcag21aa`, `wcag22aa`) | 13 Seiten hell und dunkel (`e2e/reisen-a11y.spec.ts`, `e2e/dark-mode-a11y.spec.ts`), dazu jeder Dialog einzeln |
| Dialog-Crawler | Playwright, einmaliges Skript | 73 Dialoge und Blätter: Name, `aria-modal`, Fokus im Dialog, Escape, Fokus zurück zum Auslöser, Felder ohne Beschriftung, axe im offenen Dialog |
| Tastatur-Durchlauf | Playwright, einmaliges Skript | 13 Seiten bei 390 × 844 (hell) und 1440 × 900 (dunkel): je bis zu 70 Tab-Schritte. Geprüft: sichtbarer Rahmen, Fokus nicht verdeckt, keine unsichtbaren Fokusziele, Bilder ohne `alt`, Endlos-Animationen bei reduzierter Bewegung, Text unter 12 px |
| Umfließen | `e2e/reisen-a11y.spec.ts`, `e2e/reisen-responsive.spec.ts` | 320/360/390/430 px, Tablet, Desktop ohne Querscrollen; Bedienelemente ≥ 44 px |
| Szenarien | Playwright bei 390 px | sieben Alltagsaufgaben aus dem Auftrag (siehe `TRAVEL_USABILITY_AUDIT.md` § 2) |
| Sichtprüfung | Screenshots hell/dunkel, 390 und 1440 px | Fokusrahmen, Bordkarte, Fehlermeldungen |

Die einmaligen Skripte lagen nur während des Audits in `frontend/e2e/` und sind gelöscht. Was dauerhaft geprüft
werden soll, steht jetzt in `frontend/e2e/reisen-tastatur.spec.ts` (§ 4).

## 3. Befunde und Korrekturen

| # | Befund | WCAG | Ursache | Korrektur |
|---|---|---|---|---|
| A1 | Zeilenmenü (⋯) per Tastatur: Das Menü schloss sofort wieder, wenn der Auslöser unten im Bild lag. Der Fokus fiel auf die Seite | 2.1.1, 2.4.3 | Fokus auf den ersten Eintrag scrollte sanft; `closeOnOutsideScroll` wertete das als Scrollen der Seite | `focus({ preventScroll: true })` beim Öffnen und bei den Pfeiltasten (`shared/ui/data/row-menu.ts`, global, kompatibel) |
| A2 | Bei „Bewegung reduzieren“ landete der Fokus nie im Menü, in der Auswahl oder im Kalender, obwohl das Aufklappfeld offen war | 2.1.1, 2.4.3 | Die globale Regel `transition-duration: 0.01ms !important` macht aus jedem Element „transition: all“, auch für `visibility`. Beim Öffnen war das Feld noch einen Frame unsichtbar, der Browser verwarf den Fokus | In derselben Media-Query `[popover], [popover] * { transition: none !important }` (`styles.css`, global). Betrifft nur Nutzer mit reduzierter Bewegung, dort alle Aufklappfelder |
| A3 | Dialoge, die vom Hauptknopf am Handy geöffnet werden („Reise erstellen“, „Dokument hinzufügen“, „Idee hinzufügen“): Nach dem Schließen stand der Fokus auf der Seite statt auf dem Knopf | 2.4.3 | Der Hauptknopf ist ausgeblendet, solange ein Dialog offen ist; `focus()` beim Schließen ging ins Leere | `Modal.restoreFocus()`: erst sofort, sonst einmal nach dem nächsten Rendern, wenn der Fokus noch auf `body` liegt (`shared/ui/modal/modal.ts`, global, kompatibel) |
| A4 | Bordkarten-Dialog hieß „DUSDüsseldorfVRNVerona…“; Tab verließ den Dialog nach dem letzten Knopf | 4.1.2, 2.4.3 | Sichtbare Codes und Städte zählten zum Namen; eigener Vollbild-Dialog ohne Fokusfalle | Codes `aria-hidden`, Name „Bordkarte Düsseldorf nach Verona“; Tab/Umschalt+Tab wandern im Dialog im Kreis (`boarding-pass-view.*`) |
| A5 | Am Handy verschwand der Fokus unter der klebenden Kopfleiste (156 px) oder unter Navigation und Hauptknopf | 2.4.11 | Browser scrollt Fokus nur knapp ins Bild | `scroll-padding-top/bottom` unter 760 px, mit Hauptknopf mehr Abstand unten (`styles.css`) |
| A6 | Kein Fokusrahmen an Bordkarten-Knöpfen, Offline-Reisen, Offline-Seite (außerhalb Travel auch: Vorrat-Dialog im Haushalt, Zeitraster im Kalender) | 2.4.7 | `outline: 3px solid var(--focus-ring, …)` ist ungültig, weil `--focus-ring` schon „3px solid Farbe“ ist. Der Browser verwarf die ganze Angabe | `outline: var(--focus-ring)` bzw. `--focus-color` (5 Travel-Dateien, `offline-page.scss`, `pantry-stock-dialog.scss`, `org-time-grid.scss`) |
| A7 | Kategorie-Auswahl in der Packliste: Fokus kaum sichtbar | 2.4.7 | Nur Farbwechsel | eigener Rahmen in `--blue` (`trip-packing.scss`) |
| A8 | Monatskürzel auf den Kalenderblättern in Meine Reisen 10–11 px | (Lesbarkeit, kein AA-Kriterium) | — | 12 px (`trip-list.scss`) |

Die Korrekturen A1, A3–A5 und A7 liegen im lokalen Commit `b94d94ab` des Nutzers, A2, A6 und A8 sind noch nicht
committet.

## 4. Was geprüft ist und dauerhaft getestet wird

- `e2e/reisen-tastatur.spec.ts` (neu): Fokus zurück zum Hauptknopf nach Escape (A3); Zeilenmenü bleibt per Tastatur
  offen, Pfeile, Escape gibt den Fokus zurück, mit reduzierter Bewegung (A1, A2); Bordkarte mit lesbarem Namen,
  Fokusfalle und sichtbarem Rahmen (A4, A6); 40 Tab-Schritte in der Packliste bei 390 px ohne verdeckten Fokus (A5).
- `e2e/reisen-a11y.spec.ts`, `e2e/dark-mode-a11y.spec.ts`: axe hell und dunkel ohne Befund, kein Querscrollen,
  44-px-Klickflächen.
- `e2e/reisen-tastatur.spec.ts` prüft auch „Adresse kopieren“ auf der Buchungskarte: per Enter, Ansage, Zwischenablage, 44 px, axe ohne Befund (Name beginnt mit dem sichtbaren Text, WCAG 2.5.3). Unit: `bookings/trip-bookings.spec.ts`.
- `e2e/boarding-pass.spec.ts`, `e2e/reisen.spec.ts`: suchen die Bordkarte jetzt unter ihrem neuen Namen.
- Ohne Befund geblieben: alle 73 Dialoge mit Name, `aria-modal`, Fokus innen, Escape und Rückkehr (außer A3/A4); keine
  Felder ohne Beschriftung; alle Bilder mit `alt` (dekorative leer); keine Endlos-Animation bei reduzierter Bewegung;
  Fehlermeldungen in Formularen sind über `aria-invalid` und `aria-describedby` mit dem Feld verbunden, der Fokus
  springt zum ersten Fehler.
- Farbe allein: Budget „über Budget“ steht als Text, Kategorienbalken haben eine Legende mit Beträgen, verspätete
  Aufgaben tragen ihren Fälligkeitstext neben der Farbe, Status als Beschriftung (`app-status-label`).

## 5. Offene Grenzen

| # | Punkt | Warum offen |
|---|---|---|
| G1 | Kein Test mit VoiceOver, TalkBack oder NVDA | Werkzeug fehlt in der Umgebung; geprüft ist nur der Barrierefreiheitsbaum |
| G2 | Kein Test auf echten Geräten mit Bildschirmtastatur und Zoom des Systems | iOS-Simulator/Xcode fehlt (wie O16) |
| G3 | Globale Suche: Fokus im Dunkelmodus schwach (nur Randfarbe und ein sehr heller Schatten) | Globale Komponente, wird gerade parallel umgebaut; nicht angefasst |
| G4 | Angehakte Kästchen im Dunkelmodus mit wenig Kontrast (`--lk-night-600`) | Token-Änderung, braucht Freigabe (`BRAND_GOVERNANCE.md` § 5) |
| G5 | Restfall Zeilenmenü: Wer zu einem Auslöser außerhalb des Bildes tabbt und sofort Enter drückt, während die Seite noch sanft scrollt, kann das Menü schließen | Zeitfenster unter 300 ms; ohne „Bewegung reduzieren“ |
| G6 | Textabstände (1.4.12) nur stichprobenartig | Kein eigenes Prüfskript; Layouts nutzen keine festen Höhen für Text |
| G7 | Zielgröße im Haushalt › Einkaufen: Knöpfe unter der Leiste „Einkauf abschließen“ zählt axe als verdeckt | Außerhalb Travel; Knöpfe rücken beim Scrollen und Fokussieren darüber (`scroll-padding-bottom`) |
