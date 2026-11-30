# Lumiknot Reisen — Bestandsanalyse

> Fortgeschrieben in `docs/reisen/REISEN_CURRENT_STATE_AUDIT.md`, `docs/reisen/REISEN_FEATURE_INVENTORY.md` und
> `docs/reisen/REISEN_DEVELOPMENT_STATUS.md` (Current State Audit vom selben Tag). Bei Abweichungen gelten diese.

Stand: 30.11.2026. Phase „Bestandsanalyse“: **kein Anwendungscode, keine Datenbankstruktur und keine Tests verändert.**
Produktname: **Lumiknot** (der Auftrag nannte noch „Veyora“; seit dem Rebranding vom 28.11.2026 gilt Lumiknot,
`docs/BRAND_IDENTITY.md` § 12).

## 0. Grundlage, Methode, Legende

- Auftrag: Bestandsanalyse des Reisebereichs (Frontend, Backend, Datenbank, Tests, Querschnitt). Der Auftrag nennt
  Bereiche, die es im Produkt bisher nicht oder nur teilweise gibt (Flugverwaltung, Unterkünfte, Dokumente). Sie sind
  unten als „fehlt“ oder „teilweise“ eingeordnet. Daraus folgt **nicht**, dass sie gebaut werden sollen
  (§ 10 und `AGENTS.md` § 4: „Do not add a feature merely because competitors have it“).
- Geprüft wurden: `backend/reisen/` (Models, Serializer, Views, Rechte, Bordkarten, Aufteilung, Hooks, 15 Migrationen),
  `backend/connections/` (Registry, AutoLinks, Today, Trip-Übersicht), `backend/datenexport/`,
  `backend/integrations/ai/`, `config/settings.py`, `frontend/src/app/features/travel/` (46 Dateien, rund 11.000
  Zeilen), Routen, Tokens, PWA-Konfiguration, Offline-Speicher, Unit- und E2E-Tests, dazu `docs/REISEN_V1.md`,
  `docs/BORDKARTE_KONZEPT.md`, `docs/AI_INTEGRATION.md`, `docs/SECTION_IDENTITY.md` und `docs/ROADMAP.md` Phase 5.
- **Tests am 30.11.2026 wirklich gelaufen** (Ergebnisse siehe § 4.1):
  - `pytest reisen connections/tests/test_trip_overview.py core/test_permission_matrix.py datenexport`
  - `ng test --include=src/app/features/travel/**`
  - `playwright test e2e/reisen.spec.ts e2e/boarding-pass.spec.ts --project=chromium`
  - eine Wegwerf-Probe gegen die API im Notizordner, nicht im Repository
- **Nicht gelaufen:** volle Backend- und Frontend-Suite, `ng build`, `check:*`, Full-Stack-Spec `bordkarte.spec.ts`,
  Browser-Sichtprüfung. Aussagen zur Optik stützen sich auf Code, Tests und axe, nicht auf Screenshots.

Kennzeichnung: **[G]** geprüfte Tatsache (Code gelesen oder Test/Probe ausgeführt) · **[D]** steht so in der
Dokumentation, nicht einzeln nachgeprüft · **[A]** Annahme oder Einschätzung.

---

## 1. Vollständig implementierte Funktionen

