# Lumiknot Finanzen: Plan für das Premium Frontend Refinement

Ursprünglicher Plan 29.11.2026; Umsetzungsabgleich 15.12.2026 · Status: **freigegeben am 29.11.2026 mit E1–E5 wie empfohlen.** Umsetzung stufenweise, Freigabe je Stufe. Grundlage: `docs/FRONTEND_CURRENT_STATE.md`,
`docs/FRONTEND_DESIGN_AUDIT.md`. Designziel: Financial Confidence, Quiet Luxury, Connected Living.

## 0. Unverändert bleibt

Finanzfunktionen, Backend, Datenmodelle, REST-API, Rechenregeln (FCS), Connection Engine, Sicherheit und Datenschutz,
das Lumiknot-Logo (`<app-brand>`, Finanz-Element `#13A274`), Schriften, Symbolfamilie, Bewegungsgrundsätze. Jeder
Schritt ändert nur Darstellung (Templates, SCSS, Tokens) und wird mit der vollen Testsuite abgeschlossen.

## 1. Historische Entscheidungen (bereits freigegeben) (Markenfreigabe, `BRAND_GOVERNANCE.md` § 5)

| # | Frage | Empfehlung | Alternative |
|---|---|---|---|
| E1 | **Dunkelmodus „Evergreen“ für Finanzen:** eigene grünstichige Flächen (`#0B180D` · `#132515` · `#163018` · `#030804`) nur im Finanzbereich, nur dunkel | **ja, nur im Inhaltsbereich** (Shell und Navigation bleiben global). Das braucht eine Ausnahme von `SECTION_IDENTITY.md` („keine eigenen Flächenfarben“). | nur den Akzent ändern, Schiefer bleibt (E2 allein) |
| E2 | **Mint `#7FFE8B` als Finanz-Akzent im Dunkelmodus** (statt `#5CC79C`), Schrift darauf `#04210B` | **ja**, exakt der gemessene Wert (15,8 : 1 auf Dunkel, 13,4 : 1 für Schrift darauf) | angeglichenes Mint `#6EE68A` |
| E3 | **Hellmodus:** Mint ist dort als Text unbrauchbar (1,28 : 1) | **Struktur übernehmen** (Kopfkarte als gefüllte Fläche in Finanz-Tönung, Pillen, Zeilenkarten); Text-Akzent bleibt Smaragd `#0E7957` | Kopfkarte im Hellmodus in Mint mit dunkler Schrift (13,4 : 1) |
| E4 | **Tablet-Shell (761–1100 px):** schmale Symbolleiste (72 px) statt voller Seitenleiste; gilt für **alle Bereiche** | **ja** (löst A3 überall) | nur Finanzen-Inhalt anpassen, Seitenleiste bleibt |
| E5 | **Ausgaben-Rot dunkel** `#FF6B78` statt gemessenem `#D72D47` | **ja** (AA) | — |

Bewusst **nicht** übernommen, auch auf Wunsch „exakt“: Verläufe, Leuchten, Glas, Emoji, gekippte 3D-Symbole,
„Total Balance“. Radien bleiben bei 16 px für Karten statt der ≈ 20–24 px der Referenz (globale Tokens 8 · 12 · 16);
die Referenz-Werte für Farbe, Haarlinie und Oberkante werden exakt übernommen.

## 2. Priorisierter Plan

### Stufe 1: Handy und iPad zuerst (unabhängig von E1–E3)

| Schritt | Inhalt | Akzeptanz |
|---|---|---|
| 1.1 Kompakter Finanz-Kopf | Titel, Monats-Pille (öffnet Monat **und** „Anderer Zeitraum“) und „Beträge ausblenden“ als Symbolknopf (`aria-pressed`) in **einer** Zeile. Reiter als Pillen darunter. | iPhone 393 × 852: Oberkante „Noch verfügbar“ ≤ 280 px (heute ≈ 470 px), Zahl vollständig im ersten Bildschirm |
| 1.2 Hauptaktion ohne Überdeckung | Der feste Knopf wird kompakt (Pille rechts bzw. runder Mint-Knopf über der Leiste). Der Inhalt bekommt unten genug Abstand. | Kein Inhalt liegt beim Scrollen unter dem Knopf verdeckt still (Test: letzte Zeile vollständig sichtbar), Ziel ≥ 48 px |
| 1.3 iPad hoch (820) und quer (1180) | mit E4 Symbolleiste; Übersicht zweispaltig ab 760 px Inhaltsbreite; Reiter nie angeschnitten | 820 × 1180: alle Reiter sichtbar, Inhalt ≥ 680 px breit, kein Text abgeschnitten |
| 1.4 Erfassen-Blatt | Betrag zuerst (groß, zentriert auf Ziffern), Art als Umschalter, Felder als Karten, Kategorie-Pillen, „Gehört zu“ (Connection Engine) sichtbar, Speichern als volle Pille unten | Erfassen in ≤ 3 Schritten am Handy (bestehender Test „quick capture“ bleibt grün), Fokus beim Öffnen auf dem Betrag |

