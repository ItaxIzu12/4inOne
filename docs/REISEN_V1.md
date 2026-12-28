# Reisen V1 — Stand (eingefroren)

Stand: 09.10.2026. Grundlage: „4inOne – REISEN V1 – FINALER MASTER PROMPT“.
**Aktueller Stand und Release-Entscheidung (27.12.2026):** `docs/travel/TRAVEL_FINAL_PRODUCT_AUDIT.md`,
`docs/travel/TRAVEL_KNOWN_LIMITATIONS.md`; dieses Dokument beschreibt den Stand vom Oktober mit Nachträgen.
Bestandsanalyse vom 30.11.2026: `docs/reisen/REISEN_CURRENT_STATE_AUDIT.md`, `docs/reisen/REISEN_FEATURE_INVENTORY.md`,
`docs/reisen/REISEN_DEVELOPMENT_STATUS.md` (Erstfassung: `docs/audits/REISEN_V1_BESTANDSANALYSE_2026-11-30.md`).
**Nächste Stufe (30.11.2026, verbindlich, noch nicht gebaut):** `docs/reisen/REISEN_PRODUCT_SPECIFICATION.md`,
`docs/reisen/REISEN_GAP_ANALYSIS.md`, `docs/reisen/REISEN_V2_SCOPE.md`. Wo die Spezifikation etwas anderes festlegt,
gilt sie; bis zur Umsetzung beschreibt dieses Dokument den gebauten Stand.
Eine Reise ist ein klarer Container für **Übersicht, Planung, Packliste und Budget**.

## Analyse

**Bereits vorhanden:** `Trip` mit Pflicht-Zeitraum und DB-Constraint `end >= start`, Teilnehmer (`TripParticipant`,
Rollen OWNER/EDITOR/VIEWER, nur über eigene Kontakte), Packliste (`PackingItem` mit Kategorie, `packed_at`), Reise-Aufgaben
(`TripTask` mit Datum/Uhrzeit), Ausgaben (`TripExpense`, Decimal, Kategorie) und Planung je Kategorie
(`TripBudgetCategory`), Überschneidungsprüfung (`trips/overlaps/`, rein informativ), regelbasiertes Smart Setup
(`trip-suggestions.ts`), Rechte über `TripAccessPermission`/`TripContentAccessPermission`.

**Doppelt:** globale Reiter „Packlisten“, „Budget“ und „Erinnerungen“ neben der Reise; „Übersicht“ und „Reisen“
zeigten dieselbe Reise zweimal. Erinnerungen waren Reise-Aufgaben mit Uhrzeit — kein eigenes Datenmodell.

**Wiederverwendung:** alle Models, Endpunkte, Formulare (`ModalForm`, `app-field`, Datums-/Zeitauswahl), Smart Setup,
Teilnehmer-Dialog, Demo-API.

**Migration:** nur Status (siehe unten) — keine Reise, Aufgabe, Packliste oder Ausgabe wird gelöscht oder verschoben.

## Navigation

```
Reisen
└── Meine Reisen (Bevorstehend · Vergangen · Abgesagt, eingeklappt)
    └── [Reise]  Übersicht · Ablauf · Planung · Packliste · Budget
```

- Adresse: `/reisen` = Meine Reisen, `/reisen?trip=<id>&tab=ablauf|planung|packliste|budget`. Zurück-Taste funktioniert.
- Alte Links: `?tab=packlisten` → Packliste, `?tab=erinnerungen` → Planung, `?trip=<id>` (Dashboard, Verknüpfungen) bleibt.
- **Entfernt** (UI): globale Reiter Übersicht/Reisen/Packlisten/Budget/Erinnerungen, Reise-Umschalter, Prozent-
  „Reisebereitschaft“, bereichsübergreifende Vorschläge (`trip-plan`) und Haushalts-Konflikthinweise im Reisebereich.
- **Erhalten, ohne Reiter:** Backend-Endpunkte `connections/reisen/<id>/erinnerungen/` und `…/sparziel/` sowie die
  Vorschlags-API (`connections/suggestions/`) — sie gehören zur späteren Connection Engine. Verknüpfungen einer Reise
  stehen wie in Organisation im Bearbeiten-Dialog (`app-connections`).

## Reiter

- **Übersicht:** Countdown („In 12 Tagen“, „Unterwegs · Tag 2 von 4“, „Vorbei“), vier Kacheln (Aufgaben offen,
  „12 von 24 gepackt“, „420 € von 700 €“, Teilnehmer) mit Sprung in den Reiter, Eckdaten (Ziel, Abreise, Transport,
  Unterkunft, Notiz). Kein Score.
- **Planung:** Aufgaben (Offen · Erledigt · Meine — „Meine“ nur bei mehreren Teilnehmern), Schnell-Eingabe + Formular
  mit Datum, Uhrzeit, „Wer kümmert sich?“; Teilnehmer mit Rollen und Privatsphäre-Hinweis; Anreise und Unterkunft;
  höchstens drei allgemeine Hinweise; Einstieg in die Vorschläge.
- **Packliste:** Schnell-Eingabe (Kategorie optional, sonst „Sonstiges“), Gruppen mit großen Häkchen, Alle/Offen/
  Gepackt, „x von y gepackt“, Häkchen zurücksetzen mit Rückfrage, „Vorlage verwenden“.
- **Budget:** ohne Budget und Ausgaben der Leerzustand „Noch kein Reisebudget“; sonst Gesamtbudget/Ausgegeben/
  Verbleibend mit Rechenzeile, geplant vs. ausgegeben je Kategorie, Ausgabenliste („vor der Reise“ markiert).
  Gesamtbudget und Währung werden im Dialog „Reisebudget“ festgelegt.

**Vorschläge** (feste Vorlagen aus `trip-suggestions.ts`, keine KI): aus der Planung nur Aufgaben, aus der Packliste
nur Packstücke (nach Kategorie gruppiert), direkt nach dem Anlegen einer Reise beides. Schon vorhandene Einträge
fehlen. Alle angehakt; „x von y ausgewählt“ mit „Alle abwählen/auswählen“, der Button nennt die Anzahl
(„6 Aufgaben übernehmen“), Fußleiste bleibt beim Scrollen sichtbar.

**Wetter am Ziel** (`Trip.climate`, optional: Warm · Mild · Kalt · Schnee, Migration `0010_trip_climate_winter`) und
die Reiseart **Wintersport** (`WINTER`) steuern die Vorschläge mit: Warm → Sonnenhut, leichte Kleidung, Sonnencreme;
Mild → Regenjacke, Pullover; Kalt → warme Jacke (statt „Jacke“), Mütze, Schal, Handschuhe, Lippenpflege; Schnee →
zusätzlich Thermowäsche, Winterschuhe, Sonnencreme; mit dem Auto bei Kälte/Schnee Eiskratzer und „Winterreifen (und
Schneeketten) prüfen“; Wintersport → Skibrille, Skisocken, „Skipass kaufen“, „Skiausrüstung leihen oder reservieren“
(ohne Wetterangabe gilt Schnee). Keine Mengen nach Reisedauer — die Anzahl entscheidet jeder selbst. Das Formular
schlägt das Wetter nur vor (Juni–August warm, November–Februar kalt, sonst mild; Wintersport → Schnee), sichtbar als
„Geschätzt nach Reisemonat – bitte prüfen“; eine eigene Wahl bleibt stehen. Kein Wetterdienst: Das Ziel verlässt
Lumiknot nicht. Ohne Angabe wird nichts Jahreszeitliches angenommen.

**Gepäck** (`Trip.baggage`, Liste, Migration `0012_trip_baggage_list`): kombinierbare Chips Handgepäck · Aufgabegepäck ·
Gepäck im Auto; nichts gewählt = keine Angabe („Noch unklar“ entfällt, alte Werte wurden übernommen). Kompakte Packliste
nur bei ausschließlich Handgepäck; Handgepäck → „Handgepäck-Maße und Flüssigkeitsregel prüfen“, Aufgabegepäck →
„Kofferanhänger“.

## Budget, Währungen und Ausgaben

