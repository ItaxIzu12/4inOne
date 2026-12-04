# Lumiknot Reisen V2 — Umfang („Lumiknot Travel V1“)

Stand: 30.11.2026 · Status: **verbindlicher Umfang, Umsetzung nicht begonnen.** Grundlagen:
`docs/reisen/REISEN_PRODUCT_SPECIFICATION.md` (was), `docs/reisen/REISEN_GAP_ANALYSIS.md` (Abstand zum heutigen
Stand).

**Name:** Der Auftrag nennt diese Stufe „V1“. Im Projekt heißt sie **Reisen V2**, weil `docs/REISEN_V1.md` den heute
gebauten Stand beschreibt. Die Datei liegt nach Projektkonvention unter `docs/reisen/` statt `docs/travel/`.

---

## 1. Ziel der Stufe

Aus dem heutigen Reise-Container wird ein persönlicher Reisebegleiter mit fünf Unterseiten. Kern sind **Buchungen und
Flüge als echte Objekte mit Ortszeit**, **Dokumente** und **Entdecken**. Alles bleibt privat, ohne externe Dienste und
ohne KI. Was heute funktioniert, bleibt funktionsfähig und erreichbar.

## 2. In V2 enthalten

| Bereich | Enthalten |
|---|---|
| Navigation | Untermenü Übersicht · Meine Reisen · Entdecken · Flüge & Bordkarten · Dokumente & Checklisten, alte Adressen leiten um |
| Übersicht | Nächste Reise, bevorstehende Flüge, Vorbereitung, offene Checklisten, anstehende Buchungen, Ideen, Budget + Sparfortschritt (getrennt), Schnellaktionen, Priorisierung nach Reisestatus (feste Regeln) |
| Meine Reisen | Status Entwurf/Geplant/Unterwegs/Abgeschlossen/Abgesagt (kompatibel), Titelbild (eigenes Foto), Suche, Jahr-Filter, Reiter Übersicht · Ablauf · Buchungen · Vorbereitung · Budget · Dokumente, private Notiz |
| Buchungen | Unterkunft, Flug, Zug, Mietwagen, Transfer, Aktivität, Buchungsstatus, verschlüsselte Buchungsnummer, Sichtbarkeit, Anzeige im Ablauf, Kosten als Ausgabe übernehmen |
| Flüge & Bordkarten | manuelle Erfassung mit Flughäfen, Ortszeiten und Zeitzonen, Klasse, Sitz, Check-in-Fristen mit Erinnerung (In-App, Kalender, E-Mail-Digest), Bordkarten-Import (vorhanden) mit Flug-Vorschlag, Verbindung Bordkarte ↔ Flug, Flugarchiv |
| Entdecken | Ideen (Ziel, Sehenswürdigkeit, Unterkunft, Link, Notiz), Kategorien inkl. eigener, eigenes Foto, Übernahme in Reisen mit Bestätigung |
| Dokumente & Checklisten | Dokumente mit Kategorien inkl. eigener, Datei optional, Gültigkeitserinnerung, Sichtbarkeit, offline je Dokument, eigene Vorlagen für Pack- und Vorbereitungsliste |
| Zeitzonen | Ortszeit + IANA-Zone für Buchungen und Programmpunkte, Zielzeitzone der Reise, Altdaten ohne stille Umrechnung |
| Offline | kommende/laufende Reise (Ablauf, Buchungen, Flüge, Bordkarten, markierte Dokumente) auf Wunsch je Gerät, nach der Reise lokal gelöscht |
| Verbindungen | Sparziel-Fortschritt lesen, Ausgabe ↔ Transaktion verknüpfen, Flüge und Check-in im Kalender, geplante Abwesenheit im Haushalt (opt-in) |
| Gestaltung | Travel-Farbwelt, Bereichs-Ausnahme und Bildsprache **nach Freigabe E1–E3**, Flugkarten, Handy/Tablet/Desktop, hell/dunkel |
| Vorbedingungen | Korrekturen V1–V7 aus der Gap-Analyse (Kontrast, 500, Backfill, Throttle, Offline-Bordkarte, Zerlegung `travel.ts`, Tokens) |

## 3. Ausdrücklich nicht in V2

- Buchen, Preise, Preisalarme, Hotel-/Flugpreisabfragen, Bewertungen, weltweiter Reisekatalog
- Live-Flugstatus, Gate-/Verspätungsmeldungen, Online-Check-in in Lumiknot
- E-Mail-Zugriff oder -Weiterleitung, externe Buchungskonten, Kalender-Sync nach außen
- KI aller Art (`extract_document`, `suggest_packing`, Smart Scan, Bordkarte Schritt 2), OCR außerhalb des vorhandenen
  Barcode-Lesens
