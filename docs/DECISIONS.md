# Lumiknot — Product Decisions V2

This file records decisions that should not be repeatedly reopened without new evidence.

## D1 — Four domains, one product

Finanzen, Haushalt, Organisation and Reisen are independently useful domains inside one product.

The product is not marketed as “four apps in one”.

## D2 — Connections are the key differentiating layer

A Connection expresses that two real domain objects belong together.

Connections remain optional and do not replace the domain models.

## D3 — Build domains before intelligence

Current build order prioritizes finishing/testing all four areas and settings before Connection Engine V1.

Suggestions come after Connections. Automations come after Suggestions.

## D4 — Private by default

Personal objects remain private unless the user explicitly shares the relevant scope/object.

Membership does not equal universal visibility.

## D5 — Connections do not grant access

Connection visibility follows endpoint permissions. No metadata leaks.

## D6 — Demo data is not real user data

Demo/example content must be isolated and labelled.

Real accounts should not be silently seeded with fake finances, tasks, trips or appointments.

## D7 — Short onboarding

Registration stays minimal. Onboarding personalizes the first experience but does not force detailed life data before value is shown.

## D8 — Today is focused

The start screen shows a few things that matter now. It is not a KPI dashboard for every domain.

## D9 — Search is global and permission-aware

A future global search should search accessible data across domains. It must not be a decorative field.

## D10 — Product UI uses normal icons by default

Daily-use UI should use one consistent standard icon family.

3D/illustration is used selectively for onboarding, marketing, empty states and occasional hero content.

## D11 — Finances are visually restrained

Finances prioritizes trust, readability and clarity over playful decoration.

## D12 — Travel is not the center of Lumiknot

Travel is a useful domain and a strong cross-domain demonstration, but ordinary household/planning/purchase scenarios are equally important.

## D13 — Existing functionality is preserved during design refactors

Visual modernization should not trigger needless rewrites of stable Angular/Django logic.

## D14 — No speculative infrastructure

Do not add queues, event buses, graph databases or AI services before a concrete product requirement justifies them.

## D15 — AI remains optional and subordinate

If AI is added later, it supports workflows such as classification, extraction, summaries or suggestions. Django remains authoritative for permissions and actions.

## D16 — Ownership: private owner, shared household, trip participants

Decided 2 October 2026 (ADR-001 §0). Money belongs to a person (`owner`). Household lists, tasks and the folder belong to household membership. Trips belong to their owner and participants.

The legacy shared household finances are frozen: readable, never written, nothing deleted. A shared household budget, if it ever comes, is a new explicit object.


## D17 — Monatsbudget und Sparziele (korrigiert durch Nutzerentscheidung)

Das Monatsbudget ist der festgelegte Gesamtbetrag für Ausgaben und Sparziele. **Restbudget = Monatsbudget − Ausgaben − Sparreservierungen.** Einnahmen erhöhen das festgelegte Monatsbudget nicht automatisch. Die vorherige Interpretation als reines Ausgabenlimit ohne Sparabzug ist ausdrücklich verworfen.

Der vom Nutzer bei einem Sparziel eingetragene Betrag „bereits gespart“ wird im Zeitraum des Ziels vom Restbudget abgezogen. Ohne Sparrate bleibt dieser Betrag in jedem gültigen Monat reserviert, nicht als wiederholte Buchung. Mit Sparrate gelten die bestehenden Reservierungsregeln: geplante und tatsächliche Beträge werden nicht doppelt gezählt. Pausierte Ziele reservieren nichts. Änderungen und Löschen berechnen die Reservierung neu; es werden keine Transaktionen automatisch erstellt.

`summary.total` entspricht dem Monatsbudget; `summary.available` ist das Restbudget. Dashboard, Demo, Fortschritt und Warnungen berücksichtigen Sparreservierungen. Ohne Monatsbudget bleibt das Restbudget unbekannt; Sparziele können trotzdem gespeichert werden. Bestehende Beträge bleiben unverändert. Keine Datenmigration erforderlich.

