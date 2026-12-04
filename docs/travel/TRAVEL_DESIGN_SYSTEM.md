# Lumiknot Travel — Designsystem

Stand 04.12.2026 · verbindlich für den Reise-Inhalt. Travel ist **kein eigenes Designsystem**, sondern das globale
Lumiknot-System mit der freigegebenen Bereichs-Ausnahme „Travel Editorial“ (E1–E2, 30.11.2026,
`docs/SECTION_IDENTITY.md`). Dieses Dokument ordnet die Travel-Werte in die globalen Ebenen ein und legt fest, wie
Reise-Komponenten sie benutzen. Werte der Primitiven: `docs/DESIGN_TOKENS.md`. Bausteine: `TRAVEL_COMPONENT_LIBRARY.md`.
Bilder: `TRAVEL_IMAGE_GUIDELINES.md`, `TRAVEL_IMAGE_SOURCES.md`.

---

## 1. Was Travel gemeinsam hat – und was eigen ist

| Gemeinsam (nie ändern) | Eigen (Travel Editorial) |
|---|---|
| Logo: nur `<app-brand>`, Orbit unverändert, kein Travel-Logo, kein „Lumiknot Travel“-Schriftzug in der App | Akzent Primary `#126F9C` (Text, Knöpfe), Accent `#249BD1` (nur Grafik) |
| Schriften Inter/Manrope, Typo-Skala, vier Gewichte, tabellarische Ziffern | Inhaltsgrund Cloud, Text Reise-Tinte, Haarlinien |
| Icon-System `app-icon` (24er-Raster, Linie 1,8) | Deep Ocean für Kopf- und Bordkartenfläche |
| Radien 8 · 12 · 16, Abstände `--space-*`, Fokus, Bewegung | mehrschichtige dezente Schatten als Komponenten-Tokens |
| Bausteine `shared/ui` (Knöpfe, Felder, Dialoge, `app-card`, `app-status-label`, `app-progress-meter`, `app-state-block`) | Statusfarben der Reise über Hooks des globalen Status-Bausteins |
| App-Shell, Navigation, Kopfkarte | eigene Fotos in gezielten Flächen (`app-travel-media`) |

Richtung: **Modern Travel Editorial + Quiet Luxury** – Orte und Wege statt Stimmungsbilder, eine Hauptaussage je
Karte, große ruhige Typografie, viel Luft, sichtbare Kartenränder, keine Verläufe, kein Glas, keine 3D-Flugzeuge,
keine funktionslosen Elemente (`docs/BRAND_GOVERNANCE.md` § 3, Spezifikation § 11).

## 2. Token-Ebenen

```
Primitive   --lk-travel-*, --lk-ocean-*          shared/styles/tokens.css        Markenwerte, nie in Komponenten
Global      --travel-accent/-soft/-fill/-graphic styles.css, theme-dark.css      Bereichsfarbe überall (Navigation, Startseite)
Semantik    --travel-bg/-surface/-text/…         travel-editorial-theme.css      nur im Reise-Inhalt
Brücke      --surface-app, --text-primary, …     travel-editorial-theme.css      globale Namen → Travel-Semantik
Hooks       --status-<ton>-fg/-bg                travel-editorial-theme.css      färben app-status-label im Reise-Inhalt
```

Der Reise-Inhalt sind `.reisen-page` und Dialoge in `app-reisen` (Einbindung über `TravelEditorialTheme`). Shell und
Navigation bleiben global.

### 2.1 Semantische Travel-Tokens

| Gruppe | Token | Hell | Dunkel |
|---|---|---|---|
| Hintergrund | `--travel-bg` | Cloud `#F4F7FA` | Ozean 900 |
| Oberflächen | `--travel-surface` · `-raised` · `-sunken` | Weiß · Weiß · Cloud | Ozean 850 · 800 · 950 |
| | `--travel-surface-inverse` · `-inverse-deep` | Deep Ocean · Deep Ocean/Midnight | Deep Ocean · Ozean 950 |
| Text | `--travel-text` · `-secondary` | Reise-Tinte `#172C3C` · Slate 600 | Ozean-Text · Ozean-Text 2 |
| | `--travel-text-inverse` · `-inverse-secondary` | Weiß · Soft Sky | Ozean-Text · Ozean-Text 2 |
| | `--travel-link` | Primary | Primary dunkel `#6CC0EA` |
| Primäraktion | `--travel-action-primary` · `-hover` · `-pressed` · `--travel-on-action-primary` | Primary, 85 %/76 % mit Midnight, Weiß | Primary-Fläche dunkel, Weiß |
| Sekundäraktion | `--travel-action-secondary` · `-text` · `-border` · `-hover` | Weiß, Primary, Feldrand, Soft Sky | Ozean 850, Primary dunkel, Feldrand dunkel, Ozean 800 |
| Rahmen | `--travel-border` (dekorativ) · `--travel-border-strong` (≥ 3:1) | Haarlinie `#DFE7ED` · Feldrand | Ozean-Text 12 % · Feldrand dunkel |
| Schatten | `--travel-shadow-sm` · `-md` · `-lg` | 1–2 Schichten Deep Ocean 6–30 % | Innenlicht + tiefer Midnight-Schatten |
| Zustände | `--travel-state-hover` · `-pressed` · `-selected` · `-selected-text` · `-disabled` | Cloud · Haarlinie · Soft Sky · Primary · Tinte 45 % | Ozean 800 · 800 · Soft Sky dunkel · Primary dunkel · Ozean-Text 45 % |
| Status | `--travel-status-planned` · `-ongoing` · `-completed` · `-cancelled` · `-attention` (jeweils `-bg`) | Primary/Soft Sky · Erfolg · Slate/Cloud · Fehler · Warnung | Primary dunkel/Ozean 800 · Erfolg dunkel · Ozean-Text 2/950 · Fehler dunkel · Warnung dunkel |

