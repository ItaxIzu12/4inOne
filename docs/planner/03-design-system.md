# Planner Phase 03 – Premium Design Foundation („Calm Productivity“)

Stand 09.12.2026. Grundlage: `docs/planner/00-masterprompt.md`, `01-bestandsanalyse.md`, `02-farbtokens.md`,
`docs/DESIGN_SYSTEM.md`, `docs/DESIGN_TOKENS.md`, `DESIGN.md`. Diese Phase legt Tokens, Bausteine, Zustände und die
Navigation fest. Die Unterseiten selbst werden **nicht** umgebaut (erst ab Phase 04, nur auf Auftrag).

Ansehen: `npm start` → `/designsystem/planner` (nur Entwicklung, fehlt im Produktions-Build). Prüfung:
`npx playwright test e2e/planner-catalog.spec.ts --project=chromium`.

## 1. Haltung

„Calm Productivity“ heißt: der Planner zeigt, was jetzt zählt, und hält alles andere leise.

- **Ruhig statt dekorativ.** Flächen bleiben Karte/Ivory bzw. Nacht; Violett markiert Auswahl, heute, Fortschritt
  und das Projekt-Symbol – nie ganze Flächen. Deep Iris nur für die Kopfkarte der Übersicht.
- **Hierarchie über Schrift, nicht über Farbe.** Titel 16 px/500 (Zeile) bzw. Manrope 600 (Karte), Metadaten 13 px
  `--text-secondary`. Eine Zeile Metadaten, nicht drei.
- **Bedeutung nie nur über Farbe.** „Überfällig“, „Jetzt“, „Geändert“, „Pausiert“ stehen als Wort; Priorität hat eine
  Balkenform (1·2·3); Kalenderfarbe ist Leiste/Punkt, der Kalendername steht im Bildschirmleser-Text.
- **Eine Aktion je Fläche.** Zeile und Karte öffnen ihr Objekt; Abhaken ist ein eigener Knopf daneben. Keine
  verschachtelten Knöpfe, keine Hover-only-Aktionen.
- **Dunkel zuerst gedacht.** Jeder Baustein wurde zuerst im Dunkelmodus geprüft; der Standard des Themes bleibt
  „System“ (keine erzwungene Umstellung).
- **Referenzen** (Linear, Amie, Sunsama, Superlist, TickTick) nur für Dichte und Ruhe – keine Oberfläche übernommen.

## 2. Farb-Tokens

Keine neuen Markenfarben. Planner-Farben bleiben die freigegebenen aus `02-farbtokens.md`
(`--organization-accent/-soft/-fill/-on/-graphic/-deep/-on-deep/-on-deep-2`).

### 2.1 Planner-Komponenten-Tokens (Stufe B, `shared/styles/tokens.css` › Komponenten)

| Token | zeigt auf | Zweck |
|---|---|---|
| `--planner-row-min-height` | 56px | Aufgaben-/Agenda-Zeile (Treffer ≥ 44 px) |
| `--planner-row-gap` | `--space-3` | Abstand in der Zeile |
| `--planner-row-hover` | `--surface-hover` | Zeile unter dem Zeiger |
| `--planner-row-selected` | `--organization-soft` | gewählte Zeile |
| `--planner-title-size` / `--planner-meta-size` | `--fs-card-heading` / `--fs-meta` | Titel / Metadaten |
| `--planner-priority-high/-medium/-low` | `--error` / `--warning` / `--text-secondary` | Prioritätsbalken + Wort |
| `--planner-event-radius` | `--radius-sm` | Terminblock |
| `--planner-event-tint` | 12 % | Tönung des Terminblocks (`color-mix` Kalenderfarbe → Karte) |
| `--planner-today-fg` / `--planner-today-bg` | `--organization-accent` / `--organization-soft` | heute, „Jetzt“ |
| `--planner-selected-fg` / `--planner-selected-bg` | `--organization-on` / `--organization-fill` | gewählter Tag |
| `--planner-progress-track` / `--planner-progress-fill` | `--surface-pressed` / `--organization-graphic` | Fortschritt |
| `--planner-deep-bg/-fg/-fg-2` | `--organization-deep/-on-deep/-on-deep-2` | Kopfkarte Übersicht (Phase 04) |
| `--planner-card-padding` | `--space-4` | Projekt-/Notizkarte |

### 2.2 Kalenderfarben (vorher feste Werte, jetzt global)