- **Reisewährung** (`Trip.currency`): alle 30 Währungen mit EZB-Referenzkurs (`core/currencies.py`, Frontend
  `shared/ui/currency/currencies.ts`), Anzeige „JPY – Japanischer Yen“. Beträge formatiert zentral `formatAmount` (Intl.NumberFormat, Locale de-DE
  getrennt von der Währung): „250.000 ¥“, „1.430,20 CHF“, „350,00 $“, „1.430,20 €“ — gespeichert wird immer Zahl +
  ISO-Code. Eine neue Reise bekommt die Landeswährung, wenn das Ziel eindeutig ein Land nennt („Tokio, Japan“ → JPY),
  sonst die Heimatwährung (auch serverseitig, wenn keine Währung mitkommt); im Budget-Dialog wird sie vorgeschlagen, solange noch nichts geplant oder ausgegeben ist. Keine
  Aussagen darüber, welche Währungen sonst „akzeptiert“ werden.
- **Heimatwährung**: eine zentrale Einstellung (`core.UserPreference`, Einstellungen → Profil), über `/auth/me/`; im
  Frontend nur über `HomeCurrency` gelesen (Demo: eigene Einstellung). Keine Währung ist bevorzugt: Ziel jeder
  Umrechnung ist die eingestellte Heimatwährung (EUR, CHF, USD, JPY …). Die einzige Vorgabe ist die Voreinstellung für
  neue Konten (`DEFAULT_HOME_CURRENCY` / `ACCOUNT_DEFAULT_HOME_CURRENCY`). Gleiche Währung wie die Heimatwährung →
  keine „≈“-Zeile. EUR ist nur die technische Basis der EZB-Tabelle (Kreuzkurse).
- **Kurse** (`core/fx.py`): tägliche EZB-Referenzkurse, vom Backend geladen (keine Nutzerdaten), höchstens alle 6 h
  (Sperre im lokalen Cache `fx`, auch nach Fehlschlag), gespeichert in `core.ExchangeRate` je Kursdatum. Älter als 7 Tage
  = nicht verfügbar. Kreuzkurse über EUR, alles Decimal. Nie ein geratener Kurs, nie „1“ als Ersatz.
  Frontend: `FxService` lädt `/fx/rates/` einmal je Sitzung und rechnet Vorschauen lokal (kein Request je Tastendruck);
  Demo mit festen, als „Beispielkurs (Demo)“ gekennzeichneten Kursen.
- **Gesamtbudget**: optional, im Dialog „Gesamtbudget festlegen“ beim Speichern Pflicht (> 0). Gespeichert in
  Reisewährung; „≈ … in deiner Heimatwährung“ zum aktuellen Richtkurs (Planwerte auf ganze Einheiten gerundet), eine
  Kursrichtung („1 JPY ≈ 0,005731 EUR“) und der einheitliche Hinweis „Umrechnung nach aktuellem Richtkurs. Der
  tatsächliche Wechselkurs deiner Bank, Karte oder Wechselstube kann abweichen.“ Kategorie-Budgets erben die
  Reisewährung und zeigen ebenfalls „≈ … geplant“.
- **Ausgaben** (`TripExpense`): Originalbetrag + Originalwährung (Standard Reisewährung) = tatsächliche Zahlung, dazu
  Notiz. Beim Speichern berechnet das **Backend** einen Schnappschuss (`reisen/expense_fx.py`): Wert in Reisewährung
  (für „Ausgegeben“), Wert in der Heimatwährung des Erfassenden, Kurse und Kursdatum. Historisch: ändert sich nur bei
  geändertem Betrag/geänderter Währung. Werte vom Client werden ignoriert. Ohne Kurs wird trotzdem gespeichert; die
  Ausgabe zählt bis dahin nicht in „Ausgegeben“ (steht dabei) und wird nachgerechnet, sobald wieder ein Kurs da ist
  (`backfill_pending` beim Laden von Reisen/Ausgaben; Kursdatum = Datum des Nachrechnens). Migrierte Ausgaben sind
  davon ausgenommen.
- **Betragsfelder** (alle Bereiche, `AmountInput` + `shared/ui/currency/money-input.ts`): „1.500,50“, „250.000“,
  „1500.5“, „12,5“; beim Verlassen formatiert („250000“ → „250.000“), Eingefügtes wie „700 €“ wird bereinigt. Ein
  Leser für Finanzen, Haushalt und Reisen; Mehrdeutiges („12,345“, „1.2.3“) ist ungültig statt geraten. Wechselt die Reisewährung, werden nur die Werte in
  Reisewährung neu berechnet.
- **Summen**: nur über die Werte in Reisewährung — verschiedene Währungen werden nie direkt addiert. Ohne Gesamtbudget:
  „Noch kein Gesamtbudget · Bisher ausgegeben“, kein „Verbleibend“/„0 €“/„100 %“.
- **Migration** `0011_expense_currency_fx`: bestehende Ausgaben bekommen die Reisewährung als Originalwährung (war die
  implizite Annahme), Wert in Reisewährung = Betrag; kein erfundener Heimatwährungs-Wert („Umrechnung unbekannt“).
- **Validierung**: Fehler erst nach „Speichern“/„Ausgabe speichern“, direkt am Feld, danach live; „Abbrechen“ prüft
  nichts.

Hauptaktion: auf Meine Reisen „Reise erstellen“ (am Handy unten). In einer Reise „Bearbeiten“ im Kopf (am Handy als
44-px-Symbolknopf); Hinzufügen passiert im jeweiligen Reiter — kein schwebender Knopf, keine doppelten Knöpfe.

## Models und Migration (`reisen/0009_reisen_v1`)

- `Trip.status`: **PLANNED · CONFIRMED · DONE · CANCELLED** (Anzeige: In Planung · Bestätigt · Abgeschlossen ·
  Abgesagt). Kein Entwurf. „Unterwegs“ ergibt sich aus dem Zeitraum. Datenmigration: `IDEA → PLANNED`,
  `ACTIVE → CONFIRMED` (getestet in `reisen/test_migration_0009.py`). Rückwärts: Status bleibt (beide Werte gültig).
- `Trip.departure` (neu, optional, max. 120): Abreiseort als Freitext — keine Flughafen-/Flug-API.
- `TripTask.assignee` (neu, optional, `SET_NULL`): nur Ersteller oder Teilnehmer dieser Reise; unbekannte und fremde
  IDs bekommen dieselbe Meldung.
- Unverändert: `PackingItem`, `TripExpense` (`date` = Zahlungsdatum, darf vor der Reise liegen), `TripBudgetCategory`,
  `TripEvent`, `TripParticipant`.
- Bewusst nicht gebaut: eigenes Unterkunft-/Transport-Modell (die vorhandenen Felder `accommodation`,
  `accommodation_area`, `transport_type`, `transport_note` genügen für V1), Priorität und Wiederholung für Reise-
  Aufgaben, gemeinsames Task-Modell über alle Bereiche (wie in Organisation V1 dokumentiert: spätere Aufgabe).

## Validierung

- Pflicht: Name, Ziel, erster und letzter Tag; `end_date >= start_date` (Serializer + DB-Constraint). Neue Reisen beginnen frühestens heute (Kalender und Backend); der letzte Tag liegt am oder nach dem ersten Tag. Bestehende vergangene Reisen bleiben bearbeitbar.
- Ziel: beim Anlegen Pflicht; ältere Reisen ohne Ziel bleiben bearbeitbar, nur ausdrückliches Leeren wird abgelehnt.
- Überschneidung: Hinweis „Diese Reise überschneidet sich mit „Japan“ vom 10.–15. Nov. 2026.“ mit „Daten prüfen“ /
  „Trotzdem speichern“. Abgesagte Reisen lösen keinen Hinweis aus.
- Ausgaben: Betrag > 0 (Frontend und Backend), Decimal.

## APIs (`/api/v1/reisen/`)

| Endpunkt | Zweck |
| --- | --- |
| `trips/` GET/POST, `trips/<id>/` GET/PATCH/PUT/DELETE | Reisen; `?scope=upcoming\|past\|cancelled` |
| `trips/<id>/summary/` | Zahlen der Übersicht in einer Antwort (`open_tasks`, `packing_*`, `participants`, `budget_*`) |
| `trips/overlaps/?start_date&end_date&exclude` | Überschneidungen (nur sichtbare Reisen) |
| `tasks/`, `packing-items/`, `packing-items/zuruecksetzen/`, `expenses/`, `budget-categories/`, `participants/` | Inhalte, `?trip=<id>` |

