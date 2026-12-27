# Lumiknot Travel in der Connection Engine

Stand 18.12.2026. **Analyse und Plan.** TC1, TC2, TC3 und TC6 sind seit 18.12.2026 gebaut (Nutzerfreigabe),
alles andere bleibt Plan.

**Korrektur 18.12.2026:** Die Reise-Vorschläge aus `suggestions.py` (Packliste, Haushaltsaufgabe in der Reise,
Sparziel/Budget) hatten seit Oktober 2026 keine Oberfläche: Das Backend berechnete sie, das Frontend zeigte sie nirgends
(auch „Heute“ nicht). Die Bewertung „vorhanden“ in der ersten Fassung galt deshalb nur für das Backend. Mit TC2 zeigt
die Karte „Vorschläge zur Reise“ alle diese Vorschläge wieder (Nutzerentscheidung 18.12.2026). Nutzerentscheidung vom 18.12.2026: erst den Bestand analysieren,
Lücken bewerten und einen Plan schreiben. `backend/connections/` wird dafür nicht geändert; was gebaut wird,
entscheidet der Nutzer danach (Abschnitt 7).

Zugehörige Dokumente: `docs/travel/TRAVEL_CONNECTION_USE_CASES.md` (Anwendungsfälle mit Bewertung),
`docs/travel/TRAVEL_CONNECTION_DATA_FLOW.md` (Datenfluss, Synchronisierung, Löschen, Transaktionen).
Grundlagen: `docs/CONNECTION_ENGINE.md`, `docs/CONNECTION_ENGINE_V2_AUDIT.md`, `docs/home/HOME_CONNECTION_ENGINE.md`,
`docs/planner/09-cross-domain.md`, `docs/travel/TRAVEL_FINANCE_INTEGRATION.md`.

## 1. Leitsatz

Es gibt **eine** Connection Engine (`backend/connections/`). Reisen bekommt keine zweite. Jede neue Verbindung
benutzt einen der fünf Bausteine aus Abschnitt 3. Jede folgt der Reihenfolge

**Erkennen → Erklären → Vorschlagen → Nutzer entscheidet.**

Lumiknot legt in einem anderen Bereich nichts an, ohne dass die Person es ausgelöst hat. Das gilt für einen Knopf,
das Annehmen eines Vorschlags oder das Einschalten einer automatischen Verknüpfung. Automatisch angezeigte Einträge
sind abgeleitet: Sie werden beim Lesen berechnet und nicht kopiert.

## 2. Bestand (Code, Stand 18.12.2026)

| Baustein | Datei | Was Reisen damit heute schon tut |
|---|---|---|
| `Connection` (Paar, Beziehung, Herkunft) | `backend/connections/models.py`, `registry.py`, `services.py` | Reise ↔ Sparziel (`FUNDED_BY`), ↔ Haushaltsaufgabe (`AFFECTS`), ↔ Planner-Aufgabe (`TASK_FOR`), ↔ Termin (`SCHEDULED_AS`), ↔ Vertrag, ↔ Buchung in Finanzen (`FUNDED_BY`), Projekt/Notiz ↔ Reise (`RELATED_TO`) |
| Vorschläge zur Reise | `backend/connections/suggestions.py` | `TRIP_PACKING` (Packliste leer), `TRIP_HOUSEHOLD_TASK` (Haushaltsaufgabe oder Routine fällt in die Reise: verschieben, übergeben, merken), `TRIP_SAVINGS_GOAL` / `_MANUAL` / `TRIP_BUDGET` |
| Verknüpfungsvorschläge | `backend/connections/link_suggestions.py` | Reise ↔ vorhandene Aufgabe, Termin, Sparziel, Haushaltsaufgabe nach Wortgleichheit und Zeitraum |
| Automatische Verknüpfung (`AutoLink`, abgeleitet) | `backend/connections/auto_links.py` | `TRIP_CALENDAR` (Zeitraum, letzter Storno-Tag, Ablauf von Reisedokumenten), `TRIP_ITINERARY` (Programmpunkte, Buchungszeiten mit Ortszeit, „Check-in öffnet“ bei Flügen), `TRIP_FINANCE` (Budget als Planwert in Finanzen), `TRIP_ABSENCE` (Abwesenheit im Haushalt, nur Name und Zeitraum) |
| Ausblenden einzelner abgeleiteter Einträge | `HiddenDerivedItem`, Planner Phase 09 | nur im eigenen Kalender; die Quelle bleibt |
| Zuordnungstabelle mit Eindeutigkeit | `TripExpenseBooking` (`trip_finance.py`), `TripHomeTask` (`trip_home.py`) | Reiseausgabe → Buchung in Finanzen (E11); Reise → Vorbereitungsaufgaben im Haushalt aus fünf festen Vorlagen (Home Phase 08) |
| Protokoll ohne Inhalte | `AutoLinkEvent`, `HomeLinkEvent` | Anlegen, Pausieren, Trennen, Quelle weg |
| Konsistenzprüfung | `backend/connections/consistency.py`, `manage.py check_connections [--fix]` | verwaiste Verbindungen und Zuordnungen finden und reparieren |
| Rechte | `registry.KINDS[TRIP]` → `reisen.access.trips_visible_to` / `trips_editable_by` | Sehen und Bearbeiten nur über die Reise-Rechte (Eigentümer, Bearbeiter); eine Verbindung gibt nie Zugriff |

