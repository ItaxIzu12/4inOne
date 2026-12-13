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
