# Lumiknot Travel — Komponentenbibliothek

Stand 04.12.2026 · verbindlich. Welcher Baustein welche Aufgabe im Reise-Inhalt übernimmt. Grundsatz
(`AGENTS.md` § 2.2, `docs/BRAND_GOVERNANCE.md`): **erst global wiederverwenden, dann erweitern, dann neu** – keine
Reise-Kopie eines globalen Bausteins. Ein eigener Reise-Baustein entsteht nur bei echter Wiederverwendung oder
fachlicher Darstellung (Bordkarte, Flugkarte). Tokens: `TRAVEL_DESIGN_SYSTEM.md`.

Kennzeichnung: ✅ vorhanden und genutzt · 🆕 am 04.12.2026 neu oder erweitert · ⚠️ teilweise · ❌ bewusst nicht gebaut.

---

## 1. Übersicht der angefragten Bausteine

| Baustein | Umsetzung | Ort | Stand |
|---|---|---|---|
| **Seitenkopf** (Navigation) | `app-travel-page-header` – Symbol, Titel, Untertitel, Schnellaktion, Untermenü; einer für alle fünf Unterseiten (`TRAVEL_APP_SHELL.md` § 3) | `shared/travel-page-header.ts` | 🆕 04.12.2026 |
| **TravelHero** | `app-trip-pass` – die Bordkarte der nächsten Reise auf Deep Ocean (Abreiseort → Ziel, Zeitraum, Tage bis zur Abreise), in der Übersicht als Kopf (`.th-hero`), in der Reise im Modus `detail` | `features/travel/shared/trip-pass.*` | ✅ |
| **TripCard** | `app-trip-pass mode="list"` (bevorstehend, ganze Karte ist ein Knopf) und die kompakte Zeile für vergangene/abgesagte Reisen | `trip-pass.*`, `list/trip-list.html` | ✅ |
| **Aktionsmenü / Werkzeugleiste** (Meine Reisen) | globales `app-row-menu` („…“, Bearbeiten · Duplizieren · Archivieren · Löschen) neben jeder Karte/Zeile; Werkzeugleiste aus `app-search-field`, `app-segmented`, `app-select`; Karte mit Status und optionalem Titelbild (`app-trip-cover-image` → `app-travel-media`) – `TRAVEL_MY_TRIPS.md` | `shared/ui/data/row-menu.ts`, `list/trip-list.*`, `shared/trip-cover-image.ts` | 🆕 05.12.2026 (Menü aus Haushalt nach `shared/ui` gehoben) |
| **Meine Notiz / Noch zu klären** (Reise-Übersicht) | `app-trip-private-note` (Karte mit Schloss, Inline-Textfeld, Speichern/Abbrechen); „Noch zu klären“ als Liste von Knöpfen (Symbol in Bernstein/Rot, Titel, Detail, Pfeil) – `TRAVEL_TRIP_DETAIL.md` | `overview/trip-private-note.ts`, `overview/trip-overview.*` | 🆕 05.12.2026 |
| **Ablauf-Eintrag / Buchungsdetail** (Planung) | Ablauf: „Ohne Uhrzeit“ oben, 44-px-Knöpfe nach oben/unten, Hinweis „Überschneidet sich mit …“; Buchung: Art der Unterkunft, Nächte, Kontakt-Links, Fahrtdauer, Dokument-Chips + „Dokument“ – `TRAVEL_PLANNING_SYSTEM.md`, `TRAVEL_ACCOMMODATION_SYSTEM.md` | `itinerary/trip-itinerary.*`, `bookings/trip-bookings.*`, `shared/planning-logic.ts` | 🆕 05.12.2026 (Symbol `ship` im bestehenden `app-icon`) |
| **DestinationCard** | Ideenkarte in Entdecken: `app-travel-media` (eigenes Foto oder Platzhalter) + Text daneben/darunter | `discover/discover-page.html`, `shared/travel-media/` | 🆕 Bildfläche als Baustein; die Karte selbst hat einen Nutzer und bleibt in der Seite |
| **Ideen-Werkzeugleiste / Favorit / Dubletten-Hinweis** (Entdecken) | Suche + Ansicht + Art wie Meine Reisen, Kategorie-/Tag-Chips (`.dc-chip`, scrollbar), Favoriten-Knopf auf der Bildfläche, Herkunfts-Links, Hinweisblock `.dc-conflict` – `TRAVEL_DISCOVERY_UX.md` | `discover/discover-page.*`, `shared/idea-logic.ts` | 🆕 05.12.2026 (globale `app-search-field`, `app-segmented`, `app-select` wiederverwendet) |
| **BoardingImport** | `app-boarding-import` – Original-Bordkarte prüfen: Datei, Hinweise, je Segment alle Angaben mit Herkunft in Worten, unsichere mit Randstrich, Flugwahl, Dublette/neue Version; `app-boarding-pass-more` darunter in der Vollbild-Ansicht: „Original öffnen“/„In Wallet öffnen“, Korrekturen, Zuordnung ändern | `shared/boarding/boarding-import.*`, `boarding-pass-more.*`, Logik `shared/boarding-import-logic.ts` | 🆕 05.12.2026 (`TRAVEL_BOARDING_PASS_IMPORT.md`) |
| **FlightCard** | `app-flight-card` – Abflug/Ankunft mit Ortszeit, Zone und Tag, Dauer, „+1 Tag“, nur vorhandene Angaben (inkl. Gepäck), Check-in-Leiste mit Quelle und „Eingecheckt“ (`checkIn`-Ausgabe), Abschnitt, „kein Live-Status“; Logik `shared/flight-logic.ts` | `shared/flight-card/` | ✅ neu gestaltet 05.12.2026 (`TRAVEL_FLIGHT_UX.md`) |
| **AccommodationCard** | Unterkunft als Buchung der Art `STAY` (Liste „Buchungen“) und als Zeile in den Reisedaten der Übersicht | `bookings/`, `overview/` | ❌ keine eigene Karte: wäre eine zweite Darstellung derselben Buchung. Kommt, wenn Unterkünfte ein eigenes Foto bekommen |
| **TravelTimeline** | Ablauf je Tag mit Programmpunkten und automatisch eingeblendeten Buchungen | `itinerary/trip-itinerary.*` | ✅ |
| **BookingDetails** | Buchungsliste (Zeile mit Status, Ortszeit, Stornofrist, gekürzter Buchungsnummer) und Buchungsdialog | `bookings/`, `shared/booking-editor/` | ✅ |
| **DocumentCard** | `app-document-list` – Dokumentzeilen mit Art, Gültigkeit, Sichtbarkeit, Offline-Markierung | `shared/document-list/` | ✅ |
| **Checklist** | Packliste und Aufgaben mit dem globalen `app-done-toggle` | `packing/`, `planning/`, `shared/ui/done-toggle` | ✅ |
| **ProgressIndicator** | global `app-progress-meter` (Budget, Gespart in der Übersicht; `role="progressbar"`, Wert in Worten) | `shared/ui/data/progress-meter.ts` | 🆕 in Reisen eingesetzt; ⚠️ Fortschrittsringe (Übersicht, Packliste) und die Zeilenbalken der Vorbereitung sind noch Reise-eigen |
| **BudgetSummary** | Reiter Budget (Gesamtbudget, Kategorien, Ausgaben, Ausgleich) und Block „Budget & Sparen“ der Übersicht | `budget/`, `home/` | ✅ |
| **EmptyState** | global `app-state-block` | `shared/ui/data/state-block.ts` | ⚠️ Reisen nutzt eigene Leerzustände mit zwei Aktionen (z. B. „Reise erstellen“ + „Entdecken“); `app-state-block` erlaubt eine. Angleichen erst mit einer Erweiterung des globalen Bausteins (Stufe B) |
| **StatusIndicator** | global `app-status-label` mit Ton aus `STATUS_LABEL_TONE`; Farben im Reise-Inhalt über die Hooks `--status-<ton>-fg/-bg` → `--travel-status-*` | `shared/ui/data/status-label.ts`, `shared/travel-logic.ts` | 🆕 vier Reise-Kopien (`.status--*` in Kopf, Liste, Buchungen, Flugkarte) entfernt |
| **ConnectionSuggestion** | global `shared/features/connections` (Verknüpfungen, automatische Vorschläge) und `trip-suggestions` (Vorschläge beim Anlegen) | `shared/features/connections/`, `shared/trip-suggestions.ts` | ✅ |

