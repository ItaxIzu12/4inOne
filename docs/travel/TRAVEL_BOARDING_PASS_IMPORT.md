# Reisen – Original-Bordkarten importieren

Stand 05.12.2026. Gehört zu Bordkarte Schritt 1 (`docs/BORDKARTE_KONZEPT.md`, freigegeben 22.11.2026) und baut auf der
Flugverwaltung auf (`TRAVEL_FLIGHT_SYSTEM.md`). Ablauf im Detail: `TRAVEL_DOCUMENT_IMPORT_FLOW.md`. Sicherheit:
`TRAVEL_BOARDING_PASS_SECURITY.md`.

## 1. Ziel und Abgrenzung

- Die echte Bordkarte der Airline wird **als Original** (PDF oder Wallet-Datei `.pkpass`) unverändert gespeichert und
  ist während der Reise schnell erreichbar.
- Lumiknot liest die Datei **lokal und deterministisch** (IATA-Standard BCBP, `pass.json` der Wallet-Datei). Keine KI,
  keine externen Dienste, kein OCR.
- Lumiknot **erzeugt keine Bordkarten und keine Codes** und sagt nichts über die Gültigkeit. Angezeigt wird der Code aus
  der Datei; ob er gilt, entscheidet die Airline (Hinweis im Dialog).
- **Nicht** Teil dieses Schritts: Daten aus Buchungsbestätigungen übernehmen (Schritt 2, nicht freigegeben),
  Live-Status (Schritt 3). Buchungsbestätigungen werden nur **erkannt und abgelehnt** (Hinweis auf „Dokumente“).
- Screenshots (PNG/JPG) gehen wie bisher: Der Code wird gelesen (im Browser oder auf dem Server), **das Bild wird nicht
  gespeichert**. Grund: Bilder müssten zum Entfernen von Standortdaten neu kodiert werden – dann wären sie kein
  unverändertes Original mehr.

## 2. Unterstützte Dateien

| Datei | Erkennung | Gelesen wird | Ergebnis |
|---|---|---|---|
| PDF mit Bordkarten-Code | `%PDF-` + Endung `.pdf`, keine aktiven Inhalte | Codes der ersten 3 Seiten (QR, Aztec, PDF417, Code 128) | je IATA-Segment eine Bordkarte |
| PDF ohne lesbaren Code | wie oben, kein BCBP-Code | Text der ersten 3 Seiten, nur für die Unterscheidung | „Original von Hand zuordnen“ |
| PDF einer Buchungsbestätigung | kein BCBP-Code und Stichwörter wie „Buchungsbestätigung“, „E-Ticket“, „Itinerary“, „Rechnung“ ohne „Bordkarte/Boarding Pass“ | – | abgelehnt (`booking_confirmation`) |
| Wallet-Datei, Stil `boardingPass`, Flug | ZIP + Endung `.pkpass`, `archive_is_safe`, `pass.json` ≤ 512 KB | `barcodes`, Anzeigefelder | eine Bordkarte je Segment im Code |
| Wallet-Datei anderer Art | kein `boardingPass` oder `transitType` ≠ Air | – | abgelehnt (`not_boarding_pass`) |
| alles andere | Inhalt oder Endung passt nicht | – | abgelehnt (`type`) |

Grenzen: 10 MB je Datei (Wallet 5 MB), PDFs mit Skripten, Startbefehlen, eingebetteten Dateien, Formular-Aktionen oder
XFA werden abgelehnt (`core/files.pdf_has_active_content`, `active`), beschädigte Dateien ebenso (`damaged`).

## 3. Angaben und ihre Herkunft

Jede Angabe der Vorschau trägt eine Herkunft, die der Dialog **in Worten** zeigt (nicht nur als Farbe):

