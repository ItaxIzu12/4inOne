# Lumiknot Travel — Architekturprinzipien

Stand 04.12.2026 · verbindlich für alle weiteren Entwicklungsphasen im Bereich Reisen (Lumiknot Travel, technische ID
`travel`, Backend-App `reisen`).

Rangfolge: `AGENTS.md` (zehn Grundsätze, Feature-Protokoll) und `docs/ARCHITECTURE.md` § 8 gelten für alle Bereiche
und gehen vor. Dieses Dokument legt fest, was diese Regeln **für Reisen konkret** bedeuten. Steht hier etwas im
Widerspruch zu `AGENTS.md`, gilt `AGENTS.md`, und dieses Dokument wird korrigiert. Gemeinsame Regeln werden in
`AGENTS.md` geändert, nicht hier kopiert.

Zugehörig: `docs/travel/TRAVEL_QUALITY_STANDARDS.md` (was „gut“ heißt), `docs/travel/TRAVEL_DEFINITION_OF_DONE.md`
(wann eine Phase fertig ist). Fachliche Grundlage: `docs/reisen/REISEN_PRODUCT_SPECIFICATION.md`, Stand der Umsetzung:
`docs/REISEN_V1.md`, Entwicklungsstand: `docs/reisen/REISEN_DEVELOPMENT_STATUS.md`.

---

## 1. Wo Reisen im System liegt

| Schicht | Ort | Darf importieren |
|---|---|---|
| Backend-Domäne | `backend/reisen/` (Modelle, Serializer, Views, Regeln) | `core`, andere Domänen nur über deren `public.py` |
| Bereichsübergreifend | `backend/connections/` (Kalender, Heute, Finanzen, Haushalt, Reiseausgabe → Finanzen) | alle Domänen |
| Gemeinsame Infrastruktur | `backend/core/` (Konten, Haushalte, Dateien, Wechselkurse, Web Push) | keine Domäne |
| Frontend-Bereich | `frontend/src/app/features/travel/` | `core/`, `shared/`, keine anderen `features/` |
| Gemeinsame Oberfläche | `frontend/src/app/shared/` (UI-Bausteine, Connections-Client) | `core/` |

Geprüft durch `backend/core/test_architecture.py` und `npm run check:architecture`. Beide müssen grün bleiben.

## 2. Die elf Prinzipien

### 2.1 Separation of Concerns
- Fachregeln (Zeitraum, Rollen, Aufteilung, Umrechnung) stehen im Backend; das Frontend zeigt an und prüft nur zur
  Bedienhilfe vor. Geprüft wird immer serverseitig.
- Reine Rechenlogik im Frontend liegt in `features/travel/shared/*-logic.ts` (ohne Angular, mit Vitest getestet);
  Komponenten rufen sie auf, statt selbst zu rechnen.
- Wer was sehen darf, entscheiden `reisen/permissions.py` bzw. `trips_visible_to`; Views wiederholen keine eigene
  Rechtelogik.
- Verbindungen zu Finanzen, Kalender, Haushalt und Heute laufen über `connections/` – nie über direkte Importe
  zwischen Domänen.

### 2.2 Single Source of Truth
- Jede Angabe hat genau eine Quelle: Reise und Buchung in `reisen`, Buchung in Finanzen in `finanzen`, Termin im
  Kalender wird bei jedem Lesen aus der Reise berechnet (`AutoLink`), nie kopiert.
- Abgeleitete Werte (Countdown, „unterwegs“, Restbudget, Moments einer Buchung) werden berechnet, nicht gespeichert.
  Ausnahme mit Begründung: Umrechnungs-Schnappschüsse einer Ausgabe (historischer Kurs, `expense_fx.py`).
- Bezeichnungen, Symbole und Farben der Kategorien stehen einmal (z. B. `BUDGET_META`, `IDEA_KIND_META`,
  `TRAVEL_SUBPAGES`) und werden wiederverwendet.
- Dokumentation: ein Thema, ein Dokument. Neue Doku verweist auf bestehende, statt sie zu wiederholen.

### 2.3 Modular Architecture
- Modulare Monolith-Struktur (`AGENTS.md` § 2.1): Reisen ist ein Modul, kein Dienst.
- Teilbereiche bekommen eigene Dateien, sobald sie wachsen (`draft_views.py`, `idea_views.py`, `booking_moments.py`,
  Komponenten je Reiter). `travel.ts` wird beim Arbeiten darin weiter aufgeteilt (Schuld TS6), nicht vergrößert.
