# Lumiknot Home – Aufträge und Entscheidungen

> Abgelegt am 11.12.2026. Lumiknot Home ist der Marketingname des Bereichs **Haushalt** (`docs/BRAND_CONFIGURATION.md`);
> in der App heißt er weiter „Haushalt“, technisch `haushalt` / `features/household`. Die Aufträge ersetzen keine
> bestehende Regel: `AGENTS.md`, `docs/ARCHITECTURE.md`, `docs/BRAND_GOVERNANCE.md` bleiben verbindlich. Jede Phase
> wird einzeln beauftragt.

## Phasen

| Phase | Auftrag | Ergebnis |
| --- | --- | --- |
| 01 | Bestandsaufnahme (es gab keinen eigenen Prompt 01; auf Wunsch vom 11.12.2026 nachgeholt) | [01-existing-system-audit.md](01-existing-system-audit.md) |
| 02 | „Lumiknot Home – Household Domain Architecture“ | [HOME_DOMAIN_ARCHITECTURE.md](HOME_DOMAIN_ARCHITECTURE.md), [HOME_DATA_MODEL.md](HOME_DATA_MODEL.md), [HOME_API_CONTRACT.md](HOME_API_CONTRACT.md) |
| 03 | „Lumiknot Home – Design System & Navigation Foundation“ | [HOME_DESIGN_SYSTEM.md](HOME_DESIGN_SYSTEM.md), [HOME_NAVIGATION_STRUCTURE.md](HOME_NAVIGATION_STRUCTURE.md), [HOME_COMPONENT_INVENTORY.md](HOME_COMPONENT_INVENTORY.md) |
| 04 | „Lumiknot Home – Household Tasks & Routine Management“ | [HOME_TASKS_AND_ROUTINES.md](HOME_TASKS_AND_ROUTINES.md) (Stand, Testmatrix), [HOME_RECURRENCE_RULES.md](HOME_RECURRENCE_RULES.md), [HOME_REMINDER_BEHAVIOR.md](HOME_REMINDER_BEHAVIOR.md) |
| 05 | „Lumiknot Home – Shopping List & Shopping Experience“ | [HOME_SHOPPING_LISTS.md](HOME_SHOPPING_LISTS.md) (Stand, Testmatrix), [HOME_SHOPPING_WORKFLOW.md](HOME_SHOPPING_WORKFLOW.md), [HOME_SHOPPING_OFFLINE_BEHAVIOR.md](HOME_SHOPPING_OFFLINE_BEHAVIOR.md) |
| 06 | „Lumiknot Home – Pantry & Stock Management“ | [HOME_PANTRY_MANAGEMENT.md](HOME_PANTRY_MANAGEMENT.md) (Stand, Testmatrix), [HOME_STOCK_MOVEMENT_RULES.md](HOME_STOCK_MOVEMENT_RULES.md), [HOME_EXPIRATION_RULES.md](HOME_EXPIRATION_RULES.md), [HOME_UNIT_HANDLING.md](HOME_UNIT_HANDLING.md) |
| 07 | „Lumiknot Home – Asset, Warranty & Maintenance Management“ | [HOME_INVENTORY_MANAGEMENT.md](HOME_INVENTORY_MANAGEMENT.md) (Stand, Testmatrix), [HOME_WARRANTY_MANAGEMENT.md](HOME_WARRANTY_MANAGEMENT.md), [HOME_MAINTENANCE_MANAGEMENT.md](HOME_MAINTENANCE_MANAGEMENT.md), [HOME_DOCUMENT_SECURITY.md](HOME_DOCUMENT_SECURITY.md) |
| 08 | „Lumiknot Home – Connection Engine Integration“ | [HOME_CONNECTION_ENGINE.md](HOME_CONNECTION_ENGINE.md) (Stand, Blocker), [HOME_CONNECTION_EVENT_CATALOG.md](HOME_CONNECTION_EVENT_CATALOG.md), [HOME_CONNECTION_LIFECYCLE.md](HOME_CONNECTION_LIFECYCLE.md), [HOME_INTEGRATION_TESTS.md](HOME_INTEGRATION_TESTS.md) (Testmatrix) |
| 09 | „Lumiknot Home – Action-Oriented Household Dashboard“ | [HOME_DASHBOARD.md](HOME_DASHBOARD.md) (Stand, Testmatrix), [HOME_DASHBOARD_DATA_SOURCES.md](HOME_DASHBOARD_DATA_SOURCES.md) |
| 10 | „Lumiknot Home – Responsive Design & Accessibility Audit“ | [HOME_RESPONSIVE_AUDIT.md](HOME_RESPONSIVE_AUDIT.md) (Größen, Testmatrix), [HOME_ACCESSIBILITY_AUDIT.md](HOME_ACCESSIBILITY_AUDIT.md), [HOME_USABILITY_REPORT.md](HOME_USABILITY_REPORT.md) |
| 11 | „Lumiknot Home – Final Edition, Quality Assurance & Production Readiness“ | [HOME_FINAL_AUDIT.md](HOME_FINAL_AUDIT.md) (Abnahme), [HOME_TEST_REPORT.md](HOME_TEST_REPORT.md), [HOME_TEST_MATRIX.md](HOME_TEST_MATRIX.md), [HOME_SECURITY_REPORT.md](HOME_SECURITY_REPORT.md), [HOME_PRODUCTION_READINESS.md](HOME_PRODUCTION_READINESS.md), [HOME_IMPLEMENTATION_STATUS.md](HOME_IMPLEMENTATION_STATUS.md), [HOME_KNOWN_LIMITATIONS.md](HOME_KNOWN_LIMITATIONS.md), [HOME_USER_GUIDE.md](HOME_USER_GUIDE.md), [HOME_FUTURE_ROADMAP.md](HOME_FUTURE_ROADMAP.md), [HOME_CHANGELOG.md](HOME_CHANGELOG.md) |