## 2. Neue und erweiterte Bausteine im Detail

### `app-travel-media` 🆕

Bildfläche für eigene Fotos (Ideenbild, später Titelbild der Reise) mit austauschbarem Platzhalter.

| Eingabe | Typ | Bedeutung |
|---|---|---|
| `src` | `string \| null` | Objekt-URL des eigenen Fotos (über den geschützten Endpunkt geladen); leer → Platzhalter |
| `alt` | `string` | Standard `''` (Foto ist Schmuck neben dem Kartentitel) |
| `icon` | `IconName` | Symbol auf dem Platzhalter (Art der Idee) |
| `label` | `string` | Ort/Titel auf dem Platzhalter, nie auf einem Foto |
| `ratio` | `string` | Seitenverhältnis, Standard `16 / 10` |

Platzhalter: Deep Ocean (`--travel-surface-inverse`), Symbol und Ort in `--travel-text-inverse` (12,2:1), Manrope.
Größe des Orts über `--media-label-size` (Handy kleiner). `loading="lazy"`, `object-fit: cover`.

### `app-status-label` – Bereichs-Hooks 🆕 (Stufe B, global)

Jeder Ton liest optional `--status-<ton>-fg` und `--status-<ton>-bg` (Töne `success`, `warning`, `error`, `area`,
`neutral`); ohne Hook gelten die globalen Statusfarben. Travel setzt die Hooks im Reise-Inhalt:

