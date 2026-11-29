# Lumiknot Finanzen V1: UI/UX-, Marken-, Responsive- und Accessibility-Audit

Stand 29.11.2026. Geprüft wurde der Bereich **Finanzen** mit den fünf Unterseiten Übersicht, Transaktionen,
Verträge & Abos, Budgets und Sparziele, jeweils mit Formularen, Dialogen und Zuständen. Die Prüfung lief in der Demo
(`/demo/finanzen`) mit simuliertem Backend. Die Vorlage nannte noch „Veyora“; maßgeblich ist der Produktname
**Lumiknot**.

## 1. Vorgehen

| Prüfung | Werkzeug | Umfang |
|---|---|---|
| Ganzseitige Screenshots, Überlaufen, Klickflächen, abgeschnittene Texte, axe | `e2e/finance-visual-audit.spec.ts` (nur mit `FINANCE_AUDIT=1`) | 5 Unterseiten × 320 · 375 · 390 · 768 · 1024 · 1440 · 1920 px × hell/dunkel = 70 Ansichten |
| Echte Nutzeraktionen, Tastatur, Fokus, Dialoge | `e2e/finance-ux-audit.spec.ts` (läuft immer) | Reiter per Pfeil/Pos1/Ende, Dialog öffnen → Pflichtfeld → Escape → Fokus zurück, „Beträge ausblenden“, 6 Dialoge × hell/dunkel mit axe bei 390 px, Reiterleiste bei 320/375/390 px |
| Abläufe der Unterseiten | bestehende Specs (`finance-*.spec.ts`, `private-finance.spec.ts`) | Buchen, Bestätigen, Aussetzen, Erstattung, Budgets mit Zeitraum, Sparbuch, Import/Export, Verknüpfen |
| Sichtprüfung | Screenshots, Browser-Vorschau | alle 70 Ansichten durchgesehen, Details bei 320/390/768/1440 vergrößert |

Ausgewählte Screenshots nach den Korrekturen: `docs/audits/finanzen-ux-2026-11-29/` (10 Ansichten). Alle 70
Ansichten erzeugt der visuelle Audit neu.

## 2. Gefundene Schwachstellen und Korrekturen