Haushalt V1 ist eingefroren (`docs/HAUSHALT_V1.md`); Phase 02 ist der Beginn von **Haushalt V2**.

## Auftrag Phase 02 (Kurzfassung)

Konsistente, erweiterbare Household Domain im bestehenden modularen Monolithen: persönlicher Haushaltskontext,
haushaltsbezogene Einstellungen, Räume, Lagerorte, Kategorien, benutzerdefinierte Einheiten, Zuordnung von Aufgaben,
Einkauf, Vorräten und Inventar, Archivierung, Zeitstempel, Datenisolation. Nachvollziehbares Verhalten beim
Archivieren, Umbenennen und Löschen referenzierter Stammdaten. Backend mit Modellen, Services, Constraints, Indizes,
sicheren Migrationen, REST-API, Validierung, Objektrechten, Transaktionen und Dezimaltypen; Frontend mit Typen,
API-Service, wiederverwendbaren Auswahlkomponenten, Stammdatenverwaltung und Lade-/Fehler-/Leerzuständen. Keine
Microservices, kein Event-Streaming, keine neuen Abhängigkeiten, kompatibel zum Shared Personal AI Integration
Standard. Tests und Dokumentation wie im Auftrag.

## Entscheidungen des Nutzers (11.12.2026)

1. **Audit zuerst**, dann Phase 02 als Haushalt V2.
2. **Räume additiv:** neue Raumtabelle je Haushalt, mit den bisherigen neun Räumen vorbelegt; Aufgaben und Geräte
   verweisen darauf, bestehende Werte werden übernommen. Die alte Textspalte `room` bleibt, bis ihr Entfernen
   freigegeben wird.
3. **Vorräte und Inventar nur vorbereiten:** Stammdaten (Räume, Lagerorte, Kategorien, Einheiten) bauen und mit
   Aufgaben, Geräten und Verträgen verbinden. Vorräte und Inventar sind eine eigene spätere Phase.
4. **Eigentum beim Haushalt:** Stammdaten gehören dem Haushalt (wie Aufgaben und Einkaufslisten). Erwachsene
   Mitglieder bearbeiten, Kind-Konten lesen nur. Das bestehende Teilen per Einladung bleibt unverändert.

## Stand Phase 02 (11.12.2026)