| Funktion | Stand | Belege |
|---|---|---|
| **Reiseverwaltung** | [G] `Trip` mit Pflicht-Zeitraum (DB-Constraint `end ≥ start`), Status PLANNED/CONFIRMED/DONE/CANCELLED, „Unterwegs“ aus dem Zeitraum berechnet. Reiseart, Verkehrsmittel, Gepäck (Liste), Klima, Abreiseort, Notiz (max. 5000). Meine Reisen mit `?scope=upcoming\|past\|cancelled`. Neue Reisen frühestens ab heute, alte bleiben bearbeitbar. | `reisen/models.py`, `serializers.py` (`validate`), `views.py` (`TripViewSet`) |
| **Überschneidungsprüfung** | [G] serverseitig, nur über sichtbare Reisen, rein informativ | `TripViewSet.overlaps` |
| **Reise-Übersicht** | [G] Countdown, Kennzahlen aus einem Endpunkt (`summary`), Eckdaten, Stornofrist mit Hinweis | `overview/trip-overview.*`, `summary` |
| **Tagesablauf („Ablauf“)** | [G] `TripEvent` mit Art, Beginn und Ende (Ende vor Beginn heißt über Mitternacht), Ort, Notiz. Tage ohne Einträge, „Vor/Nach der Reise“. | `itinerary/*`, `TripEventSerializer` |
| **Planung / Aufgaben** | [G] `TripTask` mit Datum, Uhrzeit und Zuständigkeit (nur Mitreisende). Wer die Reise verlässt, verliert die Zuständigkeit, atomar. | `TripTaskSerializer.validate`, `TripParticipantViewSet.perform_destroy` |
| **Packliste (Checkliste)** | [G] Kategorien, Menge, Notiz, `packed_at`, alle Häkchen zurücksetzen (nur mit Schreibrecht), Vorlagen aus festen Regeln (Klima, Wintersport, Gepäck) | `PackingItem`, `PackingItemViewSet.reset`, `shared/trip-suggestions.ts` |
| **Reisebudget** | [G] Gesamtbudget in Reisewährung (30 EZB-Währungen), Planung je Kategorie (einmal je Reise), Ausgaben mit Originalbetrag und -währung, FX-Schnappschuss vom Backend (nie vom Client), Nachrechnen bei Kursausfall | `TripBudgetCategory`, `TripExpense`, `expense_fx.py`, `core/fx.py` |
| **Wer schuldet wem** | [G] gleiche Aufteilung auf den Cent, wenigste Überweisungen, „beglichen“ nur als Vermerk (`TripSettlement`), Zahler und Begünstigte nur unter Mitreisenden | `split.py`, `test_split.py`, `budget/trip-split.*` |
| **Teilnehmer und Rollen** | [G] OWNER/EDITOR/VIEWER. Hinzufügen nur über Einladung (`POST participants/` = 405), sich selbst entfernen geht immer. | `permissions.py`, `core_hooks.trip_scope` |
| **Bordkarte (Schritt 1)** | [G] Import aus `.pkpass`, Screenshot oder PDF (max. 10 MB, Bild/PDF wird nicht gespeichert). Code verschlüsselt (`BOARDING_PASS_KEYS`), Buchungscode gekürzt, nur für die eigene Person, max. 20 je Reise, eigener Throttle, Löschung 2 Tage nach Flug/Reise. Vollbildanzeige und Offline-Kopie. | `boarding.py`, `boarding_views.py`, `test_boarding.py`, `shared/boarding/*` |
| **Kalender-Verbindungen** | [G] `TRIP_CALENDAR` (Zeitraum und Stornofrist), `TRIP_ITINERARY` (Programmpunkte). Abgeleitet, keine Kopien, Rechte bei jedem Lesen geprüft. | `connections/models.py` `AutoKind`, `auto_links.py` |
| **Reise ↔ Finanzen** | [G] `TRIP_FINANCE` („Reisebudget in Finanzen planen“). Finanzen liest Reisen nur über den Hook `TRIP_SOURCES`. Reiseausgaben erzeugen keine Transaktion [D, laut `REISEN_V1.md` getestet]. | `core_hooks.trip_sources`, `connections/registry.py` |
| **Heute / Startseite** | [G] laufende und bald beginnende Reise, Programmpunkte und fällige Aufgaben | `connections/today.py` |
| **Datenexport** | [G] alle Reise-Modelle inkl. Bordkarten (ohne Chiffretext), Vollständigkeitstest grün | `datenexport/export.py` Z. 251 |
| **Demo** | [G] eigener In-Memory-Provider (`demo-travel-api.ts`, 601 Zeilen) mit Berlin- und Italien-Reise | `data/demo-travel-api.ts` |

## 2. Teilweise implementierte Funktionen