Die Bewertung je Anwendungsfall steht in `TRAVEL_CONNECTION_USE_CASES.md`. Kurz zusammengefasst:

- Etwa die Hälfte der gewünschten Fälle ist **vorhanden**.
- Ein Drittel ist **teilweise** vorhanden.
- **Fehlend** sind:
  - Urlaubstage;
  - Check-in als Aufgabe;
  - fehlende Reisesachen auf die Einkaufsliste;
  - Erstattung korrekt nach Finanzen.

## 3. Die fünf Bausteine und wann welcher passt

| # | Baustein | Passt, wenn … | Idempotenz |
|---|---|---|---|
| B1 | `Connection` | zwei vorhandene Dinge zusammengehören (nur Hinweis, keine Daten kopiert) | Unique-Constraint auf dem Paar; `create_connection` / `ensure_automated_connection` fangen `IntegrityError` ab |
| B2 | Vorschlag (`suggestions.py`, `link_suggestions.py`) | Lumiknot etwas erkennt und erklärt; die Person entscheidet | wird bei jedem Lesen neu berechnet; Annehmen in `transaction.atomic`, Ablehnen dauerhaft (`SuggestionDismissal`) |
| B3 | `AutoLink` mit abgeleiteten Einträgen | etwas laufend in einem anderen Bereich **sichtbar** sein soll, ohne Kopie | Unique auf (Person, Art, Quelle); Einträge haben stabile Schlüssel (`trip:12`, `booking-checkin:7`) |
| B4 | Zuordnungstabelle (Muster `TripExpenseBooking`, `TripHomeTask`) | ein **echter Datensatz** im Zielbereich entsteht, den die Person dort weiterbearbeitet | Unique-Constraint auf der Herkunft; `select_for_update` und `IntegrityError` → 409 |
| B5 | Protokoll (`AutoLinkEvent` / `HomeLinkEvent`) | jede Änderung nachvollziehbar sein soll | nur anhängen, ohne Inhalte |

Regel für neue Fälle: zuerst B3 (nichts kopiert), dann B2 mit B1, und B4 nur dort, wo ein echter Datensatz nötig ist.
Ein solcher Datensatz ist z. B. eine Buchung in Finanzen, eine Aufgabe im Haushalt oder ein Eintrag auf der
Einkaufsliste.

## 4. Geplante Erweiterungen (Vorschlag, nicht gebaut)

Alle Erweiterungen liegen in `backend/connections/`, in denselben Dateien und nach denselben Mustern. Es gibt keine
neue App, keinen externen Dienst und keine KI. Jede braucht die Freigabe des Nutzers (Abschnitt 7).

