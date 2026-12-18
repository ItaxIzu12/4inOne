# Lumiknot Travel – Responsive-Audit

Stand 18.12.2026. Geprüft wurden alle fünf Unterseiten von Reisen und die Reise-Detailansicht mit ihren Reitern, in
echtem Chromium (Playwright) gegen die Demo (`/demo/reisen…`). Mobile Bedienung: [`TRAVEL_MOBILE_UX.md`](TRAVEL_MOBILE_UX.md).
Offline und PWA: [`TRAVEL_PWA_READINESS.md`](TRAVEL_PWA_READINESS.md). Navigation der Hülle:
[`TRAVEL_APP_SHELL.md`](TRAVEL_APP_SHELL.md).

## 1. Umfang

**Seiten (12):** Übersicht `/demo/reisen`, Meine Reisen, Flüge, Dokumente, Entdecken; Reise „Italien Sommerurlaub“
(`?trip=2`) mit Übersicht, Ablauf, Buchungen, Planung, Packliste, Budget und Dokumente.

**Fenstergrößen (8, je Seite):**

| Größe | steht für |
|---|---|
| 320 × 640 | kleinstes Handy (iPhone SE 1, schmale Android-Geräte, 200 % Zoom auf 640 px) |
| 375 × 812 | iPhone 12 mini / 13 mini |
| 390 × 844 | iPhone 14/15, Referenzbreite der App |
| 844 × 390 | dasselbe Handy quer |
| 768 × 1024 | Tablet hoch |
| 1024 × 768 | Tablet quer, kleiner Laptop |
| 1440 × 900 | Laptop |
| 1920 × 1080 | großer Bildschirm |

Zusätzlich gemessen: 932 × 430 (großes Handy quer). Insgesamt 96 Kombinationen.

**Weitere Bedingungen:**

- **Textvergrößerung:** Schriftgröße der Seite auf 200 % (Wurzel-`font-size`) bei 390 und 1440 px.
- **Browser-Zoom:** nicht als eigener Zoom gemessen. Browser-Zoom verkleinert das CSS-Fenster, 200 % auf einem
  Laptop mit 1440 px entspricht also etwa 720 px Breite. Diese Breiten sind durch 768, 390 und 320 abgedeckt.
- **Hell/dunkel:** Bildschirmfotos in beiden Modi; axe-Prüfungen der Reise-Specs laufen hell und dunkel.

**Gemessen je Kombination:**

- Seitenüberbreite (`scrollWidth − innerWidth`);
- Elemente breiter als das Fenster;
- Klickflächen unter 44 px;
- Breite des Inhalts;
- Sichtbarkeit von Seitenleiste und unterer Navigation;
- Bilder unterhalb des sichtbaren Bereichs ohne `loading="lazy"`.

## 2. Ergebnisse

| Prüfung | Ergebnis |
|---|---|
| Waagerechtes Scrollen der Seite | **keines** in allen 96 Kombinationen, auch nicht bei 200 % Text |
| Breitere Elemente | nur in gewollten Wischleisten: Filter in Meine Reisen (`.seg__option`), Chips in Entdecken (`.dc-chip`), Kategorien der Packliste (`.cat-tile`), Reiseauswahl der Übersicht (`.th-choose__item`) |
| Navigation | ≤ 760 px untere Leiste (fest, mit `env(safe-area-inset-bottom)`); 761–1100 px Symbolleiste; ab 1101 px volle Seitenleiste mit Reisen-Untermenü |
| Inhaltsbreite | höchstens 1280 px (`DESIGN.md`); bei 1920 px mittig, Reise-Detail als Spalte um 810 px; Karten zweispaltig ab Desktop, nicht gestreckt |
| Bilder | Reisebilder (`app-travel-media`) mit `loading="lazy"` und `decoding="async"`; kein Bild unterhalb des sichtbaren Bereichs ohne Lazy Loading |
| Ablauf | Tagesagenda als Zeitleiste, auch bei 320 px einspaltig lesbar |
| Dialoge | bis 640 px Bottom-Sheet (`shared/ui/modal/modal.css`): höchstens 92 dvh, Ränder oben gerundet, Abstand unten mit Safe Area, Aktionen fest unten; bei 320 × 640 mit fokussiertem Feld ohne Überbreite (Bild 07) |

## 3. Gefundene Fehler und Korrekturen

| # | Befund | Korrektur |
|---|---|---|
| A1 | **Handy quer (844 × 390, 932 × 430):** Die Seitenleiste ist festgeheftet und so hoch wie das Fenster. Ihr Inhalt ist aber 501 px hoch, daher lagen „Reisen“ (y 372–424) und „Personen & Gruppen“ (y 466–518) außerhalb und waren **nicht erreichbar**. Gleiches gilt für niedrige Laptopfenster mit Browser-Zoom. | `app-shell-late.scss`: `.sidebar { overflow-y: auto; overscroll-behavior: contain; scrollbar-width: thin; }`, die Leiste scrollt jetzt selbst. Gilt für die ganze App, nicht nur für Reisen. |
| A2 | Bordkarten-Chips in der Kopfkarte (`button.pass__chip`) nur 36 px hoch | unsichtbare Klickfläche per `::before` auf 44 px, optisch unverändert (`trip-pass.scss`) |
| A3 | „Original öffnen“ an Buchungen (`button.bk__doc`) nur 36 px hoch | Klickfläche per `::before` auf 44 px (wegen 1 px Rahmen `inset: -5px 0`), Abstand zwischen den Knöpfen 6 → 8 px (`trip-bookings.scss`) |
| A4 | Ohne Netz zeigte Reisen nur „Deine Reisen konnten nicht geladen werden“, ohne Weg zu den Offline-Kopien | Meldung „Keine Verbindung …“, Satz zu den Offline-Kopien und Link „Offline-Kopien öffnen“ (`/offline`), siehe `TRAVEL_PWA_READINESS.md` § 4 |