- Karten, Routen, Wetterdienst, Link-Vorschauen fremder Seiten
- Urlaubstage-Konto in Organisation (Web-Push E8, Ideen teilen E9 und Transaktion aus Reiseausgabe E11 sind seit 03.12.2026 gebaut, D36)
- Entfernungen, CO₂, Reise-Statistiken
- Automatische Datenmigration alter Unterkunftsfelder (E4: nur „in Buchung umwandeln“ auf Wunsch)

## 4. Kompatibilität (Pflicht)

- Alle heutigen Funktionen aus `docs/REISEN_V1.md` und `docs/BORDKARTE_KONZEPT.md` bleiben erhalten: Reisen, Ablauf,
  Aufgaben, Packliste, Budget, Fremdwährung, Aufteilung, Teilnehmer, Einladungen, Bordkarten, Kalender-Verbindungen,
  Demo, Export.
- Alte Adressen (`/reisen?trip=…&tab=…`, `?tab=packlisten|erinnerungen`) funktionieren.
- Datenbank nur additiv. Status `PLANNED`/`CONFIRMED`/`DONE`/`CANCELLED` unverändert gültig. Keine stille Umdeutung von
  Uhrzeiten.
- Demo (`/demo/reisen`) zeigt die neuen Funktionen mit klar gekennzeichneten Beispieldaten. Beispielfotos nur mit
  geklärter Herkunft und Lizenz, sonst die typografische Fläche [A].
- Bestehende Tests bleiben grün oder werden nur mit Begründung an neue Adressen/Texte angepasst.

## 5. Reihenfolge (vorgeschlagen)

Jede Stufe endet mit vollem Testlauf und funktionsfähiger App (`AGENTS.md` § 1, `CLAUDE.md`).

| Stufe | Inhalt | Braucht vorher |
|---|---|---|
| **0 · Fundament** ✅ 30.11.2026 | Korrekturen V1–V5, V7; Zerlegung `travel.ts` ohne Verhaltensänderung (V6, teilweise: Formular-Dialoge folgen mit Stufe 1/2) | erledigt |
| **1 · Marke und Navigation** ✅ 30.11.2026 | Farbwelt, Bereichs-Ausnahme, Bildsprache in Tokens und Doku; neue Reise-Reiter (Vorbereitung zusammengeführt). **Untermenü, Unterrouten und Umleitungen verschoben** in die Stufe, die die erste neue Unterseite bringt (3 oder 5) – vorher hätte das Untermenü nur einen Eintrag | erledigt (E1–E3, E12 freigegeben) |
| **2 · Zeitzonen und Buchungen** ✅ 01.12.2026 | `Trip.timezone`, `TripEvent.timezone`, `TripBooking` (alle Arten), Ablauf mit Buchungen, Reiter Buchungen, Unterkunft umwandeln (E4). Stornofrist-Anzeige aus Buchungen, Kalender und Flughafenliste folgen in Stufe 3 | erledigt (E4, E7) |
| **3 · Flüge & Bordkarten** ✅ 01.12.2026 | Flugangaben an der Buchung, Flughafenliste, Flugseite `/reisen/fluege`, Flugkarte, Check-in-Fristen (Kalender, Heute, E-Mail-Übersicht), Bordkarte ↔ Flug (beim Lesen), Flug-Vorschlag aus BCBP, Archiv, Untermenü aus Stufe 1, Stornofrist aus Buchungen. Kalender über bestehendes `TRIP_ITINERARY` statt neuer Verbindungsart | erledigt |
| **4 · Dokumente & Checklisten** ✅ 02.12.2026 | `TravelDocument` (verschlüsselte Ausweis-/Visum-Dateien, Kontingent, Sichtbarkeit), Download, Gültigkeitshinweise (Heute, E-Mail), eigene Vorlagen, Reiter Dokumente, Seite `/reisen/dokumente`. Offline je Dokument verschoben in Stufe 7 | erledigt (E10) |
| **5 · Entdecken** ✅ 02.12.2026 | `TripIdea` mit eigenem Foto, Links ohne Abruf, Seite `/reisen/entdecken`, Übernahme in Reisen mit Bestätigung (Reise planen, Programmpunkt, geplante Unterkunft) | erledigt |
| **6 · Übersicht und Verbindungen** ✅ 02.12.2026 | Bereichs-Übersicht unter `/reisen` mit Priorisierung (Meine Reisen → `/reisen/meine-reisen`, alte Links gültig), Sparfortschritt aus verknüpften Sparzielen, Abwesenheit im Haushalt (`TRIP_ABSENCE`, opt-in, nur Name und Zeitraum), `TRIP_FINANCE` bei fremder Währung in Euro (E6) | erledigt |
| **7 · Offline und Feinschliff** ✅ 03.12.2026 | Offline-Kopie der Reise und Dokumente (IndexedDB, opt-in je Gerät, Löschen nach Reise und beim Abmelden), Seite `/offline` mit Reisen und Dokumenten, Handy/iPad-Verfeinerung, Bewegung, A11y-Gesamtprüfung aller Reise-Ansichten | erledigt |