| Kürzel | Erweiterung | Baustein | Neue Typen/Tabellen | Migration |
|---|---|---|---|---|
| TC1 | ✅ **gebaut 18.12.2026.** **Erstattung richtig buchen** (O12): `trip_finance.book` bucht eine Reise-Erstattung als `Transaction.type = 'REFUND'` statt als Ausgabe. `can_book` prüft die Art; eine verknüpfte vorhandene Buchung muss zur Art passen | B4 (vorhanden) | keine | nein |
| TC2 | ✅ **gebaut 18.12.2026** (dazu die Karte „Vorschläge zur Reise“ in Reise › Übersicht). **Kosten aus Flug und Unterkunft** als Vorschlag `TRIP_BOOKING_COST`: gebucht und nicht storniert, mit Preis, aber noch keiner Ausgabe zugeordnet → „Als Reiseausgabe übernehmen“ (in Reisen, wie die Karte „Gebucht, noch nicht erfasst“) und danach optional „In Finanzen buchen“ (E11) | B2 → bestehende Reise-Funktion + B4 | keine | nein |
| TC3 | ✅ **gebaut 18.12.2026** (nur Flüge, die die ganze Reise sieht; E5 wie empfohlen: Reiseaufgabe). **Check-in als Reiseaufgabe**: Vorschlag `TRIP_CHECKIN_TASK` für Flüge mit `checkin_opens_at` und noch ohne passende Aufgabe → legt eine `TripTask` in Reisen an (fällig am Öffnungstag). Die Quelle bleibt in Reisen; „Heute“ und die Erinnerungs-E-Mail zeigen Reiseaufgaben schon. Verhindert Doppeltes über einen festen Schlüssel | B2 + B4 | Zuordnung `TripCheckinTask (booking_id)` unique | ja, additiv |
| TC4 | ✅ **gebaut 20.12.2026** (E3 wie empfohlen: nur Werktage Mo–Fr; Reise › Übersicht › Reisedetails „Urlaubstage: 3 Werktage (Mo–Fr, ohne Feiertage)“, im Kalendereintrag des Zeitraums als Zusatz „… · 3 Werktage“; Berechnung `reisen/workdays.py`, Spiegel `travel-logic.ts` › `workdays`). **Urlaubstage**: abgeleitete Zahl „Werktage im Reisezeitraum“ auf der Reise und im Planner-Eintrag des Zeitraums, berechnet aus Mo–Fr. Feiertage seit 27.12.2026 nach Bundesland (E3, § 7) | B3 (Anzeige in `TRIP_CALENDAR`) | keine | nein |
| TC5 | ✅ **gebaut 20.12.2026** (E4 wie geplant: Feld `PackingItem.to_buy`, Zuordnung `TripShoppingItem`, `HomeLinkKind.TRIP_SHOPPING`; Dienst `connections/trip_shopping.py`, API `GET/POST connections/home/reisen/<id>/einkauf/`; Reise › Vorbereitung › Packliste: Haken „Muss ich noch kaufen“ im Artikel-Dialog, Status je Punkt „Kaufen · Auf der Einkaufsliste · Gekauft“, Karte „N Sachen musst du noch kaufen · Auf Einkaufsliste“; Eintrag auf der Standardliste mit Notiz „Für die Reise „…““; abgehakt = gekauft, bleibt nach Einkaufsabschluss; offener Eintrag gelöscht → wieder hinzufügbar; Punkt/Reise gelöscht → Eintrag bleibt). **Fehlende Reisesachen auf die Einkaufsliste**: Die Person markiert Packlisten-Punkte als „muss ich kaufen“ und wählt „Auf Einkaufsliste“. Es entsteht je Punkt ein `ShoppingItem` im eigenen Haushalt, abgehakt im Haushalt = in Reisen „gekauft“ | B2 + B4 | `PackingItem.to_buy` (Boolean) in `reisen`; Zuordnung `TripShoppingItem (packing_item_id)` unique; `HomeLinkKind.TRIP_SHOPPING` | ja, additiv (zwei Apps) |
| TC6 | ✅ **gebaut 18.12.2026** (je Person und Haushalt; „Selbst auswählen“ öffnet die Auswahl der Karte „Zuhause vorbereiten“). **Reisevorbereitung als Vorschlag**: `trip_home` bietet die Vorlagen heute nur auf der Reise an. Neu ist ein Vorschlag `TRIP_HOME_PREP` sieben Tage vor Abreise, solange keine Vorlage angelegt ist | B2 → bestehendes `trip_home.create` | keine | nein |
| TC7 | ✅ **gebaut 27.12.2026** (Dienst `connections/trip_cancel.py`, API `GET/POST connections/reisen/<id>/folgen/`; Reise › Übersicht nach der Absage). **Absage einer Reise** sichtbar zu Ende führen: Folgenliste „Was hängt an dieser Reise?“ – offene Vorbereitungsaufgaben (archivieren), offene Einkaufseinträge aus TC5 (löschen, mit Rückfrage), eigene Planner-Aufgaben (archivieren), eigenes Sparziel (pausieren), eigene Buchungen in Finanzen (nur ansehen, bis alles erstattet ist). Jede Folge hat einen eigenen Knopf; nichts wird still gelöscht. Jede Person sieht nur, was sie selbst auslösen darf | B2 | keine | nein |

