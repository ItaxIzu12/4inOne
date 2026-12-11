# Lumiknot Home – Phase 01: Bestandsaufnahme Haushalt

Stand: 11.12.2026, vor Phase 02. In dieser Phase wurden weder Anwendungscode noch Nutzerdaten verändert. Grundlage:
Code-Review vom selben Tag (Backend `backend/haushalt/`, Frontend `frontend/src/app/features/household/`), Doku
`docs/HAUSHALT_V1.md`.

Legende: **V** vollständig · **T** teilweise · **F** fehlt.

## 1. Fachliche Abdeckung gegenüber dem Auftrag „Household Domain Architecture“

| Anforderung | Stand | Wo heute |
| --- | --- | --- |
| Persönlicher Haushaltskontext | **V** | Jedes Konto hat beim Registrieren einen eigenen Haushalt (`core.Household`, `HouseholdMembership`); aktiver Haushalt über `core/households.py › active_household`. Teilen per Einladung mit Rollen Admin/Mitglied/Kind-Konto existiert bereits. |
| Haushaltsbezogene Einstellungen | **T** | Nur `Household.name` und `monthly_buffer` (Finanzen). Keine Haushalt-Einstellungen für den Bereich Haushalt. |
| Räume | **T** | Feste Auswahl `haushalt.models.Room` (9 Räume + „Alle Räume“) als Text in `Task.room` und `FolderEntry.room`; Frontend-Kopie `ROOMS` in `shared/tasks-logic.ts`. Nicht umbenennbar, nicht erweiterbar. |
| Lagerorte | **F** | – |
| Kategorien | **T** | Einkauf: feste Ladenbereiche `Section` (Supermarkt-Reihenfolge). Verträge/Geräte: Freitext `FolderEntry.category` (Vorlagen „Energie“, „Telekommunikation“ …). Finanzkategorien gehören Finanzen. |
| Benutzerdefinierte Einheiten | **F** | Mengen im Einkauf sind Freitext (`ShoppingItem.quantity`, z. B. „2 Liter“). |
| Zuordnung Aufgaben / Einkauf / Vorräte / Inventar | **T** | Aufgaben und Geräte → Raum (Text). Vorräte und Inventar gibt es nicht. |
| Archivierung | **T** | Einkaufslisten (`ShoppingList.archived`), Geräte „Außer Betrieb“ (`status=RETIRED`), Verträge gekündigt/beendet. |
| Erstellungs-/Änderungszeitpunkte | **T** | `created_at` fast überall, `updated_at` bei Aufgaben, Listen, Einträgen, Ordner. |
| Datenisolation | **V** | `HouseholdScopedPermission`, Querysets auf den aktiven Haushalt, fremde IDs → 404, IDOR-geschützte Relationsfelder (`_HouseholdListField`, `_HouseholdMemberField`), Kind-Konten ohne Ordner (`NoChildAccount`), private Vertragsbeträge (`can_see_cost`). |

## 2. Technik

- **Backend** `haushalt`: `models.py` (363 Z.), `services.py` (≈720), `serializers.py` (≈610), `views.py` (≈585),
  Migrationen bis `0011`. Schreib-Drosselung `HaushaltWriteRateThrottle`, Obergrenzen je Haushalt in `services.py`.
  Fehler über DRF-Standard (`{"detail": …}` bzw. Feldfehler) und `core/exception_handlers.py` (keine internen Details).
- **Frontend** `features/household` (≈12 700 Z.): Reiter Heute · Aufgaben · Einkaufen · Zuhause; Datenzugriff nur über
  `HAUSHALT_DATA_PROVIDER` (echte API unter `/app/haushalt`, In-Memory-Demo unter `/haushalt`).
- **Querschnitt:** Datenexport (`datenexport/export.py › haushalt.json`), Rechte-Matrix (`core/test_permission_matrix.py`),
  Verbindungen lesen Aufgaben/Fristen (`connections/today.py`, `auto_links.py`), Finanzen liest Verträge über
  `core_hooks.contract_sources` (inkl. Freitext-Kategorie).
- **Personal AI Integration Standard:** Haushalt ruft keine KI auf (`integrations/ai`, keine Fähigkeit registriert).

## 3. Tests (Stand vor Phase 02)

| Ebene | Umfang | Ergebnis 11.12.2026 |
| --- | --- | --- |
| Backend `haushalt` | 6 Testdateien, ≈104 Testfunktionen (parametrisiert mehr) | `haushalt` + `connections`: 497 bestanden (SQLite) |
| Frontend Unit | 9 Spec-Dateien im Bereich | 64 bestanden |
| E2E | `haushalt-reiter.spec.ts`, `haushalt-aufgaben.spec.ts` | 51 bestanden (Chromium) |

## 4. Befunde

| Nr. | Befund | Priorität | Stand |
| --- | --- | --- | --- |
| A1 | Automatisch verlängerte Verträge nach dem Vertragsende zeigten eine vergangene Kündigungsfrist | hoch | behoben 11.12.2026 (`HAUSHALT_V1.md` › Fehlerbehebung) |
| A2 | Räume fest im Code, doppelt in Backend und Frontend gepflegt | hoch | Phase 02 |
| A3 | Vertrags-/Gerätekategorien als Freitext: Tippvarianten („Energie“/„energie“), keine Verwaltung | mittel | Phase 02 |
| A4 | Keine Lagerorte, Einheiten, Einstellungen | mittel | Phase 02 (vorbereitend) |
| A5 | `HAUSHALT_V1.md` nennt Monatsfrist entfernt und Dokumente „nicht in V1“, beides überholt | niedrig | offen |
| A6 | ≈70 feste Farbwerte in Haushalt-SCSS statt Tokens | mittel | offen |
| A7 | `reopen_task` ohne Zeilensperre; Verschieben eines Eintrags zwischen Listen prüft die Obergrenze nicht | niedrig | offen |

## 5. Empfehlung für Phase 02

Stammdaten als eigene, kleine Modelle im App `haushalt` (kein neues App, keine neue Abhängigkeit), additiv migriert,
mit Verweisen aus `Task` und `FolderEntry`; Textfelder bleiben vorerst als kompatible Spiegel bestehen.
Entscheidungen siehe [00-auftrag.md](00-auftrag.md).