**Geplante Ausgaben (11.10.2026, ersetzt „vormerken“).** Begriff in der Oberfläche: **„Geplant“** — nie „vorgemerkt“,
„reserviert“ oder „ausstehend“; „vorgemerkt/pending“ bleibt für spätere echte, noch nicht verbuchte Bankumsätze frei
(PLANNED ≠ PENDING). Geplant sind (1) Transaktionen mit Datum nach heute — sie werden an ihrem Datum ohne Zutun zu
„ausgegeben“ — und (2) wiederkehrende Ausgaben („Kommt jeden Monat wieder“; Regel ≠ Instanz), die im laufenden oder
künftigen Monat noch nicht gebucht sind; sie werden nur berechnet, nie als Transaktion angelegt. **Verfügbar =
Monatsbudget − ausgegeben − geplant − Sparbeiträge** (dieselbe Zahl wie zuvor, nur aufgeschlüsselt). Jede Ausgabe
steht in genau einem Topf; ist ein wiederkehrender Posten im Monat schon eingetragen (auch mit Datum in der
Zukunft), zählt nur dieser Eintrag. Zuordnung: Notiz (ohne Groß-/Kleinschreibung) + Kategorie; Betrag der jüngsten
Buchung vor dem Monat; Datum = derselbe Tag im Monat (am Monatsende gekappt). Ohne Monatsbudget bleibt `available`
null (kein falsches „über Budget“), geplant wird trotzdem gezeigt. Server ist Quelle der Wahrheit: `summary.spent`,
`summary.planned`, `summary.planned_items` (Art, Datum, Kategorie, Betrag) und `summary.budget_categories` (Limit,
ausgegeben, geplant, verfügbar je Kategorie). Code: `finanzen/calculation.py` (seit 28.11.2026; `planned_expenses`,
`recurring_planned`, `budget_categories`); die Demo spiegelt das in `finance-tabs.ts` (`plannedItems`).


## D18 — Alte Finanzoberfläche entfernt

Die eingefrorene Haushaltsfinanzoberfläche und ihr Link wurden entfernt. Alte Frontend-Adressen werden auf `/finanzen` weitergeleitet. Historische Daten und die serverseitige Schreibsperre bleiben erhalten; keine Datenlöschung oder Migration.

## D19 — Modularer Monolith und Zielarchitektur (24.11.2026)

Lumiknot bleibt ein modularer Monolith mit einer eigenen PostgreSQL-Datenbank. Die Zielarchitektur (Schichten,
Abhängigkeitsregeln, öffentliche Schnittstellen je Bereich) steht in `docs/ARCHITECTURE.md` § 3; neue Funktionen müssen
dazu passen. Umbauten nach dem Maßnahmenplan (§ 4) beginnen erst nach Freigabe durch den Nutzer. Bestehende Funktionen
und Daten bleiben erhalten; Migrationen sind additiv, destruktive nur mit Freigabe.

## D20 — Personal AI Core ist ein eigenes System (24.11.2026)

Ergänzt D15. KI kommt später aus dem separat entwickelten Personal AI Core auf demselben Gerät. Lumiknot spricht ihn nur
über das Backend an (authentifizierte API, eigenes versioniertes Format, kein fest verdrahteter Anbieter), ist ohne ihn
voll funktionsfähig (`AI_ENABLED=False` ist Standard) und lässt KI nur Vorschläge machen; Buchungen und sensible Daten
ändert sie nie selbst. Einzelheiten: `docs/AI_INTEGRATION.md`.

**Ergänzung 25.11.2026 — gemeinsamer Personal-AI-Integrationsstandard:** Alle Anwendungen am Personal AI Core nutzen
dieselbe versionierte REST-Schnittstelle mit Fähigkeiten-Abfrage (`/v1/capabilities`). In Lumiknot gibt es genau einen
Adapter (`integrations/ai`) mit den Providern `core` und `mock` (Entwicklung); keine eingebundenen Modelle oder
OCR-Engines (auch Smart Scan nutzt den Core). Neue Fähigkeiten werden im Katalog `docs/AI_INTEGRATION.md` § 4.5
beschrieben und als Erweiterung des gemeinsamen Core umgesetzt.

## D21–D26 — Lumiknot Finance V1, Zielarchitektur (28.11.2026, vom Nutzer freigegeben)

Begründungen, verworfene Alternativen und Formeln: `docs/FINANZEN_V1.md` § 6 und § 10.
Umsetzung schrittweise nach `docs/FINANZEN_V1.md` § 12; jeder Schritt mit voller Testsuite.

- **D21** Geplante Zahlungen werden aus Regeln, Verträgen und Reisen abgeleitet, nicht gespeichert; eine Buchung
  referenziert ihr Vorkommen eindeutig (`rule`, `occurrence_date`).