| Funktion | Was da ist | Was fehlt / Lücke |
|---|---|---|
| **Flugverwaltung** | [G] `transport_type = FLIGHT`, Freitext `transport_note`, Programmpunkte der Art „Unterwegs“, Bordkarten mit Strecke/Flug/Datum/Sitz aus dem Code | Kein eigenes Flug-Objekt (Flugnummer, Abflug/Ankunft mit Zeitzone, Terminal). Bordkarte und Programmpunkt sind nicht verbunden: derselbe Flug steht zweimal und kann voneinander abweichen [G]. Check-in-Zeitpunkt und Live-Status sind Schritt 2/3 und noch nicht freigegeben [D]. |
| **Unterkünfte** | [G] Freitext `accommodation`, `accommodation_area`, `free_cancellation_until`; Programmpunkte der Art „Unterkunft“ | Nur **eine** Unterkunft je Reise. Rundreisen mit mehreren Hotels gehen nur über Programmpunkte, die Stornofrist gilt dann nur für eine Unterkunft [G]. Keine Adresse, Buchungsnummer oder Check-in-Zeit als Feld (nur über die Notiz). |
| **Dokumente** | [G] Packlisten-Kategorie „Wichtige Dokumente“ (Häkchen) und Bordkarten | Keine Reisedokumente als Dateien (Pass, Visum, Versicherung, Buchungsbestätigung), keine Gültigkeits-/Ablaufprüfung. `REISEN_V1.md` „Bewusst nicht in V1“ schließt Dokumente aus [D]. Ein Haushalts-Dokumentenmodell mit `core/files.py` gibt es [A: nicht im Detail geprüft]. |
| **Reiseplanung über Bereiche hinweg** | [G] Vorschlags-API `connections/suggestions/` und Endpunkte `…/erinnerungen/`, `…/sparziel/` | [D] im Reisebereich seit V1 ohne Oberfläche. Verknüpfungen stehen nur im Bearbeiten-Dialog. |
| **Ortsvorschläge** | [G] Hook `PLACE_SOURCES`, Komponente `app-place-input` | [D] in Reisen ausgeschaltet, Tests übersprungen (13.11.2026) |
| **Offline / PWA** | [G] Service Worker (`ngsw-config.json`, App-Shell und Assets), Manifest, Bordkarten offline in `localStorage` | Keine Reisedaten offline (Ablauf, Packliste, Unterkunft): unterwegs ohne Netz fehlt genau das, was man braucht [G: `ngsw-config` hat keine `dataGroups`, Offline-Seite liest nur Bordkarten]. |
| **Personal AI Standard** | [G] Reisen ruft den AI-Adapter nirgends auf (kein Import von `integrations` in `reisen/`). Katalog: `suggest_packing`, `extract_document`, `ocr` stehen als „vorgeschlagen“ [D]. | Richtig so (AI erst nach Freigabe, Smart Scan zurückgestellt). Der Teil gilt als „teilweise“, weil die Vorlagen in `trip-suggestions.ts` die deterministische Grundlage für `suggest_packing` sind [D]. |
| **Reisedokumentation** | [G] `REISEN_V1.md` ist ausführlich | Veraltete Verweise: `e2e/travel.spec.ts` heißt jetzt `e2e/reisen.spec.ts` (2×). `BETA_TEST_PLAN.md` nennt noch einen offenen Konflikt in `e2e/travel.spec.ts:82` [G]. Der Kopf „eingefroren“ passt nicht mehr zu den späteren Erweiterungen (Ablauf, Aufteilung, Bordkarte). |

## 3. Fehlende Funktionen

Nur als Bestandsaufnahme. Keine davon ist beauftragt, mehrere sind ausdrücklich zurückgestellt.

