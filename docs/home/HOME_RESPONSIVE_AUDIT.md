# Lumiknot Home – Responsive-Audit (Home Phase 10)

Stand 14.12.2026. Auftrag: [00-auftrag.md](00-auftrag.md) „Auftrag Phase 10“. Barrierefreiheit:
[HOME_ACCESSIBILITY_AUDIT.md](HOME_ACCESSIBILITY_AUDIT.md), Abläufe: [HOME_USABILITY_REPORT.md](HOME_USABILITY_REPORT.md).

## 1. Vorgehen

Geprüft wurde der Demo-Haushalt (`/demo/haushalt`, gleiche Komponenten und Regeln wie mit Konto) mit dem
reproduzierbaren Audit `frontend/e2e/haushalt-audit-phase10.spec.ts` und von Hand in der Browser-Vorschau.

```bash
cd frontend
npx playwright test e2e/haushalt-audit-phase10.spec.ts --project=chromium
# mit Bildschirmfotos und Messwerten je Ansicht und Breite unter test-results/home-audit/
AUDIT_SHOTS=1 AUDIT_REPORT=1 npx playwright test e2e/haushalt-audit-phase10.spec.ts --project=chromium -g " at "
```

Je Ansicht und Breite misst das Audit:

| Messwert | Grenze |
| --- | --- |
| waagerechter Überlauf der Seite | 0 px |
| abgeschnittene Elemente (rechts aus dem Bild, nicht in einem Scroll-Container) | keine |
| Text, der aus seinem eigenen Kasten läuft (überlagert Nachbarn) | keiner |
| Bedienflächen kleiner 24 × 24 px (WCAG 2.5.8) | keine |
| Eingabefelder unter 16 px Schrift bis 430 px (iOS zoomt sonst beim Antippen) | keine |
| Hauptknopf eines Dialogs erreichbar (im Bild oder durch Scrollen im Dialog) | immer |
| axe (WCAG 2.0/2.1/2.2 A und AA, inkl. `target-size`) | keine Verstöße |

Zusätzlich gemessen, aber nicht als Fehler gewertet: Flächen zwischen 24 und 40 px (`smallTouch`) und Text unter 12 px.

## 2. Geprüfte Größen und Ansichten

**Breiten:** 320, 375, 390, 430, 768, 1024, 1440, 1920 px (Höhe 740 bis 430 px, 1024 bei 768 px, sonst 900).
**Niedrige Fenster / Querformat / offene Bildschirmtastatur:** 740 × 360, 390 × 420, 1024 × 600 für alle acht Dialoge.

**18 Ansichten:** Übersicht, Aufgaben, Routinen, Einkauf, Vorräte, Inventar, Verträge, Aufgabe anlegen,
Einkaufsmodus, Einkauf abschließen, Vorratsdetail, Vorrat verbrauchen, Vorrat anlegen, Gegenstand (Überblick, Wartung,
Dokumente), Gegenstand anlegen, Einkaufsartikel über die Schnellaktion.

Ergebnis nach den Korrekturen: **219 von 219 Audit-Tests bestanden** (144 Breiten-Tests, 24 Querformat/Tastatur,
7 Fokus, 6 Dialog-Tastatur, 36 dunkel, 2 Abläufe).

## 3. Behobene Probleme