- **D22** Alle Finanzkennzahlen entstehen in einer Rechenstelle (`finanzen/calculation.py`, Financial Calculation
  Standard); Backend und Demo werden gegen dieselben Referenzfälle getestet.
- **D23** Erstattungen sind ein eigener Typ `REFUND` und wirken im Buchungsmonat der Erstattung.
- **D24** Verträge bleiben im Haushaltsordner; Finanzen verknüpft sie über eine Zahlungsregel, ohne zweites
  Vertragsmodell.
- **D25** Der Sparstand wird aus Beiträgen und Entnahmen abgeleitet; `current_amount` ist nur noch Cache.
  Umgesetzt 29.11.2026: jede Änderung ist eine Buchung mit Art (Migration 0027, `goals/{id}/buchen/`).
- **D26** Belege sind ein eigenes Finanzmodell auf `core/files.py`, kein Fremdschlüssel in einen anderen Bereich.

## D27 — Verträge & Abos: eine Quelle, zwei Ansichten (28.11.2026, Nutzerentscheidung)

Bestätigt D24. Vertragsdaten (Anbieter, Laufzeit, Kündigungsfrist, Verlängerung, Dokumente) bleiben im Haushaltsordner
(`haushalt.FolderEntry`, ein Modell). Die Finanz-Unterseite „Verträge & Abos“ zeigt und bearbeitet dieselben Verträge
über die öffentliche Schnittstelle des Haushalts und verbindet sie mit einer Zahlungsregel (`PaymentRule`,
`source_type='CONTRACT'`). Keine doppelte Pflege.

## D28 — Individuelle Budgetzeiträume zusätzlich zum Monatsbudget (28.11.2026, Nutzerentscheidung)

Erweitert `docs/FINANZEN_V1.md` § 3.4. Neben dem Monatsbudget gibt es Budgets mit freiem Zeitraum (Von–Bis), optional
auf Kategorien, eine Reise oder den Haushalt bezogen. Sie laufen **parallel** und werden nie zum Monatsbudget addiert;
jede Transaktion zählt je Budget höchstens einmal. Neues Modell, additive Migration.
Umgesetzt 28.11.2026 (`finanzen.PeriodBudget`, `calculation.period_budget_figures`); überschneidende Budgets sind
unabhängige Sichten, Summen über mehrere Budgets werden bewusst nicht gebildet.

## D29 — Reisen: Freeze aufgehoben, Spezifikation „Lumiknot Travel“ verbindlich (30.11.2026, Nutzerentscheidung E12)

Der Freeze aus `docs/REISEN_V1.md` („nur Korrekturen, bis alle vier Bereiche getestet sind“) ist aufgehoben. Reisen ist
nach Finanzen der nächste Ausbaubereich. Verbindliche Grundlage: `docs/reisen/REISEN_PRODUCT_SPECIFICATION.md`, Umfang
und Reihenfolge `docs/reisen/REISEN_V2_SCOPE.md` (im Auftrag „Travel V1“, im Projekt „Reisen V2“). Jede Stufe endet mit
vollem Testlauf; Migrationen bleiben additiv. Markenentscheidungen E1–E3 (Travel Editorial) im selben Zug freigegeben
(`docs/BRAND_IDENTITY.md` § 12, `docs/SECTION_IDENTITY.md`). Offen bleiben E4–E11 (vor der jeweiligen Stufe).

## D30 — Reisen V2: Buchungen ohne automatische Datenübernahme, Flughafen-Zeitzonen aus `airportsdata` (30.11.2026, Nutzerentscheidung E4, E7)

- **E4:** Die bisherigen Felder `Trip.accommodation`, `accommodation_area`, `free_cancellation_until`, `transport_type`
  und `transport_note` bleiben bestehen und werden **nicht** automatisch in das neue Buchungsmodell migriert. Je Reise
  kann die Person sie auf Wunsch „in Buchung umwandeln“; bis dahin zeigt die Reise beide Quellen ohne Doppelung.
- **E7:** Zeitzonen von Flughäfen (IATA → IANA-Zone) kommen aus dem Python-Paket `airportsdata` (Version `20261103`,
  MIT-Lizenz, keine weiteren Abhängigkeiten, Python ≥ 3.12; Metadaten am 30.11.2026 auf PyPI geprüft), lokal, ohne
  Abruf von außen. Fehlt ein Flughafen, wählt die Person die Zeitzone von Hand (Suche über die IANA-Liste).