| Fehlt | Status laut Doku |
|---|---|
| Buchung übernehmen (PDF/Mail → Vorschlag für Reise, Flug, Hotel) | Bordkarte Schritt 2, **nur nach Freigabe** [D], braucht AI-Fähigkeit `extract_document` |
| Live-Flugstatus, Gate, Verspätung, Benachrichtigung | Schritt 3, externer kostenpflichtiger Dienst, nur nach Freigabe [D] |
| Reisedokumente mit Datei und Ablaufdatum (Pass läuft vor Reise ab) | nicht geplant [D] |
| Mehrere Unterkünfte je Reise | nicht geplant (V1: Freitext genügt) [D] |
| Reiseideen ohne Datum | eigenes Konzept, ausdrücklich nicht in `Trip` [G Docstring] |
| Karten/POIs, Wetterdienst, Kalender-Sync nach außen, Fotos, Reisejournal | „Bewusst nicht in V1“ [D] |
| Reiseinhalte offline (lesen) | nicht dokumentiert [A: naheliegende Lücke für den Einsatz unterwegs] |
| Reise duplizieren / als Vorlage für die nächste nutzen | nicht vorhanden [G: kein Endpunkt] |
| Eigene Packlisten-Vorlagen speichern | nicht vorhanden (nur feste Regeln) [G] |

## 4. Technische Schwachstellen

### 4.1 Testergebnisse (30.11.2026)

| Lauf | Ergebnis |
|---|---|
| Backend: `reisen`, `test_trip_overview`, `test_permission_matrix`, `datenexport` | **177 bestanden** [G] |
| Frontend Unit (Reisen, 6 Dateien) | **78 bestanden** [G] |
| E2E Chromium `reisen.spec.ts` und `boarding-pass.spec.ts` | **34 bestanden, 3 fehlgeschlagen** [G] |

Die drei Fehlschläge (`reisen.spec.ts:167`, `:461`, `:592`) haben **eine** Ursache: axe meldet `color-contrast`
(serious). Der Knopf `.primary` hat weiße Schrift auf `#6cc3e0`, Kontrast **1,99 : 1** statt 4,5 : 1 [G]. Ursache sehr
wahrscheinlich [A, aus dem Code abgeleitet, nicht im Browser bestätigt]: `travel.scss` Z. 96–100 setzt
`background: var(--accent)` und fest `color: #fff`. Im dunklen Modus wird der Reise-Akzent zu `--lk-travel-ink-dark`
(`#6cc3e0`, `theme-dark.css` Z. 37/104), das passende Token `--travel-on` wird nicht benutzt. Ob das mit der
Token-Umstellung vom 28./29.11. kam, ist nicht geprüft [A].

### 4.2 Schwachstellen