Umgesetzt in Backend und Frontend; Umsetzungsstand, Testmatrix und offene Risiken stehen in
[HOME_DOMAIN_ARCHITECTURE.md](HOME_DOMAIN_ARCHITECTURE.md) § 7–9. Nicht umgesetzt (bewusst): Vorräte, Inventar,
Entfernen der Textspalten `room`/`category`.

## Auftrag Phase 03 (Kurzfassung)

Funktionale Design-Grundlage für Haushalt im globalen Lumiknot-Designsystem, Identität „Modern Interior Premium“
(Wärme, Ordnung, Ruhe). Vorgegebene Palette als semantische Tokens, Dunkelmodus ohne erzwungene helle Fläche. Genau
fünf Unterseiten (Übersicht, Aufgaben & Routinen, Einkaufslisten, Vorräte, Inventar) mit globaler Seitenleiste und
mobiler Navigation, Routen und tiefe Links bleiben. Globale Bausteine nutzen oder erweitern; keine KI-Dekoration,
Verläufe, Gamification, dekorativen Statistiken, funktionslosen Aktionen. Referenzen prüfen, nur Interaktionsprinzipien
übernehmen. Tests für Navigation, Routing, Dialoge, Fokus, Tastatur, Themes. Die finale Premium-Gestaltung ist eine
spätere Phase.

## Entscheidungen des Nutzers zu Phase 03 (11.12.2026)

1. **Palette als Home-Farbwelt übernehmen:** neue Haushalt-Primitive und -Semantik (Primary `#A85212`, Peach
   `#FFF0E3`, Walnut, Canvas, Text, Border), Dunkelwerte aus den globalen Nachtflächen, Kontraste geprüft, nur im
   Haushalt; Eintrag in `docs/BRAND_IDENTITY.md` § 12.
2. **Geräte → Inventar, Verträge → Übersicht:** Inventar beginnt mit den bestehenden Geräten; Verträge bleiben im
   Haushalt nutzbar, erreichbar über die Übersicht; alte `?tab=zuhause`-Links leiten weiter.
3. **Vorräte sichtbar, als „in Vorbereitung“ markiert:** ohne Aktionen und ohne Beispielinhalt.

## Stand Phase 03 (11.12.2026)

| Teil | Stand |
|---|---|
| Home-Farbwelt (Primitive, Semantik hell/dunkel, Bereichsflächen, Kontrastprüfung) | ✅ `tokens.css`, `styles.css`, `theme-dark.css`, `check-brand.mjs` |
| Fünf Unterseiten, Verträge unter Übersicht, Weiterleitungen alter Links | ✅ `household.ts`/`.html` |
| Vorräte „In Vorbereitung“ | ✅ `supplies/supplies-tab.ts` |
| Eigene Links auf neue Adressen (Start, Suche, Verbindungen, Finanzen) | ✅ inkl. `backend/connections/search.py` |
| Laden/Fehler/Leer über `app-state-block`, Suche über `app-search-field` | ✅ |
| Premium-Gestaltung (Walnut-Kopfkarte, Karten je Unterseite) | ⏳ spätere Phase |
| Vorräte, Inventar über Geräte hinaus | ⏳ eigene Phasen |

### Testmatrix Phase 03

| Prüfung | Test |
|---|---|
| fünf Reiter, Start auf Übersicht, keine Kopfaktion | `household.spec.ts`, `haushalt-reiter.spec.ts` |
| alte Links (heute, zuhause ± bereich, ordner, einkauf, routinen) → neue Unterseite und Adresse | `household.spec.ts`, `haushalt-reiter.spec.ts` |
| Übersicht › Verträge: Karte, Zurück, Kopfaktion, kein Umschalter | `haushalt-reiter.spec.ts` |
| Vorräte ohne Aktion | `household.spec.ts`, `haushalt-reiter.spec.ts` |
| Tastatur: Pfeile/Pos1 wechseln Reiter, Fokus folgt, Adresse und Neuladen | `haushalt-reiter.spec.ts` |
| Dialoge (Vertrag, Aufgabe) und Seiten im Dunkelmodus ohne WCAG-Verstoß | `dark-mode-a11y.spec.ts` |
| axe hell, 360–1440 px, alle Unterseiten inkl. Verträge, kein Querscrollen | `haushalt-reiter.spec.ts` |
| Kontraste der Palette | `npm run check:brand` |
| Links aus Suche/Verbindungen | `connections` (Backend), `connections-v2`, `connections-demo`, `finance-contracts` |

