# Lumiknot Home – Barrierefreiheits-Audit (Home Phase 10)

Stand 14.12.2026. Ziel: WCAG 2.2 Stufe AA für alle Haushaltsfunktionen. Größen und Layout:
[HOME_RESPONSIVE_AUDIT.md](HOME_RESPONSIVE_AUDIT.md), Abläufe: [HOME_USABILITY_REPORT.md](HOME_USABILITY_REPORT.md).

> **Wichtig:** Automatische Prüfungen finden nur einen Teil der Barrieren. Dieses Dokument erklärt die Haushaltsfunktionen
> **nicht** für vollständig barrierefrei. Es hält fest, was geprüft, was behoben und was offen ist.

## 1. Prüfmittel

| Prüfung | Werkzeug | Umfang |
| --- | --- | --- |
| Regeln WCAG 2.0/2.1/2.2 A + AA | axe-core über `@axe-core/playwright` | 18 Ansichten × 8 Breiten hell, 18 × 2 Breiten (390, 1440) dunkel |
| Zielgrößen 2.5.8 | axe `target-size` + eigene Messung (< 24 px) | alle Breiten |
| sichtbarer Fokus 2.4.7 | Tab durch jede der 7 Unterseiten (45 Schritte), Ring am Element, Pseudo-Element oder umgebender Zeile | 1280 px |
| Fokus in Dialogen 2.4.3 / 2.1.2 | 6 Dialoge: Fokus hinein, 30 × Tab bleibt drin, Escape schließt, Fokus zurück zum Auslöser | 1280 px |
| Fokus nicht verdeckt 2.4.11 | von Hand: Zeilenmenü unter der Einkaufsleiste per Tab | 1024, 1920 px |
| Bewegung reduzieren 2.3.3 | Audit läuft mit `prefers-reduced-motion: reduce`; globale Regel in `styles.css` | alle |
| Kontrast 1.4.3 / 1.4.11 | axe (Text), `npm run check:brand` (Bereichsfarben ≥ AA) | hell + dunkel |
| Reflow 1.4.10 | 320 px ohne waagerechten Überlauf | 18 Ansichten |

Alles in `frontend/e2e/haushalt-audit-phase10.spec.ts`; dazu die bestehenden Specs `dark-mode-a11y`,
`haushalt-reiter`, `mobile-domain-controls` und die axe-Prüfungen der Phasen 04–09.

## 2. Behobene Barrieren

| # | WCAG | Problem | Korrektur |
| --- | --- | --- | --- |
| A1 | 2.4.7 | **Kein Fokusring** auf Schnellaktionen, Pillen („Verbrauchen“, „Auf die Liste“) und Zeilenknöpfen der Übersicht sowie auf Ansichts-Chips, Hinweisen, Produktzeilen und „Verbrauchen“ in Vorräte. Ursache: `outline: 3px solid var(--focus-ring)` – das Token enthält schon Breite, Stil und Farbe, die Regel war ungültig | `outline: var(--focus-ring)` (`dashboard.scss`, `supplies-tab.scss`) |
| A2 | 2.4.7 | Eingabezeile „Artikel hinzufügen“ zeigte Fokus nur als blassen Schein (`--accent-soft`), kaum sichtbar | Systemring an der Zeile per `:focus-within` |
| A3 | 2.5.8 | Abhaken und Zeilenmenü in Einkauf/Routinen am Handy schmaler als der 44-px-Knopf (überlappende Tippflächen) | Spalten 44 px |
| A4 | 2.4.11 | Zeilen konnten beim Tabben unter der festen Einkaufs-/Modusleiste liegen | `scroll-padding-bottom` |
| A5 | 1.4.4 / 1.4.10 | Text, der aus seinem Kasten läuft und Nachbarn überlagert (Titel, Gruppen, Einheiten, Verknüpfungen bei 320–430 px) | siehe Responsive-Audit R1–R7 |
| A6 | 3.3.2 (Bedienbarkeit) | Touch-Geräte zoomten beim Antippen kleiner Eingaben und verloren den Kontext | 16 px Schrift in Eingaben bei `pointer: coarse` |

## 3. Bestätigt ohne Änderung

- **Dialoge** (`app-modal-form`, Detail-Dialoge, Bestandsdialog, Abschluss): Fokus geht beim Öffnen ins erste Feld,
  bleibt beim Tabben im Dialog, Escape schließt (bei Eingaben mit Rückfrage), der Fokus kehrt zum Auslöser zurück.
- **Knöpfe nur mit Symbol** tragen Namen („Aktionen für Bad putzen“, „Räume und Einstellungen“, „Äpfel, 1 kg zurück
  auf die Liste“); axe meldet keine namenlosen Bedienelemente.
- **Status nie nur Farbe:** Fälligkeit, Überfälligkeit, Ablauf, Wartung und Verbindungsstatus stehen in Worten, die
  Farbkante ist Zusatz.
- **Statusmeldungen** (gespeichert, verschoben, Fehler) über `role="status"`/`aria-live` bzw. `role="alert"`;
  Erfolg erst nach der Serverantwort.
- **Formulare:** alle Haushaltsformulare nutzen `app-field` – sichtbare Beschriftung, Fehler am Feld über
  `aria-describedby` und `aria-invalid` (`shared/ui/form/field.ts`), Fokus auf das erste fehlerhafte Feld
  (`modal-form.ts`).
- **Bewegung:** bei „Bewegung reduzieren“ laufen Übergänge und Animationen praktisch nicht (`styles.css`).
- **Dunkles Design:** 36/36 axe-Prüfungen ohne Verstoß.

## 4. Offene Punkte und Grenzen

| Punkt | Bewertung |
| --- | --- |
| Reiter im Gegenstand und Haushalt-Reiter: jede Lasche ist ein eigener Tab-Halt, keine Pfeiltasten (ARIA-Muster „tabs“ empfiehlt Pfeile) | bedienbar, nicht das Lehrbuchmuster; Umbau würde alle Bereiche betreffen → eigener Schritt |
| Flächen 32–38 px (Routinen-Chips, Laden-Chip, kleine Textknöpfe) | erfüllt AA (≥ 24 px), nicht AAA (44 px) |
| Datei-Eingabe in Dokumenten liegt verborgen hinter „Dokument hinzufügen“ | Knopf ist benannt und per Tastatur erreichbar; Screenreader-Test mit echter Dateiauswahl fehlt |
| Screenreader | **nicht mit VoiceOver, NVDA oder TalkBack getestet** – nur Rollen/Namen per axe und Accessibility-Tree |
| Sprachsteuerung, Schaltersteuerung, Windows-Kontrastmodus | nicht getestet |
| Textabstand 1.4.12 (Nutzer-Stylesheet) | nicht gesondert getestet |

## 5. Nicht getestete Umgebungen

Nur Chromium (Playwright) unter macOS. Nicht geprüft: Safari/WebKit, Firefox, echte iOS- und Android-Geräte,
Hilfstechnik (Screenreader, Lupe, Sprachsteuerung).
