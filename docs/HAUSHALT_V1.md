# Haushalt V1 — Analyse, Entscheidungen, Stand (eingefroren)

Stand: 06.10.2026. Grundlage: „4inOne – HAUSHALT V1 – FINALER MASTER PROMPT“.

## Analyse

**Bereits vorhanden**
- Aufgaben (`Task`) mit Fälligkeit, Uhrzeit, Priorität, Raum, Dauer, Zuweisung, Rotation, Pause,
  Wiederholung über `recurrence_days` / `recurrence_months`, Erledigungsprotokoll (`TaskCompletion`).
- Einkaufslisten (`ShoppingList`, mehrere pro Haushalt), Einträge (`ShoppingItem`), Schnellauswahl (`ItemMemory`),
  Einkaufsabschluss (`ShoppingTrip`).
- Haushaltsordner (`FolderEntry`) mit Art `vertrag` / `geraet`, Kündigungs-, Garantie- und Wartungsfristen. Ein Vertragslink aus Finanzen markiert und fokussiert die passende Zeile; fehlt sie nach dem Laden, erscheint „Dieser Vertrag existiert nicht.“
- Übersicht `GET /api/haushalt/uebersicht/`, Haushaltsgrenze über `HouseholdScopedPermission`,
  Kind-Konten ohne Ordnerzugriff (`NoChildAccount`).

**Doppelt**
- „Routinen“ war ein eigener Reiter, fachlich aber nur wiederkehrende Aufgaben → jetzt Filter „Wiederkehrend“ im
  Reiter Aufgaben. Es gibt kein zweites Aufgabenmodell.
- Fristen wurden in Übersicht, Ordner und `connections/today.py` einzeln gefiltert → eine Definition
  `services.UPCOMING_DAYS = 30` und `services.upcoming_deadlines()`.

**Wiederverwendung**
- `Task` bleibt das einzige Aufgabenmodell; `FolderEntry` bleibt das Modell für Geräte und Verträge.
- Bestehende Komponenten (Aufgabenliste, Routinenansicht, Einkaufsliste, Ordner, Formulare, Zeilenmenü) werden in
  die neuen Reiter eingebettet, nicht neu geschrieben.

**Refactoring**
- Reiter: Heute · Aufgaben · Einkaufen · Zuhause (Geräte | Verträge). Alte Links (`?tab=uebersicht|einkauf|ordner|routinen`)
  werden auf die neuen Reiter abgebildet.
- Wiederkehrende Aufgaben rücken vom **bisherigen Fälligkeitstermin** weiter (Di 06.10 → Di 13.10), nicht mehr ab
  „heute“ — so bleibt der Wochentag erhalten. Liegt der nächste Termin noch in der Vergangenheit, wird so lange
  weitergerückt, bis er in der Zukunft liegt; es entstehen keine zusätzlichen Datensätze.

**Migration (`haushalt/0008_haushalt_v1`) — ohne Datenverlust**
- `FolderEntry`: Umbenennungen `monthly_cost → cost`, `contract_end → end_date`, `warranty_until → warranty_end_date`,
  `next_maintenance → maintenance_due_date` (RenameField, Daten bleiben).
- Neu: `billing_cycle` (Bestand = `MONTHLY`, weil die alten Kosten monatlich waren), `start_date`, `auto_renewal`,
  `status`, `contract_number`, `category`, `updated_at`, `notice_period_days`.
- `notice_period_months → notice_period_days`: exakt über das Vertragsende umgerechnet (31.12. − 1 Monat = 30 Tage);
  ohne Vertragsende 30 Tage je Monat. Danach entfällt die Monatsspalte.
- `Task.updated_at`, `ShoppingList.archived`, `ShoppingItem.notes`, `ShoppingItem.updated_at`.

## Entscheidungen

- **Privat als Standard:** Jedes Konto hat beim Registrieren einen eigenen Haushalt (nur es selbst). Alle Daten
  hängen am Haushalt; ein gemeinsamer Haushalt entsteht nur durch Einladung. Jeder Zugriff wird serverseitig über die
  Mitgliedschaft geprüft; fremde IDs liefern 404, Zählwerte enthalten nur den eigenen Haushalt.