## D31 — Finanz-Kategorie „Reisen“ folgt der neuen Reisefarbe (01.12.2026, Nutzerentscheidung)

Automatisch vergebene „Reisen“-Farbe in Finanzen von `#197390` auf `#126f9c` (Travel Editorial, E1). Migration
`finanzen/0028_category_color_travel_editorial` färbt nur private Kategorien mit genau der alten automatischen Farbe um;
Haushalts-Kategorien und selbst gewählte Farben bleiben unverändert; rückwärts umkehrbar (Muster 0023/0024).

## D32 — Reisedokumente: Ausweis-Scans verschlüsselt, Kontingent 250 MB je Person (01.12.2026, Nutzerentscheidung E10)

- Dateien der Kategorien Ausweis/Visum (freiwillig abgelegte Scans) werden zusätzlich verschlüsselt gespeichert – eigener
  Schlüssel nach dem Muster `BOARDING_PASS_KEYS` (erster verschlüsselt, weitere entschlüsseln noch; ohne Angabe vom
  `SECRET_KEY` abgeleitet). Alle übrigen Reisedokumente liegen wie andere Uploads in der privaten Ablage ohne URL
  (`core/files.py`), Abruf nur über geprüfte Endpunkte.
- Ein Ausweis muss nie als Datei gespeichert werden; für die Gültigkeitserinnerung genügen Art, Land und Ablaufdatum.
- Speicherkontingent für Reisedokumente: 250 MB je Person; darüber lehnt das Backend neue Dateien mit klarer Meldung ab.

## D33 — Reisebudget in Finanzen auch bei fremder Reisewährung (02.12.2026, Nutzerentscheidung E6)

Die Verbindung „Reisebudget in Finanzen planen“ (`TRIP_FINANCE`) lehnt Reisen in fremder Währung nicht mehr ab. Weil
Finanzen in V1 ausschließlich in Euro rechnet (`docs/FINANZEN_V1.md` Nr. 6, D21–D26), wird das Budget zum aktuellen
EZB-Richtkurs (`core/fx.py`) in Euro umgerechnet, auf ganze Euro gerundet und als geplante Ausgabe im Abreisemonat
gezeigt – mit dem Hinweis „≈ aus JPY (Richtkurs)“ im Titel und „der tatsächliche Kurs deiner Bank kann abweichen“ in der
Vorschau. Ohne aktuellen Kurs wird nichts geplant und nichts geraten. Weiter gilt: nur die Person, die die Reise angelegt
hat; eine Ausgabe mit dem Reisenamen im selben Monat ersetzt den Planwert; Reiseausgaben werden nicht gebucht. Sobald
Finanzen mehrere Währungen kann, folgt die Umrechnung der Heimatwährung.

## D34 — Abwesenheit im Haushalt: nur auf Wunsch, nur Name und Zeitraum (02.12.2026, Reisen V2 Stufe 6)

Reisen kann im eigenen Haushalt zeigen, dass jemand unterwegs ist (`TRIP_ABSENCE`, Connection Engine V2). Weil das
erstmals etwas aus einer persönlichen Reise für andere Personen sichtbar macht, gilt: aus, bis die reisende Person es
für genau diese Reise einschaltet (auch Mitreisende nur für sich selbst); im Haushalt erscheinen nur ihr Name und der
Zeitraum – kein Titel, kein Ziel, keine Mitreisenden, keine Buchungen. Alles wird bei jedem Lesen geprüft
(Mitgliedschaft im selben aktiven Haushalt, Zugriff auf die Reise, nicht abgesagt) und nichts kopiert; Haushalt verlassen,
aus der Reise entfernt werden, Pausieren, Aufheben oder Löschen der Reise beenden die Anzeige sofort. Sichtbar sind
Reisen, die laufen oder in den nächsten 30 Tagen beginnen.

## D35 — Reisen V2: bewusst nicht enthalten (03.12.2026, Nutzerentscheidung E5, E8, E9, E11) — ersetzt durch D36

Die vier offenen Fragen aus `docs/reisen/REISEN_PRODUCT_SPECIFICATION.md` § 14 sind nach Empfehlung entschieden. Für V2
wird nichts davon gebaut; eine spätere Version kann jede Frage neu stellen, dann mit eigener Freigabe.