- Die fünf Unterbereiche (§ 3) sind eigene Routen mit eigenen Komponenten; gemeinsame Teile liegen in
  `features/travel/shared/`.

### 2.4 Configuration over Hardcoding
- Werte, die sich je Betrieb unterscheiden, kommen aus der Umgebung (`.env`, `config/settings.py`): Schlüssel,
  Anbieter-Adressen, Rate-Limits, Push-Schlüssel. Ohne Wert ist die Funktion aus, nie kaputt.
- Fachliche Grenzen (Höchstzahlen, Fristen, Vorlaufzeiten) stehen als benannte Konstanten am Anfang der Datei
  (`MAX_DRAFTS`, `DEPARTURE_LEAD`, `SUGGEST_DAYS`), nicht als Zahl mitten im Code.
- Farben, Abstände und Radien nur über Tokens (`docs/DESIGN_TOKENS.md`), Markenwerte über
  `core/brand/brand.config.ts`, Titel über `brandTitle()`.

### 2.5 Composition over Inheritance
- Oberfläche aus bestehenden Bausteinen zusammensetzen (`app-modal-form`, `app-field`, `app-date-picker`,
  `app-select`, `app-segmented`, `app-icon`) statt eigene Varianten abzuleiten.
- Backend: kleine Mixins und Hilfsfunktionen (`PrivateResponseMixin`, `WriteThrottleMixin`, `TripScopedModel` als
  einzige abstrakte Basis) statt tiefer Klassenhierarchien.
- Demo-Verhalten über Provider-Tausch (`DEMO_PROVIDERS`), nicht über Verzweigungen in Komponenten.

### 2.6 Type Safety
- Frontend: strikte Typen, keine `any` in neuem Code (`$any` nur im Template für DOM-Ereignisse). API-Typen stehen
  in `data/travel-api.service.ts` und spiegeln die Serializer; Auswahlwerte als String-Literal-Typen.
- Backend: `TextChoices` für Status und Arten, DB-Constraints für Regeln, die nie verletzt werden dürfen
  (Zeitraum, Beträge ≥ 0, Eindeutigkeit), Typannotationen in neuen Modulen.
- Geld immer als `Decimal` bzw. als String über die API; im Frontend nur zum Anzeigen in `number` umwandeln.

### 2.7 Backward Compatibility
- Migrationen nur hinzufügend (`AGENTS.md` § 2.7). Umbenennen, Löschen, Umschreiben von Daten nur mit Freigabe.
- Bestehende API-Felder behalten Name, Typ und Bedeutung; neue Felder sind optional. Neue Werte in Auswahllisten
  dürfen alte Clients nicht brechen (z. B. Entwürfe: eigener Manager und eigener Endpunkt statt neuer Pflichtlogik
  überall).
- Gespeicherte Schlüssel im Browser (`core/offline/offline-keys.ts`), Cookies und URLs (`?trip=`, `?tab=`) bleiben
  gültig.
- Technische Altnamen (`4inone`, `reisen`) bleiben, solange `docs/REBRANDING_MIGRATION.md` nichts anderes sagt.

### 2.8 Privacy by Design
- Privat ist der Standard: Ideen, Entwürfe, Dokumente und „Nur ich“-Buchungen sieht nur die Person selbst.
  Teilen ist ausdrücklich und je Objekt (Mitreisende, Haushalt, Foto nur auf Wunsch).
- Eine gemeinsame Reise gibt nie Zugriff auf Finanzen, Kalender oder Haushalt der anderen (ADR-001); bereichsübergreifend
  wird nur mit den eigenen Daten gerechnet.
- Sensible Werte verschlüsselt und gekürzt angezeigt (Buchungsnummern, Bordkarten, Ausweisdateien); offline nur auf
  ausdrücklichen Wunsch und mit Ablauf.
- Neue personenbezogene Daten kommen in den Datenexport und, wo sie ablaufen, in `cleanup_expired`.
- Mitteilungen (E-Mail, Push) nennen nur „was und wann“, keine Nummern und keine Dokumentinhalte.

### 2.9 Secure by Default
- Jede View: angemeldet, Objekt nur aus `trips_visible_to`/eigenen Daten; fremde IDs ergeben 404, nur lesbare 403.
  Neue Detail-Views kommen in `core/test_permission_matrix.py`.