### Stufe 2: Finanz-Identität (nach E1–E3)

| Schritt | Inhalt | Akzeptanz |
|---|---|---|
| 2.1 Tokens | neue Bereichs-Tokens `--finance-canvas`, `--finance-surface`, `--finance-raised`, `--finance-chip`, `--finance-line`, `--finance-edge`, `--finance-mint`, `--finance-on-mint`, nur unter `[data-area='finance']` im Dunkelmodus; Werte aus `DESIGN_SYSTEM.md` § „Finance Evergreen“ | `check:brand` grün, Kontraste aus § 4 nachgerechnet, keine Hex-Werte in Komponenten |
| 2.2 Kopfkarte | eine gefüllte Fläche (dunkel: Mint, hell: Finanz-Tönung), darin die Zahl und zwei dunkle Chips Einnahmen/Ausgaben; Tagessatz als Zeile | eine Zahl ≥ 40 px am Handy, Chips ≥ 44 px hoch, axe 0 |
| 2.3 Flächenstufen statt Rahmen | Karten ohne Rand, Tiefe über Stufe und Oberkante `inset 0 1px 0 rgba(255,255,255,.06)` | keine Karte in Karte, kein Schatten im Dunkeln |

### Stufe 3: Die fünf Unterseiten

| Unterseite | Änderungen |
|---|---|
| **Übersicht** | Acht auf sechs Blöcke: „Gut zu wissen“ wandert als eine Hinweiszeile unter die Kopfkarte, „Einnahmen und Ausgaben“ in „Monat in Zahlen“ (Umschalter Zahlen/Verlauf). Letzte Transaktionen als Zeilenkarten. |
| **Transaktionen** | Filter (Art, Kategorie) als eine Pillenreihe, Suche einklappbar am Handy, Tagesgruppen mit Summe rechts, Zeilenkarten; wiederkehrende Zahlungen als eigener Abschnitt mit „Fällig“-Zeilen oben |
| **Verträge & Abos** | Vertragskarte kompakt: Name, Anbieter, Betrag/Monat rechts, Frist als Statuswort; Aktionen am Handy im Menü „…“ statt drei Knöpfen |
| **Budgets** | Monatsbudget und Noch-verfügbar als eine Kopfkarte (wie Übersicht), Kategorien als Zeilen mit Meter, Jahresansicht unverändert (Ausnahme 2.5.8 dokumentiert) |
| **Sparziele** | Zielkarten mit Fortschritt und Rate, Sparbuch als Zeilenkarten, Entnahme/Korrektur im Menü |

### Stufe 4: Bewegung und Feinschliff

Blatt gleitet von unten (240 ms, `--ease-standard`), Umschalter mit Flächenwechsel (160 ms), keine Dauerbewegung,
`prefers-reduced-motion` schaltet alles ab (`MOTION_GUIDELINES.md`).

### Stufe 5: Prüfung je Schritt

Volle Testsuite (Backend, Unit, Build, `check:*`, Finanz- und Connection-E2E, Full-Stack), visueller Audit
(`FINANCE_AUDIT=1`, 7 Breiten und Geräte 393 × 852, 820 × 1180, 1180 × 820, hell und dunkel), axe in Seiten und
Dialogen, Screenshots in `docs/audits/`.

## 3. Überprüfbare Qualitätskriterien (gesamt)

1. Kein seitliches Scrollen von 320 bis 1920 px, keine angeschnittenen Reiter ab 390 px, kein abgeschnittener Text
   außer gewollten Auslassungen.
