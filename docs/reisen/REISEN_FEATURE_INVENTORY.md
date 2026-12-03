# Lumiknot Reisen — Feature Inventory

Stand: 30.11.2026 · Phase: Bestandsanalyse, kein Anwendungscode verändert. Begründungen, Risiken und Testläufe:
`docs/reisen/REISEN_CURRENT_STATE_AUDIT.md`.

## Klassifizierung

| Klasse | Bedeutung |
|---|---|
| ✅ **Vollständig** | gebaut, in Backend und Frontend nutzbar, durch Tests abgedeckt |
| 🟡 **Teilweise** | Grundlage vorhanden, wesentliche Teile fehlen oder sind eingeschränkt |
| ⬜ **Nicht implementiert** | kein Code (geplant, zurückgestellt oder nie vorgesehen) |
| 🔴 **Fehlerhaft** | gebaut, aber nachweislich falsches Verhalten |
| ❔ **Nicht überprüfbar** | in dieser Umgebung nicht zu prüfen (echte Geräte, externe Dienste, Langzeitverhalten) |

Beleg: **[G]** geprüft (Code oder Test am 30.11.2026), **[D]** laut Doku, **[A]** Annahme.

---

## 1. Reiseverwaltung und Detailansicht

| Funktion | Klasse | Dateien | Beleg |
|---|---|---|---|
| Reise anlegen, bearbeiten, löschen | ✅ | `reisen/views.py` `TripViewSet`, `serializers.py` `TripSerializer`, `travel.ts` | [G] Tests grün |
| Pflichtfelder, Zeitraum, Start ab heute, alte Reisen bearbeitbar | ✅ | `TripSerializer.validate`, Constraint `trip_end_after_start` | [G] |
| Status (In Planung, Bestätigt, Abgeschlossen, Abgesagt), „Unterwegs“ berechnet | ✅ | `models.Trip.Status`, `shared/travel-logic.ts` | [G] |
| Meine Reisen (Bevorstehend · Vergangen · Abgesagt) | ✅ | `list/trip-list.*`, `?scope=` | [G] |
| Überschneidungshinweis | ✅ | `TripViewSet.overlaps` | [G] |
| Reise-Übersicht (Countdown, Kacheln, Eckdaten) | ✅ | `overview/trip-overview.*`, `trips/<id>/summary/` | [G] |
| Reiseart, Klima, Gepäck als Liste, Abreiseort | ✅ | `models.Trip` | [G] |
| Reiter-Navigation per Adresse, alte Links | ✅ | `travel.ts`, `app-area.routes.ts` | [G] Unit-Test |
| Primäre Knöpfe im dunklen Modus | 🔴 | `travel.scss` Z. 96–100, `theme-dark.css` | [G] axe: Kontrast 1,99:1, 3 E2E rot |
| Reise duplizieren / als Vorlage | ⬜ | – | [G] kein Endpunkt |
| Reiseideen ohne Datum | ⬜ | – | [G] Docstring `Trip`: bewusst getrennt |

## 2. Reiseplanung, Aktivitäten, Unterkünfte, Transport