- **Priorität:** gespeicherte Werte bleiben `niedrig` / `mittel` / `hoch` (wie alle API-Schlüssel auf Deutsch);
  angezeigt als Niedrig / Normal / Hoch. Status `open` / `done`.
- **Wiederholung:** täglich, wöchentlich, monatlich, jährlich, alle X Tage oder alle X Wochen. Der Wochentag ergibt
  sich aus dem Fälligkeitsdatum.
- **Vertragsstatus:** gespeichert `ACTIVE` / `CANCELLED` / `ENDED`; `EXPIRING` wird berechnet (Kündigungsfrist in
  den nächsten 30 Tagen). Ohne automatische Verlängerung gilt ein Vertrag nach dem Vertragsende als `ENDED`.
- **Kündigungsfrist:** `cancellation_deadline = end_date − notice_period_days` (31.12.2026 − 30 Tage = 01.12.2026).
- **Vertragsnummer** ist sensibel: nur in der Detailantwort (`GET /ordner/<id>/`), nie in Listen, Übersicht oder
  „Heute“.
- **Gerätehersteller** steht im bestehenden Feld `provider` (UI: „Hersteller“), kein zweites Feld.
- **Gerätestatus** `ACTIVE` / `REPAIR` / `RETIRED`; außer Betrieb gesetzte Geräte erzeugen keine Fristen.
- **Kosten** von Verträgen werden **nicht** in Finanzen übertragen und sind **privat**: sichtbar und änderbar nur für die
  Person, die sie erfasst hat (ältere Einträge ohne Erfasser: Haushalts-Admin). Mitglieder sehen den Vertrag ohne Betrag.
- **Archivierte Einkaufslisten** sind ausgeblendet (`?archiviert=1` zeigt sie) und nie Standardliste.

## APIs (`/api/v1/haushalt/`)

| Endpunkt | Zweck |
| --- | --- |
| `GET uebersicht/` | „Heute“: `summary` (Zählwerte), `today` (fällig/überfällig, max. 5), `deadlines` (30 Tage), `shopping` (Anzahl, Vorschau, Standardliste) |
| `aufgaben/` (+ `erledigt/`, `wieder-oeffnen/`) | Aufgaben; `recurrence` daily/weekly/monthly/yearly oder `recurrence_days` (alle X Tage/Wochen) |
| `einkauf/listen/` (`?archiviert=1`) | Listen; `PATCH {archived}` archiviert/stellt wieder her (letzte aktive Liste bleibt) |
| `einkauf/eintraege/` | Artikel, jetzt mit `notes`, `updated_at` |
| `ordner/` (+ `<id>/`, `wartung-erledigt/`) | Geräte und Verträge; `contract_number` nur in der Detailantwort |

## Tests

- Backend: `haushalt/test_haushalt_v1.py` (Wiederholung, Kündigungstag, Status, Validierung, Vertragsnummer,
  30-Tage-Fenster, Zusammenfassung nur eigener Haushalt, Archiv, Migration); bestehende Tests angepasst.
- Frontend: `contracts-logic.spec.ts` (inkl. Geräte), `household.spec.ts` (Reiter, Ansichten, Archiv, Zuhause, Demo-Provider).
- E2E: `haushalt-reiter.spec.ts` (alle Reiter bei 360/390/430/820/1280/1440 px mit axe, alte Links, leerer Zustand,
  Archiv, Löschen mit Bestätigung), `haushalt-aufgaben.spec.ts`.

## Manuell testen

1. `/haushalt` → Reiter Heute · Aufgaben · Einkaufen · Zuhause; alte Links `?tab=routinen|ordner|einkauf` landen richtig.
2. Wöchentliche Aufgabe mit Fälligkeit Di 06.10 abhaken → nächste Fälligkeit Di 13.10.
3. Vertrag mit Ende 31.12.2026 und 30 Tagen Frist → „Kündbar bis 01.12.2026“.
4. Vertragsnummer erscheint nur in der Detailkarte, nicht in Liste oder „Heute“.
5. Gerät „Außer Betrieb setzen“ → verschwindet aus „Demnächst“; Löschen fragt nach.
6. Liste archivieren → ausgeblendet, unter „Archiv“ wiederherstellbar.
7. Handy 360/390/430 px: kein seitliches Scrollen.

## Bewusst nicht in V1