## Auftrag Phase 04 (Kurzfassung)

Einmalige und wiederkehrende Haushaltsaufgaben vollständig verwalten: anlegen, bearbeiten, archivieren, löschen;
Raum, Kategorie, Priorität, Fälligkeit, Erinnerung; erledigen und rückgängig; verschieben, überspringen, pausieren;
Verlauf; eigene Routinen. Zwei Wiederholungsmodelle (nach Kalender, nach Erledigung) mit definiertem Verhalten bei
Monatsende, Schaltjahr, Zeitzone, Sommerzeit, verpassten Terminen und Mehrfach-Erledigung. Erinnerungen über die
vorhandene Push-Architektur. Ansichten Heute, Anstehend, Überfällig, Routinen, Erledigt mit Suche, Filtern und
Sortierung. Tests für alle Regeln, Dokumente HOME_TASKS_AND_ROUTINES / HOME_RECURRENCE_RULES / HOME_REMINDER_BEHAVIOR.

## Entscheidungen des Nutzers zu Phase 04 (12.12.2026)

| Frage | Entscheidung |
|---|---|
| Wer bekommt die Erinnerung? | Die zuständige Person (folgt der Rotation); ohne Zuständige, wer die Erinnerung gesetzt hat |
| Push-Schalter | Neues Thema „Haushalt“ in Profil › Mitteilungen, getrennt von Planner › „Aufgaben“ |

Annahmen ohne Rückfrage (in HOME_RECURRENCE_RULES.md begründet): bestehendes Aufgabenmodell erweitert statt
ersetzt (eine Zeile je Aufgabe, keine Vorkommen-Datensätze); bestehende Routinen gelten als „Nach Kalender“ (ihr
bisheriges Verhalten); „Anstehend“ ersetzt „Alle“ als Standardansicht; Kind-Konten dürfen weiter abhaken und
überspringen; Startkategorien Reinigung, Wäsche, Haushaltsorganisation.

## Stand Phase 04 (12.12.2026)

Siehe [HOME_TASKS_AND_ROUTINES.md](HOME_TASKS_AND_ROUTINES.md) § 5 (Umsetzungsstand) und § 6 (Testmatrix).

## Auftrag Phase 05 (Kurzfassung)

Vollständiges Einkaufssystem mit mobiler Bedienung und nachvollziehbarer Historie: mehrere Listen (anlegen,
bearbeiten, duplizieren, archivieren); Einträge mit Name, Menge, Einheit, Notiz, Bereich; abhaken/zurücknehmen;
Vorlagen, häufig und zuletzt gekaufte Artikel, Vorschläge aus der eigenen Historie ohne KI; Einkaufsmodus am Handy
(große Haken, eine Hand, offene zuerst, Fortschritt, schnelles Rückgängig); ausdrücklicher Abschluss (tatsächlich
Gekauftes, Mengen korrigieren, Rest bleibt, Datum, Geschäft, optional Betrag, Historie). Abhaken erzeugt weder Vorrat
noch Buchung; Referenzen für Prompt 08 vorbereiten, keine nicht funktionierenden Übernahme-Knöpfe. Offline ohne
Datenverlust, ohne Doppel, ohne Vermischung von Personen. Transaktionssicherer, wiederholungsfester Abschluss.

## Entscheidungen des Nutzers zu Phase 05 (12.12.2026)

| Frage | Entscheidung |
|---|---|
| Betrag beim Abschluss | Buchen bleibt: mit Betrag wie bisher eine private Ausgabe der Person, die abschließt; Abhaken bucht nie |
| Offline | Auch hinzufügen und bearbeiten: Hinzufügen, Ändern, Entfernen werden je Person mit eindeutiger ID gemerkt; Abschließen bleibt online mit klarem Hinweis |