| # | Schwachstelle | Beleg | Gewicht |
|---|---|---|---|
| T1 | **HTTP 500 bei ungültigem `?trip=`**: `tasks/?trip=abc`, `expenses/?trip=abc`, `participants/?trip=abc` antworten 500 statt 400/leer. Kein Datenleck, aber Fehlerrauschen im Monitoring und ein unschöner Rand. | [G] Probe ausgeführt. `TripScopedViewSet.get_queryset` und `TripParticipantViewSet.get_queryset` reichen den Wert ungeprüft an `filter(trip_id=…)` weiter. | mittel |
| T2 | **Schreibzugriffe bei GET**: `TripViewSet.get_queryset` ruft bei *jedem* Lesen (Liste, Detail, `summary`, `balances`) `backfill_pending` über alle sichtbaren Ausgaben auf, `TripExpenseViewSet.list` ebenso. | [G] `views.py` | mittel (Leistung, Nebenwirkung beim Lesen) |
| T3 | **`travel.ts` hat 1.641 Zeilen** (dazu `travel.html` 718): alle Dialoge (Reise, Aufgabe, Packstück, Ausgabe, Programm, Teilnehmer, Budget, Vorschläge) in einer Komponente. Die Reiter sind schon ausgelagert. | [G] | mittel (Wartung, Änderungsrisiko) |
| T4 | **Stilbudget umgangen**: `travel-late.scss` existiert nur, weil `travel.scss` die 12-kB-Grenze überschritt. Zusammen 911 Zeilen globaler Bereichs-Stile. | [G] Kommentar Z. 1 | niedrig–mittel |
| T5 | **Feste Farbwerte statt Tokens**: rund 15 Hex-/`light-dark()`-Werte in `travel-late.scss`, `BUDGET_COLOR` mit 7 Hexwerten in `travel-logic.ts`, `color: #fff` in `travel.scss`. Verstößt gegen `AGENTS.md` § 6 („keine Hexwerte in Komponenten“) und ist die Ursache von 4.1. | [G] | mittel |
| T6 | **Rechteprüfung je Objekt mit eigener Abfrage**: `TripAccessPermission`/`TripContentAccessPermission` laden je Prüfung den Teilnehmer neu. `trips_visible_to` nutzt `distinct()` über einen Join. Bei Listen unkritisch (Objekt-Rechte nur bei Detail), aber dieselbe Logik steht viermal (permissions, `reset`, `core_hooks`, `connections/registry`). | [G] | niedrig |
| T7 | **Doppelte Rechenlogik Demo ↔ Backend**: `computeBalances` (Frontend) spiegelt `split.py`, Vorschau-FX spiegelt `expense_fx.py`. Abweichungen fallen nur in Tests auf. | [G] `REISEN_V1.md` und Code | niedrig (bewusst, für die Demo) |
| T8 | **Freitext-Zeiten in der Bordkarte** (`boarding_time`, `departure_time` als `CharField(20)`) und keine Zeitzonen bei `TripEvent`: Abflug und Ankunft in verschiedenen Zeitzonen lassen sich nicht korrekt darstellen. | [G] Model. Wirkung [A] | niedrig, wichtig für Flüge |
| T9 | **Rennbedingung beim 20-Karten-Limit** (`count()` vor `create`, ohne Sperre) | [G] | sehr niedrig |
| T10 | **Kein eigenes `reisen/public.py`**: andere Bereiche nutzen Hooks (`TRIP_SOURCES`) oder importieren `reisen.views.trips_visible_to` direkt (`connections`, `boarding_views`). `connections` darf das (Schicht 3), aber eine View-Funktion als Schnittstelle ist zerbrechlich. | [G] | niedrig |
| T11 | **Doku-Drift** (siehe § 2, letzte Zeile) | [G] | niedrig |

## 5. UX- und Designschwachstellen

| # | Befund | Beleg |
|---|---|---|
| U1 | **Kontrastfehler im dunklen Modus** bei primären Knöpfen (Vorschläge übernehmen, Ablauf, Gesamtansichten) → WCAG 2.2 AA verletzt | [G] axe, § 4.1 |
| U2 | **Reisen nutzt das Design System nicht so weit wie Finanzen**: Finanzen hat seit 29.11. eine Stufe-1-Verfeinerung (Handy/iPad, Symbolknöpfe, Leiste), Reisen nicht. Für Reisen gibt es keinen Eintrag unter „Referenz und Migrationsstand“, der die volle Migration bestätigt. | [G] Git-Verlauf, [A] Migrationsstand nicht im Einzelnen geprüft |
| U3 | **Flug doppelt**: Bordkarte (Übersicht) und Programmpunkt „Unterwegs“ (Ablauf) erzählen denselben Flug an zwei Orten, ohne Bezug | [G] |
| U4 | **Eine Unterkunft je Reise**: Rundreisen passen nur über den Ablauf, „Stornierung · Noch nicht eingetragen“ bezieht sich immer auf die eine Unterkunft | [G] |
| U5 | **Unterwegs ohne Netz** gibt es nur die Bordkarte. Ablauf mit Adressen und Buchungsnummern ist offline nicht da. | [G] |
| U6 | **Großer Reise-Dialog** (Schritte 1–4 plus „Weitere Angaben“ plus Kalender-Schalter) | [D] `REISEN_V1.md`, [A] Wirkung am Handy nicht im Browser geprüft |
| U7 | **Ortsvorschläge aus**: Ziel, Abreiseort und Unterkunft sind reine Textfelder. `currencyForDestination` hängt an Freitext („Tokio, Japan“). | [G]/[D] |
| U8 | Budgetfarben (`BUDGET_COLOR`) liegen außerhalb des Token-Systems und haben im dunklen Modus keine eigene Variante | [G] Werte, [A] Kontrast nicht gemessen |