| # | Befund (vorher) | Schwere | Korrektur | Datei |
|---|---|---|---|---|
| 1 | **Reiter am Handy überlagerten sich**: „Transaktionen“ lag über „Verträge & Abos“ (390 px), weil die Reiter unter ihre Textbreite schrumpften | hoch | Reiter schrumpfen nie unter ihre Textbreite. Am Handy steht die Kurzform „Verträge“ (sichtbarer Text = zugänglicher Name). Ab 414 px passen alle fünf Reiter, darunter lässt sich die Leiste wischen, und der gewählte Reiter wird nach dem Zeichnen in die Mitte gescrollt. Eine bündige Leiste hätte ab 390 px gereicht, hätte aber die bereichsübergreifend gleiche Lage von Kopf und Reitern gebrochen (`mobile-domain-controls.spec.ts`) und ist deshalb verworfen | `private-finance.{ts,html,scss}` |
| 2 | Reiter: nur Pfeiltasten, kein Pos1/Ende | mittel | Pos1/Ende springen zum ersten/letzten Reiter (WAI-ARIA-Reitermuster) | `private-finance.ts` |
| 3 | Übersicht 1440 px: drei Spalten neben der Seitenleiste waren je ~330 px breit, Listen brachen um, bei Sparzielen **überlagerte „80 € / 150 €“ die Prozentzahl** | hoch | 1200–1599 px zwei Spalten (links Kopfkarte, Transaktionen, Entwicklung; rechts Zahlen, Anstehendes, Budgets, Sparziele), drei Spalten erst ab 1600 px | `overview/finance-overview-tab.scss` |
| 4 | Übersicht 320 px: bei Budgets **überlagerte der Kategoriename die Beträge** | hoch | Container-Abfrage: unter 300 px Kartenbreite stehen Name, Beträge und Balken untereinander | `overview/finance-overview-tab.scss` |
| 5 | Sparziele in schmalen Karten: Beträge brachen dreizeilig um | mittel | Container-Abfrage auf die Liste: Betragszeile unter den Namen | `overview/finance-overview-tab.scss` |
| 6 | Sparziele 768 px: zwei Karten nebeneinander à ~250 px, Namen „Badmi…“, **Verknüpfungshinweis brach Buchstabe für Buchstabe um** | hoch | Spalten richten sich nach der Kartenbreite (unter 620 px eine Spalte) statt nach der Bildschirmbreite | `goals/finance-goals-tab.scss` |
| 7 | Budgets 320–375 px: Kategorienamen auf „Wo…“, „Leb…“ gekürzt | mittel | Unter 380 px steht der Name ganz da, „… verfügbar“ darunter | `budgets/finance-budgets-tab.scss` |
| 8 | Budgets 320 px: zwölf Jahressäulen nur 22 px breit (**axe `target-size`, WCAG 2.5.8**) | niedrig | **Bewusst belassen:** Unter 360 px gilt die WCAG-Ausnahme „gleichwertige Bedienung“ (Monatsauswahl über dem Diagramm, 44 px). Das ist eine frühere Entscheidung, festgehalten in `budget-year.spec.ts`. Ein Umbau auf zwei Halbjahre wurde ausprobiert und wegen dieser Entscheidung zurückgenommen | — |
| 9 | Statuswort „Bald erreicht“ brach zweizeilig in der Pille um | niedrig | Statuslabel bricht nie um | `shared/ui/data/status-label.ts` (global) |
| 10 | „Alle anzeigen“ und „Alle geplanten“ brachen in schmalen Karten um, „27. Dez.“ ebenso | niedrig | Kopf-Links und Datumsangaben bleiben einzeilig | `shared/finance-blocks.scss`, `overview/finance-overview-cards.ts` |
| 11 | „Beträge ausblenden“ wechselte den Namen auf „Beträge zeigen“ **und** meldete `aria-pressed` – Screenreader lasen „Beträge zeigen, gedrückt“ (Widerspruch) | mittel | Fester Name „Beträge ausblenden“. Der Zustand steckt in `aria-pressed`, sichtbar über Fläche, Rand und Symbol, nicht nur über Farbe | `overview/finance-overview-tab.{html,scss}` |
| 12 | Untere Navigation 320 px: „Organisation“ war breiter als sein Fünftel und stieß an „Haushalt“ (betrifft alle Bereiche) | niedrig | Nur bis 360 px: schmalerer Rand, 11 px | `layout/app-shell-late.scss` (global) |

**Keine Fehler, obwohl die Messung zuerst anschlug:** Die Hinweis-Knöpfe (18 px) und der Link „Geplant“
(22 px hoch) haben schon unsichtbare Tippflächen von 44 px (`::before`). Die Segment-Optionen (38 px) liegen in einer
44 px hohen Leiste. Abgeschnittene `sr-only`-Texte sind gewollt.

## 3. Ergebnisse nach den Korrekturen

- **Seitliches Scrollen:** in keiner der 70 Ansichten.
- **axe (WCAG 2.0/2.1/2.2 A+AA):** 0 Verstöße in allen 70 Seitenansichten außer `target-size` der Jahressäulen bei 320 px (Befund 8, Ausnahme „gleichwertige Bedienung“) und in allen 6 Dialogen (Transaktion,
  Wiederkehrende Zahlung, Vertrag, Budget, Kategorien, Sparziel), hell und dunkel.
- **Tastatur:** Reiter vollständig bedienbar, Fokus sichtbar (keine `outline: none`). Dialoge nehmen den Fokus auf,
  Escape schließt sie, und der Fokus kehrt zum Auslöser zurück. Pflichtfelder melden `aria-invalid` am Feld.
- **Gekürzte Texte, gewollt:** Bei 320 px kürzen nur noch lange Titel in „Anstehende Zahlungen“ und Sparzielnamen
  mit „…“. Der ganze Eintrag öffnet sich per Tippen.

## 4. Kritische Bewertung

