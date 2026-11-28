# Lumiknot — Brand Foundation Audit (Abschluss)

Stand 28.11.2026, Commit `cea8d15` (main) plus drei kleine, nicht committete Korrekturen (unten). Kritische,
unabhängige Prüfung; Bewertungen 0–10.

## 1. Technische Prüfung (tatsächliche Ergebnisse)

| Prüfung | Ergebnis |
|---|---|
| **GitHub CI für `cea8d15`** (backend, frontend, browser, fullstack, deploy) | **alle Jobs grün** – maßgeblicher Nachweis |
| `check:architecture`, `check:brand`, `check:docs` | sauber |
| Type Check (`tsc` App und Specs) | ohne Fehler |
| Unit (Vitest) | 574 bestanden (85 Dateien) |
| `ng build`, `build:pages` | erfolgreich |
| Logo-Determinismus (`brand:assets` erneut) | keine Abweichung der Dateien |
| pytest / `manage.py check` / `makemigrations --check` | 1374 bestanden / keine Befunde / keine offenen Migrationen |
| `check-deploy.sh nginx compose` | bestanden; `shell`/`systemd` nur Linux → CI-Job `deploy` grün |
| Playwright lokal (chromium / mobile-safari / Full-Stack) | **nicht verwertbar:** 20 bzw. 59 Fehler, Full-Stack ohne Ausgabe. Gleichzeitig lief in einer zweiten Sitzung das Sicherheitsaudit auf denselben Ports und derselben Datenbank. Dieselben Suiten sind in CI für denselben Stand grün. Lokal in Ruhe wiederholen. |
| Linting | **nicht verfügbar** (kein ESLint/ruff konfiguriert) |

## 2. Bewertung

| Kriterium | Note | Begründung |
|---|---|---|
| Markenidentität | 8 | klare Positionierung (Verknüpfung statt „alles in einer App“), belegte Versprechen, konsistenter Ton; Abzug: Name rechtlich ungeprüft, Aussprache von „Lumiknot“ uneindeutig (Klangnähe „Luminote“) |
| Wiedererkennbarkeit | 7 | Orbit-Zeichen mit vier Farben und offener Mitte trägt ab 24 px; bei 16 px nur Silhouette, Verschlingung kaum lesbar |
| Logo-Qualität | 8 | exakte Konstruktion aus einer Quelle, Kleinvariante, einfarbig mit Lücken, Icons/Maskable korrekt; Abzug: Masken-Lücken erzeugen in der einfarbigen Großdarstellung kleine Kerben, einfarbig unter 24 px ohne Lücken |
| Visuelle Eigenständigkeit | 7 | ruhige Papier/Tinte-Haltung, kein Template-Look; verschlungene Vierfarb-Marken sind als Gattung verbreitet |
| Design System | 6 | vier Token-Ebenen dokumentiert und geprüft; aber Komponenten- und Bereichs-Tokens noch **0-mal verwendet**, 643 Hex-Werte und 89 Alias-Tokens im Bestand |
| Technische Architektur | 8 | eine Markenquelle mit Ableitung/Prüfung (Manifest, HTML, CSS, Backend), typisierte Registry, eine Logo-Komponente |
| Wartbarkeit | 7 | gute Doku und CI-Prüfungen; Dunkelmodus doppelt definiert (2 × 56 Deklarationen), `_editorial.scss` mit eigenen Farbwerten |
| Barrierefreiheit | 8 | Kontraste berechnet (Text ≥ 4,5:1 hell/dunkel), 43 Specs mit axe, 18 mit Tastatur, 34 Fokus-Prüfungen, reduzierte Bewegung geprüft, 320 px; Abzug: Schriftgrößen in px – Browser-Schriftgröße des Nutzers wird ignoriert (Zoom geht) |
| Funktionale Regression | 9 | CI vollständig grün, 1374 Backend-Tests; keine Fachlogik, Daten, API, Auth oder Infrastruktur verändert |
| Erweiterbarkeit | 8 | Regeln für neue Bereiche; Grenze: Bildmarke hat genau vier Elemente |

## 3. Rebranding

113 Dateien / 639 Treffer alter Namen. **Unbeabsichtigt:** nur zwei Kommentare (`deploy/ci/check-deploy.sh`,
`monitoring/glitchtip.sh`) – behoben. **Kompatibilität:** Pages-Pfad `/4inOne/` (Spec, Build-Skript), Repository-URL,
Kommentare zum Ordnernamen in `scripts/4inone.sh`. **Technisch/sicherheitskritisch beibehalten:** siehe
`docs/REBRANDING_MIGRATION.md` (Salze, Speicher-Schlüssel, Cookie, DB, Volumes, Units, Domain). **Historisch:** Audits,
QA, datierte Doku, Prompt-Titel. `.claude/launch.json` enthält veraltete Scratchpad-Pfade (Nutzer-Werkzeug, unberührt).

## 4. Probleme

**Kritisch (vor öffentlicher Einführung):** 1. Marke „Lumiknot“ und Bildmarke rechtlich ungeprüft; 2. Domains nicht
gesichert. (Für die Entwicklung kein Blocker.)

**Nicht kritisch:** Komponenten-/Bereichs-Tokens ungenutzt; 643 feste Farbwerte; 89 Alias-Tokens; doppelter
Dunkelmodus-Block; `_editorial.scss` dupliziert Bereichsfarben; px-Schriftgrößen; Server-`DEFAULT_FROM_EMAIL` noch alt;
lokale Playwright-Läufe bei paralleler Sitzung unzuverlässig (gemeinsame Ports/DB); kein Linter.

## 5. Priorisierte Vorschläge (Freigabe nötig)

1. Marken- und Domainprüfung, Domains sichern (Nutzer).
2. Gemeinsame Bausteine (Knopf, Feld, Karte) auf Komponenten-Tokens umstellen; Shell-Akzente auf `--area-*`.
3. Dunkelmodus über `light-dark()` in den semantischen Tokens deduplizieren.
4. Hex-Werte bereichsweise abbauen, mit Prüfregel in `check:brand` gegen neue Duplikate.
5. Schriftgrößen-Tokens auf `rem` umstellen (Textskalierung).
6. ESLint/ruff einführen; Playwright-Ports je Sitzung konfigurierbar machen.

## 6. Änderungen dieser Abschlussrunde

- `deploy/ci/check-deploy.sh`, `monitoring/glitchtip.sh`: Kommentar „Lumiknot“.
- `frontend/scripts/check-brand.mjs`: prüft jetzt auch `BRAND.neutrals` gegen `--lk-*` in `tokens.css` (Gegenprobe mit
  falschem Wert schlägt an).

## 7. Freigabeempfehlung

**Die Brand Foundation ist für die weitere Entwicklung abgenommen:** CI grün, keine Regression, eine geprüfte
Markenquelle, Doku und Governance vollständig. **Nicht** freigegeben für eine öffentliche Einführung unter dem Namen
Lumiknot, solange Marken- und Domainprüfung fehlen.