Positiv [G]: E2E prüft 360/390/430/Tablet/Desktop ohne Querscrollen, Tastaturbedienung, Leer-/Lade-/Fehlerzustände,
44-px-Ziele. Ohne den Kontrastfehler sind die axe-Prüfungen sonst sauber.

## 6. Sicherheitsrisiken

| # | Risiko | Beleg | Einschätzung |
|---|---|---|---|
| S1 | **Klartext-Bordkarte im `localStorage`**: Die Offline-Kopie enthält die entschlüsselte BCBP-Zeichenkette, also vollen Namen und **vollen Buchungscode** (die Anzeige kürzt ihn nur). Damit lässt sich bei vielen Airlines umbuchen. Gelöscht wird erst beim Abmelden. XSS oder ein geteiltes Gerät ohne Abmelden legen das offen. | [G] `boarding-offline.ts` Z. 43, `boarding_views.present` gibt `message` entschlüsselt aus | mittel. Bewusste Abwägung für „offline am Gate“, aber Spannung zu `AGENTS.md` § 2.9 („no secrets in browser storage“). Zu entscheiden: Ablauf nach Flugtag auch lokal, Hinweis beim Speichern, Opt-in. |
| S2 | **Kein Schreib-Throttle für Reiseinhalte**: Finanzen hat `finanzen_write` (60/min), Reisen nur für Bordkarten. Es gibt auch keine Mengengrenze für Aufgaben, Packstücke, Ausgaben oder Programmpunkte je Reise. | [G] `settings.py` Z. 269–299 | niedrig–mittel (nur angemeldete Nutzer, Ressourcenmissbrauch) |
| S3 | **500 bei fehlerhaften Parametern** (T1) | [G] | niedrig (kein Leck, aber Angriffsfläche fürs Rauschen) |
| S4 | **Teilnehmernamen**: Aufteilung zeigt nur Vorname oder E-Mail-Präfix (`split._name`). Das E-Mail-Präfix kann den Namen preisgeben. | [G] | niedrig, bewusst |
| S5 | Rechte insgesamt **solide** [G]: Fremde bekommen 404 (Permission-Matrix grün), Teilnahme gewährt keinen Zugriff auf andere Bereiche, Bordkarten nur für die eigene Person, `Cache-Control: no-store` auf allen Reise-Antworten, Einladungen statt direktem Hinzufügen (keine Nutzer-Enumeration), Upload-Grenzen, Bild/PDF nicht gespeichert, Verschlüsselung mit Schlüsselrotation, Aufräumen per `cleanup_expired`. | | |

## 7. Wiederverwendbare Komponenten

| Baustein | Ort | Wofür wiederverwendbar |
|---|---|---|
| `ModalForm`, `app-field`, `AppDatePicker`, `AppTimePicker`, `AppSelect`, `Modal`, `MobileAction` | `shared/ui/` | alle neuen Reise-Dialoge |
| `AmountInput`, `money-input.ts`, `FxHint`, `HomeCurrency`, `FxService`, `CURRENCY_OPTIONS` | `shared/ui/currency/`, `core/fx/` | jede Betragseingabe in Fremdwährung |
| `app-connections`, `app-auto-links`, `auto-link-rules` | `shared/features/connections/` | weitere Verbindungen ohne Kopie |
| `SubmissionKey` + `@idempotent` | `shared/utils/idempotency`, `core/idempotency.py` | doppelte Anlage verhindern |
| `app-place-input` + `PLACE_SOURCES` | `shared/`, `core/places.py` | Ortsvorschläge (derzeit aus) |
| `BoardingPassView`, `boarding-logic.ts`, `boarding-offline.ts` | `travel/shared/` | Vollbild-Codeanzeige, Offline-Muster |
| `trip-suggestions.ts` | `travel/shared/` | deterministische Basis für `suggest_packing` |
| `split.py` / `computeBalances` | `reisen/`, `travel-logic.ts` | Kosten teilen, auch für Haushalt denkbar [A] |
| `core/files.py`, Throttle `LocalCacheThrottle`, `core/invitations.py` | `backend/core/` | Datei-Uploads (Dokumente), Ratenbegrenzung, Einladungen |
| `TripScopedModel`, `TripScopedViewSet`, `TripScopedSerializer` | `reisen/` | jedes neue Reise-Unterobjekt bekommt Rechte und Filter geschenkt |

