# Lumiknot — Design System (V3, verbindlich ab 10.10.2026)

> Teil der Brand Governance (`docs/BRAND_GOVERNANCE.md`): verbindlich für Gestaltungsregeln, Bausteine, Layout, Zustände und den Änderungsverlauf.

> **Pflege:** Jede Änderung an Tokens, gemeinsamen Komponenten, Layout-Regeln oder Bereichsfarben wird hier und in
> der Kurzfassung [`/DESIGN.md`](../DESIGN.md) im selben Schritt nachgetragen (siehe AGENTS.md › Design-Dokumentation).
> Token-Ebenen (Primitive → Semantik → Komponenten → Bereichs-Theme), alle Werte und Kontraste: [`docs/DESIGN_TOKENS.md`](DESIGN_TOKENS.md).
> Dateien: `frontend/src/app/shared/styles/tokens.css` (Primitive, Komponenten, Bereiche), `frontend/src/styles.css`
> (Semantik hell), `shared/styles/theme-dark.css` (Semantik dunkel).

**Grundsatz:** Ein Designsystem, vier Fachbereiche. *Systematisch im Grundgerüst, flexibel im Inhalt.*
Complex underneath, simple on top. Weniger Elemente, bessere Ordnung — keine Dekoration, um Platz zu füllen.

### Flächen, Text, Linien

| Token | Wert (hell) | Verwendung |
| --- | --- | --- |
| `--surface-app` | Ivory `#f7f6f2` | Hintergrund der App und der Website |
| `--surface-card` / `--surface-elevated` | `#ffffff` | Karten, Dialoge, Menüs |
| `--surface-hover` / `--surface-pressed` | Papier `#f2f1ec` / `#eeece7` | Hover / gedrückt, zweite Fläche (Segment-Spur) |
| `--text-primary` | Midnight `#101820` | Text |
| `--text-secondary` = `--text-muted` | Schiefer `#4f5965` | Sekundärtext, Metadaten (7,1:1 auf Weiß, 6,0:1 auf Papier) |
| `--border-subtle` / `--border-default` / `--border-strong` | `#e8e6e0` / `#dfdcd5` / `#bab6ad` | Karten, Trennlinien / Standard / stark |
| `--border-control` | `#857f76` | Feldränder (4,0:1 auf Weiß) |

Dunkelwerte und alle weiteren Rollen (Deaktiviert, Fokus, Zustände, Ebenen, Bewegung): `docs/DESIGN_TOKENS.md`.

### Marke, Bereiche, Status

- Marke (Lumiknot, 28.11.2026): `--brand-primary #101820` Midnight (Knöpfe, Fokus), Hover `#29323b` Graphite;
  `--text-primary #101820`, `--surface-app #f7f6f2` Ivory. Logo-Farben als `--logo-finance #13a274` · `--logo-household
  #f59a42` · `--logo-organization #7864e7` · `--logo-travel #2197be` (= `core/brand/brand.config.ts`, geprüft von
  `npm run check:brand`) – nur Logo, Farbpunkte, Dekor, nie Text (2,2–4,4:1 auf Weiß).
- Bereiche — **Akzente, keine Flächenfüller** (Symbol, kleiner Aktiv-Indikator, kleine Statusinfo), abgedunkelt aus
  den Logo-Farben: Finanzen `--finance-accent #0e7957` · Haushalt `--household-accent #955e28` · Organisation
  `--organization-accent #5843c6` (seit 08.12.2026 Planner-Farbwelt) · Reisen `--travel-accent #126f9c` (seit 30.11.2026 Travel Editorial; ≥ 4,5:1 auf Weiß, Ivory und Papier; `--*-fill`
  gleich, weißer Text darauf ≥ 5,3:1); je `--*-soft` als helle Fläche (`#e3f4ee` · `#fef3e8` · `#f0edff` · `#e8f5fc`,
  Akzent darauf ≥ 4,6:1). Dunkelmodus: `#5cc79c` · `#f2a35c` · `#a99bf2` · `#6cc0ea` (≥ 6,3:1 auf den Karten).
- Status überall gleich: `--success #1e7a4d`, `--warning #8a5a00`, `--error #b3261e` (= `--danger`), `--info #245fb0`,
  je mit `--*-soft`. Status nie nur über Farbe (immer Text dazu). Badges sparsam, nur für echten Status.

### Typografie

Seit 19.12.2026: **Figtree** für Überschriften und Oberfläche (`--font-display` = `--font-body`), **Manrope** nur noch
für die Wortmarke im Logo (`--font-brand`). Beide variabel, selbst gehostet unter `public/fonts/{figtree,manrope}` (OFL,
je zwei Teildateien nach Zeichenbereich, vorgeladen), keine Kursive. Vom 28.11. bis 18.12.2026 Inter (Oberfläche) und
Manrope (Überschriften), davor Schibsted Grotesk. Vier Gewichte:
400 `--fw-regular`, 500 `--fw-medium`, 600 `--fw-semibold`, 700 `--fw-bold`.

| Rolle | Token | Größe |
| --- | --- | --- |
| Seitentitel | `--fs-page` | 30 px (Handy 24 px), 700, −0,025 em |
| Abschnitt | `--fs-section` | 20 px, 700 |
| Unterabschnitt | `--fs-subsection` | 18 px |
| Kennzahl | `--fs-metric` | 24 px, tabellarische Ziffern |
| Kartenüberschrift / Listentitel / Wert | `--fs-card-heading` | 16 px, 600 |
| Fließtext, Seiten-Untertitel | `--fs-body` | 16 px |
| Sekundärtext, Label, Button | `--fs-secondary` / `--fs-label` / `--fs-button` | 14 px (Button 600) |
| Metadaten | `--fs-meta` | 13 px |
| Caption | `--fs-caption` | 12 px |

Zahlen (Beträge, Zeiten, Zähler in Spalten): tabellarische Ziffern über `.num` oder
`font-variant-numeric: var(--font-numeric-tabular)` (seit 28.11.2026 wieder wirksam, siehe `docs/DESIGN_TOKENS.md` › Typografie). Hierarchie über Größe, Gewicht und
Abstand — nie nur über Farbe.

### Abstände, Radien, Schatten

- Abstände im 4er-Raster: `--space-1…9` = 4 · 8 · 12 · 16 · 24 · 32 · 40 · 48 · 64. Verwandtes eng, Abschnitte
  großzügig, nicht überall derselbe Abstand (Startseite: Kopf→Band 32, Band→Heute 48, Heute→Für dich 40).
- Radien: `--radius-xs 4` (Balken, Tasten, Mini-Marken) · `--radius-sm 8` (Icons, kleine Flächen, Menüeinträge) ·
  `--radius-md 12` (Buttons, Eingaben, Menüs) · `--radius-lg 16` (Karten, Kopfkarten, Modals) · `--radius-pill` nur für
  kleine Chips. Keine 20–32-px-Radien.
- Seit 19.12.2026 nur noch Tokens statt roher Pixel für Abstände, Radien und Kanten (`--border-width`), in Etappen
  umgestellt; Stand und Rundungsregeln in `docs/DESIGN_TOKENS.md` › 4.
- Schatten nur für echte Ebenen: `--elevation-0…3` (keine · Segment · Menü · Dialog), sonst `--shadow-none`; Karten
  werden durch Fläche, Linie und Abstand getrennt.

### Layout

- App Shell überall gleich: Sidebar + Topbar + Inhalt (eine Komponente `app-shell`, keine Bereichs-Shells).
- Inhalts-Container: `max-width: var(--content-max-width)` = **1280 px**, zentriert; Ränder
  `--content-padding-x` = 32 (Desktop) · 24 (≤ 1024) · 16 (≤ 760). Alle Seiten starten an derselben Kante.
- Seitenkopf: Titel (`--fs-page`) · 4 px · Untertitel (`--fs-body`, `--text-secondary`) · Hauptaktion rechts auf der
  Titelachse. Bereiche nutzen dafür `shared/styles/domain-layout.scss` (Kopfkarte `--radius-lg`, `--border-subtle`).
- Navigation: genau **ein** aktiver Eintrag — Start nur exakt, ein Bereich auch auf Unterseiten; Query-Parameter
  (`?tab=`, `?trip=`) zählen nie mit (`app-shell.ts` `startMatch`/`areaMatch`). Handy: Bottom-Navigation
  Start · Finanzen · Haushalt · Organisation · Reisen; „Personen & Gruppen“ über das Profilmenü.
- Karten: gleiche Höhe nur innerhalb einer Gruppe nebeneinander (z. B. Kennzahlen); sonst bestimmt der Inhalt die
  Höhe. Keine Karte in Karte, nicht jedes Element als Karte — Listen bleiben strukturierter Inhalt mit Trennlinien.
- Listen-Zeile: führend Symbol/Checkbox · Titel + Metadaten · optional Status · rechts Aktion/Chevron; die ganze
  Zeile ist Klickfläche, mindestens 44 px.

### Bedienelemente und Zustände

- Steuerhöhe `--control-height` 44 px (Touch-Minimum), Buttons 14 px/600, Eingaben 44 px mit `--radius-md`.
  Varianten: Primary (nur die wichtigste Aktion je Ansicht), Secondary, Ghost, Destructive.
- Formulare: Labels immer sichtbar; Pflichtfehler und roter Rand **erst nach dem ersten Speichern**, danach live
  (`app-field` setzt `aria-invalid`; kein `.ng-touched`-Rot). Abbrechen prüft nichts.
- Dialoge: `app-modal` / `app-modal-form` — Titel · Inhalt · Fuß (Abbrechen, Hauptaktion); Breite 520 px, Höhe nach
  Inhalt (max. 680 px), am Handy als Blatt von unten. Langer Inhalt scrollt in `.modal-scroll` (31.10.2026; vorher
  schnitt das Panel ab und nichts ließ sich scrollen), das Schließen-Kreuz bleibt stehen; `flush`-Dialoge (Formulare,
  „Kalender teilen“) bringen eigenen Innenabstand und eigenen Scrollbereich mit.
- Anhänge (31.10.2026): gemeinsamer Baustein `shared/features/attachments/attachment-field.*` (`app-attachment-field`, Eingaben
  `attachments`, `load`, `privacy`; `commit(upload, remove)`, `reset()`; Farbe über `--att-accent/--att-soft/--att-fill/--att-on` (gefüllte Flächen wie das Badge „neu“ auf `--att-fill`, seit 08.12.2026 — der Accent ist im Dunkelmodus hell und nur Schriftfarbe),
  Standard Organisation, Haushalt `.att-household`), `shared/features/attachments/file-thumb.ts` (lädt private Bilder als Blob, Objekt-URL; CSP `img-src blob:` in
  `deploy/nginx/snippets/4inone-security-headers.conf`). Backend: `PersonalFile.note`, Upload `files/` mit `note=<id>`,
  nur JPG/PNG/WebP/PDF, max. 10 je Notiz; Fotos werden mit Pillow ohne EXIF neu gespeichert (`files.clean_image`).
  Haushalt: `FolderAttachment` (Gerät/Vertrag), `ordner/{id}/anhaenge/` (POST) und `ordner/{id}/anhaenge/{anhang}/`
  (GET, DELETE nur hochladende Person oder Admin); gemeinsame Prüfung `files.prepare_upload`.
- Termin-Dialog (01.11.2026): `.allday-row` zwischen Datum und Uhrzeit, nur „Ganztägig“ (min. 48 px, Rahmen `--border-subtle`) mit `.switch` = natives
  Kontrollkästchen `role="switch"` (`appearance: none`, Spur aus `#7d8796` ≥ 3:1, an `--organization-fill`).
  Agenda/Tagesblatt: `.allday` statt `<b>` für „Ganztägig“.
- Haushalt › wer ist dabei (01.11.2026): `haushalt/household-people.ts` (`app-household-people`, `.hp-*`) und
  `haushalt/household-people.service.ts` (`HouseholdPeople`, von der Haushalt-Seite bereitgestellt; `audience(adultsOnly)`
  für den Satz in `app-scope-note` der Dialoge). Quelle `HouseholdApiService.members()` (Demo:
  `core/household/demo-household-api.service.ts`, Sophie/Max). Lädt neu bei `MembershipChanges`.
- Demo-Besetzung (01.11.2026, in allen Bereichen gleich): **Sophie** (du; Kopfzeile, Finanzen, Haushalt-Admin, Reisen),
  **Max** (Familie, Konto 301: Haushalt „Unser Zuhause“, Familien-Kalender, Kalenderfreigabe, Reisen Berlin und Italien),
  **Lena** (Freundin, Konto 302: nicht im Haushalt; Reisen Italien und Skifahren; gibt ihren Kalender frei),
  **Jonas** (nur offene Kontakt-Einladung). Neue Demo-Daten nutzen nur diese Personen.
  Demo-Abgleich: `demo-contacts-api` führt Reisen nicht selbst, sondern liest sie aus `demo-reisen-api`
  (`demoTripsFor`, `demoInvite`, `demoAccept`) — Entfernen/Einladen bei Reisen und in Personen & Gruppen zeigen
  denselben Stand (solange nicht neu geladen wird). Im echten System rechnet `contacts/` ohnehin aus der Datenbank.
- Personen & Gruppen: `.shared-chip--more` ist ein Knopf (`toggleExpanded`, `aria-expanded`) statt einer Zahl.
- Connection Engine V2: `shared/features/connections/auto-links.*` (`app-auto-links`; Eingaben `sourceType`, `sourceId`, `previews`,
  `sourceLabel`; `commit(sourceId)`, `reset()`; `.al__row`, `.al__toggle` = Kontrollkästchen `role=switch`, Spur `#7d8796`,
  an `--accent`), Regeln für Vorschau und Demo `auto-link-rules.ts`, Demo `demo-auto-links-api.ts`.
  `features/organization/org-household-tasks.*` (`app-org-household-tasks`, `.hh__*`, Schalter an `--household-fill`).
  Abgeleitete Kalendereinträge = `PersonalEvent` mit `derived` (negative ID, `calendar_color: slate`, nur lesbar).
- Finance V1 (29.11.2026): `app-auto-links sourceType="PAYMENT_RULE"` im Dialog der wiederkehrenden Zahlung (Commit nach dem Speichern wie beim Sparziel), `app-connections objectType="TRANSACTION" heading="Gehört zu"` im Transaktionsdialog (nur bestehende Einträge). Neue Objektarten `TRANSACTION`/`PAYMENT_RULE` mit Symbol `finance` in `KIND`/`ICON`; keine neuen Bausteine oder Tokens.
- `shared/ui/save-feedback` (01.11.2026): `.toast[data-tone]` (`success|warning|error`, sonst aus dem Text: `feedbackTone`),
  Dauer `feedbackDuration` (5–9 s), Pause bei `mouseenter`/`focusin`, Eingaben `message`, `tone`, `stamp` (gleiche Meldung
  neu starten), Ausgabe `dismissed`. Seiten setzen keinen eigenen Timer mehr. Live-Region `role=status` bleibt im DOM.
- `layout/reload-notice` (11.11.2026, `app-reload-notice` in `app.html`): Hinweis, wenn ein Bereich nicht nachgeladen
  werden konnte (Funkloch, neue Version). Logik `core/navigation/chunk-load-recovery.ts` über
  `withNavigationErrorHandler`: erster Fehler → Zielseite einmal neu laden (höchstens alle 10 s, Marke
  `4io_chunk_reload_at` im Sitzungsspeicher), zweiter → Karte „Diese Seite konnte nicht geladen werden.“ mit
  „Neu laden“ (Tinte, 44 px) und × (44 px). Gleiche Karte und Position wie `app-save-feedback` (oben mittig,
  `--radius-lg`, `--border-subtle`, `--shadow-overlay`), bleibt aber stehen, bis man handelt; `role=alert`.
- Demo-Abgleich Kalender: `demo-contacts-api` liest „Kalender: …“ und Kalenderfreigaben aus `demo-organisation-api`
  (`demoLinksFor`, `demoInviteArea`, `demoAcceptNow`).
- `shared/ui/form/modal-form`: `submitIcon`/`cancelIcon` (optional); ohne Angabe passend zum Text (`submitIconName`:
  „…importieren“ → upload, „Vorschau“ → arrow, „Schließen“ → close, sonst check; `cancelIconName`: „prüfen/zurück“ →
  arrow-left, sonst close). Eigene Fußzeilen (Profil › Konto löschen, Reisen › Vorschläge, Person einladen) nutzen
  dieselben Symbole, 16 px.
- `shared/ui/form/place-input.*` (`app-place-input`, ControlValueAccessor): Combobox nach WAI-ARIA (`role=combobox`,
  `aria-expanded`, `aria-activedescendant`, Listbox mit Gruppen „Deine Orte“/„Orte“, Live-Region „3 Vorschläge“);
  Pfeiltasten, Enter übernimmt (schickt das Formular nicht ab), Escape schließt nur die Liste. Eingaben `inputId`,
  `maxLength`, `placeholder`, `full`. Quelle `core/places/places.service.ts` → `GET /api/v1/places/?q=`
  (backend `core/places.py`: eigene Orte + Photon über den Server, 300 ms Pause, ab 3 Zeichen, 24 h Cache,
  60/min je Person); Demo `core/places/demo-places.service.ts` (Beispielorte, nichts nach außen).
  Unterkunft: `kind="lodging"` (Photon `osm_tag=tourism:hotel|hostel|guest_house|apartment|motel|chalet|camp_site|
  alpine_hut`, eigene = frühere Unterkünfte), `[near]` = Reiseziel (an den Suchtext gehängt), `(picked)` liefert den
  Treffer mit `area` (Stadtteil/Ort) → `travel.ts accommodationPicked` füllt „Lage“, wenn leer.
  Zustimmung (D41, 04.12.2026): Photon nur nach Zustimmung (`external_places` in der Antwort). Solange nicht gefragt
  (`null`) und ab 3 Zeichen hängt die Liste eine Gruppe „Weltweit suchen?“ an – zwei Optionen „Orte weltweit
  vorschlagen“ (Ort-Symbol) / „Nur meine Orte“ (Schloss), Erklärung klein und umbrechend
  (`.place__option--consent`), oben durch eine Linie abgesetzt; wählbar mit Pfeiltasten/Enter wie jeder Vorschlag,
  Live-Region bestätigt. Speichern über `PlacesService.setConsent` → `PATCH /auth/me/`. Nicht in der Demo, nicht bei
  `external_available: false`. Profil: Haken „Orte weltweit vorschlagen“ (`.check-row`).
- Fokus: global `:focus-visible { outline: 3px solid var(--brand-primary); outline-offset: 2px }` — verändert nie die
  Form des Elements; Komponenten passen ihn an, entfernen ihn nie ersatzlos.
  `--focus-ring` ist schon die ganze Angabe („3px solid Farbe“): `outline: var(--focus-ring)`, nie
  `outline: 3px solid var(--focus-ring)` – das ist ungültig, der Rahmen fehlt dann ganz (Travel-A11y-Audit 19.12.2026,
  in Bordkarten, Offline, Haushalt-Vorrat und Kalender-Zeitraster behoben). Eigene Breite: `--focus-color`.
  Fokus am Handy (≤ 760 px) bleibt frei von Kopfleiste und unterer Navigation: `scroll-padding-top: 168px`, unten 88 px
  bzw. 148 px mit Hauptknopf (`styles.css`). Dialoge geben den Fokus auch an den Hauptknopf zurück, der während des
  Dialogs ausgeblendet ist (`Modal.restoreFocus`).
- Hover: leichte Flächen-/Linienänderung; Press: 1 px bzw. `--surface-pressed`; Bewegung 120–200 ms
  (`--motion-fast`/`--motion-base`), nichts Federndes; `prefers-reduced-motion` schaltet Übergänge ab.
  Aufklappfelder (`[popover]` samt Inhalt) haben dann gar keine Transition: Die globale 0,01-ms-Regel ließ sie sonst
  einen Frame unsichtbar, der Fokus fiel aus Menü, Auswahl und Kalender (19.12.2026).
- Menüs/Popover: ruhiges Einblenden `--motion-fast` (Deckkraft + 4 px), keine Feder-/Skalier-Effekte; Microinteractions
  nur mit CSS und Tokens, keine zusätzliche Animations- oder UI-Bibliothek.
- Laden: Skelette in Form des Inhalts, kein Seiten-Spinner; Fehler bereichsbezogen mit „Erneut versuchen“;
  Leerzustände ruhig mit einer Aktion.

### Daten-Bausteine — Lumiknot Finance Design System (28.11.2026)

Wiederverwendbare Bausteine für Kennzahlen, Listen und Zustände. Sie liegen **global** in `shared/ui/data/` (kein
eigenes Finanz-Designsystem, AGENTS § 6) und färben sich über `--area-*` im jeweiligen Bereich ein; nur die
Transaktionsliste ist fachlich und liegt in `features/finance/shared/ui/`. Alle Bausteine: `OnPush`, Signale,
ausschließlich semantische und Komponenten-Tokens (kein Hex, keine Primitive), hell und dunkel gleichwertig,
44-px-Klickflächen, sichtbarer Fokus. Katalog mit Beispieldaten: `/designsystem/finanzen` (nur Entwicklung/E2E, nicht
im Produktions-Build), Prüfung `e2e/design-catalog.spec.ts` (axe hell/dunkel, 390/1440 px, Bottom Sheet, Tastatur,
320 px ohne Querscrollen), Unit-Tests `shared/ui/data/data-components.spec.ts`, `features/finance/shared/ui/transaction-list.spec.ts`.

| Baustein | Datei | Zweck und Regeln |
|---|---|---|
| `app-metric` | `shared/ui/data/metric.ts` | Kennzahl: Beschriftung, Zahl (Manrope 700, tabellarisch), ruhige Zeile. `size` `hero` (eine je Ansicht, 36–44 px) · `default` (24 px) · `compact` (18 px); `tone` `area`/`negative` färbt nur die Zahl, Bedeutung steht im Text. |
| `app-card` | `shared/ui/data/card.ts` | Karte nach DESIGN.md (Radius 16, Rand, kein Schatten, 22/20 px, Handy 16); Kopf h2 18 px oder h3 16 px, Unterzeile, Aktion über `[cardAction]`; mit Überschrift `role="region"` + `aria-labelledby`. Keine Karten in Karten. |
| `app-progress-meter` | `shared/ui/data/progress-meter.ts` | Fortschritt gegen ein Limit: Bereichsfarbe, `planned` als hellerer Abschnitt (`color-mix` der Bereichsfüllung, 38 %), über dem Limit Fehlerfarbe, `tone="warning"` in Ocker (Wort dazu beim Aufrufer), Höhe `--meter-height` (Standard 8 px); `role="progressbar"` mit `aria-valuetext`. Prozent **abgerundet** (`floorPercent`, FCS § 6.3), über 100 % angezeigt. |
| `app-status-label` | `shared/ui/data/status-label.ts` | Status in Worten + Symbol auf Statustönung (`success` · `warning` · `error` · `info` · `neutral` · `area`), 24 px, 13 px/600. Nur für echten Zustand. Farben je Ton über die Hooks `--status-<ton>-fg/-bg` überschreibbar (04.12.2026, nur Reisen nutzt sie). |
| `app-share-bar` | `shared/ui/data/share-bar.ts` | Anteile eines Ganzen („Wofür geht dein Geld?“): gestapelter 100-%-Balken (`aria-hidden`) + Legende als Liste mit Name, Betrag, Prozent; ab `maxSegments` (Standard 6) „Weitere“. Bewusst kein Donut (über fünf Kategorien ungenau, Farbe allein). Farben = Daten- bzw. Kategoriefarben. |
| `app-segmented` | `shared/ui/data/segmented.ts` | Segment-Umschalter (Sage-Spur `--surface-pressed`, gewählt `--state-selected-bg` + `--elevation-1` + 600): Filter, Zeitraum, Art einer Transaktion. `radiogroup`, Pfeile/Pos1/Ende, `fullWidth`; wischbar, wenn zu schmal. |
| `app-search-field` | `shared/ui/data/search-field.ts` | Suchfeld 44 px mit Lupe, Beschriftung für Bildschirmleser, Löschen-Knopf (44 px, „Suche leeren“), Escape leert; 15 px Rechner, 16 px Handy. |
| `app-state-block` | `shared/ui/data/state-block.ts` | Laden (Skelettzeilen, `role="status"` + `aria-busy`) · Leer (dezente Orbit-Linie aus `shared/ui/brand/orbit.ts`, einfarbig 30 % in Bereichsfarbe, Titel, ein Satz, höchstens eine Aktion) · Fehler (`role="alert"`, „Erneut versuchen“). |
| `app-area-tabs` | `shared/ui/data/area-tabs.ts` | Lokale Bereichsnavigation: Reiter 46 px, 16/400, aktiv 600 mit Unterstrich `--area-accent`; ≤ 1024 px ohne Symbole, Handy 44 px/13 px; `tablist` mit ← → Pos1 Ende, IDs für das `tabpanel`. **Seit 09.12.2026 in allen vier Bereichen** (`class="domain-tabs"` für den Abstand aus `domain-layout.scss`); optionale Kurzbeschriftung `short` am Handy; ≤ 760 px füllen die Reiter die Breite, ≤ 420 px enger, ≤ 360 px 12 px Schrift, sonst wischbar – der gewählte Reiter rückt in der Leiste ins Bild. Trennlinie unter der Leiste als innerer Schatten (seit 11.12.2026, Planner Phase 10): der Unterstrich 2,5 px liegt darüber und wird von `overflow-x` nicht mehr abgeschnitten. |
| `app-fin-transaction-list` | `features/finance/shared/ui/transaction-list.ts` | Transaktionen nach Tagen (Heute/Gestern/Morgen, sonst „Mi., 25. Nov.“) mit Tagessumme (Ausgaben − Erstattungen, ohne Einnahmen und Geplantes); Zeile: Symbol 40 px mit Kategorie-Farbpunkt, Titel, Meta, Betrag mit Vorzeichen (Ausgabe −, Einnahme/Erstattung + in `--success`); „Geplant“ ruhiger mit Uhr, „Erstattung“ als Wort; `selectable` macht Zeilen zu Knöpfen. |

Bestehende Bausteine, die zum Finance Design System gehören und unverändert bleiben: Dialog/Bottom Sheet `app-modal`
und `app-modal-form` (am Handy Blatt von unten), Formulare `app-field`, `app-select`, `app-date-picker`, Betrag
`shared/ui/currency/money-input.ts`, Diagramm `app-spend-curve` (Ausgabenkurve), Rückmeldung `app-save-feedback`,
Fachbegriffe `app-term-hint`, Startleitfaden `app-start-guide`, Logo ausschließlich `<app-brand>`.

**Designreferenzen:** Die Screenshots des Nutzers (Spending Footprint, Bill Planner, Total Savings) dienen nur als
Anregung: übernommen sind eine große Zahl je Karte, der segmentierte Anteilsbalken mit Prozentzeilen und die ruhige
Liste anstehender Zahlungen; nicht übernommen sind dunkles Vollflächen-Grün, Glas, Glow, Verläufe und 3D-Symbole
(AGENTS § 6). „FinSight“ als genannte Hauptreferenz lag **nicht vor** und wurde nicht nachgebildet. Logo und Wortmarke
sind die vorhandenen Lumiknot-Originale (`<app-brand>`); keine Ersatzzeichen. Keine neuen Farb-Primitive: die
„Emerald“-Akzente sind die bestehenden Finanz-Tokens (`--finance-accent/-fill/-soft`, dunkel `-dark`); eine eigene
Emerald-Skala wäre eine Markenänderung der Stufe C (`docs/BRAND_GOVERNANCE.md` § 5) und bräuchte Freigabe.

### Finanzen › Transaktionen V1 (28.11.2026)

Erste Anwendung der Daten-Bausteine in einer echten Seite: `features/finance/transactions/finance-recurring.ts` nutzt
`app-card`, `app-status-label`, `app-state-block` (Laden/Leer/Fehler) und `app-segmented` im Dialog; die Knöpfe nutzen
die Knopf-Tokens (Primär „Bestätigen“, Sekundär „Aussetzen“/„Bearbeiten“, 44 px, am Handy volle Breite unter der Zeile).
Status nur in Worten + Symbol, ausgesetzte Vorkommen durchgestrichen und grau. Belege (`finance-receipts.ts`) folgen dem
Muster von `app-attachment-field` (gestrichelte Fläche, Schloss-Hinweis, 44-px-Entfernen), laden aber sofort hoch.
Keine neuen Tokens.

### Finanzen › Verträge & Abos (28.11.2026)

Reiter `features/finance/contracts/finance-contracts-tab.*` aus den Daten-Bausteinen (`app-card`, `app-metric`,
`app-segmented`, `app-search-field`, `app-status-label`, `app-state-block`) und den Formular-Bausteinen (`app-field`,
`app-select`, `app-date-picker`, `app-modal`). Eine Zahl je Ansicht (Fixkosten pro Monat), Normalisierung als ruhige
Zweitzeile, Zahlungen eines Vertrags auf `--surface-sunken` abgesetzt statt als Karte in der Karte; übersprungene und
stornierte Zahlungen grau und durchgestrichen, immer mit Statuswort. Am Handy alles einspaltig, Knöpfe der Zahlungen
in voller Breite unter der Zeile; ohne Querscrollen ab 320 px (`e2e/finance-contracts.spec.ts`).
„Vertrag hinzufügen“ ist die Hauptaktion im Seitenkopf und auf dem Handy der schwebende Knopf. `app-scope-note`
zeigt die Sichtbarkeit je Vertrag und direkt vor dem Speichern. Keine neuen Tokens.

### Finanzen › Budgets mit eigenem Zeitraum (28.11.2026)

`features/finance/budgets/finance-period-budgets.ts` aus `app-card`, `app-progress-meter`, `app-status-label`,
`app-state-block`, `app-segmented` und den Formular-Bausteinen. Verlaufskurve selbst gezeichnet (SVG, keine
Diagramm-Bibliothek, wie `app-spend-curve`): Linie in `--area-fill`, Tempo gestrichelt in `--text-secondary`, Punkt
für heute als HTML (bleibt rund); Bedeutung immer zusätzlich als Satz („… unter dem gleichmäßigen Tempo“). Kategorie-
Chips 44 px als Pille mit Farbpunkt, gewählt mit Rand in Tinte, Fläche `--surface-pressed` und 600.
Die Segmentfelder in Finanzdialogen zeigen die aktuelle Auswahl mit Bereichsfarbe und Haken. Beim Verlassen
einer Reisezuordnung werden vorausgefüllte Angaben durch eigene Eingaben oder die Ausgangswerte ersetzt.
Keine neuen Tokens.

### Finanzen › Sparbuch (29.11.2026)

`features/finance/goals/finance-goal-ledger.ts` aus `app-card`, `app-metric`, `app-progress-meter`, `app-status-label`,
`app-segmented`, `app-state-block` und den Formular-Bausteinen. Eigene Karte statt Knöpfen in den Ziel-Karten (die
sind selbst Knöpfe — keine verschachtelten Bedienelemente). Tatsächlich Gespartes, geplante und benötigte Rate stehen
nebeneinander und sind in Worten eingeordnet; keine Bank- oder Kontooptik. Archiv als `<details>` (44 px Zeile).
„Sparrate bearbeiten“ führt zum Ziel-Editor. Eine neue Monatsrate wählt standardmäßig „Bis auf Weiteres“.
„Stand korrigieren“ füllt den aktuellen Sparstand vor und bucht nur die Differenz zum neuen Stand.
Keine neuen Tokens.

### Finanzen › Übersicht V1 (29.11.2026)

`features/finance/overview/finance-overview-cards.ts` (Monat in Zahlen, Einnahmen und Ausgaben, Anstehende Zahlungen,
Budgetwarnungen) aus den Daten-Bausteinen. Das „Bento“ des Auftrags ist hier ein **Raster mit fester Lesereihenfolge
und echtem Inhalt** (Kopfkarte → Monat in Zahlen | Entwicklung → Transaktionen | Anstehendes, Budgets, Sparziele) —
keine beliebige Kachelwand (AGENTS § 6). Jede Kennzahl steht genau einmal: Einnahmen/Ausgaben/Gespart in der
Kopfkarte, Überschuss, Sparquote, Reserviertes und „Vom Einkommen nach Planung übrig“ in „Monat in Zahlen“. Das Säulendiagramm beantwortet eine
Frage (Einnahmen über Ausgaben?) und sagt sie als Satz. „Beträge ausblenden“ maskiert Geldbeträge und blendet Finanzkurven, Säulen und Fortschrittsbalken samt ihren Diagrammbeschreibungen aus. Die Monatsnavigation bleibt bedienbar. Ausbau 29.11.2026: Raster `.ov-grid` mit `grid-template-areas`
(3/2/1 Spalten), Karten reagieren mit Container-Queries auf ihre eigene Breite statt auf das Fenster. Keine neuen Tokens.

### Referenz und Migrationsstand

- **Suche als Lupe (19.12.2026, `shared/features/global-search`):** Das breite Suchfeld in der Kopfzeile ist zu einer
  Lupe links neben dem Datum geworden (44-px-Kreis wie die Glocke, `--surface-card`, Rand `--border-default`). Klick
  oder ⌘K öffnet das Feld an ihrer Stelle; es wächst in den freien Platz nach links (bis 420 px / 40vw), Datum,
  Glocke und Profil bleiben stehen. Am Handy steht das offene Feld als eigene Zeile unter Logo, Glocke und Profil
  (`:host(.is-open)` bricht die Kopfzeile um); geschlossen entfällt diese Zeile. Ein „Suche schließen“-× statt des
  eingebauten Leeren-Knopfs; Esc schließt erst die Liste, dann das Feld. Keine neuen Token.
- **Darstellung im Kontomenü (19.12.2026):** Hell · Dunkel · System direkt im Kontomenü unter dem Namen, für alle und
  auch in der Demo (vorher nur unter Einstellungen, also nur mit Konto). Drei gleich breite Knöpfe (`role=menuitemradio`,
  44 px) auf `--surface-sunken`, gewählt auf `--surface-card` mit Haarlinie; wirkt sofort und bleibt je Gerät gespeichert.
  Der Fokus startet beim Öffnen weiter beim ersten Link, die Pfeiltasten erreichen auch die Darstellung. Eine Liste
  (`THEME_OPTIONS`) für Kontomenü und Einstellungen. Keine neuen Token.
- **Kein Untermenü beim aktuellen Bereich (19.12.2026):** Das Untermenü der Seitenleiste erscheint nur bei den
  anderen Bereichen; im aktuellen stehen dieselben Unterseiten als Reiter auf der Seite (Reisen bei breiter Leiste
  eingerückt darunter). Das Symbol des aktuellen Bereichs hat dann einen normalen Tooltip.
- **Seitenleiste schmal am Laptop, Untermenü je Bereich (18.12.2026, `layout/app-shell-nav.scss`):** Bis 1599 px ist
  die Leiste schmal (80 px, nur Symbole, Namen für Screenreader) – am Laptop rund 200 px mehr Inhalt; ab 1600 px breit.
  Knopf unten in der Leiste „Seitenleiste ausklappen/einklappen“, Wahl je Gerät (`localStorage` `4io-seitenleiste`);
  761–1100 px immer schmal (Tablet, E4), am Handy unverändert die Tableiste. **Untermenü:** Finanzen, Haushalt,
  Organisation und Reisen zeigen beim Darüberfahren (150 ms verzögert, Brücke für den Mausweg) oder bei Tastaturfokus
  ihre Unterseiten rechts neben der Leiste – Karte `--surface-card`, Rand `--border-default`, Radius 16, Titel in der
  Bereichsfarbe, Einträge 36 px mit 16-px-Symbol, aktive Unterseite in `--*-soft`/`--*-accent`. Escape schließt und gibt
  den Fokus an den Bereich zurück (WCAG 1.4.13). Ein Klick (Bereich oder Unterseite) schließt es ebenfalls; am
  angeklickten Symbol öffnet es erst wieder, wenn die Maus es verlassen hat. Ein Klick auf das Symbol führt wie bisher zur Übersicht; die Reiter auf
  den Seiten bleiben. Quelle der Einträge: `features/<bereich>/shared/*-subpages.ts` (dieselben Listen wie die Reiter);
  Finanzen, Haushalt und Organisation wechseln jetzt den Reiter, wenn sich `?tab=` ändert (auch Zurück-Taste).
  Reisen zeigt bei schmaler Leiste die Reiterleiste `app-travel-subnav` auch am Rechner (`:host-context(.shell.is-wide)`
  blendet sie nur bei breiter Leiste aus, wo das Untermenü eingerückt steht).
  Die festgeheftete Leiste liegt auf Ebene 45 (über Kopfzeile 40, unter Dialogen 90). Kein Glas, kein Weichzeichner.
- **Punktraster entfernt (18.12.2026, Unslop):** Anmeldung (Tinten-Band links, Formularseite, mobile Fläche) und
  Startübersicht des neuen Kontos ohne `radial-gradient`-Punktraster; die Flächen bleiben (`--brand-primary`,
  `--surface-app`). Dazu im Anmelde-Band die doppelte Aussage „Privat, bis du etwas teilst.“ aus der Einleitung
  genommen – sie steht schon in der Schloss-Zeile darunter.
- **Radien nur noch 8 · 12 · 16 (18.12.2026, Unslop Schritt 4):** 46 Stellen über 16 px auf 16 gesetzt (Karten,
  Kopfkarten, Seitenleiste, Bottom-Sheets, Einstellungen, Profil, Admin, Rechtsseiten, Landing-Karten, Finanzen
  `--card-radius`/`--fin-panel-radius`, Editorial `--radius`). Die Kopfkarten behalten ihre engere 8-px-Ecke oben rechts
  (jetzt 16/8 statt 18–28/8). Verschachtelt: Landing-Rahmen 16 außen, Bild innen 8. **Bewusst behalten:** Handyrahmen
  auf der Landing (36/30/44, Geräteecken), Bordkarte (Ticket), `area-deck` (ungenutzt). Ältere Einträge unten mit
  Radius 18–28 gelten damit nicht mehr.
- **Flächen ohne Verlauf, Glas und Weichzeichner (18.12.2026, Unslop Schritt 3):** Finanzen dunkel: Budgetkarte
  `--fin-panel-bg: var(--finance-soft)` statt 135°-Verlauf, `--fin-panel-shadow` und `--card-shadow` `none` (Tiefe nur
  über Flächenstufe und Haarlinie). Einladungsseite auf `--surface-app` statt Blau→Grün-Verlauf. Kopfzeile deckend
  (`--canvas`, kein `backdrop-filter`), Dialog-Abdunklung ohne Blur. Verbleibende Verläufe sind funktional (Rasterlinien,
  Scroll-Ausblendung, Fortschrittsringe, Ticket-Linien); die dezenten Punktraster auf Anmeldung und Startübersicht sind
  noch offen (eigene Entscheidung).
- **Labels ohne Großbuchstaben, keine Kursive (18.12.2026, Unslop Schritt 2):** 15 kleine Abschnitts-Labels
  (Planer-Navigation, Aufgaben-Gruppen, Einstellungen, Personen, Reisen-Übersicht/Planung/Budget/Ablauf/Flüge/
  Entdecken, Zeitauswahl, Globale Suche, Wochentage im Datumsstreifen) in Satzschreibung ohne Sperrung; drei Kursiv-
  Stellen entfernt (Verlauf „übersprungen“, Vorrats-Notizen jetzt `--text-secondary`, offene Flugzeit). **Bewusst
  behalten:** Großbuchstaben auf der Bordkarte (wie auf dem echten Ticket); `trip-bookings.scss` folgt, sobald die
  laufende Reisen-Arbeit committet ist. Geprüft und unverändert: der Punkt in `area-deck` (Seitenanzeige, kein Hover,
  Bauteil derzeit ungenutzt) und der Notizen-Puls (nur während des Speicherns, `docs/MOTION_GUIDELINES.md`).
- **Texte nach Humanizer (18.12.2026, `docs/audits/HUMANIZER_UNSLOP_NOTIZEN_2026-12-18.md` › 1a–1e):** Gedankenstriche
  als Allzweck-Verbinder an den sichtbarsten Stellen aufgelöst (Organisation-Untertitel „Termine, Aufgaben und Notizen,
  privat für dich“, Onboarding, Login, Haushalt-Start, Einkauf, Reisen-Planung und -Entdecken, Ortssuche);
  Leerzustände ohne Bewertungs-Nachsatz („Keine offenen Aufgaben“, „Die Inbox ist leer“); ein Privatsphäre-Satz
  überall: „Privat, bis du etwas teilst.“; Landing ohne doppeltes „ohne Konto“, „Mehr ausprobieren“ statt „Das war
  ein Ausschnitt.“; „Dieser Monat“ statt „Monat im Blick“, „Dein Haushalt“ statt „Dein Zuhause im Blick“.
  Produktbeschreibung (`BRAND.description`, `index.html`, Startseiten-Route aus der Konfiguration): „… Was
  zusammengehört, verknüpfst du. Was du teilst, entscheidest du.“ Bereichsbeschreibungen der Registry an die Bereiche
  angepasst (Haushalt „Aufgaben, Einkauf, Vorräte und Gegenstände“, Organisation „Termine, Aufgaben und Notizen“);
  das Onboarding liest sie jetzt von dort. Offen: drei Reisen-Texte in `travel.ts`/`travel.html` (Datei war gerade in
  Arbeit einer anderen Sitzung).
- **Texte ohne KI-Floskeln (18.12.2026, `docs/audits/UNSLOP_AUDIT_2026-12-18.md` › Text):** Startseiten-Titel = Tag
  (`Intl.DateTimeFormat`, „Freitag, 18. Dezember“) statt Begrüßung mit Ausrufezeichen; die App-Shell blendet ihr Datum
  auf der Startseite aus (`dashboardHeader`), damit es nicht doppelt steht. Ersetzt: „Schön, dass du wieder da bist.“ →
  „Mit deinem Lumiknot-Konto“, „Alles bereit, …“ → „Dein Konto ist eingerichtet“, „gute Reise!“, „Danke!“, „alles im
  Griff“, fünfmal „auf einen Blick“; Rubriken „Fortschritt“, „Passt in deine freie Zeit“, „Vorschlag“; Landing-H1
  „Du organisierst etwas einmal. Lumiknot verbindet, was dazugehört.“; Beispielnamen Max und Lena statt Alex und Ben.
  Landing-Screenshots (`public/images/landing`, 1440 × 900 in 1×/2×, Handy 390 × 844 in 2×, hell, Demo-Uhr 22.10.2026
  08:30) neu aufgenommen; Ausschnitte für Finanzen und Haushalt am Rechner auf volle Inhaltsbreite (1090), am Handy
  für Haushalt und Reisen neu gesetzt, Bildbeschreibungen an den heutigen Inhalt angepasst.
- **Brand Governance (28.11.2026, `docs/BRAND_GOVERNANCE.md`):** jedes Marken- und Designthema hat genau ein
  verbindliches Dokument; Freigabestufen A–D, Anti-Generic-Regeln, Architekturgrenzen. Bild- und Iconsprache neu in
  `docs/BRAND_GUIDELINES.md`; veraltete Abschnitte hier (alte Bereichsfarben, Material-Symbols-Regel, 15–20 % 3D)
  durch Verweise ersetzt; `frontend/DESIGN_SYSTEM.md` als historisch gekennzeichnet. `npm run check:docs` (CI) prüft
  die Dokumentverweise. Keine sichtbare Änderung.
- **Dynamische Logo-Komponente (28.11.2026, `docs/LOGO_USAGE.md` › 6, `docs/SECTION_IDENTITY.md`,
  `docs/MOTION_GUIDELINES.md`):** `<app-brand>` kann zusätzlich `layout` (horizontal · vertikal · Zeichen · Wortmarke),
  `claim`, `tone` (farbig · einfarbig mit Lücken), `surface` (auto · hell · dunkel), `motion` (statisch · einmal
  zeichnen) und `size` (unter 24 px Kleinvariante). Einfarbig-Lücken aus derselben Geometrie wie die Logo-Dateien
  (`ORBIT_MONO_GAP`, `orbitElementsAbove` in `orbit.ts`). Anmeldung: dauerhaftes „Atmen“ des Logos beim Abschluss durch
  einmaliges Zeichnen ersetzt; weißes Logo im dunklen Band über `surface="dark"` statt eigener Regel.
- **Design-Token-Grundlage (28.11.2026, `docs/DESIGN_TOKENS.md`):** vier Ebenen – Primitive `--lk-*`
  (`shared/styles/tokens.css`, einzige Stelle mit Farbwerten), Semantik (`styles.css`/`theme-dark.css` zeigen darauf),
  Komponenten-Tokens (Knopf, Feld, Karte, Chip, Dialog, Navigation) und Bereichs-Themes `--area-*` an `[data-area]`
  (App-Shell setzt es). Neu: Deaktiviert-, Fokus-, Zustands-, Ebenen-, z-Index-, Bewegungs- und Breakpoint-Tokens
  (`_breakpoints.scss`). Helle Neutrale von grünlichem Sage auf warmes Papier aus Ivory und Schiefer aus Graphite
  (gleiche Helligkeit, Kontraste neu berechnet; feste Altwerte in 22 Komponenten mitgezogen); Fokus und Links im
  Dunkelmodus neutral statt grün. Tabellarische Ziffern wieder wirksam (Inter/Manrope verbreitern keine Satzzeichen).
  Größenbudget des Startdownloads 500 → 512 kB (Tokens +8,6 kB unkomprimiert, ≈ +1,5 kB gzip).
- **Zentrale Brand-Konfiguration (28.11.2026, `docs/BRAND_CONFIGURATION.md`):** Bereichs-Registry `BRAND.areas`
  (ID, Name, Marke, Beschreibung, Route, Symbol, Theme-Präfix, Logo-Kontext); Seitenleiste, Handy-Navigation,
  Fußzeile, Landing, Anmeldung und Onboarding lesen Namen, Symbole und Routen daraus. `check:brand` prüft Manifest,
  `index.html`, `styles.css` und `backend/config/brand.py` dagegen. Sichtbar unverändert.
- **Finanzen › Transaktionen, Suchfeld (28.11.2026):** darf schmaler werden als die Grundbreite seines Eingabefelds
  (`min-width: 0`, Eingabefeld `width: 0`); vorher ragte es unter Linux-Chromium bei 320 px 3 px über den Rand.
  Aussehen sonst unverändert.
- **Logo-System vervollständigt (28.11.2026, `docs/LOGO_USAGE.md`):** neue Variante „Nur Wortmarke“
  (`public/brand/lumiknot-wordmark(-light).svg`, Manrope 700, −0,032 em); Lockups setzen Textfarbe und Schrift als
  Attribute statt als `text{…}`-Regel und die einfarbigen Zeichen haben eigene Masken-IDs, damit eingebettete SVGs
  sich nicht gegenseitig umfärben. Größenprüfung 16–512 px (`docs/brand/lumiknot-logo-qa.png`), Mindestgrößen,
  Schutzraum, Export- und Farbangaben dokumentiert. Zeichen, Farben und App unverändert.
- **Marken-Audit, kleine Angleichungen (28.11.2026, `docs/audits/LUMIKNOT_MARKEN_AUDIT_2026-11-28.md`):** alle
  Startseiten-Links am Logo heißen für Bildschirmleser einheitlich „Lumiknot – Startseite“ (`BRAND.a11y.homeLink`
  statt drei Schreibweisen); die Demo-Finanzkategorien nutzen dieselben Farben wie echte Konten
  (`backend/finanzen/category_colors.py`: Wohnen Karamell, Lebensmittel Beere, Mobilität Indigo, Freizeit Gelb,
  Gesundheit Aqua-Grün). Sonst keine sichtbare Änderung.
- **Name Lumiknot statt Veyora (28.11.2026):** derselbe Tag, nur der Name wechselt (Markenlage, `docs/BRAND_GUIDELINES.md`
  › Namensprüfung). Name überall aus `core/brand/brand.config.ts`; Lockups messen die Textbreite jetzt selbst
  (`scripts/brand-assets.mts`), damit ein längerer Name nicht abgeschnitten wird; Logo-Dateien unter
  `public/brand/lumiknot-*`, Icon-Version `?v=4`, Teilen-Bild und Landing-Screenshots neu. Zeichen, Farben, Schrift
  und Layout unverändert.
- **Lumiknot-Logo, Farben und Schrift (28.11.2026, Phase 2):** Orbit-Zeichen nach der Vorlage
  `docs/brand/lumiknot-orbit-reference.webp` als Konstruktion (`shared/ui/brand/orbit.ts`: vier gleiche Elemente aus
  Zuleitung, 135°-Bogen r = 108 und Diagonale, Strich 68, je um 90° gedreht; Reisen liegt zuletzt oben). `<app-brand>`
  zeichnet es inline mit `--logo-*`, Name in Manrope 700; `context` (`global` · `finance` · `household` ·
  `organization` · `travel`, in der App-Shell aus der URL) lässt die drei anderen Elemente auf 42 % Deckkraft gehen
  (240 ms, ohne Übergang bei reduzierter Bewegung, keine Dauerbewegung); `wordmark=false` = nur Zeichen mit
  `aria-label`. Alle Dateien aus `npm run brand:assets` (`scripts/brand-assets.mts`): `public/brand/` (Zeichen farbig,
  einfarbig hell/dunkel mit 18er-Lücken an den Überlagerungen, Lockups horizontal/hell/mit Claim/vertikal mit
  eingebetteter Manrope), `favicon.svg/.ico` (kräftige Kleinvariante, Strich 84), `apple-touch-icon.png`,
  `icon-192/512.png`, `icon-maskable-512.png` (Zeichen in 60 % auf Ivory), `og-image.png`. Manifest: Theme Midnight,
  Hintergrund Ivory, Maskable-Icon; `id`/`start_url` unverändert. Farben und Schrift siehe Tokens oben; feste
  Altwerte in Komponenten (Bereichsfarben, Deep Forest `#172523` → Midnight, Porcelain → Ivory) ersetzt; Farbpunkte
  in Login und „Dein Start“ nutzen `--logo-*`. Landing-Screenshots (`public/images/landing`) neu aus der Demo
  (22.10.2026 08:30, 1440 × 900 und @2x, Handy 390 × 844 @2x), Ausschnitte und Alternativtexte angepasst. Regeln:
  `docs/LOGO_USAGE.md`, `docs/BRAND_GUIDELINES.md`.
- **Rebranding zu Lumiknot, Phase 1 (28.11.2026):** sichtbarer Produktname überall „Lumiknot“ (Seitentitel, Manifest
  `name`/`short_name`, Open-Graph-Angaben, `<app-brand>`-Schriftzug, Fließtexte, E-Mails, Export, Berichte). Name,
  Leitsatz, Claim „Life, connected.“, Beschreibung und Bereichsnamen stehen typisiert in `core/brand/brand.config.ts`;
  Seitentitel über `brandTitle('Seite')`. Farben bleiben bewusst Tokens (keine zweite Farbquelle). Teilen-Bild
  `public/og-image.png` mit neuem Namen neu erzeugt, Gestaltung unverändert. Zeichen, Farben, Schrift, Bereichsnamen
  und Landing-Screenshots (`public/images/landing`) unverändert; sie folgen mit dem Orbit-Logo bzw. in Phase 2.
  `npm run check:brand` (auch in CI) verhindert den alten Namen im Frontend. Regeln: `docs/BRAND_GUIDELINES.md`.
- **Hausschrift Instrument Sans (11.10.2026):** ersetzt Helvetica überall (App, Login, Landingpage; auch `select` und
  `textarea`). Eine variable WOFF2-Datei (Gewicht 400–700, Breite 75–100 %, 89 KB) aus dem offiziellen Projekt
  `github.com/Instrument/instrument-sans`, selbst gehostet unter `public/fonts/instrument-sans/` mit `OFL.txt` — kein
  Google-Fonts-Server. `@font-face` in `styles.css`, `font-display: swap`, Preload in `index.html`; Ersatz Helvetica/
  Arial. Alle Gewichte (400/500/600/700) bleiben exakt. Laufweite der Landing-Überschriften gelockert (H1 −0,025 em,
  H2 −0,02 em), weil Instrument Sans enger läuft. Produkt-Screenshots der Landingpage neu aufgenommen (neue Schrift).

- **Startseite, zweite Runde (11.10.2026):** Einstieg ohne Vier-Punkte-Liste, großer lesbarer Ausschnitt des Dashboards
  (nur Inhaltsbereich, ohne rote Überfällig-Zeile — beim Aufnehmen ausgeblendet, sonst echte Oberfläche). Verbindungen
  als Höhepunkt über die volle Breite und zum Ausprobieren: „Verknüpfen“ zwischen Sparziel und Gerät, danach zeigen beide
  „Verknüpft mit“ (vorher „noch nichts“, gleiche Höhe), „Verbindung entfernen“ setzt zurück; Fokus bleibt am Ort,
  Ansage per `aria-live`. Berlin-Beispiel über die volle Breite (Kopf zweispaltig, Rahmen mit „Verknüpft mit“ |
  Vorschlag). Bereichs-Ausschnitte 1100 × 800, ohne abgeschnittene Beschriftungen. Zweispaltig bis 860 px (vorher
  1024): bei 1024 px ≈ 6.200 statt 8.100 px Seitenhöhe.
- **Öffentliche Startseite `/` (11.10.2026, Neugestaltung):** dieselbe Marke wie die App (Tokens, Helvetica, Buttons
  Primär `--brand-primary` / Sekundär umrandet, 48 px), editorialer: H1 bis 74 px (−0,035 em), H2 bis 48 px, Lead
  17–21 px in `--text-secondary`, Inhalt max. 1240 px, Lesetext ≤ 34 em. Rhythmus: helle Flächen wechseln
  (Weiß / `--surface-app`), genau ein dunkler Moment (Privatsphäre, Navy `#16223a`). Keine Verläufe, kein Glas,
  keine Eyebrows, keine Kartenwand, keine KI-Optik. Bilder ausschließlich echte Demo-Screenshots
  (`public/images/landing`, WebP 1×/2×, gesamt ≈ 0,7 MB, nur das erste Bild mit `fetchpriority=high`, Rest lazy);
  am Handy zeigt der Einstieg den Handy-Screenshot. Verbindungs-Beispiele sind Nachbauten echter Bausteine
  (Objektzeile, „Verknüpft mit“, Vorschlagsblock) und als Darstellung beschriftet. Bewegung: Abschnitte blenden beim
  Scrollen ein (350 ms, 12 px), die Verbindungslinie zeichnet sich und der Status wechselt einmal „Nicht verbunden“ →
  „Verknüpft“; ohne JavaScript oder mit reduzierter Bewegung ist alles sofort sichtbar. Bereiche als echte Reiter
  (Pfeiltasten, Pos1/Ende), das Bild folgt.

- **Landingpage V4 (24.10.2026, aktueller Stand, nach Agentur-Brief):** Schrift bleibt Schibsted Grotesk
  (Nutzerentscheid gegen Manrope). Farben aus dem Brief: Sekundärtext `#52615B` (6,1:1 Porcelain), Haushalt
  `#AB445F` als Fläche und Text (≥ 4,75:1 auf allen Flächen, ersetzt `#B75369`/`#9E4559`), App-weit. Hero: „Vier
  Bereiche für deinen Alltag – und was zusammengehört, ist verbunden.“, „Demo ohne Anmeldung testen“ (Tinte) +
  „So funktioniert’s“ (zur Probe), „Mit Beispieldaten · Ohne Registrierung“, Produktbild näher am Text; H1 bis 60 px,
  Handy 32 px. Problem-Abschnitt „Vier Apps wissen nichts voneinander. Dein Alltag schon.“ mit zwei
  Vorher-/Mit-4inOne-Karten (Reise, Waschmaschine) und Link zur Probe. Probe in vier Schritten mit Schrittanzeige
  (`aria-current="step"`): Anlegen → Vorschläge → Entscheiden (je Vorschlag Verknüpfen · Später · Ablehnen,
  Zustand als Wort; abgelehnt durchgestrichen mit „Rückgängig“, später gestrichelt) → Ergebnis je Bereich („keine
  neuen Einträge, niemand bekommt Zugriff“); Fokus bleibt nach jeder Entscheidung in der Zeile. Ehrlich: nur echte
  Vorschlagsarten (Aufgabe, Termin, Sparziel), keine Packlisten-Automatik, als Vorschau gekennzeichnet. Bereichs-
  Panels: Problem (Zitat), Funktionen, größerer lesbarer Screenshot, „Dein Nutzen“. Datenschutz: drei belegte Fakten +
  Beispiel „Wer sieht was“ (Finanzen nur du/nicht teilbar, Haushalt du und Alex, Reise du und Ben, Verknüpfung ändert
  keine Rechte). Fragen um „Wie funktionieren Verknüpfungen?“, „Welche Funktionen gibt es schon?“ (inkl. was noch
  fehlt) und „Was kostet 4inOne?“ („steht noch nicht fest“). Abschluss „Probier aus, wie deine Alltagsbereiche
  zusammenarbeiten.“ mit „Demo ausprobieren“. Fuß: „So funktioniert’s“ ergänzt, kein „Kontakt“ (Seite existiert
  nicht). Probe-Styles in `landing-play.scss` (Budget). Labor-Messung (Produktions-Build, CSP): Handy gedrosselt
  LCP 1,8 s · CLS 0 · INP ≈ 88 ms; Rechner 1,4 s · 0 · 64 ms.
- **Offene Punkte V4 (25.10.2026):** H1 am Handy fließend `clamp(1.6875rem, 0.2rem + 7.4vw, 2rem)` — 27 px bei 320,
  32 px ab 390; überall 4 Zeilen, Demo-Knopf im ersten Bild. Probe: statt zweier Live-Regionen (Zähler, Ergebnis)
  eine feste unsichtbare Statuszeile (`role="status"`, `.sr-only`) mit einem Satz je Entscheidung („„Reisekasse
  Berlin“ verknüpft. Verknüpft mit 1 Eintrag.“, „Beispiel zurückgesetzt.“). Barrierefreiheitsbaum geprüft (Playwright
  `ariaSnapshot`): Sprunglink, benannte Abschnitte in Leserichtung, H1→H2→H3 ohne Sprung, benannte Navigationen im
  Fuß; ein Test mit echtem Screenreader (VoiceOver/NVDA) steht noch aus. Rechtsseiten: Hinweis „Platzhaltertext —
  noch nicht rechtsverbindlich …“ ohne interne Dateinamen. Öffentliche Seiten vorgerendert (`app.routes.server.ts`),
  Hydration ohne Event-Replay wegen strenger CSP; Webserver-Regeln in `deploy/nginx/`.
- **Hover auf der Landingpage (25.10.2026):** Hover nur als Zugabe am Rechner (`@media (hover: hover) and (pointer:
  fine)`), gleiches Feedback bei `:focus-visible`, nur Bewegung/Transparenz, 180–320 ms, bei „Bewegung reduzieren“ ohne
  Weg. (1) Probe: Überfahren/Fokus von „Verknüpfen“ zeigt die Verbindung als **gestrichelte, neutrale Vorschau**
  (`app-animated-beam [preview]`, `--beam-preview`), erst nach dem Klick farbig mit Impuls; auf Touch keine Vorschau.
  (2) Hauptwege in die Demo („Demo ohne Anmeldung testen“, „Demo ausprobieren“) mit Pfeil (`.btn--go`), der 4 px
  vorrückt; Textlinks mit Pfeil ebenso. (3) Bereichs-Tabs: weiße Fläche gleitet zum gewählten Tab (`.tabs__glider`,
  ab 641 px; vorgerendert trägt der Tab die Fläche selbst), beim Überfahren nimmt das Symbol die Bereichsfarbe an.
  Bewusst nicht: Hover auf nicht klickbaren Karten, Kippen, Glühen, Magnet-Knöpfe, Inhalte nur beim Hover.
- **Einblenden beim Scrollen (25.10.2026):** nur je Abschnitt die H2 (`#problem-title` … `#closer-title`) und das
  Bild/Beispiel (`.compare`, `.panel__shot`, `.share`), 12 px + Transparenz. Reines CSS mit `animation-timeline:
  view()` (`landing-end.scss`), an die Scroll-Position gebunden statt zeitgesteuert: kein JavaScript, nichts wartet.
  Überschrift voll sichtbar, sobald sie ganz im Bild ist (`entry 0%–100%`), Bild etwas später (`entry 8%–38%`, ≈ 250 px).
  Von oben zurück, nach Ankersprung und am Seitenende sofort voll da. Ohne Browser-Unterstützung (`@supports`) oder bei
  „Bewegung reduzieren“ keine Animation. Hero, Fließtext, Knöpfe und die Probe blenden nicht ein. Hinweis zum Messen:
  `html` scrollt weich — Tests scrollen mit `behavior: 'instant'`.
- **Audit-Runde (25.10.2026, /ui-taste):** Jede Kernaussage einmal — „was zusammengehört“ nur in der H1 (Hero-Zeile
  darunter jetzt konkret: „… Und die Reisekasse weiß, zu welcher Reise sie gehört.“), Abschluss eigene Aussage „Fang mit
  einem Bereich an und nimm später dazu, was du brauchst.“, „ändert keine Rechte“ nur noch im Freigabe-Beispiel.
  Bereichs-Panels ohne Versprechen-Zeile (Problem → drei Funktionen → Nutzen → Link). Screenshot-Ausschnitt je Bereich
  aus Daten (`shot.desk` [x, y, Breite] 3:2, `shot.phone` [x, y, Breite, Höhe]): am Handy ein Element in fast
  Originalgröße (Budgetstatus, Fristen, Termine heute, nächste Reise), Ränder nie durch Text. Probe im Startzustand mit
  einer Hauptaktion („Reise anlegen“), Demo als leiser Textlink, „Zurücksetzen“ erst nach der ersten Aktion; am Handy
  Beispiel-Knöpfe ohne Symbol (alle drei in einer Zeile ab 360 px). Hero-Zeile mit `text-wrap: pretty`.
  Zweite Runde: verknüpfte Zeile zeigt den Zustand einmal als Wort („✓ Verknüpft“), der Knopf sagt, was er tut
  („Lösen“, Name „Verbindung lösen: …“); Aktionen am Handy in jedem Zustand linksbündig unter dem Text;
  „Zurücksetzen“ textbündig (`margin-inline: -14px` gegen den Innenabstand der Klickfläche).
- **Landing-Audit umgesetzt (24.10.2026):** Warum jetzt im Hero („Budget, Termine, Einkauf und
  Reisen liegen meist in vier Apps …“), der Absatz danach kurz als Brücke zur Probe („Die Reisekasse zur Reise …
  Verknüpft wird nur, was du bestätigst.“, max. 34 px, unten Abstand zum dunklen Band). Verknüpfungs-Probe: vor dem
  Anlegen eine Vorschau der drei Vorschläge (nur Bereich und Titel, gedämpft, ohne Knöpfe); der Kasten darunter passt
  zum Zustand („Lieber gleich die ganze App sehen? → Demo ansehen“, erst nach dem ersten Verknüpfen „Das war ein
  Ausschnitt … In der Demo weitermachen“); Auswahl-Pillen am Handy wischbar; Knöpfe „Verknüpfen“/„Nicht relevant“
  44 px. Handy-Bild im Hero links über der Seitenleiste, damit „Für dich“ sichtbar bleibt; am Handy lädt das
  Rechner-Bild nicht mehr (`<picture>`). Bereichs-Screenshots als lesbarer Ausschnitt (3:2, ohne Seitenleiste,
  1,7-fach). Neuer E2E-Test `e2e/landing-journey.spec.ts` (Erstbesuch Handy/Rechner, nur Tastatur, tote Links,
  WCAG 2.2, Skript-Einschleusung über die Adresse, keine fremden Server). Produktions-Build ohne Inline-Skript
  (`inlineCritical: false`), geprüft unter strenger CSP.
- **Von der Idee zur Demo (22.10.2026, Nutzerwunsch):** Leitsatz „nicht schöner, sondern besser
  zur Demo führen“. Hauptaktion überall die Demo: Hero dunkel „Ohne Anmeldung ausprobieren“, Rand „Konto erstellen“,
  darunter „Die Demo startet sofort mit Beispieldaten. Kein Konto, nichts wird gespeichert.“; Kopf der Startseite und
  der Unterseiten „Demo ansehen“ statt „Konto erstellen“ (Anmelden bleibt). Absatz nach dem Hero sagt zuerst das
  Warum: „Budget, Termine, Einkauf und Reisen liegen meist in vier Apps, die nichts voneinander wissen.“ und dann die
  Antwort. Nach der Verknüpfungs-Probe ein nächster Schritt „Das war ein Ausschnitt … In der Demo weitermachen“
  (heller Knopf auf Deep Forest, Rahmen 20 px). Symbol-Links in `index.html` mit `?v=2`, damit Browser gespeicherte
  alte Symbole (Angular-Standard) neu laden.
- **Fuß und Rechtsseiten neu (22.10.2026, Nutzerwunsch):** `layout/tile-footer` ist jetzt ein
  klassischer Fuß auf Porcelain mit feiner Linie oben: links Marke (`app-brand`, 22 px) mit Leitsatz (voll: plus ein
  Satz), rechts Link-Spalten, unten eine ©-Leiste („Läuft im Browser …“). `full` (Startseite): Bereiche (Bereichsfarbe
  nur als 8-px-Punkt, Links in die Demo), Produkt (Demo ansehen, Anmelden, Konto erstellen), Rechtliches. `compact`
  (Rechtsseiten, 404): Marke + Rechtliches in einer Reihe, aktuelle Seite unterstrichen und `aria-current`. Entfallen:
  großer Schriftzug, Kacheln, Einladung. Farben über `--tf-ink/-muted/-line/-ground/-hover` und `--tf-finance …`
  (von der Seite geerbt; der Host setzt keine eigenen Werte). Rechtsseiten (`layout/legal-page`, alle vier):
  links „Rechtliche Seiten“ (Navigation zwischen den vier Seiten, aktuelle Seite als weiße Karte), rechts der Text
  auf einem weißen Blatt (Radius 28, Rand `--line`, Innenabstand bis 64 px), H1 650 bis 56 px, H2 650, Lesespalte
  68 ch, Links Evergreen, Platzhalter-Hinweis in Ocker-Tönung (Radius 20, ohne Emoji); ≤ 900 px Navigation als
  wischbare Pillen über dem Blatt (aktuelle Seite in Forest). Kopf der Unterseiten mit feiner Linie wie die Startseite.
  axe (2.2 AA + Best Practice) ohne Befund auf /, den vier Rechtsseiten und 404, 1440 und 390 px.
  Testversion (11.11.2026): `LegalPage` hat den Eingang `demo` (Standard `DEMO_ONLY`); im Pages-Build zeigen die vier
  Seiten Demo-Texte (`@if (demo)`), der Hinweis wird zu `.legal-warning--demo` („Gilt für die Testversion“, Sage
  `--ground-2`, Info-Kreis in `--ink-soft`). Kontakt-Links aus `layout/legal-page/demo-contact.ts`. Platzhalter der
  App-Fassung unverändert (dort „§ 18 Abs. 2 MStV“ statt veraltet „§ 55 RStV“, „Kompass“ → „4inOne“).
- **Verknüpfen-Suche ohne Springen (14.11.2026):** `app-connections` zeigt die Liste zum `loadedQuery()` (nicht zum
  gerade getippten `query()`), `searching()` dimmt sie (`.wizard__choices.is-searching`, `aria-busy`), veraltete
  Antworten verwirft ein Zähler (`candidateToken`), das Suchfeld bleibt stehen, solange Suchergebnisse angezeigt werden.
- **Neue Verknüpfungs-Paare (14.11.2026):** Gerät bietet beim Verknüpfen Sparziel · Haushaltsaufgabe · Aufgabe,
  Reise zusätzlich Vertrag; Vorschlagskarten für Sparziel ↔ Aufgabe und Reise ↔ Haushaltsaufgabe nutzen das bestehende
  Layout („Das könnte zusammengehören“). Keine neue Optik.
- **Demo-Verknüpfungen aus echten Daten (14.11.2026):** `DemoConnectionsApi` liest die Demo-Bereiche über den
  Injector, alle 9 Paare (`DEMO_PAIRS`), Regel `connection-relevance.ts`. `DEMO_PROVIDERS` in `demo.routes.ts` (auch für
  Tests). `app-connections` nimmt in der Demo auch Text-Kennungen an. Keine optische Änderung.
- **Verknüpfen nach Sinn (13.11.2026):** `connections/relevance.py` (`fits()` je Arten-Paar: gleiches Stichwort,
  Reisebezug, Datum in/kurz vor der Reise, Haushaltsaufgaben, die zuhause weiterlaufen); `candidates_for` liefert
  `fits` und sortiert Passendes zuerst. `app-connections`: `shownCandidates()`/`hiddenCandidates()`. Demo-Bestand mit
  allen vier Demo-Sparzielen, `demoFits()`. Organisation `calendarHint()` nur noch bei gesperrter Auswahl; `.ev--label .ev__text` und `.week__ev--start > b` mit `pointer-events: none`.
- **Stornofrist sichtbar (13.11.2026):** Reise-Dialog `form-step` 4 „Unterkunft“, Datumsfeld mit `[max]` = erster
  Reisetag und `cancellationError()`; `TripOverview` Ausgabe `editTrip`; abgeleiteter Eintrag `trip-cancel:<id>`
  (Art `TRIP_CALENDAR`). `PlaceInput` in `travel.ts` nicht mehr importiert (vorerst).
- **Reise im Kalender erkennbar (13.11.2026):** `DerivedCalendarItem.location/context`; `derivedLabel()` in
  `organization.ts`; `isTrip()` + `.ev__icon` (Monat/Woche), Woche `.week__ev--start` mit `--span` und `z-index: 2`.
- **Tagesablauf im Kalender (13.11.2026):** `AutoKind` `TRIP_ITINERARY` (Backend `connections/auto_links.py`,
  `DerivedItem` mit `starts_at/ends_at`, `all_day: false`); Frontend `derivedEvent()` baut daraus Termine mit Uhrzeit,
  `DERIVED_LABEL` „Aus Reisen › Ablauf“, `.is-trip` auch für diese Art. `app-auto-links` neu mit Eingang `defaultOn`
  (nur bei neuer Quelle). `app-modal-form` Ausgaben ohne eigenes `submitLabel`.
- **Organisation › mehrtägige Termine (13.11.2026):** `spanPart(e, day)` (`organization-logic.ts`) liefert Anfang/Mitte/
  Ende; `.ev--span/--start/--mid/--end` (Monat, Rand-Überstand −7 px), `.ev--label` mit `--span` (Tage bis Sonntag/Ende),
  `.ev--quiet` für Fortsetzungen, `.week__ev--span…` (Woche), `.cell__bar` (Monat ≤ 760 px), `.is-trip` setzt `--cat`
  auf `--travel-accent`. Korrigiert: `onDay` zählt bei ganztägigen Terminen den letzten Tag mit (Ende = Mitternacht des
  letzten Tags, wie Backend `organisation/services.py`) – vorher fehlte er im Kalender. `eventsOn` sortiert bei gleichem
  Beginn den längeren Termin zuerst.
- **Reisen › Ablauf und Stornofrist (12.11.2026):** neuer Reiter `ablauf` (`trip-itinerary.ts/.html/.scss`, Logik
  `itinerary()`, `eventTime()`, `eventIcon()`, `cancellationInfo()` in `travel-logic.ts`). Raster Tag | Einträge
  (`minmax(130px,170px) 1fr`), Eintrag `7.5rem 36px 1fr auto`; ≤ 640 px Datum über den Einträgen, Uhrzeit über dem
  Titel. Dialog „Programmpunkt“ mit Art-Chips (`.category-chip`, `--c: var(--travel-accent)`). Fünf Reiter passen am
  Handy (375 px) ohne Scrollen. Bordkarte: Marken-Typ `tab: null` = reine Info (Span statt Knopf), `track c.text`.
- **„Soft Editorial“ – neue Farbidentität für App und Website (22.10.2026, Nutzerwahl):** Neutral
  Porcelain `#F7F7F4`, Weiß, Sage `#ECEFEA`, Deep Forest `#172523` (Text, Knöpfe, dunkle Bänder), Linien `#DDE1DA`,
  Sekundärtext `#4F5D59`, Feldrand `#879189`; Akzent Evergreen `#17694F` (Links/Fortschritt, nicht Knöpfe). Bereichs-
  farben gedeckt (Finanzen `#17694F`, Haushalt `#B75369`, Organisation `#9A641E`, Reisen `#3D6B9A`) mit dunklerer
  Textvariante für Haushalt (`#9E4559`) und Organisation (`#85561A`), weil die Vorgaben als kleine Schrift auf
  Porcelain/Sage unter 4,5:1 lagen; Organisation trägt jetzt weißes Symbol (5,0:1). Logo behält seine Farben.
  Schrift bleibt Schibsted Grotesk (Nutzerentscheid gegen Manrope/Newsreader); Website-Überschriften 650 statt 700.
  Umgesetzt über die Tokens (`styles.css`, `shared/styles/_editorial.scss`) und eine Zuordnung aller festen Werte
  (App-Rahmen, Login, Onboarding, Dashboard, Fuß, Beam-Farben). Landing-Farbverteilung: Kopf/Hero Porcelain ·
  Bereiche weißes Band (Panel in Porcelain) · Verknüpfungs-Probe auf Deep Forest (weiße Quellkarte, Texte `#FFF` /
  `#C3CEC9` 9,8:1, Bereichswort in Tönung, Knöpfe weiß bzw. weiß umrandet, Fokus weiß) · Privatsphäre Sage · Fragen
  Weiß · Abschluss Deep Forest · Fuß Porcelain mit weißen Bereichs-Karten (Radius 24, Farbpunkt statt Pastellfläche).
  Website-Radius-Token 20. Produkt-Screenshots neu aufgenommen. Nicht übernommen: „So funktioniert's“ (entfernt) und
  eine Packlisten-Automatik (gibt es nicht). Prüfung: axe 2.2 AA ohne Verstöße auf /, /login, /registrieren,
  /impressum, /demo, /demo/finanzen, /demo/haushalt (1440/390); auf /demo/organisation und /demo/reisen bestehender
  Verstoß 2.5.3 (Label in Name) bei Kalenderzellen/Reisezeilen — als eigene Aufgabe angelegt.
- **Ein Abschluss, Reise als Ablauf, WCAG-2.2-Prüfung (22.10.2026):** Der Kachel-Fuß (`shared/
  tile-footer`, Variante `full`) hat keine eigene Einladung mehr („Fang mit einem Bereich an“ doppelte das Tinten-Band);
  ihr Gedanke steht jetzt im Abschluss-Band („… Danach fängst du mit einem Bereich an und verknüpfst später, was
  zusammengehört.“). Die vier Bereichs-Kacheln stehen in einer Reihe (≤ 900 px 2 × 2). Verknüpfungs-Probe, Beispiel
  „Eine Reise“: zuerst „Neue Reise“ mit Ziel und Zeitraum und dem Knopf „Reise anlegen“, rechts ein gestrichelter
  Hinweis; nach dem Anlegen erscheinen die Vorschläge (nur Verschiebung, keine Deckkraft), der Fokus springt auf
  „Vorschläge“; „Zurücksetzen“ beginnt wieder beim Anlegen. Nur echte Vorschlagsarten (Aufgabe, Termin, Sparziel),
  keine erfundene Packlisten-Automatik. Prüfung WCAG 2.2 AA (axe mit 2.2-Regeln auf /, /impressum, /datenschutz bei
  1440 und 390 px; Tastatur-Durchgang): keine Verstöße; alle Fokus-Stopps mit sichtbarem Rahmen; fokussierbare
  Elemente der Startseite mit `scroll-margin-top: 96px`, damit der Fokus nie unter dem festen Kopf liegt (2.4.11).
- **Landingpage: Verknüpfen zum Ausprobieren (22.10.2026):** Nach externer Kritik („noch wenig echte
  Produktinteraktion“, „Mehrwert nur teilweise sofort erkennbar“) ersetzt eine Verknüpfungs-Probe die statische
  Beispielkette und rückt direkt hinter den Aussage-Absatz (vor die Bereiche; Navigation „Ausprobieren“). Drei
  Beispiele (Reise · Gerät · Vertrag, `aria-pressed`-Auswahl); je Ausgangseintrag Vorschläge mit Begründung in
  Alltagssprache nach den echten Engine-Regeln (Reise ↔ Aufgabe/Termin/Sparziel, Gerät ↔ Sparziel, Vertrag ↔
  Aufgabe) und je ein „Bewusst nicht vorgeschlagen“ mit Grund („Die Zeit allein reicht nie“, „Nur der Anbieter ist
  gleich“). „Verknüpfen“ zieht eine Lichtlinie (`app-animated-beam`, 2 Impulse) zum Ziel, füllt dessen Farbfeld,
  der Zähler „Verknüpft mit N Einträgen“ ist `aria-live`; „Nicht relevant“ nimmt den Vorschlag weg; „Zurücksetzen“.
  Knopfname folgt dem sichtbaren Wort („Verknüpfen: …“ / „Verknüpft: …, Verbindung lösen“, kein doppeltes
  `aria-pressed`). Nur auf der Seite, nichts gespeichert, so beschriftet. Form bewusst anders als die Bereichs-Karte:
  eigenes Band `--ground-2` über die volle Breite, Quelle als Block mit 14-px-Ecken, Vorschläge als Liste mit Linien,
  „nicht vorgeschlagen“ gestrichelt. Überschrift Bereiche spezifischer: „Jeder Bereich hat seine eigenen Werkzeuge.“
- **Landingpage „Produkt im Mittelpunkt“ (22.10.2026, Nutzerwahl):** Neu aufgebaut nach dem Muster
  hochwertiger SaaS-Seiten (verglichen: Linear, Mercury, Things): das echte Produkt statt Deko. Hero zentriert: H1 „Dein
  ganzer Alltag auf einer Startseite.“, ein Satz, „Konto erstellen“ (Tinte) + „Ohne Anmeldung ausprobieren“ (Rand),
  Hinweis „Läuft im Browser …“. Darunter die Bühne: echtes Dashboard (Aufnahme der Demo, 1440 × 900, @2x) im
  Passepartout (8 px `--ground-2`, Radius 22, weicher Schatten) und das Handy (Tinten-Rahmen, Radius 36) davor; am
  Handy nur das Handy-Bild. Dann ein großer Aussage-Absatz (erster Satz Tinte, Rest `#6F6A5F`, 5,1:1), die vier Bereiche
  als Umschalter (WAI-ARIA-Tabs mit Pfeiltasten; Reiter-Pillen mit Farbfeld, Panel mit drei Fähigkeiten als Liste mit
  Linien und echtem Screenshot; am Handy lesbarer Ausschnitt hinter der Seitenleiste), „Ein Eintrag führt zum
  nächsten.“ mit `app-link-chain`, „Privat ist die Grundeinstellung.“ als Faktenliste, Fragen, Abschluss-Band in Tinte.
  Entfernt: Unschärfe-Einblendung, Satzfetzen-Überschriften, Karten mit Häkchen-Listen, 1-2-3-Schritte, dunkler
  Schalter-Block, `motion`-Animationen (Seite 29,6 kB). Einzige Bewegung: das Produktbild setzt sich beim Laden (nur
  transform, nicht bei reduzierter Bewegung). Screenshots in `public/images/landing` neu aus der Demo erzeugt.
- **Dashboard-Neugestaltung und Finanzen-Übersicht (27.10.2026, Nutzerwahl „komplett neu“, „Noch verfügbar“,
  „Ausgabenkurve“):** Kein Kachel-Band mehr. Raster `.board` (Desktop 1.5fr | 1fr, ab 1100 px eine Spalte):
  `today money` / `foryou soon`; die Finanzen-Karte rückt 44 px ein, damit ihre Oberkante mit der Karte „Heute“
  abschließt. „Heute“ als Zeitleiste: feine Schiene (2 px `--border-subtle`) durch die Bereichsfelder einer Gruppe
  (erst ab zwei Zeilen), „Als Nächstes“ mit weißer Marke „in 40 Min.“ in Bereichsfarbe; der Zähler neben „Heute“
  entfällt (steht schon unter der Begrüßung). Finanzen-Karte: Label „Noch verfügbar im Oktober · von 3.000,00 €“,
  Zahl 2,75 rem Display, Tagessatz, kompakte Kurve (64 px), „Letzte Transaktionen“ (3). Demnächst als zwei Kacheln
  (Reise: Zeitraum „8.–10. Nov.“, Titel 22 px Display, Countdown/Aufgaben, Packbalken in Reisefarbe; Haushalt:
  Frist „8. Nov.“, Einkaufszeile). Seitenleiste ohne „Alles Wichtige …“-Karte.
  **Ausgabenkurve** `shared/features/spend-curve` (`app-spend-curve`, Daten `spend-curve-data.ts`): aufsummierte Ausgaben des
  Monats bis heute (nur Typ EXPENSE), gestrichelt das gleichmäßige Budget-Tempo, Punkt für heute; SVG ohne Bibliothek
  (`preserveAspectRatio="none"` + `non-scaling-stroke`, Punkte als HTML). Kompakt = Bild mit `aria-label`; voll =
  `role="slider"` (← → Pos1 Ende, Maus/Finger), Zeile darüber „Heute · 1.272,71 € ausgegeben · Plan: 2.613 €“, Achse
  „1. Okt. … 31. Okt.“. Fläche Finanzgrün 11 %, keine Verläufe.
  **Finanzen › Übersicht:** Zeitraum-Umschalter und Monatsauswahl in einer Zeile; darunter eine weiße Kopf-Karte:
  „Noch verfügbar im Oktober 2026“, Zahl `clamp(2.5rem, …, 3.5rem)` Display, „etwa 140 € pro Tag für die restlichen
  5 Tage · 23 % von 3.000 €“, rechts drei ruhige Werte mit Punkt (Einnahmen grün, Ausgaben rot, Gespart blau) durch
  Haarlinien getrennt, darunter die Kurve (200 px, Handy 150 px). Wochenbalken entfallen in der Übersicht.
  „Letzte Transaktionen“ nach Tagen gruppiert („Heute“, „Gestern“, sonst „Samstag, 24. Oktober“, mit Tagessumme),
  Ausgaben in Tinte, Einnahmen grün. „Budgets“, „Sparziele“ und „Gut zu wissen“ (statt „Intelligente Hinweise“, ohne
  Glühbirne und ohne „Weiter so!“) rechts. Klassen `.kpis/.kpi/.kpi--danger` bleiben am Kopf (Tests, Meldungen).
  Stile seit 06.11.2026 in `finanzen/overview/finance-overview-tab.scss` (siehe „Finanzen › Ordnerstruktur“).
  **Ganzer Finanzen-Bereich (27.10.2026, zweiter Schritt):** eine Formsprache für alle Ansichten, gemeinsame Teile in
  `finanzen/shared/_fin-look.scss` (in den Reitern als Stil-Datei, in `overview/finance-period.scss` per `@use`, weil alle
  Komponenten ihre Stile kapseln). **Steuerzeile:** Segment-Umschalter `.seg` (Sage-Spur `--surface-pressed`, Radius 12, gewähltes Feld
  weiß mit feinem Schatten, 40 px hoch; Handy volle Breite, gleich breite Felder) links, Datumsauswahl rechts in
  derselben Zeile; unter 900 px darunter. Gilt für Zeitraum (Tag · Woche · Monat · Benutzerdefiniert) und Art
  (Alle · Ausgaben · Einnahmen · Geplant). Die Bereichs-Reiter bleiben wie in allen Bereichen. **Kopfkarte**
  `.kpis.fin-hero` (weiß, Radius 16, 28/32 px, Handy 20/18): eine große Zahl (`.fin-hero__value`, Display
  `clamp(2.25rem, …, 3.5rem)`, nie umbrechend) mit Label und Unterzeile, rechts bzw. darunter ruhige Werte
  (`.hero-stats`, Haarlinien, farbiger Punkt: Einnahmen grün, Ausgaben rot, Gespart blau, Fixkosten Tinte, Variable
  hell). Je Ansicht: Übersicht „Noch verfügbar“ + Kurve; Tag/Woche/Zeitraum „Ausgaben“ + Einnahmen/Gespart;
  Transaktionen › Alle „Ausgaben im …“ + Einnahmen/Gespart; › Ausgaben „Gesamtausgaben“ + Fixkosten/Variable und ein
  geteilter Balken fest/variabel; Budgets links „Monatsbudget“ (Gültigkeit, „Budget ändern“) | rechts „Noch
  verfügbar“ mit Balken, Tagessatz und Aufschlüsselung (unter 900 px untereinander); Sparziele „Gespart im …“ +
  Aktive Sparziele/Sparrate. Alte Kachel-Klassen `.kpis/.kpi/.kpi__label/.kpi--danger` bleiben als Haken für Tests
  und Meldungen. **Listen** überall nach Tagen gruppiert (`.day-head`: „Heute“, „Gestern“, sonst „Samstag,
  24. Oktober“, rechts Tagessumme; ein Tag nur mit Geplantem zeigt „geplant“), Zeile ohne Datum; Ausgaben in Tinte,
  Einnahmen grün. „Letzte Ausgaben“ entfällt in Transaktionen › Ausgaben (stand doppelt zur vollständigen Liste);
  dort Kategorien | Vergleich nebeneinander, Wiederkehrende darunter. **Sparziele als Karten** (`.goal-cards`, 2
  Spalten, Handy 1; der Abschnitt selbst ist keine Karte): Symbol · Name/Status · Prozent groß, Balken, „1.800 € von
  3.000 €“, Fuß mit Zieltermin | Sparrate „300 € / Monat“ + Zeitraum. „Insights & Hinweise“ heißt „Gut zu wissen“.
  Perioden-Liste mit Kategorie-Feld statt Punkt.
  **Nachschliff (29.10.2026):** Bereichs-Reiter bis 360 px mit 12 px Schrift und schmaleren Rändern (`domain-layout.scss`),
  bis 340 px 2 px Innenabstand — alle vier Reiter in allen Bereichen ohne Wischen auch bei 320 px. „Monat im Blick“
  (Tag) und Monatsbudget (Zeitraum) als Zeilen mit Haarlinie statt getönter Kästchen. Beträge der Finanzen mit
  geschütztem Leerzeichen vor „€“. Kurve: Zeile „Budget anteilig: 2.806 €“ statt „Plan“, darunter eine Legende
  („Ausgaben, aufsummiert“ durchgezogen · „Budget gleichmäßig auf den Monat verteilt“ gestrichelt). Dialoge:
  Beträge beim Bearbeiten deutsch („6,50“, „3.000,00“ statt „6.50“/„3000.00“); Betrag im Transaktions-Dialog als
  Mittelpunkt (64 px Feld, 34 px Display, fett, Einnahme grün).
  Verständlichkeit: Vormonatsvergleich in Worten („12 % mehr als im September“, „50 € weniger als im September“,
  „so viel wie im …“) statt „+ 12 % zu September“ (`finance-tabs.ts › deltaLabel/deltaEuro`); Anteil „23 % deines
  Budgets von 3.000 €“.
  Sprung zurück („Aktueller Monat/Woche/Tag“, `.to-today`) steht am Rechner links neben der Datumsauswahl und kommt in
  der Tab-Reihenfolge davor; am Handy in eigener Zeile darunter, volle Breite bündig mit dem Datumsfeld (Text mittig, umrandet), damit die Auswahl nicht springt, wenn er
  erscheint. Gilt in Übersicht, Zeiträumen, Transaktionen, Budgets und Sparzielen.
  Hauptaktion je Reiter (Kopf am Rechner, schwebender Knopf am Handy, `headAction()`): Übersicht und Transaktionen
  „Transaktion“ (Name „Transaktion erfassen“); Budgets „Budget“ mit Stift („Budget ändern“) bzw. Plus („Budget
  festlegen“) — der kleine Link „Budget ändern“ in der Kopfkarte und der Knopf im leeren Budget-Monat entfallen
  (genau ein Einstieg); Sparziele „Sparziel“ („Sparziel erstellen“) — der zweite Knopf über der Liste entfällt. Der
  Abstandhalter des Handy-Knopfs hält das Seitenende frei.
  **Verständlichkeit für neue Nutzer (29.10.2026):** (1) Übersicht eines neuen Kontos: Karte „So startest du mit
  Finanzen“ (`.start`, „0 von 3 erledigt“) mit drei Schritten — Monatsbudget festlegen · Erste Ausgabe erfassen (darunter
  „Oder Kontoauszug als CSV importieren“) · Sparziel anlegen (optional); Kreis mit Nummer, erledigt grün mit Haken und
  durchgestrichen; jeder Schritt öffnet den vorhandenen Dialog. Sichtbar, solange Budget oder Transaktion fehlen; im
  Monat ohne Budget und ohne Daten ersetzt sie Kopfkarte, Kurve und leere Karten (keine Wand aus Nullen, kein zweiter
  Startknopf). (2) Unter der großen Zahl aufklappbar „Wie entsteht diese Zahl?“ (`details.calc`): Monatsbudget −
  ausgegeben − Geplant − Sparbeiträge = Noch verfügbar. (3) Begriffe erklärt, wo sie stehen: `shared/ui/term-hint`
  (`app-term-hint`, (i) 18 px, Klickfläche 44 px, Öffnen per Klick oder Tastatur. Hover und aktiver Zustand heben
  das Symbol hervor. Blase mit `--surface-elevated`, `--text-primary` und `--border-control` in beiden Modi,
  bleibt per Messung 16 px im Bild, Escape/Klick daneben schließt, Text als Statusmeldung) bei Geplant, Sparbeiträge (Übersicht + Budgets) und
  Fixkosten; unter „Geplant“ in Transaktionen ein Erklärsatz über der Liste.
  **Monatsrückblick und Fixkosten (29.10.2026):** (4) In den ersten sieben Tagen des laufenden Monats (nicht bei
  sichtbarer Startliste) steht oben in der Übersicht `section.review` „Dein {Vormonat} im Rückblick“: Zeile mit
  Ausgaben und Vergleich zum Monat davor in Worten (`deltaLabel`), „Wofür am meisten“ mit den drei größten Kategorien
  (Name + Betrag, darunter 6-px-Balken relativ zur größten in `categoryColor`), Fakten mit Symbol: für Sparziele
  zurückgelegt (netto), bis zu zwei Ziele mit Einzahlung, Budget gehalten oder überschritten (aus `summary` des
  Vormonats). Daten nur aus echten Buchungen (`monthReview()` in `finance-tabs.ts`). „Ausblenden“ (Textknopf rechts
  oben) speichert den Monat in `localStorage` (`4io-finanzen-rueckblick-ausgeblendet`). (5) Transaktionen › Ausgaben:
  `section.fixed-costs` ersetzt „Wiederkehrende Ausgaben“ (Überschrift-ID `rec-exp-h` bleibt): „Fixkosten“ mit
  (i), Summe pro Monat groß (Display, `<small>pro Monat</small>`), darunter „Aufs Jahr gerechnet …“ fett und Anteil an
  den Ausgaben des Monats, dann die wiederkehrenden Posten als Zeilen mit Kachel. Styles: seit 06.11.2026 je Reiter
  (`overview/` Start und Rückblick, `transactions/` Fixkosten, gemeinsame Teile in `shared/finance-blocks*.scss`).
  **„Dein Jahr“ im Budgets-Reiter (29.10.2026):** `finanzen/budgets/budget-year-card.{ts,html,scss}` ersetzt die Zeile
  „Jahresplanung · Jahresübersicht ansehen“ (die bleibt nur als Rückfall, solange `summary/year/` lädt oder fehlt). Karte
  weiß, Rand `--border-subtle`, Radius 16, Abstand oben 24; Raster `1fr auto`. Kopf: H2 „Dein Jahr {Jahr}“ (Display
  22/20 px), rechts Textknopf „Budgets je Monat“ (Stift) → bestehender Dialog (`app-budget-year`, Titel jetzt „Budgets je
  Monat · {Jahr}“); ≤ 760 px wird der Knopf zur Fußzeile der Karte (volle Breite, Trennlinie oben, 44 px). Darunter die
  große Zahl (Ausgaben bisher, Display 30/26 px) mit „ausgegeben von {€} Jahresbudget“ (sekundär) und das Urteil mit
  Symbol (Haken grün, bei Überschreitung (i) rot): „In X von Y Monaten im Budget geblieben“; bewertet werden nur
  abgeschlossene Monate mit Budget und Buchungen. Zwölf Säulen als Knöpfe in EINER Reihe (Höhe 132/104 px): getönte
  Säule (Finanzgrün 11 %) = Monatsbudget, Füllung = Ausgaben, beide relativ zur höchsten Säule; gehalten
  `--finance-accent`, überschritten `--fin-red`, laufender Monat Finanzgrün 45 %, ohne Budget Grau 45 %, künftige nur
  Tönung; 2-px-Grundlinie für leere Monate. Monatsname darunter (Jan…Dez; ≤ 520 px Anfangsbuchstabe; laufender Monat
  fett, angezeigter Monat fett + unterstrichen, `aria-current`). Jede Säule mit `aria-label` in Worten (Monat, ausgegeben,
  Budget, Zustand bzw. „um … überschritten“). Antippen: Monat wechseln, Fokus bleibt, Sprung zur Budget-Kopfkarte
  (`scroll-margin-top` 160/230 px, ohne Animation bei reduzierter Bewegung). Zielgröße: ab 360 px ≥ 24 px breit; bei
  320 px gilt die WCAG-2.2-Ausnahme „gleichwertige Bedienung“ (Monatsauswahl, Dialog). Füllung wächst einmal von unten
  (520 ms, aus bei `prefers-reduced-motion`). Legende: Im Budget · Überschritten · Laufender Monat · Monatsbudget
  (· Ohne Budget), Handy 2 × 2.
  Dialog „Budgets je Monat“ (`budget-timeline.scss`): Kopf (Titel, Zahl, Jahr) bleibt stehen, nur die Monatsliste scrollt
  (`overflow-y: auto`, `overscroll-behavior: contain`, 4 px seitliche Luft für den Fokusrahmen) — das Panel ist in der
  Höhe begrenzt, vorher waren am Handy September–Dezember nicht erreichbar. Beim Öffnen (`openYear()`) wird der
  angezeigte Monat in den sichtbaren Teil gescrollt. ≤ 640 px: „Jahr“ steht neben der Auswahl statt darüber.
  **UI-Taste-Durchgang Finanzen (30.10.2026):** (a) Ausgabenkurve (Finanzen + Startseite): Tempo-Linie = Monatsbudget
  minus Sparbeiträge (`spendingBudget()` in `shared/features/spend-curve/spend-curve-data.ts`), dieselbe Grundlage wie „Noch
  verfügbar“; Legende „Budget für Ausgaben (ohne Sparbeiträge), gleichmäßig verteilt“. (b) „Kontoauszug importieren“
  ist ein Textlink mit Symbol im Kopf der Transaktionsliste (`.all-rows__head .tx-import`), nicht mehr in der
  Steuerleiste. (c) „Budgetstatus“ erscheint nur bei echter Überschreitung (Monatsbudget oder Kategorie über Limit);
  „fast ausgeschöpft“ zeigt allein die Kategorie-Zeile. „Gut zu wissen“: Übersicht ohne „Monatsbudget prüfen“ und
  „liegt im Plan“ (`overviewHints`), Sparziele nur „fast erreicht“ und „langfristig“ (`goalHints`). (d) Datumsangaben im
  Text mit einer Monatskurzform `ABBR` (Jan., Feb., März, Apr., Mai, Juni, Juli, Aug., Sept., Okt., Nov., Dez.):
  „01. Okt. 2026“, „Ziel Juli 2027“, Sparziel-Zeitraum „Ab Apr. 2026“, „Juli – Sept. 2031“, „Nur Okt. 2026“.
  Buchungen und Tagessummen in der Zeitraum-Ansicht immer mit Cent (`exact()`), wie in der Transaktionsliste.
  (e) Budget-Dialog: Lösch-Hinweis als leise `.impact-note` (Symbol, 13 px, sekundär) statt großer Absatz; der gesperrte
  Startmonat erklärt sich („Er lässt sich nicht ändern – …“). (f) Kategorie-Budgets ≤ 520 px: Name und „… verfügbar“
  immer in einer Zeile (Name kürzt mit …), kein Pfeil — jede Zeile gleich gebaut.
  (g) „… weitere anzeigen“ überall gleich: `.show-more` in `_fin-look.scss` (volle Breite, 44 px, weiß, Rand
  `--border-subtle`, Text Akzent 600; Hover `--surface-hover`) — Transaktionen und Zeitraum-Ansicht. (h) Ausgaben:
  Vergleichskarte heißt „Die letzten sechs Monate“ und zeigt nur den Verlauf (Betrag/Vergleich stehen in der
  Kopfkarte); Ringdiagramm ≤ 520 px 140 px. Fixkosten-Zeilen kurz: „✓ Gebucht“, „Noch offen · im Budget eingeplant“,
  „Nächste: …“ („monatlich“ sagt die Überschrift). (i) Untertitel im Kopf je Reiter (`intro()`). (j) Benutzerdefinierter
  Zeitraum: Datum nur einmal unter der großen Zahl. (k) Filter und Suche der Transaktionsliste nur, wenn es Einträge gibt
  oder gefiltert wird; leeres „Geplant“ sagt nur „Für … ist nichts geplant.“ (Erklärung steht darüber). (l) „Bereits
  gespart“ startet mit „0,00“. (m) Übersicht Desktop: links Letzte Transaktionen + Gut zu wissen, rechts Budgets +
  Sparziele (Spalten etwa gleich lang; am Handy folgt „Gut zu wissen“ direkt auf die Transaktionen).
  **Rechenprüfung (30.10.2026):** (n) Vormonatsvergleich fair: im laufenden Monat bis heute gegen den Vormonat bis
  zum selben Tag (`compareDay`, `monthTotalUntil`, `savedUntil`), Text kurz „… als bis 30. Sept.“ (am Monatsende gekappt);
  abgeschlossene Monate ganz gegen ganz. (o) „Ausgaben“ in Übersicht und „Alle Transaktionen“ = bis heute gebucht
  (`spentNow`, wie „Bereits ausgegeben“); künftig datierte stehen unter „Geplant“. (p) „Fast erreicht“: höchstens 15 %
  fehlen, bei kleinen Zielen höchstens 100 € UND 25 %; „im Plan“ beachtet das Ende des Sparzeitraums. (q) „Dein Jahr“:
  Sparbeiträge als blauer Abschnitt auf der Ausgaben-Füllung (`--fin-blue`, Legende „Für Sparziele“), Kopf „… ausgegeben,
  dazu … für Sparziele – von … Jahresbudget“; ein Monat zählt nur mit echten Buchungen oder Einzahlungen als bewertet.
  (r) Tagessatz auf der Startseite abgerundet wie im Finanzen-Tab. Backend: Warnungen (`available_for_month`) ziehen
  geplante wiederkehrende Ausgaben ab wie `month_figures`.
  **Abschluss (30.10.2026):** (s) Reiter 761–1000 px ohne Symbole (Padding 12 px), damit alle vier in die Zeile passen.
  (t) Kein lesbarer Text unter 13 px: Hinweise unter Kennzahlen am Handy `--fs-meta`, Monatsnamen in „Dein Jahr“ und
  „Ab Apr. 2026“ 13 px. (u) Eine Monatskurzform `MONTH_ABBR` in `shared/ui/form/date-utils.ts` (auch für die Kurvenachse);
  `MONTH_SHORT` (drei Buchstaben) bleibt für Diagrammachsen. (v) Ausgaben-Ansicht: große Zahl, fest/variabel und Anteile
  aus bis heute gebuchten Ausgaben (`expenseBooked`, wie der Vergleich). (w) Toter Code entfernt
  (`finance-settings.ts/.scss`, `finanzen/budget/`).
  Backend: `GET finanzen/private/summary/year/?year=JJJJ` (nur lesend, nur eigene Daten, Jahr 2000–2100) liefert je Monat
  budget, expenses, saved, available, has_data, state (past/current/future) — bis zum laufenden Monat über
  `month_figures`, damit Jahr und Monat nie verschieden urteilen; künftige Monate nur mit Budget.
- **Dashboard „Kommandozentrale“ (22.10.2026, abgelöst am 27.10.2026):** SaaS-typischer Aufbau aus echten
  Daten. Unter der Begrüßung ein Überblick-Band mit vier Kacheln (Desktop 4 Spalten, ab 1100 px 2 × 2): Heute
  („N offen“, überfällig in Rot), Budget (Zahl + Balken in Finanzgrün), Reise und Haushalt (aus „Demnächst“; fehlt
  eines, steht dort ein ehrlicher Leerzustand mit Weg in den Bereich). Kachel: weiß, Rand `--border-subtle`, Radius 16,
  Kopf mit 30-px-Farbfeld + Bereichswort, Wert 26 px Display (Handy 20 px, umbrechend mit Silbentrennung), eine
  Zeile Kontext; Hover: Rand `--border-strong`, weicher Schatten, −1 px. Darunter links der Tagesplan, rechts Für dich
  (Verknüpfung mit Lichtlinie, 3 Impulse) und neu „Letzte Buchungen“ (höchstens vier echte Buchungen des Monats:
  Notiz oder Kategorie, Kategorie · Datum, Betrag mit Vorzeichen, Einnahmen in Finanzgrün; Link „Alle“).
  `.budget`/`.soon` bleiben als Bausteine (per `display: contents` im Raster des Bandes); der Datumsblock entfällt.
- **Seitenleiste mit Farbfeldern (22.10.2026, Nutzerwunsch):** Linke Navigation wie Tableiste und
  Startseite: Symbole in Bereichsfarbe in einer gleichen 36-px-Box, der aktive Eintrag als Farbfeld
  (`--nav-fill`/`--nav-on`, Amber mit Tinte) auf warmer Fläche `--surface-pressed`, Text Tinte 600. Symbolformen,
  Reihenfolge und Einträge unverändert. Unter 800 px Fensterhöhe entfällt der Deko-Hinweis „Alles Wichtige …“.
- **App in der Website-Farbwelt, Kopfzeile ohne Suche, Dashboard neu (21.10.2026):**
  Zentrale Tokens (`styles.css`): `--surface-app #FAF8F4`, Hover `#F6F3EC`, Press/Sunken `#F2EEE6`,
  `--text-primary #121826`, `--text-secondary #4A5263`, Linien `#ECE6DB` / `#E6E0D4` / `#C4BCAE`,
  `--brand-primary #121826` (Tinte statt Markenblau; `--brand-primary-hover #252E44`), `--accent*` und Lavendel-Altnamen
  zeigen darauf. Neu: Flächenfarben `--finance-fill #0F9D6B`, `--household-fill #E04F78`, `--organization-fill
  #E3961A`, `--travel-fill #3B6FE0` mit `--*-on` (Weiß; Amber trägt Tinte). Status (`--info` Blau, `--error` Rot)
  unverändert. **Ziffern:** Schibsted Grotesk setzt mit `tabular-nums` auch `. , :` auf Ziffernbreite („21 .
  Oktober“, „16 : 00“) — eine globale Regel hält Ziffern überall proportional. `layout/app-shell.scss`: alle festen
  Blau-/Grautöne auf die warme Palette; Suchfeld und ⌘K ausgeblendet (`searchEnabled = false`, Logik über `?q=`
  bleibt); Kopfzeile und Tableiste deckend statt Weichzeichner (Scroll-Leistung am Handy); Tableiste: Symbole in
  Bereichsfarbe, aktiver Reiter als Farbfeld (`--nav-fill`/`--nav-on`), gleiche Box für alle Symbole (kein Springen).
  Seitenleiste bleibt in Aufbau und Symbolen. Dashboard: Begrüßung in der Display-Schrift (40 px, Handy 30), Karten
  weiß mit Rand `--border-subtle`, Radius 16; Tagesplan-Zeilen mit Bereichs-Farbfeld 36 px, „Als Nächstes“ in der
  Tönung seines Bereichs mit größerer Uhrzeit, Vorbei blass; rechte Spalte neu geordnet: Budget (Zahl 32 px
  Display, Balken in Finanzgrün) → Demnächst (Datumsblock Tag groß / Monat klein) → Für dich (Sparziel und Aufgabe
  übereinander, dazwischen die Lichtlinie der Startseite, in der App nur 3 Impulse: `app-animated-beam
  [iterations]`). Am Handy Titel zweizeilig statt abgeschnitten. Leistung: Tagesplan als ein `computed` statt
  zehn Getter je Durchlauf, `ChangeDetectionStrategy.OnPush`, Ladeflächen in fester Höhe.
- **Neue Bereichsfarben in der App, Onboarding neu (21.10.2026):** Die globalen Bereichstokens in
  `styles.css` folgen jetzt Logo und Startseite (dunkle Textvariante für Schrift/Symbole, Tönung als Fläche):
  `--finance-accent #0B6E4B / --finance-soft #E4F4EC`, `--household-accent #A8325A / #FCE8EE`,
  `--organization-accent #8A5800 / #FCEFD9` (vorher Violett), `--travel-accent #2453B4 / #E7EDFB`; alle ≥ 5,3:1 auf
  Weiß und auf der eigenen Tönung. `--m-finance/--m-organize` (vorher Violett-Grau) zeigen auf diese Tokens.
  Bereichsseiten nachgezogen (21.10.2026): die rund 40 festen Altwerte (#1e7a4d, #b8432a, #7541b5, #246db8 samt
  Tönungen/Hover) in `finanzen/`, `haushalt/`, `familie/`, `organisation/`, `reisen/`, Benachrichtigungen,
  Verknüpfungs-Chips, Import-Dialog, Datumswahl und Startseiten-Deck zeigen jetzt auf die Tokens; `--accent-hover`
  je Bereich per `color-mix` (85 % + Schwarz, ≥ 7,6:1 mit Weiß). Weiß auf gefüllten Akzenten: Finanzen 6,3 ·
  Haushalt 6,4 · Organisation 6,0 · Reisen 7,1:1 — auch das dunkle Amber trägt weiße Schrift; das helle Logo-Amber
  `#e3961a` bleibt Logo/Startseite vorbehalten und bekäme dunkle Schrift. Bewusst unverändert: Erfolgsgrün
  (`--success`, gleicher Wert wie früher Finanzen) für „Gespeichert“, MFA-Schritt erledigt, Plus-Beträge. Kalender-
  Kategorie „Arbeit“ (`--c-arbeit`) zeigt jetzt auf `--organization-accent` statt Violett; die ungenutzte Regel
  `.status--violet` in `reisen/trip-common.scss` ist entfernt (Reise-Status kennt nur green/blue/gray/red).
  Untere Tableiste und Seitenleiste (`layout/app-shell.scss`, gemeinsame Regel) nutzen die Tokens statt fester Werte;
  „Start“ in Tinte `#121826` statt Markenblau. Aufbau und Icons der Navigation unverändert. `favicon.ico` (Browser-Tab)
  aus dem neuen `favicon.svg` neu erzeugt (16/32/48 px), Manifest `theme_color #121826`, `background_color #FAF8F4`.
  Onboarding (`features/onboarding`) im Startseiten-Stil: warmweißer Grund, weiße Karte mit Rand, Schritte mit
  Tinten-Ziffern, Display-Titel; Schritt 1 erklärt Verknüpfen mit `app-link-chain` statt schräger Kacheln;
  Auswahlkarten weiß mit Rand, gewählt = Tintenrand + Haken-Symbol (statt ✓/› als Text), Bereiche mit Farbfeld,
  gewählter Bereich in seiner Tönung; Zusammenfassung als Pillen in Bereichstönung; Knöpfe als Pillen (Tinte /
  Tintenrand); Handy ganzflächig mit Fortschrittsbalken in Tinte. Logik unverändert. Noch offen: Innerhalb der
  Bereichsseiten stehen die alten Akzentfarben an ~40 Stellen fest im Code (z. B. `private-finance.scss --accent`,
  `household.scss`, `shopping-tab.scss`, `people.css`).
- **Login/Registrierung im Startseiten-Stil, Kette als Baustein (21.10.2026):** Die Beispielkette
  ist jetzt der globale Baustein `shared/features/link-chain` (`app-link-chain`; Eingänge `heading`, `caption`, `links`;
  Lichtlinien über `viewChildren`, Werte bei Containerbreite ≤ 380 px ausgeblendet). Die Bereichsklassen `.tone-*`
  (`--c`, `--c-deep`, `--c-tint`, `--c-on`) kommen aus dem Mixin `editorial.area-tones`. Startseite nutzt den Baustein
  im Hero (Hero-Abstand unten etwas kleiner). Login und Registrierung: Markenspalte warmweiß mit Überschrift, Satz und
  Kette statt der schrägen Symbolkacheln in alten Farben; Formular weiß, Display-Titel, Felder 52 px mit Rand
  `#948C7E` (3,3:1), Fokus Tinte, Knöpfe als Pillen in Tinte bzw. mit Tintenrand, Trenner „Neu bei 4inOne?“ mit
  Linien. Am Handy keine Symbolreihe mehr, nur Zurück + Logo + Formular. Formularlogik unverändert.
- **Eine Schrift, keine Kursive, Nutzen statt Deko (21.10.2026):** Schibsted Grotesk (Google Font,
  OFL, variabel 400–900) ersetzt Instrument Sans und Instrument Serif überall (App, Website, Formulare, Logo, Teilen-
  Bild); selbst gehostet, zwei Teildateien nach Zeichenbereich, `font-synthesis-style: none`, `em/i/cite` normal.
  Startseite nach externer Kritik geschärft: kürzerer Einstieg, die vier schwebenden Karten um das Logo ersetzt durch
  eine Beispielkette, die den Nutzen einer Verknüpfung zeigt (Gerät → Sparziel → Aufgabe → Termin, jede Verbindung
  real), „Ohne Anmeldung ausprobieren“ als gleichwertiger Rand-Knopf neben „Konto erstellen“ (Hero, So geht’s, Fragen).
  Kontaktseite, Danke-Seite, Formular-Baustein und der öffentliche Backend-Endpunkt `/api/v1/site/contact/` samt
  Tabelle (Migration `website.0002`) entfernt. `people.css`: `.people-card` mit `min-width: 0` (breitere Schrift
  erzeugte bei 360 px 3 px Überstand). Der folgende Eintrag gilt sonst weiter.
- **Logo, Unterseiten, ohne Kontakt (21.10.2026):** Das Logo (`shared/ui/brand`, Favicon, App-Icons,
  Teilen-Bild) nutzt die vier Bereichsfarben der Startseite (Finanzen `#0F9D6B`, Reisen `#3B6FE0`, Organisation
  `#E3961A`, Haushalt `#E04F78`), Schriftzug in Tinte `#121826`; das Favicon zeichnet die Felder als echte
  Blütenform (enge Ecke zur Mitte). Impressum, Datenschutz, Nutzungsbedingungen und Barrierefreiheit (dazu Kontakt,
  Danke, 404) im Stil der Startseite über dieselben Tokens (`shared/styles/_editorial.scss` als SCSS-Mixin für
  Startseite und `layout/public-shell`). Der Kontaktbereich auf der Startseite und der Kontakt-Link im Fuß sind
  entfernt (Nutzerwunsch); `/kontakt` bleibt erreichbar (404 „Fehler melden“). Der Name im Kachel-Fuß steht immer in
  der Markenschrift, nur Überschriften nutzen die Serife. Der folgende Eintrag gilt sonst weiter.
- **Startseite „Editorial hell“ (21.10.2026):** Auf Nutzerwunsch („modern, elegant, Agentur-Niveau,
  nicht verspielt; bunte, einheitliche Farben für die vier Bereiche; hochwertige Karten und Animationen; stilvolle
  Schrift; klar erklären, was die App ist“) aus drei Richtungen gewählt und mit ui-taste, ui-ux-pro-max, magic-ui und
  impeccable umgesetzt. Werte, Aufbau und Bausteine: `design-system/4inone/MASTER.md`. Ersetzt Runde 3 (Blüten-Motiv,
  Inclusive Sans — Schrift entfernt). Neue globale Bausteine: `shared/spotlight` (Lichtkegel, Magic Card) und
  `shared/ui/animated-beam` (Lichtlinie, Animated Beam); `app-tile-footer` farblich und typografisch über `--tf-*`
  anpassbar (Host setzt keine eigenen Werte mehr, die die Seite überdecken würden).
- **Startseite, Runde 3: weniger generisch (20.10.2026):** Nach eigener Kritik („wirkt zu zwei
  Dritteln wie eine KI-Vorlage“) mit `ui-ux-pro-max` und dem Taste-Skill umgebaut (Richtung „One motif“, Prüfung
  `inspect.mjs`: 0 FAIL, 0 WARN; Bewertung nach `critique.md` ≈ 8/10). Die Blüte ist das einzige Motiv. Schrift
  Inclusive Sans statt Plus Jakarta Sans (humanistisch, auf Nutzerwunsch). Neu: Satz-Bänder mit Schaltern (wer
  sieht was), Karteikarten-FAQ, Coupon-Kontakt, echter 16-s-Mitschnitt der Demo (VP9, 183 KB, `tag-morgens.webm`).
  `app-area-deck`: Vorschau-Zeilen mit echten Inhalten (`preview`), einmaliges Auffächern (`fanIn`), Größen über
  `--deck-title/-text/-small`, Punktfarbe über `--deck-dot`; Nachbarkarten ohne `aria-label` (Name aus sichtbarem
  Text, WCAG 2.5.3), keine Linien/Schatten. `app-tile-footer`: die vier Bereichsfelder bilden das Zeichen (enge Ecke
  zur Mitte), ohne Icons; Größen über `--tf-*`. Kopf ohne Glas-Effekt. Der folgende Eintrag gilt sonst weiter.
- **Globale Bausteine Fächer und Kachel-Fußzeile (20.10.2026):** Nach Auswahl aus der Kombai-Galerie
  (Vorbilder „Daymoor“ und „Yieldr“, nichts kopiert, in unser System übertragen):
  `shared/ui/area-deck` (`app-area-deck`) zeigt beliebige Bereichskarten als Fächer — gleich für alle vier Bereiche,
  nur die Farbe wechselt (Logo-Feld als Symbolgrund, helles Feld für Stichworte und Nachbarkarten, Text Tinte).
  Bewegung 450 ms transform/opacity, keine Auto-Drehung, Wischen am Handy, horizontal abgeschnitten (kein
  seitliches Scrollen). `layout/tile-footer` (`app-tile-footer`) ersetzt den dunklen Startseiten-Fuß (`full`) und
  den Fuß von `layout/public-shell` (`compact`). Startseite: Fächer im Hero, das Bento der Bereiche entfällt (sonst
  doppelt), das echte Startseiten-Bild sitzt jetzt in „Ein Tag mit 4inOne“. Der folgende Eintrag gilt sonst weiter.
- **Öffentliche Startseite, Neuentwurf (20.10.2026):** Auf Nutzerwunsch komplett neu erfunden, mit dem
  Skill `ui-ux-pro-max` (Designsystem in `design-system/4inone/MASTER.md`; der automatische Erstvorschlag — dunkles
  Glas, Handschrift-Fonts, Video-Hero — wurde als unpassend verworfen). Stil Bento + Soft UI: Karten Radius 24 px mit
  8-px-Ecke, Schatten zweistufig, Papiergrund `#F7F6F2`, Karten weiß, Tinte `#0F1B3D` (15,6:1), Akzent `#1E40AF`
  (8,1:1), gedämpft `#475569` (7:1); Bereichsfarben nur als Kachelgrund/Symbolfeld, Text darauf Tinte (≥ 8,8:1).
  Schrift Plus Jakarta Sans variabel (60 KB, OFL, `public/fonts/plus-jakarta-sans`), nur auf `/` — die App bleibt
  bei Instrument Sans. Bewegung: Paket `motion` 14.4 als `motion/mini` (Web Animations API) + `inView`/`stagger`,
  Landing-Chunk 40 KB (11,6 KB übertragen); nur transform/opacity, Dauer 400–700 ms, ease-out `[0.22, 1, 0.36, 1]`,
  Versatz 60 ms. Hero-Bilder neu aus der Demo (Tagesplan, 08:30). Am Handy keine Desktop-Ausschnitte in den
  Bereichskacheln (unlesbar), Kopf ≤ 420 px nur „Anmelden“. FAQ als natives `<details>` (sanftes Aufklappen per
  `::details-content`, wo unterstützt). Kontaktformular als gemeinsame Komponente `shared/contact-form` (Startseite
  und `/kontakt`). Die alte Startseite (Satz-Bühne, Verknüpfungs-Karte `link-steps`, Teilen-Schalter) ist entfernt.
- **Öffentliche Unterseiten (20.10.2026):** Impressum, Datenschutz, Nutzungsbedingungen, Barrierefreiheit, Kontakt,
  Danke und 404 stehen im gemeinsamen Rahmen `layout/public-shell` im Stil der Startseite: Kopfzeile 72 px mit Marke
  (22 px, Handy 20) und „Anmelden“ / „Konto erstellen“ (Pill, `--brand-primary`), Inhalt max. 1120 px, Fußzeile mit
  Kontakt · Impressum · Datenschutz · Nutzungsbedingungen · Barrierefreiheit (15 px, je ≥ 44 px Tippziel) und
  Copyright. Keine App-Navigation mehr auf diesen Seiten (führte Besucher nur zur Anmeldung). Lange Überschriften
  trennen (`hyphens: auto`), am Handy 28 px — „Barrierefreiheitserklärung“ erzeugte sonst seitliches Scrollen.
  Formular (Kontakt): Felder 48 px, Schrift 17 px (kein iOS-Zoom), Rand 1,5 px, Fokus mit 3-px-Ring in
  `--brand-primary`, Fehler als Text unter dem Feld, Zeichenzähler, Absenden als Pill 52 px (Handy volle Breite).
  Teilen-Bild `public/og-image.png` (1200 × 630, Marke, Satz, vier Bereichs-Pills in den Logo-Feldfarben) und
  `apple-touch-icon.png` (180 px) / `icon-512.png` aus dem Logo-Zeichen — gerendert, kein Screenshot.
- **Zugängliche Namen (20.10.2026):** Knöpfe und Links mit sichtbarem Text bekommen kein `aria-label` mehr, das den
  Text ersetzt (WCAG 2.5.3, axe 4.14 `label-content-name-mismatch`): Zusätze wie „Kontomenü“ oder „– erledigt“ stehen
  als `sr-only`-Text im Element.
- **Tagesplan: Erkennbarkeit für neue Nutzer (17.10.2026):** Die 10-px-Farbpunkte (Logo-Farben,
  nur 1,7–2,0:1 Kontrast, Organisation gelb statt violett wie in der Navigation) sind ersetzt durch Bereichs-Symbole
  30 px: dasselbe Icon und dieselbe Farbe wie in der Navigation (`--finance/household/organization/travel-accent` auf
  `-soft`, 5,3–6,6:1); Überfälliges rot (`--late` auf `#fcebea`). Der Bereich steht als erstes Wort im Hinweis (auch
  am Handy; die eigene Bereichsspalte entfällt), Doppelungen sind weg („Heute“ in der Zeitspalte, „Überfällig“ im
  Hinweis — für Screenreader bleibt „überfällig“ als `sr-only`). „Für dich“ erklärt in einem Satz, was eine
  Verknüpfung bringt; „Erste Schritte“ sagt in einem Satz, was 4inOne ist. Zeichen vor der Begrüßung und das tägliche
  Entfalten (localStorage `4inone.dashboard.seen`) sind entfernt — die Startseite hat keine eigene Bewegung mehr außer
  Drücken `scale(0.995)` und Hover bei Maus. Der folgende Eintrag gilt sonst weiter.
- **App-Startseite „Tagesplan“ (17.10.2026, Grundlage):** Nach Nutzerwunsch „ruhig und modern, klar was wann
  steht, ohne zu überfordern“ ersetzt der Tagesplan Tagesbühne, Tagessatz mit Feldern, Doppelrahmen und
  Tageszeitleiste (alle entfernt). Aufbau und Werte siehe DESIGN.md › App-Startseite. Prinzipien: eine Zeilen-Form
  für alles (lernt man einmal); Gruppenüberschriften 13 px/600 in `--text-secondary` statt Farbflächen; Farbe nur als
  10-px-Zeichenfeld und für zwei Zustände (Überfällig rot als Schrift, Als Nächstes hellblau); Bereich auch als Wort;
  nichts doppelt; Bewegung nur: Zeichen entfaltet sich einmal pro Tag (localStorage `4inone.dashboard.seen`, nie bei
  reduzierter Bewegung), Drücken `scale(0.995)`, Hover nur bei Maus. Styles: dashboard.scss (Begrüßung, Tagesplan),
  dashboard-side.scss (Demnächst, Budget, Für dich, Erste Schritte), dashboard-parts.scss — je unter 12 kB.
  Die folgenden Einträge vom 17.10. (Bühne, Satz) sind damit überholt.
- **App-Startseite (17.10.2026, „kein zweites Menü“, ersetzt Kacheln und Zeitleiste):** Nach Nutzer-Bewertung
  (6/10, „Standard-Dashboard“) und auf Wunsch handyzuerst neu geordnet. Skills: design-taste-frontend/copywriting
  (wie Landingpage), impeccable, emil-design-eng (Bewegung: Drücken `scale(0.97–0.99)`, Hover nur bei Maus,
  keine Animation über Transparenz), Prüfung mit playwright-cli (feste Uhr 08:30 und 21:10).
  - Entfernt: die vier Bereichskacheln (doppelt zur Navigation, am Handy zur unteren Leiste; zwei davon doppelt zur
    Liste) samt Hervorhebung der Onboarding-Auswahl; die Tageszeitleiste (vom Nutzer als überflüssig bewertet).
  - Heute: Überfälliges (`.today-list--late`, Fläche `#fdeeed`, Uhrzeit/Text `#b3261e`) → Tagesbühne mit „Als
    Nächstes“ (nächster kommender Termin; sonst erste Aufgabe ohne Uhrzeit „Heute noch“; sonst Abend-Zustand mit dem
    Zeichen) → Rest (`#today-list`, kommende Termine, ohne Uhrzeit, Vergangenes mit „vorbei“ und ruhiger Schrift).
    Nichts doppelt (Vergleich über Bereich/Uhrzeit/Titel). Die Uhr läuft jede Minute mit.
  - Demnächst (`.soon`): nächste Reise („in 12 Tagen · 4 Aufgaben offen · 12 / 24 gepackt“) und nächste Frist im
    Haushalt (≤ 30 Tage), je Zeile mit Zeichen-Feld und Link; leer: ein ruhiger Satz; lädt: Skelett.
  - Für dich: nur Verknüpfungs-Vorschläge (live vom Server, Demo: Sparziel „Badmintonschuhe“ ↔ Aufgabe); Aktion als
    Pille in der hellen Bereichsfläche, damit „Hinzufügen“ die einzige kräftige Aktion bleibt.
  - Budget (`.budget`): „702,29 € übrig“ (28 px), Balken (ausgegeben/geplant vom Monatsbudget), „von 3.000,00 € im
    Oktober“; ohne Budget „Starte mit deinem Monatsbudget“; Fehler „Gerade nicht verfügbar“ + gemeinsames
    „Erneut versuchen“. Ganze Karte führt zu Finanzen.
  - Abschnittsköpfe einheitlich 18 px/700, 44 px hoch. Styles: dashboard.scss (Gerüst, Listen, Demnächst, Budget),
    dashboard-stage.scss (Bühne, Für dich), dashboard-parts.scss (Menü, Hinweise, Suche) — je unter 12 kB.
- **App-Startseite (15.10.2026, kompletter Neubau):** Grundlage PRODUCT.md (neu): kurzer Blick am Morgen, oft am
  Handy; erste Frage „Was muss ich heute tun?“; Gemeinsames nur, wenn wirklich geteilt. Aufbau per impeccable
  (Operate, Konzept-Wurf, gewählt „Als Nächstes + Reihe“) in der Welt der Landingpage (Instrument Sans, Tinte
  `#101d40`, weiche Formen mit einer engeren Ecke, Zeichenfarben als Bereichskennung). Linke Navigation, Kopfzeile
  und Icons unverändert.
  - Begrüßung: H1 30–40 px (Handy 24), darunter Datum + Tagesstand aus echten Zahlen; „Hinzufügen“ voll gerundet in
    `--brand-primary` (Handy runder 46-px-Knopf), Liste der bestehenden Formulare unverändert.
  - Raster: „Heute“ (1,75 fr) | „Für dich“ (≥ 280 px), darunter die vier Bereiche; unter 1100 px untereinander.
  - Heute: erste Zeile der sortierten Liste (Überfälliges zuerst) als große Zeile in `--soft` des Bereichs, Radius
    24/8, Uhrzeit 30–40 px, „in 40 Min.“ in Bereichsfarbe (nur für kommende Uhrzeiten von heute), „Öffnen“-Pille;
    Screenreader hören „Als Nächstes: …“. Übrige Zeilen weiß, 60 px, Uhrzeit · kleines Zeichen-Feld (10 px) ·
    Titel/Notiz · Pfeil; Gruppe mit weicher Ecke unten. Leerer Tag: das Zeichen klein + „Heute ist nichts Dringendes
    offen“ + Hinzufügen.
  - Für dich: weiße Karte Radius 24/8, Bereich in Akzentfarbe, Titel 20 px, Aktion als Pille in `--soft`.
  - Bereiche: Reihe aus vier weißen Feldern (äußere Ecken weich), je Zeichen-Feld 44 px mit Bereichs-Icon, Name
    14 px, Stand 19 px fett (bricht ausgewogen um), Detail 14 px; Handy 2 × 2.
  - Bewegung: Zeilen, Karte und Bereiche setzen sich beim Laden (12 px, gestaffelt bis 180 ms) — nur Bewegung, keine
    Transparenz, damit Kontrast und Lesbarkeit immer voll da sind; reduzierte Bewegung: keine.
- **Öffentliche Startseite `/` (15.10.2026, komplette Neugestaltung):** Ziel: hochwertiger Auftritt auf Agentur-Niveau,
  Wow-Moment beim ersten Besuch, Verknüpfungen glasklar erklärt. Richtung „Der Satz ist die Bühne“ (Skill
  design-taste-frontend, seed 1029055409; Texte nach Skill copywriting). Idee: Das 4inOne-Zeichen (vier Felder mit je
  einer engeren Ecke) steht im H1 für „Alles“: „Dein Alltag. [Zeichen] verbunden.“ Beim Laden sitzt es kurz als 2×2,
  entfaltet sich zu Finanzen · Haushalt · Organisation · Reisen, „verbunden.“ gleitet nach, dann öffnet sich der
  echte Startseiten-Screenshot von unten (clip-path, ≈ 2 s gesamt). Screenreader lesen „Dein Alltag. Alles
  verbunden.“; mit reduzierter Bewegung oder ohne JS steht sofort der Endzustand.
  - Schrift Instrument Sans: H1 so groß wie die Breite erlaubt (bis 168 px, −0,045 em, Zeilenhöhe 0,94; unter
    1280 px steht das Zeichen selbst als Wort: „Dein Alltag. [Logo 2 × 2 mit Bereichs-Symbolen] verbunden.“, Farben
    wie im Logo; zusätzlich höchstens 22 % der Bildschirmhöhe, damit Handy quer passt), H2 32–72 px (≤ 400 px: 28, ≤ 340 px: 24) (−0,035 em), Zwischenüberschrift 28–44 px,
    Lead 22, Text 18, Klein 15.
  - Farben: Grund `#f4f6fa` / Weiß, Tinte `#101d40` (Wortmarke), Aktion `--brand-primary`; große Flächen aus den
    Zeichenfarben (`#76cda4`, `#efa1c2`, `#ffd175`, `#99c5ff`) und ihren hellen Stufen. Abschluss dunkel `#101d40`.
  - Formen: Radius 28 px mit einer engeren 8-px-Ecke (wie im Zeichen) für Bilderrahmen, Flächen und Bänder;
    Knöpfe voll gerundet (52 px, klein 44 px). Keine Verläufe, Schatten, Linien oder Eyebrows.
  - Überarbeitung nach Marketing-Feedback (15.10.2026): Nutzen vor Bedienung — Hero-Lead nennt das Problem („statt
    verteilt auf Apps, Zettel und Ordner“) und den Vorteil („vom Sparziel direkt zur Waschmaschine“); Abschnitt 2
    beginnt mit „Ohne Verknüpfung“ (helle Fläche) / „Mit Verknüpfung“ (dunkle Fläche `#101d40`), dann „So verknüpfst du
    zwei Einträge“ (22 px) und die vier Felder; danach drei kurze Punkte (Beide bleiben · Niemand sieht mehr · Du
    entscheidest) und die Kombinationsliste eingeklappt (`details`, Pillen-Knopf „Was sich verknüpfen lässt +“).
    Ruhiger: H2 32–56 px statt bis 72, keine wiederholten Zweiteiler („Nutze nur, was du brauchst.“), Teilen-Bänder
    eingeschaltet nur hell getönt (`#d9f1e5`, `#dcebff`, `#fbe3ed`), gesperrt grau. Preise/Beta-Status bewusst nicht
    genannt, solange nicht entschieden.
  - Abschnitte: (1) Hero; (2) „Was zusammengehört, bleibt zusammen.“ — Komponente `app-link-steps`, Bauform „Eine
    Karte, vier Felder“ (Neubau 15.10.2026, ersetzt den Regler): vier Farbfelder in den Zeichenfarben, jedes mit einer
    engeren Ecke zur Mitte; darin dieselbe App-Karte jeweils einen Schritt weiter (Sparziel mit „Noch nichts verknüpft“ →
    „Was möchtest du verbinden?“ → „Gerät auswählen“ / „Verknüpfung bestätigen“ → „Verknüpft mit Waschmaschine“, die
    Gegenseite liegt versetzt dahinter); unten je ein Satz („Zuerst öffnest du das Sparziel.“ …). Rechner 4 nebeneinander,
    Tablet 2 × 2, Handy untereinander; die Felder werden von Schritt zu Schritt breiter (0,9 → 1,12 fr). Felder öffnen sich beim Hineinscrollen nacheinander (clip-path, 90 ms versetzt),
    Karten heben sich beim Zeigen um 6 px;
    darunter „Das passiert“ / „Das bleibt, wie es ist“, die erlaubten Paare und Vorschläge mit echtem Begründungstext;
    (3) „Vier Bereiche. Jeder für sich.“ — Reiter (Pfeiltasten, Pos1/Ende) mit Screenshots; (4) „Verknüpfen ist nicht
    Teilen.“ — vier Schalter (`role=switch`) zeigen, was andere sehen; „Finanzen teilen“ ist gesperrt; (5) dunkler
    Abschluss + Fußzeile mit angeschnittenem Namen „4inOne“. Kopfzeile ≤ 400 px: nur Marke + „Anmelden“
    („Konto erstellen“ steht direkt darunter im ersten Bildschirm).
  - Bewegung: Abschnittsteile gestaffelt (60–240 ms, 16 px, 600 ms; Auslösung sobald der Abschnittsanfang
    sichtbar ist — auch bei sehr hohen Abschnitten am Handy), Knöpfe heben sich beim Zeigen, Regler/Schalter mit
    Rückmeldung. Prüfung: tasteskill inspect (1440/768/390) ohne Fehler; Hinweise: kein Video (es gibt kein ehrliches) und
    zehn Schriftgrößen (davon mehrere in den App-Ausschnitten), axe ohne Verstöße.

- **Budgetjahr-Dialog (11.10.2026, Feinschliff):** statt zwölf umrandeter Kästen eine Liste in zwei Spalten (Jan–Jun |
  Jul–Dez; Handy eine Spalte) mit Haarlinien, Zeilen einheitlich 52 px; Betrag rechtsbündig, tabellarische Ziffern,
  „Nicht festgelegt“ leiser; Icons aus dem System (Pfeil, Haken) statt Textzeichen „›/✓“; gewählter Monat: Fläche in
  Bereichsfarbe + Haken + fett (kein farbiger Seitenstreifen); „Aktuell“ als kleine Zeile unter dem Monat. Kopf:
  „9 von 12 Monaten mit Budget“ („geplant“ ist in Finanzen für geplante Ausgaben reserviert) + kurzer Hinweis, Jahr als
  natives Select mit eigenem Chevron und Abstand zum Schließen-Knopf. Öffnen: Monate erscheinen leicht versetzt
  (15 ms je Zeile, 220 ms, aus bei reduzierter Bewegung) — Magic-UI-Prinzip in CSS, Magic UI selbst ist React-only.

- **Finanzen › Geplante Ausgaben (11.10.2026):** „Geplant“ statt „vorgemerkt“. Budgets: statt Rechenzeile eine
  Aufschlüsselung als `dl.breakdown` (Monatsbudget, Bereits ausgegeben, Geplant + Anzahl als Text-Link, Sparbeiträge,
  Verfügbar; 14 px, tabellarische Ziffern, Summe mit Linie und 600) — keine zusätzlichen Karten; unter 1100 px stehen
  Budget- und Rest-Karte untereinander. Klick auf „Geplant“ → Transaktionen › Geplant im selben Monat (ein Klick).
  Kategorie-Budget-Zeile kompakt (ersetzt die Tabellenspalten, die in der halben Kartenbreite überlappten): Name +
  „X € verfügbar“, Balken mit geplantem Anteil in derselben Farbe bei 40 % Deckkraft, darunter „ausgegeben · geplant
  · von Budget“ und die Prozentzahl (Statuswort nur bei Bald erreicht/Fast ausgeschöpft/Überschritten, Label immer); Klick → Transaktionen der Kategorie. Transaktionsliste: geplante Zeilen
  mit Uhr-Symbol + „Geplant“, Betrag `--text-secondary`; geplante wiederkehrende Zeile öffnet das Formular vorbelegt
  mit Hinweis (`.planned-note`). Formular: bei Ausgabe mit Datum nach heute „Diese Ausgabe gilt bis zu ihrem Datum als
  geplant und zählt dann als ausgegeben.“

- **Finanzen (11.10.2026, Begriff „vorgemerkt“ inzwischen durch „Geplant“ ersetzt — siehe oben):** Modal-Titel „Transaktion bearbeiten/erstellen“ statt „Buchung …“. „Kommt jeden Monat
  wieder“ erklärt je Art: Ausgabe „wird ab dem nächsten Monat jeden Monat vom Budget abgezogen (vorgemerkt). Eine neue
  Transaktion wird dabei nicht angelegt.“ / Einnahme „erscheint dann unter „Wiederkehrende Einnahmen“…“. Budget-Rechnung
  ergänzt um „− X € feste Ausgaben vorgemerkt“; Liste „Wiederkehrende Ausgaben“ zeigt je Posten den Status.

- **Haushalt › Zuhause, Vertragskosten privat (13.10.2026):** Beträge sieht nur, wer sie erfasst hat. Fremde
  Verträge zeigen im Detail „Betrag privat“ mit Erklärung; im Bearbeiten-Dialog steht statt des Kostenfelds ein
  ruhiger Hinweis (`.cost-private`, `--surface-sunken`). Die Kennzahl heißt dann „pro Monat (deine Verträge)“ mit
  „… ohne sichtbaren Betrag“ im Hinweis. Kostenfeld-Hinweis: „Nur für dich sichtbar – wird nicht in Finanzen gebucht.“

- **Login/Registrierung (12.10.2026, Auth-Audit):** Feldfehler erst nach dem ersten Absenden (vorher schon beim
  Verlassen eines Feldes), danach live — wie alle Formulare. Optik unverändert. Gesperrter Login nach zu vielen
  Versuchen: „Zu viele Anmeldeversuche. Bitte warte einen Moment …“ statt „E-Mail oder Passwort falsch“.

- **Haushalt › Heute, Rechner (11.10.2026):** Raster neu gewichtet statt neuer Inhalte: „Heute fällig“ über die
  volle Inhaltsbreite, darunter „Demnächst“ | „Einkauf“ 50/50 (Abstand `--space-5`); unter 961 px wie bisher
  untereinander (Heute fällig → Demnächst → Einkauf). Aufgabenzeilen ab 961 px in festen Spalten
  (Kästchen · Titel + Wiederholung · Fälligkeit 12rem rechtsbündig · Priorität 4.5rem), „Heute“ als ruhiger Text in
  `--text-secondary` statt Pille, Überfällig weiter als dezente Marke mit Text, „Hoch“ als kleine Marke; Zeilen
  60 px. Bewusst ohne Kennzahlenzeile und ohne Zuhause-Kachel (kein Mehrwert gegenüber den sichtbaren Karten).

- **Glocke: Reise-Erinnerungen (Travel R1, 18.12.2026):** `layout/notification-bell` zeigt Einträge der Art
  `REMINDER` (`InvitationsService.reminders()`) im Abschnitt „Erinnerungen“: `.bell-item--reminder` mit
  `.bell-item__icon[data-scope='TRIP']` (bestehende Reise-Tönung), Symbol aus fester Auswahl (`ticket`, `travel`,
  `train`, `luggage`, sonst `bell`), Text „**Titel** Text“, Meta mit `<time datetime>` und Fälligkeit in Ortszeit,
  „verspätet zugestellt“ als Text (keine Marke), Link `.bell-next` „Zur Reise“ (44 px). Kein neues CSS, keine neuen
  Tokens; Fußzeile „Alle Einladungen …“ nur bei Einladungen/Annahmen. Demo: leer wie bisher (kein Konto).
- **Reise › Buchungen: Adresse kopieren (19.12.2026, Usability-Audit U1):** `bookings/trip-bookings` – Adresse als eigene
  Zeile `.bk__address` (Text + Textknopf `.link`, 44 px). Name = sichtbarer Text + versteckt „(Titel der Buchung)“
  (WCAG 2.5.3); Ansage „Adresse von … kopiert.“ über eine `role=status`-Zeile, Fehler als `.field-error` mit
  `role=alert`. Gleiches Muster wie „Kopieren“ auf der Offline-Seite.
- **Reise › Vorbereitung: „Meine Erinnerungen“ (19.12.2026, R5):** `planning/trip-reminders` – eigene Karte in der
  Seitenspalte (`.card`, Kopf `bell`, Hinweis mit `lock`), Zeilen `.reminders__item` (min. 52 px, Trennlinie
  `--border-subtle`, Stift `.icon-btn` 44 × 44 wie bei den Aufgaben), vergangene gedämpft. Dialog über `app-modal-form`
  mit `app-date-picker`/`app-time-picker`; Rückmeldung über eine `sr-only`-Statuszeile. Nur bestehende Tokens.
- **Start › Heute: eigene Reiseerinnerungen (20.12.2026, R6):** Zeile wie jeder Reise-Eintrag (Symbol nach Bereich,
  `areaIcon`), Hinweis „Deine Erinnerung · Reisetitel“, Ziel `?trip=…&tab=planung`. „Heute“ bleibt bei einem Symbol je
  Bereich; die Art erklärt der Hinweis.
- **Reise › Übersicht: Urlaubstage (20.12.2026, TC4):** Fakt in `.facts` der Reisedetails, Wert plus gedämpfte
  Erklärung in `.muted` „(Mo–Fr, ohne Feiertage)“ – die Zahl ist ein Anhaltspunkt, keine Urlaubsberechnung.
- **Reise › Packliste: Einkaufsliste (20.12.2026, TC5):** Zustand je Punkt nur mit `app-status-label` (neutral „Kaufen“,
  info „Auf der Einkaufsliste“, success „Gekauft“), Aktion in einer ruhigen Karte `.buy` statt eines Banners. Fokus am
  Handy: solange „Nach oben“ sichtbar ist, gilt `scroll-padding-bottom: 132px` (styles.css), damit nichts darunter liegt.
- **Reise › Übersicht: Urlaubstage mit Feiertagen (27.12.2026, E3):** die gedämpfte Erklärung nennt abgezogene Feiertage
  beim Namen („ohne Christi Himmelfahrt · Nordrhein-Westfalen“). Ohne Bundesland „Feiertage nicht abgezogen“ und Textlink
  `.link` „Bundesland wählen“ ins Profil; dort ein `app-select` mit `.profile-hint` wie die übrigen Felder.
- **Reise › Übersicht: „Was hängt an dieser Reise?“ (27.12.2026, TC7):** `overview/trip-consequences`, nur bei abgesagter
  Reise direkt unter „Wieder aufnehmen“ und statt „Zuhause vorbereiten“. Zeilen wie „Vorschläge zur Reise“ (Symbol,
  Titel, Beispiele, Grund in `.muted`), je Folge genau ein `.soft`-Knopf (44 px). Endgültiges oder Gemeinsames fragt in
  derselben Zeile nach; der Fokus geht auf „Ja, …“, bei Abbruch zurück, nach dem Ausführen auf die Überschrift.
- **Profil: Reise-Erinnerungen (Travel R4, 18.12.2026):** `features/profile/travel-reminder-settings` – Karte
  `.data-export.reminders` nach „Push-Mitteilungen“, echte `<table>` (Kopf „Erinnerung / Glocke / Push“, Zeilenkopf
  `th scope=row` mit Name und `small`-Hinweis), Haken = projektweite runde Checkbox in `.reminders__hit` (44 × 44 px),
  `aria-label` „<Art> in der Glocke“ / „<Art> als Push“. Trennlinien `--border-subtle`, Spalten 64 px, auf 390 px ohne
  Überlauf. Die Push-Karte zeigt die drei Reise-Themen nicht mehr (nur Termine, Haushalt). Keine neuen Tokens.
- **Glocke: weitere Reise-Erinnerungen (Travel R3, 18.12.2026):** dieselbe Zeile, neue Symbole je Art: `bed`
  (Unterkunft), `car` (Mietwagen, Transfer), `bus`, `ship` (Fähre), `calendar` (Programmpunkt), `list-checks`
  (Vorbereitung), `file-text` (Dokument). „Zur Reise“ öffnet den passenden Reiter (`ablauf`, `planung`, `dokumente`,
  sonst `buchungen`). Erlaubte Symbole in `REMINDER_ICONS` (`notification-bell.ts`), Unbekanntes fällt auf `bell`
  zurück. Kein neues Token.
- **Rückmeldung an Einladende (11.10.2026):** Annahmen erscheinen in der Glocke unter „Neu“ (Symbol
  `check-circle` auf `--success-soft`, z. B. „Lena hat deine Einladung angenommen. Ihr seid jetzt verbunden.“,
  „Ben ist jetzt bei „Berlin“ dabei.“) mit nächstem Schritt als Textlink („Etwas teilen“, „Zum Haushalt“, „Zur
  Reise“); gelesene Meldungen in `--text-secondary`. Startseite: ungelesene Annahme als `.invite-hint--done`.
  Ablehnungen werden nie gemeldet — in Personen & Gruppen still unter „Nicht angenommen“ (gedämpfte Zeilen,
  14 Tage), Zähler „Offene Einladungen“ nur bei offenen.

- **Kontaktanfragen in der App + E-Mail-Bestätigung (11.10.2026):** Glocke zeigt auch „Richard möchte dich als
  Familie hinzufügen.“ (Symbol `user-plus` auf `--info-soft`, Meta „Kontakt · vor 2 Minuten“, Annehmen/Ablehnen).
  Unbestätigte Adresse: Hinweisfläche `.bell-verify` (`--info-soft`) mit „Bestätigungs-Mail senden“; auf der
  Startseite dieselbe ruhige Zeile wie die Einladung (`.invite-hint--quiet`, Symbol `mail`, Knopf „Mail senden“).
  Neue Seite `/email-bestaetigen` im Stil von „Neues Passwort“ (zentrierte Karte, ohne App-Leisten). Lokal ohne
  Mailserver erscheint nach „Mail senden“ „Entwicklungsmodus: …“ mit Link „Jetzt bestätigen“ / „Link öffnen und bestätigen“.

- **Invitation System V1 (11.10.2026):** Neue Komponente `layout/notification-bell` ersetzt den leeren
  „Benachrichtigungen“-Dialog der Shell: gleiche 44-px-Glocke, Zähler als Zahl in `--brand-primary` mit weißem Rand,
  `aria-label` „Benachrichtigungen, 1 ungelesen“; Popover (`role=dialog`, Fokus auf erstes „Annehmen“, Escape und
  Klick außerhalb schließen, Fokus zurück zur Glocke), 150 ms Einblenden, ohne Bewegung bei reduzierter Bewegung; am
  Handy (≤ 600 px) fest unter der Kopfzeile mit 12 px Rand. Leer: „Keine neuen Benachrichtigungen.“ Startseite:
  `.invite-hint` (52 px Zeile, Symbol `user-plus` auf `--info-soft`, „Ansehen →“). Personen & Gruppen: Einladungs-
  zeilen mit Bereichssymbol (Haushalt Coral, Reise Blau), „Von Sophie · Haushalt · Mitglied“ bzw. „An Ben · … ·
  Ausstehend“; offene eigene Einladung je Person als „Eingeladen · ausstehend“ (Uhr-Symbol); Haushaltskarte mit
  Mitgliedern, „Entfernen“/„Haushalt verlassen“ mit Rückfrage. Haushalts-Einladungsdialog neu: Person (Auswahl aus
  Kontakten), „Zu“ und „Rolle“ als Faktenliste, Hinweis, was geteilt wird; Tokens V3 statt alter Violett-Werte.
  Gemeinsame Hilfsfunktion `shared/utils/time-ago.ts`.

- **Personen & Gruppen neu (11.10.2026, nach Vorlage):** Seitenkopf mit Untertitel und grüner Hinweis-Karte „Eine
  Verbindung teilt noch keine Daten.“ (`--success-soft`, Schild-Symbol). Reiter Übersicht / Gruppen / Geteilte Bereiche
  als umrandete 44-px-Felder mit Symbol — bewusste Ausnahme vom Unterstrich-Reiter der Fachbereiche, da diese Seite
  keine Bereichsfarbe hat. Übersicht: „Offene Einladungen“ (erhaltene + gesendete, Zähler, „Alle anzeigen“ ab 3, Zeit
  „vor 2 Stunden“), „Deine Personen“ (Suche ab 2 Personen; je Zeile Avatar in ruhiger Bereichsfläche, Beziehung, was
  ihr teilt bzw. „Noch nichts geteilt“, „Teilen …“-Menü, „…“-Menü mit Beziehung umstellen / Verbindung beenden).
  Rechte Spalte: „Person einladen“ (Feld mit Brief-Symbol, Familie/Freund:in als 48-px-Felder, breiter Primärknopf)
  und „Häufige Fragen“ (`details`). Gruppen = Familie / Freund:innen; Geteilte Bereiche = Reisen und Haushalte mit
  Personen. Neue Symbole `mail`, `send` im bestehenden `app-icon`. Backend: `contacts/` liefert je Kontakt `shared`
  und `can_add_to`, Einladungen `created_at`. Haushalts-Einladungen an dich und echte Gruppen gibt es noch nicht —
  deshalb nicht gezeigt.
  Seitenbreite wie die Fachbereiche: max. 1280 px, zentriert, Ränder `--content-padding-x` (32 px), bis 1100 px
  20 px, am Handy 16 px.

- **Passwort zurücksetzen (11.10.2026, Pre-Beta-Audit):** „Passwort vergessen“ ruft jetzt das Backend auf und
  zeigt danach immer dieselbe neutrale Bestätigung (Hinweisbox `.notice`, ersetzt den Stub-Hinweis). Neue Seite
  `/passwort-zuruecksetzen` (Ziel des Mail-Links) mit drei Zuständen: Formular, „Passwort geändert“ mit „Zur
  Anmeldung“, „Dieser Link funktioniert nicht mehr“ mit „Neuen Link anfordern“. Beide Seiten nutzen dieselbe
  Karte und laufen wie Login ohne Kopfzeile/Bottom-Nav (`shell: 'bare'`). Button und Fokus von Violett
  (`--color-violet-ink`) auf `--brand-primary` umgestellt, Radius `--radius-md`, 600, wie Login.

- **Alte Marke entfernt (11.10.2026):** Beim Neuladen blitzte kurz die Marketing-Kopfzeile mit dem alten Kompass-Logo
  auf, weil `app.ts` sie zeigte, solange die erste Navigation (inkl. Anmeldeprüfung) noch lief. Kopfzeile, Footer
  und Bottom-Nav erscheinen jetzt erst nach der ersten Navigation. Kompass-Logo und -Name sind in Kopfzeile,
  „Passwort vergessen“, Copyright und Demo-Bericht durch `<app-brand>`/„4inOne“ ersetzt, `logo-kompass` ist
  gelöscht; `favicon.ico` (bisher Angular-Standardlogo) zeigt jetzt die vier 4inOne-Felder wie `favicon.svg`.

- **Verknüpfungen/Vorschläge — Pre-Launch-Audit (11.10.2026):** Zeilenaktion sichtbar „Verbindung entfernen“ (vorher
  „Entfernen“, missverständlich als Löschen); rutscht auf schmalen Breiten unter den Eintrag. Leerzustand erklärt:
  „Verknüpfe Einträge, die zusammengehören … beide bleiben dabei unverändert.“ Vorschlagsblock: „Nur ein Vorschlag:
  Verknüpft wird erst, wenn du zustimmst, und geändert wird dabei nichts.“ „Verknüpfen“ zeigt beim Speichern
  „Wird verknüpft …“. Geprüft bei 360/390/430/768/1024 px.
- **Vorschläge (11.10.2026):** unter „Verknüpft mit“ ein ruhiger Block „Das könnte zusammengehören“ —
  `--surface-card`, gestrichelter `--border-default`, Radius 12; je Vorschlag Symbol der Art, Titel, Begründung
  (13 px `--text-secondary`), darunter „Verknüpfen“ (primär) und „Nicht relevant“ (sekundär), 44 px, am Handy
  je halbe Breite. Hinweis: „Vorschläge entstehen nur aus Einträgen, auf die du Zugriff hast.“ Keine Prozentzahl,
  kein Funkeln. „Für dich“ zeigt höchstens einen starken Vorschlag, nur wenn sonst nichts ansteht.
- **Token-Korrektur (11.10.2026):** Ein älterer Satz Pixel-Tokens definierte `--space-4: 4px` und `--space-8: 8px`
  nach den V3-Stufen und überschrieb sie still (16 bzw. 48 px). Entfernt; dessen Nutzer (Header, Rechtsseiten,
  Passwort vergessen, Onboarding, Einladung, Modul-Karte, „Bald verfügbar“) nutzen jetzt `--space-2` (8 px) — keine
  sichtbare Änderung. Folge: Der untere Seitenrand der vier Bereiche ist am Rechner jetzt wie vorgesehen 48 statt 8 px.
- **Verknüpfungen (10.10.2026):** Abschnitt heißt „Verknüpft mit“, Aktion „+ Verknüpfen“, Zeilenaktion „Entfernen“
  (Screenreader: „Verbindung zu „…“ entfernen (der Eintrag selbst bleibt erhalten)“) — nur sichtbar, wenn der
  Server `can_delete` meldet. Fehlertexte je Art (Berechtigung, nicht mehr verfügbar, besteht bereits, zu viele
  Änderungen, keine Verbindung). Details: docs/CONNECTION_ENGINE.md.

- **Globaler Konsistenz-Audit (10.10.2026)** — Startseite, alle Reiter der vier Bereiche, Reise-Detail, Login und
  Registrierung bei 360/390/430/768/1024/1280/1440/1600/1920 px gemessen (Überlauf, Shell, Kopf, Reiter, Buttons,
  Karten, Überschriften, Klickflächen, axe WCAG A/AA). Ergebnis: eine Shell (Seitenleiste 280, Kopfzeile 72 / Handy
  146), ein Seitenkopf (136 / Handy 120 px, Reise-Detail höher wegen Zurück-Link), ein Dialog-System (`modal-form`),
  keine axe-Verstöße, kein Überlauf. Behoben:
  - Haushalt › Zuhause am Handy: Raster blieb zweispaltig (Container-Query nur am Rechner) → Liste auf 12 px gequetscht;
    jetzt einspaltig. Am Tablet (768 px, Liste ~450 px) liefen Tabellenspalten über die Karte → kompakte Zeilen per
    Container-Query (`compact-rows`, ≤ 560 px Listenbreite) wie am Handy.
  - Ungültige Farben `var(--text-primary)33/4d` (Detail-Blatt Schatten/Abdunklung fehlten) → `rgb(27 42 68 / …)`.
  - Klickflächen 40 → 44 px: Filter-Chips (Haushalt/Organisation › Aufgaben), Umschalter Geräte/Verträge, Häkchen und
    Zeilenmenü im Einkauf (Kästchen 20 → 22 px), Senden-Knöpfe der Eingabezeilen per `::before`.
  - Reisen: Hauptbutton 46 px/16 px → 44 px/14 px; Sekundär-Buttons 400 → 600; Filter-Chips 13 → 14 px; Karten 18/20 → 20/22 px.
  - Haushalt: Kartenüberschriften 20 → 18 px (h3 18 → 16), Detailtitel 24 → 20 px, Karten 24 bzw. 20 → 20/22 px,
    Suche in Zuhause 42/14 px → 44/16 px, „Bearbeiten“ 600.
  - Inaktive Reiter: Finanzen/Organisation/Reisen hatten eigene getönte Grautöne → `--text-secondary`.
  - Finanzen: Rand der Transaktionssuche noch grünstichig → `--border-default`. Organisation › Notizen: Gruppenlabel 700 → 600.
  - Login/Registrierung: Titel 32/29 → `--fs-page`, Radien 10/11 → `--radius-md`, Blau/Fokus auf Tokens, Rechtslinks 44 px.
  Bewusst unverändert: Fachlogik, APIs, Datenmodelle, Informationsarchitektur, Navigation, Icons; Formularfelder
  15/16 px; Handy-Aktionsknopf (50 px, eine gemeinsame Komponente); Auth-Eingaben 52 px; getönte Handy-Reiterleisten je
  Bereich (subtiler Akzent, überall gleich aufgebaut).

- **Konsistenzprüfung (10.10.2026)**, Startseite + vier Bereiche bei 1440 und 390 px gemessen: Seitenkopf (Titel 30/700,
  Handy 24; Untertitel 16 px), Inhaltsbreite (max. 1280 px, Ränder 32/16), Hauptbutton (44 px, Radius 12, 14 px/600),
  Kartenradius 16 und Reiter (46 px, 16 px/400, aktiv 600) stimmen überein. Angeglichen: Reiter am Handy überall 13 px
  (`--fs-meta`, im gemeinsamen `domain-layout`; Reisen vorher 12, Haushalt 14) und Abstand Kopf→Inhalt im Haushalt
  16 px (Handy 12) wie in den anderen Bereichen. Bewusst so: gemeinsame Formularfelder 15 px am Rechner / 16 px am
  Handy (nicht Teil der Text-Skala, aber einheitlich); Startseite ohne Kopfkarte, daher Titel am Rechner 7 px tiefer.
  Am Handy steht die Begrüßung der Startseite jetzt auf derselben Höhe wie die Bereichstitel (oberer Rand
  `--space-6`, vorher lag sie direkt unter der Kopfzeile).

- **Referenz-Screen:** Startseite (`features/dashboard`) — nutzt ausschließlich diese Tokens (docs/DASHBOARD_V1.md).
- Global wirksam in allen Bereichen: Tokens, Inhaltsbreite, Seitenkopf-Rollen und Kopfkarte (`domain-layout`),
  Fokus, Formularfelder, Auswahl, Modals, Navigation.
- **Migriert:** Startseite (Referenz), **Finanzen** (10.10.2026): Text- und Linienfarben aus den Tokens (kein
  Grünstich mehr), Radien 12/16, Gewicht 600 statt 650, Typo-Skala, Buttons 44 px/600 mit Hover/Press,
  Umschalter und Links 44 px, durchgehend tabellarische Ziffern. Feste Hauptaktion „+ Transaktion“ in allen Reitern
  (auf „Einnahmen“ mit vorausgewählter Einnahme); „Budget ändern“ (Karte Monatsbudget) und „Sparziel erstellen“
  (Karte Deine Sparziele) als Sekundäraktionen. Fachliche Farben bleiben: Ausgaben Rot, Gespartes Blau — immer mit
  Vorzeichen/Text.
- **Haushalt** (10.10.2026): Typo-, Radius- und Gewichts-Skala, neutrale Flächen und Textfarben aus den Tokens,
  Kopf-Button 44 px/600 mit Hover/Press, Titel/Untertitel nur aus dem gemeinsamen Seitenkopf. Untertitel „Alles rund um
  dein Zuhause.“; Hauptaktion bleibt je Reiter benannt (Aufgabe/Artikel bzw. Liste/Gerät/Vertrag), auf „Heute“ keine.
  Kleine Bedienelemente (Abhak-Kästchen 22 px, Symbol-Knöpfe, Vorschlags-Chips) behalten ihre Optik, die Klickfläche
  reicht unsichtbar (`::before`) auf 44 px. Einzelperson zuerst: der Hinweis „Gemeinsame Aufgaben …“ nur bei mehr als
  einer Person. Hinweiskarte „Einkauf wird zur Ausgabe“ neutral statt Coral-Fläche.
- **Organisation** (10.10.2026): Bereichsfarbe jetzt das Token `--organization-accent` (#7541b5, vorher eigenes
  #6d3fc4 — wich von Navigation/Startseite ab), Text und Flächen ohne Violettstich aus den Tokens, Typo-/Radius-/
  Gewichts-Skala, Buttons 44 px/600 mit Hover/Press, Umschalter Tag/Woche/Monat und Links 44 px. Untertitel und
  benannte Hauptaktionen bleiben. Notizen bleiben eine geordnete Liste (Angeheftet / Alle).
- **Aufgaben-Kästchen** (Haushalt und Organisation gleich): 22 px, `--radius-sm`, Rand `#8592a6` (≥ 3:1 auf Weiß),
  Klickfläche 44 px.
- **Reisen** (10.10.2026): Bereichsfarbe das Token `--travel-accent` (#246db8, vorher eigenes #2563eb), Text/Linien/
  Flächen aus den Tokens, Typo-/Radius-/Gewichts-Skala, Filter-Chips und Links 44 px. Meine Reisen: Hauptaktion
  „+ Reise“ (Name für Screenreader „Reise erstellen“), Abstand Kopf → erste Gruppe 32 px. Reise-Kopf: Zeitraum, Ziel
  und Status brechen am Handy als eigene Stücke um. Planung → „Vorschläge für Aufgaben“ (vorher fälschlich „… und
  Packliste“). Alle vier Reise-Reiter mit identischer Kopf- und Reiterposition.
- **Globaler Abgleich** (nach Reisen): Haushalt-Hauptbutton flach statt Verlauf/Farbschatten und 44 statt 46 px;
  Profil-Kreis oben rechts flach in `--brand-primary` statt Blau-Violett-Verlauf. Geprüft über alle fünf Bereiche:
  Titel 30/700, Untertitel 16 px `--text-secondary`, Textfarbe, Kartenradius 16, Kartenlinie, Reiter 46 px,
  Hauptaktion 44 px/600, Startkante.
- App Shell: überschreibt keine Farb-Tokens mehr (vorher eigenes `--text`/`--text-muted`/Hintergrund).
- **Alle Bereiche migriert.** Bekannte Reste (bewusst nicht angefasst, weil linke Navigation unverändert bleibt):
  drei durch spätere Regeln überschriebene, unsichtbare Verläufe in `app-shell.scss` (aktiver Sidebar-Eintrag,
  Sidebar-Hinweis, Demo-Banner).

---

# Hintergrund: Design-Richtung V2 (Grundsätze, gelten weiter, soweit V3 nichts anderes festlegt)

## Design goal

The real product should feel:

- calm;
- modern;
- adult;
- friendly;
- trustworthy;
- understandable;
- not overly “AI-mockup-like”.

The interface should support long-term daily use rather than optimizing every screen for visual wow.

## Visual balance

Die tägliche Oberfläche ist fast ausschließlich ruhige Produkt-UI. Illustrationen nur flach und sparsam für
Leerzustände, Onboarding und Markenmomente; kein 3D in Alltagsansichten (seit 28.11.2026, `docs/BRAND_GUIDELINES.md`
› Bildsprache). Marketing darf ausdrucksstärker sein, bleibt aber bei echten Produktansichten.

## Domain colors

Ein Orientierungssystem: Finanzen grün, Haushalt orange/karamell, Organisation violett, Reisen petrol/blau – Werte und
Kontraste verbindlich in `docs/DESIGN_TOKENS.md` › Farben (bis 28.11.2026: Haushalt Beere, Organisation Amber).

Domain colors are accents, not backgrounds for entire dense screens.

Preferred pattern (V3): neutral surface + small domain-colored icon. A light domain-tinted icon container is
reserved for page headers of the four areas; summaries and lists use the plain icon.

## Base surfaces

Prefer:

- white or warm off-white main surfaces;
- dark navy/charcoal primary text/navigation;
- restrained borders;
- subtle shadows;
- consistent card radius;
- generous spacing.

Avoid excessive gradients, glow effects and floating decorative objects in functional views.

## Icon system

Eine Familie: `app-icon` (eigene Linien-Icons, 24er-Raster, Linie 1,8, runde Enden), keine zweite Bibliothek –
verbindlich in `docs/BRAND_GUIDELINES.md` › Iconsprache.

### Domain icons

Use stable concepts across the entire product:

- Finanzen — wallet/savings
- Haushalt — home
- Organisation — calendar/task
- Reisen — flight/travel

Do not change the main domain symbol between screens.

### Icon sizes

Suggested scale:

- utility: 16 px
- list: 20 px
- navigation: 22–24 px
- cards: 24–28 px
- section headers: 28–32 px

Do not use oversized 3D icons for ordinary data cards.

## Illustration

Seit 28.11.2026 gilt `docs/BRAND_GUIDELINES.md` › Bildsprache: flache, ruhige Illustrationen in Token-Farben nur für
Onboarding, Leerzustände und Markenmomente; kein 3D. Nie als Bedienelement in Navigation, Einstellungen,
Transaktionen, Aufgabenlisten, Kalendern, Formularen oder Tabellen.

## Finanzen

Finances should be the most restrained domain.

Prioritize:

- clear numbers;
- readable charts;
- trust;
- minimal decoration;
- green as accent rather than full-page theme.


**Stufe 1 umgesetzt (29.11.2026):** Steuerzeile der Übersicht (Monat, `ov-privacy`, `period-more`) als eine Zeile;
Knöpfe am Handy symbolisch mit `.ctl-label` (visuell verborgen). Die Datumszeile in der Übersicht schrumpft nie unter
ihre Inhaltsbreite (`min-width: max-content`, Monat mindestens 164 px), sonst rutschen die Knöpfe um.

### Finance Evergreen (freigegeben 29.11.2026, Umsetzung Stufe 2)

Freigegeben mit E1–E5 (`docs/FRONTEND_REFINEMENT_PLAN.md` § 1, `docs/BRAND_IDENTITY.md` § 12). Für den
**Dunkelmodus des Finanz-Inhalts** gilt statt „green as accent rather than full-page theme“: grünstichige Flächen nach
der Tabelle unten (Ausnahme in `docs/SECTION_IDENTITY.md`). Hell bleibt Grün Akzent. Werte aus der Referenz gemessen
(`docs/FRONTEND_DESIGN_AUDIT.md` § 2), flach: keine Verläufe, kein Glas, kein Leuchten.

| Ursprünglich vorgeschlagener Token (keine aktuelle Implementierungsliste) | Wert | Einsatz | Kontrast |
|---|---|---|---|
| `--finance-canvas` | `#0B180D` | Grund des Finanz-Inhalts | — |
| `--finance-raised` | `#132515` | Blatt, Steuerflächen, Umschalter-Spur | — |
| `--finance-surface` | `#030804` | Zeilen- und Feldkarten | Titel `#FEFFFD` 20,1 : 1 |
| `--finance-chip` | `#163018` | Chips, Symbol-Kacheln | Label `#C3D0C6` 8,9 : 1 |
| `--finance-line` | `rgba(193,214,195,.12)` | Haarlinie an Karten | dekorativ |
| `--finance-edge` | `rgba(255,255,255,.06)` | helle Oberkante (`inset 0 1px 0`) statt Schatten | dekorativ |
| `--finance-mint` (= `--finance-accent` dunkel) | `#7FFE8B` | Hauptaktion, aktive Wahl, Kopfkarte, positive Beträge | auf Karte 15,8 : 1 |
| `--finance-mint-soft` | `#8BF094` | aktive Pille | — |
| `--finance-on-mint` | `#04210B` | Schrift auf Mint | 13,4 : 1 |
| `--finance-text-2` | `#C1D6C3` | Sekundärtext | 13,1 : 1 |
| `--finance-muted` | `#8FA593` | Meta | 7,1 : 1 |
| `--finance-negative` | `#FF6B78` | Ausgaben-Hinweise (nie allein) | 7,3 : 1 (gemessenes `#D72D47`: 4,19 : 1, zu wenig) |

Hellmodus: Struktur gleich (gefüllte Kopfkarte, Pillen, Zeilenkarten), Text-Akzent bleibt `#0E7957` (5,4 : 1),
Mint nur als Fläche mit Schrift `#04210B`, nie als Text (1,28 : 1 auf Weiß). Radien bleiben 8 · 12 · 16.
Richtungsblatt: `docs/audits/finanzen-frontend-2026-11-29/richtung-evergreen-iphone.jpg`.

**Code-Abgleich (15.12.2026):** Die vorstehende Tabelle dokumentiert den ursprünglichen Entwurf, nicht die heutigen CSS-Namen oder sämtliche aktuellen Werte.
Die Finanz-Komponententokens verwenden im Dunkelmodus den bestehenden Textakzent `--lk-finance-ink-dark`
für Aktionen, Links und Fortschritt. Die Kopfkarte nutzt einen Verlauf innerhalb der dunklen Waldgrünflächen
mit heller Schrift, einer feinen Oberkante und neutralem Schatten. Inhaltskarten verwenden die gehobene
Evergreen-Fläche, neutralen Schatten und 20 px Radius. Die Kopfkarte hat 24 px Radius. Im Hellmodus bleibt
die Kopfkarte flach getönt. Die Radien gelten in beiden Modi.

Die Umsetzung liegt in `frontend/src/app/features/finance/shared/finance-evergreen-theme.css` und ist auf
`.finance-page`, `app-finance-editor`, `app-finance-import-dialog` und `app-category-manager` begrenzt.
Sie setzt vorhandene semantische Tokens, keine Reihe implementierter `--finance-canvas`-Tokens voraus.
`--finance-fill` verwendet dunkel `--lk-finance-ink-dark` (`#5CC79C`), `--finance-on` verwendet `--lk-evergreen-950`;
der Textakzent ist eine Mischung aus 78 % Finance-Akzent und heller Primärschrift.
Die obige Beschreibung von Verlauf, Schatten und Radien ist eine Bestandsaufnahme: Insbesondere Verlauf und
20-/24-px-Radien stehen im Widerspruch zu `AGENTS.md` § 6 und der ursprünglichen flachen Richtung. Dieser
Dokumentationsabgleich erteilt keine neue Ausnahme und verändert die aktuelle Oberfläche nicht.

**Bereinigt (18.12.2026, Unslop Schritte 3–4):** Verlauf, Oberkante und Schatten der Kopfkarte sowie die 20-/24-px-Radien
sind entfernt. Dunkel: Kopfkarte `--fin-panel-bg: var(--finance-soft)`, `--fin-panel-shadow: none`, `--card-shadow: none`;
Tiefe nur über die Evergreen-Flächenstufen und Haarlinien. `--card-radius` und `--fin-panel-radius` 16 px. Damit gilt
wieder die freigegebene flache Richtung vom 29.11.2026 (`docs/BRAND_IDENTITY.md` § 12).

Bereits vorhandene Korrekturen (11.–12.12.2026): Der Startleitfaden verwendet bereichsspezifische On-Tokens;
das Sprungziel des Sparbuchs erzeugt keinen zweiten gleichnamigen Bereich; ausgeblendete Finance-Diagrammteile
bleiben auch gegenüber spezifischeren Komponentenregeln verborgen. Der Standardmodus ist dunkel;
Tests für helle Farben wählen den Hellmodus ausdrücklich. Testnachweis: `docs/audits/FINANCE_ALIGNMENT_2026-12-15.md`.

Der Finanz-Reiterkopf steht auf der Bereichsfläche. Titel und Hauptaktion folgen der Ansicht. Auf kleinen Bildschirmen
bilden der Titel und fünf sichtbare Textreiter eine kompakte Navigation. Die Hauptaktion bleibt am unteren Rand
erreichbar. Eine Fläche und eine Unterkante kennzeichnen den gewählten Reiter. Finanzdialoge verwenden
für Text, Eingabefelder und Aktionen die lokalen semantischen Tokens. Fußaktionen „Abbrechen“ und „Speichern“
zeigen Kreuz und Haken aus der gemeinsamen Symbolfamilie. In Dialogen mit eigenem Formular projiziert
`app-modal` den Titel über `modalHeading` oberhalb des Scrollbereichs. Titel und Schließen-Kreuz
bleiben beim Scrollen sichtbar.

## Haushalt

Can feel warm and friendly, but tasks/information stay primary.

Device imagery may be used sparingly. Prefer normal device icons or small thumbnails over large decorative 3D appliances.

## Organisation

Should feel especially clean and productive.

Use simple calendar/task/reminder icons and restrained amber accents (`--organization-accent`). The only full area
fill is the Heute hero card (see „Organisation — Dein Tag, Stunde für Stunde“ below).

## Reisen

May be the most emotional domain.

Allowed:

- destination cover imagery;
- light illustrations;
- travel hero imagery.

Functional controls still use the same normal icon system as the rest of the product.

## Navigation

Inactive navigation:

- neutral navy/gray.

Active navigation:

- domain accent and/or light domain background.

Do not rely only on color; preserve text/shape/state cues.

- **Tablet-Symbolleiste (E4, 29.11.2026):** 761–1100 px zeigt die Seitenleiste nur Symbole (80 px Spalte, Ziele
  52 px), das Logo als Bildmarke (`<app-brand layout="symbol">`), die Namen stecken in `.nav-label` (für
  Screenreader) und `title` (Tooltip). Ab 1101 px volle Seitenleiste, bis 760 px untere Navigation unverändert.

## Profile menu

The top-right profile entry may open a compact menu with:

- Mein Profil
- Konto
- Personen & Gruppen
- Benachrichtigungen
- Datenschutz
- Einstellungen
- Hilfe
- Abmelden

The menu should feel simple rather than becoming a second sidebar.

## Accessibility

- icon-only buttons require accessible labels;
- state must not be communicated only by color;
- focus states remain visible;
- text and controls require sufficient contrast;
- touch targets should be comfortable on mobile.


## Fehler und Bestätigungswarnungen

- Fehler beim Speichern, Validieren und Laden erscheinen über die gemeinsame
  globale Fehleranzeige außerhalb des Modals. Sie sind per X schließbar und
  verschwinden nach fünf Sekunden; Maus- und Tastaturinteraktion pausiert die Zeit.
- Die Anzeige liegt über Dialogen und gehört zu deren Tastatur-Fokusfolge.
  Erneutes Absenden muss auch denselben Fehler erneut anzeigen können.
- Bestehende Fehlerbeschreibungen für `aria-describedby` bleiben unsichtbar
  verfügbar. Wiederholen-Aktionen und Hinweise zu fehlenden Berechtigungen bleiben
  im jeweiligen Seitenkontext.
- Warnungen mit einer bewussten Entscheidung, etwa „Trotzdem speichern“ bei
  Budgetüberschreitung, bleiben oben im Modal sichtbar. Sie verschwinden nicht
  automatisch. Gemeinsame Formulare nutzen dafür den `modalWarning`-Bereich.


## Mobile Dichte und Formulare

Mobile Kopfbereiche bleiben kompakt bei mindestens 44 px großen Bedienelementen. Beschreibungstexte in den Bereichen und Formularhinweise verwenden mindestens 14 px. Lange Formulare werden durch benannte Gruppen gegliedert; optionale Angaben bleiben sichtbar und werden eindeutig bezeichnet. Globale Fehler-Popups ergänzen dauerhafte Feldfehler mit Text, Rahmen und `aria-describedby`; diese verschwinden erst bei Korrektur beziehungsweise erneuter gültiger Prüfung.

## Gemeinsames Dashboard

Demo und angemeldete Nutzer verwenden dasselbe Layout (`features/dashboard`). Aufbau, Inhalte und Regeln stehen in
`docs/DASHBOARD_V1.md`; es ist der Referenz-Screen des Design Systems V3. Keine Fotos, keine Diagramme, höchstens eine
„Für dich“-Information. Die Suche umfasst nur die geladenen Überblicks-Inhalte („Im Überblick suchen …“).

## Finanz-Übersicht und gemeinsamer Kopfbereich

Die Finanz-Übersicht verwendet kompakte Kennzahlenkarten für Monatsrest, Ausgaben und Einnahmen, eine Kategorienliste und darunter Buchungen sowie Sparziele. Die Budgetrechnung und Warnungen bleiben sichtbar; die übrigen Finanz-Reiter behalten ihr Layout. Alle AppShell-Seiten verwenden den gemeinsamen Such-/Datums-/Profilkopf. Außerhalb des Dashboards führt eine abgesendete Suche zum passenden persönlichen oder Demo-Dashboard. Die tatsächliche Header-Höhe bestimmt den Sticky-Abstand der Bereichsüberschriften.

Reise-Erstellung (11.10.2026): bestehende Kalenderkomponente mit gesperrten Tagen vor heute für den Beginn und vor dem Beginn für das Ende. Eintägige Reisen möglich; vergangene Bestandsreisen bleiben bearbeitbar. Keine neuen Layout-/Farb-Tokens.

Meine Reisen bei vielen Reisen (15.10.2026): Große Karten (`.trip`) nur noch für „Jetzt unterwegs“ und „Als Nächstes“ (eine Karte, 300–420 px). Alle weiteren bevorstehenden Reisen stehen daneben unter „Danach“ als kompakte Zeilen (`ul.rows` / `button.row`: Titel + Ziel · Zeitraum · Status, min. 60 px, Haarlinien in einer Karte); unter 1100 px untereinander, am Handy (≤ 760 px) zweizeilig. „Vergangen“ zeigt die letzten 3 als Zeilen, der Rest hinter „Alle N vergangenen Reisen anzeigen“ (`aria-expanded`). Vergangene Reisen ohne offene Aufgaben/Packstand, „Vorbei“ in `--text-secondary`; Abgesagt bleibt eingeklappt und nutzt ebenfalls Zeilen. Keine neuen Tokens, Bereichsfarbe und Symbole unverändert.

### Dashboard-Feinschliff und Teilen-Beispiel (15.10.2026)
Bestehende Tagesbühne und Farbwelt beibehalten; mobile Innenabstände 16 px, führende Uhrzeit 30 px, vergangenes Datum
22 px, Titel 21 px. Nächster noch anstehender Termin vor überfälligen Aufgaben hervorgehoben, ohne diese auszublenden.
Die einzelne „Für dich“-Karte demonstriert in der öffentlichen Demo einen begründeten Zusammenhang; der Dialog
kennzeichnet seinen lokalen, beim Reload zurückgesetzten Zustand. Live-Daten unverändert. Landing-Teilen-Erklärung
mit explizitem Simulationshinweis und voneinander abhängigen Texten. Keine neuen Tokens oder Navigationsbereiche.

Handyansicht: Die zusätzliche dekorative Tagesachse entfällt; Uhrzeiten bleiben in den bedienbaren Zeilen. Demo-Dialogaktionen und Objektlinks besitzen mindestens 44 px Höhe und sichtbaren Tastaturfokus.

### Helle Dashboard-Übersicht (15.10.2026)
Ersetzt die dunkle Tagesbühne vollständig: weiße, dezent umrandete Tagesliste mit gleich großen Zeilen und ruhiger Markierung „Im Fokus“. Keine große Datumszahl oder Tagesachse. Priorisierung bleibt erhalten. Demo-Zusammenhang zeigt Sparziel und Aufgabe als zwei beschriftete, direkt erreichbare Objekte mit verbindender Erklärung und separater Aktion. Bestehende Navigation, Icons und Bereichsfarben bleiben bestehen. Diese Entscheidung ersetzt die vorherige Tagesbühnen-Gestaltung.
Die vier unveränderten Bereichskarten bilden nun ein kompaktes Band unter der Begrüßung (Desktop vier Spalten,
Handy zwei). Darunter Tagesliste und die einzelne Kontextkarte. Dadurch bleiben die Bereiche direkt erreichbar.

### Haushalt › Heute und Aufgaben — „Dein Zuhause, Raum für Raum“ (31.10.2026)

- **Idee:** Räume sind der rote Faden des Haushalts (Task.room, später auch Geräte). Kein anderer Bereich hat sie;
  sie machen den Bereich als „mein Zuhause“ erkennbar. Rechnungen in `haushalt/home-logic.ts` (nur echte Daten).
- **Kopfkarte** (`today-hero.scss`, `.hero`): Fläche `--household-accent`, Radius 20 mit 8-px-Ecke oben rechts (wie die
  Startseiten-Karte), Innenabstand 26/28 (Handy 20/18). Zeile Datum · „Dein Zuhause heute“ (14 px, Weiß 93 %), Titel
  Display 28–40 px/700 „N Aufgaben heute“ + „ · ca. X Min.“ (Weiß 93 %, Handy eigene Zeile ohne Punkt) bzw. „Heute
  ist nichts fällig“. Marken 30 px rund: „N überfällig“ weiß mit Beere-Text, „N heute erledigt“ (Haken) in dunklerer
  Haushaltsfarbe. Verteilung (nur ≥ 2 Personen mit Erledigtem diesen Monat): „Diesen Monat erledigt: Anna 3 · Ben 3“ +
  8-px-Balken je Person (weiß / 55 % weiß); ab 1100 px rechts neben der Zahl (schmaler darunter, sonst bricht der Titel). **Ausnahme** von „Bereichsfarben nur für
  kleine Flächen“: genau diese eine Kopfkarte je Bereich darf die Bereichsfarbe als Fläche tragen.
- **Räume** (`.rooms`): Überschrift „Nach Räumen“ (Abschnitt 20 px), Raster `auto-fill minmax(160px, 1fr)` (Handy 2
  Spalten), max. 6, dringendste zuerst. Karte weiß, Rand `--border`, Radius 16, min. 124 px: Symbol 36 px auf
  `--household-soft`, Name 600 (Trennung nur an Silben), Zustand 13 px sekundär („1 überfällig“ fett in Beere),
  Balken 6 px (Füllung 8/40/72/100 % nach Stufe; ab „heute“ volle Haushaltsfarbe). Ganze Karte ist Knopf mit
  `aria-label` in Worten; Hover Rand Beere 45 %, −1 px.
- **Heute fällig:** volle Breite; Zeile Titel + „Raum · Dauer · ↻ Wiederholung“ (13 px). Rechner: Fälligkeit und
  Priorität `auto` breit.
- **Aufgaben:** Werkzeugzeile Suche | Umschalter (Sage-Spur, gewählt weiß, 38 px, 13 px; Handy volle Breite).
  Raumfilter-Zeile „Nur Badezimmer · ✕ Alle Räume zeigen“. Gruppenüberschrift 13 px/700 + Anzahl (Überfällig
  `#a12323`, Raum-Gruppen mit Raumsymbol). Kürzel-Kreis 30 px `--accent-soft`/`--accent-hover` 12 px/700.
- **Erledigt-Moment** (Heute und Aufgaben): Kästchen gefüllt + Haken (260 ms, leichtes Überschwingen), Titel
  durchgestrichen sekundär, Zeile auf 35 % (260 ms, danach entfernt bzw. neu geladen, insgesamt 520 ms); bei
  `prefers-reduced-motion` ohne Animation und sofort. Einblenden von Titel und Raumkarten nur per `translateY`
  (gestaffelt 40 ms), nie über Deckkraft — Text bleibt in jedem Moment kontrastfest.

### Haushalt › Einkaufen — Kacheln und der Weg zu den Finanzen (31.10.2026)

- **Umschalter** `.view-switch` „Liste · Kacheln“ (Sage-Spur, gewählt weiß, 38 px, Symbole `list`/`grid`; Handy volle
  Breite) unter der Eingabezeile; Wahl in `localStorage` (`4io-einkauf-ansicht`), Standard „Liste“.
- **Kacheln** (`shopping-tiles.scss`): Raster `auto-fill minmax(104px, 1fr)` (Handy 3 Spalten), Abstand 8. Offene
  Artikel: Kachel in der Tönung ihres Ladenbereichs (`tone--*`), Symbol 26 px, Name 13 px/600, Menge 12 px sekundär,
  min. 96 px, Radius 12; antippen = in den Wagen (kurzes Eindrücken 0,96). „Im Wagen“: Sage-Fläche, Haken in Akzent,
  Name durchgestrichen; antippen = zurück auf die Liste. „Oft gekauft“: weiß, 1,5 px gestrichelter Rand, „+“ oben
  rechts; nur Vorschläge, die nicht schon auf der Liste stehen (`suggestTiles`). Überschriften „Auf der Liste N“,
  „Im Wagen N“, „Oft gekauft“ (13 px/700). Jede Kachel ist ein Knopf mit Aktion im Namen („Bananen, 1 kg abhaken“).
- **Leiste „im Wagen“**: Zahl + „im Wagen“ in einer Zeile, darunter „wird zur Ausgabe in Finanzen“ (12 px, Finanzen-
  Symbol, Weiß 82 % auf Tinte) — nur wenn gebucht werden kann. Der Einkaufsmodus nutzt weiterhin die Liste.
- Neues Symbol `grid` (vier Quadrate) in `shared/ui/icons/app-icon.ts`.

### Haushalt › Zuhause — Als Nächstes und Geräte nach Raum (31.10.2026)

- **Kennzahlen** (`home-layout.scss` überschreibt `household-stats.scss` nur hier; Routinen behalten ihre Kacheln):
  Chips 40 px, Radius rund, Zahl 16 px/700 + Beschriftung 14 px sekundär in einer Zeile; Symbol, Hinweis und Pfeil
  ausgeblendet; Filterwirkung unverändert (antippbare Chips filtern die Liste).
- **Als Nächstes** (`.next`, `nextDeadlines()` in `home-logic.ts`): Fristen ab heute der laufenden Einträge
  (nicht außer Betrieb/beendet/gekündigt), früheste zuerst, höchstens 4. Feste Spalten: ab 1100 px 4, darunter 2,
  Handy 1 (nie 3 + 1). Karte weiß, Radius 16, min. 76 px: Kalenderblatt 56 px (Sage; ≤ 14 Tage Haushaltsfarbe mit
  weißer Schrift), Name 600 mit Symbol (gekürzt mit „…“, voller Name im `aria-label`/Tooltip), darunter „Wartung ·
  in 12 Tagen“ / „Garantie endet · …“ / „Kündigen bis · …“. Hover: Rand Beere 45 %, −1 px.
- **Geräte nach Raum** (`devicesByRoom()`): Überschrift-Zeile im Listenkopf-Stil (13 px/700, Raumsymbol in Beere,
  Anzahl gedämpft); Reihenfolge der Räume wie im Formular, „Ohne Raum“, zuletzt „Außer Betrieb“ (Archiv-Symbol).
  Nur ab zwei Gruppen; Verträge bleiben eine Liste.
- **Gerätesymbole** (`deviceIcon`): Spülmaschine, Wasch-/Trockner, Kühl-/Gefrier, Sauger, Heizung/Therme, Ofen/Herd/
  Mikrowelle, Kaffee/Espresso, Handy/Tablet, Werkzeug/Mäher; sonst `device`.
- **Handy-Zeile:** Raster `40px 1fr 16px`, Name volle Breite (keine Trennung mitten im Wort), Status-Marke und
  nächste Frist darunter in einer Zeile.

### Haushalt — Abschluss nach `/ui-taste` (31.10.2026)

- **Kennzahlen** in `household-stats.scss` jetzt grundsätzlich als Filter-Chips (Routinen und Zuhause gleich): 40 px rund,
  Zahl 16/700 + Beschriftung 14 sekundär; Symbol, Hinweis und Pfeil ausgeblendet. Routinen: „N aktive Routinen“, „N heute
  fällig“, „92 % erledigt (4 Wochen)“, „N geteilte Routinen“.
- **Routinen-Liste** (`routines-tab.scss`): Listenform (Symbol · Titel + Rhythmus · Fälligkeit über Serie · Schalter · Menü)
  ab ≤ 1000 px Fensterbreite statt ≤ 760; nur die Handy-Details (Chips wischbar, Sortierung aus) bleiben ≤ 760.
- **Schriftgröße:** im Haushalt `--fs-caption` = 13 px (`household.scss :host`) — Zusatzzeilen, Marken, Zähler, Mengen nie
  unter 13 px.
- **Heute:** Zeit („ca. 45 Min.“) bis 960 px eigene Zeile, 0,75 em, ohne Trennpunkt.
- **Einkaufen** (`shopping-tiles.scss`): ≤ 900 px Listen als umbrechende Pillen (44 px, Symbol 18, Name nowrap, Zähler,
  kein Balken, „Neue Liste“ gestrichelt); Seitenkarte „Einkauf wird zur Ausgabe“ ≤ 900 px aus. Leiste: Hinweis
  „wird zur Ausgabe in Finanzen“ nowrap (≤ 360 px umbrechend), Knopf am Handy „Abschließen“ mit `aria-label` „Einkauf
  abschließen“. Gruppenkopf Spalten `32px 1fr auto 44px 44px` (keine überlappenden Trefferflächen). Listennamen ohne
  Silbentrennung (`hyphens: manual`).

### Organisation — „Dein Tag, Stunde für Stunde“ (31.10.2026)

- **Reiter:** Heute · Kalender · Aufgaben · Notizen. Heute ist Start (`organization.ts`, `OrgTab = 'today' | …`), lädt nur
  die Termine des Tages (`loadToday`); `?tab=` steht nur für die anderen Reiter, alte/unbekannte Werte → Heute.
- **Heute** (`org-today.*`, Rechnungen in `org-day-logic.ts`): Kopfkarte `.day-hero` auf `--organization-accent`
  (Radius 20 mit 8-px-Ecke oben rechts, Text ≥ 93 % Weiß, Titel 28–40 px Display), „Als Nächstes“ und Marken
  (überfällig weiß/rot, freie Zeit dunkler Amber). Raster 1,4fr | 1fr (≤ 960 px eine Spalte). Tageslinie `ol.line`:
  Zeit 44 px · Schiene 2 px · Termin (Kategorie über `--cat` aus `org-common.scss`, Tönung 10 %, Kante 4 px, ≥ 56 px)
  bzw. freie Zeit (gestrichelt 1,5 px, 44 px, Plus in Amber). `dayLine()` zählt frei nur 07:00–22:00 ab jetzt, Lücken
  ≥ 30 Min.; `nextUp()` ≤ 180 Min. als Abstand, sonst Uhrzeit. Aufgaben heute: Kästchen 44 px, überfällige zuerst.
  Einblenden nur per `translateY` (nie Transparenz).
- **Kalender** (`org-calendar.*`): `.week__ev` mit Kategorie-Tönung und 3-px-Kante; `.legend` (8-px-Punkte, 13 px) nur
  bei ≥ 2 Kategorien im Zeitraum; `.cell__dots` (bis 3 Punkte à 6 px, je Kategorie) im Monat am Handy und im
  Tagesstreifen. Handy-Start: seit Planner Phase 05 **Tag** (vorher Woche), am Rechner Woche im Zeitraster.
- **Aufgaben** (`org-tasks.*`, `groupTaskList()` in `organization-logic.ts`): Segment `.group-by` (38 px, weißer
  aktiver Knopf) „Nach Tag · Nach Projekt“, gemerkt unter `4io-org-aufgaben-gruppe` (try/catch); Gruppenkopf `.group-h`
  13 px Versalien mit Anzahl, Überfällig rot `#a12323`. Erledigt-Moment: Haken `tick` 240 ms, Zeile `settle`, nach
  480 ms speichern (reduzierte Bewegung: sofort).
- **Notizen** (`org-notes.*`): `.quick` (56 px, Radius 16, Fokusring in Amber, Speichern-Knopf in Tinte), Suche ab 4
  Notizen, `.board` `repeat(auto-fill, minmax(230px, 1fr))` (≤ 560 px eine Spalte), Karte Radius 16, ≥ 132 px, Hover
  hebt 2 px; angeheftet `--organization-soft`, Stern in Amber. Schnellnotiz: `quickNote()` in der Hülle speichert
  `{ title: '', body, pinned: false }` über die bestehende Notiz-API (Server prüft Länge und Besitz wie bisher).
- **Schrift:** `--fs-caption` im Bereich 13 px (`organization.scss :host`).

### Reisen — „Von hier nach dort“ (31.10.2026)

- **Bordkarte** `trip-pass.*` (`app-trip-pass`, `mode="list" | "detail"`): Fläche `--travel-accent` mit feinem
  135°-Linienmuster (3,5 % Weiß), Radius 22 mit 8-px-Ecke oben rechts, Text ≥ 93 % Weiß. Orte in Display 28–44 px,
  Abrissteil (`.pass__stub`) 44–64 px, Perforation 2 px gestrichelt, Einkerbungen 24 px in `--surface-app`. Marken 32 px
  (`color-mix` 24 % Schwarz), im Detail Knöpfe 36 px mit Pfeil. `container-type: inline-size`; ≤ 620 px Kartenbreite
  Handy-Layout. Rechnungen in `travel-logic.ts`: `placeParts`, `passStub`, `preparation` (gezählt, kein Score).
- **Liste** `trip-list.*`: `.later` `repeat(auto-fill, minmax(250px, 1fr))`, `.later-card` ≥ 150 px, Hover hebt 2 px;
  `.leaf` Kalenderblatt 48 px (klein 40 px, vergangen/abgesagt grau).
- **Übersicht** `trip-overview.*`: Raster 1,5fr | ≥ 280 px (≤ 960 px eine Spalte); `.track` Linie mit 12-px-Punkten,
  `.track__depart` Marke; `.tile-card` mit 56-px-Ring (`conic-gradient` + Maske, Zahl darüber).
- **Planung** `trip-planning.*`: `taskTimeline()` (Überfällig · Vor der Abreise · Unterwegs · Nach der Reise · Ohne
  Datum), `.tl-head`, `.tl-rows` (Schiene 2 px `--travel-soft`, Punkt 10 px), `.tl-depart`.
- **Packliste** `trip-packing.*`: `.cat-tiles` (118 px Mindestbreite, Handy wischbar 104 px), Ring 48 px; `.all-packed`;
  `.groups` ab 1100 px `columns: 2`.
- **Budget** `trip-budget.*`: `.kpis` — DOM-Reihenfolge Gesamtbudget · Ausgegeben · Noch übrig (Rechnung für
  Screenreader), sichtbar „Noch übrig“ per `order: -1` groß vorn; `.stack` 14 px (über Budget: roter Innenrand) +
  `.legend`; Farben `BUDGET_COLOR`; `.exp-day` Tageskopf.
- **Wer schuldet wem** `trip-split.*` (15.11.2026, eigene Komponente im Budget, nur bei > 1 Person): `.people`
  (Saldo `.is-plus` `--success` / `.is-minus` `--accent-hover` / `.is-even` grau – immer mit Wort), `.moves` (Zeilen
  wie `.exp`, 52 px, Haarlinien; `.soft` 44 px, ≤ 520 px volle Breite), `.moves--done`, `.split__done`. Lädt
  `ReisenApi.balances()` neu, sobald sich die Ausgaben ändern. Dialog: `.share-chip` = `.category-chip` mit
  `--c: var(--travel-accent)`.
- **Dialoge** `trip-dialogs.scss` (eigene Datei wegen Stilbudget von `travel.scss`): `.ticket-preview` (sticky),
  `.form-step` mit 24-px-Nummer, `.transport-chip`/`.category-chip` 44 px.
- **Reisekopf ≤ 760 px:** `.heading-icon` aus, `h1` `overflow-wrap: break-word` (in `trip-dialogs.scss`). `.pass__facts`
  setzt den Trennpunkt vor jeden Eintrag und schneidet ihn links per `clip-path` ab.
- **Symbol:** `bus` neu in `shared/ui/icons/app-icon.ts` (gleiche Strichsprache); `transportIcon('BUS')` nutzt es.

- Admin-Panel (15.11.2026, `features/admin/`): Werkzeug-Seite im Stil der Einstellungen (weiße Karten Radius 20, Tinte). Statuskarte mit Punkt 12 px (grün `--success` = verbunden, Bernstein `--warning` = nicht verbunden) und Knopf „GlitchTip öffnen“ (Rand `--border-strong`); fünf Kennzahl-Karten (auto-fit, min. 150 px; Fehlversuche in `--warning`, Sperren in `--danger`, sonst Tinte); links „Anmelde-Ereignisse“ mit Filter-Chips (36 px, gewählt = Tinte gefüllt) und Zeilen 56 px (Symbol 34 px auf `--success-soft`/`--warning-soft`/`--danger-soft`, Person maskiert, IP gekürzt, Uhrzeit rechts bzw. am Handy darunter), rechts „Offene Fehler“ mit Zähler in `--danger`; ab 900 px zweispaltig. Zugangs-Hinweise (Zwei-Faktor fehlt / neu anmelden / kein Zugriff) als ruhige Karte mit Symbol. Kontomenü: eigene Gruppe „Admin-Panel“ mit Schild-Symbol, nur für Admins. Keine neuen Tokens.
- Einstellungen › Profil › Daten herunterladen (15.11.2026): Karte wie „Konto löschen“ (weiß, Radius 20, Rand `--border-subtle`), aber neutral: Titel in `--text-primary`, Knopf weiß mit Rand `--border-strong` und Download-Symbol, 44 px, beim Zusammenstellen „Wird zusammengestellt …“; Erfolg als Statuszeile, Fehler rot mit `role="alert"`. Steht zwischen Profilformular und „Konto löschen“. Keine neuen Tokens.
- Anmelden/Registrieren/Onboarding (Neubau 19.11.2026): `features/login/login.{ts,html,scss}` (eine Komponente, Zustände `form · mfa · link · social-mfa · finishing`), `features/onboarding/onboarding-page.*` + `first-entry.service.ts`. Band `.aside` (Deep Forest, Logo-Farbfelder `.dot--*`, Bereichs-Pillen `.aside__chips`, Beispielansicht `.preview` – am Handy kompakter Kopf statt ausgeblendet), Formularspalte `.panel` (Porzellan mit Punktraster, Formular `.panel__body` als schwebende Karte; am Handy weißes Sheet auf Deep Forest), Google/Apple `.social__btn` (52 px, offizielle Logos als Inline-SVG, Text „Weiter mit …“), Stärke und Passwortregeln als eigene Komponente `shared/ui/password-strength` (auch auf „Neues Passwort“; Regeln aus `shared/utils/password-policy.ts`, gespiegelt in `backend/core/validators.py`), Kästchen `.check`/`.check__box`, Wechsel Anmelden ↔ Konto erstellen `.switch` (zentriert unter dem Hauptknopf, statt oben rechts), „Passwort vergessen?“ `.field__aside` (rechtsbündig unter dem Passwortfeld), Fehlerbox `.alert` (`role=alert`, fokussiert, bewusst ohne `appErrorNotice`-Toast). Onboarding: `.progress`, `.segment` (Sage-Spur), Auswahlzeilen `.area--<bereich>` mit `--c`/`--soft` aus den Bereichs-Tokens, `.chips`, `.created`. Absenden der Code-Formulare über `(submit)` + `preventDefault` (ohne `formGroup` feuert `ngSubmit` nicht). Neues Symbol `eye`. Keine neuen Tokens.
- Stil-Dateien aufgeteilt (15.11.2026): `travel.scss`, `people.css` und `app-shell.scss` lagen über dem Stilbudget von 12 kB; der hintere Teil steht jetzt in `travel-late.scss`, `people-late.css` und `app-shell-late.scss`, direkt danach eingebunden. Optik unverändert (kompiliertes CSS vorher und nachher identisch), Build ohne Warnungen.

### Verknüpfungen sichtbar (31.10.2026)

- **`<app-link-hints [items] [exclude] [max]>`** (`shared/features/connections/link-hints.ts`): Pillen 24 px, Padding 0 9 px,
  Symbol 13 px, Schrift `--fs-meta` 600, Farbe je Bereich (`dom-reisen|finanzen|haushalt|organisation` →
  `--*-soft`/`--*-accent`), `max-width: min(240px, 100%)`, Titel mit Ellipse. Für Screenreader „verknüpft mit …“.
  Daten über `connectionHints(type, ids)` — ein Abruf je Liste.
- **`<app-connections variant="card" heading="…">`**: Karten-Variante (Padding 20/22, Rand `--border-subtle`, Radius
  `--radius-lg`, Titel `--fs-subsection`) für Seiten; Standard bleibt der graue Abschnitt im Dialog.

### Startseite — Vier Antworten, Fortschritt, Idee für heute (31.10.2026)

- Rechnungen in `features/dashboard/dashboard-pulse.ts` (rein, getestet in `dashboard-pulse.spec.ts`): `financeAnswer`
  (heute ausgegeben via `spentOn`, Tagessatz), `householdAnswer`, `organisationAnswer` (nutzt `dayLine`/`nextUp` aus
  `organisation/org-day-logic.ts`; Termine des Tages lädt das Dashboard über `OrganisationApi.events`),
  `travelAnswer` (`preparation`), `progressRings`, `ideaForToday`.
- `app-dash-answers` (`dash-answers.*`): 4 Spalten, ≤ 1100 px 2 × 2; Karte ≥ 150 px (Handy 132), `--a`/`--a-soft` je
  Bereich, Hover hebt 2 px, Einblenden gestaffelt nur per `translateY`.
- `app-dash-progress` (`dash-progress.*`): `container-type: inline-size`, ab 560 px Ringe nebeneinander; Ring =
  `conic-gradient` + Maske, dreht einmal auf (nur Bewegung); „Idee für heute“ gestrichelte Karte.
- Raster `.board`: `'today money' 'pulse soon' 'foryou soon'`, ≤ 1100 px eine Spalte (today · money · pulse · soon ·
  foryou). „Demnächst“: `app-trip-pass` über volle Breite (`.soon__pass`), Haushalt-Frist darunter.

### Abnahme-Korrekturen (31.10.2026)

- `spend-curve.ts`: Ablesewert am heutigen Tag „Bis heute im <Monat>“.
- Tagessatz nur bei ≥ 2 Resttagen (Dashboard `money.left`, Finanzen `daysLeft()`).
- Wortwahl Zeitlücken: „ohne Termin“ / „nichts eingetragen“ (`org-today.html`, `dashboard-pulse.ts`); nie „frei“.
- `travel-logic.ts`: `preparation()` ersetzt durch `packingShare()` (nur Packliste). `trip-pass` ohne
  Vorbereitungsbalken; `trip-list` Balken = Packliste mit Beschriftung `.later-card__bar-label`; `dash-answers`
  Balken nur mit `barLabel`.
- Haushalt `.room__bar` entfällt → `.room__count` („n offene Aufgaben“, Trennlinie oben); `RoomState.fill` entfernt.
- Dashboard ≤ 760 px: `TODAY_ROWS_MOBILE = 3`, `h1` 1.625rem, `.greeting` Abstand `--space-4`.
- Demo: `daysToNext(month, day)` in `demo-travel-api.ts`.
- Nachtrag: `dashboard.ts dayLine` ohne Datum; `.hero__fairbar` ist eine `ul` mit `li` je Person (`flex-grow` = Anzahl,
  `min-width: max-content`, 30 px, abwechselnd `#fff`/`#8f1f3c` und `color-mix(#000 28%, --household-accent)`/`#fff`);
  `link-hints .hint__t` mit `overflow-wrap: anywhere` statt Ellipse; Demo-`allItems` mischt `household().today` ein.
- Datum nur in der Kopfzeile: `uebersicht-tab` (`.hero__date` „Dein Zuhause heute“) und `org-today` (`.day-hero__date`
  „Dein Tag“) ohne `dateLine`.

### Personen & Gruppen und Einstellungen (31.10.2026)

- `people-circle.scss`: `.circle` (Tinte, Text ≥ 93 % Weiß, Schild `#9fe0bd`), `.circle__faces` (Avatare 64/48 px,
  Rand 3 px Tinte, −14 px Überlappung, Einblenden nur per `translateY`), `.shared-chips`/`.shared-chip[data-kind]`
  (28 px, Radius 12, `--travel-*`/`--household-*`). `people.ts circleFacts()` zählt Personen, Familie, geteilte Bereiche.
  `.people-row` Spalten `auto 0.8fr 1.4fr auto`.
- `einstellungen/settings-layout.ts/.scss`: `220px | minmax(0, 720px)`, Navigation sticky (top 24 px), Links 44 px;
  ≤ 960 px eine Spalte, Leiste aus, `.sl__back` an. Neues Symbol `monitor` in `app-icon`.
- `settings.css` (gemeinsam für Profil, Zwei-Faktor, Sitzungen): nur Tokens; `.settings-profile` (Avatar 64 px
  Tinte), `.settings-check` mit `.is-ok` (`--success-soft`), `.is-todo` (`--warning-soft`, Knopf in Tinte), `.is-wait`.
  Kontoschutz-Daten: `currentUser().email_verified`, `MfaApiService.status()`, `AuthService.sessions()` — unbekannt =
  „wird geprüft …“, nie eine Behauptung.
- Profil/Zwei-Faktor/Sitzungen: Blau-Werte (`#164ed0`, `#142143`, `#56627a`, …) durch Tokens ersetzt; kleinste Schrift
  13 px.
- `shared/utils/scroll-lock`: sperrt nur noch `html` (nicht `body` — dessen `height: 100%` schnitt die Seite ab und setzte
  die Scrollposition auf 0). `shared/ui/modal`: erst entsperren, dann Fokus mit `preventScroll` zurückgeben.
- WCAG 2.5.3: kein `aria-label`, das vom sichtbaren Text abweicht — stattdessen `.sr-only`-Zusatz nach dem sichtbaren
  Text (z. B. Kalender `dayRest()`: „26“ + „. Oktober 2026 (Montag), 1 Termin“). Prüfung mit
  `wcag21a`/`wcag21aa` auf allen Bereichsseiten.

### Gemeinsame Kalender (31.10.2026)

- `organisation/org-calendars.*` (`app-org-calendars`): Filter `CalendarFilter = 'all' | 'mine' | id` (Chips 44 px,
  aktiv Tinte, Farbpunkt 10 px), Verwaltungs-Dialog (`app-modal`, max. 560 px, `.sc-card` mit 4-px-Farbkante,
  Mitglieder-Zeilen 44 px, Rolle als natives `select`, Entfernen 44-px-Knopf mit verstecktem Namen).
- `organization.ts`: `calendars`, `calendarFilter`, `visibleEvents` (Filter), `writableCalendars`, `eventReadOnly`,
  `calendarLocked`, `calendarHint`; Formularfeld `calendar` ('' = privat). `modal-form`: leeres `submitLabel` = ohne
  Speichern-Knopf.
- `.cal-tag[data-color]` in `org-common.scss` (Agenda, Heute); `.cal-choice*` und `.ro-event*` in `organization.scss`.
- Demo: `DemoOrganisationApi` mit Kalender „Familie“ (Sophie Besitzerin, Max „Kann bearbeiten“) und zwei gemeinsamen
  Terminen; `DemoContactsApiService` teilt „Familie“ mit Max und bietet ihn Lena an.
- Kalenderfreigabe (wie Outlook): Filter-Chip „Kalender von …“ (`CalendarFilter` `p<id>`, Initiale 22 px statt
  Farbpunkt, Farbe Schiefer); Verwaltungs-Dialog heißt „Kalender teilen“ mit Karten „Dein Kalender“ (Freigaben mit
  Rolle als `select`, Beenden-Knopf, „Person freigeben“ mit Personen- und Rollen-Chips) und „Für dich freigegeben“
  (Entfernen), danach Zwischentitel `.sc-section` „Gemeinsame Kalender für Gruppen“. Bedienelemente einer Zeile in
  `.sc-ctrl` (bricht als Gruppe rechtsbündig um, Namen brechen nie mitten im Wort). Termin-Dialog: „Wer sieht den
  Termin?“ (🔒 Nur ich · Gruppen-Kalender · Personen-Chips mit Initiale `.cal-choice__avatar`, mehrfach wählbar),
  Hinweis `aria-live`. Fremde freigegebene Termine: Marke „Kalender von …“ (Schiefer) und Nur-Ansehen-Ansicht.
  Demo: Sophies Kalender für Max freigegeben („Badminton“ geteilt), Lenas Kalender für Sophie („Lenas Umzug“).
- Tagesblatt `organisation/org-day-sheet.*` (`app-org-day-sheet`, `app-modal`): Kopf mit 44-px-Symbol, Zeilen
  `.ds__row` (76 px Zeit | Text | Pfeil, min. 60 px), `.ds__add` (48 px, gestrichelt, `--organization-soft`). Steuerung in
  `organization.ts`: `daySheet`, `openOnDay` (mit Terminen → Tagesblatt, sonst Dialog), `fromSheetOpen`/`fromSheetAdd`,
  `editorClosed` kehrt zum Tagesblatt zurück. Woche: `.week__col` als Flex-Spalte, `.week__add` füllt den Rest
  (min. 44 px). Demo-Annehmen: `.sc-link--demo` (Kalender) und `.shared-chip--demo` (Personen & Gruppen), nur bei
  `DEMO_MODE`; offene Einladungen neben Geteiltem: `.shared-chip--pending` (gestrichelt).
- Datums-/Uhrzeitauswahl: `aria-labelledby` = Beschriftung + Wert-Span (`dp-text-n`/`tp-text-n`), bei Teil-Feldern
  `aria-label` „Feld – Teil, Wert“.
- Kündigungsfrist im Vertragsdialog (02.11.2026, `haushalt/home-tab.*`): `.field-row.notice-field` (immer 2 Spalten,
  `align-items: end`) mit `app-field` „Kündigungsfrist“ und `app-select` (Einheit, `aria-labelledby` auf versteckten
  Text „Einheit der Kündigungsfrist“, `.sr-only`); `.notice-renewal` (min. 44 px) für „Verlängert sich automatisch“.
  Logik: `vertraege-logic.cancellationDeadline(end, days, months)` und `noticeLabel(days, months)`, dieselbe Regel wie
  backend `haushalt/services.cancellation_deadline`.
- Vertrag/Gerät-Felder (02.11.2026, `haushalt/home-tab.*`): Signale `formNextCost`/`formNextFrom`, `formLead`
  (`LEAD_OPTIONS`), `formLastMaintenance`/`formSerial`; `setMaintenanceBasis(last, interval)` setzt „Nächste Wartung“ =
  `addMonthsIso(last, interval)`. Anzeige `leadLabel`, `moneyLabel` (`contracts-logic.ts`). Regeln gespiegelt in
  `shared/features/connections/auto-link-rules.ts`: `costOn(c, day)`, `contractLeadDay(c, day)`; Demo `applyDuePrice` und
  Kalender-Eintrag `contract-lead:{id}`. „Erinnern“ steht mit der Checkbox in einer `.field-row` (`.check-field`).
- Beta-Feedback (04.11.2026): `shared/features/beta-feedback/beta-feedback-dialog.*` (`app-beta-feedback-dialog`, Eingaben `open`,
  `areas`, `tasks`, `area`; `reset()` beim Öffnen), Dienst `beta-feedback.service.ts` (GET Schalter/Listen, POST
  senden; kein Lesen). Umschalter `.bf-option` (44 px, `aria-pressed`, `--border-control`, gewählt `--brand-primary`),
  Fragen als `fieldset.bf-scale` mit `legend`. Kontomenü: `AppShell.betaInfo` (einmal beim ersten Öffnen),
  `.beta-mark`. `app-modal-form`: leeres `cancelLabel` blendet „Abbrechen“ aus.
- Testversion GitHub Pages (06.11.2026): `core/demo-only.ts` (`DEMO_ONLY` aus `environment.pages.ts`); Komponenten
  blenden Wege zu Anmeldung/Registrierung mit `@if (!demoOnly)` aus. Schriftpfad `/fonts/…` setzt
  `scripts/build-pages.mjs` auf den Unterordner. Vor dem Livegang entfernen (`docs/GITHUB_PAGES_DEMO.md`).
- Finanzen › Ordnerstruktur (06.11.2026, Umbau ohne Änderung an Optik und Verhalten — pixelgleich geprüft):
  `features/finance/` = Rahmen `private-finance.*` (Kopf, Reiter, Monatsladen, Formular-Zustand, Import, Meldungen); der
  gemeinsame Dialog Transaktion/Budget/Sparziel ist seit 07.11.2026 `editor/finance-editor.*` (Formular-Ansicht,
  Warnungen, neue Kategorie, Verbindungen, Speichern/Löschen; `open()` bleibt im Rahmen und setzt über
  `resetLinks()` den Verbindungs-Baustein zurück) + `finance-context.ts` (Token `FINANCE_CONTEXT`, Typen `FinanceTab`/`ListRow`/…).
  Reiter als eigene Komponenten: `overview/finance-overview-tab.*` (mit `finance-period.*`, `finance-periods.ts`),
  `transactions/finance-transactions-tab.*` (mit Kontoauszug-Import), `budgets/finance-budgets-tab.*` (mit
  `budget-year-card`, `budget-timeline`, `category-manager`), `goals/finance-goals-tab.*`; Datumsauswahl
  `shared/finance-date-nav.*` (`display: contents`, Varianten `in-period`/`in-toolbar`). Daten in `data/` (APIs, Demo,
  Datenquellen, Zustand), Berechnungen in `shared/finance-tabs.ts`/`finance-overview.ts`. Stile je Komponente in fester
  Reihenfolge: `shared/finance-charts.scss` → `shared/finance-blocks.scss` → `shared/_fin-look.scss` →
  `shared/finance-blocks-late.scss` → eigene Datei (so bleibt die Kaskade wie vorher; jede Datei unter 12 kB). Die
  Reiter lesen Zustand und Aktionen über `inject(FINANCE_CONTEXT)` (Signale, keine Kopien). Typografie des Seiten-
  Layouts (`.domain-page small` …) gilt in den Reitern über `:host-context(.domain-page)`.

- **Startleitfäden (21.11.2026):** gemeinsamer Baustein `shared/features/start-guide/start-guide.{ts,html,scss}` (`app-start-guide`,
  Eingaben `area`, `heading`, `intro`, `steps: GuideStep[]`, `demoPath`; Ausgaben `pick`, `alt`, `hide`; Farbe über
  `--c`/`--soft` aus den Bereichs-Tokens) und `start-overview` (`app-start-overview`, Startseite, ersetzt „Erste Schritte“
  samt `.steps`-Stilen in `dashboard-side.scss`). Stand und „ausgeblendet“ über `core/onboarding/guide.service.ts`
  (`GET/PUT /api/v1/onboarding/guide/`, Backend `core/onboarding_views.py`, Feld `OnboardingProfile.dismissed_guides`).
  Finanzen nutzt weiter die eigenen Monatsdaten (`startSteps`), nur die Darstellung ist gemeinsam; die alten
  `.start*`-Stile in Finanzen sind entfernt. Einstellungen: Gruppe `#leitfaeden` mit `.settings-row__action`
  („Einblenden“); Startseite: `moneyCoveredByStart()` blendet die Finanzen-Karte für neue Konten aus. Keine neuen Tokens.

- **Haken und Schalter (21.11.2026):** zentral in `shared/ui/form/choice-controls.css` (in `angular.json › styles`).
  `input[type=checkbox]` = runder Haken, `input[type=checkbox][role=switch]` = Schalter; Farbe je Bereich über
  `--check-color`. Entfernt: eigene Kästchen/Schalter in `login.scss` (`.check__box`), `finance-blocks.scss`,
  `organization.scss` (`.switch`, `.checkbox-row`), `org-household-tasks.scss` (`.hh__toggle`), `auto-links.scss`
  (`.al__toggle`), `household-common.scss`, `trip-packing.scss`, `trip-planning.scss`, `travel-late.scss`
  (`.suggest__row input`), `mfa-setup.css`. Listen-Abhakknöpfe (`.box`, `.check__ring`) mit `border-radius: 50%`.

- **Reiter (21.11.2026):** `private-finance.html`, `organization.html`, `travel.html` von `<nav>` + `aria-current` auf
  `role="tablist"`/`tab`/`tabpanel` (Panels `#fin-panel`, `#org-panel`, `#reisen-panel`); Stile hängen jetzt an
  `.tabs [aria-selected='true']`. Reisen: `.later-card--new` entfernt. Kalender: `.cal-filter.fade-start/.fade-end`
  (`org-calendars.ts › updateFade`, ResizeObserver).
- **Entwicklungsserver ohne Vorrendern (21.11.2026):** `angular.json` › `development` und `fullstack` mit
  `"server": false` — `ng serve` liefert unter / die App-Hülle, damit Angemeldete nicht kurz die Landingpage sehen
  (wie in Produktion: nginx gibt mit Cookie `4io_signed_in` `index.csr.html` aus). Die Browser-Tests laufen mit der
  neuen Konfiguration `e2e` (mit Vorrendern wie Produktion). Produktions-Build unverändert: `index.html` vorgerendert,
  `index.csr.html` ohne Landingpage-Inhalt (geprüft).

- **Nur noch runde Haken (21.11.2026):** `choice-controls.css` kennt keine Schalter mehr (`role="switch"` und
  `.switch-row` entfernt); alle Ein/Aus-Optionen nutzen `input[type=checkbox]` in `.check-row` (Haken links,
  `flex-shrink: 0`, damit der Hinweis in scrollbaren Dialogen nicht abgeschnitten wird). Routinen: Schalter-Spalte
  entfernt (`.switch`, `.row__status`, Spalte „Status“), Pausieren nur noch über das Zeilenmenü.
- **Ordnerstruktur der Bereiche (21.11.2026):** Haushalt, Organisation und Reisen wie Finanzen gegliedert — ein
  Unterordner je Reiter, `data/`, `shared/` (Regeln: docs/ARCHITECTURE.md › Bereichsordner). Stile und Komponenten
  unverändert, nur verschoben; `finance-periods` und `aufgaben-logic` liegen jetzt im jeweiligen `shared/`.

- **Audit-Punkte F1, F2, F4, R1, H2 (21.11.2026, nur Frontend, keine API- oder Datenbankänderung):**
  - F1: Logik in `features/finance/shared/category-suggestion.ts` (`suggestCategory`, `keyWord`, `prefillImportCategories`,
    Tests daneben). Gleicher Text (ohne Groß-/Kleinschreibung) zählt zuerst, sonst das erste aussagekräftige Wort
    (Füllwörter wie „SEPA“, „Lastschrift“, „PayPal“ übersprungen); häufigste Kategorie gewinnt, bei Gleichstand die zuletzt
    benutzte; „Sonstiges“ nie. Dialog `editor/finance-editor`: Feld „Wofür?“ (`#booking-note`) vor den Chips, neue Klasse
    `.suggest-note` / `.suggest-note__apply` in `finance-editor.scss`; Vorauswahl nur bei neuer Buchung, nach eigenem Tippen
    und ohne selbst gewählte Kategorie (`noteTyped`, `categoryPicked`). Import: `FinanceImportDialog` bekommt
    `[history]`/`[categories]`, das Backend ordnet Namen wie bisher per `casefold` zu.
  - F2: `finance-editor.html` blendet `.check-row` „Kommt jeden Monat wieder“ bei Einnahmen aus; `save()` sendet bei
    Einnahmen den bisherigen Wert der Buchung (neu: `false`).
  - F4: `budgets/finance-budgets-tab` — `app-term-hint` an „Kategorie-Budgets“ und „Geplant“ (`plannedHint` aus dem
    Kontext), neue Zeile `.cat-allocation` (`.is-over`) aus `allocation()`.
  - R1: `travel/shared/travel-logic.ts` — `URGENT_DAYS = 2`, `isUrgent`, `urgentTasks`; `dueLabel` kennt „Morgen“ und
    „Übermorgen“ (urgent). `TripPass` hat die Eingabe `tasksUrgent` (Marke `.pass__chip.is-strong`), `TripOverview` reicht
    `urgentCount()` durch. Test `shared/trip-pass.spec.ts`.
  - H2: `household/home/home-templates.ts` (`HOME_TEMPLATES`, `templatesFor`); `home-tab` mit `templates()`,
    `applyTemplate()`, `openTemplate()`, `activeTemplate`; neue Klassen `.templates`, `.templates__chips(--empty)`,
    `.templates__chip`, `.templates__hint` in `home-tab.scss`. Keine neuen Tokens.

- **Audit-Schwächen, zweite Runde (22.11.2026):**
  - F3: `finance/overview/finance-period` – `expanded`, `showSwitch()`, `expand()`; neue Klasse `.period-more`. Browser-Tests
    klicken zuerst „Anderer Zeitraum“.
  - O2/R4: `dashboard.ts › liveRows` nimmt `reisen.tasks` aus `GET /api/v1/today/` (neu: `backend/connections/today.py`,
    Typ `TodayTripTask`).
  - R2: `travel/packing/trip-packing` – Eingabe `copySources`, Ausgabe `copyFrom`, Klassen `.copy`, `.copy__list`,
    `.copy__item`; `travel.ts › copySources()`, `openCopyPacking()`, `smartSetupSource` (Kopf/Basis des Vorschlags-Dialogs).
  - Ü1: `shared/ui/save-feedback` – Eingabe `actionLabel`, Ausgabe `action`, Klasse `.toast__action`; Typen `Feedback`,
    `FeedbackAction`, `feedbackText()`, `feedbackAction()`. Container schließen die Meldung und führen dann die Aktion aus
    (`runNoticeAction`, `runSaveAction`).
  - H1: `household/shared/tasks-logic.ts › notYetCompletable`, `EARLY_DAYS = 2` (in `tasks-tab`, `routines-tab`).
  - H3: `household/tasks/task-form` – `moreOpen`, `moreSummary()`, neue Datei `task-form.scss` (`.more-toggle`, `.more`).
  - H4: Ansichtsname `Routinen` (Schlüssel bleibt `wiederkehrend` für die Adresse `?ansicht=`).
  - O4: `shared/features/global-search/` (Komponente + Service), siehe docs/GLOBAL_SEARCH.md.
  - R3: Verbindungsart `TRIP_FINANCE` in `auto-links*.ts`, `auto-link-rules.ts › tripFinance`, Demo
    `activeTripFinance()`; `PlannedItem.kind` kennt `'TRIP'`.
  - O1: `features/profile` – `reminderOptions`, `reminder`; `AuthUser.reminder_email`.
  - O3: `organization/calendar/org-subscriptions.{ts,html,scss}`, `OrganisationApi.subscriptions/subscribe/
    refreshSubscription/unsubscribe/subscribedEvents`, `PersonalEvent.subscription`; Abo-Termine als
    `subscribedEvents` in `organization.ts`. Keine neuen Tokens.

- **Dritte Runde (22.11.2026):**
  - Dunkelmodus: `shared/styles/theme-dark.css` (in `angular.json › styles`), `core/theme/theme.service.ts` (`ThemeService`, Wahl in
    `localStorage › 4io-darstellung`, `data-theme` an `<html>`, Routen mit `data.theme = 'light'` bleiben hell.
    Seit 29.11.2026 ist Dunkel der Standard ohne gespeicherte Wahl. Alle drei Optionen werden explizit gespeichert),
    Einstellungen-Gruppe `#darstellung` (`.settings-theme`, `.settings-theme__option`). Neue Tokens: `--text-link`,
    `--text-link-hover`, `--chart-red|blue|amber|green` (+ `-soft`), `--chart-track`; `:root { color-scheme: light }` als
    Grundlage für `light-dark()`. Bereiche: `--accent` = `--*-fill` (Flächen), `--text-link` = `--*-accent` (Text).
    Start-Leitfaden und Onboarding: `--c` (Text) und `--c-fill` (Flächen). Neues Symbol `moon`.
  - Offline: `core/offline/offline-keys.ts`, `features/household/shared/offline-shopping.ts`, Klasse `.offline-note`
    (`shopping-offline.scss`), Seite `features/offline/offline-page` (`/offline`), Service Worker (`ngsw-config.json`,
    nur App-Dateien, nie API-Antworten).
  - Wer sieht was: `features/sharing/sharing.{ts,html,css}` (`.share-card`, `.share-who`, `.share-rows`, `.share-rules`,
    `.share-link`, `.share-note`), Route `/einstellungen/freigaben`, Eintrag in `settings-layout`.
  - Entfernt (F5): `layout/sidebar-nav/*`, `finance/data/finance-api.service.ts`, `finance-state.service.ts`,
    `finance-data-provider.ts`, `real-/demo-finance-data-provider.ts`, `demo-insights.ts`.
  - Dunkelmodus geprüft (22.11.2026): `e2e/dark-mode-a11y.spec.ts` – axe-core WCAG 2.0–2.2 A/AA auf 21 Seiten und 5 Dialogen,
    je 390 und 1440 px, ohne Befund. Dabei behoben (galt teils auch hell): Kopfkarten-Texte auf Farbflächen wieder
    weiß, Chips mischen Schwarz in die Füllfarbe statt in die Textfarbe, `--accent-hover` nie als Schriftfarbe,
    Kalendermarke „Schiefer“ kontrastreicher, und WCAG 2.5.3 „Label in Name“ im Budget-Reiter (Kategorie-Zeilen,
    „Geplant“, Monatssäulen der Jahreskarte: sichtbarer Text zuerst, Zusatzinfo als `.sr-only`).

- **Bordkarten, Schritt 1 (22.11.2026, `docs/BORDKARTE_KONZEPT.md`):**
  - `features/travel/shared/boarding/boarding-passes.*` (`app-boarding-passes`, Karte in der Reise-Übersicht: `.bp__list`,
    `.bp__item`, `.bp__add` = Datei-Knopf mit unsichtbarem `<input type=file>` darüber, `.bp__msg` als `role=status`).
  - `features/travel/shared/boarding/boarding-pass-view.*` (`app-boarding-pass-view`, Vollbild-Dialog `.bpv`, Karte `.pass`
    mit `.pass__route`, `.pass__facts`, `.pass__perf`, `.pass__code`, `.pass__foot`; Fokus bleibt im Dialog, Escape
    schließt, Wake Lock wo verfügbar). Code mit `bwip-js` (MIT, lazy über `import('bwip-js/browser')`, eigener Chunk,
    vom Service Worker für offline mit vorgeladen); Fläche des Codes immer `#fff`/`#000`.
  - Logik: `features/travel/shared/boarding-logic.ts` (Typ `BoardingPass`, `parseBcbp` wie `backend/reisen/boarding.py`,
    `DETECTOR_FORMATS`, `BWIP_FORMATS`), Offline-Kopie `boarding-offline.ts` (Schlüssel `OFFLINE_BOARDING_KEY` in
    `core/offline/offline-keys.ts`, gelöscht durch `clearOfflineData`). Screenshot zuerst über den Browser-
    `BarcodeDetector` (Chrome/Android/macOS); fehlt er (Safari, Firefox) oder findet nichts, liest der Server
    (`reisen/boarding.py › read_code`, zxing-cpp). PDFs immer über den Server (pypdfium2). Datei-Auswahl nimmt
    `.pkpass`, `.pdf` und Bilder.
  - Demo: Beispielkarte im Sommerurlaub (Sophie, „Beispiel-Airline“ XY 1234, DUS → VRN); `.pkpass`, PDF und
    Screenshots ohne BarcodeDetector mit Hinweis „Die Demo hat keinen Server …“.
  - Geprüft: `e2e/boarding-pass.spec.ts` (Chromium + Mobile Safari, axe WCAG 2.2 AA hell/dunkel, 390/1440 px). Keine
    neuen Tokens; Symbole `ticket`, `travel`, `sun`, `trash`, `arrow-left` vorhanden.

- **UX-Audit Finanzen (29.11.2026):** Muster für schmale Karten sind **Container-Abfragen** statt Bildschirmbreiten
  (`.limits`, Sparziel-Liste der Übersicht, `.goals-board`): Eine Karte stapelt ihre Zeilen nach eigener Breite, so
  bricht nichts in Seitenspalten oder neben der Seitenleiste (768 px). Bereichsreiter am Handy: `flex: 1 0 auto;
  min-width: max-content` (nie überlappen), Kurzform über `.tab-label--short`, gewählter Reiter wird per
  `afterNextRender` in die Leiste gescrollt. `app-status-label` bricht nie um (`white-space: nowrap`). Umschalter mit
  `aria-pressed` behalten ihren Namen. Bericht und Screenshots: `docs/audits/FINANZEN_V1_UX_AUDIT_2026-11-29.md`.

### Finanzen im Alltag (29.11.2026)

Die Monatsübersicht beginnt mit dem Budgetrest, der nächsten anstehenden Zahlung und maximal drei Buchungen.
Monatskennzahlen und Diagramme folgen danach. In der Budgetkarte stehen Einnahmen, Ausgaben und Sparen
in einer gemeinsamen Zeile. Buchungen und Verträge erhalten feine Trennlinien. Der Bereich nutzt weiterhin
die Evergreen-Flächen und denselben Akzent in Navigation und Aktionen. Transaktionen und Verträge beginnen mit
Suche und Liste. Sprunglinks fokussieren die Budgetabschnitte. Jede Sparzielkarte besitzt eine eigene Aktion,
die das Sparbuch auf das entsprechende Ziel einstellt und fokussiert.

## Reisen V2 Stufe 0: Kontrast und Tokens (30.11.2026)

- **Kontrastfehler behoben:** Hauptknöpfe der Reise-Reiter (`shared/trip-common.scss` `.primary`, Schnell-Eingabe in
  Planung und Packliste) lagen auf `--travel-accent` (Textfarbe, im Dunkelmodus `#6cc3e0`) mit weißer Schrift, Kontrast
  1,99:1. Jetzt liegen sie auf `--travel-fill` mit `--travel-on`: 5,84:1 im Dunkelmodus (gemessen), hell unverändert.
- **Keine festen Farbwerte mehr in `features/travel`:** rund 120 Hex-, `light-dark()`- und `rgb()`-Werte durch
  semantische Tokens ersetzt (`--success(-soft)`, `--warning(-soft)`, `--info(-soft)`, `--error`, `--border-subtle/
  -default/-strong/-disabled`, `--surface-sunken/-disabled`, `--chart-track`, `--text-secondary/-disabled/-link`,
  `--travel-soft/-fill/-on`, `--shadow-subtle/-raised`, neu `--travel-fill-hover/-deep/-deeper`, `docs/DESIGN_TOKENS.md`).
  Budgetkategorien (`BUDGET_COLOR`) zeigen auf Tokens: Unterkunft `--travel-fill`, Transport `--chart-blue`, Essen
  `--chart-amber`, Aktivitäten `--chart-green`, Shopping `--organization-accent` (nicht Rot – Rot heißt „über Budget“),
  Sonstiges `--text-secondary`, Reserve `--border-strong`; damit haben sie erstmals Dunkelvarianten.
- **Bewusste Ausnahmen:** Codefläche der Bordkarte reines Weiß/Schwarz in beiden Modi (Scanner am Gate), Masken
  (`mask: radial-gradient(… #000 …)`) sind Alpha, keine Farbe.
- Die Travel-Farbwelt (Primary `#126F9C`, Accent `#249BD1`, Flächen, `docs/SECTION_IDENTITY.md` › Travel Editorial)
  ist freigegeben, aber noch **nicht** umgesetzt (Stufe 1). Optisch ändern sich in Stufe 0 nur Nuancen: einige
  Blautöne aus der Zeit vor den Tokens werden zu Bereichs-Tönung bzw. neutralen Rändern.

## Reisen V2 Stufe 1: Travel Editorial und Vorbereitung (30.11.2026)

- **Farbwelt (E1):** Reise-Primitiven Primary `#126F9C` (Text, Knöpfe, Navigation), Soft Sky `#E8F5FC`, neu Accent
  `#249BD1` als `--travel-graphic` für Balken und Fortschrittsringe (nie Text). Dunkel: Ink `#6CC0EA`, Fill `#126F9C`,
  Tönung `#163040`. Das blaue Logo-Element (`#2197BE`) bleibt. Werte und Kontraste: `docs/DESIGN_TOKENS.md`. Landing,
  Tile-Footer, Verbindungshinweise und Animated Beam nutzen den neuen Primary-Wert.
- **Bereichsflächen (E2):** `<app-travel-editorial-theme />` (ungekapselt, nur `.reisen-page` und die Reise-Dialoge,
  Muster Finance Evergreen) setzt im Reise-Inhalt Cloud als Grund, weiße Karten, Reise-Tinte als Text, Haarlinien
  `#DFE7ED`, kühle Spuren (`--surface-pressed` = Border-Fläche, Hover/eingelassen = Cloud) und einen zweischichtigen
  Kartenschatten (`--travel-card-shadow`, in `shared/trip-common.scss` `.card`). Dunkel: Ozean-Flächen
  `#0C1A24`/`#10222F`/`#163040`, Text `#E7EFF5`/`#A9BCCB`. Shell, Navigation, Schriften, Fokus und Feldränder bleiben
  global.
- **Bordkarte in Deep Ocean:** `app-trip-pass`, Live-Bordkarte im Reise-Dialog und Vollbild-Bordkarte nutzen in Reisen
  `--travel-hero-bg` (`#12394E`, Weiß 12,2:1), Abriss `--travel-hero-deep`; außerhalb von Reisen (Startseite) bleibt die
  Reise-Füllfarbe.
- **Reiter „Vorbereitung“:** vier Reiter statt fünf (Übersicht · Ablauf · Vorbereitung · Budget). Darin
  `app-segmented` „Aufgaben | Packliste“ (`.prep-switch`); die Ansichten und Adressen `?tab=planung|packliste`
  bleiben, `?tab=vorbereitung` öffnet die Aufgaben. Pfeiltasten wandern über die vier Reiter.
- Fotos (E3) kommen mit den Titelbildern (Stufe 2+); bis dahin keine Bildflächen.

## Reisen V2 Stufe 2: Buchungen und Ortszeit (01.12.2026)

- **Reiter „Buchungen“** (`features/travel/bookings/trip-bookings.*`): Karte mit Kopf „Buchungen“ + Hauptaktion
  „+ Buchung“; Gruppen je Art als kleine Großbuchstaben-Überschrift mit Symbol (bed, travel, train, car, bus, ticket,
  map-pin); jede Buchung als Zeile mit Haarlinie: Titel (bei Fahrten „FRA → HND“), `status`-Pille (Geplant grau,
  Gebucht blau, Bestätigt grün, Storniert rot + durchgestrichen), „Nur ich“ mit Schloss, Tag und Spanne in Ortszeit
  („13:25 – 08:10 GMT+9 +1“), Anbieter · Adresse · Kosten, Buchungsnummer gekürzt in Tabellenziffern mit Link
  „Anzeigen/Verbergen“, Lücken in `--warning` mit info-Symbol. Bisherige Unterkunft als gestrichelte Zeile mit
  „In Buchung umwandeln“ (am Handy darunter, volle Breite).
- **Buchungsdialog** (`bookings/booking-editor.*`): Art als Chips (wie Programmpunkt), danach nur die Felder dieser
  Art; Zeitzonen über `app-select` mit allen IANA-Zonen („Asia/Tokyo · GMT+9“, Gerätezone zuerst); Zeilen am Handy
  untereinander. Buchungsnummer ohne Anzeige des gespeicherten Werts (nur Kürzel im Hinweis).
- **Ablauf:** abgeleitete Einträge tragen die Marke „Buchung“ (`--travel-soft` / `--text-link`, Pille, nur Zusatz zum
  Text); Uhrzeiten anderer Zonen mit Kürzel.
- Reise-Dialog: „Zeitzone am Ziel“ unter „Wohin?“; Programmpunkt-Dialog zeigt „Ortszeit …“ als Hinweis am Tag.
- Travel-Editorial-Flächen gelten jetzt für alle Dialoge in Reisen (Selektor `app-reisen app-modal-form`).

## Reisen V2 Stufe 3: Flugkarte, Flugseite, Untermenü (01.12.2026)

- **Flugkarte** (`features/travel/shared/flight-card/`): Karte mit Haarlinie und Travel-Schatten; oben Kleinzeile
  „HINFLUG · XY 1234 · BEISPIEL-AIRLINE“ (Großbuchstaben, sekundär), Status-Pille, „Nur ich“; groß die Strecke
  „DUS ··· ✈ ··· VRN“ (Display-Schrift 28–36 px, gestrichelte Linie in `--border-strong`, Flugzeug-Symbol in
  `--text-link` auf Kartenfläche – kein 3D, keine Illustration); Tag und Spanne in Ortszeit; Faktenzeile Terminal ·
  Gate · Sitz · Klasse (fehlend kursiv „fehlt“/„folgt“ in Sekundärfarbe); Fuß mit Check-in-Zeile (offen in
  `--success`, ohne Eintrag der Hinweis „Check-in-Frist nicht hinterlegt – … bitte bei der Airline prüfen“) und
  Knopf „Bordkarte“ (Füllfläche, 44 px).
- **Seite „Flüge & Bordkarten“**: Seitentitel mit Unterzeile, Untermenü, „Deine Flüge“ mit „+ Flug erfassen“, Reise-
  Auswahl (`app-select`), Flugkarten, darunter die Bordkarten-Karte, „Flugarchiv“ als aufklappbare Karte (`details`)
  mit Jahresgruppen.
- **Untermenü Reisen**: Seitenleiste ≥ 1101 px eingerückt (16-px-Symbole, 36 px hoch, linke Haarlinie), sonst
  Reiterleiste `app-travel-subnav` (Spur `--surface-pressed`, aktive Seite weiß mit leichtem Schatten, 40 px,
  waagerecht scrollbar). Bisher nur Reisen; das Muster ist für andere Bereiche wiederverwendbar.
- **Bordkarte ohne Flug**: leise Fläche (`--travel-soft`) mit Frage „Als Flug übernehmen?“, Hauptknopf und Link
  „Nicht jetzt“.

## Reisen V2 Stufe 4: Dokumente und Vorlagen (02.12.2026)

- **Dokumentliste** (`features/travel/shared/document-list/`): Zeilen mit Symbol-Kachel (40 px, `--travel-soft`), Name,
  Art (eigene Bezeichnung zuerst), Gültigkeit in Worten (rot = abgelaufen/vor Reiseende, bernstein = bald/3-Monats-
  Hinweis, sonst sekundär), Sichtbarkeit („Nur ich“ mit Schloss, „Für Mitreisende“, „Von Mitreisenden geteilt“), Knopf
  „Öffnen“ (Schloss-Symbol bei verschlüsselten Scans) und Bearbeiten nur bei eigenen.
- **Dokumentdialog** (`shared/document-editor/`): Art als Chips, Name, eigene Bezeichnung, Reise (auf der Seite), „Gültig
  bis“, Ausstellerland bei Ausweis/Visum, gestrichelte Dateiauswahl „PDF oder Foto wählen“; bei Ausweis/Visum der
  Schloss-Hinweis „Für die Erinnerung genügen Name und Ablaufdatum – ein Scan ist nicht nötig …“; „Wer sieht das
  Dokument?“ nur, wo Teilen erlaubt ist.
- **Eigene Vorlagen** (`shared/template-menu.ts`): Link „Eigene Vorlagen“ öffnet eine Fläche mit der Liste und „Aktuelle
  Liste als Vorlage speichern“ (Feld + Knopf); anwenden über den Vorschlagsdialog mit Kopf „Vorlage „…““.
- **Seite „Dokumente & Checklisten“**: „Bitte prüfen“ zuerst, dann reiseunabhängig und je Reise, Speicherbalken, Karte
  „Eigene Vorlagen“ (umbenennen inline, löschen in Fehlerfarbe).
- **Reiterleiste am Handy:** sechs Reiter füllen die Breite, wo sie passen, sonst wischbar (`min-width: max-content`
  statt Stauchen); der aktive Reiter scrollt beim Öffnen ins Bild.

## Reisen V2 Stufe 5: Entdecken (02.12.2026)

- **Ideenkarte** (`features/travel/discover/`): Bildfläche 16:10 – eigenes Foto (`object-fit: cover`) oder ruhige Fläche
  in `--travel-hero-bg` (Deep Ocean) mit Art-Symbol und Ort/Titel in Display-Schrift, unten links; darunter Kleinzeile
  „REISEZIEL · NATUR“, Titel, Ort/Land und „Wann passt es?“ mit Symbol, Notiz (3 Zeilen), Link als Host mit
  Extern-Symbol, „In Reise „…““ in Linkfarbe, Aktion „Reise daraus planen“ bzw. „In Reise übernehmen“ (Tönungsfläche)
  und Bearbeiten. Raster `auto-fill, minmax(260px, 1fr)`, am Handy zwei Spalten. Keine Stock-/KI-Bilder (E3).
- Filter als `app-segmented` (Alle · Natur · Städte · Kultur · Erholung · In Reisen).
- Ideen-Dialog: Art- und Kategorie-Chips, Ort | Land, eigene Kategorie, „Wann passt es?“, Link mit Hinweis „Wird nur
  gespeichert – Lumiknot ruft die Seite nicht ab“, Notiz, gestrichelte Fotoauswahl mit Datenschutz-Satz.
- Übernahme-Dialog: Satz, was entsteht („als Programmpunkt im Ablauf“ / „als geplante Unterkunft …“), Reise, Tag |
  Uhrzeit; Bestätigung mit „Übernehmen“.

## Reisen V2 Stufe 6: Übersicht und „Unterwegs“ im Haushalt (02.12.2026)

- **Reisen › Übersicht** (`features/travel/home/`): eine Spalte, Abstand 16 px. Oben die bestehende Bordkarte
  (`app-trip-pass`, Deep Ocean) der Fokus-Reise; ohne Reise eine weiße Karte mit Reise-Symbol, Satz und den Knöpfen
  „Reise erstellen“ (primär) und „Entdecken“. Darunter Zeilenkarten im Muster von Haushalt › Demnächst: 40-px-Kachel
  (Radius md), fetter Titel, kleine Zeile, Pfeil rechts, mindestens 56 px hoch, Haarlinie dazwischen. In „Braucht deine
  Aufmerksamkeit“ ist die Kachel gelb (`--warning-soft`/`--warning`) bzw. rot (`--error-soft`/`--error`), sonst in der
  Reisefarbe (`--travel-soft`). „Vorbereitung“ | „Budget & Sparen“ nebeneinander ab 861 px: Zeilen mit Label, Wert rechts
  und 6-px-Balken (fertig grün, über Budget rot); in „Budget & Sparen“ zwei Blöcke mit Kleinüberschrift in Versalien
  („REISEBUDGET“, „GESPART“), Betrag in Abschnittsgröße. Flüge als `app-flight-card` mit Reisename. Schnellzugriff: vier
  48-px-Kacheln mit Rand und Symbol in Reisefarbe, am Handy (≤ 760 px) drei gestapelte Kacheln, „Reise erstellen“
  übernimmt dort der schwebende Knopf.
- **Untermenü Reisen**: neu „Übersicht“ (Haus-Symbol) vorn, „Meine Reisen“ zeigt auf `/reisen/meine-reisen`.
- **Haushalt › Heute › Unterwegs**: nur wenn jemand seine Abwesenheit teilt; volle Breite zwischen „Heute fällig“ und
  „Demnächst | Einkauf“ (Handy untereinander). Zeilen wie „Demnächst“ (nicht klickbar): Reise-Symbol, Name (bei sich
  selbst „(Du)“), darunter „Gerade unterwegs“ / „Letzter Reisetag“ / „Ab morgen“ / „In 12 Tagen“, rechts der Zeitraum
  („14.–16. Dez.“). Kein Reiseziel.

## Reisen V2 Stufe 7: Offline-Kopie und Feinschliff (03.12.2026)

- **Karte „Offline auf diesem Gerät“** (`shared/offline/trip-offline-card`, in der Reise-Übersicht vor „Gehört zu
  dieser Reise“): Raster 40 px Kachel (`--travel-soft`, Download-Symbol) | Text | Knopf. Text: Titel in
  Abschnittsgröße, darunter Erklärung bzw. „Offline-Stand von heute, 08:12 · …“ (`role="status"`), Fehler mit
  `role="alert"`. Knopf „Offline verfügbar machen“ primär (während des Speicherns „Wird gespeichert …“), danach
  „Offline-Kopie entfernen“ sekundär. ≤ 640 px steht der Knopf in voller Breite unter dem Text. Ohne Konto/IndexedDB
  rendert die Karte nichts (kein Leerabstand).
- **Umschalter „Offline“ in der Dokumentliste**: 44 px hoch, Rand `--border-subtle`, Download-Symbol; eingeschaltet
  Fläche `--travel-soft`, Rand `--travel-accent`, Haken-Symbol, `aria-pressed="true"`. Bei Ausweis/Visum zuerst eine
  Hinweis-Fläche (`--surface-recessed`, Radius md) unter dem Eintrag mit „Trotzdem offline speichern“ (primär) und
  „Abbrechen“ (sekundär).
- **`/offline` › Reisen** (`shared/offline/offline-trips`): Karten wie die übrigen Offline-Karten (Radius 20 px). Kicker
  mit Reise-Symbol in `--travel-graphic`, Titel 22 px, Zeitraum · Ziel, Stand-Zeile auf `--travel-soft` (fett,
  Meta-Größe), „Unterkunft“ mit Adresse und Knopf „Kopieren“ (44 px, Haken nach Erfolg), „Ablauf“ als `details`
  (bei einer Reise offen): Tageskopf fett mit kleiner Zusatzzeile, Einträge mit fester Zeitspalte (Ziffern tabellarisch,
  nicht umbrechend). „Deine Dokumente“: Zeilen ≥ 56 px mit Art-Symbol, Titel, Art · Reise · Größe, Pfeil.
- **Gemeinsame Knöpfe**: `.secondary` (44 px, `--travel-soft`, Rand `--border-subtle`, Text `--text-link-hover`) steht
  jetzt auch in `shared/trip-common.scss` neben `.primary`; beide gedimmt bei `disabled`.
- **Umbruch bei 320 px**: Bordkarten-Zeilen (`.bp__text small`) und Dokumentnamen/-zeilen dürfen überall umbrechen
  (`overflow-wrap: anywhere`).


## Reisen V2 Erweiterungen E5, E8, E9, E11 (03.12.2026, D36)

Keine neuen Tokens, keine neuen Bausteine – nur bestehende Karten, `app-modal-form`, `.check-row`, `.soft`/`.link`.

- **Entwürfe ohne Termin** (`travel/list/trip-drafts`): Abschnitt unter „Meine Reisen“, Karten mit Glühbirnen-Symbol in
  `--travel-soft`, Titel, Ziel · „Termin offen“ · Ideenzahl, Notiz (2 Zeilen). Knöpfe „Zeitraum festlegen“ (primär) und
  Stift (44 px). Dialoge: Entwurf (Name Pflicht, Ziel, Budget, Notiz, Löschen) und Zeitraum (Ziel, Beginn/Ende mit
  `app-date-picker`, Zeitzone).
- **Entdecken (E5/E9)**: „Als Entwurf merken“ als ruhiger Zweitknopf `.dc-adopt--quiet`; Zeile „Im Entwurf „…““ mit
  Glühbirne. Geteilte Ideen: Zeile `.dc-card__owner` (Personen-Symbol, `--text-primary`, fett) „Von Max“ bzw. „Im
  Haushalt geteilt“; fremde Karten haben nur „Zu meinen Ideen“, keinen Stift. Zweiter Segment-Filter „Alle / Von mir /
  Aus dem Haushalt“ erscheint nur, wenn jemand teilt. Im Dialog zwei `.check-row` („Im Haushalt teilen“, darunter nur
  dann „Foto mitzeigen“), der Foto-Hinweis wechselt zu „Dein Haushalt sieht es mit.“
- **Budget › „In deine Finanzen“** (`travel/budget/trip-expense-finance`): Karte nach „Ausgaben“, nur wenn ich etwas
  bezahlt habe. Zeilen ≥ 56 px: Titel, darunter Betrag · Datum bzw. grün mit Haken „84,50 € am 12.11.2026“ (`--success`),
  rechts „Übernehmen“ (`.soft`, 44 px) oder „Rückgängig“ (`.link`). Dialog: Hinweis-Zeile, Fläche „Steht das schon in
  Finanzen?“ (Rand `--border-subtle`, Radius md) mit Vorschlägen und „Das ist sie“, darunter Betrag in Euro (Hinweis zur
  Kursquelle), Datum, Beschreibung. Hinweis unter dem Budget: „In deine Finanzen kommt nur, was du dort selbst
  übernimmst – jede Ausgabe höchstens einmal.“
- **Profil › Push-Mitteilungen** (`profile/push-settings`): gleiche Karte wie „Daten herunterladen“. Zustände: prüfen,
  nicht verfügbar / iPhone-Hinweis (Info-Symbol), Server ohne Schlüssel, bereit. Bereit: „Auf diesem Gerät
  einschalten“ (Glocke) bzw. grüne Zeile „Auf diesem Gerät eingeschaltet“ mit „Probe schicken“ und „Hier ausschalten“;
  `fieldset` „Worüber?“ mit drei `.check-row`; Geräteliste (≥ 44 px, Trennlinie, „Entfernen“ als Link). Meldungen mit
  `role="status"` bzw. `role="alert"`.

## Reisen: Dubletten-Hinweis bei Buchungen (04.12.2026, D38)

Keine neuen Tokens, keine neuen Bausteine. Wenn es am selben Tag schon eine gleiche Buchung gibt, zeigt
`app-modal-form` im Buchungsdialog statt des Formulars den bekannten Überschneidungs-Hinweis `.overlap-warning`
(`role="alert"`, wie „Reise im selben Zeitraum“). Titel „Buchung schon vorhanden?“, Knöpfe „Daten prüfen“ (zurück
zum Formular) und „Trotzdem speichern“. Die Stile von `.overlap-warning` liegen jetzt in `travel/trip-dialogs.scss`,
das Reise-Dialog und Buchungsdialog gemeinsam nutzen (vorher `travel-late.scss`).

## Reisen: Übersicht nach Lebenszyklus (04.12.2026, D39)

Keine neuen Tokens, keine neuen Bausteine – bestehende `.card`, `.card-head`, `.facts`, `.soft`, `.link`.

- **Aktionsleiste** `.lifecycle-bar` (Karte unter der Bordkarte): Hinweis in `--text-secondary` links, ein `.soft`-Knopf
  rechts („Reise beenden“, „Abschluss zurücknehmen“, „Wieder aufnehmen“); am Handy bricht der Knopf unter den Text.
  Nur für `OWNER`.
- **Heute unterwegs** (nur laufend): Liste `.today-list` mit Zeile ≥ 44 px, links Uhrzeit (76 px, `--fs-secondary`,
  `--text-secondary`, „Ganztägig“ ohne Zeit), rechts Titel fett und Ort/Notiz in `--fs-meta`; Trennlinien
  `--border-subtle`. Darunter `.today-stay` mit Bett-Symbol in `--travel-accent`: „Heute Nacht“ + Unterkunft. Leer:
  „Für heute steht nichts im Ablauf.“
- **Rückblick** (abgeschlossen) bzw. **Abgesagte Reise**: `.facts` mit Zeitraum, „Tatsächlich ausgegeben“ (Zahl, dahinter
  gedämpft „von … geplant“) und „Erinnerungen“ (die Notiz, sonst „Noch keine Notiz zu dieser Reise.“); Links
  „Ausgaben ansehen“, „Ablauf ansehen“, „Notiz ergänzen/bearbeiten“.
- Je Zustand ausgeblendet: Packliste-Kachel außer vor der Reise; Bordkarten nach der Reise; unterwegs stehen die
  Bordkarten immer oben in der Seitenspalte. Die Budget-Kachel heißt nach der Reise „Ausgaben“.

## Reisen: Designsystem und Bildregeln (04.12.2026)

Keine neuen Primitive, keine Änderung an Logo, Schrift oder Akzent. Grundlage: `docs/travel/TRAVEL_DESIGN_SYSTEM.md`,
`TRAVEL_COMPONENT_LIBRARY.md`, `TRAVEL_IMAGE_GUIDELINES.md`, `TRAVEL_IMAGE_SOURCES.md`.

- **Semantische Travel-Tokens** in `travel/shared/travel-editorial-theme.css` (Hintergrund, Oberflächen, Text,
  Aktionen, Rahmen, Schatten, Zustände, Status) über den Primitiven; die globalen Namen zeigen im Reise-Inhalt darauf.
  Optik unverändert. `npm run check:brand` rechnet 21 Travel-Kontrastpaare aus `tokens.css` nach und bricht ab, wenn
  Accent (`--travel-graphic`) im Reise-Code als Textfarbe steht.
- **Status:** die vier Reise-Kopien der Status-Pille (`.status--*` in Reisekopf, Meine Reisen, Buchungen, Flugkarte)
  sind entfernt; alle nutzen `app-status-label` mit Ton aus `STATUS_LABEL_TONE` (`travel-logic.ts`). Farben über die
  neuen Hooks → `--travel-status-*` (geplant Primary/Soft Sky, bestätigt Erfolg, abgeschlossen Slate/Cloud, abgesagt
  Fehler, Achtung Warnung).
- **`app-travel-media`** (`travel/shared/travel-media/`): Bildfläche 16:10 für eigene Fotos (`loading="lazy"`,
  `object-fit: cover`, kein Text darauf) oder typografischer Platzhalter (Deep Ocean, Symbol, Ort in Manrope,
  `--media-label-size`). Ersetzt die eigene Bildfläche der Ideenkarten in „Entdecken“.
- **Übersicht › Budget & Sparen:** Balken jetzt global `app-progress-meter` (vorher eigener, für Screenreader
  versteckter `.bar`); Wert in Worten über `valueText`.
- Offen (bewusst): Fortschrittsringe und Zeilenbalken der Vorbereitung, Leerzustände mit zwei Aktionen
  (`TRAVEL_COMPONENT_LIBRARY.md` § 3).

## Reisen: Navigation und App Shell (04.12.2026)

Keine neuen Tokens. Grundlage: `docs/travel/TRAVEL_APP_SHELL.md`, `TRAVEL_NAVIGATION_MAP.md`, `TRAVEL_ROUTING.md`.

- **`app-travel-page-header`** (`travel/shared/travel-page-header.ts`): Kopf aller fünf Reisen-Unterseiten – Symbol
  60 px (Handy 44) auf `--travel-soft` in `--travel-accent`, `h1` `--fs-page` (Handy 24 px), Untertitel
  `--text-secondary` (Handy aus), Schnellaktion über `[headerAction]` (Handy aus, dort `app-mobile-action`), darunter
  `app-travel-subnav`. Ersetzt die drei eigenen `.page-heading`-Köpfe von Entdecken, Flüge, Dokumente.
- **Untermenü:** Ziele 44 px (vorher 40); aktive Seite aus `travelSectionFor()` statt `routerLinkActive` – eine
  geöffnete Reise markiert „Meine Reisen“; am Handy wird die aktive Seite in die wischbare Leiste geholt.
- **Pfad** `.crumbs` im Kopf einer Reise: `nav` „Pfad“, Liste mit „›“-Trennern (`--text-secondary`), Links
  `--text-link-hover` 600, aktuelle Reise `aria-current` gedämpft und gekürzt; Handy nur „← Meine Reisen“ (44 px).
- **`app-modal-form`, Rückfrage „Änderungen verwerfen?“** (global, nur aktiv mit `CONFIRM_DISCARD`, bisher nur Reisen):
  ersetzt die Fußknöpfe durch den Satz und **Verwerfen** (weich, Papierkorb) · **Weiter bearbeiten** (Hauptknopf,
  Fokus); neues Eingabe-Signal `discardGuard` für Hinweis-Zustände („Daten prüfen“). Ohne Schalter unverändert.


## Reisen: Übersicht nach Reisestatus (05.12.2026)

Fachlich `docs/travel/TRAVEL_OVERVIEW.md`. `features/travel/home/travel-home.*`:

- Bausteine als `@for` über `homeSections(mode)` mit `@switch`; Abstände unverändert (`:host` Raster, 16 px).
- `.th-grid--money-first`: unterwegs steht „Budget & Sparen“ per `order: -1` vor „Vorbereitung“ (DOM-Reihenfolge
  bleibt, Bildschirmleser lesen Vorbereitung zuerst. Das ist bewusst so, weil beide gleichrangig nebeneinander stehen).
- „Anstehende Buchungen“: Karte mit `.th-rows`/`.th-row` wie Hinweise und Ideen, Symbol aus `BOOKING_META`, Zustände
  `.th-tag` (600, `--text-primary`) und `.th-tag--warn` (`--warning`), immer als Text.
- `.th-none__drafts`: Link unter dem Text der Karte „Gerade ist keine Reise geplant“.
- Keine neuen Tokens, Symbole oder Bilder. Geprüft: `e2e/reisen.spec.ts` (axe), Browser 390/1440 px hell/dunkel.

## Reisen: Reisebudget (05.12.2026)

Fachlich `docs/travel/TRAVEL_BUDGET.md`. `features/travel/budget/trip-budget.*`:

- **„Gebucht, noch nicht erfasst“** (`.card`, `data-testid="budget-open"`): `.open-lead` (Meta, muted), Liste `.open`
  mit Zeilen wie `.exp` (56 px, Trennlinie `--line`), wiederverwendet `.exp__icon`/`.exp__title`/`.exp__amount`.
  Rechts `.open__adopt` (`.soft`, Name für Screenreader „Als Ausgabe übernehmen: Titel“); unter 560 px bricht die Zeile
  um und der Knopf nimmt die volle Breite. Höchstens 5 Zeilen, dann „Alle n anzeigen“ (`.link.more`).
- **Prognose** `.outlook`: eine Zeile unter der Rechnung mit Trennlinie oben, Meta-Größe, Betrag 700 in
  `--text-primary`, „über Budget“ in `.late` (Farbe nie allein: steht in Worten). Kein vierter KPI.
- **Pro Reisetag:** `.calc` (Meta, muted). Ausgabenzeile: Herkunft „aus Buchung“/„aus dem Programm“ in der Unterzeile.
- Ausgaben-Dialog: Hinweis zur Quelle als `p.muted.small` über dem ersten Feld.
- Keine neuen Tokens, Symbole oder Bilder. Geprüft: `e2e/reisen-budget.spec.ts` (axe, 390/1440 px), Browser hell/dunkel.

## Reisen: Budget & Finanzen (08.12.2026)

Fachlich `docs/travel/TRAVEL_BUDGET_SYSTEM.md`, `TRAVEL_FINANCE_INTEGRATION.md`, `TRAVEL_CURRENCY_RULES.md`. Erweitert
„Reisebudget“ oben; vorhandene Bausteine, keine neuen Tokens, Symbole oder Bilder.

- **Kategorien:** neue Chips „Flüge“ (Symbol `travel`, Farbe `--travel-graphic`) und „Versicherung“ (`umbrella`,
  `--household-accent`) – vorhandene Tokens, Reihenfolge `BUDGET_ORDER`.
- **Erstattung in der Ausgabenliste:** Zeile wie `.exp`, Betrag mit „+ “ davor und `.is-refund` (`--success`; Kontrast
  5,3 : 1 hell, 8,9 : 1 dunkel), Unterzeile „Erstattung zu „…“ · … hat erhalten“. Die Original-Ausgabe zeigt
  „davon … erstattet“. Farbe nie allein: „+“ und „Erstattung“ stehen in Worten.
- **Kursquelle** unter dem Betrag fremder Währungen: „eigener Kurs vom …“ bzw. „EZB-Kurs vom …“ (Meta, muted).
- **KPI-Zusatz** `data-testid="budget-refunds"`: „Ausgegeben nach Erstattungen: … zurückbekommen.“ als `.calc`-Zeile
  (beide KPI-Varianten), nur wenn es Erstattungen gibt.
- **Karte „Sparen für diese Reise“** (`data-testid="budget-savings"`, `.card`, Symbol `piggy`): je verbundenem Sparziel
  `.savings__line` (Titel, „x von y“) mit `app-progress-meter`; leer ein `p.muted` mit Hinweis auf „Gehört zu dieser
  Reise“.
- **Ausgaben-Dialog:** `app-segmented` „Art“ (Ausgabe/Erstattung, volle Breite, Radiogruppe) nur bei neuen Einträgen
  ohne Quelle; „Erstattung zu“ (`app-select`, optional); bei Bezug Währung gesperrt (über das Form-Control) und
  „Kategorie wie die Ausgabe: …“ (`p.muted.small`) statt der Chips; Beschriftungen „Erhalten am/von“. Bei fremder
  Währung Feld „Eigener Kurs in <Reisewährung>“ (`#expense-rate`, optional, Hinweis „1 JPY = … EUR. Leer =
  EZB-Referenzkurs.“, ohne `inputmode="decimal"`).
- **Buchungs-Dialog:** „Stornokosten (optional)“ (`#booking-fee`, `inputmode="decimal"`) erscheint nur bei Status
  „Storniert“; „Gebucht, noch nicht erfasst“ zeigt dann „Stornokosten: <Titel>“.
- Geprüft: `e2e/reisen-budget.spec.ts` (axe, 390/1440 px), Browser hell/dunkel, 390 px ohne horizontales Scrollen.

## Reisen: Travel Hub (08.12.2026)

Fachlich `docs/travel/TRAVEL_DASHBOARD.md`, Regeln `TRAVEL_DASHBOARD_PRIORITY_RULES.md`. `features/travel/home/travel-home.*`,
nur vorhandene Tokens und Bausteine:

- **Auswahl** `.th-choose` (`nav`, Name „Reise für die Übersicht wählen“): Chips `.th-choose__item` (44 px,
  `--border-control`, Pille; gedrückt `aria-pressed` mit `--blue` + `--blue-soft`, Titel in `--text-link-hover`),
  Titel 600 + Meta-Zeile („in 12 Tagen“), unsichtbares Komma (`.sr-only`) für Screenreader. Am Handy waagerecht
  scrollbar (`min-width: 0`, Liste `position: relative`). Darunter die Regel in Worten (`.th-choose__rule`, Meta).
- **Bordkarte** `app-trip-pass` bekommt `label`: „Ausgewählt“ statt „Als Nächstes“, wenn die Wahl von der Regel
  abweicht. Eigenes Titelbild als flacher Streifen `.th-hero__cover` (21:6, `--radius-lg`) darüber, nur mit
  `has_cover`. Kein Hero.
- **Fehlerhinweis** `.th-failed`: eine Zeile, `--surface-sunken`, Rahmen `--border-subtle`, Symbol `info`, Text
  „Nicht alles ließ sich laden (…)“ und Link „Erneut versuchen“ (`role="status"`).
- **Heute unterwegs** `.th-today`: Liste wie „Heute unterwegs“ im Reise-Detail (Zeit-Spalte 76 px, Trennlinie
  `--border-subtle`), „Heute Nacht“ mit `bed`. Daneben `app-boarding-passes` im `.th-grid` (unter 860 px untereinander).
- **Entwürfe planen:** `.th-row` mit `edit`, zweite Meta-Zeile `.th-row__open` („Noch zu entscheiden: …“).
- **Rückblick** `.th-review`: Reise als Link `.th-review__trip` (Titel in `--font-display`, `--fs-section`), Fakten
  `.th-review__facts` (`dl`, Meta-Beschriftung), „über dem Budget“ wie `.th-money__warn`, Historie „Davor“ als
  `.th-row` mit `map-pin`.
- Leerzustand: Text je Zustand, Aktionen „Reise erstellen“ (primär) und „Idee merken“ (sekundär).
- Geprüft: `e2e/reisen-dashboard.spec.ts` (axe hell/dunkel, 390/1440 px), Browser hell/dunkel, 390 px.

## Reisen: Dokumente & Checklisten (05.12.2026)

Fachlich `docs/travel/TRAVEL_DOCUMENT_MANAGEMENT.md`, `TRAVEL_CHECKLIST_SYSTEM.md`, `TRAVEL_CHECKLIST_TEMPLATES.md`.

- **Suche und Filter** (`library/documents-page.*`): `<search class="lib-filter">` als umbrechende Zeile. `.lib-filter__search`
  (Lupe 16 px, Rahmen `--border-control`, 44 px, Fokus wie die Schnelleingabe: `--blue` + 3-px-Schein `--blue-soft`),
  `.lib-filter__cat` (`app-select`, bis 220 px), Status-Chips `.chips` wie Packliste/Aufgaben (gedrückt `--blue-soft`,
  `--text-link-hover`, 600). `.lib-filter__count` (Meta, „Filter zurücksetzen“ als Link), `.lib-empty` ohne Treffer.
- **Dokumentliste:** zusätzlicher Symbolknopf „Herunterladen“ (`download`, gleiche Form wie Bearbeiten), eigene Notiz
  `.dl__note--own` einzeilig mit Auslassung.
- **Dokument-Editor:** „Erinnern“ (`app-select`) nur mit „Gültig bis“; `.doc-file__name` mit Link „Datei entfernen“,
  danach `.doc-file__name--removed` („wird beim Speichern gelöscht“, Link „Behalten“). Neue Arten mit Symbolen `train`
  (Transportbuchung) und `ticket` (Reservierung).
- **Vorlagen:** `.tpl-head` (h3 + Link „Neue Vorlage“ mit `plus`), je Vorlage Links Bearbeiten · Duplizieren · Löschen
  (`--error`). `shared/template-editor/` (`app-template-editor`): `app-modal-form` mit Icon `clipboard`, `.tpl-note`
  (Info-Hinweis), `fieldset.tpl-rows` mit `ol` und `.tpl-row` als Raster (Name · Kategorie · Menge · Entfernen 44 px;
  Vorbereitung: Name · „Tage vorher“ · Entfernen); unter 520 px Name über die ganze Breite.
- **Planung:** `.task-progress` (Meta „n von m erledigt“, `.bar` 6 px, `role="progressbar"` mit Wert) über der Liste.
- Keine neuen Tokens, keine neuen Symbole, keine Bilder. Geprüft: `e2e/reisen.spec.ts` (axe), Browser-Vorschau
  390/1440 px hell/dunkel.

## Reisen: Original-Bordkarten importieren (05.12.2026)

Fachlich `docs/travel/TRAVEL_BOARDING_PASS_IMPORT.md`, Ablauf `TRAVEL_DOCUMENT_IMPORT_FLOW.md`.

- `features/travel/shared/boarding/boarding-import.*` (`app-boarding-import`): `app-modal-form` mit Icon `ticket`, Titel
  „Bordkarte prüfen“ bzw. „Original von Hand zuordnen“. `.bpi__file` (Dateizeile mit `file-text`), `.bpi__note`
  (Meta-Text), `.bpi__warn`/`.bpi__flag` (Warnfläche `--warning-soft`/`--warning`), je Segment `fieldset.bpi__seg`
  (Legende „Flug 1 von 2 · DUS → MUC“, weggelassen `.is-off` auf `--surface-sunken`), `.bpi__check` (Checkbox 20 px,
  Zeile 44 px), `.bpi__grid` (`repeat(auto-fill, minmax(150px, 1fr))`), `.bpi__field.is-uncertain` (3-px-Randstrich
  `--warning`, dazu der Text unter dem Feld – nie nur Farbe), `.bpi__error` (`--danger`). Ohne `FormArray` (je Segment
  ein `FormGroup`), damit kein zusätzlicher Forms-Code ins Start-Bundle wandert.
- `boarding-passes.*`: `.bp__status` (Stand in Worten, offen = keinem Flug zugeordnet in `--warning`), `.bp__old`
  (`<details>` „Frühere Versionen“, Zeilen `.bp__item--old` mit Symbol `archive`, 0,8 Deckkraft).
- `boarding-pass-view.*`: `.bpv__replaced` (Warnfläche), Codefläche ohne Code mit Text statt Canvas.
  `boarding-pass-more.*` (`app-boarding-pass-more`, nur mit Netz, auf `/offline` aus): `.bpv__original` (Kachel mit
  Knopf `.bpv__ghost` „Original öffnen“ `external` / „In Wallet öffnen“ `download`), `.bpv__small`, `.bpv__assign`
  (`<details>`, natives `select.bpv__select` 44 px wie bei den Kalender-Rollen).
- Keine neuen Tokens, keine neuen Symbole. Geprüft: `e2e/boarding-pass.spec.ts`, `e2e-fullstack/bordkarte.spec.ts`,
  Browser-Vorschau 390/1440 px hell/dunkel.

## Reisen: Flight Management – Flugkarte, Verbindungen, Check-in (05.12.2026)

Verbindlich: `docs/travel/TRAVEL_FLIGHT_UX.md`. Ersetzt die Flugkarte aus Stufe 3 (Abschnitt weiter unten bleibt als
Historie). Keine neuen Tokens, keine neue Bibliothek.

- **Flugkarte:** Kopfzeile „XY 1234 · Beispiel-Airline“ (fett, `--fs-secondary`), rechts Abschnitt als Umriss-Pille
  (`--border-strong`, `--radius-pill`, Caption), Status-Pille, „Nur ich“. Strecke dreispaltig: Code (Display 28–36 px),
  Uhrzeit tabellarisch (`--fs-body`, 600) mit Zonenkürzel in Caption-Größe, Tag in Caption; Mitte Dauer (Caption,
  sekundär), gestrichelte Linie mit Flugzeug-Symbol, „+1 Tag“ (Caption, primär, 600). Angaben nur wenn vorhanden
  (kein „fehlt/folgt“ mehr). **Check-in-Leiste** auf `--surface-pressed` mit Radius `--radius-md`; geöffnet/eingecheckt
  in `--success`; Umrissknopf „Als eingecheckt markieren“ (44 px) bzw. leiser „Zurücknehmen“. Fuß: „Selbst eingetragen
  · kein Live-Status“ (Caption, sekundär). Stornierte Flüge: Codes durchgestrichen, Strecke 60 % Deckkraft.
- **Verbindungen** auf der Seite „Flüge & Bordkarten“: Überschrift in Großbuchstaben (Caption, 700, Sperrung 0,04 em,
  sekundär), zwischen Segmenten „Umstieg in **MUC** · 1 Std. 10 Min.“ an einer 2-px-Strichlinie (`--border-strong`).
- **Flugarchiv-Kennzahlen:** `dl` mit Flüge · Flugzeit · Flughäfen (Werte in Display-Schrift, `--fs-subsection`).
- **Formular:** Felder Abschnitt (`app-select`), Gepäck, „Woher stammt die Frist?“, Kontrollkästchen „Ich bin schon
  eingecheckt“ (44 px Zeile, `accent-color: --travel-fill`), Wahl bei doppelter Ortszeit (`app-select`).

## Reisen: Entdecken als persönliche Sammlung (05.12.2026)

Keine neuen Tokens, keine Markenänderung. Grundlage: `docs/travel/TRAVEL_DISCOVERY_UX.md`.

- **Werkzeugleiste** wie Meine Reisen: `app-search-field`, `app-segmented` (Alle · Favoriten · In Reisen),
  `app-select` (Art); darunter eine waagerecht scrollbare Chip-Zeile `.dc-chip` (Pill, `--border-subtle`, 44 px,
  gewählt = `--travel-accent`-Rand + `--travel-soft`), Tags als leisere Variante `.dc-chip--tag`.
- **Sammlungen:** Überschrift „Favoriten“ (Herz in `--travel-accent`), dann „Weitere Ideen“; mit Filter Anzahl +
  „Filter zurücksetzen“ als Link.
- **Karte:** Favoriten-Knopf `.dc-fav` (44 px, rund, auf der Bildfläche; gemerkt = Akzentrand und weiche Fläche, keine
  Füllung – Symbole bleiben Strichzeichnungen), Tags `.dc-card__tags` (Caption, `--text-secondary`), Herkunft als Links
  `.dc-card__trip`.
- **Dubletten-Hinweis** `.dc-conflict`: `--surface-pressed`, Info-Symbol in `--warning`, Text `--text-primary` – Hinweis,
  keine Fehlerfarbe.
- In der Reise: „aus Entdecken“ in der Meta-Zeile des Programmpunkts, Buchungskopf `.bk__origin` im Stil von „Nur ich“.

## Reisen: Planung, Unterkünfte, Transport (05.12.2026)

Keine neuen Tokens, keine Markenänderung. Grundlage: `docs/travel/TRAVEL_PLANNING_SYSTEM.md`,
`TRAVEL_ACCOMMODATION_SYSTEM.md`, `TRAVEL_TRANSPORT_SYSTEM.md`.

- **Ablauf:** Einträge ohne Uhrzeit oben im Tag, Zeitspalte „Ohne Uhrzeit“ in `--text-secondary`/`--fs-meta`;
  daneben 44-px-Knöpfe `chevron-up`/`chevron-down` (am Rand deaktiviert, 35 % Deckkraft). Überschneidung als Zeile
  unter dem Eintrag: Info-Symbol in `--warning`, Text `--text-primary` 600 – Hinweis, keine Fehlerfarbe.
- **Buchungsdetail:** Art der Unterkunft als ruhiger Zusatz neben dem Namen (`--text-secondary`, 600); Nächte mit
  Mond-Symbol; Kontakt als Links (44 px hoch); zugeordnete Dokumente als Chips (Pill, `--border-subtle`, Hover
  `--surface-pressed`) und Link „+ Dokument“; Fahrten zeigen Spanne · Dauer.
- **Dialoge:** Programmpunkt mit `.check-row` „Ohne feste Uhrzeit“ (blendet Beginn/Ende aus), Dauer als Hinweis unter
  „Ende“, Adresse, Reservierung (`app-select`), Kosten + Währung, Notiz als Textfeld. Buchung: „Art der Unterkunft“,
  Telefon und E-Mail. Dokument: „Gehört zur Buchung“.
- **Symbol:** `ship` (Fähre) im bestehenden `app-icon`, gleiche Strichsprache; keine zweite Bibliothek.

## Reisen: Reise-Detail › Übersicht (05.12.2026)

Keine neuen Tokens, keine Markenänderung. Grundlage: `docs/travel/TRAVEL_TRIP_DETAIL.md`.

- **Titelbild** (nur wenn vorhanden) randlos über der Bordkarte, `app-trip-cover-image` 21 : 8, `--radius-lg`.
- **„Noch zu klären“**: Karte mit Liste ganzer Zeilen-Knöpfe (min. 56 px): Symbolfeld 40 px auf `--warning-soft` /
  `--warning`, dringend `--error-soft` / `--error` (wie die Hinweise der Reisen-Übersicht), Titel 600, Detail
  `--fs-meta`, Pfeil rechts; Hover `--surface-pressed`, Fokus `--focus-ring`.
- **„Meine Notiz“** (`app-trip-private-note`): Karte mit Schloss-Symbol, Hinweis „Nur für dich sichtbar …“
  (`--fs-meta`, `--text-secondary`), Text mit Zeilenumbrüchen; Bearbeiten als Textfeld (16 px, Feld-Tokens) mit
  „Speichern“ (primär) und „Abbrechen“ (sekundär); Bestätigung „Gespeichert“ in `--success-text` mit Haken.
- **Rückblick**: unter den Links eine Zeile mit Trennlinie – Hinweis + „Ins Archiv“ (`.soft`, Archiv-Symbol) bzw.
  „Im Archiv seit …“ + „Aus dem Archiv holen“.

## Reisen: Meine Reisen (05.12.2026)

Keine neuen Tokens, keine Markenänderung. Grundlage: `docs/travel/TRAVEL_MY_TRIPS.md`.

- **`app-row-menu`** jetzt global (`shared/ui/data/row-menu.ts`, vorher `features/household/shared/`): „…“-Knopf
  44 px mit Aktionsmenü (Popover, Pfeiltasten, Escape). Genutzt von Haushalt (Routinen, Verträge, Einkauf) und Reisen
  (Meine Reisen). Hover/offen jetzt `--surface-pressed` statt eines festen Hellgraus (war im Dunkelmodus zu hell).
- **Werkzeugleiste Meine Reisen** aus globalen Bausteinen: `app-search-field`, `app-segmented` (Status mit Anzahl,
  Ansicht Karten/Liste mit Symbolen `grid`/`list`), `app-select` (Sortierung, 13,5 rem). Abstand zur Liste
  `--space-6`; am Handy bricht sie in Zeilen (Suche · Status wischbar · Sortierung + Ansicht).
- **Karten mit Status** (Ergebnisliste): dieselbe `.later-card` mit `app-status-label` statt Countdown; abgesagt und
  archiviert gedämpft (Kalenderblatt grau, Titel `--text-secondary`). Menü oben rechts als eigener Knopf neben dem
  Öffnen-Knopf (nie verschachtelt). Optionales eigenes Titelbild oben randlos (`app-trip-cover-image` →
  `app-travel-media`, 16 : 9); auf einem Foto steht der Menüknopf auf `--surface-card` mit `--elevation-1`.
- **Leer nach Filter:** Karte mit Lupe, „Keine Reise passt zu deiner Auswahl.“ und „Filter zurücksetzen“ (sekundär).
- **Editor:** „Weitere Orte“ als `app-field` + „Ort hinzufügen“, Orte als Chips auf `--travel-soft` mit 44-px-Knopf
  „<Ort> entfernen“; „Titelbild“ mit „Foto wählen“ (sekundär), Vorschau max. 22 rem, „Titelbild entfernen“ (Link).
- **Dialoge:** „Reise duplizieren“ (Optionen als globale `.check-row` mit Hinweis) und „Reise löschen?“ (Hauptknopf
  „Endgültig löschen“ mit Papierkorb) – beide `app-modal-form`.

## Reisen: Dialoge der Reise-Detailseite als eigene Komponenten (07.12.2026)

Keine sichtbare Änderung, keine neuen Tokens. Sechs Formular-Dialoge liegen jetzt in eigenen Komponenten
(`trip-expense-editor`, `trip-budget-plan-editor`, `trip-category-plan-editor`, `trip-packing-editor`,
`trip-task-editor`, `trip-event-editor`), weiterhin `app-modal-form` mit denselben Feldern, Chips und Texten.
Weil Komponenten-Styles gekapselt sind, liefert `features/travel/shared/trip-editor-fields.scss` die bisher in
`travel.scss` liegenden Werte für diese Dialoge: `.field-row` (Flex, 12 px, ab 760 px untereinander),
`.baggage-field__label`, gedämpfte `p`/`small`. Chips weiter aus `trip-dialogs.scss`, `.check-row` global.
Neue Reisen-Dialoge binden diese Datei ein, statt Feldzeilen erneut zu definieren.
Betragsfelder: `AmountInput` (Formatieren beim Verlassen, „250000“ → „250.000“) hängt sich über den Selektor
`input[inputmode="decimal"]` an und wirkt nur, wenn die Komponente die Direktive importiert – jede neue Dialog-Komponente
mit Betragsfeld nimmt sie in `imports` auf (Unit-Test in `travel.spec.ts` prüft das für die Reisen-Dialoge).

**Teil 2 (08.12.2026), ebenfalls ohne sichtbare Änderung:** Reise anlegen/bearbeiten `shared/trip-editor/`
(`app-trip-editor`: Live-Bordkarte, vier Schritte, weitere Orte, Titelbild, Überschneidung, Verbindungen),
Duplizieren `list/trip-duplicate-editor` und Löschen `list/trip-delete-dialog`. Die Regeln, die nur der Reise-Dialog
brauchte, sind aus `travel.scss`/`travel-late.scss` nach `shared/trip-editor/trip-editor.scss` umgezogen (`.more-toggle`,
`.more`, `.overlap-warning .small`, Gepäck-Chips `.baggage-*`, `.field-error`). Grundregeln der Seite, die alle drei
Dialoge brauchen (`h3`, Schrift erben, `button:disabled`, Fokusring 3 px `--accent`, Knopf `.secondary`), stehen mit
denselben Werten in `shared/trip-dialog-base.scss`. Textknöpfe `class="link"` („archivieren“ in der Lösch-Rückfrage,
„Titelbild entfernen“) hatten keine Regel und zeigten die graue Standardfläche des Browsers; seit 08.12.2026 wie im
Dokument-Dialog: ohne Fläche und Rahmen, `--text-link`, 600, unterstrichen, `padding: 0` (im Satz bündig);
„Titelbild entfernen“ neben „Foto wählen“ mit 44 px Zielfläche.


## Planner Phase 03: Premium Design Foundation (09.12.2026)

Ausführlich in `docs/planner/03-design-system.md`; hier die Kurzfassung für das globale System.

- **Planner-Bausteine** (`features/organization/shared/ui/`, Katalog `/designsystem/planner`, nur Entwicklung):
  `app-planner-task-row` (Haken · Titel + eine Metazeile · Unteraufgaben + Priorität; Zeile und Haken getrennte
  Knöpfe), `app-planner-event` (`block` mit Kalenderleiste und 12 % Tönung, `chip` für Monatszellen; Name als Satz im
  Knopf statt `aria-label`), `app-planner-agenda-item` (Zeitspalte · Leiste oder Haken · Titel), `app-planner-priority`
  (drei Balken + Wort, „Niedrig“ in Listen ausgeblendet), `app-planner-date-selector` (Wochenleiste, ← → / Bild ↑↓),
  `app-planner-project-card`, `app-planner-note-card`, `app-planner-progress` (`bar`/`ring`, erledigt/gesamt),
  `app-planner-quick-create` (Enter legt an, keine Texterkennung), `app-planner-filter-bar` (Suche · Segmente · Chips
  · Zurücksetzen).
- **Globale Erweiterungen:** `app-confirm-dialog` (neu, `shared/ui/confirm-dialog`, auf `app-modal-form`);
  `app-modal-form [tone]="'danger'"` (roter Hauptknopf); `app-state-block [shape]` = `lines` (Standard) · `list`
  (Haken-Kreis + zwei Zeilen) · `cards` (Kartenraster); `app-link-hints [compact]` (je Bereich ein Symbol + Anzahl,
  Titel im Bildschirmleser-Text und Tooltip).
- **Tokens:** `--planner-*` (Komponenten, alle auf Semantik), `--button-danger-*`, Kalenderfarben `--calendar-*` mit
  Dunkelwerten (`docs/DESIGN_TOKENS.md`). `[data-color]` setzt `--cal` jetzt global in `styles.css`; die vier
  Organisation-Kopien sind entfernt (`.subs__row` nutzt `--cal`).
- **Fehler behoben:** Gefahr-Knopf „Ja, löschen“ war im Dunkelmodus weiß auf `#f2998f` (≈ 2,2:1) → `--button-danger-bg`.
- **Organisation › Reiter:** fünf – Übersicht (vorher Heute) · Kalender · Aufgaben · Notizen · Projekte & Ziele. Am
  Handy wischbar mit normalem Abstand, der gewählte Reiter rückt ins Bild. „Projekte & Ziele“: Karten nur lesbar,
  Filter, Laden (Kartenskelett) / Leer / Fehler, kein Hauptknopf bis zur Unterseite.

## Bereichs-Reiter auf `app-area-tabs` (09.12.2026)

Finanzen, Haushalt, Organisation und Reisen (in einer Reise) nutzen jetzt den globalen Baustein `app-area-tabs` statt
je einer eigenen Kopie der Reiter-Stile (freigegeben vom Nutzer). Entfernt: `.tabs*`/`.tab-label--*` in
`private-finance.scss`, `finance-blocks(-late).scss`, `.subtabs/.subtab` in `household.scss`, `.tabs*` in
`organization.scss`, `travel.scss`, `travel-late.scss` sowie die Reiter-Regeln in `domain-layout.scss` (dort bleibt nur
der Abstand 22 px, Handy 10 px). Die eigenen Tastatur-Handler der Seiten entfallen (der Baustein kann ← → Pos1 Ende).

Sichtbare Änderung: am Handy überall die ruhige unterstrichene Leiste in Bereichsfarbe statt der gefüllten
Pillen-Leiste (Haushalt, Organisation, Reisen) – wie in DESIGN.md › Reiter beschrieben; am Rechner aktiv in
`--area-accent` statt Tinte (Haushalt, Organisation, Reisen). IDs (`fin-tab-…`, `hh-tab-…`, `org-tab-…`,
`reisen-tab-…`), Panels und Beschriftungen unverändert. Fünf Reiter passen bei 390 px ohne Wischen (Finanzen,
Organisation); Reisen (sechs) und 320 px bleiben wischbar.

## Planner Phase 04: Übersicht als Tageszentrale (09.12.2026)

Ausführlich in `docs/planner/04-overview.md`. Organisation › Übersicht (`today/org-today.*`): Kopfkarte (Datum statt
„Dein Tag“), darunter **Schnell anlegen** (`app-planner-quick-create` mit fünf Arten: Aufgabe · Termin · Notiz ·
Projekt · Ziel; ab vier Arten am Handy die Arten als eigene Zeile über dem Feld; ⋯ nur für Arten mit Dialog,
`detailKinds`; nach dem Anlegen eine sichtbare Bestätigung mit „Ansehen“). Dann zwei Spalten (1,25 : 1): **Heute**
(Agenda, wie die Tageslinie, jetzt mit Herkunft auch an ganztägigen Einträgen) | **Tagesfokus** (höchstens drei,
`app-planner-task-row`, „x von y erledigt“ + `app-planner-progress` ohne Text, Entfernen-Knopf 44 px, Auswahl als
eingesunkene Fläche `--surface-sunken`) und **Aufgaben** (Gruppen-Überschriften 13 px/600, „Überfällig“ in
`--error`). Darunter nachgeordnet drei Spalten mit 16-px-Überschriften: **Demnächst** (Zeitpunkt in Worten +
Kurzdatum, Herkunft verknüpfter Einträge in Linkfarbe), **Zuletzt bearbeitet**, **Projekte & Ziele** (Zeilen mit
Fortschrittsbalken statt Karten). Unter 1100 px zwei, unter 960 px eine Spalte. Lade-, Leer- und Fehlerzustände
über `app-state-block` (Skelett „Liste“). Kein neues Token.

## Planner Phase 05: Persönlicher Kalender (10.12.2026)

Ausführlich in `docs/planner/05-calendar.md`. Organisation › Kalender:

- **Ansichten** Tag · Woche · Monat · Agenda (bestehende Segment-Leiste, vierter Knopf). Am Rechner (> 760 px) Tag und
  Woche als **Zeitraster** `app-org-time-grid` (`calendar/org-time-grid.*`): Stundenachse 48 px je Stunde
  (`--fs-caption`, `--text-muted`), Linien `--line`, ganztägige Zeile oben (Chips mit Kategorie-Tönung), Jetzt-Linie in
  `--accent`, Termine als Blöcke mit Kategorie-Tönung + Kante (`--cat-*`, wie `.week__ev`), Überschneidungen
  nebeneinander, abgeschnittene Ränder bei Terminen über Mitternacht gestrichelt. Ziehbare Blöcke mit `cursor: grab`,
  beim Ziehen leicht angehoben. Am Handy Wochenstreifen (44 px) + Tagesagenda, Startansicht Tag.
- **Filter**: Knopf „Filter“ mit Zähler, darunter Chips (Kategorien mit Farbpunkt, Herkunft) im Stil der bestehenden
  Filterchips; Leerzustand „Filter blenden alles aus“ mit „Alle wieder zeigen“.
- **Formular**: Gruppe „Wiederholender Termin – ändern für“ als Radios (`.series-scope`, 44 px Zeilen), Zeitzone hinter
  Link-Knopf `.tz-toggle` (natives Select wie andere Auswahlfelder), Überschneidungshinweis `.overlap-note` (leise,
  `--text-muted`, Info-Symbol), Feldfehler `.field-error` in `--error`.
- **Regel-Editor** `app-org-recurrence-editor`: Zahl + Einheit, Wochentage als runde Umschalter (44 px, gewählt in
  Organisationsfarbe, `aria-pressed`), Ende als Radios, Zusammenfassung in einer Zeile; Zahlenfelder mit den globalen
  Eingabe-Tokens.
- **Erinnerungen** `app-org-reminder-picker`: Chips (mehrfach, `aria-pressed`), darunter ein Hinweis zum Kanal (Push
  an / aus mit Link zu den Einstellungen / Demo).
- Kein neues Token, keine neue Bibliothek.

## Planner Phase 06: Persönliche Aufgaben (10.12.2026)

Ausführlich in `docs/planner/06-tasks.md`. Organisation › Aufgaben:

- **Aufbau**: am Rechner links eine Ansichtsspalte `.tnav` (228 px, sticky; Einträge 40 px mit Symbol, Zahl in
  `--text-muted`, Überfällig in `--error`, aktive Ansicht `--planner-row-selected` + Symbol in Organisationsfarbe,
  Listen mit Farbpunkt `--calendar-*`), rechts die Liste in einer `.card`. Am Handy (≤ 900 px) werden Ansichten und
  Listen zu einer wischbaren Zeile runder 44-px-Chips.
- **Zeilen** bleiben `app-planner-task-row` – keine Karte je Aufgabe. Neu an der Zeile: `extra` (Liste, Wiederholung,
  Schätzung/eingeplant, Schlagwörter in der Meta-Zeile), `status` (Wort „In Bearbeitung“/„Wiedereröffnet“ in
  Organisationsfarbe), `selectable`/`selected` (Auswahlkästchen 44 × 44 px ersetzt im Auswahlmodus den Haken) und ein
  Platz `[ptrActions]` für Aufklappen, Pfeile und Menü.
- **Schnellerfassung** `.capture`: eine 48-px-Zeile mit Plus in Organisationsfarbe, Fokus als Rand in
  Organisationsfarbe + weicher Ring `--planner-row-selected`; darunter erkannte Wörter als kleine Marken `.capture__chip`.
- **Aktionsleiste** `.bulk` (sticky über der Liste, `--surface-sunken`): Zähler, Knöpfe 40 px, Löschen in `--error`.
- **`app-row-menu`** kann jetzt optional beschriftet sein (`text` + `icon`): dann ein umrandeter Knopf statt „⋯“ –
  genutzt in der Aktionsleiste. Ohne `text` unverändert.
- **Formular**: Schlagwörter als `aria-pressed`-Chips (36 px) mit kleinem Eingabefeld „+ Schlagwort“; Details
  `app-org-task-details` mit Unteraufgaben (44-px-Zeilen, Kästchen in Organisationsfarbe), Zeitblöcken (Uhr-Symbol,
  „Einplanen“ mit Tag/Beginn/Dauer) und Erledigt-Verlauf.
- **Kalender**: Zeitblöcke als `.tg__ev.is-block` – helle Fläche `--surface-card`, gepunkteter Rand in Kategoriefarbe,
  3 px Kante; erledigt halb durchsichtig und durchgestrichen. Bewusst kein Streifenmuster (kein Verlauf).
- Kein neues Token, keine neue Bibliothek; Ziehen nativ (HTML5), Bewegung nur der bestehende Erledigt-Moment.

## Planner Phase 07: Persönliche Notizen (10.12.2026)

Ausführlich in `docs/planner/07-notes.md`. Organisation › Notizen:

- **Aufbau**: am Rechner drei Spalten – Navigation 200 px (dieselbe `.tnav` wie die Aufgaben, jetzt gemeinsam in
  `features/organization/shared/planner-nav.scss`), Liste 240–300 px (sticky, eigene Bildlaufleiste), Schreibfläche in
  einer ruhigen `.npane`-Fläche (`--surface-card`, 1 px `--border-subtle`, `--radius-lg`). Unter 1200 px wird die
  Navigation zur wischbaren Chip-Zeile; am Handy (≤ 900 px) erst die Liste, dann der Editor im ganzen Bildschirm
  (`--z-overlay`, „‹ Notizen“ oben). Ohne geöffnete Notiz zeigt die rechte Spalte einen gestrichelten Leerzustand.
- **Zeilen** statt Zettelwand: Titel (`--fw-semibold`), eine Zeile Vorschau (`--text-secondary`), Meta in
  `--fs-caption`, Hover `--planner-row-hover`, Auswahl `--planner-row-selected`; Stern 44 × 44 px rechts, sichtbar beim
  Überfahren oder gesetzt (dann Organisationsfarbe). Keine Karte, kein Schatten, kein Anheben beim Überfahren.
- **Schreibfläche**: Titel ohne Rahmen in `--fs-section`, Fokus als 2-px-Linie in Organisationsfarbe; Ordner als
  leise Auswahl mit Ordnersymbol, Schlagwörter als `#`-Pillen (`--planner-row-selected`) mit gestricheltem
  „+ Schlagwort“. Text mit Lesebreite 70 Zeichen, Zeilenhöhe 1,65; Überschriften `--fs-section`/`--fs-subsection`/
  `--fs-card-heading`; Links `--text-link` unterstrichen; Checkliste mit 18-px-Kästchen in Organisationsfarbe, erledigt
  durchgestrichen in `--text-muted`.
- **Leiste** (`role="toolbar"`): eine schmale Zeile ohne Fläche, Knöpfe 40 px (Handy 44 px), gedrückt =
  `--planner-row-selected` + Organisationsfarbe, Trenner 1 px. Am Handy fest unten über der Tastatur. Link-Eingabe
  als Zeile darunter, „Übernehmen“ als gefüllter Knopf.
- **Status** links oben als leiser Text (`--fs-caption`); beim Speichern ein pulsierender 6-px-Punkt (bei reduzierter
  Bewegung ruhig). Hinweise (Archiviert, Speicherfehler, Konflikt) als `.nbanner` auf `--surface-sunken`, Warnung mit
  3-px-Kante, Knöpfe 40 px.
- **Gefüllte Knöpfe** („Neue Notiz“, „Speichern“, „Übernehmen“) mit dem Paar `--organization-fill` /
  `--organization-on` – nicht `--organization-accent` mit Weiß (im Dunkeln zu wenig Kontrast).
- **Neue Symbole** im bestehenden `app-icon` (gleiche Strichsprache, 24er-Raster): `bold`, `italic`, `heading`,
  `list-ordered`, `list-checks`, `undo`, `redo`. Kein neues Token, keine zweite Symbolbibliothek.

## Planner Phase 08: Projekte & Ziele (11.12.2026)

Ausführlich in `docs/planner/08-projects.md`. Organisation › Projekte & Ziele:

- **Aufbau**: Navigation 200 px (dieselbe `.tnav`, `features/organization/shared/planner-nav.scss`) | Karten
  (`app-planner-project-card`, jetzt anklickbar, mit „Nächster Schritt“) oder Detail an derselben Stelle. Unter 1200 px
  Navigation als Chip-Zeile, im Detail ausgeblendet.
- **Detail**: eine Fläche `--surface-card` mit 1 px `--border-subtle`, `--radius-lg`, Projektfarbe als 3-px-Leiste oben.
  Leiste oben: „‹ Projekte & Ziele“, Status-Text, Hauptaktion (gefüllt, `--organization-fill`/`--organization-on`),
  Menü. Kopf: Art + `app-status-label` + Frist in Worten (überfällig `--error`, halbfett), Titel ohne Rahmen
  (`--fs-section`, Fokuslinie in Organisationsfarbe), Fortschrittsbalken (max. 520 px).
- **Spalten**: links Beschreibung (Fläche `--surface-sunken` ohne Rand), Meilensteine, Aufgaben; rechts 240–300 px
  Karten auf `--surface-page` (Eckdaten, Notizen, Verknüpfungen). Unter 1000 px eine Spalte.
- **Meilensteine**: Zeilen 48 px, runder Haken 20 px in 44-px-Fläche, erledigt gefüllt + durchgestrichen
  (`--text-muted`); Fälligkeit `--fs-caption`, überfällig `--error`. Menü je Zeile (Bearbeiten, Nach oben/unten, Löschen).
- **Hinzufügen-Zeile**: gestrichelter 1-px-Rand `--border-subtle`, „+“ und Platzhalter; beim Fokus durchgezogen in
  Organisationsfarbe; „Hinzufügen“ erscheint erst mit Text.
- **Farbwahl**: Punkte 20 px (Dialog 22 px) in 40/44-px-Fläche, gewählt mit doppeltem Ring (`--surface-card` + Farbe).
- **Anlegen-Dialog** (`app-modal-form`): Art als zwei Optionen mit Symbol und Untertitel (gewählt: Rand + Fläche
  `--planner-row-selected`), Titel als Pflichtfeld mit Meldung am Feld, Beschreibung, Zieldatum, Farbe.
- Kein neues Token, keine neuen Symbole, keine neue Bibliothek.


### Ausbau: Ziele und Fortschritt (14.12.2026)

Ausführlich in `docs/planner/08-projects.md` § 9.

- **`app-planner-progress`** hat zusätzlich `measure` (`{ percent, short, spoken }`): fertige Prozentzahl mit eigenem
  Text für gewichtete Meilensteine („40 %“), Messwert („2.250 / 6.000 €“) und Schätzung („40 % · geschätzt“).
  `percent = null` heißt „nicht messbar“: leerer Balken, kein `aria-valuenow`, Text sagt, was fehlt. Ohne `measure`
  unverändert erledigt/gesamt.
- **Projektkarte**: Status „Geplant“ (neutral), Zeile „Für Ziel …“ in den Eckdaten der Karte.
- **Detail**: Abschnitt „Fortschritt messen“ – `app-select` (200–280 px) mit Erklärung daneben; Messwert als vier Felder
  (Start, Aktuell, Ziel, Einheit; Handy zwei Spalten), Schätzung als ein Feld (max. 220 px). Unter dem Kopf-Balken
  „Selbst eingeschätzt am … – nicht berechnet“ mit Stift-Symbol (`--text-secondary`). Bei Zielen Motivation und
  Erfolgskriterien als zwei Textflächen nebeneinander (unter 720 px untereinander). Gewicht am Meilenstein als Marke
  „×n“ (1 px `--border-subtle`, `--radius-sm`, `--fs-caption`), im Bearbeiten ein Zahlenfeld 72 px. Rechte Spalte:
  „Dient dem Ziel“ (`app-select`) bei Projekten, Karte „Projekte zu diesem Ziel“ bei Zielen (gleiche Zeilen wie Notizen).
- **Anlegen-Dialog**: Option „Erst geplant“ als `.check-row`.
- Kein neues Token, kein neues Symbol (`calendar` für „Geplant“, `edit` für die Schätzung).

## Planner Phase 10: Responsive & Barrierefreiheit (18.12.2026)

Bericht in `docs/planner/10-responsive-a11y.md`.

- **Bildschirmtastatur (global, `styles.css`)**: bei `(max-width: 760px) and (pointer: coarse)` werden
  `app-mobile-action`, `app-bottom-nav` und `.mobile-nav` ausgeblendet, solange ein Textfeld, Auswahlfeld oder
  `contenteditable` den Fokus hat (Checkbox, Radio, Datum, Zeit ausgenommen). Nach dem Tippen sofort wieder da.
- **Kopfknopf** `.page-heading > .primary` (Organisation): `white-space: nowrap`, `flex-shrink: 0`.
- **Filterchips im Kalender** `.filters__chip`: 36 px sichtbar, Trefferfläche 44 px über `::after` (`inset: -4px 0`) –
  dasselbe Muster wie `.pfb__chip`.
- **Notizen**: `.nlist__tools` bricht um, Suche `flex: 1 1 160px`; `.nlist__new` ≤ 760 px ausgeblendet.
- Kein neues Token, keine neue Farbe, kein neues Symbol.

## Planner Phase 09: Cross-Domain (17.12.2026)

Ausführlich in `docs/planner/09-cross-domain.md`.

- **Bereichsmarke an verknüpften Einträgen**: Monatschip und Agenda zeigen statt des Kategoriepunkts das
  Bereichssymbol (`finance`, `household`, `travel`; 12 px im Monat, 14 px in der Agenda). Farbe über `--cat` bzw.
  `color`: `.is-area-finanzen` → `--finance-accent`, `.is-area-haushalt` → `--household-accent`, Reisen bleiben
  `.is-trip` → `--travel-accent`. Die Textmarke `cal-tag` („Aus Haushalt › Vertrag“) bleibt – Farbe nie allein.
- **Herkunftsdialog** `app-org-source-sheet` (`calendar/org-source-sheet.scss`), Aufbau wie das Tagesblatt: Kopf mit
  Symbolfläche 44 px (`--‹bereich›-soft`, Symbol `--‹bereich›-accent`), Marke in `--fs-meta`/600, Titel `--fs-title`;
  Faktenliste `dl` mit 72-px-Spalte (Wann, Am Ort, Wo, Quelle); Hinweis in `--text-secondary`; Aktionen `.primary`
  „In ‹Bereich› öffnen“ (Pfeil) und `.secondary` „Im Kalender ausblenden“ (`eye-off`), umbrechend.
- **Filter**: Herkunftschips „Aus Finanzen“, „Aus Haushalt“, „Aus Reisen“ (statt „Aus Bereichen“); Gruppe
  „Ausgeblendet (n)“ als Liste (Symbol 14 px in Bereichsfarbe, Titel einzeilig gekürzt, darunter Tag · Bereich in
  `--fs-meta`, rechts `link-btn` „Wieder zeigen“ mit Titel im zugänglichen Namen).
- Kein neues Token, kein neues Symbol, keine neue Fläche.

## Planner Phase 09: Zeitliche Koordination (11.12.2026)

Ausführlich in `docs/planner/09-time-coordination.md`.

- **Fristen im Kalender** (Zieldatum, Meilenstein): ganztägig, nur lesbar, Klasse `.is-deadline` setzt `--cat` auf
  `--organization-accent`; Fahne (`flag`, 12 px im Monat/Raster, 14 px in der Agenda) in `--organization-accent` statt
  Kategoriepunkt. Marke `cal-tag` „Zieldatum · Projekt“ / „Meilenstein · ‹Projekt›“ mit dem Punkt in Projektfarbe.
- **Herkunft-Filter**: neuer Chip „Projekte & Ziele“ (gleiche `filters__chip`).
- **Quellen am Projekt**: Projektkarte und Projekt-Block der Übersicht zeigen verknüpfte Reise/Sparziel als
  `app-link-hints` (Bereichsfarben, höchstens zwei, dann „+n“).
- Kein neues Token, kein neues Symbol, keine neue Fläche.

## Haushalt V2: Räume & Einstellungen (11.12.2026)

Ausführlich in `docs/home/HOME_DOMAIN_ARCHITECTURE.md` (Daten und Regeln in `docs/home/HOME_DATA_MODEL.md`).

- **Zugang**: Symbolknopf `page-head__settings` (44 px, Rand `--border`, Fläche `--surface`, Symbol `settings`,
  Name „Räume und Einstellungen“) im Haushalt-Kopf neben `app-household-people`.
- **Seite** `/haushalt/einrichten`: Rahmen wie `.hh-main` (max. 860 px, eine Spalte), Zurück-Pfeil als `icon-btn`,
  Abschnitte über `app-segmented`, je Abschnitt eine `card` aus `household-common.scss`.
- **Zeilen**: 56 px, Raumsymbol 36 px auf `--area-fill`, Name halbfett, darunter Verwendung in Worten
  (`--fs-meta`), rechts drei `icon-btn` (Umbenennen, Archivieren/Wiederherstellen, Löschen; Löschen beim Zeigen in
  `--danger`). Umbenennen direkt in der Zeile. Archivierte Einträge gedämpft mit Pille „archiviert“
  (`--surface-pressed`).
- **Zustände**: `app-state-block` (Laden als Liste, Fehler mit „Erneut versuchen“, Leer mit Erklärung); Fehler
  beim Anlegen am Feld, sonst `app-error-notice`; Erfolg über `app-save-feedback`; Löschen über
  `app-confirm-dialog` (danger) mit dem Server-Grund bei 409.
- **Auswahlfelder** (`features/household/shared/masterdata-pickers.ts`): `app-room-select` (optional „Alle
  Räume“), `app-category-select` (je Bereich), `app-storage-location-select` — dünne Hüllen um `app-select`,
  Beschriftung über `app-field`. Archivierte Werte erscheinen nur, wenn sie gerade gewählt sind („(archiviert)“).
- Kein neues Token, keine neuen Symbole, keine neue Bibliothek.

## Haushalt – Home-Farbwelt und Navigation (11.12.2026, Home Phase 03)

Verbindlich: `docs/home/HOME_DESIGN_SYSTEM.md`, `HOME_NAVIGATION_STRUCTURE.md`, `HOME_COMPONENT_INVENTORY.md`.

- **Farbwelt** (freigegeben 11.12.2026): Primary `#A85212`, Amber `#F59A42` (Logo, Grafik nur auf Walnut/dunkel),
  Walnut `#593B2D`, Soft Peach `#FFF0E3`, Warm Canvas `#F8F6F2`, Text `#302722`, Border `#E8E1D9`. Canvas, Text und
  Linie gelten nur unter `[data-area='household']`; dunkel die globalen Nachtflächen, keine erzwungene helle Fläche.
  Kontraste in `npm run check:brand`.
- **Navigation**: `app-area-tabs` mit genau fünf Unterseiten – Übersicht · Aufgaben & Routinen · Einkaufslisten ·
  Vorräte · Inventar (Kurzformen am Handy). Verträge sind eine Ansicht der Übersicht (`?bereich=vertraege`, Rückweg
  „← Übersicht“ als Textknopf 44 px); Inventar zeigt die Geräte ohne Umschalter. Vorräte (bis Phase 06): Karte mit Status „In
  Vorbereitung“, ohne Aktion. Alte Links (`tab=heute`, `tab=zuhause`, …) leiten weiter.
- **Bausteine**: Laden/Fehler/Leer im ganzen Haushalt über `app-state-block`, Suche über `app-search-field` (vorher
  eigene Kopien). Kein neuer Baustein, kein neues Symbol, keine neue Bibliothek.
- **Aufgaben & Routinen** (Home Phase 04, 12.12.2026, `docs/home/HOME_TASKS_AND_ROUTINES.md`): Ansichts-Chips Heute ·
  Anstehend · Überfällig · Routinen · Erledigt; Filterzeile `.filters` (je `app-select`, 160–220 px, am Handy volle
  Breite, Beschriftung über `ariaLabelledby`); Zeilenmenü `app-row-menu` je Aufgabe; Aufklappbereiche `.task__extra`
  (Verschieben mit `app-date-picker`, Verlauf als ruhige Liste) unter der Zeile; Archiv als eigene Gruppe unter
  „Erledigt“. Formular: `.weekday-chip` (Wochentage, 44 px, `aria-pressed`, Fokus `--focus-ring`) und Vorschau
  `.repeat-preview`. Nur bestehende Tokens und Symbole.
- **Einkaufslisten** (Home Phase 05, 12.12.2026, `docs/home/HOME_SHOPPING_LISTS.md`): drei neue Dialog-Bausteine im
  Einkauf, alle auf `app-modal` und den Haushalt-Formularstilen: `app-shopping-checkout` (Artikelliste `.lines` mit
  `app-done-toggle` und Mengenfeld je Zeile, max. 40vh scrollend, `flex-shrink: 0` im scrollenden Dialog; Geschäfts-
  Chips 36 px; Betragsfeld aus dem bisherigen Dialog übernommen), `app-shopping-history` (Umschalter „Diese Liste ·
  Alle Listen“ mit `aria-pressed`, aufklappbare Einkäufe `.trip` 56 px) und `app-shopping-templates` (Zeilen `.tpl` mit
  „Auf die Liste“ 44 px und `app-row-menu`, Umbenennen/Löschen inline). Einkaufsmodus (`shopping-mode.scss`):
  `.mode-dock` sticky über der Handy-Navigation, stapelt `.checkout-bar` (dann nicht selbst sticky), `.mode-undo`
  (48 px, Schatten `--shadow-overlay`) und `.mode-add` (Eingabe 48 px, +-Knopf in `--household-accent` mit
  `--text-on-accent`). Global (`styles.css`): „Nach oben“ am Handy aus, solange `.checkout-bar` oder `.mode-dock` da
  sind. Chip `.chip--due` (Rand 45 % Haushaltsfarbe). Kein neues Token, kein neues Symbol, keine neue Bibliothek.
- **Vorräte** (Home Phase 06, 12.12.2026, `docs/home/HOME_PANTRY_MANAGEMENT.md`): ersetzt die Karte „In
  Vorbereitung“. Ansichts-Chips Alle · Läuft ab · Wenig da · Archiv (wie Aufgaben, 44 px, Zähler); Karte „Im Blick
  behalten“ mit einzeiligen Hinweis-Knöpfen `.hint` (≥ 44 px, linke Kante 4 px: `--danger` für überschrittenes
  Verbrauchsdatum auf `--danger-soft`, `--warning` für MHD/bald auf `--warning-soft`, neutral auf
  `--surface-pressed`) und darunter immer der Haftungssatz (12 px, `--text-secondary`). Werkzeugzeile mit
  `app-search-field` und zwei `app-select` (Lagerort, Kategorie). Produktzeile `.product` (Name fett, Gesamtmenge,
  Lagerorte, nächste Haltbarkeit; Abzeichen `.badge`/`--warn`/`--danger`) und Pillenknopf `.quick` „Verbrauchen“
  (44 px; am Handy nur Symbol, Text bleibt für Screenreader). Neue Dialoge auf `app-modal`/`app-modal-form`:
  `app-pantry-detail` (Chargen `.batch` mit `app-row-menu`, „als Nächstes“ in `--household-accent`, Verlauf `.op` mit
  „Zurücknehmen“, Zurückgenommenes durchgestrichen), `app-pantry-stock-dialog` (ein Dialog für Zugang, Verbrauch/
  Entsorgung, Korrektur, Umlagerung, Haltbarkeit; Chargenwahl `.choice` 52 px als Radioliste, Warnung `.advice` in
  den Statusflächen, Haltbarkeitsart als Pillen `role="radio"`; Entsorgen mit `tone="danger"`),
  `app-pantry-product-form`. Während ein Aktionsdialog offen ist, ist das Detail ausgeblendet (nie zwei Dialoge
  übereinander). Kein neues Token, kein neues Symbol, keine neue Bibliothek.
- **Inventar** (Home Phase 07, 13.12.2026, `docs/home/HOME_INVENTORY_MANAGEMENT.md`): ersetzt die Geräteansicht des
  Reiters Inventar (Verträge bleiben im Ordner). Gleiches Muster wie Vorräte und deren Stylesheets
  (`inventory-tab` nutzt `supplies/supplies-tab.scss`, `inventory-detail` `supplies/pantry-detail.scss`, nur Ergänzungen
  im eigenen SCSS): Ansichts-Chips Alle · Wartung fällig · Garantie läuft ab · Archiv; Karte „Im Blick behalten“ mit
  `.hint`-Knöpfen (überfällig `--danger`, bald `--warning`); Werkzeugzeile mit `app-search-field` und `app-select` (Art,
  Raum); Zeile `.item` mit Art-Symbol (vorhandene Symbole `sofa`, `washer`, `monitor`, `package`), Name, Raum ·
  Hersteller · Modell und einer Zeile für nächste Wartung bzw. endende Garantie. Detail `app-inventory-detail` auf
  `app-modal` mit Produktbild (aus dem geschützten Download als Objekt-URL), Reitern Überblick · Garantie · Wartung ·
  Dokumente (`role="tablist"`, Zähler, 44 px; die Reiterzeile darf in der Flex-Spalte nicht schrumpfen), Zeilen `.inv__row`
  mit `app-row-menu`, Pillenknopf „Erledigt“, Historie mit Kosten und Nachweisen, Dokumentzeilen mit `app-select` für die
  Art; Garantie-Reiter immer mit dem Satz, dass Lumiknot keine gesetzlichen Fristen ausrechnet. Dialoge
  `inventory-item-form`, `inventory-coverage-form`, `inventory-plan-form` (Vorschau der nächsten Termine wie bei
  Routinen), `inventory-complete-dialog`; während einer offen ist, ist das Detail ausgeblendet. Kein neues Token, kein
  neues Symbol, keine neue Bibliothek.
- **Verbindungen aus Lumiknot Home** (Home Phase 08, 13.12.2026, `docs/home/HOME_CONNECTION_ENGINE.md`): ein ruhiger
  Block `.hl` (Rahmen `--border-subtle`, `--radius-md`, Fläche `--surface-card`) mit Titelzeile (Symbol in
  `--text-link`), Statuszeile `.hl__status` (Haken `--success`, abweichend `--warning`, gelöscht/fehlgeschlagen
  `--danger`; Betrag fett, Herkunft und Zeitpunkt als `small`), Aktionen `.hl__actions` (vorhandene `btn-primary`,
  `btn-secondary`, `btn-link`, `btn-danger-link`) und eingeklapptem Verlauf. Eingaben über `app-field`,
  `app-date-picker`, `app-select`; Vorschläge/Duplikate in `.hl__match` (Fläche `--canvas`, Warnung mit Rand
  `--warning`). Bausteine: `app-home-finance-link` (Einkauf/Anschaffung „In Finanzen“), `app-purchase-pantry`
  („In Vorräte“, je Artikel eine Zeile mit Häkchen, Produkt, Menge, Einheit, Lagerort, Haltbarkeit; Ergebnis direkt an der
  Zeile, fehlgeschlagene mit Kante `--danger`; Raster am Handy einspaltig, Eingaben 16 px), `app-low-stock-card` (Karte
  „Wird knapp“ über der Vorratsliste: Auswahl, Liste, Automatik-Hinweis), `app-maintenance-planner` („Im Kalender“ je
  Wartungsplan; Lösen fragt, ob der Termin bleibt), `app-trip-home-prep` (Reise › Übersicht, Karte im Reisestil:
  `.soft`/`.primary`/`.link`, Häkchen in `--travel-fill`, Hinweis nach Absage mit Kante `--warning`). Erfolg erscheint
  erst nach der Serverantwort; ohne Zugriff erscheint der Block nicht. Kein neues Token, kein neues Symbol.
- **Haushaltsübersicht als Dashboard** (Home Phase 09, 13.12.2026, `docs/home/HOME_DASHBOARD.md`): Kopf „Dein Zuhause
  heute“ wie bisher (`.hero`), darin der Tagesfortschritt `.hero__progress` (Text plus Balken `.hero__bar` als
  `role="progressbar"`, wie die übrigen Hero-Elemente Weiß auf `--household-fill` mit abgedunkelter Spur aus
  `color-mix`, kein Balken ohne Aufgaben). Darunter Schnellaktionen
  `nav.quick` als ruhige Pillen `.quick__btn` (Rahmen `--border-subtle`, Symbol in `--text-link`, am Handy zwei Spalten)
  und das Raster `.dash` (zwei Spalten, `grid-auto-flow: dense`, `.dash__wide` volle Breite, ab 960 px einspaltig).
  Karten nutzen `.card` mit `.card__head`; Zeilen `.dash-row` (`--button` als ganze klickbare Zeile, `--check` mit
  Erledigt-Knopf, `__text` Name fett + `small`, `__date`, `__actions`), Zustandskante `.dash-row__mark--danger/--warning`
  (Zustand steht immer zusätzlich in Worten), kleine Aktionsknöpfe `.pill`, „Auf der Liste“ als `.dash-ok` (`--success`),
  Kartenfehler `.dash-error`, veralteter Stand `.dash-stale` (Hinweisfläche, `role="status"`), Vorschau `.dash-preview`.
  Nur Tokens, kein neues Token, kein neues Symbol (`info` statt eines Warnsymbols), keine Diagramme. Schnelldialog
  `app-quick-shopping-item` auf `app-modal-form` mit `app-field`/`app-select`.
- **Haushalt responsiv und barrierearm** (Home Phase 10, 14.12.2026, `docs/home/HOME_RESPONSIVE_AUDIT.md`,
  `HOME_ACCESSIBILITY_AUDIT.md`): Eingaben haben 16 px Schrift bis 640 px **und auf jedem Touch-Gerät**
  (`(pointer: coarse)` in `form-controls.css`, `app-search-field`, globale Suche), damit iPad und große Handys beim
  Antippen nicht zoomen. Fokusring nur als `outline: var(--focus-ring)` – das Token enthält Breite, Stil und Farbe
  (`3px solid var(--focus-ring)` ist ungültig und zeigt keinen Ring). Eingabezeilen mit eingebettetem Feld zeigen den
  Systemring per `:focus-within` an der Zeile. Abhak-Knopf und Zeilenmenü behalten in Rastern 44-px-Spalten, auch am
  Handy. Solange eine feste Leiste unten steht (Einkauf abschließen, Einkaufsmodus), gilt `scroll-padding-bottom: 112px`
  (WCAG 2.4.11). Übersicht „Heute“ bis 560 px: Fälligkeit unter dem Titel; Haushaltskopf bis 360 px ohne
  Mitglieder-Kreise; gewählter Reiter in Detail-Dialogen scrollt ins Bild. Kein neues Token, kein neues Symbol.
- **Rückmeldung mit Aktion** (12.12.2026): „Rückgängig“ in `app-save-feedback` in `--text-primary` statt
  `--brand-primary` (im Dunkelmodus war das dunkel auf dunkel, 1,5 : 1).

## Reisen: Vorschläge zur Reise (18.12.2026, Travel TC2)

`features/travel/overview/trip-suggestions-card.*` (`app-trip-suggestions-card`) zeigt in Reise › Übersicht, was die
Connection Engine zu dieser Reise vorschlägt (`backend/connections/suggestions.py`): Packliste leer, Haushaltsaufgabe
fällt in die Reise, Sparziel oder Budget, und neu gebuchter Flug bzw. gebuchte Unterkunft mit Preis, aber ohne
Reiseausgabe. Die Karte gab es bis dahin nicht, die Vorschläge waren im Frontend unsichtbar.

- **Aufbau** wie `app-trip-home-prep`: `.card` mit Kopf (`bulb`), ein Satz Erklärung, Liste mit Trennlinie
  `--line`. Je Zeile Symbol in `--blue` (`luggage`, `household`, `piggy`, `coins`), Titel fett, Grund in
  `--text-secondary`/`--fs-secondary`, darunter die Aktionen.
- **Aktionen:** erste Aktion `.soft`, weitere und „Ausblenden“ `.link`; alle mindestens 44 px hoch. „Jemand anderes
  übernimmt“ zeigt erst eine Auswahl der Person (`select`, beschriftet) mit „Übergeben“/„Abbrechen“.
- **Zustände:** ohne Vorschläge keine Karte; Ladefehler mit „Erneut versuchen“; während des Speicherns
  `aria-busy` und „Wird gespeichert …“; Erfolg als `role="status"`, Fehler als `role="alert"` in `--error`. Nach der
  letzten Entscheidung bleibt die Karte mit der Rückmeldung und „Gerade gibt es nichts vorzuschlagen.“ stehen.
- Ansicht-Aktionen („Im Budget ansehen“, „Packliste öffnen“, „Flug ansehen“) speichern nichts, sie wechseln den Reiter.
- Seit TC3 (18.12.2026) auch „Check-in für … vormerken“ mit Symbol `ticket` und „Als Aufgabe anlegen“; sonst unverändert.
- Seit TC6 (18.12.2026) auch „Zuhause vor der Abreise vorbereiten“ mit Symbol `home`, „N empfohlene anlegen“ und „Selbst auswählen“. Letzteres öffnet die Auswahl in `app-trip-home-prep`, scrollt dorthin und setzt den Fokus auf deren Überschrift (bei reduzierter Bewegung ohne Animation); nach dem Anlegen lädt die Karte neu.
- Kein neues Token, kein neues Symbol, keine neue Farbe. Geprüft mit axe hell/dunkel bei 390 und 1280 px
  (`e2e/reisen-vorschlaege.spec.ts`).

## Reisen: Responsive- und Mobil-Audit (18.12.2026)

Prüfung aller Reisen-Seiten von 320 bis 1920 px, hoch und quer, mit 200 % Text
(`docs/travel/TRAVEL_RESPONSIVE_AUDIT.md`, `TRAVEL_MOBILE_UX.md`, `TRAVEL_PWA_READINESS.md`). Keine Seite scrollt
waagerecht. Geändert:

- **Seitenleiste** (`layout/app-shell-late.scss`, global): `overflow-y: auto; overscroll-behavior: contain;
  scrollbar-width: thin`. Bei 844 × 390 lagen „Reisen“ und „Personen & Gruppen“ unterhalb des Fensters und waren
  nicht erreichbar. Tooltips sind `title`, nichts ragt aus der Leiste heraus, das abgeschnitten würde.
- **Unsichtbare Klickfläche** für dichte 36-px-Chips: `position: relative` am Knopf, `::before` mit
  `position: absolute; inset: -4px 0` (mit 1-px-Rahmen `-5px 0`), mindestens 8 px Abstand zwischen den Chips. Genutzt
  von `button.pass__chip` (`travel/shared/trip-pass.scss`) und `button.bk__doc` (`travel/bookings/trip-bookings.scss`).
- **Ohne Netz** (`travel.html`, `.state a.secondary` in `travel.scss`): unter der Fehlermeldung ein Satz zu den
  Offline-Kopien und der Link „Offline-Kopien öffnen“ im Stil der Sekundär-Knöpfe (44 px, Radius `--radius-md`, ohne
  Unterstrich), daneben „Erneut versuchen“.
- Kein neues Token, kein neues Symbol, keine neue Farbe. Tests: `e2e/reisen-responsive.spec.ts`,
  `e2e/reisen-offline.spec.ts` (mit axe).

## Wischleisten-Rand und Klickflächen (18.12.2026, O16)

- **`appScrollHint`** (`shared/ui/directives/scroll-hint.ts`): An jede waagerecht scrollende Leiste. Die Direktive
  setzt `data-scroll-hint` und, solange Inhalt verborgen ist, `data-more-start`/`data-more-end` (2 px Spielraum).
  Die Maske steht in `styles.css`: 24 px weicher Rand, nur auf der Seite, hinter der noch etwas liegt. Es ist eine
  `mask-image`, keine Farbfläche, und wirkt deshalb auf jedem Hintergrund und in beiden Modi. Ohne Überlauf erscheint
  kein Rand. Eingebaut in `app-area-tabs`, `app-segmented` (per `hostDirectives`), das Reisen-Untermenü, die
  Reiseauswahl der Übersicht, Kategorien und Tags in Entdecken und die Kategorien der Packliste.
- **Klickflächen 44 px:**
  - Kopfzeile am Handy (`.mobile-brand`, `.icon-button`, `.profile-button` in `app-shell-late.scss`);
  - globale Suche (`.gs__input`, 44 px mit `margin-block: -1px`, Feld bleibt gleich hoch);
  - `app-segmented` (`.seg__option::before`, `inset: -3px 0`, optisch weiter 38 px);
  - `.dc-card__link`.
- Kein neues Token, keine neue Farbe, kein neues Symbol.

### Einstellungen › Abmelden: Fehler sichtbar (27.12.2026)

`.settings-logout` ist während des Abmeldens gesperrt („Wird abgemeldet …“). Scheitert es, bleibt die Seite stehen;
unter dem Knopf steht mittig in `--error`, dass die Person noch angemeldet ist (`appErrorNotice` mit
`persistentError`, wie im Profil). Kein neues Token, keine neue Komponente.

## Reisen: Ladefehler und gescheiterte Klicks (27.12.2026)

- Ein Ladefehler sieht nie aus wie „nichts vorhanden“: „Entwürfe ohne Termin“ und die Karte „Bordkarten“ zeigen
  „… konnten nicht geladen werden.“ (`role="alert"`) mit dem Textknopf „Erneut versuchen“ (`.link`) statt des Leertexts.
- `app-boarding-pass-view` bekommt `error`: Text `.bpv__error` (`--error`, 600, Meta-Größe) unter der Knopfzeile, weil
  die Vollbild-Ansicht die Seite darunter verdeckt. Die Ansicht bleibt nach einem gescheiterten Löschen offen.
- Rote Löschen-Knöpfe (`.bpv__danger`, `.delete-account__confirm`) nutzen jetzt `--button-danger-bg/-fg` statt
  `--error` mit Weiß; im dunklen Modus war der Kontrast nur 2,15 : 1, jetzt 6,54 : 1. Keine neuen Tokens.

## Reisen: Korrekturen aus der Abschlussprüfung (27.12.2026)

- **Akzent:** `--accent`, `--accent-hover`, `--accent-soft`, `--text-link` und `--text-link-hover` stehen in
  `travel/shared/trip-common.scss`. Damit sind Hauptknopf (`app-mobile-action`) und Textlinks auf allen fünf Unterseiten
  in der Reisefarbe. Vorher galten sie nur in `travel.scss`; Entdecken, Flüge und Dokumente zeigten den globalen
  dunklen Akzent.
- **Seitenkopf:** Übersicht, Meine Reisen, Entdecken, Flüge und Dokumente beginnen an derselben Stelle (oben
  `--space-4`, am Handy `--space-3` + `--space-2`, links ohne zusätzlichen Einzug).
- **`app-area-tabs`:** neue optionale Variable `--area-tabs-pad` für den seitlichen Innenabstand bis 420 px (Standard
  2 px, unverändert für die anderen Bereiche). Eine Reise mit sechs Reitern setzt `--space-1`.
- **Bordkarte (`trip-pass`):** Trennpunkte werden links um genau die Punktbreite abgeschnitten, nicht mehr in das Datum
  hinein.
- **Flugkarte:** Das Schild „Hinflug“/„Rückflug“ entfällt, wenn der Titel schon so heißt.
- **Ideenkarten:** ab 481 px bleibt die Knopfbeschriftung einzeilig, der Knopf rückt in die nächste Zeile.
- Keine neuen Farben, Tokens oder Symbole. Absicherung: `e2e/reisen-darstellung.spec.ts`.

## Neue Navigation: Heute · Plan · Alles · + (28.12.2026, D42, V3 Stufe 1)

Hinter `environment.navigationV3` (Standard aus). Die Leisten sind seit 29.12.2026 durch „Hülle und Heute, Konzept B“
(unten) ersetzt; die Regeln zum aktiven Punkt und zu „Alles“ gelten weiter.

- **Leisten** (`layout/app-shell`): drei Ziele als Links, „+“ als Knopf. Handy: vier gleich breite Felder. Rechner: darunter
  die Zwischenzeile „Favoriten“ (schmale Leiste: Trennlinie) und bis zu acht Links in Bereichsfarbe. Gefüllt ist nur der
  aktive Punkt; „+“ hat einen Umriss (2 px, `currentColor`), sonst sähe es aktiv aus.
- **Aktiver Punkt:** genau einer. `aria-current="page"` auf dem Ziel selbst, `"true"` bei „Alles“ auf einer Bereichsseite.
  Der Kalender gehört zu „Alles“ (bis Stufe 3 zu Plan).
- **„Alles“** (`features/directory`, seit 29.12.2026): Suchfeld (`app-search-field`), Favoriten als dieselben Kacheln wie auf
  „Heute“ (`app-favorite-tiles`), darunter Listen mit 48-px-Zeilen in den Gruppen Planung, Zuhause, Finanzen, Reisen und
  Gemeinsam. Rechner: fünf Spalten nebeneinander, Handy: zwei Spalten je Gruppe, unter etwa 370 px eine. Keine Karten um die Listen.
  „Favoriten ändern“ macht aus jeder Zeile einen Umschalter (`aria-pressed`, Plus oder Haken) und aus den Favoriten eine
  Liste mit zwei 44-px-Knöpfen „nach vorn“ und „nach hinten“ statt Ziehen. Der Fokus bleibt am Knopf, der neue Platz wird angesagt.
- **Startansicht** (Einstellungen, nur mit `navigationV3`): Segment-Umschalter wie „Darstellung“ mit Heute, Plan und Alles.
- **Hinter „+“** liegt seit Stufe 4 die Schnellerfassung (eigener Abschnitt unten). Der Knopf „Hinzufügen“ auf der Startseite
  entfällt.
- Untermenüs der Seitenleiste gibt es hier nicht; die Reiter auf den Seiten bleiben.

## Heute: Tag, Im Blick, Morgen (28.12.2026, D42, V3 Stufe 2)

Aufbau überholt durch „Hülle und Heute, Konzept B“ (unten); Zeilen und Abhaken gelten weiter.
Hinter `environment.navigationV3`. Eine Zeilen-Form für alles (`.today-row`, 60 px, Bereichsfeld 36 px); „Im Blick“ und
„Morgen“ nutzen Karte und Zeile des Tagesplans ohne Schiene, Hinweise ohne Zeitspalte (`dashboard-v3.scss`). Rechner: links
der Tag, rechts die beiden kurzen Karten; bis 1100 px untereinander. Keine neuen Farben, Schriften oder Bewegungen.

**Ergänzt 29.12.2026 (alte und neue Navigation):** Zeiten in einer anderen Zeitzone tragen „Ortszeit“ direkt nach dem Bereich,
weil das Ende der Zeile am Handy abgeschnitten wird. Abo-Termine nutzen Symbol und Farbe der Organisation und nennen das Abo.
Fehlt ein Bereich, steht in der leeren Karte „Dein Tag ist gerade nicht vollständig“; „Erneut versuchen“ gibt es nur einmal,
unten auf der Seite.

**Abhaken (29.12.2026, nur neue Navigation):** Bei Aufgaben steht `app-done-toggle` in Bereichsfarbe an der Stelle des
Bereichsfelds, 44 px groß, auf der Zeitleiste. Der Rest der Zeile führt zum Eintrag. Erledigt: Titel durchgestrichen und
gedämpft, Hinweis „Haushalt · erledigt“. Gesperrt: blasser Kreis und „nur ansehen“ direkt nach dem Bereich. Nach dem Antippen
behält der Haken den Tastaturfokus, auch wenn die Zeile den Platz wechselt.

## Plan: Tag, Woche, Monat, Alle Aufgaben (29.12.2026, D42)

Hinter `environment.navigationV3` (`features/plan`). Keine neuen Farben, Schriften oder Symbole.

- **Kopf:** Titel, „Aufgabe“, „Zum Kalender“, `app-area-tabs` mit vier Ansichten. Ansicht, Zeitraum und Filter stehen in der
  Adresse (`ansicht`, `tag`, `woche`, `bereich`, `teilen`, `status`). Beim Wechseln bleibt man am selben Tag.
- **Leiste darunter:** links Zeitraum mit Pfeilen oder der Status (`app-segmented`: Offen, Überfällig, Erledigt), rechts zwei
  `app-select`: Bereich mit Farbpunkt, Persönlich oder geteilt. Bei aktivem Filter „Alles zeigen“. Handy: Auswahlen nebeneinander.
- **Zeile** (ab 56 px): links Symbol (Termin) oder `app-done-toggle` (Aufgabe) in Bereichsfarbe, Titel, darunter Farbpunkt mit
  Bereich und Herkunft, rechts die Uhrzeit. Geteiltes trägt das Personen-Symbol und den Namen des Kalenders oder Haushalts,
  „Von dir geteilt“ oder „Mitreisende“; ohne Marke ist der Eintrag persönlich. Farbe steht nie allein, der Bereich ist genannt.
- **Tag:** Leiste mit sieben Tagen und Punkten je Bereich (68 px hoch, `aria-pressed`), darunter die Karte des Tages.
- **Woche:** je Tag Überschrift und Karte; heute mit kräftigerem Rand. Leere Tage sind eine Zeile ohne Karte, vergangene leere
  Tage der laufenden Woche entfallen. Reisen stehen als Marke am Tag. Rechner: „Reisen“ und „Überfällig“ rechts (360 px), bis
  1024 px darüber.
- **Monat** (`app-plan-month`): 42 Tage mit bis zu drei Einträgen und „+3“, Reisen als Balken, Name am ersten Tag und am
  Zeilenanfang. Handy bis 760 px: Punkte und Linie statt Text. Der gewählte Tag steht daneben, am Handy darunter. Eine
  Tabulatorstelle: Pfeiltasten, Pos1 und Ende wandern, Eingabe wählt. Das Raster bleibt beim Laden stehen.
- **Alle Aufgaben:** Überfällig, Heute, Diese Woche, Später, Ohne Datum; leere Gruppen entfallen. „Erledigt“ zeigt die letzten
  30 Tage ohne Haken.
- **Abgehakt** bleibt durchgestrichen stehen, bis man die Seite verlässt, dazu „Rückgängig“ in der Rückmeldung. Ein gesperrter
  Haken nennt den Grund.

## Schnellerfassung hinter „+“ (29.12.2026, D42, V3 Stufe 4; Handlung zuerst 30.12.2026)

Hinter `environment.navigationV3` (`features/capture`), auf Basis von `app-modal-form`: ab 641 px kompakter Dialog, darunter
Bottom Sheet. Keine neuen Farben, Schriften, Symbole.

- **Auswahl** `.actions`: sechs Handlungen mit Verb (Aufgabe erstellen · Termin erstellen · Ausgabe erfassen · Einkaufsartikel
  hinzufügen · Notiz erstellen · Reise anlegen), Bereichsfarbe nur im Symbolfeld, zwei Spalten, bis 480 px eine. Fokus auf der
  ersten. Darunter gerahmt „In einem Satz“. Kein „Eintragen“, solange nichts gewählt ist.
- **Kurzes Formular:** gleicher Dialog, Titel = Handlung, oben „Etwas anderes“ (zurück zur Auswahl, Eingaben bleiben), erstes
  Feld mit Fokus, unten „Alle Angaben“.

  | Handlung | nötig | optional oder vorbelegt |
  |---|---|---|
  | Aufgabe | Was ist zu tun? | Fällig am, Wohin gehört sie? (nur für mich) |
  | Termin | Titel, Datum | Beginn, Ende; ohne Beginn ganztägig |
  | Ausgabe | Betrag | Wofür?, Kategorie (Vorschlag), Datum (heute) |
  | Einkaufsartikel | Artikel | Menge, Einkaufsliste (ab zwei Listen) |
  | Notiz | Notiz | Titel |
  | Reise | – | öffnet gleich das Formular in Reisen |

- **Alle Angaben** öffnet das Formular des Bereichs (`?neu=…`) und nimmt die Eingaben mit (`QuickAdd.handOver`/`takeDraft`, nur
  im Speicher, nie in der Adresse). Bei Aufgaben für Haushalt oder Reise fehlt der Weg: Das Formular in Organisation ist privat.
- **Fehler** stehen nach dem ersten Absenden am Feld (`app-field [error]`) und verschwinden beim Korrigieren.
- **Verwerfen:** `app-modal-form [changed]` meldet auch Auswahl ohne Tippen (Datum, Umschalter). Übernommene Eingaben schützt der
  nächste Dialog sofort (`UnsavedChanges.carry`).
- **In einem Satz:** ein Eingabefeld mit Beispielen; „Eintragen“ erscheint erst mit Text.
  - Vorschau `.result`: Bereichsfeld 40 px, Art, Titel, eine Zeile mit allem, was sonst gespeichert wird. Mindesthöhe 72 px,
    damit beim Tippen nichts springt; `role="status"`.
  - Nachfrage zwischen Vorschau und Arten: Betrag, Tag oder Kategorie als normales `app-field`.
  - Arten `.kinds`: sechs 44-px-Umschalter (`aria-pressed`), gewählt mit Bereichstönung und Rand in Bereichsfarbe.
- **Wohin gehört sie?** (nur Aufgabe): `app-segmented` Nur für mich, Haushalt, Reise. Vorgabe ist immer „Nur für mich“; darunter
  steht, wer die Aufgabe sehen wird. Bei mehreren Reisen fragt der Dialog, welche. „Aufgabe“ in Plan öffnet gleich dieses Formular.
- **Warnung** (Budget, kein Haushalt, keine Reise): Text und Rand in `--error`, `role="alert"`; der Knopf heißt dann „Trotzdem eintragen“.
- **Danach** `app-save-feedback` mit „Rückgängig“; schlägt es fehl, bietet dieselbe Meldung „Noch einmal“ an.


## Haushalt in der neuen Navigation (31.12.2026, D42, V3)

Version A „Klappkarte“, freigegeben 31.12.2026. Hinter `environment.navigationV3`; ohne Schalter bleibt die Übersicht aus Home
Phase 09. Keine neuen Farben, Schriften, Symbole, Endpunkte oder Rechte. Reiter und Funktionen bleiben alle.

- **Klappkarte** (`household/today/fold*`): eine Karte, zwei Seiten. Links „Heute zu tun“ auf Weiß, rechts die zuletzt verwendete Liste
  auf `--household-soft`; diese Seite trägt als einzige Fläche die Bereichsfarbe. Unter 900 px untereinander, der Einkauf zuerst.
  Seitentitel 32 bis 40 px, Zeilen 60 px (Aufgaben) und 48 px (Artikel) ohne Trennlinien, Kreise auf der Textkante.
- **Aufgaben:** fällige zuerst, darunter bis zu drei „Nächste Routinen“. Der Kreis rechts nennt die zuständige Person in der Farbe
  des Seitenkopfs, gestrichelt mit „?“ heißt „noch niemand“. Wer allein wohnt, sieht keine Kreise.
- **Einkauf:** nur was fehlt, in Ladenreihenfolge, höchstens zehn Zeilen (Handy sechs), dann „und N weitere“. Abhaken mit
  „Rückgängig“, Hinzufügen im Feld darunter („2 l Milch“). Ohne Netz arbeitet die Karte mit demselben Gerätespeicher wie der
  Reiter Einkauf; lässt sich die Übersicht gar nicht laden, bleibt die Liste vom Gerät stehen.
- **„Im Blick“:** höchstens drei Erinnerungen, je eine Haarlinie. Überfälliges zuerst, danach aus jedem Bereich das Dringendste
  (`attentionRows`). Fehlt ein Teil, steht das dort.
- **„Mehr aus dem Haushalt“** klappt Räume, Routinen, Vorräte, Inventar, Reisen, Verträge und „Diesen Monat erledigt“ auf. So steht
  eine Aufgabe zunächst nur einmal auf der Seite.
- **Im Laden** (`shopping-mode-v3.scss`): Der Einkaufsmodus bekommt die ganze Seite, eine Spalte bis 640 px, „Noch 9 Artikel“ als
  Titel, Zeilen 56 px. Am Handy weichen Kopfzeile und Leiste (`NavigationV3.focused`), „Beenden“ bringt sie zurück. Unten eine
  ruhige Fläche mit Feld, Stand und „Einkauf abschließen“.
- **Abschluss:** erst der Betrag (44 px, als Vorschlag benannt), dann Datum und Geschäft, die Artikel zum Aufklappen. „Ohne Betrag
  abschließen“ ist ein gleich hoher, umrandeter Knopf. Gebucht wird weiter erst mit dem Knopf, der den Betrag nennt.

## Organisation in der neuen Navigation (01.01.2027, D42, V3)

Version A „Kalenderblatt“, freigegeben 01.01.2027. Hinter `environment.navigationV3`; ohne Schalter bleiben Übersicht, Formulare
und Aufgabenliste aus Planner Phase 04 bis 06. Keine neuen Farben, Schriften, Symbole, Endpunkte oder Rechte. Alle fünf Reiter bleiben.

- **Kalenderblatt** (`organization/today/org-leaf*`, erbt Daten und Tagesfokus von `OrgToday`): eine Karte, zwei Seiten. Links der Tag
  auf `--organization-soft` mit großer Zahl in `--organization-accent`, darunter die Termine; die einzige Fläche in Bereichsfarbe.
  Pfeile blättern tageweise, „Zurück zu heute“ erscheint nur auf anderen Tagen. Unter 900 px untereinander, der Tag zuerst.
- **„Zu tun“** rechts auf Weiß, immer für heute: „Zuerst“ (Tagesfokus, höchstens drei, hinter „Ändern“ wählbar), „Heute“ und
  Wichtiges „Ohne Datum“. Jede Aufgabe steht einmal: Heute Eingeplantes steht links und lässt sich dort abhaken. Überfälliges
  nennt die Dauer („Seit 2 Tagen überfällig“). „Aufgabe hinzufügen“ öffnet ein Feld an Ort und Stelle.
- **Darunter** drei Spalten ohne Karten, Haarlinien: „Nächste Tage“ (fünf Einträge), „Notizen“, „Projekte und Ziele“. Die Leiste
  „Schnell anlegen“, „Als Nächstes“ und die freie Zeit zwischen Terminen entfallen hier.
- **Ruhiges Formular** (`.form-quiet` in `form-controls.css`): Titel groß mit Linie, danach Zeilen mit Name links und Wert rechts,
  mindestens 56 px. Seltene Angaben liegen hinter einer Zeile („Ort, Kategorie, Zeitzone, Beschreibung“), der Fokus springt ins erste
  neue Feld. Erinnerungen sind eine Zeile mit Auswahl als Text (`app-org-reminder-picker [quiet]`).
- **Serien** (`.scope-cards`): drei Karten in ganzen Worten, „Nur Montag, 21. Dezember“ vorgewählt, „Ab dem 21. Dezember“, „Alle
  Termine der Serie“. Löschen richtet sich nach derselben Auswahl.
- **Aufgabenliste:** Heute, Demnächst, Alle zuerst; die übrigen Ansichten und Listen am Handy hinter „Mehr“. „Alle“ ist nach
  Dringlichkeit gruppiert. Sortieren, Suchen und Filter hinter „Suchen und ordnen“. Das Feld „Aufgabe hinzufügen“ bleibt unten stehen.

## Finanzen in der neuen Navigation (30.12.2026, D42, V3)

Hinter `environment.navigationV3`; `app-private-finance` trägt dann `.finance-v3`. Die fünf Reiter und alle Funktionen bleiben,
keine neuen Farben, Schriften, Symbole. Gerechnet wird weiter nur auf dem Server (`docs/FINANZEN_V1.md` § 6).

- **Farben** (`shared/finance-evergreen-theme.css`): dunkel Karten `--lk-evergreen-950` auf Waldgrün `-900`, Akzent und Füllung
  `--lk-mint-400`; hell unverändert Papier, Weiß, Finanzgrün. Der Grund reicht bis an den Fensterrand.
- **Übersicht** (`overview/finance-overview-v3`): Kopfkarte (zwei Spalten breit), Kommt noch, Budgets, Letzte Transaktionen,
  Sparziele. Ab 1100 px drei Spalten, ab 760 px zwei, darunter eine in derselben Reihenfolge. Budget, Ausgegeben, Geplant und
  Sparziele ergeben zusammen die große Zahl. Ohne Budget: Ausgaben mit der bisherigen Kurve. Der übrige Inhalt der
  bisherigen Übersicht steht unter „Mehr zu diesem Monat“ (`details`).
- **Verfeinerung (31.12.2026, freigegeben):** Kopfkarte von oben nach unten: große Zahl, Diagramm, die vier Beträge in einer Reihe.
  Karten 16 px Radius, `--shadow-subtle` (dunkel fast unsichtbar). „Alle“ in den Kartenköpfen ist Sekundärtext, das Ziel nennt der
  Name für Screenreader („Alle Budgets“).
- **Eine Listenzeile für alles** (`.line`): Feld 40 px (Symbol auf getönter Fläche oder Tag und Monat), Name 500, Betrag rechts, darunter
  die Einzelheit in 14 px. Keine Trennlinien. Budgets und Sparziele zeigen bis zu vier, Transaktionen und „Kommt noch“ bis zu fünf Zeilen,
  damit die unteren Karten auf einer Höhe enden.
- **Monat neben den Reitern** (ab 1360 px, `finance-evergreen-theme.css`): Monat, „Beträge ausblenden“ und „Anderer Zeitraum“ stehen
  rechts in der Reiterzeile, die beiden letzten als Symbol mit `title`. Steht ein Hinweis über der Übersicht, ist der
  Zeitraum-Umschalter offen oder das Fenster schmaler, bleibt es bei der eigenen Zeile.
- **Tagesdiagramm** `app-finance-remaining`: eine Säule je Tag, gefüllt „Bisher übrig“, hell mit Rand „Voraussichtlich“, heute in Tinte.
  Beim Antippen, Zeigen oder mit ← → Pos1 Ende (`role="slider"`) ersetzt der Wert des Tages die Legende; nichts springt oder
  verdeckt Säulen. In Ruhe steht der heutige Betrag nur als große Zahl. Der letzte Tag ist immer der Betrag des Servers
  (`remaining-days.ts`).
- **Budgetbalken** `app-progress-meter`, in der Übersicht 6 px, in den Reitern `--meter-height: 12px`: kräftig ausgegeben, heller
  geplant, leer frei. Darunter stehen die Beträge auch am Handy. Knappste zuerst. Ab 80 % `tone="warning"` mit Wort
  („Bald erreicht“, „Fast ausgeschöpft“), Rot erst über dem Limit.
- **Sparziele:** aktive Ziele als Zeilen wie die Budgets (Prozent, Balken, Betrag, „bis Apr. 2027“ = voraussichtlich am Ziel). Bewusst
  keine Zierzeichnung: Die Höhenlinien vom 30.12.2026 sind entfernt, weil sie wie ein Kursverlauf wirkten und nichts Neues sagten.
- **Übrige Reiter:** Budgets knappste zuerst; Verträge beginnen mit der Summe; Transaktionen zeigen
  die Tagessumme nur bei mehreren Einträgen.
- **„Dein Jahr“** (auch ohne neue Navigation): bis 340 px reichen die Säulen an den Kartenrand, damit jede 24 px breit ist.

## Hülle und Heute, Konzept B (29.12.2026, D42, V3 Stufe 5)

Hinter `environment.navigationV3`. Ohne Schalter bleiben Seitenleiste, Tableiste und Startseite unverändert.

**Kopf ab 761 px** (`layout/app-shell`, `app-shell-v3.scss`): 64 px, volle Breite, Inhalt an der Seitenbreite ausgerichtet.
Reihenfolge Logo · Heute · Plan · Alles · Suche · Benachrichtigungen · Profil · „+ Neu“. Die drei Ziele liegen auf einer Spur,
das aktive ist gefüllt; ab 1200 px mittig, bis 1023 px ohne Symbole. Die offene Suche bekommt eine eigene Zeile und verdeckt
nichts. Es gibt keine Seitenleiste; die Unterseiten der Bereiche bleiben als Reiter auf der Seite.

**Handy bis 760 px:** schwebende Leiste, 60 px, Reihenfolge Heute · Plan · + · Alles, Felder mindestens 44 px, Abstand zum
sicheren Bereich. Durchscheinend über `--glass-surface` und `--glass-filter`. Deckend (`--glass-fallback`), wenn der Browser
keine Weichzeichnung kann oder weniger Transparenz bzw. mehr Kontrast eingestellt ist. Das ist die einzige Glasfläche.

**Nichts verdeckt:** Seitenende, `scroll-padding`, `.mobile-action` und „Nach oben“ rechnen mit `--bottom-nav-clearance`;
Dialoge liegen über der Leiste.

**Fokus nach Dialogen** (alle Bereiche, alte und neue Navigation): Er kehrt zum auslösenden Knopf zurück, auch in Safari, das
Knöpfe beim Anklicken nicht fokussiert (`shared/utils/focus-origin`). Neue Dialoge nutzen `app-modal` oder `FocusOrigin`, nicht
`document.activeElement`.

**Ungespeicherte Eingaben:** Die Rückfrage aus `app-modal-form` gilt in V3 in allen Bereichen, auch bei Zurück-Taste und
Links (`withUnsavedGuard` um die Routen, `CONFIRM_DISCARD` in `app.config.ts`). Das Profil fragt mit `app-confirm-dialog`.

**Bausteine von „Heute“** (`features/dashboard`):

| Baustein | Zweck | Erscheint |
|---|---|---|
| `app-favorite-tiles` (`shared/features/navigation`) | Favoriten als Kacheln, Handy vier je Reihe, genau fünf in einer Reihe; Namen bis 359 px in `--fs-caption`, damit sie einzeilig bleiben | mit mindestens einem Favoriten |
| `.day-main` | „Dein Tag“ und „Morgen“ in einer Karte | immer |
| `app-today-money` | Rest, verbleibender Anteil, Tagessatz, Auge | mit Budget |
| `app-trip-pass` | Bordkarte aus Reisen, unverändert | ab 14 Tagen vor der Reise |
| `.hints` | je höchstens eine: Zahlung, Haushaltsaufgabe, Frist, Reisedokument; am Ende offene Einkäufe | mit mindestens einem Hinweis |

Rechner 7 zu 5 Spalten, bis 899 px untereinander. Bereichsfarbe tragen nur Symbolfelder, „Als Nächstes“, der Budgetbalken und
die Bordkarte. Ist nur Überfälliges übrig, steht es als „Als Nächstes“ und nennt „überfällig“ sichtbar in der zweiten Zeile.
Sind Beträge ausgeblendet, zeigt keine Karte eine Summe, einen Balken oder einen Tagessatz.
