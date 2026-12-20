# Lumiknot Finanzen: Design-Audit und Bewertung der Referenz

Historischer Audit vom 29.11.2026. Kritische Bewertung des umgesetzten Frontends (`docs/FRONTEND_CURRENT_STATE.md`) und der vom Nutzer
gelieferten Referenz (drei Screenshots einer Finanz-App „Spendly“, Konzeptarbeit der „UIX Design Academy“).
Rollen: Marketing, UX-Design, Entwicklung.

## Einordnung am 15.12.2026

Die folgenden Messungen und Befunde beschreiben den Stand **vor** dem Refinement, nicht die heutige Oberfläche.
Kompaktere Steuergruppe, Tablet-Symbolleiste, Betrag zuerst und Evergreen-Flächen sind inzwischen implementiert.
A1–A5 und B1–B2 dürfen daher nicht unverändert als aktuelle Fehlerliste verwendet werden.
Der aktuelle Code weicht außerdem vom damaligen flachen Richtungsblatt ab (Verlauf, Schatten, 20-/24-px-Radien).
Dieser Abgleich dokumentiert den Widerspruch zu den Markenregeln, ohne eine neue Designentscheidung zu treffen.
Aktueller Stand: `docs/FRONTEND_CURRENT_STATE.md`; neue Prüfungen: `docs/audits/FINANCE_ALIGNMENT_2026-12-15.md`.
Die damaligen Bildproben und Kontrastwerte wurden hier nicht erneut gemessen.

## 1. Passt die Referenz zu Lumiknot Finanzen?

**Urteil: als Stimmungs- und Strukturreferenz für den Dunkelmodus geeignet, als 1:1-Vorlage nicht.**

| Was passt (übernehmen) | Warum |
|---|---|
| Tiefes, grünstichiges Dunkel als Grund | gibt Finanzen im Dunkeln eine eigene, ruhige Identität („Evergreen“) statt neutralem Schiefer |
| Ein heller Mint-Akzent für Hauptaktion und aktive Wahl | sehr hoher Kontrast (15,8 : 1 auf Dunkel), klare Führung |
| Die eine große Zahl auf einer gefüllten Fläche, Einnahmen/Ausgaben als dunkle Chips darin | entspricht „eine große Zahl pro Ansicht“ (`SECTION_IDENTITY.md`) und ist sofort lesbar |
| Kompakter Kopf (Begrüßung/Titel, Avatar), Filter als Pillen | löst unser Hauptproblem am Handy (§ 3, A1) |
| Transaktionen als ruhige Zeilenkarten mit Symbol-Kachel | klarer als dünne Linien, gute Tippflächen |
| Erfassen: Betrag zuerst und groß, Art als Umschalter, Felder als Karten, Speichern als volle Pille | schneller, freundlicher Ablauf |
| Feine helle Oberkante an Karten | Tiefe ohne Schatten oder Leuchten |

| Was nicht passt (nicht übernehmen) | Warum |
|---|---|
| Verläufe (Bildschirm `#3F7B45 → #0B180D`, Karte `#7FFD8A → #BBFEC1`), Leuchten um Karten und Knöpfe, Glasflächen | verboten (`AGENTS.md` § 6, `BRAND_GOVERNANCE.md` § 3: kein Glas, keine Verläufe, kein Neon/Glow) und typisches Dribbble-/KI-Merkmal |
| „Total Balance“ als Kontostand | Produktentscheidung: Lumiknot zeigt keine Kontostände, sondern „Noch verfügbar“ (FCS) |
| Gekippte 3D-Symbole, Emoji („👋“) | keine 3D-Icons, Emoji sind kein Symbol (`BRAND_GUIDELINES.md` › Iconsprache) |
| Gemessenes Rot `#D72D47` | nur 4,19 : 1 auf Dunkel, unter AA für kleine Schrift |
| Mint als Textfarbe im Hellmodus | 1,28 : 1 auf Weiß, unbrauchbar |
| Layout und Namen 1:1 | fremde Gestaltungsarbeit; Vorlage verlangt „ohne fremde Markenidentitäten oder Layouts zu kopieren“ |

## 2. Gemessene Werte der Referenz

Pixelproben aus den gelieferten Bildern (Mittel über 9 × 9 Pixel auf Vollflächen, Spitzenwerte bei Schrift).

| Rolle in der Referenz | Wert | Kontrast (WCAG) |
|---|---|---|
| Bildschirmgrund hinter Karten | `#0B180D` (Blatt `#132515`, Übergang `#102011`) | — |
| Zeilen- und Feldkarten | `#030804`, Eingabe `#091009` | — |
| Chips in der Kopfkarte | `#163018` | Label `#C3D0C6` darauf 8,95 : 1 |
| Formular-Panel | `#1C371E` | — |
| Untere Leiste | `#010504` | — |
| Mint (Knopf, Kopfkarte) | `#7FFE8B` (Pille `#8BF094`, FAB `#86EE98`) | auf `#030804` 15,81 : 1, auf `#132515` 12,62 : 1 |
| Schrift auf Mint | `#000000` bzw. `#04210B` | 16,45 : 1 bzw. 13,40 : 1 |
| Titel / Sekundär / Meta | `#FEFFFD` / `#C1D6C3` / `#CFD6CF` | 20,12 : 1 / 13,14 : 1 / 12,32 : 1 |
| Ausgaben-Rot | `#D72D47` | **4,19 : 1 (zu wenig)**; Vorschlag `#FF6B78` 7,33 : 1 |
| Kachel/Linie | `#495C4A` | 2,80 : 1 (als Linie unter 3 : 1, nur Fläche) |
| Seite (Marketing-Grund) | `#D2FFD8` | nur Präsentation, nicht App |