Regressionstests: `frontend/e2e/reisen-responsive.spec.ts` (keine Überbreite für 11 Seiten bei sechs Größen,
Seitenleiste quer scrollbar und „Personen & Gruppen“ klickbar, Klickflächen A2/A3) und `e2e/reisen-offline.spec.ts`
(A4, mit axe).

## 4. Bildschirmfotos

In [`responsive-audit/`](responsive-audit/). Nur die Fensterausschnitte, keine Ganzseitenbilder: Bei Ganzseitenbildern
stehen die feste untere Leiste und der schwebende Knopf mitten im Bild.

| Datei | Zeigt |
|---|---|
| `01-uebersicht-390.png` | Übersicht, Reiseauswahl als Wischleiste, Kopfkarte, Aktion „Reise erstellen“ über der unteren Leiste |
| `02-meine-reisen-320.png` | Meine Reisen bei 320 px |
| `03-ablauf-390-dunkel.png` | Ablauf als Tagesagenda, dunkel |
| `04-fluege-390.png` | Flüge mit Knopf „Bordkarte“ |
| `05-quer-844x390.png` | Handy quer: Symbolleiste statt unterer Leiste |
| `06-quer-844x390-leiste-gescrollt.png` | dieselbe Leiste gescrollt, „Personen & Gruppen“ erreichbar (A1) |
| `07-dialog-320.png` | Flug bearbeiten als Bottom-Sheet bei 320 × 640, Feld fokussiert, Aktionen fest unten |
| `08-reise-1440.png` | Reise auf dem Laptop, Seitenleiste mit Untermenü |
| `09-dokumente-1920-dunkel.png` | Dokumente bei 1920 px, Inhaltsbreite begrenzt |
| `10-ohne-netz-390-dunkel.png` | Ohne Netz: Meldung und „Offline-Kopien öffnen“ (A4) |

## 5. Verbleibende Einschränkungen

1. **Kein echtes Gerät.** Geprüft in Chromium mit gesetzter Fenstergröße. Nicht geprüft: Safari auf iOS, die
   Bildschirmtastatur, echte Notch/Safe-Area-Werte, Touch-Gesten. Dazu `TRAVEL_MOBILE_UX.md` § 5.
2. **Textvergrößerung** über die Wurzel-Schriftgröße. Viele Größen in der App sind in px angegeben und wachsen
   deshalb nicht mit. Dass nichts überläuft, kann daran liegen. Die iOS-Einstellung „Größerer Text“ (Dynamic Type)
   wirkt im Browser ohnehin nur eingeschränkt.
3. ~~Hülle unter 44 px~~ **erledigt mit O16 (18.12.2026, § 6).**
4. ~~Wischleisten ohne Hinweis~~ **erledigt mit O16 (§ 6):** weicher Rand in den geteilten Bausteinen und in Reisen.
   Wischleisten in Haushalt, Organisation, Personen und auf der Landingpage haben eigene Stile und noch keinen Rand.
5. Browser-Zoom nur über die Breite abgedeckt (§ 1), nicht als eigener Zoom-Faktor.

## 6. Nachtrag O16 (18.12.2026)

Freigegeben mit „mach weiter mit O16“. Entscheidungen des Nutzers: weicher Rand an Wischleisten, Titelbilder nur
bei neuen Uploads verkleinern, Service-Worker-Prefetch bleibt.

| # | Befund | Korrektur |
|---|---|---|
| A5 | Kopfzeile am Handy: Marke 36 px, Profilknopf 42 px, globale Suche 42 px | `app-shell-late.scss`: Marke `min-height: 44px`, Kopf-Symbolknöpfe und Profil 44 px; `global-search.scss`: Eingabe 44 px mit `margin-block: -1px` (deckt den Rand, Feld bleibt gleich hoch). Die Glocke hatte schon 44 px. |
| A6 | Umschalter `.seg__option` 38 px | `segmented.ts`: unsichtbare Klickfläche `::before`, `inset: -3px 0` → 44 px; optisch unverändert. Gilt in allen Bereichen. |
| A7 | Link zur Quelle auf Entdecken-Karten (`.dc-card__link`) 32 px | `min-height: 44px` |
| A8 | Wischleisten ohne Hinweis | Direktive `appScrollHint` (`shared/ui/directives/scroll-hint.ts`) setzt `data-more-start`/`data-more-end`; Maske in `styles.css` blendet 24 px nur dort aus, wo noch Inhalt liegt. Eingesetzt in `app-area-tabs` (alle Bereiche), `app-segmented` (alle Bereiche), Reisen-Untermenü, Reiseauswahl der Übersicht, Kategorien und Tags in Entdecken, Kategorien der Packliste. |

Nachgemessen bei 390 px auf allen 12 Seiten: übrig sind nur Kästchen in Planung und Packliste (22–24 px). Sie
sitzen in einem `label`, das die ganze Zeile klickbar macht, und brauchen deshalb keine Änderung. Gleiches gilt für
das Suchfeld `app-search-field`: Das Feld ist 42 px hoch, aber die ganze 44-px-Box ist ein `label`.

**iOS-Simulator:** nicht verfügbar, weil Xcode auf dem Rechner fehlt. Die Prüfung von Bildschirmtastatur und Safe
Area auf iOS bleibt offen (`TRAVEL_MOBILE_UX.md` § 5).
