# Lumiknot Home – Changelog

Haushalt V1 ist eingefroren (`docs/HAUSHALT_V1.md`). Ab Phase 02 heißt der Ausbau Haushalt V2 / Lumiknot Home.
Aufträge und Entscheidungen: [00-auftrag.md](00-auftrag.md).

| Phase | Datum | Commit | Inhalt | Migrationen |
| --- | --- | --- | --- | --- |
| 01 | 11.12.2026 | – | Bestandsaufnahme ([01-existing-system-audit.md](01-existing-system-audit.md)) | – |
| 02–03 | 11.12.2026 | `ee36e381` | Stammdaten (Räume, Lagerorte, Kategorien, Einheiten, Einstellungen), Home-Farbwelt, fünf Unterseiten | haushalt 0012–0013 |
| 04 | 12.12.2026 | `9dcb7c53` | Aufgaben & Routinen: kalender-/erledigungsbasiert, RRULE, Verlauf, Rückgängig, Pausieren, Erinnerungen | haushalt 0014–0015 |
| 05 | 12.12.2026 | `b8860534` | Einkaufslisten, Einkaufsmodus, Abschluss mit Finanzbuchung, Historie, Vorlagen, Offline-Bearbeitung | haushalt 0016 |
| 06 | 13.12.2026 | `9eac33e9` | Vorräte mit Chargen, Bewegungen, Einheiten, Haltbarkeit, Rücknahme, Gleichzeitigkeit | haushalt 0017–0018 |
| 07 | 13.12.2026 | `14111849` | Inventar: Garantien/Fristen, Wartungspläne, Nachweise, geschützte Dokumente | haushalt 0019–0020 |
| 08 | 13.12.2026 | `0aecbb9d` | Connection Engine: Einkauf→Finanzen/Vorräte, Vorrat→Liste, Gerät→Finanzen/Planner, Reise→Aufgaben | haushalt 0021, connections 0012, finanzen 0029 |
| 09 | 13.12.2026 | `0aecbb9d` | Übersicht als handlungsorientiertes Dashboard (`GET haushalt/dashboard/`) | – |
| – | 14.12.2026 | `0009a78a`, `12ca7e98` | CI: Reisen-Spec Region statt Klasse; gleichzeitige Offline-Übertragung desselben Eintrags liefert den vorhandenen statt 500 | – |
| 10 | 14.12.2026 | `5764410f` | Responsiv/Barrierefreiheit: Fokusring, 16-px-Eingaben auf Touch, 44-px-Ziele, 320 px ohne Überlauf, Routine verschieben im Menü | – |
| – | 14.12.2026 | `95b7519c` | CI: Reisen-Specs weichen den Demo-Reisen aus | – |
| 11 | 14.12.2026 | (dieser Stand) | Abschlussprüfung: Use Cases A–H als Tests, Neustart-Test, isolierter Backup/Restore, Sicherheits- und Betriebsprüfung, Abschlussdokumente | – |

Phase 11 hat keine Fachlogik geändert, nur Tests und Dokumentation ergänzt (Details: [HOME_FINAL_AUDIT.md](HOME_FINAL_AUDIT.md)).