- **E5 – Reisen ohne Datum:** Eine Reise hat immer einen Zeitraum (Spalten bleiben Pflicht). Pläne ohne Termin sind
  Ideen in Entdecken (`TripIdea`, Stufe 5) und werden erst mit Zeitraum zur Reise. Countdown, Ablauf, Übersicht und
  Kalender rechnen weiter nur mit festen Daten.
- **E8 – Web-Push für Check-in-Erinnerungen:** nicht in V2. Push bräuchte neue Infrastruktur (VAPID-Schlüssel,
  Push-Dienst, Abo-Verwaltung) und unter iOS eine installierte App. Erinnerungen bleiben in der App (Heute, Übersicht),
  im Kalender und in der E-Mail-Zusammenfassung.
- **E9 – Ideen teilen:** nicht in V2. Ideen bleiben privat (nur die Person, die sie gemerkt hat). Teilen bräuchte
  Freigaben und Rechte je Idee und Regeln für die Übernahme in eine gemeinsame Reise.
- **E11 – Transaktion in Finanzen aus einer Reiseausgabe:** nicht in V2. Reise und Finanzen bleiben nur verknüpft
  (Reisebudget, Sparziel, `TRIP_FINANCE`); Ausgaben bleiben in der Reise. Bei geteilten Ausgaben wäre offen, wessen
  Konto mit welchem Anteil belastet wird, und doppelte Buchungen wären leicht möglich.

## D36 — Reisen V2: E5, E8, E9 und E11 doch gebaut (03.12.2026, Nutzerentscheidung, ersetzt D35)

Der Nutzer hat am selben Tag entschieden, alle vier Erweiterungen vollständig und für den Dauerbetrieb zu bauen. Jede
bleibt freiwillig und ändert an bestehenden Reisen, Ideen, Ausgaben und Finanzen nichts.

- **E5 – Entwürfe ohne Datum:** Status `DRAFT` mit leeren Start-/Enddaten. Schutz für alle bestehenden Stellen: der
  Standard-Manager `Trip.objects` blendet Entwürfe aus (Kalender, Heute, Haushalt, Finanzen, Überschneidung, Übersicht
  rechnen weiter nur mit festen Daten); nur `Trip.with_drafts` und die eigenen Endpunkte `reisen/drafts/` sehen sie.
  Datenbank-Regel `trip_dates_unless_draft`: Entwurf ⇔ beide Daten leer, sonst beide gesetzt und Ende ≥ Beginn.
  Entwürfe gehören nur der Person (keine Mitreisenden, keine Inhalte außer gemerkten Ideen); „Zeitraum festlegen“
  macht daraus eine Reise mit derselben ID (`PLANNED`). Höchstens 100 Entwürfe je Person.
- **E8 – Web Push:** eigene Umsetzung nach RFC 8291 (aes128gcm) und RFC 8292 (VAPID) mit cryptography, PyJWT und
  requests – kein neues Paket; geprüft gegen den Testvektor aus RFC 8291 Anhang A. Ohne `VAPID_PRIVATE_KEY`/
  `VAPID_SUBJECT` ist Push aus. Gesendet wird nur an bekannte Push-Dienste (Google, Mozilla, Apple, Microsoft), nie an
  beliebige Adressen. Themen: Online-Check-in offen, Abflug/Abfahrt in 3 Stunden, „Morgen geht’s los“ (18 Uhr am
  Vortag). Befehl `send_push_notifications` alle 5 Minuten, jede Mitteilung je Person genau einmal (`PushDelivery`),
  höchstens 10 Geräte je Person, abgelaufene Abos werden gelöscht, Abmelden trägt das Gerät aus. Inhalt nur „was und
  wann“. Unter iOS nur als Home-Bildschirm-App (iOS 16.4+).
- **E9 – Ideen im Haushalt teilen:** je Idee ausdrücklich („Im Haushalt teilen“), nur im aktuellen Haushalt, nur
  lesen. Mitglieder sehen die Idee ohne Reise/Entwurf; das Foto nur mit „Foto mitzeigen“. „Zu meinen Ideen“ legt eine
  eigene Kopie ohne Foto und Reise an. Wer den Haushalt verlässt, sieht und teilt dort nichts mehr.