| Funktion | Klasse | Dateien | Beleg |
|---|---|---|---|
| Reise-Aufgaben mit Datum, Uhrzeit, Zuständigkeit | ✅ | `TripTask`, `TripTaskSerializer`, `planning/*` | [G] |
| Vorschläge für Aufgaben und Packstücke (feste Regeln) | ✅ | `shared/trip-suggestions.ts` | [G] 16 Unit-Tests |
| Tagesablauf / Aktivitäten (Programmpunkte nach Art) | ✅ | `TripEvent`, `itinerary/*` | [G] |
| Unterkunft (eine je Reise, Freitext, Lage) | 🟡 | `Trip.accommodation`, `accommodation_area` | [G] keine Adresse, Buchungsnummer oder Check-in-Zeit als Feld, keine zweite Unterkunft |
| Kostenlose Stornofrist mit Hinweis und Kalendererinnerung | ✅ | `Trip.free_cancellation_until`, `auto_links.py` | [G] |
| Mehrere Unterkünfte (Rundreise) | ⬜ | – | [G] |
| Transport (Verkehrsmittel und Notiz) | 🟡 | `Trip.transport_type`, `transport_note` | [G] kein strukturierter Fahrt-/Flugdatensatz |
| Ortsvorschläge beim Tippen | 🟡 | `app-place-input`, `core/places.py`, Hook `PLACE_SOURCES` | [D] in Reisen ausgeschaltet, Tests übersprungen |
| Bereichsübergreifende Vorschläge im Reisebereich | 🟡 | `connections/suggestions.py`, `trip_overview.py` | [D] API vorhanden, seit V1 ohne Oberfläche |
| Karten, POIs, Wetterdienst | ⬜ | – | [D] bewusst nicht in V1 |

## 3. Flüge, Bordkarten, Buchungsinformationen

| Funktion | Klasse | Dateien | Beleg |
|---|---|---|---|
| Bordkarte aus Wallet-Datei (`.pkpass`) | ✅ | `reisen/boarding.py` `parse_pkpass` | [G] `test_boarding.py` |
| Bordkarte aus Screenshot (Browser oder Server) | ✅ | `boarding.read_code`, `shared/boarding/*` | [G] Full-Stack-Test grün |
| Bordkarte aus PDF | ✅ | `boarding.py` (`pypdfium2`) | [G] Full-Stack-Test grün |
| Vollbildanzeige mit echtem Code | ✅ | `shared/boarding/boarding-pass-view.*` | [G] E2E Demo |
| Bildschirm bleibt an (Wake Lock) | ❔ | `boarding-pass-view.ts` | auf echten Geräten nicht prüfbar |
| Bordkarte offline (`/offline`) | ✅ | `shared/boarding-offline.ts`, `features/offline/` | [G] gebaut; Risiko Klartext im Browser (Audit R2) |
| Verschlüsselung, Buchungscode gekürzt, nur Eigentümer:in | ✅ | `boarding.encrypt`, `BoardingPass.owner` | [G] |
| Löschung zwei Tage nach Flug/Reise | ✅ | `core_hooks.cleanup_rules` | [G] Code; [D] Timer |
| Flug als eigenes Objekt (Flugnummer, Zeiten, Terminal, Zeitzone) | ⬜ | – | [G] |
| Bordkarte ↔ Programmpunkt verbunden | ⬜ | – | [G] derselbe Flug steht zweimal |
| Online-Check-in-Zeitpunkt | ⬜ | – | [D] Schritt 2, Freigabe nötig |
| Buchung übernehmen (PDF/Mail → Vorschlag) | ⬜ | – | [D] Schritt 2, braucht `extract_document` |
| Live-Flugstatus, Gate, Verspätung | ⬜ | – | [D] Schritt 3, externer Dienst |
| Buchungsnummern strukturiert | 🟡 | `TripEvent.note`, `Trip.transport_note` | [G] nur Freitext |

## 4. Dokumente und Checklisten

| Funktion | Klasse | Dateien | Beleg |
|---|---|---|---|
| Packliste mit Kategorien, Menge, Notiz, Fortschritt | ✅ | `PackingItem`, `packing/*` | [G] |
| Alle Häkchen zurücksetzen | ✅ | `PackingItemViewSet.reset` | [G] |
| Packvorlagen nach Klima, Wintersport, Gepäck | ✅ | `trip-suggestions.ts` | [G] |
| Eigene Packlisten-Vorlagen speichern | ⬜ | – | [G] |
| Reisedokumente (Pass, Visum, Versicherung) als Datei | ⬜ | – | [D] in V1 ausgeschlossen |
| Ablaufwarnung für Pass/Visum | ⬜ | – | [G] |
| Packlisten-Kategorie „Wichtige Dokumente“ | ✅ | `PackingItem.Category.DOKUMENTE` | [G] nur ein Häkchen, kein Dokument |