## 8. Abhängigkeiten zu anderen Hauptbereichen

| Richtung | Mechanismus | Beleg |
|---|---|---|
| Reisen → `core` | Kontakte, Einladungen, Heimatwährung, FX, Idempotenz, Throttling, Registry-Hooks (`INVITATION`, `CONTACT_SHARING`, `PLACE_SOURCES`, `GUIDE_STEPS`, `CLEANUP_RULES`, `TRIP_SOURCES`) | [G] `core_hooks.py` |
| Finanzen ↔ Reisen | Hook `TRIP_SOURCES` (Finanzen › Budgets liest Reisen), AutoLink `TRIP_FINANCE`, Relationen `FUNDED_BY` zu Sparziel und Transaktion. **Keine** Transaktion aus Reiseausgaben. | [G] |
| Organisation ↔ Reisen | AutoLinks `TRIP_CALENDAR`, `TRIP_ITINERARY` (abgeleitete Kalendereinträge), Relationen zu Aufgabe und Termin | [G] `connections/registry.py` Z. 203–215 |
| Haushalt ↔ Reisen | Relation `AFFECTS` zu Haushaltsaufgabe, Erinnerungen über `trip_overview.reminders` (ohne Oberfläche) | [G] |
| Dashboard / Heute / Suche | `connections/today.py`, `connections/search.py` | [G] |
| Datenexport, Aufräumen | `datenexport/export.py`, `cleanup_expired` | [G] |
| Offline-Seite | importiert `travel/shared/boarding*` (erlaubt: `shared/`) | [G] |
| Architekturregel | Reisen importiert kein anderes Areal und nicht `connections` | [G] grep. [D] `test_architecture.py` erzwingt das (nicht einzeln gelaufen) |

## 9. Notwendige Datenbankmigrationen

**Für den heutigen Stand: keine.** [G] 15 Migrationen bis `0015_boarding_pass`. Ein `makemigrations --check` wurde in
dieser Phase nicht ausgeführt [A: wird vor jeder Änderung nachgeholt].

Nur **falls** eine der Empfehlungen in § 10 freigegeben wird, wären Migrationen nötig. Alle wären additiv:

| Empfehlung | Migration (additiv) |
|---|---|
| Mehrere Unterkünfte | neues `TripStay` (TripScopedModel: Name, Adresse, von/bis, Stornofrist, Notiz). Alte Felder bleiben, Übernahme der einen Unterkunft als Datenmigration **nur mit Freigabe**. |
| Flug als eigenes Objekt | neues `TripFlight` oder `TripEvent` um optionale Felder erweitern (Flugnummer, IATA von/nach, Zeitzone). Bordkarte optional mit FK `SET_NULL` daran. |
| Reisedokumente | neues `TripDocument` über `core/files.py` mit Ablaufdatum; Export und `cleanup_expired` ergänzen |
| Mengengrenzen | keine Migration (Serializer-Prüfung) |

## 10. Empfehlungen für die weitere Entwicklung

Reihenfolge nach Nutzen und Risiko. **Nichts davon ist begonnen.** Punkte ab Stufe B brauchen deine Freigabe
(`AGENTS.md` § 1: neue Modelle, Architektur, AI, externe Dienste).

**Stufe A — Korrekturen (Bugfix/A11y/Sicherheit, durch den Freeze gedeckt):**

1. **Kontrast** im dunklen Modus: `.primary` auf `--area-fill`/`--travel-on` statt `--accent` + `#fff` umstellen. Die drei
   E2E-Tests werden wieder grün. Im selben Zug die festen Farbwerte in `travel-late.scss` und `BUDGET_COLOR` auf Tokens
   bringen (T5, U8).
2. **`?trip=` validieren** (Ganzzahl, sonst leere Liste oder 400) in `TripScopedViewSet` und `TripParticipantViewSet`,
   mit Test (T1).
