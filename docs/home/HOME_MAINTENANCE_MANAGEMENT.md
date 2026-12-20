# Lumiknot Home – Wartung (Home Phase 07)

> Stand 13.12.2026. Gesamtbild: [HOME_INVENTORY_MANAGEMENT.md](HOME_INVENTORY_MANAGEMENT.md). Wiederholungsregeln:
> [HOME_RECURRENCE_RULES.md](HOME_RECURRENCE_RULES.md) (Phase 04), Erinnerungen allgemein:
> [HOME_REMINDER_BEHAVIOR.md](HOME_REMINDER_BEHAVIOR.md).

## 1. Grundsatz (Entscheidung 13.12.2026: „Eigene Wartungspläne“)

Wartung ist **kein** Eintrag in der Aufgabenliste, sondern ein **Wartungsplan am Gegenstand**: beliebig viele je
Gegenstand (höchstens 20), jeder mit eigener Historie. Anstehende Wartungen erscheinen im Inventar („Im Blick
behalten“, Ansicht „Wartung fällig“, Listenzeile) und in der Übersicht/„Heute“ über die Spiegelfelder – nicht in
„Aufgaben & Routinen“. Die Termine rechnet dieselbe Logik wie bei Routinen (`haushalt/recurrence.py`,
`shared/recurrence-logic.ts`).

## 2. Plan (`MaintenancePlan`)

| Feld | Regel |
|---|---|
| `title` | Pflicht, z. B. „Flusensieb reinigen“ |
| `mode` | `einmalig` · `kalender` (feste Serie) · `erledigung` (Intervall ab dem Erledigungstag) |
| `interval_days` / `interval_months` | genau eines bei `kalender`/`erledigung`, keines bei `einmalig` (Datenbankregel); höchstens 730 Tage bzw. 120 Monate |
| `next_due` | nächster Termin; fehlt er bei wiederkehrenden Plänen: letzte Wartung (sonst heute) + ein Intervall; höchstens 20 Jahre voraus |
| `start_date` | Anker der Kalenderserie (= gesetzter Termin) |
| `last_done` | letzte Erledigung, nicht in der Zukunft |
| `reminder_days` | Push-Vorlauf 0–60 Tage oder leer (keine Erinnerung); Oberfläche: am Tag, 3, 7, 14, 30 Tage vorher |
| `notes`, `archived_at`, `version`, `legacy` | Notiz; Archiv; Konfliktschutz; aus den alten Gerätefeldern übernommen (höchstens einer je Gegenstand) |

**Erledigen** (`POST …/wartungen/<id>/erledigt/`, `inventory.complete`, unter Sperre des Plans):

| Art | Nächster Termin |
|---|---|
| einmalig | keiner – Plan gilt als „Erledigt“ |
| nach Erledigung | Erledigungstag + Intervall (Monatsende wie Phase 04: 31.01. + 1 Monat = 28./29.02.) |
| nach Kalender | nächster regulärer Termin nach dem späteren von bisherigem Termin und Erledigungstag – spätes Erledigen verschiebt die Serie nicht, verpasste Termine werden nicht nachgeholt |

Eingaben: Tag (nicht in der Zukunft, höchstens 30 Jahre zurück), Kosten ≥ 0 mit Währung, „durchgeführt von“ (Freitext,
z. B. Firma), Notiz, `request_id`. Dieselbe `request_id` liefert den vorhandenen Eintrag (200 statt 201) – Doppeltipp
und Netzabbruch buchen einmal.

**Rücknahme** (`DELETE …/wartungsnachweise/<id>/`, `inventory.undo`): entfernt den Eintrag; war es der jüngste des
Plans, gelten dessen Termin und letzte Wartung von davor wieder. Die Oberfläche bietet nach dem Erledigen
„Rückgängig“ und in der Historie „Eintrag entfernen“.

