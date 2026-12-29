# Lumiknot — Bereichsidentitäten

> Teil der Brand Governance (`docs/BRAND_GOVERNANCE.md`): verbindlich für den Charakter der vier Bereiche und ihre erlaubten Abweichungen.

Stand 28.11.2026. Ein Produkt, eine Marke, vier Bereiche. Jeder Bereich hat einen eigenen Charakter – erkennbar am
Logo-Element, am Akzent und an der Bildsprache –, aber kein eigenes Designsystem. Technik: Registry
`docs/BRAND_CONFIGURATION.md`, Tokens `docs/DESIGN_TOKENS.md` › Bereichs-Themes, Logo `docs/LOGO_USAGE.md`,
Bewegung `docs/MOTION_GUIDELINES.md`. Haltung und Ton: `docs/BRAND_IDENTITY.md`.

## Die vier Bereiche

| | Finanzen | Haushalt | Organisation | Reisen |
|---|---|---|---|---|
| Marke | Lumiknot Finance | Lumiknot Home | Lumiknot Planner | Lumiknot Travel |
| Technische ID | `finance` | `household` | `organization` | `travel` |
| Vermittelt | Vertrauen, Kontrolle, Wachstum | Wärme, Geborgenheit, Alltag | Struktur, Klarheit, Produktivität | Freiheit, Entdeckung, Erlebnisse |
| Logo-Element | oben links, Grün `#13A274` | oben rechts, Orange `#F59A42` | unten rechts, Violett `#7864E7` | unten links (liegt oben), Blau `#2197BE` |
| Akzent (Text/Fläche) | `#0E7957` | `#955E28` | `#5843C6` (seit 08.12.2026, Planner-Farbwelt) | `#126F9C` (seit 30.11.2026, Travel Editorial) |
| Symbol | `finance` (Brieftasche) | `household` (Haus) | `calendar` | `travel` (Flugzeug) |
| Bildsprache | klare Zahlen, ruhige Kurven, Kategorie-Farben | Räume, Hände, Dinge des Alltags | Raster, Zeitachse, Häkchen | Wege, Orte, Bordkarte |
| Tonfall | nüchtern, genau, ohne Bewertung | freundlich, entlastend | knapp, ordnend | offen, vorfreudig |

**Wie sich der Charakter zeigt – und wie nicht:**

- *Finanzen* zeigt Kontrolle über **Klarheit**: tabellarische Ziffern, eine große Zahl pro Ansicht, Urteile in Worten
  („im Budget geblieben“) statt Ampelflächen. Kein Grün als „gut“ allein, kein Rot als Alarmfläche.
- *Haushalt* zeigt Wärme über **Inhalt und Sprache** (Räume, Personen, Zuständigkeit) und die warme Akzentfarbe auf
  kleinen Flächen – nicht über verspielte Formen. Seit 11.12.2026 (Home Phase 03) eigene Farbwelt „Modern Interior“:
  Primary `#A85212`, Soft Peach, Walnut als Kopfkarten-Fläche, Warm Canvas als Grund nur im Haushalt; dunkel die
  globalen Nachtflächen (`docs/home/HOME_DESIGN_SYSTEM.md`).
- *Organisation* zeigt Struktur über **Raster und Rhythmus** (Tag, Woche, Zeitachse) – nicht über zusätzliche Linien
  oder Rahmen.
- *Reisen* zeigt Freiheit über **Orte und Wege** (Ziel, Route, Bordkarte, Flugkarte) – nicht über Fotos als
  Hintergrund oder Verläufe. Seit 30.11.2026 (E3) zusätzlich **eigene Fotos der Person** in gezielten Flächen
  (Titelbild der Reise, Ideenkarten, Kopf der nächsten Reise): nie als Seitenhintergrund, nie Stock- oder KI-Bilder,
  Text bevorzugt neben dem Foto; ohne Foto eine ruhige typografische Fläche.

## Was ein Bereich individualisieren darf

| Darf | Darf nicht |
|---|---|
| Akzentfarbe (`--area-accent`, `--area-soft`, `--area-fill`) für Symbole, aktive Markierungen, Balken, kleine Flächen | eigene Flächen-, Text- oder Linienfarben |
| fachliche Darstellungen: Diagramme, Kategorie-Farben, Bordkarte, Kalenderraster | eigene Schriften, Schriftgrößen-Skalen oder Gewichte |
| Bildsprache (Illustrationen, Symbole des Bereichs) | eigene Radien, Abstände, Schatten, Fokus-Stile |
| Texte und Beispiele im Tonfall des Bereichs | eigene Knopf-, Feld-, Karten- oder Dialog-Bausteine |
| das eigene Logo-Element hervorheben (`context`) | Logo umfärben, Elemente weglassen, eigenes Zeichen |

Gemeinsam bleiben: App-Shell, Navigation, Kopfkarte (`domain-layout.scss`), Bausteine aus `shared/ui`, Tokens,
Bewegung.