- **E11 – Reiseausgabe in Finanzen übernehmen:** nur wer bezahlt hat (ältere Ausgaben ohne Zahler: wem die Reise
  gehört), nur in die eigenen privaten Finanzen, nie automatisch. Betrag in Euro (Euro-Ausgabe, sonst Kurs vom Tag der
  Ausgabe, sonst heutiger Richtkurs, sonst selbst eintragen – immer änderbar), Kategorie „Reisen“, Herkunft „Aus einer
  Reise“. Vor dem Anlegen schlägt der Dialog passende vorhandene Buchungen vor (±3 %, ±3 Tage) – verknüpfen statt
  doppelt buchen. Je Person und Ausgabe höchstens eine Buchung, je Buchung höchstens eine Ausgabe
  (`connections.TripExpenseBooking`, Datenbank-Regeln). Eine Verbindung Reise → Buchung („Finanziert durch“) lässt die
  Buchung im Reisebudget in Finanzen zählen. Rückgängig löscht nur eine dort angelegte Buchung (weich), eine verknüpfte
  bleibt. Mitreisende erfahren nicht, ob jemand gebucht hat.



## D37 — Reisen: Domänenarchitektur und Modulgrenzen (04.12.2026)

Reisen bleibt eine App im modularen Monolithen, gegliedert nach Verantwortung statt nach Unter-Apps; Flug, Unterkunft
und Transport bleiben Arten einer Buchung (`TripBooking.kind`). Verbindlich beschrieben in
`docs/travel/TRAVEL_DOMAIN_ARCHITECTURE.md` (Entscheidungen A1–A8) und `docs/travel/TRAVEL_MODULE_BOUNDARIES.md`.
Umgesetzt wurden nur verhaltensgleiche, risikoarme Schritte, ohne Migration und ohne API-Änderung:

- **Sichtbarkeit an einer Stelle:** `reisen/access.py` (`trips_visible_to`, `trips_editable_by`, `member_q`,
  `trip_id_param`) ersetzt sieben einzelne Kopien in Views, core-Hooks und Connections.
- **Ein Schlüsselring-Muster:** `reisen/crypto.py` (`BOARDING`, `DOCUMENTS`) ersetzt zwei Kopien; Ableitungs-Kontexte
  und Einstellungsnamen unverändert, gespeicherte Bordkarten, Buchungsnummern und Dokumente bleiben lesbar.
- **Keine View als Bibliothek:** gemeinsame View-Mixins in `reisen/view_mixins.py`; Push-Zustellung in
  `core/push_delivery.py` statt in `core/push_views.py`.
- **Kein `reisen/public.py` auf Vorrat:** erst, wenn ein zweiter Bereich außer `connections` Reisen braucht.
- **Nicht geändert (freigabepflichtig):** Aufteilen von `features/travel/travel.ts` und `reisen/serializers.py`.

## D38 — Reisen: Datenmodell und API-Verträge (04.12.2026)

Die 15 fachlichen Einheiten (Trip bis TravelNote) bilden auf die bestehenden Modelle ab; keine neue Tabelle
(`docs/travel/TRAVEL_DATA_MODEL.md`). Migration `reisen/0022` ist rein hinzufügend: `updated_at` und
Datenbank-Regeln nur für das, was die API schon immer garantiert; eine Vorprüfung bricht bei alten Verstößen ab,
statt Daten umzuschreiben (`docs/travel/TRAVEL_MIGRATION_LOG.md`). Pagination ist optional (`limit`), damit
bestehende Aufrufer unverändert eine Liste erhalten; Sortierung und Filter sind auf Whitelists begrenzt und
antworten bei Unbekanntem mit 400 (`docs/travel/TRAVEL_API_REFERENCE.md`). Dubletten bei Buchungen werden nur
gemeldet, nie blockiert – wie Überschneidungen von Reisen.

## D39 — Reisen: Lebenszyklus aus Entscheidung und Kalender (04.12.2026)

