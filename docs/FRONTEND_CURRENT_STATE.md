# Lumiknot Finanzen: Frontend, aktueller Stand

Stand 29.11.2026. Bestandsaufnahme vor der Phase „Premium Frontend Refinement“. Hier wird nichts bewertet; die
Bewertung steht in `docs/FRONTEND_DESIGN_AUDIT.md`, der Plan in `docs/FRONTEND_REFINEMENT_PLAN.md`.

## 1. Grundlage: tatsächliche Umsetzungs- und Testberichte

Die Vorlage spricht von „13 Entwicklungsphasen“. Ein Dokument mit dieser Zählung gibt es im Projekt nicht. Die
tatsächlich dokumentierten Schritte stehen in `docs/FINANZEN_V1.md` § 12:

| Schritt | Inhalt | Bericht |
|---|---|---|
| Bestandsaufnahme, Zielarchitektur | Ist-Soll, D21–D28 | `docs/audits/FINANZEN_V1_IST_SOLL_2026-11-28.md`, `docs/DECISIONS.md` |
| 1 | Rechenstelle `finanzen/calculation.py` | `docs/FINANZEN_V1.md` § 12 |
| 2, 2a–2d | Transaktionen, Verträge & Abos, Budgets, Sparziele, Übersicht | ebd. |
| 2e | Connection Engine | `docs/CONNECTION_ENGINE.md` § „Finance V1“ |
| UX-Audit | 70 Ansichten, 11 Korrekturen | `docs/audits/FINANZEN_V1_UX_AUDIT_2026-11-29.md` |
| Abschlussprüfung und Review | Migration, N+1, Spezifikationsfelder | `docs/audits/FINANZEN_V1_ABSCHLUSS_2026-11-29.md` |

Letzter Teststand (aus dem Review, nicht neu ausgeführt): Backend 1470, Frontend-Unit 606, E2E Finanzen und
Connections 140, Full-Stack 15, alle bestanden.

## 2. Aufbau

- **Seite:** `features/finance/private-finance.{ts,html,scss}`. Kopf (Symbol, Titel, Untertitel, Hauptaktion),
  Reiterleiste mit fünf Reitern (`role="tablist"`), dann der Reiterinhalt. Am Handy gibt es die Hauptaktion als festen
  Knopf über der unteren Navigation (`shared/ui/mobile-action`).
- **Reiter:** `overview/` (Übersicht, Zeitraumwahl, Karten), `transactions/` (Liste, Filter, wiederkehrende
  Zahlungen, Import), `contracts/`, `budgets/` (Monatsbudget, Kategorien, Budgets mit Zeitraum, Jahr), `goals/`
  (Karten, Sparbuch). Formulare im gemeinsamen Editor `editor/finance-editor.*` (Dialog bzw. Blatt am Handy).
- **Gemeinsame Bausteine:** `shared/ui/data/*` (`app-card`, `app-segmented`, `app-status-label`,
  `app-progress-meter`, `app-share-bar`, `app-state-block`), `shared/ui/form/*`, `shared/ui/modal`,
  `shared/features/connections/*`. Finanzspezifische Formen in `features/finance/shared/*.scss`
  (`finance-blocks`, `finance-charts`, `_fin-look`).
- **Shell:** Seitenleiste ab 761 px, darunter untere Navigation mit fünf Bereichen (`layout/app-shell*.scss`,
  Umbruch bei 760 px).

## 3. Farben und Tokens (heute)

| Rolle | Hell | Dunkel | Quelle |
|---|---|---|---|
| Finanz-Akzent (Text, Symbole, Balken) | `#0E7957` | `#5CC79C` | `tokens.css` `--lk-finance-ink(-dark)` |
| Finanz-Tönung | `#E3F4EE` | `#17302A` | `--lk-finance-tint(-dark)` |
| Finanz-Fläche (Knopf) | `#0E7957` | `#1F7A5C` | `--finance-fill` |
| Logo-Element Finanzen | `#13A274` | `#13A274` | `--lk-finance-brand` |
| Seitengrund / Karten | Elfenbein / Weiß | Schiefer `≈#151B22` / `≈#1B222B` | globale Semantik |

Radien 8 · 12 · 16 (Pille nur für Chips), Schriften Inter und Manrope, Symbole `app-icon` (24er-Raster, Linie 1,8).
Bereiche dürfen nur den Akzent individualisieren (`docs/SECTION_IDENTITY.md`).

## 4. Ansichten je Gerät (Demo, gemessen)

Screenshots: `docs/audits/finanzen-frontend-2026-11-29/` (`ist-*`). Alle 70 Prüfansichten erzeugt
`FINANCE_AUDIT=1 npx playwright test e2e/finance-visual-audit.spec.ts`. Geräteansichten:
`FINANCE_AUDIT_SIZES="393x852,820x1180,1180x820,1440x900"`.

| Gerät | Beobachtung |
|---|---|
| **iPhone 15 (393 × 852)** | Über der Hauptzahl stehen sieben Zeilen: App-Kopf, Suche, Titel, Reiter, Monat, „Anderer Zeitraum“, „Beträge ausblenden“. „Noch verfügbar“ beginnt bei ≈ 470 px, die Zahl steht bei ≈ 535 px. Der feste Knopf „Transaktion erfassen“ (volle Breite) liegt über den Werten der Kopfkarte. Die Reiterleiste ist wischbar, der letzte Reiter angeschnitten. |
| **iPad hoch (820 × 1180)** | Die Desktop-Seitenleiste (≈ 230 px) bleibt, der Inhalt hat ≈ 530 px. Reiter („Spa…“) und Demo-Hinweis („Demo-Modu…“) sind abgeschnitten. Die Kopfkarte ist einspaltig und lang, keine Tablet-Aufteilung. |
| **iPad quer (1180 × 820)** | Übersichtsraster zweispaltig, wirkt geordnet, oben aber viel Leerraum durch Steuerzeilen. |
| **Desktop (1440 × 900)** | Zwei Spalten (seit UX-Audit), ruhig, gute Dichte. |
| **Hell / Dunkel** | Dunkel ist ein neutrales Schiefer mit Smaragd-Akzent; Finanzen unterscheidet sich im Dunkeln nur durch Akzentfarbe. |

## 5. Qualitätsstand

- axe: 0 Verstöße in 70 Ansichten und 6 Dialogen (außer der dokumentierten Ausnahme Jahressäulen bei 320 px).
- Kein seitliches Scrollen von 320 bis 1920 px.
- Tastatur: Reiter mit Pfeilen, Pos1 und Ende; Fokus sichtbar; Dialoge geben den Fokus zurück.