Annahmen ohne Rückfrage (begründet in den drei Dokumenten): bestehende Einkaufstabellen erweitert statt ersetzt;
Menge als Zahl + Einheit mit lesbarem Text daneben (alte Freitext-Mengen bleiben gültig); Vorschläge nur aus Einkäufen
des eigenen Haushalts (Median-Abstand, ab drei Kauftagen „wieder fällig“); Historie zeigt den Betrag allen im Haushalt,
die Buchung nur der einkaufenden Person; offline gilt „zuletzt Gesetztes gewinnt“; Duplizieren kopiert nur offene
Einträge.

## Stand Phase 05 (12.12.2026)

Siehe [HOME_SHOPPING_LISTS.md](HOME_SHOPPING_LISTS.md) § 6 (Umsetzungsstand) und § 7 (Testmatrix).

## Auftrag Phase 06 (Kurzfassung)

Vollständige Verwaltung von Lebensmitteln und Haushaltsverbrauchsprodukten: Produktstammdaten getrennt vom Bestand
(Name, Kategorie, Standardeinheit, Beschreibung, Mindestbestand, bevorzugter Lagerort, Archiv); Lagerorte
Kühlschrank, Gefrierfach, Vorratsschrank, Badezimmer und eigene; mehrere Chargen je Produkt mit Menge, Lagerort und
Ablaufdatum, Gesamtmenge daraus; Umrechnung nur innerhalb einer Größe; Bewegungen Zugang, Verbrauch, Entsorgung,
Bestandskorrektur, Umlagerung mit Zeit, Menge, Art und Ursprung; nie negativ, kein stiller Verlust bei gleichzeitigen
Änderungen, abgeschlossene Bewegungen nachvollziehbar; MHD, Verbrauchsdatum, unbekannt; Hinweise bald ablaufend,
abgelaufen, niedrig, leer ohne Sicherheitsgarantie; Vorschlag früheste Haltbarkeit, nachvollziehbare Handauswahl.
Frontend mit Übersicht, Suche, Filtern, Chargendetails, Schnellverbrauch, Hinzufügen, Korrigieren, Umlagern, Warnungen,
Historie; Einkaufsintegration vorbereiten; Tests inklusive Gleichzeitigkeit, doppelter Anfragen und Isolation.

## Entscheidungen des Nutzers zu Phase 06 (12.12.2026)

| Frage | Entscheidung |
|---|---|
| Hinweise | Nur in der App: keine Push-Mitteilung, kein täglicher Job |
| Kind-Konten | Verbrauchen und Zugang erfassen, eigene davon zurücknehmen; Produkte, Korrektur, Entsorgung, Umlagerung nur Erwachsene |

Annahmen ohne Rückfrage (begründet in den vier Dokumenten): Mengen in Basiseinheiten (Stück, g, ml) mit sechs
Nachkommastellen; Gesamtmenge nie gespeichert, sondern Summe der Chargen; Rücknahme als Gegenvorgang statt Löschen;
Korrektur nur auf dem gelesenen Stand (409 sonst); Warnfenster 3 Tage als Haushaltseinstellung; gleiche Chargen
(Ort, Haltbarkeit, ohne Notiz) werden beim Zugang zusammengeführt; Startwerte einmal je Haushalt, gelöschte kommen
nicht wieder; „Auf die Einkaufsliste“ als einziger Einkaufsweg, die Übernahme gekaufter Artikel kommt mit Prompt 08.

## Stand Phase 06 (12.12.2026)

Siehe [HOME_PANTRY_MANAGEMENT.md](HOME_PANTRY_MANAGEMENT.md) § 7 (Umsetzungsstand und Testmatrix).

## Auftrag Phase 07 (Kurzfassung)