Die Reiseliste liefert die Kennzahlen jeder Karte per Subquery-Annotation in einer Abfrage (konstante Anzahl Queries,
getestet). Das Frontend lädt beim Öffnen einer Reise deren vier Listen parallel und aktualisiert danach optimistisch.

## Rechte und Privatsphäre

- Privat by default: sichtbar nur für Ersteller und Teilnehmer. Fremde bekommen 404 — auch für Zusammenfassung,
  Inhalte und Überschneidungsprüfung; die Oberfläche zeigt für unbekannte und fremde Reisen dieselbe neutrale Meldung.
- Bearbeiten der Reise: Ersteller und Rolle OWNER. Inhalte: zusätzlich EDITOR. VIEWER liest nur.
- Teilnahme gibt keinen Zugriff auf Finanzen, Haushalt, Organisation oder andere Reisen (getestet).
- Reiseausgaben erzeugen keine Finanztransaktion (getestet) — keine Doppelzählung, keine implizite Kopplung.

## Tests

- Backend: `reisen/tests.py`, `reisen/test_reisen_v1.py` (Pflichtfelder, Ende/Beginn, vergangene Reise, Überschneidung,
  Status, Scope-Filter, Rechte, Query-Anzahl, Summary 700/420/280, Aufgaben inkl. Zuständigkeit, Packliste inkl.
  Fortschritt, Budget inkl. Kategorie, Ausgabe vor Reisebeginn, Betrag > 0, keine Finanztransaktion, Privatsphäre),
  `reisen/test_migration_0009.py`, angepasst `connections/tests/test_trip_overview.py`.
- Frontend: `travel.spec.ts` (Meine Reisen, Leer-/Lade-/Fehlerzustände, Reiter, alte Links, Tastatur, CRUD,
  Validierung, Überschneidung, Aufgaben, Teilnehmer, Packliste, Budget, Leserechte), `travel-logic.spec.ts`,
  `trip-suggestions.spec.ts`.
- E2E: `e2e/reisen.spec.ts` (bis 11/2026 `e2e/travel.spec.ts`; manuelle Testfälle 1–11 inkl. 360/390/430/820/1440 px und axe), angepasst
  `mobile-domain-controls`, `scroll-lock`, `demo-pages`.

## Bewusst nicht in V1

Connection Engine, Cross-Domain-Vorschläge, Automationen, Karten/POIs, Wetter, Flugstatus, Airline-/Hotel-/Booking-
APIs (außer den EZB-Referenzkursen für Umrechnungen), Kalender-Sync, Dokumente, Fotos, Reisejournal, Reiseideen (kein vorhandener Code), AI, globale Suche (gibt es
noch nicht).

## Design System V3 (10.10.2026)

Reisen nutzt das globale Design System (docs/DESIGN_SYSTEM.md); Bereichsfarbe ist das Token `--travel-accent`.
Hauptaktion auf Meine Reisen: „+ Reise“. Planung → „Vorschläge für Aufgaben“ zeigt nur Aufgaben, Packliste →
„Vorlage verwenden“ nur Packstücke.

## Freeze

**Aufgehoben am 30.11.2026** (`docs/DECISIONS.md` D29): Reisen wird nach `docs/reisen/REISEN_V2_SCOPE.md` ausgebaut.
Historischer Text:

Nach diesem Stand nur noch Bugfixes, Sicherheits-, Barrierefreiheits-, Performance- und UX-Korrekturen aus echten
Tests. Keine neuen Hauptreiter, keine externen APIs, bevor alle vier Bereiche getestet sind. Danach: Connection Engine V1.

### Datumsauswahl beim Anlegen (11.10.2026)
Der vorhandene Kalender öffnet sich beim Aktivieren des Datumsfeldes. Beim Anlegen sind Tage vor heute gesperrt; beim letzten Tag sind Tage vor dem gewählten ersten Tag gesperrt (ohne Beginn frühestens heute). Eintägige Reisen sind erlaubt. Ein nachträglich ungültiger Zeitraum wird beim Speichern beanstandet, nicht still geändert. Das Backend prüft dieselben Regeln; bestehende vergangene Reisen bleiben bearbeitbar.

## Teilnehmer per Einladung (Invitation System V1, 11.10.2026)

Teilnehmer werden nicht mehr direkt hinzugefügt. Im Teilnehmer-Dialog heißt die Aktion „Person einladen“ (Person aus
den eigenen Kontakten, Rolle Betrachter oder Bearbeiter — Besitzer:in nie per Einladung). Die Person wird erst
Teilnehmer, wenn sie annimmt; offene Einladungen stehen im Dialog mit „Zurückziehen“. `POST /reisen/participants/`
antwortet 405; Rollen ändern und Entfernen bleiben wie bisher.


## Tagesablauf und Stornofrist (12.11.2026, Migration `reisen/0013_trip_event_kind_cancellation`)

Anlass: Vergleich mit Booking.com, CHECK24, TripIt und Wanderlog – Lumiknot ist die Zentrale *nach* der Buchung, egal
wo gebucht wurde. Alles wird selbst eingetragen; weiterhin keine Buchungs-, Flug- oder Wetter-APIs.

- **Reiter „Ablauf“** (`trip-itinerary.ts`): jeder Reisetag als Abschnitt („Di., 24. Nov.“ · „Tag 1 · Anreise“ … „Tag 3 ·
  Rückreise“), auch ohne Einträge („Noch nichts geplant · Hinzufügen“ für genau diesen Tag); heute hervorgehoben.
  Einträge davor/danach gesammelt unter „Vor der Reise“ / „Nach der Reise“. Kopf: „3 von 3 Tagen geplant“.
- **Programmpunkt** = vorhandenes `TripEvent` (bisher ohne Oberfläche), neu mit `kind` (Unterwegs · Unterkunft ·
  Programm · Essen · Sonstiges, Standard Programm) und `note` (Buchungsnummer, Gleis, Platz; 240 Zeichen). Dialog:
  Titel, Art als Chips, Tag, Beginn, Ende (optional; früher als der Beginn = über Mitternacht, dann am nächsten Tag),
  Ort, Notiz. Rechte wie alle Reiseinhalte: Betrachter lesen, Besitzer/Bearbeiter schreiben, Fremde sehen nichts.
- **Kostenlos stornierbar bis** (`Trip.free_cancellation_until`, optional): im Reise-Dialog unter der Unterkunft;
  höchstens der erste Reisetag (Backend prüft, auch wenn die Reise nach vorn verschoben wird). Anzeige: Reisedetails
  „Stornierung · Kostenlos bis Fr., 20. Nov. · noch 8 Tage“ (abgelaufen wird gesagt) und – in den letzten 14 Tagen –
  als erste Marke auf der Bordkarte (auch auf der Startseite unter „Demnächst“), in den letzten 3 Tagen hervorgehoben.
  Abgesagte und abgeschlossene Reisen zeigen keine Frist.
- Demo: Berlin hat einen vollständigen Ablauf (ICE hin, Check-in, Abendessen · Reichstagskuppel · Check-out, ICE
  zurück) und eine Frist 4 Tage vor der Abreise.
- Tests: Backend (Art/Notiz, Rechte, Frist-Regeln), Unit (`itinerary`, `eventTime`, `cancellationInfo`, Reiter),
  Browser (Ablauf, Bearbeiten, Frist; alle Ansichten in 5 Breiten ohne Querscrollen, axe).

## Reise im Kalender automatisch, Tagesablauf im Kalender (13.11.2026, Migration `connections/0005_auto_kind_trip_itinerary`)

- **Neue Reise:** „Reisezeitraum im Kalender zeigen“ und **„Tagesablauf im Kalender zeigen“** sind im Dialog schon
  eingeschaltet („Wird beim Speichern eingeschaltet“) und lassen sich vor dem Speichern abschalten. Bestehende Reisen
  zeigen weiter ihren gespeicherten Stand (`app-auto-links` Eingang `defaultOn`).