Gespeichert wird nur die Entscheidung einer Person (`Trip.status`: Entwurf, geplant, bestätigt, abgeschlossen,
storniert). Die fachlichen Zustände draft · planned · ongoing · completed · cancelled leitet `reisen/lifecycle.py` bei
jedem Lesen aus Entscheidung und Zeitraum ab (Frontend-Spiegel `shared/trip-lifecycle.ts`); Abschluss und Storno
gewinnen immer gegen den Kalender. Kein Hintergrundprozess schreibt einen Status, deshalb kann keiner eine manuelle
Entscheidung überschreiben. Übergänge, Grenzfälle und Zeitzonen: `docs/travel/TRAVEL_LIFECYCLE_SYSTEM.md`,
`docs/travel/TRAVEL_STATUS_TRANSITIONS.md`. Bestätigt bleibt eine Spielart von geplant; vorzeitiges Beenden lässt
den Zeitraum stehen. Keine Migration.

## D40 — Reisen: Sicherheit und Datenschutz (04.12.2026)

Verdächtige Dateien werden abgelehnt und nie gespeichert – das ist die Quarantäne; eine Ablage mit späterer Freigabe
gibt es erst mit einem Virenscanner. PDFs mit aktiven Inhalten (Skripte, Launch, eingebettete Dateien, Formular-
Aktionen) werden abgelehnt, Archive (Office, Wallet) haben Grenzen für Einträge, entpackte Größe und Verhältnis. Dateien
verschwinden nach dem Commit mit ihrem Datensatz, auch bei Kontolöschung (`reisen/file_cleanup.py`). IDs in Adressen
sind 1–18 Ziffern (`core/converters.py`). Nicht vollständig umgesetzte Maßnahmen sind in
`docs/travel/TRAVEL_SECURITY_MODEL.md`, `TRAVEL_DOCUMENT_SECURITY.md`, `TRAVEL_PRIVACY_CONCEPT.md` und
`TRAVEL_THREAT_MODEL.md` mit ⚠️/❌ gekennzeichnet; offen ist vor allem die Zustimmung zur externen Ortssuche. Keine
Migration.

## D41 — Weltweite Ortssuche nur mit ausdrücklicher Zustimmung (04.12.2026)

Die Ortssuche über Photon (komoot, OpenStreetMap) sendet den Suchtext nur noch, wenn die Person zugestimmt hat
(`UserPreference.external_places`: leer = noch nicht gefragt, nein, ja). Das Ort-Feld fragt einmal im Moment des
Bedarfs, als zwei wählbare Einträge in der Vorschlagsliste („Orte weltweit vorschlagen“ / „Nur meine Orte“); Widerruf
unter Einstellungen › Profil. Begründung: Für Reiseziele und Unterkünfte ist die weltweite Suche wertvoll – „nur eigene
Orte“ hätte neue Ziele nie gefunden. Ein Zustimmungsdialog vorab oder ein Banner hätte ohne Anlass gefragt. Bestehende
Konten verlieren die weltweite Suche, bis sie zustimmen. Die Demo fragt nicht (sendet ohnehin nichts). Migration
`core/0025` (nur hinzufügend).

## D42 — Einstieg nach Tätigkeit statt nach Bereich (freigegeben 28.12.2026)

Die Hauptnavigation besteht aus **Heute**, **Plan**, **Alles** und **+**. Finanzen, Haushalt, Organisation und Reisen
bleiben die fachlichen Bereiche mit eigenen Daten, Rechten und Adressen (D1 gilt fachlich weiter), sind aber keine
Navigationspunkte mehr. Eine Information wird einmal erfasst und dort gezeigt, wo sie gebraucht wird und freigegeben ist.
Heute und Plan speichern nichts Eigenes.

- Umsetzung in Stufen (`docs/LUMIKNOT_V3_PLAN.md`), jede einzeln freizugeben. Bis zum Ende von Stufe 4 liegt die neue
  Navigation hinter dem Schalter `environment.navigationV3` (Standard aus).
- Favoriten ersetzen den Plan wählbarer Bereiche (`docs/BEREICHE_WAEHLBAR_PLAN.md`, zurückgestellt).
- Haushaltsaufgaben erscheinen in Plan immer, aber nur eigene und nicht zugeteilte (Stufe 3).
- Die Schnelleingabe (Stufe 4) nutzt feste Regeln, keine KI (D20).
- Der Freeze von `docs/DASHBOARD_V1.md` ist für Stufe 2 aufgehoben.
- Aussehen (29.12.2026): „Zifferblatt“ ist abgelehnt, Konzept B „Karten“ freigegeben. Hauptnavigation am Desktop waagerecht
  statt Seitenleiste, am Handy als schwebende Leiste. Farben und Schriften bleiben.
