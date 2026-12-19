# Lumiknot Home – Design System (Phase 03)

> Stand 11.12.2026. Gilt für den Bereich **Haushalt** (`features/household`, `data-area="household"`). Ergänzt das
> globale Designsystem (`docs/DESIGN_SYSTEM.md`, `DESIGN.md`, `docs/DESIGN_TOKENS.md`) und ersetzt es nicht: Haushalt
> hat keine eigenen Komponenten, nur eigene semantische Farbwerte. Navigation: [HOME_NAVIGATION_STRUCTURE.md](HOME_NAVIGATION_STRUCTURE.md),
> Bausteine: [HOME_COMPONENT_INVENTORY.md](HOME_COMPONENT_INVENTORY.md).

## 1. Identität „Modern Interior Premium“

Wärme, Ordnung, Ruhe. Sie zeigt sich über warme, gedeckte Flächen (Warm Canvas, Soft Peach, Walnut), über Inhalt und
Sprache (Räume, Personen, Zuständigkeit) und über eine klare Hierarchie: eine Kopfkarte, darunter ruhige Karten.

Nicht erlaubt (Auftrag Phase 03, `AGENTS.md` § 6): KI-Dekoration, Verläufe, Glas, Neon, kindliche Illustrationen,
Gamification (Punkte, Streaks, Abzeichen), dekorative Statistiken, sichtbare Aktionen ohne Funktion. Noch nicht
gebaute Funktionen wirken nie verfügbar (siehe Vorräte, [HOME_NAVIGATION_STRUCTURE.md](HOME_NAVIGATION_STRUCTURE.md) § 3).

Die finale Premium-Gestaltung der Seiten ist eine **spätere Phase**. Phase 03 legt Farben, Navigation und Bausteine fest.

## 2. Farbwelt (freigegeben 11.12.2026)

Vorgabe der Produktverantwortung, als Primitive in `shared/styles/tokens.css` und als Semantik in `styles.css` /
`theme-dark.css` übernommen (Entscheidung „Adopt as Home palette“, `docs/BRAND_IDENTITY.md` § 12).

| Rolle | Wert | Primitive | Semantik hell | Dunkel |
|---|---|---|---|---|
| Primary | `#A85212` | `--lk-household-ink` | `--household-accent`, `--household-graphic`, `--household-fill` | Akzentschrift `#F59A42`, Füllfläche `#A85212` |
| Amber | `#F59A42` | `--lk-household-brand` (Logo-Element, unverändert) | `--household-on-deep-graphic` (nur auf Walnut) | `--household-accent`/`-graphic` |
| Walnut | `#593B2D` | `--lk-household-deep` | `--household-deep` (Kopfkarte) | gleich, mit Rand gegen Nacht 900 |
| Soft Peach | `#FFF0E3` | `--lk-household-tint` | `--household-soft`, `--household-on-deep-2` | `--lk-household-tint-dark #33251C` |
| Warm Canvas | `#F8F6F2` | `--lk-household-canvas` | `--household-canvas` → `--surface-app`/`--canvas` im Bereich | `--lk-night-950` |
| Text | `#302722` | `--lk-household-text` | `--household-text` → `--text-primary` im Bereich | `--lk-night-50` |
| Border | `#E8E1D9` | `--lk-household-border` | `--household-line` → `--border-default`/`--border` im Bereich | `--lk-night-650` |

**Geltungsbereich:** Canvas, Schrift und Linie gelten nur im Haushalt (`[data-area='household']` in `tokens.css`, das
die App-Shell am äußeren Container setzt). Start, Finanzen, Organisation und Reisen bleiben unverändert.

**Dunkelmodus:** keine erzwungene helle Fläche. Die drei Bereichsflächen fallen im Dunkeln auf die globalen
Nachtwerte zurück (in beiden Blöcken von `theme-dark.css`: System-Dunkel und `data-theme="dark"`), Akzent ist Amber.

### Kontraste (WCAG 2.x, gerechnet, in `npm run check:brand` geprüft)