- Eingaben begrenzen (Länge, Anzahl, Dateigröße/-typ über `core/files.py`, Rate-Limits). Links werden nie vom Server
  abgerufen; ausgehende Anfragen nur an feste, erlaubte Ziele, mit Timeout.
- Keine Geheimnisse im Repository, in Logs oder im Browser-Speicher.
- Neue Funktionen sind ohne Konfiguration sicher aus statt offen.

### 2.10 Mobile First
- Zuerst für 390 px gestalten (geprüft ab 320 px), dann Tablet und Desktop; kein Querscrollen.
- Unterwegs zählt: wichtige Angaben (nächster Schritt, Bordkarte, Unterkunft) ohne viele Klicks und auch offline.
- Bedienelemente mindestens 44 × 44 px, keine Funktion nur per Hover.

### 2.11 Accessibility by Design
- WCAG 2.2 AA als Untergrenze: Kontraste (Travel-Tokens sind gemessen, `docs/DESIGN_TOKENS.md`), Tastatur, sichtbarer
  Fokus, Beschriftungen, `role="status"`/`role="alert"` für Meldungen, `prefers-reduced-motion`.
- Farbe trägt nie allein Bedeutung (immer Text oder Symbol dazu).
- Ruhige Sprache, klare Begriffe, keine Abkürzungen ohne Erklärung – besonders für ältere Nutzer (§ 4 in
  `docs/travel/TRAVEL_QUALITY_STANDARDS.md`).

## 3. Die fünf Unterbereiche (festgelegt)

Quelle: `frontend/src/app/features/travel/shared/travel-subnav.ts` (`TRAVEL_SUBPAGES`). Neue Unterbereiche sind eine
Änderung an der Bereichsstruktur und brauchen eine Freigabe.

| Unterbereich | Route | Inhalt |
|---|---|---|
| Übersicht | `/reisen` | nächste Reise, was ansteht, gemerkte Ideen, Sparfortschritt |
| Meine Reisen | `/reisen/meine-reisen` | Reisen, Entwürfe ohne Termin, Reise mit Reitern (Übersicht, Ablauf, Buchungen, Vorbereitung, Budget, Dokumente) |
| Entdecken | `/reisen/entdecken` | Ideen ohne Datum, im Haushalt geteilte Ideen |
| Flüge & Bordkarten | `/reisen/fluege` | Flüge aus Buchungen, Bordkarten |
| Dokumente & Checklisten | `/reisen/dokumente` | Reisedokumente, Checklisten-Vorlagen |

## 4. Was vermieden wird

- **Keine Microservices, Queues, Worker oder Event-Busse** (`AGENTS.md` § 2.10, D14). Wiederkehrende Arbeit läuft als
  Management-Befehl mit systemd-Timer (`send_push_notifications`, `cleanup_expired`).
- **Keine neuen Frameworks oder Bibliotheken**, wenn Standardbibliothek oder vorhandene Abhängigkeiten reichen (Beispiel
  Web Push: eigene Umsetzung mit `cryptography`, `PyJWT`, `requests`). Neue Abhängigkeit nur mit Grund, fester Version
  und Lizenzprüfung.
- **Keine parallelen Datenmodelle:** keine zweite „Reise“, „Ausgabe“ oder „Notiz“ neben der bestehenden; Erweiterungen
  als Feld, Status oder schmale Zuordnungstabelle (Beispiel `TripExpenseBooking` statt kopierter Buchungen).
- **Keine vorzeitige Überarchitektur:** keine generischen Regel-, Rechte- oder Einstellungsframeworks für ein oder zwei
  Fälle; Erweiterungspunkte erst bei der zweiten konkreten Verwendung.
- **Kein eigenes Designsystem** für Reisen: nur bereichsspezifische Tokens (`--travel-*`, Travel Editorial) auf dem
  globalen System.

## 5. Freigabepflichtig (vor Beginn fragen)

- destruktive oder umschreibende Datenmigrationen;
- grundlegende API-Brüche (Feld entfernen/umbenennen, Bedeutung ändern, Endpunkt entfernen);
- umfangreiche Änderungen außerhalb von Reisen (andere Bereiche nur für gemeinsame Bausteine oder Integrationen);
- neue Unterbereiche, neue Apps, neue Infrastruktur oder externe Dienste;
- Änderungen an der Markenidentität (`docs/BRAND_GOVERNANCE.md` § 5);
- KI-Funktionen (`AGENTS.md` § 2.5).

Entscheidungen werden in `docs/DECISIONS.md` festgehalten.