| Kriterium | Bewertung |
|---|---|
| **Markenidentität und Logo** | Logo nur über `<app-brand>` (Orbit-Zeichen und Wortmarke), keine Abweichung gefunden. Finanzen nutzt den festen Bereichsakzent (Smaragd) nur für Akzente und Fortschritt. Text und Flächen laufen über semantische Tokens. |
| **Visuelle Eigenständigkeit / keine generische KI-Ästhetik** | Keine Verläufe, kein Glas, kein Neon, keine Stock- oder KI-Bilder. Eine große Zahl („Noch verfügbar“) statt einer Kachelwand. Erfüllt die Anti-Generic-Regeln (`BRAND_GOVERNANCE.md` § 3). Grenzwertig bleibt die Kartendichte der Übersicht (acht Karten). Sie ist durch die Rasteraufteilung jetzt ruhiger, mehr Reduktion wäre eine eigene Designentscheidung. |
| **Premium-Fintech-Charakter** | Tabellarische Ziffern, ruhige Hierarchie, präzise Erklärzeilen („Wie entsteht diese Zahl?“) und Beträge-Ausblenden tragen den Anspruch. Die Überlagerungen (Befunde 1, 3, 4, 6) waren der größte Bruch mit dem Premium-Eindruck und sind behoben. |
| **Konsistenz mit anderen Bereichen** | Gleiches Seitenmuster (Kopf, Reiter, Hauptaktion unten am Handy), gemeinsame Bausteine (`app-card`, `app-segmented`, `app-status-label`, `app-connections`). |
| **Typografie und Hierarchie** | Manrope für Zahlen und Überschriften, Inter für Text, vier Gewichte. Die Reiter am Handy nutzen wie alle Bereiche 13 px, bis 360 px 12 px (bestehende globale Regel). |
| **Farben und Kontraste** | axe-Kontrastprüfung hell und dunkel ohne Befund. Status nie nur über Farbe (Wort + Symbol). |
| **Jüngere und ältere Nutzer** | Klickflächen ≥ 44 px (sichtbar oder unsichtbar erweitert), Namen nicht mehr bis zur Unkenntlichkeit gekürzt, keine Gesten als einziger Weg (die Reiterleiste ist wischbar, aber jeder Reiter ist auch antippbar und per Tastatur erreichbar). |
| **Navigation und Abläufe** | Fünf Reiter, Hauptaktion je Reiter, Deep-Links (`?tab=…`) halten den gewählten Reiter sichtbar. |
| **Light/Dark, Desktop/Tablet/Mobile** | Alle 70 Kombinationen geprüft, siehe § 3. |

## 5. Offene Punkte (bewusst nicht geändert)

1. **„Start“ und „Haushalt“ nutzen beide ein Haus-Symbol** in der Navigation. Bereichssymbole sind Markenentscheidung
   (`BRAND_GOVERNANCE.md` § 5), Änderung nur nach Freigabe.
2. **Demo-Daten:** Einige Demo-Ausgaben tragen noch die alte Markierung „kommt jeden Monat wieder“ und erscheinen unter
   „Anstehende Zahlungen“, während „Wiederkehrende Zahlungen“ leer ist. Das ist kein Darstellungsfehler, sondern das
   ältere Modell neben den Regeln (D21). Eine Umstellung der Demo auf Regeln ist eine Datenentscheidung.
3. Leere Karten zeigen die Hauptaktion zweimal (Kopf „Neue Zahlung“ und „Zahlung anlegen“ im Leerzustand). Das ist
   bestehendes Muster in allen Bereichen und harmlos.
4. Die Kartendichte der Übersicht (siehe § 4) wäre eine Designentscheidung.

## 6. Nicht überprüfbar

- **Echte Screenreader** (VoiceOver, NVDA, TalkBack) und echte Geräte. Geprüft wurden Barrierefreiheitsbaum, Rollen,
  Namen und Zustände über Playwright/axe. Ein Hörtest mit Sprachausgabe steht aus.
- **Safari/WebKit** lief für diese Specs nicht (das Projekt `mobile-safari` deckt Finanzen nur über
  `mobile-domain-controls.spec.ts` ab).
- **Zoom 200 %/400 % und Textabstände (WCAG 1.4.4, 1.4.10, 1.4.12)** wurden nur indirekt über 320 px (entspricht
  1280 px bei 400 %) geprüft, nicht mit vergrößerter Schrift.
- **Echte Kontodaten:** nur Demo-Daten. Sehr lange Namen, viele Kategorien oder Fremdwährungen sind über die
  bestehenden Unit-Tests abgedeckt, nicht über Screenshots.
