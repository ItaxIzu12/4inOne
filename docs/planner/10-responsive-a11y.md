# Planner Phase 10 – Responsive & Barrierefreiheit (Bericht)

Stand 18.12.2026. Auftrag: „Veyora Planner – Phase 10: Responsive Experience & Accessibility“ (Produktname bleibt
**Lumiknot**). Ergänzt `10-quality.md` (11.12.2026: Regression, axe bei 390/1440 px, Abfragezahlen, Lazy Loading der
Notizen). Geprüft wurden alle fünf Planner-Reiter (Übersicht, Kalender, Aufgaben, Notizen, Projekte & Ziele) mit
Schnellerfassung, Formularen, Dialogen, Filtern und Suche sowie den Verknüpfungen aus Phase 09.

**Grundsatz:** Diese Prüfung belegt **keine vollständige WCAG-2.2-AA-Konformität**. Automatisch geprüft sind die
axe-Regeln (WCAG 2.0–2.2 A/AA), Überlauf, Textabstände, Tastaturabläufe und reduzierte Bewegung; manuelle Prüfungen mit
echten Screenreadern (VoiceOver, NVDA, TalkBack), echten Touchgeräten und Browser-Zoom 200/400 % stehen aus (§ 6).

## 1. Geprüfte Bildschirmgrößen und Methode

| Breite | Gerät (Annahme) | Messung | Sichtprüfung (Screenshot) |
| --- | --- | --- | --- |
| 320 px | kleines Handy, auch 1280 px bei 400 % Zoom | Überlauf, Touchflächen, axe hell | alle 5 Reiter |
| 375 px | Handy | Überlauf, Touchflächen | – |
| 390 px | Handy (Referenz) | Überlauf, Touchflächen, Textabstände, Touchgerät | Notizen, Kalender (Phase 09) |
| 768 px | Tablet hoch | Überlauf, Touchflächen, axe hell/dunkel | alle 5 Reiter |
| 1024 px | Tablet quer / kleines Notebook | Überlauf, axe hell | – |
| 1440 px | Notebook (Referenz) | Überlauf, Tastatur, Bewegung | – |
| 1920 px | großer Bildschirm | Überlauf, axe hell/dunkel | Übersicht, Aufgaben |

Screenshots: Playwright (Chromium) in der Demo mit abgeschaltetem Server, ganze Seite. **Figma:** Die drei Entwürfe aus dem
Masterprompt (8-6 Übersicht, 8-125 Kalender-Woche, 8-321 UI-Muster) zeigen nur Desktop im Hellmodus – für Handy-,
Tablet- und Dunkelansichten gibt es keine Vorlage; verglichen wurde dort mit dem globalen Designsystem (`DESIGN.md`,
`docs/DESIGN_SYSTEM.md`, `03-design-system.md`). Der Desktop-Abgleich mit Figma steht im Abschlussbericht (Phase 11). Achtung Messfalle: `html` hat `overflow-x: hidden`, `scrollWidth`
allein zeigt Überlauf deshalb nie – die neue Prüfung sucht jedes Element, das ungeschnitten über den rechten Rand ragt.

## 2. Befunde

| # | Befund | Breite | Bewertung |
| --- | --- | --- | --- |
| B1 | Kopfknopf („Termin hinzufügen“ …) bricht in zwei Zeilen um und wird schmal | 768 px | behoben (§ 3) |
| B2 | Herkunftschips im Kalenderfilter 36 px hoch, ohne erweiterte Trefferfläche (die Filterleiste der Aufgaben hatte sie schon) | < 1024 px | behoben |
| B3 | Notizen: Suche neben der Sortierung auf „Suche“ abgeschnitten | 320 px | behoben |
| B4 | Notizen am Handy: „Neue Notiz“ und fester Knopf „Notiz erstellen“ untereinander – zwei gleiche Aktionen | ≤ 760 px | behoben |
| B5 | Bildschirmtastatur: feste Hauptaktion und untere Navigation bleiben beim Tippen stehen; Android schiebt sie über die Tastatur und deckt Feld und Vorschläge zu | Touch ≤ 760 px | behoben |
| B6 | Phase 09 hatte das neue Modell nicht im Datenexport und den neuen Befehl nicht im Betriebsplan (2 Backend-Tests rot, beim Gesamtlauf gefunden) | – | behoben (§ 3) |
| – | Querscrollen der Seite | alle | keiner gefunden |
| – | axe-Verstöße | 320/768/1024/1920, hell und dunkel | keine |
| – | Elemente außerhalb des Bildschirms | alle | nur in wischbaren Leisten (Reiter, Planner-Navigation, Kalenderchips) – gewollt |
| – | Projektkarte: Titelknopf 21 px hoch | alle | kein Fehler: `::after` macht die ganze Karte zur Trefferfläche |
| – | Haushalt-Schalter (Checkbox 22 px) | alle | kein Fehler: steht in einem `label`, die ganze Zeile ist Trefferfläche |
| – | Globale Elemente unter 44 px (Sprunglink 40 × 28, Kontoknopf 42 px, Suchfeld 42 px) | Handy | außerhalb des Planners, WCAG 2.5.8 (24 px) erfüllt – unverändert |
| – | Große Bildschirme | 1920 px | Inhalt bleibt auf `--content-max-width` begrenzt, mittig; Aufgaben/Notizen/Projekte zweispaltig (Navigation + Liste) – keine gestreckten Zeilen |

