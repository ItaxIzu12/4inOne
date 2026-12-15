# Lumiknot Finanzen: Frontend, aktueller Stand

Stand 15.12.2026. Abgleich mit Commit `c60f7016` auf `reisen/verbindungen-analyse`.
Die frühere Bestandsaufnahme vom 29.11.2026 ist unten ausdrücklich als historisch erhalten.
Aktuelle Prüfergebnisse: `docs/audits/FINANCE_ALIGNMENT_2026-12-15.md`.

## 1. Tatsächlich implementiert

| Ansicht | Aktueller Aufbau |
|---|---|
| Übersicht | Budgetrest als Hauptzahl; Einnahmen, Ausgaben und Gespartes; anstehende Zahlungen und letzte Buchungen vor weiteren Monatszahlen und Diagrammen. Monatswahl, Beträge ausblenden und anderer Zeitraum in einer Steuergruppe. |
| Transaktionen | Artfilter, Monatswahl, Suche, Kategorie und Sortierung; Tagesgruppen, CSV-Import/-Export und wiederkehrende Zahlungen. Liste vor ergänzenden Kennzahlen. |
| Verträge & Abos | Suche und Statusfilter, Vertragsliste aus der gemeinsamen Haushaltsquelle, explizite Zahlungsplanung; normalisierte Kosten und Fristen. |
| Budgets | Gemeinsame Kopfkarte für Budgetrest und Monatsbudget, Aufschlüsselung, Kategorie-Budgets, eigene Zeiträume und Jahresansicht. |
| Sparziele | Monatsbeiträge und geplante Rate, Zielkarten mit direktem Sprung ins zugehörige Sparbuch; Beiträge, Entnahmen und Korrekturen. |

Der gemeinsame Finanz-Editor beginnt mit dem fokussierten Betrag. Die fünf Reiter verwenden `app-area-tabs`.
Am Handy bleibt die jeweilige Hauptaktion über der unteren Navigation erreichbar; der Startleitfaden ersetzt sie,
wenn er selbst die Hauptaktion trägt. Die Tablet-Shell verwendet zwischen 761 und 1100 px eine 80-px-Symbolleiste.
Logo und Wortmarke kommen weiterhin aus `app-brand`; Schriften und Symbolfamilie bleiben global.

## 2. Implementierungsquellen und Darstellung

- Einstieg: `frontend/src/app/features/finance/private-finance.html`, zugehörige TypeScript-/SCSS-Dateien.
- Bereichsinterne Ansichten: `overview/`, `transactions/`, `contracts/`, `budgets/`, `goals/`; Formulare in `editor/`.
- Lokale Darstellung: `frontend/src/app/features/finance/shared/finance-evergreen-theme.css`, eingebunden durch
  `FinanceEvergreenTheme`. Die Selektoren begrenzen sie auf Finance-Inhalt und Finance-Dialoge; keine neue globale Farbwelt.
- Dunkelmodus: Evergreen-Flächen, Aktionen mit `--lk-finance-ink-dark` (`#5CC79C`) und dunkler Schrift;
  Textakzent als aufgehellte Mischung. Der ursprüngliche Vorschlag `#7FFE8B` ist nicht die aktuelle Aktionsfarbe.
- Hellmodus: bestehende globale Flächen mit Finance-Tönung. Verbindliche Token-Quellen: `docs/DESIGN_TOKENS.md`;
  Beschreibung der aktuellen Umsetzung: `docs/DESIGN_SYSTEM.md` › Finance Evergreen.
- Kartenradius im aktuellen Code 20 px, Kopfkarte 24 px; dunkel enthält die Kopfkarte einen Verlauf und Schatten.
  Das ist ein offener Widerspruch zu den flachen Gestaltungsregeln, keine in diesem Abgleich erteilte Markenfreigabe.
- Standardmodus ist dunkel (`frontend/src/app/core/theme/theme.service.ts`); Hell-Tests setzen die Darstellung explizit.

## 3. Bereits enthaltene Angleichungen

`52fc41b7` korrigiert die Schriftfarbe des Startleitfadens über bereichsspezifische On-Tokens und setzt im
Hellmodus-Test die Darstellung ausdrücklich. `ea00f4de` aktualisiert die Finance-E2E-Erwartungen,
entfernt die doppelte Bereichsbenennung „Sparbuch“ und schützt ausgeblendete Diagrammteile vor spezifischeren CSS-Regeln.
Der iPhone-Test fixiert die Monatsmitte: Vom 1. bis 7. kann der gewollte Monatsrückblick vor der Hauptkarte stehen.
Ein solcher Datumsunterschied ist allein kein Layoutfehler.

Im lokalen Browser wurden am 15.12.2026 alle fünf Demo-Reiter geöffnet; Übersicht und Sparziele auch visuell
angesehen. Dies ist kein Nachweis echter Backend-Buchungen oder einer vollständigen Geräte-/Screenreader-Prüfung.
Neue Testläufe werden getrennt von historischen Zahlen im Abgleichsbericht dokumentiert.

## Historische Messung vom 29.11.2026 (vor Refinement)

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

### Historischer Qualitätsstand (nicht erneut bestätigt)

- axe: 0 Verstöße in 70 Ansichten und 6 Dialogen (außer der dokumentierten Ausnahme Jahressäulen bei 320 px).
- Kein seitliches Scrollen von 320 bis 1920 px.
- Tastatur: Reiter mit Pfeilen, Pos1 und Ende; Fokus sichtbar; Dialoge geben den Fokus zurück.