Die sechs Kalenderfarben standen bisher als Hex-Werte in vier Organisation-Stylesheets und hatten **keine
Dunkelwerte** (dunkle Punkte auf Nacht 900). Jetzt: Primitive `--lk-cal-<farbe>` / `--lk-cal-<farbe>-dark` →
Semantik `--calendar-<farbe>` (hell/dunkel) → `[data-color='<farbe>'] { --cal }` in `styles.css`. Nur für Punkt,
Leiste, Rand – **nie Text**.

| Farbe | hell | auf Weiß | dunkel | auf Nacht 900 / 850 |
|---|---|---|---|---|
| Grün | `#2e8b57` | 4,25:1 | `#5fc48d` | 7,83 / 7,22 |
| Blau | `#2f6fb5` | 5,17:1 | `#7fb0f0` | 7,51 / 6,92 |
| Bernstein | `#b8741a` | 3,78:1 | `#e4a54e` | 7,85 / 7,23 |
| Rosé | `#c4456f` | 4,74:1 | `#f08aab` | 7,16 / 6,60 |
| Violett | `#7451b8` | 5,81:1 | `#b4a3f5` | 7,61 / 7,02 |
| Schiefer | `#5b6b7f` | 5,45:1 | `#9aa8b8` | 6,95 / 6,40 |

Alle ≥ 3:1 (Grafik, WCAG 1.4.11). Schrift im getönten Terminblock: Haupttext ≥ 15:1 hell / ≥ 10,4:1 dunkel,
Sekundärtext ≥ 6,0:1 / ≥ 5,8:1. Die hellen Werte sind unverändert; die Dunkelwerte und die Primitive sind neu
(freigegeben am 09.12.2026, `docs/BRAND_IDENTITY.md` § 12).

### 2.3 Gefahr-Knopf (global)

`--button-danger-bg` (Rot 700, beide Modi), `--button-danger-bg-hover`, `--button-danger-fg` (Weiß, 6,54:1). Behebt
nebenbei einen bestehenden Fehler: „Ja, löschen“ in `app-modal-form` stand im Dunkeln weiß auf `--error` `#f2998f`
(≈ 2,2:1).

### 2.4 Regeln für Violett im Dunkeln

- Violette **Schrift** nur `--organization-accent` (dunkel `#a99bf2`, 6,94:1 auf Nacht 900, 5,84:1 auf Hover-Fläche).
- `--organization-fill` (`#5843c6`) und `--organization-graphic` (`#7865e9`, 3,88:1) **nie** als Textfarbe auf
  dunklem Grund – nur als Fläche unter weißer Schrift bzw. als Balken/Ring.
- Deep Iris im Dunkeln immer mit `--border-subtle` (1,21:1 zur Karte).
- Getönte Flächen (`--organization-soft` dunkel `#25213d`) tragen `--text-primary`/`--text-secondary` (7,31:1).

## 3. Typografie

Keine neue Schrift, keine neue Stufe. Zeilentitel Inter 16/500; Kartentitel Manrope 16–18/600 (`--fs-card-heading`);
Metadaten Inter 13/400 `--text-secondary`; Zahlen mit `.num` (Tabellenziffern); Monat in der Datumsleiste Manrope
600. Keine Kursive, keine Großbuchstaben außer der Wochentags-Abkürzung (12 px, 0,04 em Laufweite).

## 4. Bausteine

Planner-spezifisch in `frontend/src/app/features/organization/shared/ui/` (von allen Organisation-Reitern und dem
Katalog nutzbar, `check:architecture` erlaubt). Generisch Nützliches als **Erweiterung** globaler Bausteine – kein
zweites System.

| Baustein | Selektor | Ort | Baut auf |
|---|---|---|---|
| Aufgabenzeile | `app-planner-task-row` | Planner | `app-done-toggle`, `app-link-hints`, Priorität |
| Termin | `app-planner-event` (`block` · `chip`) | Planner | Kalenderfarbe, `app-link-hints` |
| Agenda-Eintrag | `app-planner-agenda-item` (`event` · `task`) | Planner | `app-done-toggle` |
| Priorität | `app-planner-priority` | Planner | – |
| Datumsauswahl | `app-planner-date-selector` | Planner | `date-utils`; freies Datum weiter `app-date-picker` |
| Projektkarte | `app-planner-project-card` | Planner | `app-status-label`, Fortschritt |
| Notizkarte | `app-planner-note-card` | Planner | `app-link-hints` |
| Fortschritt | `app-planner-progress` (`bar` · `ring`) | Planner | – (zählt erledigt/gesamt; Budget bleibt `app-progress-meter`) |
| Schnell anlegen | `app-planner-quick-create` | Planner | – |
| Filterleiste | `app-planner-filter-bar` | Planner | `app-search-field`, `app-segmented` |
| Verknüpfung | `app-link-hints [compact]` | **global erweitert** | – |
| Suche | `app-search-field` | global, unverändert | – |
| Leer · Fehler | `app-state-block` | global, unverändert | – |
| Skelett | `app-state-block [shape]` (`lines` · `list` · `cards`) | **global erweitert** | – |
| Rückfrage | `app-confirm-dialog` | **global neu** (`shared/ui/confirm-dialog`) | `app-modal-form` (`tone`) |
| Bottom Sheet | `app-modal` | global, unverändert (unter 640 px Blatt von unten) | – |