Bereits vorhanden und bestätigt: Safe Areas (`env(safe-area-inset-bottom)` an Navigation und Hauptaktion), globale
Regel für reduzierte Bewegung, sichtbarer Fokus (`:focus-visible`), Fokusfalle und -rückgabe in `app-modal`, Tagesansicht
mit Datumsleiste als Standard am Handy, wischbare Planner-Unternavigation statt zweiter Leiste neben der globalen
Navigation, Alternative zu Drag-and-drop (Termin und Zeitblock lassen sich über das Formular verschieben, Phase 05/06).

## 3. Verbesserungen

| Befund | Änderung | Datei |
| --- | --- | --- |
| B1 | Kopfknopf `white-space: nowrap; flex-shrink: 0` | `features/organization/organization.scss` |
| B2 | `.filters__chip` 36 px sichtbar, 44 px Treffer (`::after`, wie `planner-filter-bar`) | `calendar/org-calendar.scss` |
| B3 | `.nlist__tools` bricht um, Suche `flex: 1 1 160px` | `notes/org-notes.scss` |
| B4 | `.nlist__new` ≤ 760 px ausgeblendet (fester Knopf bleibt) | `notes/org-notes.scss` |
| B5 | Am Touchgerät (`pointer: coarse`, ≤ 760 px) verschwinden `app-mobile-action`, `app-bottom-nav` und `.mobile-nav`, solange ein Textfeld, Auswahlfeld oder Editor den Fokus hat; Checkboxen, Datum, Zeit zählen nicht. Gilt global (alle Bereiche), reines CSS (`:has`) | `src/styles.css` |
| B6 | `HiddenDerivedItem` im Datenexport (`ausgeblendete_kalendereintraege`); `check_connections` als Werkzeug ohne Zeitplan im Betriebstest und in `deploy/ANLEITUNG.md` | `backend/datenexport/export.py`, `backend/core/test_deploy_schedule.py` |

Kein neues Token, keine neue Farbe, kein neues Symbol, keine neue Komponente.

## 4. Interaktionsqualität und Performance (geprüft, ohne Änderung)

- **Zustände:** Laden (`role="status"`), Fehler mit „Erneut versuchen“, leere Zustände in Liste und Kalender, Speichern
  mit `app-save-feedback`, Rückgängig nach Mehrfachauswahl (Phase 06), Bestätigung vor dem Löschen (`app-confirm-dialog`)
  sind vorhanden und durch die Phasen-Specs abgedeckt. Netzwerkfehler bei Zusatzdaten (Fristen, verknüpfte Einträge)
  bleiben still, der Kalender funktioniert weiter (Phase 09).
- **Lange Texte:** Ein 90 Zeichen langes Wort als Aufgabentitel bricht bei 320 px um (Aufgaben und Übersicht, Test).
- **Performance:** keine neue Messung nötig. Abfragezahlen sind seit Phase 10 (11.12.) unabhängig von der Datenmenge
  (`test_planner_performance.py`), der Notizbereich lädt nachträglich, der Monatskalender zeigt je Tag zwei Einträge und
  „+n weitere“. Es gibt **keine Pagination** der Aufgaben- und Notizlisten – bei sehr großen Beständen (Tausende Einträge)
  wäre das der nächste Schritt; mit realistischen Mengen (dutzende bis wenige hundert) nicht nötig. Keine
  unbegründete Optimierung.

## 5. Tests

Neu `e2e/planner-responsive.spec.ts` (19):

- 7 Breiten × 5 Reiter: nichts ragt über den Rand;
- axe in 6 Kombinationen: 320 hell, 768 hell/dunkel, 1024 hell, 1920 hell/dunkel;
- Textabstände WCAG 1.4.12 bei 390 px;
- lange Titel bei 320 px;
- Kopfknopf einzeilig bei 768 px;
- Tastatur: Reiter mit Pfeiltasten, Dialog hält den Fokus, sichtbarer Fokus, Escape gibt ihn zurück;
- reduzierte Bewegung;
- Touchgerät: feste Leisten verschwinden beim Tippen und kommen zurück.

Zusammen mit `planner-a11y.spec.ts` (390/1440 px, hell/dunkel, Reiter, Kalenderansichten, Dialoge) ist axe in allen
sieben Breiten abgedeckt (375 px nur über die Überlaufprüfung).

## 6. Offene Einschränkungen

- Keine Prüfung mit echten Screenreadern und echten Geräten (iOS-Tastatur, Android-Tastatur); die Tastaturregel ist im
  Chromium-Touch-Modus getestet, nicht auf einem Telefon.
- Browser-Zoom 200 %/400 % nicht direkt gemessen; 400 % entspricht der 320-px-Prüfung, 200 % der 768-px-Prüfung.
  Die App rechnet Schriftgrößen in `px`/`rem` aus Tokens – ein reines Vergrößern der Systemschrift (ohne Zoom) wurde
  nicht geprüft.
- Kalenderfilterchips stehen in Zeilen mit 6 px Abstand; die 44-px-Trefferflächen benachbarter Zeilen überlappen um
  2 px (wie bei der Aufgaben-Filterleiste).
- Globale Elemente außerhalb des Planners (Kopf, Kontomenü) nicht verändert.
- Keine Pagination der Listen (§ 4).
- Keine Figma-Vorlage für Handy, Tablet und Dunkelmodus.