Vollständige Verwaltung langlebiger Haushaltsgegenstände: Gegenstände anlegen, bearbeiten, archivieren mit Name,
Kategorie, Raum, Hersteller, Modell, optionaler Seriennummer, Kaufdatum, Kaufpreis und Währung, Händler, Zustand,
Notiz und Produktbild; Arten Möbel, Haushaltsgeräte, Elektronik, eigene. Herstellergarantie, gesetzliche
Gewährleistung und eigene Fristen getrennt mit Bedingungen und Dokumenten, bald endende anzeigen, keine pauschalen
Rechtsaussagen und keine fest eingebauten gesetzlichen Fristen. Dokumente (Rechnung, Kaufbeleg, Anleitung,
Garantieunterlage, Wartungsnachweis, Produktbild) mit Typ- und Größenprüfung, sicheren Namen, Zugriff je Objekt,
geschütztem Laden, sicherer Ablage, Aufräumen verwaister Dateien, keinem direkten URL-Zugriff, Backup/Restore.
Wartung je Gegenstand einmalig oder wiederkehrend mit letzter und nächster Fälligkeit, Erinnerung, Historie, Kosten,
Notizen und Dokumenten auf Basis der Wiederholungslogik aus Phase 04; Planner und Finanzen vorbereiten. Frontend mit
Übersicht, Suche/Filter, Detail, Dokumenten, Garantie, Wartungshistorie, anstehenden Wartungen und Archiv ohne neue
Hauptnavigation; Tests und vier Dokumente.

## Entscheidungen des Nutzers zu Phase 07 (13.12.2026)

| Frage | Entscheidung |
|---|---|
| Wartung | Eigene Wartungspläne am Gegenstand (mehrere je Gegenstand, je mit Historie, Kosten, Notiz, Nachweis; einmalig, nach Kalender, nach Erledigung); anstehende Wartungen im Inventar und in der Übersicht, nicht in der Aufgabenliste |
| Erinnerung | Push für Wartungen über den Schalter „Haushalt“, mit Vorlauf, genau einmal je Termin, an Erwachsene; Garantie-Enden nur in der App |

Annahmen ohne Rückfrage (begründet in den vier Dokumenten): Gegenstand bleibt ein `FolderEntry` der Art `geraet`
(Verknüpfungen, Export, „Heute“ bleiben gültig), alte Gerätefelder als Spiegel; Kaufpreis und Wartungskosten privat
für die erfassende Person wie alle Beträge im Ordner; Kind-Konten sehen das Inventar nicht (wie bisher Geräte);
Hinweisfenster 60 Tage für Garantien und 14 Tage für Wartungen (Liste) bzw. 30 Tage („Im Blick behalten“);
Obergrenzen 20 Fristen, 20 Pläne, 30 Dokumente je Gegenstand; Löschen eines Plans nur ohne Historie; Dokumente kommen
im Detail statt im Anlegeformular dazu; keine Buchung in Finanzen und keine Planner-Aufgabe (folgt mit Connections).

## Stand Phase 07 (13.12.2026)

Siehe [HOME_INVENTORY_MANAGEMENT.md](HOME_INVENTORY_MANAGEMENT.md) § 7 (Umsetzungsstand und Testmatrix).

## Auftrag Phase 08 (Kurzfassung)

Haushaltsfunktionen in die bestehende Connection Engine einbinden, ohne konkurrierende Architektur: Einkauf → Finanzen
(freiwillig buchen, nie doppelt), Einkauf → Vorräte (freiwillig je Artikel, nie doppelt), niedriger Vorrat →
Einkaufsliste (Vorschläge, optionale Automatik, keine doppelten offenen Einträge, keine Mengenerhöhung), Anschaffung →
Finanzen (neu oder verknüpfen, keine Doppelbuchung mit dem Einkauf), Wartung → Planner (verknüpfte Termine, Verschieben,
Erledigen, Archivieren nachvollziehbar), Reise → Haushaltsvorbereitung (einfache Vorlagen, keine KI, keine Duplikate).
Interne Bestandsänderungen über den Domänendienst ohne Ereignis-Infrastruktur. Idempotenz, eindeutige Herkunft,
atomare Transaktionen, Fehler/Wiederholung, Trennung je Person, Zyklenschutz, Verlauf, Freiwilligkeit, kein stilles
Löschen fremder Daten. Oberfläche mit Status, verknüpftem Datensatz, Zeitpunkt, Fehlern, Wiederholen/Trennen; Erfolg
erst nach Bestätigung des Backends. Echte bereichsübergreifende Integrationstests und vier Dokumente; Blocker
dokumentieren statt vortäuschen.