Verknüpfungen zu anderen Bereichen (über das Bestehende hinaus), Vorschläge, Automationen, externe APIs, Dokumente,
OCR und KI.

## Eingefroren

Haushalt V1 ist mit diesem Stand eingefroren. Änderungen nur noch als Fehlerbehebung oder als neue, eigene Version.

## Design System V3 (10.10.2026)

Haushalt nutzt das globale Design System (docs/DESIGN_SYSTEM.md). Untertitel „Alles rund um dein Zuhause.“ Einzelperson
zuerst: Hinweise auf gemeinsames Arbeiten erscheinen nur bei mehr als einer Person im Haushalt. Reiter und
Hauptaktionen unverändert (Heute · Aufgaben · Einkaufen · Zuhause; Zuhause mit Geräte/Verträge).

## Heute › Unterwegs (02.12.2026, aus Reisen V2 Stufe 6)

Schaltet jemand in einer eigenen Reise „Im Haushalt zeigen, dass ich unterwegs bin“ ein, erscheint in Heute die Karte
„Unterwegs“ mit Name und Zeitraum (laufend oder Beginn in 30 Tagen) – nie Reiseziel, Titel oder Mitreisende.
Ohne eingeschaltete Reise gibt es die Karte nicht. Regeln und Datenschutz: `docs/REISEN_V1.md` › „Reisen V2 Stufe 6“,
`docs/DECISIONS.md` D34.

## Fehlerbehebung: Verlängerte Verträge nach dem Vertragsende (11.12.2026)

Ein laufender Vertrag mit automatischer Verlängerung, dessen eingetragenes Vertragsende vorbei ist, zeigte weiter die
alte, längst vergangene Kündigungsfrist und tauchte nie wieder unter „Demnächst“ auf. Jetzt gilt
(`services.term_outdated`, Frontend `contracts-logic.ts › termOutdated`):

- Die neue Laufzeit wird **nicht geraten** (gleiche Regel wie die Kündigungserinnerung in Verbindungen, QA-04).
- Statt der alten Frist entsteht ab heute die Frist `art: 'laufzeit'` „Laufzeitende eintragen: <Name>“: in „Heute ›
  Demnächst“, im Tagesüberblick des Dashboards (Link auf Zuhause › Verträge) und in den Fristen des Eintrags.
- Der Status bleibt „Aktiv“; Liste und Detail zeigen „Laufzeitende eintragen“ statt eines Kündigungstags. Die API
  liefert dafür `term_outdated` (Detail, Liste, Übersicht `contract_list`).
- Sobald das neue Laufzeitende eingetragen ist, gibt es wieder eine echte Kündigungsfrist.
- Tests: `test_haushalt_v1.py` (`test_auto_renewed_contract_past_its_end_asks_for_the_new_term`,
  `test_outdated_term_shows_in_upcoming_list_and_detail`), `contracts-logic.spec.ts`.

## Übersicht und Einkauf in der neuen Navigation (31.12.2026)

Mit `navigationV3` zeigt die Übersicht Aufgaben und Einkauf auf einer Karte, der Einkaufsmodus nimmt die ganze Seite ein. Aufbau:
`docs/DESIGN_SYSTEM.md` „Haushalt in der neuen Navigation“. Daten, Rechte und Endpunkte sind dieselben (`GET haushalt/dashboard/`,
`einkauf/`), der Offline-Speicher auch (`docs/home/HOME_SHOPPING_OFFLINE_BEHAVIOR.md`). Abhaken bucht nichts; eine Ausgabe entsteht nur
beim Abschluss und nur in den privaten Finanzen der Person, die ihn bestätigt.

## Haushalt V2 – Stammdaten (11.12.2026)

V1 bleibt gültig; Haushalt V2 ergänzt Räume, Lagerorte, Kategorien, eigene Einheiten und Einstellungen als
Stammdaten des Haushalts (Seite „Räume & Einstellungen“, `/haushalt/einrichten`). Aufgaben und Geräte verweisen auf
Räume (`room_id`), Geräte und Verträge auf Kategorien (`category_id`); die Textspalten `room` und `category`
bleiben als Spiegel. Architektur, Datenmodell und API: `docs/home/HOME_DOMAIN_ARCHITECTURE.md`,
`docs/home/HOME_DATA_MODEL.md`, `docs/home/HOME_API_CONTRACT.md`.
