# Phase 2 – Planner-Farbtokens

Stand: 08.12.2026. Auftrag: Phase 2 aus [01-bestandsanalyse.md](01-bestandsanalyse.md) § 5, Entscheidung 1
(freigegeben 08.12.2026, Entscheidungslog `docs/BRAND_IDENTITY.md` § 12).

## Ergebnis

Die Planner-Farbwelt ist als Primitive und semantische Tokens im globalen Designsystem angelegt. Es gibt kein eigenes
Planner-Theme und keine Bereichs-Ausnahme mit eigenen Flächen: Organisation nutzt weiter die globalen Flächen (Ivory,
Karten, Linien) und nur ihre Bereichsfarben ändern sich.

### Primitive (`frontend/src/app/shared/styles/tokens.css`)

| Token | Vorher | Jetzt | Rolle |
| --- | --- | --- | --- |
| `--lk-organization-brand` | `#7864e7` | unverändert | Logo-Element (Bildmarke) |
| `--lk-organization-ink` | `#6a59cc` | `#5843c6` | Primary: Text, Links, Füllfläche hell |
| `--lk-organization-accent` | – | `#7865e9` | Accent: nur Grafik, Balken, Ringe |
| `--lk-organization-tint` | `#efecfc` | `#f0edff` | Lavender: helle Tönung |
| `--lk-organization-deep` | – | `#30264f` | Deep Iris: Kopfkartenfläche, beide Modi |
| `--lk-organization-ink-dark` | `#a99bf2` | unverändert | Akzentschrift dunkel |
| `--lk-organization-tint-dark` | `#25213d` | unverändert | Tönung dunkel |
| `--lk-organization-fill-dark` | `#5b4bc0` | `#5843c6` | Füllfläche dunkel = Primary |

### Semantik (`frontend/src/styles.css`)

Bestehend und unverändert verdrahtet: `--organization-accent`, `--organization-soft`, `--organization-fill`,
`--organization-on` (und dunkel in `shared/styles/theme-dark.css`). Neu:

- `--organization-graphic` → Accent. Nie als `color:` für Text.
- `--organization-deep` → Deep Iris; `--organization-on-deep` (Weiß) und `--organization-on-deep-2` (Lavender) für
  Schrift darauf. Im Dunkelmodus hebt sich Deep Iris kaum von Karten ab (1,21:1): dort immer mit `--border-subtle`.

Die neuen Tokens sind angelegt, aber noch nicht in Komponenten verwendet. Deep Iris kommt mit der Übersicht
(Phase 5), die Grafikfarbe mit Fortschrittsbalken (Phase 9).

## Dunkelmodus

Die hellen Referenzwerte wurden nicht übertragen. Gemessen gegen die echten dunklen Flächen (Nacht 950/900/850):

| Paar | Kontrast | Entscheidung |
| --- | --- | --- |
| `#a99bf2` auf Nacht 900 / 850 / Tint dunkel | 6,94 / 6,40 / 6,35 | bleibt (Alternativen brachten keinen Vorteil) |
| Weiß auf `#5843c6` | 6,92 | Füllfläche dunkel = Primary (vorher `#5b4bc0`, 6,5) |
| Weiß / Nacht 200 auf Deep Iris | 13,85 / 6,58 | Deep Iris in beiden Modi, dunkel mit Rand |
| Accent auf Nacht 900 | 3,88 | Grafik zulässig (≥ 3:1) |
| Nacht 50 auf Tint dunkel | 13,09 | unverändert |

## Hell

Primary auf Weiß 6,92:1, auf Ivory ≥ 4,5:1, auf Lavender 6,02:1; Weiß auf Primary 6,92:1; Sekundärtext `#4F5965`
auf Lavender 6,19:1; Lavender auf Deep Iris 12,05:1; Accent auf Weiß 4,34:1 → nur Grafik.

## Weitere Änderungen

- Feste Altwerte `#6a59cc`/`#efecfc` ersetzt: `shared/styles/_editorial.scss`, `layout/tile-footer/tile-footer.scss`
  (Fallback), `organization/today/org-today.scss` und `notes/org-notes.scss` (Fallbacks),
  `shared/features/connections/link-hints.ts` (Fallbacks), `features/landing/landing.ts` (`TONE_COLOR`).
- `scripts/brand-assets.mts`: Organisationsfarbe im OG-Bild; `npm run brand:assets` ausgeführt → nur
  `public/og-image.png` geändert (Icons unverändert, weil das Logo gleich bleibt).
- `scripts/check-brand.mjs`: 15 Kontrastpaare für Organisation (hell und dunkel) werden aus `tokens.css` nachgerechnet,
  wie bei Reisen.
- Doku: `docs/DESIGN_TOKENS.md` § 2, `docs/DESIGN_SYSTEM.md`, `DESIGN.md`, `docs/SECTION_IDENTITY.md`,
  `docs/BRAND_IDENTITY.md` § 12.

## Bewusst unverändert

Logo und `--lk-organization-brand`, Schriften, Shell, Flächen, Bereichsname „Organisation“, technische ID
`organization`, Kalenderfarben der gemeinsamen Kalender, Canvas/Text/Border der Referenz (global gelten Ivory,
Midnight, Paper-Linien).

## Einschränkungen

- Die Kalender-Kategorie „Arbeit“ nutzt die Organisationsfarbe und wird damit etwas kräftiger.
- Wer die Farben vorher nicht im Kopf hatte, sieht kaum einen Unterschied: Primary ist dunkler und blauer, Lavender
  minimal kühler. Die sichtbare Planner-Identität entsteht erst mit Deep Iris in Phase 5.