| Herkunft | Bedeutung | unsicher? |
|---|---|---|
| `code` | aus dem IATA-Code (Name, Flugnummer, Strecke, Sitz) | nein |
| `derived` | Flugtag: Tag im Jahr aus dem Code, Jahr ergänzt | ja, wenn der Tag nicht in die Reise fällt |
| `wallet` | Anzeigefeld der Wallet-Datei (Gate, Zeiten, Gruppe, ohne IATA-Code auch Strecke/Flug) | ja (über Stichwörter gefunden, ändert sich oft) |
| `missing` | nicht enthalten | ja bei Flugnummer, Strecke, Flugtag (nötig für die Zuordnung) |

Korrigieren lassen sich Name, Fluggesellschaft, Flugnummer, Von/Nach (IATA), Flugtag, Abflug, Boarding, Gate, Sitz,
Gruppe. Gespeichert werden die korrigierten Werte; welche Felder korrigiert wurden, steht in `corrected_fields` und in
der Vollbild-Ansicht („Von dir korrigiert: …“). **Der Code selbst wird nie verändert.** Der Buchungscode wird nur
gekürzt gezeigt (`K7••••`) und ist nicht korrigierbar.

## 4. Mehrere Flugsegmente

- Ein BCBP-Code kann mehrere Segmente enthalten (Ziffer 2 = Anzahl). `boarding.parse_bcbp_legs` liest sie nacheinander
  (Pflichtteil, Länge des bedingten Teils hex, nächstes Segment mit 35 Zeichen); ein unlesbares Segment beendet das
  Lesen – lieber ein Segment weniger als ein falsches.
- Ein PDF kann mehrere Codes enthalten (eine Seite je Flug); jedes Segment behält seinen eigenen Code.
- Jedes Segment wird eine eigene Bordkarte (`leg`, `legs`) mit eigenem Flug; alle teilen sich **ein** Original
  (`BoardingPassFile`). Einzelne Segmente lassen sich im Dialog weglassen.

## 5. Flug zuordnen

- Vorschlag je Segment mit denselben Regeln wie bisher (`reisen/boarding_match.py`): gleiche Reise und Tag, dann gleiche
  Flugnummer, nur ohne Nummer gleiche Strecke; mehrere Treffer → kein Vorschlag (`ambiguous`).
- Die Person **bestätigt** die Zuordnung (oder „Keinem Flug zuordnen“). Danach gilt nur noch die gespeicherte Wahl
  (`booking`, `confirmed_at`), auch wenn sich später Flüge ändern – keine automatische Umhängung.
- Auswahl nur aus sichtbaren, nicht stornierten Flügen **derselben** Reise; alles andere lehnt der Server ab.
- Später änderbar in der Vollbild-Ansicht („… · ändern“, `PATCH boarding-passes/<id>/`).
- Bordkarten aus der Zeit vor dem Original-Import (ohne `confirmed_at`) werden weiter automatisch zugeordnet.
- Ohne passenden Flug bietet Lumiknot wie bisher „Als Flug übernehmen“ an (Buchungsdialog, die Person prüft).

## 6. Dubletten, Versionen, unlesbare Dateien

- **Gleiche Datei** (HMAC des Inhalts) in derselben Reise: Vorschau zeigt „schon gespeichert“, der Import wird mit 409
  abgelehnt. Es wird nichts doppelt abgelegt.
- **Gleicher Code** in anderer Datei (z. B. erst PDF, dann Wallet): Segment standardmäßig weggelassen; übernehmen geht
  nur ausdrücklich als neue Version der vorhandenen Karte.
- **Neue Version**: gleiche Person (Name), gleiche Flugnummer, gleicher Tag, anderer Code (z. B. neuer Sitz). Die neue
  Karte bekommt `version + 1`, die alte `superseded_by` – sie bleibt mit ihrem Original unter „Frühere Versionen“
  sichtbar, hängt aber an keinem Flug und geht nicht in den Offline-Speicher. Eine Karte für Mitreisende auf demselben
  Flug ist keine neue Version. Wird die neue Version gelöscht, gilt die alte wieder.