## Entscheidungen des Nutzers zu Phase 08 (13.12.2026)

| Frage | Entscheidung |
|---|---|
| Niedriger Vorrat | Vorschläge immer; Automatik als Schalter, **standardmäßig aus**, eine gewählte Liste |
| Wartung → Planner | **echte Termine** im eigenen Planner (kein abgeleiteter Eintrag), mit Nachziehen und Abweichungsstatus |
| Reisevorbereitung | **feste Vorlagen** (Müll, Verderbliches, Wäsche, Pflanzen, Fenster) |

Annahmen ohne Rückfrage (begründet in [HOME_CONNECTION_ENGINE.md](HOME_CONNECTION_ENGINE.md) und
[HOME_CONNECTION_LIFECYCLE.md](HOME_CONNECTION_LIFECYCLE.md)): Buchungen und Termine gehören der handelnden Person
(ADR-001); nur wer eingekauft hat, bucht den Einkauf; Kinder übernehmen in vorhandene Produkte, legen aber keine an,
schalten keine Automatik, buchen keine Anschaffung und legen keine Reisevorbereitung an; ein von Hand verschobener
Termin oder eine von Hand geänderte Aufgabe wird nicht mehr nachgezogen; nach einer Reiseabsage bleiben Aufgaben
stehen, bis man sie ausdrücklich entfernt; „Zurücknehmen“ legt nur hier angelegte, nicht geteilte Buchungen in den
Papierkorb. **Blocker:** keine Kontoauswahl – private Finanzen haben keine Konten.

## Stand Phase 08 (13.12.2026)

Siehe [HOME_CONNECTION_ENGINE.md](HOME_CONNECTION_ENGINE.md) § 7 (Blocker) und
[HOME_INTEGRATION_TESTS.md](HOME_INTEGRATION_TESTS.md) (Testmatrix, Ergebnisse).

## Auftrag Phase 09 (Kurzfassung)

Die Haushaltsübersicht wird zur handlungsorientierten Zentrale: heute fällige und überfällige Aufgaben mit
Tagesfortschritt und direktem Erledigen, anstehende Routinen, aktive Einkaufslisten mit Einstieg in den Einkaufsmodus,
knappe/leere/ablaufende Vorräte mit direkten Bestands- und Einkaufsaktionen, Wartungs- und Garantiefristen mit Zugang
zum Gegenstand, verknüpfte Reisevorbereitungen; Schnellaktionen über die vorhandenen Formulare. Nur echte Daten, keine
Zierdiagramme; leerer Haushalt mit Einstiegen. Backend-Aggregation ohne N+1, Haushalt, Zeitzone, Archiv und Rechte
beachtet; Frontend mit Laden, Fehler, Leer und Teilausfall, nie veraltete Daten als aktuell. Zwei Dokumente,
Umsetzungsstand und Testmatrix.

Annahmen ohne Rückfrage (begründet in [HOME_DASHBOARD.md](HOME_DASHBOARD.md)): Routinen der nächsten **14 Tage**,
Wartungen in **30 Tagen** (überfällige eingeschlossen), Garantien in **60 Tagen** (wie die Warnschwelle im Inventar);
Tagesfortschritt = erledigt heute / (erledigt heute + heute fällig + überfällig), ohne Aufgaben kein Balken; die Karte
zeigt 4 Listen, der Schnelldialog bietet alle; „Vorrat erfassen“ wechselt in den Tab Vorräte (dort das bestehende
Formular); „Auf die Liste“ ohne vorhandene Liste nimmt die Standardliste, die wie beim Artikel-Eintragen als
„Wocheneinkauf“ entsteht (kleine Erweiterung von `POST vorraete/einkaufsvorschlaege/`); neue Konten sehen statt des
Willkommensblocks die bestehende Startanleitung. Keine Migration.

