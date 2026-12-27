# Lumiknot Home – Testmatrix

Stand 14.12.2026. Welche Funktion durch welche Tests abgesichert ist. Ebenen: **U** Unit/Komponente (Vitest),
**A** API/Integration mit echter Testdatenbank (pytest), **F** Full-Stack (Playwright gegen echtes Django),
**E** Browser gegen Demo-Daten (Playwright, inkl. axe). Ergebnisse: [HOME_TEST_REPORT.md](HOME_TEST_REPORT.md).

| Bereich | Funktion | U | A | F | E | Tests |
| --- | --- | :-: | :-: | :-: | :-: | --- |
| Stammdaten | Räume, Lagerorte, Kategorien, Einheiten, Einstellungen, Archiv/Löschschutz | ✓ | ✓ | – | ✓ | `test_stammdaten.py`, `test_vorraete_phase06.py`, `haushalt-stammdaten.spec.ts` |
| Aufgaben | anlegen, erledigen, rückgängig, überspringen, verschieben, pausieren, archivieren | ✓ | ✓ | ✓ | ✓ | `test_aufgaben_routinen.py`, `haushalt-routinen.spec.ts` (F), `haushalt-aufgaben.spec.ts`, Use Case A |
| Routinen | Kalender (RRULE, Monatsende, Schaltjahr, Sommerzeit) und Erledigung | ✓ | ✓ | ✓ | ✓ | `test_aufgaben_routinen.py`, `routines-logic.spec.ts`, Use Case A, `haushalt-audit-phase10` (Verschieben im Menü) |
| Erinnerungen | Push an Zuständige, Rotation, Sommerzeit, Wartung an Erwachsene | – | ✓ | – | – | `test_aufgaben_routinen.py`, `test_inventar_phase07.py` |
| Einkauf | Listen, Einträge, Mengen/Einheiten, Vorlagen, Historie, Vorschläge | ✓ | ✓ | ✓ | ✓ | `test_einkauf_phase05.py`, `einkauf-phase05.spec.ts` (F), `haushalt-einkauf-phase05.spec.ts` |
| Einkauf | Abschluss mit Finanzbuchung, idempotent, Rückrollen bei Fehler | – | ✓ | ✓ | ✓ | `test_einkauf_phase05.py`, Use Cases B, H |
| Einkauf | Offline-Bearbeitung, Warteschlange, doppelte Übertragung | ✓ | ✓ | ✓ | – | `offline.spec.ts` (F), `test_item_with_same_client_id…`, `test_simultaneous_retries…` |
| Vorräte | Chargen, FEFO, Umlagern, Korrektur, Entsorgen, Rücknahme, Einheiten | ✓ | ✓ | ✓ | ✓ | `test_vorraete_phase06.py`, `vorraete-phase06.spec.ts` (F), Use Case C |
| Vorräte | Mindestbestand, Haltbarkeit, Warnfrist | ✓ | ✓ | ✓ | ✓ | ebd., Use Case C |
| Vorräte | Gleichzeitigkeit, Versionskonflikt | – | ✓ | – | – | `test_simultaneous_consumption…`, Use Case H |
| Inventar | Gegenstände, Kaufdaten, Archiv | ✓ | ✓ | ✓ | ✓ | `test_inventar_phase07.py`, `inventar-phase07.spec.ts` (F), Use Case D |
| Inventar | Garantien/Fristen, Wartungspläne, Nachweise, Rückgängig | ✓ | ✓ | ✓ | ✓ | ebd. |
| Inventar | Dokumente: Upload-Prüfung, Download-Schutz, verwaiste Dateien | – | ✓ | ✓ | ✓ | `test_inventar_phase07.py`, Use Cases D, F, G |
| Verbindungen | Einkauf → Finanzen, Einkauf → Vorräte, Vorrat → Liste | – | ✓ | ✓ | ✓ | `connections/tests/test_home_integration.py`, `home-verbindungen-phase08.spec.ts` (F, E), Use Case B |
| Verbindungen | Gerät → Finanzen, Wartung → Planner | – | ✓ | ✓ | ✓ | ebd., Use Case D |
| Verbindungen | Reise → Haushaltsaufgaben (Datum, Absage, Löschen) | – | ✓ | ✓ | ✓ | ebd., Use Case E |
| Übersicht | Dashboard, Teilausfall, Abfragezahl | ✓ | ✓ | ✓ | ✓ | `test_dashboard_phase09.py`, `haushalt-dashboard-phase09.spec.ts` (F, E) |
| Persistenz | Abmelden, Anmelden, Serverneustart, Dokumente | – | ✓ | ✓ | – | Use Case F (echter Server), Full-Stack-Specs (Neuladen) |
| Isolation | fremder Haushalt, Kind-Konto, anonym | – | ✓ | – | – | IDOR-Tests je Phase, `test_connection_security.py`, Use Case G |
| Responsiv/A11y | 8 Breiten, Querformat, Fokus, Dialoge, dunkel, axe | – | – | – | ✓ | `haushalt-audit-phase10.spec.ts`, `dark-mode-a11y.spec.ts` |
| Betrieb | Backup/Restore | – | (✓) | – | – | isoliertes Skript Phase 11 (nicht im Repo-Testlauf, Ablauf in HOME_TEST_REPORT § 1) |
| Betrieb | Zeitpläne vollständig | – | ✓ | – | – | `core/test_deploy_schedule.py` |