Bewusst **nicht** geplant:

- eine eigene Travel-Engine;
- Kopien von Reisedaten in den Kalender: Der Kalender zeigt weiter abgeleitete Einträge;
- automatisches Anlegen ohne Zustimmung;
- Verknüpfungen, die Zugriff auf eine fremde Reise geben;
- KI-Erkennung von Bestätigungen (Memory `idea-booking-confirmation-scan`, erst nach Freigabe).

## 5. Verbindliche Regeln für jede Erweiterung

1. **Eine Quelle der Wahrheit.** Was zur Reise gehört (Zeitraum, Buchung, Programmpunkt, Packliste), bleibt in
   `reisen`. Andere Bereiche zeigen es abgeleitet (B3) oder halten einen eigenen, ab dann unabhängigen Datensatz mit
   Zuordnung (B4). Felder werden nie in beide Richtungen synchronisiert.
2. **Idempotent.** Jede Aktion lässt sich zweimal auslösen, ohne dass etwas doppelt entsteht:
   - Unique-Constraint auf der Herkunft;
   - `transaction.atomic` mit `select_for_update`;
   - `IntegrityError` → „steht schon“ (409) oder Rückgabe des Vorhandenen.
3. **Keine doppelten Verknüpfungen.** `Connection` hat den Paar-Constraint; abgeleitete Einträge haben stabile
   Schlüssel; Vorschläge schließen schon verbundene Ziele aus (`_connected_ids`).
4. **Rechte serverseitig.** Jede Aktion prüft:
   - die Reise über `registry.KINDS[TRIP]`, also Sehen bzw. Bearbeiten;
   - den Zielbereich über dessen eigene Regeln (Finanzen nur eigene Buchungen, Haushalt nur eigener Haushalt, keine
     Kind-Konten).

   Fremde Objekte → 404. Fehlendes Recht → 403.
5. **Nachvollziehbare Herkunft.**
   - `Connection.origin` (MANUAL/SUGGESTED/AUTOMATED) und `created_by`;
   - Zuordnungstabellen mit `created_by`/`created_at`;
   - Protokoll ohne Inhalte.

   In der Oberfläche steht am Ziel „aus Reise …“ (Herkunftsdialog Planner Phase 09).
6. **Kontrollierte Synchronisierung.** Nur in einer Richtung, von der Reise zum Ziel, und nur solange das Ziel
   unberührt ist (Muster `TripHomeTask.planned_due`, `MaintenanceEventLink.synced_due`). Von Hand Geändertes bleibt;
   die Oberfläche bietet „Angleichen“ an.
7. **Trennen jederzeit.** Jede Verknüpfung lässt sich lösen. Trennen löscht die Zuordnung, nie die Daten im Zielbereich.
   Ausnahme: eine in diesem Schritt neu angelegte Buchung (`created_transaction`). Sie wird beim Rückgängigmachen weich
   gelöscht, wie heute bei E11.
8. **Änderung, Absage, Löschen** nach `TRAVEL_CONNECTION_DATA_FLOW.md` § 4. Nie stiller Datenverlust in einem anderen
   Bereich.