- **Tagesablauf im Kalender** (`AutoKind.TRIP_ITINERARY`, abgeleitet wie alle Verbindungen, keine Kopie): die
  Programmpunkte aus „Ablauf“ mit Uhrzeit, Marke „Aus Reisen › Ablauf“, Reisefarbe; Klick öffnet `?trip=…&tab=ablauf`.
  Ohne Programmpunkte erscheint nichts. Abgesagte Reisen: nichts.
- **Keine Dopplung:** Ein Programmpunkt, der als eigener Termin mit gleichem Titel am gleichen Tag schon mit der Reise
  verknüpft ist, erscheint nicht zusätzlich.
- **Privatsphäre:** Wie jede Verbindung gehört sie einer Person und erscheint nur in deren eigenem Kalender; Rechte
  der Reise werden bei jedem Lesen geprüft (aus der Reise entfernt → sofort weg). Mitreisende verbinden selbst.
- **Speichern robust:** Scheitern nur die Verbindungen, bleibt die neue Reise gespeichert und es erscheint ein Hinweis
  (vorher: „Reise konnte nicht gespeichert werden“ → zweiter Versuch hätte sie doppelt angelegt).
- Budget › Ausgabe: Dialog mit „Abbrechen“ und „Speichern“ wie alle Dialoge (vorher „Ausgabe speichern“, brach um).
- **Welche Reise? (13.11.2026):** Im Kalender tragen Reise-Einträge ein Reise-Symbol und die Reisefarbe. Der
  Reisebalken nennt in der Marke Reiseart und Verkehrsmittel („Reise · Städtereise · Zug“) und als Ort das Ziel; jedes
  Programm trägt den Reisenamen („Reise „Berlin Wochenende“ · Ablauf“) und seinen Ort. Backend liefert dafür
  `location` und `context` in den abgeleiteten Kalendereinträgen. Ohne Reiseart/Verkehrsmittel kein Zusatz.
- Reiter „Ablauf“: Knopf „Programm“, Dialog „Programm hinzufügen/bearbeiten“, „Programm löschen“.

## Stornofrist sichtbar und als Erinnerung (13.11.2026)

- Reise-Dialog: eigener Schritt **„4 Unterkunft – optional“** mit Unterkunft, Lage und **„Kostenlos stornierbar bis“**
  (vorher unter „Weitere Angaben“ versteckt). Wählbar ist heute bis zum ersten Reisetag (Kalender sperrt die Tage
  davor und danach, Fehlermeldung am Feld, Backend prüft dasselbe). Eine gespeicherte, inzwischen abgelaufene Frist
  darf beim Bearbeiten unverändert stehen bleiben – nur ein neues Datum vor heute wird abgelehnt.
- **Erinnerung im Kalender:** mit „Reisezeitraum im Kalender“ (bei neuen Reisen automatisch an) am Tag der Frist
  „Letzter Tag: Hotel Central kostenlos stornieren“ (ganztägig, Reise-Symbol, Marke „Reise · <Reisename>“), solange
  der Tag noch kommt; abgesagte/abgeschlossene Reisen nicht. Dazu weiter die Marke auf der Bordkarte (14 Tage vorher).
- Übersicht › Reisedetails: Unterkunft ohne Frist → „Stornierung · Noch nicht eingetragen · Eintragen“ (öffnet den
  Reise-Dialog, nur Besitzer:in).
- **Ortsvorschläge beim Tippen** (Reiseziel, Abreiseort, Unterkunft) in Reisen vorerst aus – einfache Textfelder;
  `app-place-input` bleibt im Projekt, die zugehörigen Tests sind übersprungen und kommen mit der Funktion zurück.
- Später (nicht gebaut): Buchungsbestätigung hochladen, die Angaben werden ausgelesen (wie trip.com / Prüfstand).

## Wer schuldet wem (15.11.2026)

- **Wofür:** Mehrere Personen reisen, jede zahlt mal etwas. Im Budget-Reiter steht, wer was ausgelegt hat, und wer wem
  wie viel schuldet. Beispiel Berlin (Demo): Sophie 260 €, Max 120 €, je 190 € Anteil → „Max gibt Sophie 70 €“.
- **Ausgabe-Dialog** (nur bei mehr als einer Person): „Bezahlt von“ (vorausgewählt: man selbst; „Nicht angegeben“
  möglich) und „Für wen“ als Personen-Chips (vorausgewählt: alle, mindestens eine). Alle ausgewählt wird als „alle“
  gespeichert (`shared_with` leer), damit später Mitreisende automatisch mitzählen.
- **Rechnung** (`backend/reisen/split.py`, Spiegel `computeBalances` in `travel-logic.ts` für die Demo): jede Ausgabe
  mit Zahler gleich auf die Personen, für die sie war; in der Reisewährung (`amount_trip`), auf den Cent, Rest-Cent
  reihum nach Nutzer-ID. Saldo = ausgelegt − Anteil (± Beglichenes). Wenigste Überweisungen: größte Schuld an das größte
  Guthaben (höchstens n − 1). Ausgaben ohne Zahler (ältere) oder ohne Kurs zählen nicht mit – die Karte sagt, wie viele.
- **Als beglichen markieren** legt einen `TripSettlement` an (nur ein Vermerk, Lumiknot bewegt nie Geld), „Zurücknehmen“
  löscht ihn. Sehen dürfen alle Mitreisenden (`GET trips/<id>/balances/`), vermerken nur Besitzer:in und
  Bearbeiter:innen; Zahler, „Für wen“ und Begleichungen nur mit Mitreisenden (Backend prüft). Nichts geht nach Finanzen.
- Alleinreise: keine Karte, kein „… hat bezahlt“. Migration `reisen/0014_expense_split_settlements`.
- Tests: `backend/reisen/test_split.py`, `trip-split.spec.ts`, e2e „Wer schuldet wem“ in `e2e/reisen.spec.ts`.

## Reisen V2 Stufe 0: Korrekturen (30.11.2026)

Grundlage: `docs/reisen/REISEN_V2_SCOPE.md` § 5, Befunde aus `docs/reisen/REISEN_CURRENT_STATE_AUDIT.md` § 6. Kein neues
Verhalten für Nutzer:innen, keine Migration.

- **`?trip=` robust (R3):** ungültige Werte („abc“, „-1“, zu groß) auf `tasks/`, `events/`, `packing-items/`,
  `expenses/`, `budget-categories/`, `settlements/`, `participants/` geben eine leere Liste statt HTTP 500;
  `packing-items/zuruecksetzen/?trip=abc` gibt 404 (`reisen/views.py` `trip_id_param`).
- **Nachrechnen gezielt (R4):** `backfill_pending` läuft nur noch für Liste, Detail, `summary` und `balances`, bei einer
  einzelnen Reise nur über deren Ausgaben (vorher bei jeder Anfrage über alle sichtbaren Reisen, auch bei
  Überschneidungsprüfung und Speichern). Korrektur zum Audit: geschrieben wurde schon vorher nur, wenn es offene
  Ausgaben gab; jede Anfrage kostete aber eine zusätzliche Abfrage über alle Reisen.
- **Schreibbegrenzung und Obergrenzen (R5):** `reisen_write` (`RATE_LIMIT_REISEN_WRITE`, Standard 120/min je Person,
  `reisen/throttling.py`) für alle schreibenden Reisen-Endpunkte, Lesen unbegrenzt. Höchstens 1.000 Reisen je Konto,
  je Reise 1.000 Packstücke/Aufgaben/Programmpunkte/Begleichungen und 2.000 Ausgaben (weit über normaler Nutzung).
- **Offline-Bordkarte (R2):** die Kopie auf dem Gerät gilt bis einen Tag nach dem Flug, ohne Flugdatum bis einen Tag
  nach Reiseende, ohne beides höchstens 30 Tage; Abgelaufenes wird schon beim Lesen gelöscht (auch auf `/offline`).
  Hinweis in der Bordkarten-Karte nennt, dass der Code auch auf dem Gerät liegt.
- **Kontrast und Tokens (R1, R8):** siehe `docs/DESIGN_SYSTEM.md` › „Reisen V2 Stufe 0“.
- **`travel.ts` zerlegt (R7, ohne Verhaltensänderung):** Vorschläge → `shared/smart-setup.ts` (`SmartSetup`),
  Teilnehmer-Dialog → `shared/participants-editor.ts` (`ParticipantsEditor`), Auswahllisten → `shared/trip-options.ts`;
  1.641 → 1.394 Zeilen. Die Formular-Dialoge (Reise, Aufgabe, Packstück, Programm, Ausgabe, Budget) bleiben vorerst in
  `travel.ts` und werden mit der Neugestaltung in Stufe 1/2 gelöst.