3. **`backfill_pending` nur bei Bedarf**: nur in Liste und Ausgaben, und nur wenn es offene Ausgaben gibt, statt bei
   jedem Detail/`summary` (T2).
4. **Schreib-Throttle `reisen_write`** nach dem Muster `finanzen_write` und Obergrenzen je Reise (S2).
5. **Bordkarte offline absichern**: lokale Kopie nach dem Flugtag selbst löschen, Hinweis „auf diesem Gerät
   gespeichert“. Prüfen, ob der volle Buchungscode im Speicher nötig ist (S1). Braucht eine kurze Entscheidung, weil
   die Offline-Funktion davon abhängt.
6. Doku-Drift beheben (`e2e/travel.spec.ts` → `reisen.spec.ts`, Freeze-Kopf, `BETA_TEST_PLAN.md`).

**Stufe B — Frontend-Verfeinerung wie bei Finanzen (Design, ohne neue Funktionen):**

7. Stufe-1-Vorgehen aus `FRONTEND_REFINEMENT_PLAN.md` auf Reisen übertragen: Ist-Screenshots (iPhone/iPad, hell und
   dunkel), Audit, Plan, dann Umsetzung. Markenfragen (eigene Reise-Identität analog „Finance Evergreen“) sind Stufe C
   in `BRAND_GOVERNANCE.md` und brauchen Freigabe.
8. `travel.ts` beim Arbeiten darin zerlegen: Dialoge in eigene Komponenten unter `travel/shared/` oder je Reiter (T3).
   Das Stilbudget erledigt sich dann mit (T4).

**Stufe C — fachliche Erweiterungen (je einzeln freigeben):**

9. **Reiseinhalte offline lesen** (Ablauf, Packliste, Unterkunft), Muster wie die Bordkarte, nur eigene Reisen, beim
   Abmelden gelöscht. Größter Alltagsnutzen unterwegs [A].
10. **Mehrere Unterkünfte** (`TripStay`) mit je eigener Stornofrist, im Ablauf automatisch als Check-in/Check-out [A].
11. **Flug zusammenführen**: Bordkarte und Programmpunkt verbinden, Zeitzonen für Abflug/Ankunft (T8, U3).
12. **Reisedokumente** mit Ablaufdatum und Warnung „Pass läuft vor Reiseende ab“, Dateien über `core/files.py`,
    verschlüsselt und privat je Person.
13. Bordkarte Schritt 2 (Buchung übernehmen) erst nach Freigabe und nur über `integrations/ai` (`extract_document`),
    wie in `BORDKARTE_KONZEPT.md` beschrieben. Schritt 3 (Live-Status) braucht einen externen Dienst und eine
    Budgetentscheidung.

**Nicht empfohlen** [A]: eigene Karten-/Wetter-/Hotel-APIs, Reisejournal, Fotos. Das verlässt den Kern „Zentrale nach
der Buchung“ und widerspricht `AGENTS.md` § 2.10.

---

## Anhang: wichtigste Dateien

- Backend: `backend/reisen/{models,serializers,views,permissions,boarding,boarding_views,split,expense_fx,core_hooks}.py`,
  Migrationen `0001`–`0015`, Tests `tests.py`, `test_reisen_v1.py`, `test_boarding.py`, `test_split.py`, `test_reisen_fx.py`,
  `test_migration_0009/0011/0012.py`.
- Connections: `backend/connections/{registry,auto_links,today,trip_overview,suggestions}.py`.
- Frontend: `frontend/src/app/features/travel/` — `travel.ts/html/scss`, `travel-late.scss`, `trip-dialogs.scss`, Reiter
  `list/ overview/ itinerary/ planning/ packing/ budget/`, `shared/` (Logik, Vorschläge, Bordkarte, Offline),
  `data/` (API + Demo).
- Tests Frontend: `travel.spec.ts`, `shared/*.spec.ts`, `budget/trip-split.spec.ts`; E2E `e2e/reisen.spec.ts`,
  `e2e/boarding-pass.spec.ts`, Full-Stack `e2e-fullstack/bordkarte.spec.ts`.