## 3. Audit des umgesetzten Frontends

### A. Informationsarchitektur und Bedienung

| # | Befund | Gerät | Schwere |
|---|---|---|---|
| A1 | Sieben Steuerzeilen vor der Hauptzahl, „Noch verfügbar“ erst bei ≈ 535 px von 852 | iPhone | hoch |
| A2 | Fester Knopf „Transaktion erfassen“ in voller Breite überdeckt Inhalte (Kopfkarten-Werte) | iPhone | hoch |
| A3 | Tablet hoch bekommt die Desktop-Seitenleiste, Inhalt nur ≈ 530 px, Reiter und Demo-Hinweis abgeschnitten | iPad | hoch |
| A4 | „Anderer Zeitraum“ und „Beträge ausblenden“ als eigene Zeilen statt im Kopf | alle | mittel |
| A5 | Erfassen-Formular beginnt mit der Art, nicht mit dem Betrag; Verknüpfen („Gehört zu“) erst ganz unten | alle | mittel |
| A6 | Übersicht mit acht Karten gleichen Gewichts, „Gut zu wissen“ und „Einnahmen und Ausgaben“ konkurrieren mit den Kernzahlen | Desktop | mittel |
| A7 | Leerzustände zeigen die Hauptaktion doppelt (Kopf und Leerzustand) | alle | niedrig |

### B. Markenidentität und Eigenständigkeit

| # | Befund | Schwere |
|---|---|---|
| B1 | Im Dunkelmodus ist Finanzen von den anderen Bereichen kaum zu unterscheiden (nur Akzent `#5CC79C` auf Schiefer), wirkt generisch | mittel |
| B2 | Die Kopfkarte ist eine Karte wie alle anderen: Die wichtigste Zahl hat keine eigene Fläche | mittel |
| B3 | Logo korrekt nur über `<app-brand>`, Farben über Tokens, keine fremden Marken | in Ordnung |

### C. Generische KI-Ästhetik (heutiges Frontend)

- Alle Inhalte stecken in gleich umrandeten Karten. Die Hierarchie entsteht durch Kästen statt durch Fläche und
  Abstand (`craft`: „compose objects, not an inventory of cards“).
- Drei Kennzahlen-Spalten mit farbigen Punkten sind ein häufiges Vorlagenmuster.
- Tipps-Karte mit Glühbirne („Gut zu wissen“).
- Keine Verläufe, kein Glas, keine KI-Bilder: Das Grundgerüst ist sauber.

### D. Typografie und Hierarchie

Manrope-Zahlen und tabellarische Ziffern sind gut. Am Handy stehen Untertitel und Hinweise oft in 13 px in drei
Zeilen. Die Zahl hat 38–56 px, aber keine eigene Fläche (B2).

### E. Farben und Kontraste

axe meldet keine Kontrastfehler. Der Hell-Akzent `#0E7957` liegt bei 5,40 : 1 auf Weiß, der Dunkel-Akzent
`#5CC79C` bei 8,34 : 1. Ausgaben-Rot und Einnahmen-Grün tragen nie allein Bedeutung (Vorzeichen und Wort).

### F. Jüngere und ältere Nutzer

Klickflächen ≥ 44 px, Wörter statt Ampeln. Am Handy zwingt der lange Kopf zum Scrollen, bevor das Wichtigste zu
sehen ist (A1). Das trifft ältere Nutzer stärker. Die wischbare Reiterleiste ist für Jüngere gewohnt; Ältere
übersehen den angeschnittenen Reiter. Er bleibt aber per Tippen und Tastatur erreichbar.

## 4. Richtungsblatt

`docs/audits/finanzen-frontend-2026-11-29/richtung-evergreen-iphone.jpg` (zwei iPhones: Übersicht und „Transaktion
erfassen“) und `…/richtung-evergreen-handyspalte.jpg` (Handyspalte). Gebaut mit dem Stageshow-Kit aus den
gemessenen Werten, flach, ohne Verlauf und Leuchten. Rehearsal-Gate bestanden (breit und Handyspalte). Das Blatt ist
eine Illustration zur Freigabe, kein Bestandteil der App.

Nicht als Gerät gezeichnet: iPad. Das Kit hat keinen iPad-Rahmen, und Geräte werden nicht von Hand gezeichnet. Das
iPad-Layout ist im Plan beschrieben und wird nach der Umsetzung an der echten App geprüft.