**Ausnahme Finance Evergreen (freigegeben 29.11.2026, `docs/BRAND_IDENTITY.md` § 12):** Im Dunkelmodus darf der
Finanz-**Inhalt** eigene grünstichige Flächen und Haarlinien tragen (Werte in `docs/DESIGN_SYSTEM.md` › Finanzen ›
Finance Evergreen). Flach wie freigegeben: kein Verlauf, kein Schatten, Radien der globalen Skala 8 · 12 · 16 (bereinigt
am 18.12.2026; Verlauf, Schatten und 20-/24-px-Radien waren eine nicht freigegebene Abweichung). Shell, Navigation, Schriften, Fokus und Bausteine bleiben gemeinsam. Kein
anderer Bereich leitet daraus eigene Flächen ab – außer mit eigener Freigabe (Travel Editorial).

**Ausnahme Travel Editorial (freigegeben 30.11.2026, E1–E3, `docs/BRAND_IDENTITY.md` § 12; Farben und Flächen umgesetzt
am 30.11.2026 in Reisen V2 Stufe 1 über `features/travel/shared/travel-editorial-theme.css`, eigene Fotos folgen mit
den Titelbildern):** Reise-Primitiven Primary `#126F9C` (Text, Knöpfe), Accent `#249BD1`
(nur Flächen, Balken, Grafik – nie normaler Text) und Soft Sky `#E8F5FC`. Im Reise-**Inhalt** zusätzlich eigene
Flächen Cloud `#F4F7FA`, Deep Ocean `#12394E` (Kopf-/Herokarte; Primary nie darauf), Text `#172C3C`, Haarlinien
`#DFE7ED` (nur dekorativ; Felder und Fokus behalten ≥ 3:1), dezente mehrschichtige Schatten als Komponenten-Tokens und
eigene Fotos (siehe oben). Dunkelwerte werden bei der Umsetzung abgeleitet und gemessen (alle Kontraste ≥ AA).
Shell, Navigation, Schriften, Fokus, Bausteine und das Logo (blaues Orbit-Element unverändert) bleiben gemeinsam.
Kontraste und Rollen: `docs/reisen/REISEN_PRODUCT_SPECIFICATION.md` § 11.

## Logo im Bereich

- Die **Hauptnavigation zeigt immer die vollständige Bildmarke** – alle vier Elemente. Im Bereich bleibt dessen
  Element voll, die anderen stehen auf 42 % Deckkraft (`<app-brand [context]>`; die App-Shell setzt den Kontext aus
  der URL). Die Marke bleibt eine; der Bereich ist nur betont.
- Auf der Startseite, in Einstellungen, Profil und öffentlichen Seiten: `global` (alle gleich).
- Kein bereichseigenes Logo, kein „Lumiknot Finance“-Schriftzug in der App; die englischen Bereichsnamen gelten für
  Marketing und Markenunterlagen.

## Technik in Kürze

```html
<div class="shell" data-area="travel">            <!-- setzt die App-Shell -->
  <app-brand context="travel" />                   <!-- Element Reisen voll, andere 42 % -->
  <span class="badge" style="color: var(--area-accent)">…</span>
</div>
```

- `data-area` und `context` haben dieselben Werte (`global` · `finance` · `household` · `organization` · `travel`),
  beide aus `brandAreaForUrl()` (`core/brand/brand.config.ts`).
- Komponenten, die sich dem Bereich anpassen sollen, verwenden `--area-*`; Komponenten mit fester Bedeutung
  (z. B. „Reise“-Marke auf der Startseite) verwenden weiter `--travel-accent` usw.
- Hell und dunkel funktionieren automatisch; Kontraste je Bereich: `docs/DESIGN_TOKENS.md` › Kontrast.

## Prüfung (28.11.2026)

| Punkt | Ergebnis |
|---|---|
| Wiedererkennbarkeit | alle vier Elemente immer sichtbar; Hervorhebung nur über Deckkraft, Form und Farbe gleich |
| Konsistenz | ein Logo-Baustein, eine Geometrie (`orbit.ts`), eine Registry; Shell, Navigation, Bausteine gemeinsam |
| Kontrast | Akzente ≥ 4,5:1 hell, ≥ 6,9:1 dunkel; die 42-%-Elemente sind Dekor (das Logo trägt den Namen als Text) |
| Barrierefreiheit | Bereich nie nur über Farbe: Name in Navigation und Seitentitel, aktiver Eintrag mit `aria-current` |
| Reduzierte Bewegung | Bereichswechsel ohne Übergang, Start-Moment ohne Zeichnen |
| Responsive | Logo ab 24 px Standard, darunter Kleinvariante; geprüft Desktop und 390 px, hell und dunkel |

## Neue Navigation (28.12.2026, D42)

Heute, Plan und Alles sind keine Bereiche und bekommen keine eigene Farbe. Bereichsseiten behalten Farbe und Logo-Kontext.
Favoriten in der Seitenleiste und Zeilen in Heute und Plan tragen die Farbe des Bereichs, zu dem sie führen.