- Tests: `backend/reisen/test_stufe0.py` (45), `shared/smart-setup.spec.ts`, erweitert `shared/boarding-logic.spec.ts`.

## Reisen V2 Stufe 1: Travel Editorial und Vorbereitung (30.11.2026)

- **Reiter:** Übersicht · Ablauf · **Vorbereitung** · Budget. „Vorbereitung“ enthält „Aufgaben“ (bisher Reiter
  „Planung“) und „Packliste“ als Umschalter. Adressen bleiben: `?tab=planung` → Aufgaben, `?tab=packliste` →
  Packliste, neu `?tab=vorbereitung` → Aufgaben; ältere (`packlisten`, `erinnerungen`) wie bisher. Links aus
  Übersicht, Dashboard und Startleitfaden funktionieren unverändert.
- **Gestaltung:** Travel-Farbwelt und Bereichsflächen (Cloud, weiße Karten, Deep-Ocean-Bordkarte, dunkel Ozean),
  Details `docs/DESIGN_SYSTEM.md` › „Reisen V2 Stufe 1“.
- **Bewusst verschoben:** Unterseiten (`/reisen/meine-reisen`, Entdecken, Flüge & Bordkarten, Dokumente) und das
  Untermenü in der Seitenleiste. Ohne eine zweite fertige Unterseite hätte das Untermenü nur einen Eintrag und jede
  Adresse hätte sich ohne Nutzen geändert. Beides kommt mit der ersten neuen Unterseite (Stufe 3 Flüge oder Stufe 5
  Entdecken, je nachdem was zuerst gebaut wird; `docs/reisen/REISEN_V2_SCOPE.md`).
- Tests: `travel.spec.ts` (vier Reiter, alte Links landen in Vorbereitung mit richtiger Ansicht), `e2e/reisen.spec.ts`
  (Hilfsfunktion `tab()` wählt Vorbereitung + Ansicht).

## Reisen V2 Stufe 2: Zeitzonen und Buchungen (01.12.2026, Migration `reisen/0016_trip_timezone_bookings`)

Grundlage: `docs/reisen/REISEN_PRODUCT_SPECIFICATION.md` § 4.3 und § 5, Entscheidungen E4/E7 (`docs/DECISIONS.md` D30).

- **Zeitzone am Ziel** (`Trip.timezone`, IANA, optional, geprüft gegen `zoneinfo`): im Reise-Dialog unter „Wohin?“.
  Standard für neue Programmpunkte und Buchungen.
- **Programmpunkte in Ortszeit** (`TripEvent.timezone`): mit Zone sendet der Dialog `starts_local`/`ends_local`
  („YYYY-MM-DDTHH:MM“), das Backend rechnet den Zeitpunkt (`reisen/timezones.py`, nur Standardbibliothek); gelesen
  kommt `local` (Datum/Uhrzeit in der Zone). Ältere Einträge ohne Zone bleiben unverändert in Gerätezeit – keine
  stille Umrechnung. Der Dialog nennt „Ortszeit Asia/Tokyo“ beim Tag.
- **Buchungen** (`TripBooking`, TripScoped): Unterkunft · Flug · Zugfahrt · Mietwagen · Transfer · Aktivität · Sonstiges,
  Status Geplant · Gebucht · Bestätigt · Storniert, Ortszeit (Datum, optional Uhrzeit) + Zone je Beginn/Ende, daraus
  `starts_at`/`ends_at`. Pflichtangaben je Art im Backend (`BOOKING_REQUIRED`). Buchungsnummer nur verschlüsselt
  (gleicher Schlüssel wie Bordkarten), gelesen nur als Kürzel „K7••••“; ganz über `bookings/<id>/reference/` und nur
  für die Person, die sie eingetragen hat (sonst 404). Sichtbarkeit „Für Mitreisende“ oder „Nur ich“ (Standard bei
  Flug/Zug); „Nur ich“ sieht und ändert niemand sonst (404). Nummer und Sichtbarkeit ändert nur, wer die Buchung
  eingetragen hat. Kosten optional mit Währung, Stornofrist bei Unterkünften. Obergrenze 500 je Reise, Anlage
  idempotent, `reisen_write`-Throttle.
- **Reiter „Buchungen“** (`bookings/trip-bookings.*`, Reiter jetzt Übersicht · Ablauf · Buchungen · Vorbereitung ·
  Budget): nach Art gruppiert, Status in Worten, Ortszeiten mit Zone und „+1“, fehlende/unbestätigte Angaben sichtbar
  („noch nicht gebucht“, „Ankunft fehlt“, „Buchungsnummer fehlt“), Nummer gekürzt mit „Anzeigen“ (nur eigene).
  Dialog `bookings/booking-editor.*` (eigene Komponente, speichert selbst; Felder je Art, Zeitzonen-Auswahl).
- **Ablauf zeigt Buchungen abgeleitet** (keine Kopie): Unterkunft → Check-in/Check-out, Mietwagen → abholen/
  zurückgeben, Fahrten und Aktivitäten → ein Eintrag mit Marke „Buchung“; Stornierte erscheinen nicht. Bearbeiten
  öffnet die Buchung.
- **E4 – Unterkunft umwandeln:** `POST trips/<id>/unterkunft-umwandeln/` (wer die Reise bearbeiten darf) legt aus
  `accommodation`, `accommodation_area`, `free_cancellation_until` eine Unterkunftsbuchung an und leert die Felder
  (atomar). Keine automatische Migration. Transport-Felder bleiben (für eine Fahrt fehlen Orte und Zeiten).
- **Noch nicht umgestellt** (eigene Stufen): Stornofrist-Erinnerung und Bordkarten-Marke lesen weiter das Reise-Feld,
  nicht die Unterkunftsbuchung; Kalender-Ableitung der Buchungen (`TRIP_BOOKINGS_CALENDAR`, Stufe 3); Flughafenliste
  `airportsdata` (Stufe 3 mit den Flugdetails).
- **Finanz-Kategorie „Reisen“** nimmt die neue Reisefarbe an: `finanzen/category_colors.py` `REISEN = #126f9c`, Migration
  `finanzen/0028_category_color_travel_editorial` färbt nur private Kategorien mit genau der alten automatischen Farbe
  `#197390` um (Haushalts-Kategorien und eigene Farben bleiben, umkehrbar; Umfärben vom Nutzer freigegeben am
  01.12.2026). Die Lücke stammte aus Stufe 1 (dort war die Backend-Suite nicht erneut gelaufen).
- Demo: Italien hat einen Hinflug („Nur ich“, Beispiel-Airline, Nummer gekürzt) und einen Mietwagen; die Ferienwohnung
  steht noch als Freitext und lässt sich umwandeln. Berlin behält seinen Ablauf als Programmpunkte.
- Datenexport: `reisen.json` › `buchungen` (eigene „Nur ich“ und geteilte, ohne Chiffretext). Rechte-Matrix:
  `booking`, `booking_secret`, `booking_private`.
- Tests: `backend/reisen/test_bookings.py` (19), Rechte-Matrix, `shared/booking-logic.spec.ts` (Zeitzonen inkl.
  Sommerzeit, Ablauf, Lücken), `e2e/reisen.spec.ts` (Buchungen, Ortszeit), `e2e-fullstack/buchungen.spec.ts`.

## Reisen V2 Stufe 3: Flüge & Bordkarten (01.12.2026, Migration `reisen/0017_booking_flight_details`)

Grundlage: `docs/reisen/REISEN_PRODUCT_SPECIFICATION.md` § 3.1 und § 4.4, E7 (`docs/DECISIONS.md` D30).

- **Flugangaben an der Buchung** (statt eines eigenen 1:1-Modells – ein Serializer, keine Joins): `airline`,
  `flight_number`, `terminal`, `gate`, `cabin` (Economy · Premium Economy · Business · First), `seat`,
  `checkin_opens_at`/`checkin_closes_at`. Check-in-Fristen kommen als Ortszeit des Abflugs (`checkin_*_local`), das
  Backend rechnet den Zeitpunkt; ohne Eintrag gibt es keine Frist (Lumiknot errechnet nichts). Flughafencodes werden
  großgeschrieben.