2. axe 0 Verstöße (WCAG 2.2 AA) hell und dunkel in allen fünf Unterseiten und allen Dialogen.
3. Kontraste: Text ≥ 4,5 : 1, große Zahlen und Bedienelemente ≥ 3 : 1, berechnet mit den Token-Werten.
4. iPhone: Hauptzahl im ersten Bildschirm (Oberkante ≤ 280 px bei 852 px Höhe); iPad hoch: alle Reiter sichtbar.
5. Klickflächen ≥ 44 × 44 px, Hauptaktion ≥ 48 px, nichts liegt dauerhaft unter einem festen Knopf.
6. Keine Verläufe, kein Glas, kein Leuchten, keine Emoji, keine Hex-Werte in Komponenten (Review gegen
   `BRAND_GOVERNANCE.md` § 3).
7. Alle bestehenden Tests grün, Finanzberechnungen unverändert (Backend-Tests für FCS laufen unverändert).

## 4. Token-Vorschlag mit Kontrasten

Steht verbindlich formuliert, aber als **Vorschlag**, in `docs/DESIGN_SYSTEM.md` § „Finance Evergreen“.

## 5. Reihenfolge und Freigaben

Stufe 1 (nach deiner Freigabe des Plans) → E1–E5 entscheiden → Stufe 2 → Stufe 3 Unterseite für Unterseite
(Übersicht zuerst) → Stufe 4. Nach jeder Stufe: Screenshots, Testergebnisse, Freigabe der nächsten.

## 6. Stand der Umsetzung

### Stufe 1 (29.11.2026)

| Schritt | Ergebnis | Akzeptanz |
|---|---|---|
| 1.1 Kompakter Kopf | Übersicht: Monat, „Beträge ausblenden“ und „Anderer Zeitraum“ in einer Zeile (Handy: Symbolknöpfe 44 px) | **Teilweise:** Oberkante „Noch verfügbar“ von ≈ 470 auf **385 px**, Zahl von ≈ 535 auf 408 px (iPhone 393 × 852). Ziel ≤ 280 px **nicht erreicht**: Kopfzeile, Suche, Bereichstitel und Reiter sind gemeinsame Shell- und Bereichsbausteine (≈ 280 px), deren gleiche Lage in allen Bereichen `mobile-domain-controls.spec.ts` prüft. Weitere ≈ 100 px brauchen eine kompaktere **gemeinsame** Handy-Kopfzeile (z. B. Suche als Symbol) → eigene Freigabe nötig. |
| 1.2 Hauptaktion | Nicht geändert: Der gemeinsame Baustein `mobile-action` hat bereits einen Abstandhalter, die letzte Zeile bleibt erreichbar. Eine kompaktere Form gilt für alle Bereiche → eigene Freigabe. | erreicht (keine dauerhafte Überdeckung) |
| 1.3 iPad | Symbolleiste 761–1100 px für alle Bereiche (E4) | erreicht: 820 px → Inhalt 712 px (vorher ≈ 530), alle fünf Reiter sichtbar, Demo-Hinweis vollständig, axe 0 |
| 1.4 Erfassen | Betrag zuerst mit Fokus, darunter die Art | erreicht |

Tests: `e2e/finance-ux-audit.spec.ts` (Stufe-1-Fälle), volle Suite siehe `docs/IMPLEMENTATION_PROGRESS.md`.

### Umsetzungsabgleich 15.12.2026

Stufe 2 ist implementiert, nicht mehr nur vorgeschlagen. Maßgeblich für die Beschreibung des tatsächlichen Codes
ist `FRONTEND_CURRENT_STATE.md`; die Tabellen oben bleiben als ursprünglicher Plan erhalten. Die implementierte
Tablet-Leiste ist 80 statt vorgeschlagener 72 px breit. Aktionen im dunklen Finanzbereich verwenden den bestehenden
Akzent `#5CC79C` statt `#7FFE8B`; Kopfkarte und Radien wurden in späteren Commits verändert.
Verlauf und Radien widersprechen weiterhin den flachen Markenregeln; dieser Abgleich genehmigt keine Ausnahme.

Teile von Stufe 3 sind vorhanden (Listenpriorität, gemeinsame Budgetkopfkarte, Sparbuch-Sprung). Eine vollständige
Umsetzung aller vorgeschlagenen Menüs, Zusammenlegungen und Bewegungen wird nicht behauptet. Keine neue Phase gestartet.
Die alten Qualitätsziele bleiben Ziele: insbesondere ≤ 280 px ist kein nachgewiesener aktueller Wert.
Der vorhandene iPhone-Regressionsfall prüft ≤ 400 px in der Monatsmitte; der Monatsrückblick ist dabei bewusst ausgeschlossen.

Bereits enthaltene Korrekturen und aktuelle Tests: `docs/audits/FINANCE_ALIGNMENT_2026-12-15.md`.