| Reise-/Buchungsstatus | Ton (`STATUS_LABEL_TONE`) | Travel-Token |
|---|---|---|
| Geplant (Reise) · Gebucht (Buchung) | `area` | `--travel-status-planned` |
| Bestätigt | `success` | `--travel-status-ongoing` |
| Abgeschlossen · Geplant (Buchung) | `neutral` | `--travel-status-completed` |
| Abgesagt · Storniert | `error` | `--travel-status-cancelled` |
| Achtung (Frist, fehlende Angabe) | `warning` | `--travel-status-attention` |

### `app-progress-meter` in Reisen 🆕

Budget und Gespart in der Übersicht nutzen jetzt den globalen Balken (vorher eigener `.bar`, für Screenreader
versteckt). Über dem Budget färbt er sich in der Fehlerfarbe, der Text darunter nennt den Betrag.

## 3. Offene Angleichungen (bewusst nicht in diesem Schritt)

| Punkt | Warum offen | Weg |
|---|---|---|
| Fortschrittsringe (Übersicht „Vorbereitung“, Packliste Kategorien) | zwei gleiche CSS-Kopien mit `conic-gradient`; kein globaler Ring | globalen Ring als Variante von `app-progress-meter` (Stufe B), dann beide ersetzen |
| Zeilenbalken in „Vorbereitung“ | kompakte Balken in Knopfzeilen, Grün bei 100 % | mit dem Ring angleichen |
| Leerzustände mit zwei Aktionen | `app-state-block` hat eine Aktion | globale Erweiterung um eine Zweitaktion |
| AccommodationCard | keine eigene Fläche nötig, solange Unterkünfte kein Foto haben | mit Titelbildern (O5) |
| Ideenkarte als eigener Baustein | ein Nutzer | sobald die Übersicht Ideen als Karten zeigt |

## 4. Prüfung

Reisen-E2E (inkl. axe hell/dunkel, 320–1440 px) 117/117 ✅, Unit 721 ✅, `ng build` ✅, `check:brand` mit
Travel-Kontrasten ✅ (04.12.2026).