- **Flughäfen** (`reisen/airports.py`, Paket `airportsdata==20261103`, MIT, lokal): `GET airports/?code=FRA` bzw.
  `?q=Frank`. Fehlt bei einem Flug die Zone, übernimmt das Backend die des Flughafens; der Dialog zeigt „Zeitzone …
  übernommen – bitte prüfen“ (laut Paket ist die Genauigkeit nicht garantiert).
- **Meine Flüge** (`GET flights/`, `?archive=1`): Flugbuchungen aller sichtbaren Reisen (für Mitreisende oder eigene
  „Nur ich“), kommend nach Abflug sortiert bzw. Archiv nach Ankunftstag, mit `trip_title` und den passenden eigenen
  Bordkarten.
- **Bordkarte ↔ Flug** (`reisen/boarding_match.py`): beim Lesen zugeordnet – gleiche Reise, Flugtag und Strecke oder
  Flugnummer („LH 0716“ = „LH716“), keine gespeicherte Verknüpfung. `GET boarding-passes/` ohne `?trip=` liefert alle
  eigenen Bordkarten aus sichtbaren Reisen. Nach dem Hinzufügen ohne passenden Flug kommt ein **Vorschlag** aus dem
  Code (deterministisch, keine KI); die Bordkarten-Karte fragt „Als Flug übernehmen?“, der Buchungsdialog öffnet
  vorbelegt, gespeichert wird erst dort.
- **Kalender und Heute** (`reisen/booking_moments.py`): Buchungen erscheinen über die vorhandene Verbindung
  „Tagesablauf im Kalender“ (`TRIP_ITINERARY`, keine neue Verbindungsart): Check-in/-out, Flug/Zug/Transfer,
  Mietwagen, „Check-in öffnet: FRA → HND“. Stornofristen von Unterkunftsbuchungen erscheinen über „Reisezeitraum im
  Kalender“. „Heute“ (und damit die E-Mail-Übersicht) zeigt Abflüge und Check-in-Öffnungen des Tages. „Nur ich“-
  Buchungen nur im eigenen Kalender.
- **Seite „Flüge & Bordkarten“** (`/reisen/fluege`, `features/travel/flights/flights-page.*`): kommende Flüge als
  Flugkarten (`shared/flight-card`), Reise-Auswahl für neue Flüge und Bordkarten (Standard: Reise des nächsten Flugs),
  „Flug erfassen“, Bordkarten der gewählten Reise (derselbe Baustein wie in der Reise), Flugarchiv nach Jahr.
- **Untermenü** (aus Stufe 1 nachgeholt): Meine Reisen · Flüge & Bordkarten – am Desktop eingerückt unter „Reisen“ in
  der Seitenleiste, auf Tablet/Handy als Reiterleiste unter dem Seitentitel (`shared/travel-subnav.ts`). `/reisen`
  bleibt „Meine Reisen“, bis die Übersicht kommt (Stufe 6). GitHub-Pages-Demo leitet `/reisen/fluege` zur Demo.
- **Stornofrist in der Übersicht** liest jetzt auch Unterkunftsbuchungen (früheste kommende Frist, wenn die Reise
  selbst keine hat). Die Bordkarte in Meine Reisen/auf der Startseite liest weiter nur das Reise-Feld (dort sind die
  Buchungen nicht geladen).
- Buchungsdialog liegt jetzt in `shared/booking-editor/` (gemeinsam für Reise und Flugseite).
- Nicht gebaut: Passagiere je Flug, Entfernungen/CO₂, Live-Status, Gate-Meldungen, Online-Check-in. Web-Push (E8) seit 03.12.2026: Check-in offen, Abflug in 3 Stunden, Reisebeginn (D36, Profil › Push-Mitteilungen).
- Tests: `backend/reisen/test_flights.py` (8), Rechte-Matrix (neue Listen automatisch), `e2e/reisen.spec.ts` (Flüge &
  Bordkarten), Full-Stack unverändert grün.

## Reisen V2 Stufe 4: Dokumente & Checklisten (02.12.2026, Migration `reisen/0018_travel_documents_templates`)

Grundlage: `docs/reisen/REISEN_PRODUCT_SPECIFICATION.md` § 4.6, E10 (`docs/DECISIONS.md` D32).

- **Reisedokumente** (`TravelDocument`, `reisen/document_views.py`, `reisen/documents.py`): gehören genau einer Person,
  optional zu einer Reise (Reise gelöscht → Dokument bleibt ohne Reise). Kategorien Buchungsbestätigung · Flugunterlagen
  · Hotelunterlagen · Reiseversicherung · Ausweis/Reisepass · Visum/Einreise · Gesundheit · Sonstiges, dazu eigene
  Bezeichnung. „Gültig bis“, bei Ausweis/Visum Ausstellerland. **Datei optional** (PDF, PNG, JPG, WebP über
  `core/files.py`, 10 MB, Inhalt geprüft, Fotos ohne Metadaten neu kodiert, private Ablage ohne URL).
- **Ausweis/Visum:** Datei zusätzlich verschlüsselt (`TRAVEL_DOCUMENT_KEYS`, sonst vom `SECRET_KEY` abgeleitet; Wechsel
  wie bei Bordkarten), immer „Nur ich“; ein Scan ist nie nötig, der Dialog sagt das. Kategorie gewechselt → Datei wird
  passend ver- bzw. entschlüsselt.
- **Sichtbarkeit:** „Nur ich“ (Standard) oder „Für Mitreisende dieser Reise“ – Mitreisende lesen und öffnen, ändern nie
  (403); ohne Reise oder bei Ausweis/Visum immer privat (Backend prüft). Aus der Reise entfernt → kein Zugriff mehr.
- **Kontingent** 250 MB je Person (`documents/usage/`), höchstens 2.000 Dokumente; Upload atomar (kein Dokument ohne
  gültige Datei).
- **Abruf:** `documents/<id>/file/` nur mit Recht, `no-store`, `nosniff`, Dateiname bereinigt; im Browser als Blob
  geöffnet (nie eine öffentliche Adresse).
- **Erinnerung:** „Heute“ liefert eigene Dokumente, die in 30 Tagen ablaufen oder seit höchstens 30 Tagen abgelaufen sind
  (`documents`); die E-Mail-Übersicht nennt sie. In der Oberfläche Hinweise in Worten (`shared/document-logic.ts`):
  abgelaufen · läuft vor Reiseende ab · läuft bald ab · bei Ausweisen weniger als 3 Monate nach der Rückkehr („manche
  Länder verlangen mehr – bitte prüfen“, keine Einreiseberatung). Die Startseite zeigt die Dokumente noch nicht.
- **Eigene Vorlagen** (`ChecklistTemplate`, privat, je Packliste oder Reisevorbereitung, Einträge als bereinigte Liste,
  höchstens 300 Einträge und 100 Vorlagen): in Vorbereitung › „Eigene Vorlagen“ die aktuelle Liste unter einem Namen
  speichern (`from_trip`) und anwenden – anwenden öffnet den bekannten Vorschlagsdialog („Vorlage „…““, schon
  Vorhandenes fehlt, nur Angehaktes wird übernommen). Feste Regel-Vorlagen bleiben.
- **Reise › Reiter „Dokumente“** (sechs Reiter; am Handy wischbar, der aktive Reiter scrollt ins Bild) und **Seite
  „Dokumente & Checklisten“** (`/reisen/dokumente`): „Bitte prüfen“ (rot/bernstein), reiseunabhängig, je Reise,
  belegter Speicher, Vorlagen umbenennen/löschen. Untermenü um den dritten Eintrag erweitert.
- Datenexport: `reisen.json` › `dokumente` (mit Dateien, Ausweis/Visum entschlüsselt – es sind die eigenen Daten) und
  `vorlagen`. Rechte-Matrix: `document_private`, `template`; geteilte Dokumente in `test_documents.py`.