## 5. Reisebudget und Finanzverknüpfungen

| Funktion | Klasse | Dateien | Beleg |
|---|---|---|---|
| Gesamtbudget in Reisewährung (30 Währungen) | ✅ | `Trip.budget_amount`, `currency` | [G] |
| Planung je Kategorie | ✅ | `TripBudgetCategory` | [G] |
| Ausgaben in Originalwährung mit Backend-FX-Schnappschuss | ✅ | `TripExpense`, `expense_fx.py` | [G] `test_reisen_fx.py` |
| Nachrechnen nach Kursausfall | ✅ | `backfill_pending` | [G]; läuft bei jedem GET (Audit R4) |
| Wer schuldet wem, als beglichen markieren | ✅ | `split.py`, `TripSettlement`, `budget/trip-split.*` | [G] |
| Keine Finanztransaktion aus Reiseausgaben | ✅ | – | [D] getestet laut `REISEN_V1.md` |
| Reisebudget in Finanzen planen (`TRIP_FINANCE`) | ✅ | `connections/auto_links.py` `trip_finance_problem` | [G] fremde Währung zum Richtkurs in Euro (E6), nur Ersteller:in |
| Abwesenheit im Haushalt (`TRIP_ABSENCE`) | ✅ | `connections/auto_links.py` `household_absences` | [G] opt-in, nur Name und Zeitraum (Stufe 6) |
| Reisen-Übersicht mit Priorisierung | ✅ | `features/travel/home/`, `shared/overview-logic.ts` | [G] Stufe 6 |
| Finanzen › Budgets liest Reisen | ✅ | Hook `TRIP_SOURCES` | [G] |
| Reise ↔ Sparziel/Transaktion verknüpfen | ✅ | `connections/registry.py` | [G] |

## 6. Connection Engine

| Funktion | Klasse | Dateien | Beleg |
|---|---|---|---|
| Reise als Verbindungsobjekt registriert | ✅ | `connections/registry.py` `ObjectType.TRIP` | [G] |
| Reisezeitraum im Kalender (`TRIP_CALENDAR`) | ✅ | `auto_links.py` | [G] |
| Tagesablauf im Kalender (`TRIP_ITINERARY`) | ✅ | `auto_links.py` | [G] |
| Manuelle Verknüpfungen im Reise-Dialog | ✅ | `shared/features/connections/connections-section` | [G] |
| Heute/Startseite | ✅ | `connections/today.py` | [G] |
| E-Mail-Erinnerung für Reiseaufgaben und -termine | ✅ | `connections/reminders.py` | [G] Code; Versand ❔ |
| Globale Suche nach Reisen | ✅ | `connections/search.py` | [G] Code, `test_search.py` vorhanden |

## 7. Design, Responsive, PWA

| Funktion | Klasse | Dateien | Beleg |
|---|---|---|---|
| Logo und Titel über Marke | ✅ | App-Shell `<app-brand>`, `brandTitle('Reisen')` | [G] `check:brand` grün |
| Bereichsakzent über Tokens | 🟡 | `tokens.css`, `theme-dark.css`, `travel*.scss` | [G] rund 20 feste Farbwerte daneben |
| Kontrast WCAG 2.2 AA | ✅ | `e2e/reisen-a11y.spec.ts` | [G] Stufe 7: alle Reise-Ansichten hell/dunkel ohne axe-Befund |
| Responsive 360–1440 px ohne Querscrollen | ✅ | `e2e/reisen.spec.ts` | [G] |
| Tastatur, 44-px-Ziele, Leer-/Lade-/Fehlerzustände | ✅ | `travel.spec.ts`, E2E | [G] |
| Stufe-1-Verfeinerung Handy/iPad (wie Finanzen) | ✅ | `e2e/reisen-a11y.spec.ts` | [G] Stufe 7: 320 px – Desktop ohne Querscrollen, Touch ≥ 44 px |
| PWA-Manifest und Service Worker | ✅ | `public/manifest.webmanifest`, `ngsw-config.json` | [G] Dateien |
| PWA-Installation auf iOS/Android | ❔ | – | nicht prüfbar ohne Gerät |
| Reiseinhalte offline lesen | ✅ | `shared/trip-offline*.ts`, `shared/offline/`, `features/offline/` | [G] Stufe 7: Reise und Dokumente opt-in, IndexedDB, kein API-Cache |