9. **Transaktionsgrenzen.** Ziel anlegen, Zuordnung anlegen und `Connection` anlegen laufen in **einer**
   `transaction.atomic`. Scheitert ein Teil, entsteht nichts.

## 6. Testplan (für jede freigegebene Erweiterung)

| Ebene | Was | Wo |
|---|---|---|
| Backend-Einheit | Regel erkennt/erkennt nicht; Text erklärt den Grund; Annehmen legt genau einen Datensatz + Zuordnung + Verbindung an; zweites Annehmen → 409 bzw. kein zweiter | `backend/connections/tests/` (neue Datei je Erweiterung, z. B. `test_trip_checkin_task.py`) |
| Rechte | Gast/Betrachter der Reise darf nicht annehmen (403); fremde Reise 404; Kind-Konto 403; fremdes Ziel 404 | dieselben Dateien |
| Lebenszyklus | Reise verschoben (unberührt → nachgezogen, geändert → bleibt), abgesagt (Folgenliste, nichts gelöscht), gelöscht (Zuordnung weg, Ziel bleibt), Ziel gelöscht (Zuordnung weg, neu anlegbar) | dieselben Dateien + `test_planner_cross_domain.py` als Vorbild |
| Nebenläufigkeit | doppelter Aufruf parallel → ein Datensatz (`IntegrityError`-Pfad) | `TransactionTestCase` wie bei E11 |
| Konsistenz | `check_connections` findet verwaiste Zuordnungen der neuen Tabellen | `test_consistency`-Erweiterung |
| Frontend | Vorschlagskarte erklärt, Knopf löst genau eine Anfrage aus, Fehlertext bei 409/403 | vitest-Specs der Komponente |
| E2E | Ende-zu-Ende über Reisen → Ziel → Rückweg (Herkunft öffnen) inkl. axe | `frontend/e2e/` und Full-Stack mit `-c playwright.fullstack.config.ts` |
| Demo | Demo-Daten mit Sophie, Max, Lena, Jonas zeigen jeden Fall | `DemoReisenApi` und Demo-Fixtures |

## 7. Offene Entscheidungen für den Nutzer

| # | Frage | Empfehlung |
|---|---|---|
| E1 | Darf `backend/connections/` für Reisen jetzt erweitert werden? Planner Phase 09 und Home Phase 08 haben die Engine bereits erweitert (Memory „sections-before-connections“) | ja, in kleinen Schritten TC1 → TC2 → TC3 → TC6 → TC7 → TC5 → TC4 |
| E2 | ~~TC1 zuerst?~~ freigegeben und gebaut 18.12.2026 | erledigt |
| E3 | TC4 Feiertage: nur Werktage Mo–Fr oder auch Feiertage? Feiertage brauchen eine Region und eine Datenquelle (fest im Code oder Bibliothek) | zuerst nur Werktage, Feiertage später. **Umgesetzt mit TC4 (20.12.2026):** nur Werktage. **Feiertage umgesetzt am 27.12.2026** (freigegeben mit „Ok, mach weiter mit den Feiertagen (E3)“): gesetzliche Feiertage fest im Code berechnet (`core/holidays.py`, Spiegel `core/region/holidays.ts`), kein Außendienst, keine Bibliothek; Bundesland freiwillig im Profil (`UserPreference.federal_state`, Migration `core.0032`, additiv). Ohne Bundesland zählt wie bisher jeder Tag Mo–Fr. Feiertage einzelner Gemeinden fehlen bewusst |
| E4 | TC5 braucht ein neues Feld in `reisen` und eine Zuordnung in `connections` | ja, aber nach TC1–TC3. **Umgesetzt mit TC5 (20.12.2026):** `reisen.0033_packing_to_buy`, `connections.0015_trip_shopping_item` (beide additiv) |
| E5 | ~~TC3: Reiseaufgabe oder Planner-Aufgabe?~~ Reiseaufgabe, mit dem Auftrag „mach weiter mit TC3“ gebaut 18.12.2026 | erledigt |