### 4.1 Aufgabenzeile

Raster `44px · 1fr · auto`: Haken (44 px) · Knopf mit Titel und **einer** Metazeile (Überfällig · Fälligkeit ·
Projekt · Verknüpfung kompakt) · rechts Unteraufgaben „1/3“ und Priorität (Niedrig ausgeblendet). Der Fokusring liegt
um die ganze Zeile rechts vom Haken. Unteraufgabe `nested`: eingerückt, ohne Projekt.

### 4.2 Termin

`block`: 4-px-Leiste in Kalenderfarbe, Tönung 12 %, Titel 14/600, Zeit · Ort, Symbole für wiederkehrend/nur lesbar,
Verknüpfungen kompakt. `chip` (Monatszelle): Punkt · Uhrzeit · Titel einzeilig, ohne Fläche. Bildschirmleser lesen
einen Satz („Lenas Umzug, läuft gerade, 10:00–16:00, …, Kalender Lena, nur lesbar, verknüpft mit …“) als Text im
Knopf – nicht als `aria-label`, damit sichtbarer Text und Name nicht auseinanderfallen (WCAG 2.5.3).

### 4.3 Agenda-Eintrag

Zeitspalte 64 px (Handy 52 px, „Ganz­tägig“ mit weichem Trennstrich) · Leiste oder Haken · Titel + Metazeile.
`now` tönt die Zeile mit `--planner-today-bg` und setzt „Jetzt“ davor.

### 4.4 Datumsauswahl

Monat (Manrope) · „Heute“ (inaktiv, wenn heute gewählt) · Woche zurück/vor · sieben Tage. Gewählt = Füllung,
heute = violette Zahl mit Unterstrich, Tage mit Einträgen = Punkt. Tastatur: ← → Tag, Pos1/Ende, Bild ↑/↓ Woche;
die Woche blättert mit, der Fokus folgt.

### 4.5 Projekt- und Notizkarte

Projekt: 3-px-Kante in Projektfarbe, Art (Projekt/Ziel) + Status, Titel, 2 Zeilen Beschreibung, Fortschritt
(Meilensteine, sonst Aufgaben – wie der Server zählt), Ziel (mit „Überfällig“), nächster Schritt, Verknüpfungen.
`interactive=false` macht die Karte nur lesbar (solange es keine Detailansicht gibt). Notiz: Titel oder erste Zeile,
3 Zeilen Vorschau ohne Markdown-Zeichen, Datum · #Schlagworte · Anhänge, angeheftet mit Stern + Bildschirmleser-Wort,
archiviert auf `--surface-sunken`.

### 4.6 Schnell anlegen

Art (Aufgabe · Termin · Notiz, Radiogruppe mit Pfeiltasten) · Feld · „Mit Details“ · „Anlegen“ (Planner-Füllung).
Enter legt an, Escape leert, nach `done()` bleibt der Fokus im Feld und „Aufgabe angelegt“ wird angesagt. Bewusst
**keine** Erkennung von Datum/Uhrzeit im Text (wäre eine Parser-/KI-Funktion, nicht freigegeben).

### 4.7 Filterleiste

`role="search"`: Suche · Ansicht (Segmente) · Umschalt-Chips (`aria-pressed`, 36 px sichtbar, 44 px Treffer) ·
„Zurücksetzen“ nur bei aktivem Filter · Trefferzahl als Live-Ansage.

## 5. Zustände