## 8. Authentifizierung, Autorisierung, Datenisolation

| Funktion | Klasse | Dateien | Beleg |
|---|---|---|---|
| Anmeldepflicht (Backend und Route) | ✅ | `IsAuthenticated`, `authGuard` | [G] |
| Privat by default, Fremde → 404 | ✅ | `trips_visible_to`, `core/test_permission_matrix.py` | [G] Matrix grün |
| Rollen OWNER/EDITOR/VIEWER | ✅ | `reisen/permissions.py` | [G] |
| Teilnehmer nur per Einladung | ✅ | `TripParticipantViewSet` (kein POST), `core_hooks.trip_scope` | [G] |
| Bordkarten nur für die eigene Person | ✅ | `boarding_views.py` | [G] |
| `Cache-Control: no-store` | ✅ | `PrivateResponseMixin`, `_View` | [G] |
| Robuste Parameterprüfung (`?trip=`) | 🔴 | `TripScopedViewSet.get_queryset`, `TripParticipantViewSet.get_queryset` | [G] 500 bei `?trip=abc` |
| Ratenbegrenzung für Schreibzugriffe | 🟡 | nur `boarding_pass` | [G] |
| Mengengrenzen je Reise | 🟡 | nur Bordkarten (20) | [G] |
| Datenexport | ✅ | `datenexport/export.py` | [G] Vollständigkeitstest grün |

## 9. Personal AI Integration

| Funktion | Klasse | Dateien | Beleg |
|---|---|---|---|
| Konformität mit dem Standard (kein eigenes Modell, keine SDKs) | ✅ | – | [G] kein Import von `integrations` in `reisen/` |
| `suggest_packing` | ⬜ | Katalog `docs/AI_INTEGRATION.md` § 4.5 | [D] vorgeschlagen, deterministische Basis vorhanden |
| `extract_document` / `ocr` (Buchung, Bordkarte Schritt 2) | ⬜ | – | [D] zurückgestellt |

## 10. Demo, Betrieb, Doku

| Funktion | Klasse | Dateien | Beleg |
|---|---|---|---|
| Demo mit Berlin- und Italien-Reise | ✅ | `data/demo-travel-api.ts`, `demo.routes.ts` | [G] E2E |
| Aufräumen abgelaufener Bordkarten | ✅ | `cleanup_expired`, `core_hooks.cleanup_rules` | [G] Code; Timer ❔ |
| Bereichsdoku aktuell | 🟡 | `docs/REISEN_V1.md`, `docs/BETA_TEST_PLAN.md` | [G] alte Testdateinamen, überholter Freeze-Kopf |

## Zusammenfassung

| Klasse | Anzahl |
|---|---:|
| ✅ Vollständig | 52 |
| 🟡 Teilweise | 10 |
| ⬜ Nicht implementiert | 16 |
| 🔴 Fehlerhaft | 3 (Kontrast zweimal gezählt: als Reise-Funktion und als Designkriterium; dazu die Parameterprüfung) |
| ❔ Nicht überprüfbar | 2 eigene Zeilen, dazu 3 Teilaspekte in ✅-Zeilen (E-Mail-Versand, zwei Timer) |

Die Zahlen zählen die Zeilen oben (per Skript nachgezählt). Die Gewichtung steht im Audit (§ 6 Risiken).