## Stand Phase 09 (13.12.2026)

Siehe [HOME_DASHBOARD.md](HOME_DASHBOARD.md) § 7 (Umsetzungsstand) und § 8 (Testmatrix).

## Auftrag Phase 10 (Kurzfassung)

Alle Haushaltsfunktionen für Rechner, Tablet und Handy optimieren und für wenig technikerfahrene und ältere Menschen
verständlich machen: fünf Unterseiten mit Details, Dialogen, Formularen, Filtern, Suche, Dokumenten, Verbindungen,
Bestätigungen und Einkaufsmodus; Breiten 320–1920 px, Hoch-/Querformat, Zoom, Bildschirmtastatur. Barrierefreiheit
nach WCAG 2.2 AA (Kontrast, Schrift, Semantik, Namen, Tastatur, Fokus, Dialoge, Fehler, Status, Bewegung,
Zielgrößen, Status nicht nur über Farbe). Globales Designsystem und Home-Identität behalten, keine Parallelkomponenten.
Abläufe Ende-zu-Ende prüfen, automatische und manuelle Prüfungen, reproduzierbare Bildschirmfotos; drei Dokumente.

Annahmen ohne Rückfrage: Prüfung im Demo-Haushalt (gleiche Komponenten wie mit Konto); Ziel AA, nicht AAA (Flächen
24–44 px bleiben dokumentiert); Bildschirmtastatur und Zoom über niedrige Fenster und schmale Breiten angenähert;
Routinen bekommen „Auf morgen verschieben“/„Eine Woche später“ im Zeilenmenü über den vorhandenen Endpunkt
`verschieben/` (gleiche Regel wie in der Aufgabenliste). Keine Migration, kein Backend-Eingriff.

## Stand Phase 10 (14.12.2026)

Siehe [HOME_RESPONSIVE_AUDIT.md](HOME_RESPONSIVE_AUDIT.md) § 3–5, [HOME_ACCESSIBILITY_AUDIT.md](HOME_ACCESSIBILITY_AUDIT.md)
§ 2–5 und [HOME_USABILITY_REPORT.md](HOME_USABILITY_REPORT.md) § 1–4. Nur Chromium automatisiert; kein Screenreader-
und kein Gerätetest.

## Auftrag Phase 11 (Kurzfassung)

Kritische, unabhängige Abschlussprüfung der gesamten Haushaltssektion für einen stabilen, dokumentierten V1-Stand:
Funktionsaudit (funktionslose Knöpfe, fehlende API, Persistenz, Duplikate, Mock-Daten, stille Fehler, Regressionen),
verbindliche Use Cases A–H als reproduzierbare Tests, Backend-, Frontend-, Sicherheits- und Datenschutzprüfung,
Docker/Self-Hosting mit Backup und Wiederherstellung nur isoliert, alle Suites, Demo-Daten, zehn Abschlussdokumente,
Zukunftsliste ohne Umsetzung, Abnahme je Kernfunktion (PASS/FAIL/PARTIAL/BLOCKED/NOT TESTED) ohne pauschale Fertigmeldung.

Annahmen ohne Rückfrage: Die genannten Dokumente `HOME_MASTER_SPECIFICATION`, `…_ROADMAP`, `…_DEFINITION_OF_DONE`
gab es nicht – Maßstab sind die Phasenaufträge; Use Case F startet einen echten Serverprozess mit eigener SQLite-Datei
im Temp-Ordner neu; Backup/Restore in zwei Wegwerf-Containern mit dem lokal vorhandenen `postgres:16-alpine`, ohne
`age`; `css-what` als Minor-Sicherheitsupdate (nur Lockfile). Keine Fachlogik geändert, keine Migration.

## Stand Phase 11 (14.12.2026)

Siehe [HOME_FINAL_AUDIT.md](HOME_FINAL_AUDIT.md) § 4–6: Kernfunktionen 1–19 PASS, responsiv/Barrierefreiheit und
Backup PARTIAL, Betrieb auf dem Heimserver NOT TESTED; keine kritischen oder hohen offenen Risiken.