- Demo: Reisepass ohne Scan, Auslandskrankenversicherung, geteilte Hotelbestätigung, Vorlage „Städtetrip Winter“;
  Dateien legt erst die echte App ab (Hinweis statt Fehler).
- Nicht gebaut: Dokumente offline auf dem Gerät (Stufe 7), Dokumente auf der Startseite, Virenscan.
- Tests: `backend/reisen/test_documents.py` (9), `shared/document-logic.spec.ts`, `e2e/reisen.spec.ts` (Dokumente,
  eigene Vorlage); `e2e-fullstack/erstnutzer.spec.ts` an die Reiter seit Stufe 1 angepasst (Packliste/Aufgaben unter
  Vorbereitung – der Test lief in Stufe 1–3 nicht mit und war seitdem rot).

## Reisen V2 Stufe 5: Entdecken (02.12.2026, Migration `reisen/0019_trip_ideas`)

Grundlage: `docs/reisen/REISEN_PRODUCT_SPECIFICATION.md` § 4.5.

- **Reiseideen** (`TripIdea`, `reisen/idea_views.py`): persönliche Wunschliste, kein Katalog, keine Bewertungen oder
  Preise. Arten Reiseziel · Sehenswürdigkeit · Unterkunft · Webseite · Notiz; Kategorien Natur · Städte · Kultur ·
  Erholung · Sonstiges plus eigene; Ort, Land, „Wann passt es?“, Notiz, Link. Ohne Datum – Ideen sind bewusst kein Trip.
  Nur die eigenen (andere: 404), höchstens 1.000.
- **Links** nur `http(s)` (kein `javascript:`/`data:`/`file:`), werden gespeichert, aber **nie vom Server abgerufen**
  (keine Vorschaubilder fremder Seiten, keine SSRF-Fläche); in der Oberfläche als Host mit
  `rel="noopener noreferrer nofollow"`.
- **Eigenes Foto** optional (`core/files.py`, JPG/PNG/WebP, Kameradaten entfernt, privat, `ideas/<id>/image/`), zählt
  zum gemeinsamen Reisen-Speicher von 250 MB (Dokumente + Fotos, D32). Ohne Foto eine ruhige Fläche in Deep Ocean mit
  Ort/Titel – **keine** Stock- oder KI-Bilder (E3).
- **In Reise übernehmen** (immer mit Bestätigung, die Idee bleibt): Reiseziel → „Reise daraus planen“ öffnet den
  Reise-Dialog vorbelegt (`/reisen?idee=<id>`, Ziel aus Ort/Land, Name, Notiz/Link); nach dem Speichern merkt sich die
  Idee die Reise. Sehenswürdigkeit/Webseite/Notiz → Programmpunkt (Reise, Tag, Uhrzeit; mit Zielzeitzone als Ortszeit).
  Unterkunft → geplante Unterkunftsbuchung über den Reisezeitraum. Die Karte zeigt danach „In Reise „…““.
- **Seite „Entdecken“** (`/reisen/entdecken`, `features/travel/discover/`): Filter Alle · Natur · Städte · Kultur ·
  Erholung · In Reisen, Karten (Desktop automatisch 3–4 Spalten, Handy 2), Ideen-Dialog, Übernahme-Dialog. Untermenü:
  Meine Reisen · Entdecken · Flüge & Bordkarten · Dokumente & Checklisten.
- Datenexport: `reisen.json` › `ideen` mit Fotos. Rechte-Matrix: `idea`.
- Demo: Madeira, Porto, Reichstagskuppel (in Berlin übernommen), Beispiel-Link Lofoten – ohne Fotos.
- Ideen im Haushalt teilen (E9, seit 03.12.2026, D36): nur lesen, „Zu meinen Ideen“ kopiert. Nicht gebaut: Karte, automatische Vorschläge.
- Tests: `backend/reisen/test_ideas.py` (5), `shared/idea-logic.spec.ts`, `e2e/reisen.spec.ts` (Entdecken).

## Reisebudget in Finanzen bei fremder Währung (E6, 02.12.2026)

- `TRIP_FINANCE` geht jetzt auch für Reisen in fremder Währung (`docs/DECISIONS.md` D33): Budget zum aktuellen
  EZB-Richtkurs in Euro (Finanzen V1 rechnet nur in Euro), auf ganze Euro gerundet, im Abreisemonat geplant. Titel in
  Finanzen „Japan · ≈ aus JPY (Richtkurs)“, Vorschau mit Kursdatum und dem Satz „der tatsächliche Kurs deiner Bank kann
  abweichen“. Ohne Kurs: Hinweis statt Planwert. Backend `connections/auto_links.py` (`trip_budget_in_finance_currency`),
  Frontend `shared/features/connections/auto-link-rules.ts` (`tripBudgetInEur`, Vorschau mit `FxService`), Demo mit den
  festen Demo-Kursen.
- Tests: `connections/tests/test_auto_links.py` (JPY → Euro, ohne Kurs), `auto-link-rules.spec.ts`.

## Reisen V2 Stufe 6: Übersicht, Sparfortschritt, Abwesenheit im Haushalt (02.12.2026, Migration `connections/0008_trip_absence_auto_link`)

- **Übersicht unter `/reisen`** (`features/travel/home/travel-home`, Regeln in `shared/overview-logic.ts`): die laufende
  Reise (früheste Rückkehr zuerst), sonst die nächste als Bordkarte; abgesagte und abgeschlossene nie. Darunter
  „Braucht deine Aufmerksamkeit“ (höchstens 5, sortiert nach Stichtag, Rot vor Gelb): Dokumente, die abgelaufen sind,
  vor Ende einer kommenden Reise oder in 30 Tagen ablaufen; Fristen für kostenloses Stornieren (Unterkunft der Reise
  und Buchungen der Fokus-Reise) in 14 Tagen; Online-Check-in, der in 2 Tagen öffnet oder offen ist. Dann Vorbereitung
  der Fokus-Reise (Packliste, Aufgaben, Buchungen, Ablauf – nur Eingetragenes), „Budget & Sparen“ (Reisebudget in
  Reisewährung und Sparfortschritt getrennt), die nächsten zwei Flüge, offene Listen weiterer Reisen, gemerkte Ideen
  ohne Reise und ein Schnellzugriff (Reise erstellen, Flug erfassen, Dokument ablegen, Idee merken). Ohne Reise: Hinweis
  mit „Reise erstellen“ und „Entdecken“; ganz ohne Reisen bleibt der leere Zustand bzw. der Startleitfaden. Die Seite
  ändert nichts – jede Zeile führt an die Stelle, an der man es erledigt.
- **Meine Reisen zieht nach `/reisen/meine-reisen`** (dieselbe Komponente, Route-Daten `view: 'list'`). Alle bisherigen
  Links bleiben gültig: `?trip=`, `?tab=`, `?idee=` und `?neu=reise` funktionieren unter beiden Adressen; „Meine Reisen“
  in der Reise führt in die Liste. Untermenü: Übersicht · Meine Reisen · Entdecken · Flüge & Bordkarten · Dokumente &
  Checklisten (GitHub-Pages-Demo leitet `/reisen/meine-reisen` auf die Demo um).
- **Sparfortschritt**: aus den mit der Reise verknüpften EIGENEN Sparzielen (bestehender Endpunkt
  `GET /api/v1/connections/reisen/<id>/sparziel/`, jetzt `ConnectionsApi.tripSavings`); Mitreisende sehen nie fremde
  Sparziele. Ohne Verknüpfung der Hinweis, wo man eines verbindet. Kein neues Datenfeld.
- **Abwesenheit im Haushalt** (neue Verbindung `TRIP_ABSENCE`, `docs/DECISIONS.md` D34): im Reise-Dialog unter „Mit
  anderen Bereichen verbinden“ „Im Haushalt zeigen, dass ich unterwegs bin“ – aus, bis man es einschaltet, je Person und
  Reise (auch als Mitreisende:r). Haushalt › Heute zeigt dann „Unterwegs“ mit **nur Name und Zeitraum** (kein Titel,
  Ziel, Mitreisende), für Reisen, die gerade laufen oder in 30 Tagen beginnen. Bei jedem Lesen geprüft: Mitgliedschaft im
  selben (aktiven) Haushalt, Zugriff auf die Reise, nicht abgesagt; wer den Haushalt verlässt oder aus der Reise
  entfernt wird, verschwindet sofort. Pausieren/Aufheben wie jede Verbindung; die Reise zu löschen entfernt sie.
  Endpunkt `GET /api/v1/connections/auto/household-absences/`; ohne Haushalt erklärt die Vorschau, warum nichts erscheint.