| Paar | Verhältnis | Einsatz |
|---|---|---|
| Primary auf Weiß / Canvas / Peach | 5,41 / 5,01 / 4,85 : 1 | Link, Akzenttext, ausgewählt |
| Weiß auf Primary | 5,41 : 1 | Primärknopf, Füllfläche |
| Text auf Canvas | 13,52 : 1 | Fließtext |
| Weiß / Peach auf Walnut | 10,06 / 9,01 : 1 | Kopfkarte |
| Amber auf Walnut | 4,59 : 1 | Grafik/Hervorhebung auf der Kopfkarte |
| Amber auf Weiß | **2,19 : 1** | nie Text oder Grafik auf Hell |
| Border auf Canvas | ~1,3 : 1 | nur dekorativ, nie einzige Feldgrenze |
| Amber auf Nacht 900 / 850 / Tint dunkel | 7,68 / 7,08 / 6,74 : 1 | Akzentschrift dunkel |
| Nacht 50 auf Tint dunkel | 12,55 : 1 | Text auf getönter Fläche dunkel |
| Walnut auf Nacht 900 | 1,67 : 1 | Kopfkarte dunkel braucht Rand/Abstand |

## 3. Typografie, Abstände, Form

Unverändert global: Manrope (Überschriften) / Inter (Text), `--fs-*`, `--space-*`, `--radius-*`, Karten mit 1-px-Linie,
44-px-Ziele. Haushalt bekommt **keine** eigenen Schriftgrößen, Radien oder Schatten.

## 4. Regeln für neue Haushalt-Oberflächen

1. Farben nur über `--household-*` bzw. die im Bereich umgelenkten globalen Tokens (`--surface-app`, `--text-primary`,
   `--border-default`, `--area-accent`). Keine Hex-Werte in Komponenten; Rückfallwerte in `var(…, #…)` nur mit den
   Werten aus § 2.
2. Amber nie als Textfarbe auf Hell; für Text/Icon auf Hell `--household-accent` (Primary).
3. Jede Seite: ein Seitenkopf (Titel „Haushalt“, Personen, Einstellungen, höchstens eine Hauptaktion), darunter
   `app-area-tabs`, darunter der Inhalt – keine zweite Überschriftenebene mit demselben Text.
4. Laden, Fehler, Leer: `app-state-block`; Speichern/Rückgängig: `app-save-feedback`; Dialoge: `app-modal-form` bzw.
   `app-confirm-dialog` ([HOME_COMPONENT_INVENTORY.md](HOME_COMPONENT_INVENTORY.md)).

## 5. Referenzen (geprüft 11.12.2026)

Alle Referenzen waren zugänglich. Übernommen wurden nur Interaktionsprinzipien, keine Gestaltung, Namen oder Inhalte.

| Referenz | Beobachtung | Übernommen | Nicht übernommen |
|---|---|---|---|
| familywall.com | Aufgaben und Listen mit Zuständigen und Wiederholung direkt am Eintrag | Zuständige und Wiederholung bleiben am Eintrag sichtbar (besteht schon) | Familien-Feed, Werbe-Layout |
| todyapp.com | Räume als Kacheln mit Fälligkeit, kurze Heute-Liste | Räume nach Dringlichkeit in der Übersicht (besteht seit V1) | Punkte, Gamification, Figuren |
| getbring.com | Eine geteilte Liste als Mittelpunkt, Hinzufügen mit einem Tipp | Einkaufslisten bleiben eigene Unterseite mit schneller Eingabe | bunte Artikel-Icons als Hauptgestaltung |
| a1.gallery | Inspirationsgalerie, dicht | kaum Übertragbares; nur: ruhige Flächen, viel Luft | Galerie-/Bento-Raster |
| Figma `y7qDyH3yCcLV0AtDnjdSkw` 7-2 (Desktop) | Seitenleiste mit Gruppe „Haushalt“ und den fünf Unterseiten, Walnut-Kopfkarte „Dein Zuhause heute“ mit Fortschritt, Schnellzugriff, Karten je Unterseite mit „Alle ansehen“ | die fünf Unterseiten und ihre Reihenfolge, Walnut als Kopfkarten-Fläche, Karten je Unterseite als spätere Richtung | Unterpunkte in der globalen Seitenleiste (siehe Navigation § 2), fremder Produktname im Entwurf, Schnellzugriff ohne Funktion |
| Figma 7-155 (Mobil) | gestapelte Karten, untere Navigation | Reihenfolge der Karten mobil, globale untere Navigation | eigene mobile Navigation |

Der Figma-Entwurf trägt einen anderen Produktnamen; er wird nicht übernommen (Marke: Lumiknot, `docs/BRAND_GOVERNANCE.md`).