Der Fokus bleibt global (`--focus-ring`), ebenso Feldränder (`--border-control`). `--travel-graphic` (Accent) ist die
einzige Stelle für Accent: Balken, Ringe, Linien – **nie** `color:` für Text. `npm run check:brand` bricht ab, wenn
Accent im Reise-Code als Textfarbe auftaucht.

### 2.2 Regeln für Komponenten

1. Neue Reise-Stile nutzen die semantischen Tokens oder die globalen Namen, nie Primitive oder Hex-Werte.
   Ausnahmen mit Grund im Code: Bordkarten-Code reines Schwarz auf Weiß (Scanner), Masken (`#000` in `mask`).
2. Text auf Deep Ocean nur `--travel-text-inverse(-secondary)`; Primary nie auf Deep Ocean (2,2:1).
3. Haarlinie `--travel-border` nur dekorativ (Kartenränder zwischen Flächen mit eigenem Inhalt); Bedeutung tragende
   Ränder (Felder, ausgewählte Optionen) brauchen `--travel-border-strong` oder Füllung plus Text.
4. Status immer als Wort über `app-status-label` mit Ton aus `STATUS_LABEL_TONE` – nie Farbe allein.
5. Karten: `--card-radius` (16), Rand sichtbar, Schatten `--card-shadow` (= `--travel-shadow-md`), keine Karte in Karte.

## 3. Kontraste (WCAG 2.x, gerechnet 04.12.2026)

Automatisch geprüft in `scripts/check-brand.mjs` (CI) aus den echten Werten in `tokens.css`.

| Paar | Kontrast | Mindestens | Rolle |
|---|---|---|---|
| Reise-Tinte auf Cloud | 13,36:1 | 4,5 | Text |
| Slate 600 auf Cloud · auf Soft Sky | 6,62 · 6,41 | 4,5 | Sekundärtext |
| Primary auf Weiß · Cloud · Soft Sky | 5,56 · 5,17 · 5,00 | 4,5 | Link, Text, Status „geplant“, ausgewählt |
| Weiß auf Primary | 5,56 | 4,5 | Primärknopf |
| Weiß · Soft Sky auf Deep Ocean | 12,20 · 10,98 | 4,5 | Kopf, Bordkarte |
| Accent auf Weiß · **auf Cloud** | 3,14 · **2,92** | 3 (Grafik) | nur Grafik auf Weiß; auf Cloud nie ohne Kontur, nie Text |
| Feldrand (Papier 600) auf Cloud | 3,69 | 3 | Formularfelder |
| Erfolg · Fehler · Warnung auf ihrer Tönung | 4,79 · 5,72 · 5,37 | 4,5 | Status unterwegs · abgesagt · Achtung |
| Ozean-Text · Ozean-Text 2 auf Ozean 850 | 13,98 · 8,32 | 4,5 | Text dunkel |
| Primary dunkel auf Ozean 850 · 800 | 8,02 · 6,77 | 4,5 | Link, ausgewählt, Status dunkel |
| Ozean-Text 2 auf Ozean 950 | 9,53 | 4,5 | Status „abgeschlossen“ dunkel |
| Feldrand dunkel (Night 400) auf Ozean 850 | 3,76 | 3 | Felder dunkel |
| Accent auf Ozean 850 | 5,17 | 3 | Grafik dunkel |

**Helle Blautöne auf Weiß:** Accent `#249BD1` und das Logo-Blau `#2197BE` erreichen auf Weiß nur ~3:1 und sind deshalb
nie Textfarbe. Für Text, Links, kleine Symbole mit Bedeutung und Knöpfe gilt Primary.

## 4. Typografie, Raum, Form

- Überschriften Manrope 700 (`--font-display`), Fließtext Inter; Reiseziele und Strecken groß und ruhig (Bordkarte:
  Abreiseort → Ziel als größte Zeile), Datumszeilen sekundär.
- Abstände nur `--space-*`; Karten 20/22 px innen (Handy 16), Abstände zwischen Abschnitten großzügig statt Linien.
- Radien: Karten 16, Felder/Knöpfe 12, Chips Pille. Keine übergroßen Radien.
- Schatten: `--travel-shadow-sm` für ruhige Listenzeilen, `-md` für Karten, `-lg` nur für schwebende Flächen.
- Bewegung global (`docs/MOTION_GUIDELINES.md`), Reisen ohne eigene Effekte.

## 5. Was nicht erlaubt ist

Eigenes Logo, eigene Schrift, eigene Knopf-/Feld-/Dialog-Bausteine, Verläufe (außer funktionalen Fortschrittsringen),
Glas, Neon, 3D-Flugzeuge, KI-Landschaften, Stockfotos, erfundene Bewertungen oder Preise, Text auf Fotos, Foto als
Seitenhintergrund. Änderungen an Primitiven, Akzent oder Bildsprache sind Stufe C (`docs/BRAND_GOVERNANCE.md` § 5).