- Tests: `connections/tests/test_trip_absence.py` (5), Matrix-Test um `TRIP_ABSENCE` erweitert,
  `shared/overview-logic.spec.ts`, `auto-link-rules.spec.ts`, `travel.spec.ts` (Übersicht), `e2e/reisen.spec.ts`
  (Übersicht, Abwesenheit im Haushalt).

## Reisen V2 Stufe 7: Offline-Kopie und Feinschliff (03.12.2026, keine Migration)

- **Reise offline** (Spezifikation § 7): in der Reise-Übersicht die Karte „Offline auf diesem Gerät“ – nur mit Konto
  (in der Demo ausgeblendet, `ReisenApi.cachesOffline`), nur für kommende und laufende Reisen, nur auf Wunsch je Gerät.
  „Offline verfügbar machen“ speichert Reise, Ablauf und Buchungen (inkl. Flüge und Unterkunft) und legt die eigenen
  Bordkarten wie bisher ab; die Karte zeigt danach „Offline-Stand von heute, 08:12“. Jedes Öffnen der Reise mit Netz
  frischt die Kopie aus den ohnehin geladenen Daten auf (kein Zusatzabruf). Abgesagte Buchungen und die Buchungsnummer
  liegen nie auf dem Gerät (nur die gekürzte Fassung, die die API ohnehin liefert).
- **Dokumente offline**: in jeder Dokumentliste (Reiter Dokumente, Seite „Dokumente & Checklisten“) bei Dokumenten mit
  Datei ein Umschalter „Offline“ (`aria-pressed`). Ausweis und Visum erst nach dem Hinweis, dass die Kopie
  **unverschlüsselt** im Speicher dieses Browsers liegt („Trotzdem offline speichern“). Höchstens 50 MB je Gerät; ist
  der Platz voll, sagt Lumiknot das, statt still zu scheitern.
- **Speicher**: IndexedDB `lumiknot-reisen-offline` mit den Ablagen `trips` und `docs`
  (`shared/trip-offline.ts`, Regeln in `shared/trip-offline-logic.ts`, Zustand in `shared/trip-offline-sync.ts`). Kein
  HTTP-Cache der API. Gelöscht wird beim Abmelden (`clearOfflineData`, ganze Datenbank), ab dem zweiten Tag nach
  Reiseende, bei Absage (beim nächsten Lesen, auch ohne Netz) und auf Wunsch („Offline-Kopie entfernen“). Dokumente ohne
  Reise bleiben bis zum Abmelden oder Ausschalten. Bordkarten bleiben im bisherigen Gerätespeicher (Schritt 1).
- **Seite `/offline`** (ohne Netz, ohne Sitzung): zusätzlich je Reise eine Karte mit Zeitraum, Stand, Unterkunft mit
  Adresse zum Kopieren und dem Ablauf Tag für Tag (bei mehreren Reisen eingeklappt), dazu „Deine Dokumente“ zum Öffnen
  der gespeicherten Dateien. Seitenhintergrund folgt jetzt dem Thema (vorher fester heller Wert, dunkel kontrastschwach).
- **Feinschliff Handy/iPad und A11y-Gesamtprüfung**: alle 13 Reise-Ansichten (Übersicht, Meine Reisen, alle Reiter,
  Flüge, Dokumente, Entdecken) mit axe WCAG 2.2 AA hell und dunkel bei 390 und 1440 px ohne Befund, 320/360/430 px und
  Tablet ohne Querscrollen, alle Bedienelemente ≥ 44 px. Behoben: Bordkarten-Zeile und lange Dokumentnamen
  („Auslandskrankenversicherung“) brachen bei 320/360 px nicht um. Bewegung: alle Reise-Animationen folgen der globalen
  Regel für reduzierte Bewegung (`styles.css`), neue Bausteine haben keine eigene Animation.
- Tests: `shared/trip-offline-logic.spec.ts` (7), `e2e/reisen-offline.spec.ts` (6, mit nachgestellter API),
  `e2e/reisen-a11y.spec.ts` (5), `e2e-fullstack/reise-offline.spec.ts` (echtes Backend: keine Buchungsnummer auf dem
  Gerät, Löschen beim Abmelden).


## Reisen V2 Erweiterungen E5, E8, E9, E11 (03.12.2026, D36, Migrationen `reisen/0020_trip_draft`, `reisen/0021_idea_household_sharing`, `connections/0009_trip_expense_booking`, `core/0024_web_push`)

- **Entwürfe ohne Datum (E5):** unter „Meine Reisen“ › „Entwürfe ohne Termin“ (`list/trip-drafts.*`), aus Entdecken mit
  „Als Entwurf merken“. Backend `reisen/draft_views.py` (`reisen/drafts/`, `…/plan/`). `Trip.objects` blendet Entwürfe
  aus, `Trip.with_drafts` sieht sie; Datenbank-Regel `trip_dates_unless_draft`. „Zeitraum festlegen“ = gleiche ID,
  gemerkte Ideen bleiben verbunden.
- **Ideen im Haushalt teilen (E9):** Schalter „Im Haushalt teilen“ und „Foto mitzeigen“ im Ideen-Dialog; Filter „Von
  mir / Aus dem Haushalt“; fremde Ideen nur lesen mit „Zu meinen Ideen“ (`ideas/<id>/copy/`). Reise und Entwurf der
  anderen bleiben verborgen. Die Übersicht „Gemerkte Ideen“ zeigt nur eigene.
- **Reiseausgabe in Finanzen übernehmen (E11):** Karte „In deine Finanzen“ unter Budget (`budget/trip-expense-finance.*`),
  Backend `connections/trip_finance.py` (`connections/reisen/<id>/finanzen/`, `connections/reisen/ausgaben/<id>/finanzen/`).
  Nur wer bezahlt hat; Vorschläge vorhandener Buchungen; nie doppelt; Rückgängig.
- **Push-Mitteilungen (E8):** Profil › Push-Mitteilungen (`features/profile/push-settings.*`), Backend `core/webpush.py`,
  `core/push_views.py` (`push/…`), `reisen/push_reminders.py`, Befehl `send_push_notifications` (Timer `4inone-push`,
  alle 5 Minuten), `generate_vapid_keys` (einmalig). Braucht Produktionsbuild mit Service Worker und `VAPID_*`.

## Datenmodell und API-Verträge (04.12.2026, D38, Migration `reisen/0022_data_model_hardening`)

- Verbindlich beschrieben in `docs/travel/TRAVEL_DATA_MODEL.md`, `docs/travel/TRAVEL_API_REFERENCE.md` und
  `docs/travel/TRAVEL_MIGRATION_LOG.md`.
- Neu für Nutzer: Beim Anlegen einer Buchung warnt Reisen, wenn es am selben Tag schon eine gleiche Buchung gibt
  (gleiche Flugnummer, sonst gleicher Titel oder Anbieter). „Daten prüfen“ führt zurück, „Trotzdem speichern“ legt an.
- Neu für die API: `updated_at`, optionale Pagination, Sortierung und Filter mit klaren Fehlern, Idempotenz beim
  Anlegen von Reisen. Bestehende Aufrufe antworten unverändert.

## Lebenszyklus (04.12.2026, D39, keine Migration)

- Verbindlich: `docs/travel/TRAVEL_LIFECYCLE_SYSTEM.md`, `docs/travel/TRAVEL_STATUS_TRANSITIONS.md`.
- Für Nutzer: Unterwegs zeigt die Übersicht „Heute unterwegs“ (Programm, Buchungen, Unterkunft) und die Bordkarten
  oben, dazu „Reise beenden“. Danach steht ein Rückblick mit tatsächlichen Ausgaben und der Notiz da. Abgesagte
  Reisen lassen sich wieder aufnehmen, solange sie nicht vorbei sind. Der Status-Dialog bietet nur Mögliches an.
- Erinnerungen und „Heute“ melden nichts mehr zu abgeschlossenen oder abgesagten Reisen.