| Zustand | Umsetzung |
|---|---|
| Hover | `--planner-row-hover` bzw. Rand `--border-strong`; nie die einzige Rückmeldung |
| Fokus | `--focus-ring` um die ganze Zeile/Karte (`::after`/`:has(:focus-visible)`) |
| Gewählt | Zeile `--planner-row-selected`, Tag `--planner-selected-bg`, Termin Rand + Innenlinie in Kalenderfarbe, `aria-current`/`aria-pressed` |
| Erledigt | durchgestrichen, `--text-secondary`, rechte Seite 60 % |
| Überfällig | Wort „Überfällig“ in `--error` (+ Uhr-Symbol) |
| Läuft gerade / heute | „Jetzt“ bzw. violette Zahl mit Unterstrich, Tönung `--planner-today-bg` |
| Vergangen | Titel `--text-secondary`, Terminblock ohne Tönung |
| Nur lesbar | Schloss + „nur lesbar“ im Bildschirmleser-Text |
| Gesperrt / speichert | `busy`/`disabled`, `aria-busy`, Ansage „Wird angelegt …“ |
| Leer | `app-state-block kind="empty"` (Orbit, Titel, ein Satz, höchstens eine Aktion) |
| Laden | `app-state-block kind="loading"` in der Form des Inhalts (`list` / `cards`), Puls aus bei reduzierter Bewegung |
| Fehler | `app-state-block kind="error"` (`role="alert"`, „Erneut versuchen“); Feldfehler unter dem Feld (`aria-invalid`) |
| Pausiert/abgebrochen | gedämpfter Titel + Status-Wort |

Bewegung nur `--motion-fast/-base` mit `--ease-standard`, alles aus bei `prefers-reduced-motion`.
`forced-colors`: Leisten, Punkte, Balken auf Systemfarben.

## 6. Navigation

Genau fünf Unterseiten als Reiter unter der einen Seitenüberschrift „Organisation“:
**Übersicht** (vorher „Heute“, Schlüssel bleibt `today`) · **Kalender** · **Aufgaben** · **Notizen** ·
**Projekte & Ziele** (neu, `?tab=projects`). Alte Links bleiben gültig.

- Eine Überschrift (h1), eine Reiterleiste, ein Hauptknopf je Reiter (Kopf am Rechner, `app-mobile-action` am
  Handy). „Projekte & Ziele“ hat vorerst **keinen** Hauptknopf (Anlegen kommt mit der Unterseite) – lieber keiner als
  ein toter.
- Reiterleiste ist `app-area-tabs` (seit 09.12.2026 in allen vier Bereichen); bei 390 px passen alle fünf, schmaler
  ist sie wischbar und der gewählte Reiter rückt ins Bild.
- Projekte & Ziele zeigt in Phase 03 nur die Grundlage: Liste aus `GET /organisation/projects/` (echter Server bzw.
  Demo) mit Filter, Laden/Leer/Fehler; Karten nur lesbar.

## 7. Barrierefreiheit (geprüft)

axe WCAG 2.2 AA im Katalog hell/dunkel × 390/1440 px, inkl. Rückfrage und Bottom Sheet: 0 Verstöße. 320 px ohne
Querscrollen; Treffer ≥ 44 px (Zeilen, Haken, Datumsleiste, Schnell anlegen); Tastatur für Schnell anlegen, Filter,
Abhaken/Öffnen, Datumsleiste, Rückfrage (Escape, Fokus kehrt zurück). Organisation-Seite: alle fünf Reiter bei
360–1440 px ohne Querscrollen und ohne axe-Verstöße (`e2e/organisation.spec.ts`).

## 8. Wiederverwendung

- Neue Planner-Oberflächen setzen diese Bausteine zusammen; keine eigene Zeile/Karte je Reiter.
- Bestehende Reiter (`today/`, `calendar/`, `tasks/`, `notes/`) sind **noch nicht** umgestellt – das ist Teil der
  Unterseiten-Phasen. Dabei gehen die alten Klassen (`.task__*`, `.cal-tag`, …) in den Bausteinen auf.
- Andere Bereiche dürfen `app-confirm-dialog`, `app-state-block [shape]` und `app-link-hints [compact]` nutzen; die
  `app-planner-*` bleiben Organisation (Zugriff von außen nur über `features/organization/shared`).

## 9. Offen / Entscheidungen für den Nutzer

1. ~~Kalender-Primitive `--lk-cal-*`~~ – freigegeben am 09.12.2026.
2. ~~Umstellung der Bereichs-Reiter auf `app-area-tabs`~~ – erledigt am 09.12.2026.
3. Figma-Entwürfe (8-6, 8-125, 8-321) tragen noch die alte Marke „veyora“ und nur Hellmodus; die Bausteine folgen
   den Inhalten (Kopfkarte, Tageslauf, Prioritäten, Projekte mit Meilenstein-Fortschritt), nicht dem Look.
