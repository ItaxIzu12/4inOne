# Lumiknot Home – Umsetzungsstand V1

Stand 14.12.2026 nach Phase 11. Fachliche Details je Bereich in den verlinkten Dokumenten; Tests in
[HOME_TEST_MATRIX.md](HOME_TEST_MATRIX.md), Abnahme in [HOME_FINAL_AUDIT.md](HOME_FINAL_AUDIT.md).

> Die in Auftrag 11 genannten Dokumente `HOME_MASTER_SPECIFICATION.md`, `HOME_IMPLEMENTATION_ROADMAP.md` und
> `HOME_DEFINITION_OF_DONE.md` gab es nie. Maßstab sind die Phasenaufträge in [00-auftrag.md](00-auftrag.md) und die
> Definition of Done aus Auftrag 11 (siehe HOME_FINAL_AUDIT § 1).

| Unterseite / Bereich | Umgesetzt | Dokument | Stand |
| --- | --- | --- | --- |
| Übersicht | Tagesfortschritt, heute/überfällig mit Erledigen, Räume, Routinen 14 Tage, Einkaufslisten, Vorratswarnungen mit Aktionen, Wartung/Garantie, Reisevorbereitung, Unterwegs, Verträge, Schnellaktionen; Teilausfall je Karte | [HOME_DASHBOARD.md](HOME_DASHBOARD.md) | fertig |
| Aufgaben & Routinen | einmalig, Kalender-RRULE, erledigungsbasiert, Verlauf, Rückgängig, Überspringen, Verschieben (auch im Routinen-Menü), Pausieren, Archivieren, Zuständigkeit/Rotation, Erinnerungen | [HOME_TASKS_AND_ROUTINES.md](HOME_TASKS_AND_ROUTINES.md), [HOME_RECURRENCE_RULES.md](HOME_RECURRENCE_RULES.md), [HOME_REMINDER_BEHAVIOR.md](HOME_REMINDER_BEHAVIOR.md) | fertig |
| Einkauf | mehrere Listen, Mengen/Einheiten, Abteilungen, Vorlagen, Einkaufsmodus, Abschluss mit Laden/Betrag/Teilkauf, Historie, Vorschläge, Offline mit Warteschlange | [HOME_SHOPPING_LISTS.md](HOME_SHOPPING_LISTS.md), [HOME_SHOPPING_WORKFLOW.md](HOME_SHOPPING_WORKFLOW.md), [HOME_SHOPPING_OFFLINE_BEHAVIOR.md](HOME_SHOPPING_OFFLINE_BEHAVIOR.md) | fertig |
| Vorräte | Produkte, Chargen, Lagerorte, Einheiten-Umrechnung, FEFO, Umlagern, Korrektur, Entsorgen, Rücknahme, MHD/Verbrauchsdatum, Mindestbestand | [HOME_PANTRY_MANAGEMENT.md](HOME_PANTRY_MANAGEMENT.md), [HOME_STOCK_MOVEMENT_RULES.md](HOME_STOCK_MOVEMENT_RULES.md), [HOME_EXPIRATION_RULES.md](HOME_EXPIRATION_RULES.md), [HOME_UNIT_HANDLING.md](HOME_UNIT_HANDLING.md) | fertig |
| Inventar | Gegenstände mit Kaufdaten, Garantien/Fristen, Wartungspläne mit Nachweisen und Kosten, Dokumente (Foto/PDF), Verträge (aus Haushalt V1) | [HOME_INVENTORY_MANAGEMENT.md](HOME_INVENTORY_MANAGEMENT.md), [HOME_WARRANTY_MANAGEMENT.md](HOME_WARRANTY_MANAGEMENT.md), [HOME_MAINTENANCE_MANAGEMENT.md](HOME_MAINTENANCE_MANAGEMENT.md), [HOME_DOCUMENT_SECURITY.md](HOME_DOCUMENT_SECURITY.md) | fertig |
| Stammdaten & Einstellungen | Räume, Lagerorte, Kategorien, eigene Einheiten, Warnfrist; Löschschutz bei Verwendung | [HOME_DOMAIN_ARCHITECTURE.md](HOME_DOMAIN_ARCHITECTURE.md), [HOME_DATA_MODEL.md](HOME_DATA_MODEL.md) | fertig |
| Connection Engine | Einkauf → Finanzen, Einkauf → Vorräte, Vorrat → Einkaufsliste (Vorschlag/Automatik), Gerät → Finanzen, Wartung → Planner, Reise → Haushaltsaufgaben | [HOME_CONNECTION_ENGINE.md](HOME_CONNECTION_ENGINE.md), [HOME_CONNECTION_LIFECYCLE.md](HOME_CONNECTION_LIFECYCLE.md) | fertig |
| Responsiv & Barrierefreiheit | 320–1920 px, Touch-Ziele, Fokus, Dialoge, dunkel, WCAG 2.2 AA automatisiert | [HOME_RESPONSIVE_AUDIT.md](HOME_RESPONSIVE_AUDIT.md), [HOME_ACCESSIBILITY_AUDIT.md](HOME_ACCESSIBILITY_AUDIT.md) | fertig (ohne Gerät/Screenreader) |
| Demo | `/demo/haushalt` mit Beispielhaushalt (Sophie, Max, Lena, Jonas), nur im Browser | `docs/DEMO_AND_ONBOARDING.md` | fertig |

## Datenbankmigrationen

haushalt 0012–0021, connections 0012, finanzen 0029 (alle Phasen 02–08). Phase 09–11: keine. Alle Migrationen sind
im Repository; `makemigrations --check` meldet keine fehlenden. **Die lokale Entwicklungsdatenbank des Nutzers ist noch
nicht auf Phase 08 migriert** (nur auf ausdrücklichen Auftrag, mit Backup).

## Bewusst nicht umgesetzt

Alles in [HOME_FUTURE_ROADMAP.md](HOME_FUTURE_ROADMAP.md); Smart Scan/OCR/KI erst nach Freigabe. Die alten Textspalten
`room`/`category` (Haushalt V1) bleiben, bis ihr Entfernen freigegeben wird.
