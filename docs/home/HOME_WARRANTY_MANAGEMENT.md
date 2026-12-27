# Lumiknot Home – Garantie, Gewährleistung und Fristen (Home Phase 07)

> Stand 13.12.2026. Gesamtbild: [HOME_INVENTORY_MANAGEMENT.md](HOME_INVENTORY_MANAGEMENT.md).

## 1. Grundsatz: speichern, nicht beurteilen

Lumiknot speichert Fristen **so, wie die Person sie einträgt**. Es rechnet **keine gesetzliche Frist** aus, setzt
keine Standarddauer (weder zwei Jahre noch eine andere Zahl) und sagt nie, ob ein Anspruch besteht. Gesetzliche
Gewährleistung, Herstellergarantie und eigene Fristen hängen von Land, Kaufvertrag, Händler, Garantiebedingungen und
Beweislage ab; das kann eine App ohne Rechtsprüfung nicht seriös beurteilen.

Im Reiter „Garantie“ steht deshalb immer der Hinweis (`COVERAGE_NOTE` in `shared/inventory-rules.ts`):
„Lumiknot speichert die Fristen so, wie du sie einträgst, und rechnet keine gesetzlichen Fristen aus. Ob ein Anspruch
besteht, hängt von Kaufvertrag, Garantiebedingungen und Recht deines Landes ab.“

Test: `test_no_statutory_period_is_calculated` (eine Gewährleistung ohne Ende wird abgelehnt statt ergänzt).

## 2. Arten (`AssetCoverage.kind`)

| Art | Bedeutung | Pflichtfelder |
|---|---|---|
| `garantie` – Herstellergarantie | freiwillige Zusage des Herstellers oder Händlers | Ende |
| `gewaehrleistung` – Gesetzliche Gewährleistung | die vom Verkäufer geschuldete Mängelhaftung; Ende trägt die Person selbst ein | Ende |
| `eigene` – Eigene Frist | z. B. Rückgaberecht, verlängerte Garantie, Versicherung, Prüfung | Titel, Ende |

Mehrere je Gegenstand, getrennt gespeichert und angezeigt (höchstens 20). Weitere Felder: Titel (sonst die Art),
Anbieter (≤ 120), Beginn (optional), Ende, Bedingungen (≤ 2 000 Zeichen, z. B. „Registrierung nötig“, „nur mit
Kaufbeleg“), Dokumente (Anhänge mit `coverage_id`, Art meist `garantie` oder `kaufbeleg`).

Regeln: Ende nicht vor Beginn (Datenbankregel und Prüfung, Test
`test_coverage_end_before_start_and_custom_without_title_are_rejected`); eigene Frist braucht einen Titel; höchstens
eine `legacy`-Garantie je Gegenstand (aus dem alten Feld `warranty_end_date`).

## 3. Zustände und Hinweise

| Zustand (`inventory.coverage_state`) | Wann | Anzeige |
|---|---|---|
| `kuenftig` | Beginn liegt in der Zukunft | „Beginnt später“ |
| `aktiv` | läuft, Ende in mehr als 60 Tagen | „bis TT.MM.JJJJ“ |
| `bald` | Ende in höchstens 60 Tagen | „Endet in … Tagen“, Liste „Garantie läuft ab“, Karte „Im Blick behalten“ |
| `abgelaufen` | Ende vor heute | „Abgelaufen“, nicht mehr in Hinweisen |

Endende Garantien erscheinen nur **in der App** (Liste, „Im Blick behalten“, „Heute“ über die Spiegelfelder) – keine
Push-Mitteilung (Entscheidung 13.12.2026). Archivierte und außer Betrieb gesetzte Gegenstände erzeugen keine Hinweise
(`inventory.deadlines`).

## 4. Schnittstelle `…/haushalt/inventar/fristen/`

| Methode | Zweck |
|---|---|
| `GET ?gegenstand=<id>` | Fristen eines Gegenstands (fremde ID → 404) |
| `POST` | anlegen: `entry_id`, `kind`, `title`, `provider`, `start_date`, `end_date`, `terms` |
| `PATCH /<id>/`, `DELETE /<id>/` | ändern, löschen (Dokumente bleiben am Gegenstand, die Zuordnung entfällt) |

Antwort enthält zusätzlich `state` und `days_left`. Nach jeder Änderung schreibt `sync_mirrors` das früheste Ende
einer laufenden Garantie in `warranty_end_date`.

## 5. Tests

`test_guarantee_statutory_and_custom_deadlines_are_kept_apart`, `test_coverage_end_before_start_and_custom_without_title_are_rejected`,
`test_no_statutory_period_is_calculated`, `test_legacy_warranty_field_still_works`,
`test_overview_lists_upcoming_maintenance_and_ending_coverages`, `test_archive_hides_item_from_list_and_deadlines_and_restores`
(alle `backend/haushalt/test_inventar_phase07.py`); `inventory-rules.spec.ts` (Zustände, Texte);
`haushalt-inventar-phase07.spec.ts` (Ende vor Beginn, „Endet in“, Listenhinweis).