| # | Breite | Problem | Korrektur |
| --- | --- | --- | --- |
| R1 | 320 | Übersicht „Heute“: Fälligkeit („seit gestern überfällig“) nahm 157 px, der Titel brach Buchstabe für Buchstabe um („Pflan-zen“) | bis 560 px stehen Fälligkeit und Priorität unter dem Titel (`today-tab.scss`) |
| R2 | 320 | Seitentitel „Haushalt“ lief in die Mitglieder-Kreise | bis 360 px entfallen die Kreise im Kopf (`household.scss`); die Mitglieder stehen weiter in den Dialogen |
| R3 | 320 | Karte „Einkaufslisten“: „Alle Listen“ ragte 18 px über den Rand | Kartenkopf darf umbrechen (`.card-head`, `today-tab.scss`) |
| R4 | 320–430 | Einkaufsliste: Abhaken und Zeilenmenü auf 36 px gequetscht | Spalten 44 px (`shopping-tab.scss`, Gruppenkopf und Zeile) |
| R5 | 320 | Gruppenüberschrift „Kühlregal“ lief über „0 von 3“ | Überschrift bricht um (`overflow-wrap`, `hyphens`) |
| R6 | 320–430 | Einkaufsmodus: Einheit („Becher“, „Stück“) und „von Sophie“ im Wagen liefen aus der Spalte | eigene Spalten für Modus-Zeilen und „Im Wagen“ |
| R7 | 320 | Verknüpfungshinweis „Berlin Wochenende“ wurde mitten im Wort getrennt | `overflow-wrap: break-word` statt `anywhere` (`link-hints.ts`) |
| R8 | 320–430 | Routinen am Handy: Zeilenmenü 28 px breit | Spalte 44 px (`routines-tab.scss`) |
| R9 | alle Touch-Geräte | Eingaben unter 16 px (Suche 15 px, Mengenfeld im Abschluss 13 px) – iPad und große Handys zoomten beim Antippen | 16 px auch bei `(pointer: coarse)`: `form-controls.css`, `search-field.ts`, `global-search.scss`, `shopping-checkout.scss` |
| R10 | 390 | Gegenstand: gewählter Reiter „Dokumente“ stand abgeschnitten am Rand | gewählter Reiter scrollt ins Bild (`inventory-detail.html`) |
| R11 | 1024, 1920 | Zeilen unter der festen Leiste „Einkauf abschließen“ / Einkaufsmodus konnten beim Tabben verdeckt sein | `scroll-padding-bottom: 112px`, solange eine Leiste steht (`styles.css`) |

## 4. Was bewusst bleibt

- **Reiterleisten scrollen waagerecht** (Haushalt-Reiter bei 320 px, Reiter im Gegenstand): bewährtes Muster aus allen
  Bereichen, die gewählte Lasche ist jetzt immer sichtbar. Kein Umbau auf ein Menü.
- **Einkaufsliste am Handy:** Namensspalte ist bei 320 px schmal (Name bricht auf zwei Zeilen). Menge und 44-px-Knöpfe
  haben Vorrang; zweizeilige Namen sind lesbar.
- **Flächen zwischen 24 und 44 px** (WCAG AA erfüllt, AAA nicht): Filter-Chips der Routinen (36 px), Laden-Chip im
  Abschluss (36 px), kleine Textknöpfe (38 px). Chips und Stift in der Einkaufsliste sind sichtbar 32 px, haben aber eine
  unsichtbare 44-px-Tippfläche.
- **Feste Leisten** (Hauptknopf `.mobile-action`, Einkaufsleiste, Moduswerkzeuge) decken unten Inhalt ab; die Seite hat
  passenden Abstand, Fokus wird darüber gescrollt.

## 5. Nicht geprüft

- echte Geräte (iPhone/iPad Safari, Android Chrome), echte Bildschirmtastaturen und die dynamische Höhe der
  Adressleiste (`dvh`) – nur Chromium mit gesetzter Fenstergröße; die Tastatur wurde über niedrige Fenster angenähert;
- Firefox und Safari (WebKit) – das Projekt führt nur das Chromium-Projekt in CI;
- Browser-Zoom als echter Zoom; angenähert über die Breiten: 320 CSS-px entspricht 400 % Zoom bei 1280 px
  (WCAG 1.4.10), 768 px etwa 200 % bei 1440 px;
- Seiten mit Konto (Einrichtung, Verträge-Bearbeitung in Finanzen) – nur die Demo-Ansichten.