**Ändern** braucht die gelesene `version`; passt sie nicht, kommt 409 mit dem aktuellen Stand (`current`), die
Oberfläche zeigt ihn und lässt neu entscheiden. **Löschen** geht nur ohne Historie (sonst 409 – archivieren);
archivierte Pläne erinnern nicht und lassen sich nicht erledigen, aber zurückholen.

## 3. Historie (`MaintenanceRecord`)

Je Erledigung: Plan (bleibt als `plan_title`, auch wenn der Plan gelöscht wird), Tag, damaliger Termin, Kosten und
Währung, durchgeführt von, Notiz, erfasst von (Name), Nachweise (Anhänge mit `record_id`, Art `wartung`). **Kosten
sieht nur, wer sie erfasst hat** (wie alle Beträge im Ordner); andere sehen den Eintrag ohne Betrag, der Export lässt
ihn ebenso weg.

## 4. Erinnerung (Entscheidung 13.12.2026: „Push für Wartungen“)

`reminders.maintenance_reminders`, Teil von `send_due_reminders` (Timer `4inone-reminders`):

- Zeitpunkt: 09:00 Uhr Ortszeit am Termin minus `reminder_days`;
- an **alle Erwachsenen** des Haushalts (Kind-Konten sehen das Inventar nicht), die den Push-Schalter „Haushalt“
  eingeschaltet haben;
- **genau einmal** je Person und Termin (Schlüssel `hhw:<Plan>:<Zeitpunkt>`); ein neuer Termin erinnert neu;
- nicht für archivierte Pläne, archivierte oder außer Betrieb gesetzte Gegenstände;
- Ziel: `/haushalt?tab=inventar&gegenstand=<id>` öffnet das Detail.

Garantie-Enden bleiben ohne Push ([HOME_WARRANTY_MANAGEMENT.md](HOME_WARRANTY_MANAGEMENT.md) § 3).

## 5. Vorbereitet für Planner und Finanzen

Der Gegenstand ist ein Verknüpfungsobjekt `DEVICE`; im Detail lassen sich Aufgabe (Planner), Haushaltsaufgabe,
Transaktion, Sparziel und Notiz verknüpfen, das Formular schlägt passende Verknüpfungen vor. Wartungskosten werden
**nicht** automatisch als Ausgabe gebucht und Wartungen **nicht** als Planner-Aufgabe angelegt – das folgt mit
„Connections“ (erst die Bereiche, dann die Verbindungen). Die Historie hat dafür Betrag, Währung, Tag und eine stabile
`uid`.

## 6. Tests

`backend/haushalt/test_inventar_phase07.py`: `test_completion_mode_moves_next_due_from_the_completion_day`,
`test_calendar_mode_keeps_the_series_and_skips_missed_dates`, `test_once_plan_has_no_next_due_after_completion`,
`test_invalid_intervals_are_rejected`, `test_first_due_date_defaults_to_one_interval_after_last_done`,
`test_same_request_id_completes_only_once`, `test_completion_date_in_the_future_and_negative_cost_are_rejected`,
`test_undo_restores_the_previous_plan_state`, `test_history_costs_are_private_to_whoever_recorded_them`,
`test_plan_with_history_can_only_be_archived`, `test_stale_version_is_a_conflict`,
`test_several_plans_mirror_the_earliest_and_old_action_completes_it`, `test_legacy_maintenance_fields_become_a_plan`,
`test_maintenance_push_goes_to_adults_once_at_nine_minus_lead`, `test_no_push_without_lead_or_for_archived_items`,
`test_contract_cannot_get_maintenance_plans`. Frontend: `inventory-rules.spec.ts` (Intervalle, nächster Termin,
Vorschau), `haushalt-inventar-phase07.spec.ts` (planen, erledigen mit Kosten, Rückgängig, Nachweis anhängen),
`e2e-fullstack/inventar-phase07.spec.ts` (erledigen, nach Neuladen, gleiche Anfrage einmal, fremdes Konto).