- **Nicht lesbar** (kein BCBP-Code, keine Buchungsbestätigung): Das Original darf gespeichert werden, braucht dann aber
  einen Flug **oder** Strecke und Datum von Hand. Die Karte zeigt statt eines Codes „Zeig am Gate das Original“.

## 7. Unterwegs

- Bordkarten stehen in der Reise-Übersicht (Karte „Bordkarten“) und auf „Flüge & Bordkarten“ am Flug; ein Tipp öffnet
  das Vollbild mit dem Code, darunter **„Original öffnen“** (PDF im Betrachter des Geräts, dort zoombar) bzw. **„In
  Wallet öffnen“** (Wallet-Datei als Download – iPhone bietet „Zu Wallet hinzufügen“).
- **Offline:** Nur der **Code** aktueller Karten liegt auf dem Gerät (bestehend, `boarding-offline.ts`). Das Original
  öffnet sich **nur mit Netz**; ohne Netz sagt die Ansicht das. Ein Offline-Speicher für Originale ist nicht gebaut und
  wird nicht behauptet.
- Bildschirm bleibt an (Wake Lock, wo vorhanden), Code immer schwarz auf Weiß.

## 8. Daten

| Modell | Feld | Zweck |
|---|---|---|
| `BoardingPassFile` | `owner`, `trip`, `file` (privat, verschlüsselt), `content_type`, `name`, `size`, `file_hash` | das unveränderte Original |
| `BoardingPass` | `original` (FK, SET_NULL) | welches Original die Karte trägt |
| | `booking` (FK, SET_NULL), `confirmed_at` | bestätigte Zuordnung |
| | `leg`, `legs` | Segment im Code |
| | `code_hash` | HMAC von Segment + Code, für Dubletten |
| | `version`, `superseded_by` | Versionskette |
| | `corrected_fields` | von Hand korrigierte Angaben |
| | `barcode_format`, `barcode_ciphertext` jetzt leer erlaubt | Original ohne lesbaren Code |

Migration `reisen/0028_boarding_import` (nur hinzufügend; zwei Felder werden nur gelockert).

## 9. API

| Endpunkt | Zweck |
|---|---|
| `POST boarding-passes/preview/` (multipart `file`, `trip`) | prüfen und lesen; **speichert nichts**; Antwort: `kind`, `file`, `format`, `duplicate_file`, `segments[]` (Felder mit `value/source/uncertain`, `suggested_booking`, `ambiguous`, `duplicate_of`, `replaceable`, `suggestion`), `notes`, `flights` |
| `POST boarding-passes/import/` (multipart `file`, `trip`, `segments` JSON `[{leg, add, booking, replaces, fields}]`) | bestätigter Import; Datei wird erneut geprüft; 201 mit den neuen Karten, 400/409 mit Fehlern je Segment |
| `PATCH boarding-passes/<id>/` `{booking}` | Flug bestätigen oder lösen |
| `GET boarding-passes/<id>/original/` | Original, nur Besitzer:in |
| `GET/POST/DELETE` wie bisher | kompatibel; Antworten zusätzlich mit `original`, `confirmed`, `leg`, `legs`, `version`, `superseded_by`, `corrected_fields` |

Fehlerarten (`kind`): `type`, `size`, `damaged`, `active`, `not_boarding_pass`, `booking_confirmation`, `invalid`,
`duplicate_file`.

## 10. Bewusst offen

- Bilder als Original (bräuchte eine Entscheidung zwischen „unverändert“ und „ohne Standortdaten“).
- Originale offline auf dem Gerät (Speicher, Verschlüsselung im Browser, Löschfristen – eigener Schritt).
- Originale im Datenexport: aufgeführt werden nur die Angaben zur Datei, nicht die Datei (sie enthält denselben
  Buchungscode wie der Code, der auch nicht exportiert wird).
- Schritt 2 (Buchungsbestätigung übernehmen) und 3 (Live-Status) bleiben ohne Freigabe ungebaut.