## 6. Abnahmekriterien (gesamt)

**Funktion**

- Ein Flug Frankfurt (MEZ) → Tokio (JST) zeigt Abflug und Ankunft in Ortszeit mit Kürzel und „+1“. Auf einem Gerät in
  einer dritten Zeitzone erscheint zusätzlich die Gerätezeit. Die Erinnerung „Check-in öffnet“ kommt zum richtigen
  UTC-Zeitpunkt.
- Ohne eingetragene Check-in-Frist steht „Frist nicht hinterlegt“. Lumiknot zeigt keine errechnete Frist als Fakt.
- Eine importierte Bordkarte zeigt nur den Originalcode. Für Flüge ohne Bordkarte gibt es keine Codeanzeige.
- Ein Flug erscheint einmal als Objekt und abgeleitet in Ablauf, Übersicht, Flugseite, Kalender (falls verbunden) und
  nach der Reise im Archiv. Eine Änderung am Flug ändert alle Ansichten.
- Eine Idee lässt sich in eine Reise übernehmen. Ohne Bestätigung wird nichts angelegt, die Idee bleibt erhalten.
- Ein Dokument ohne Datei (Reisepass: Land + Ablaufdatum) erzeugt eine Gültigkeitserinnerung.

**Datenschutz und Sicherheit**

- Fremde bekommen 404 auf alle neuen Endpunkte (Permission-Matrix).
- Mitreisende sehen keine „nur ich“-Buchungen, Flugdetails, Dokumente, Ideen oder private Notizen.
- Buchungsnummern sind verschlüsselt gespeichert und gekürzt angezeigt.
- Uploads laufen ausschließlich über `core/files.py`. Downloads haben `no-store`, Fremde bekommen 404.
- Kein serverseitiger Abruf von Nutzer-Links. Keine externen Dienste aktiv.
- Datenexport enthält alle neuen Modelle (Vollständigkeitstest grün).
- Offline-Daten werden beim Abmelden und nach der Reise gelöscht.

**Gestaltung und Zugänglichkeit**

- WCAG 2.2 AA hell und dunkel (axe ohne Befund), 320/360/390/430 px, Tablet, Desktop ohne Querscrollen, Touch ≥ 44 px.
- Keine Stock-/KI-Bilder, keine erfundenen Preise, Bewertungen oder Buchungsdaten in App und Demo.
- Logo nur über `<app-brand>`, Farben nur über Tokens (keine Hexwerte in Komponenten).
- `DESIGN_SYSTEM.md`, `DESIGN.md`, `DESIGN_TOKENS.md`, `SECTION_IDENTITY.md` und `BRAND_IDENTITY.md` § 12 sind im
  selben Schritt nachgetragen.

**Technik**

- Backend `pytest`, `manage.py check`, `makemigrations --check`. Frontend `check:architecture`, `check:brand`,
  `check:docs`, `ng test`, `ng build`, E2E Reisen inkl. neuer Specs, Full-Stack-Specs für Upload, Bordkarte und
  Zeitzonen.
- Migrationen nur additiv. Keine neuen Apps (alles in `reisen`, Verbindungen in `connections`). Neue Abhängigkeiten nur
  mit Begründung, Version und Lizenz (E7).
- Ressourcen im Budget (`docs/ARCHITECTURE.md` § 7), Speicherkontingent je Person.

## 7. Vor dem Start zu entscheiden

Aus `docs/reisen/REISEN_PRODUCT_SPECIFICATION.md` § 14. **E1, E2, E3 und E12 sind am 30.11.2026 freigegeben**
(`docs/DECISIONS.md` D29, `docs/BRAND_IDENTITY.md` § 12): Stufe 0 und Stufe 1 können beginnen, sobald beauftragt.
E4 und E7 am 30.11.2026 freigegeben (Stufe 2 kann beginnen): alte Unterkunfts-/Transportfelder werden nicht
automatisch übernommen, nur je Reise auf Wunsch „in Buchung umwandeln“; Flughafen-Zeitzonen aus `airportsdata`
(Version `20261103`, MIT, ohne Abhängigkeiten), sonst manuelle Auswahl mit Suche.
E10 am 01.12.2026 freigegeben (D32): Ausweis-Scans verschlüsselt, 250 MB Speicher je Person – Stufe 4 kann beginnen.
E6 am 02.12.2026 freigegeben (D33, umgesetzt): fremde Reisewährung zum Richtkurs in Euro (Finanzen V1 nur Euro).
E5, E8, E9 und E11 am 03.12.2026 zuerst als „nicht in V2“ entschieden (D35), am selben Tag auf Wunsch des Nutzers doch gebaut (D36): Entwürfe ohne Datum, Web Push, Ideen im Haushalt teilen, Reiseausgabe in Finanzen übernehmen.
