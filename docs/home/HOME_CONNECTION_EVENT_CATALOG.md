# Lumiknot Home – Ereigniskatalog der Verbindungen (Home Phase 08)

> Stand 13.12.2026. Gehört zu [HOME_CONNECTION_ENGINE.md](HOME_CONNECTION_ENGINE.md). Ein „Ereignis“ ist hier ein
> Vorgang, der eine Verbindung anlegt, nachzieht oder trennt – es gibt **keinen Ereignisbus**: Klicks rufen den Dienst
> direkt auf, Änderungen an Quellen kommen über Django-Signale (`connections/signals.py`).

## 1. Verlaufseinträge (`HomeLinkEvent.action`)

| Aktion | Bedeutung | Gespeichert |
|---|---|---|
| `CREATE` | Ziel hier neu angelegt (Buchung, Termin, Aufgabe) | Art, Quelle-ID, Ziel-ID, Zeit, Person |
| `LINK` | mit Vorhandenem verknüpft (Buchung) | dito |
| `UPDATE` | Ziel nachgezogen (Termin, Aufgabe) | dito |
| `DIVERGED` | Ziel von Hand geändert – nicht nachgezogen | dito |
| `DONE` | Quelle erledigt (einmalige Wartung) | dito |
| `SOURCE_ARCHIVED` / `SOURCE_RESTORED` | Quelle archiviert / zurückgeholt | dito |
| `SOURCE_GONE` / `TARGET_GONE` | Quelle / Ziel gelöscht | dito |
| `UNLINK` | getrennt | dito |
| `FAILED` | Nachziehen fehlgeschlagen | dito |

Keine Beträge, Namen oder Texte im Verlauf. Die Übernahme in den Vorrat (2) und Vorschläge (3) brauchen keinen
eigenen Verlauf: die Bewegungshistorie des Vorrats (`StockOperation`, Herkunft `einkauf`) und der Listeneintrag
(`source`, `added_by`) sind der Nachweis.

## 2. Katalog

| Ereignis | Quelle | Wirkung | Verlauf |
|---|---|---|---|
| Einkauf gebucht | Klick „Buchen“ | `Transaction` (SHOPPING) + `ShoppingTrip.transaction`, `transaction_linked_at` | `SHOPPING_FINANCE` · `CREATE` |
| Einkauf verknüpft | Klick „Das ist sie“ | nur `ShoppingTrip.transaction` | `LINK` |
| Einkauf getrennt | Klick „Zurücknehmen/Lösen“ | hier angelegte Buchung in den Papierkorb, sonst nur getrennt | `UNLINK` |
| Buchung in Finanzen gelöscht | Finanzen | gilt als „nicht gebucht“, neu buchen möglich | – |
| Artikel übernommen | Klick „übernehmen“ | `pantry.add_stock` (Herkunft `einkauf`, `origin_ref` = Artikel-UID bzw. `UID:n` nach Storno) | Bewegungshistorie |
| Übernahme zurückgenommen | Klick „Zurücknehmen“ | `pantry.reverse` (Storno) | Bewegungshistorie |
| Vorschlag eingetragen | Klick „eintragen“ | `ShoppingItem` (`source=vorrat`, `pantry_product`) | Listeneintrag |
| Bestand fällt unter Minimum | Verbrauch/Entsorgung/Korrektur/Storno, Übergang „ok“ → niedrig/leer | nur mit Automatik: `ShoppingItem` (`source=vorrat_auto`), nie doppelt | Listeneintrag |
| Anschaffung gebucht / verknüpft / getrennt | Klick | `Transaction` (ASSET) bzw. vorhandene; `AssetPurchaseBooking`; Engine-Verbindung `FUNDED_BY` | `ASSET_FINANCE` · `CREATE`/`LINK`/`UNLINK` |
| Gerät gelöscht | Haushalt | `AssetPurchaseBooking` weg, Buchung bleibt | – |
| Wartung eingetragen | Klick | `PersonalEvent` (ganztägig) + `MaintenanceEventLink` + `SCHEDULED_AS` | `MAINTENANCE_PLANNER` · `CREATE` |
| Wartung verschoben/erledigt/zurückgenommen | `MaintenancePlan` gespeichert | Termin auf `next_due`, wenn nicht von Hand verschoben | `UPDATE` oder `DIVERGED` |
| Einmalige Wartung erledigt | dito | Status `DONE`, Termin bleibt | `DONE` |
| Gerät/Plan archiviert, zurückgeholt | dito | Status `SOURCE_ARCHIVED` / `ACTIVE` | `SOURCE_ARCHIVED` / `SOURCE_RESTORED` |
| Termin im Planner gelöscht | Organisation | Status `EVENT_DELETED`, „Neu eintragen“ | `TARGET_GONE` |
| Planner-Fehler beim Nachziehen | Ausnahme im Zieldienst | Status `FAILED`, Wartung bleibt gespeichert | `FAILED` |
| Reisevorbereitung angelegt | Klick | `Task` je Vorlage + `TripHomeTask` + `AFFECTS` | `TRIP_HOME` · `CREATE` |
| Reise verschoben | `Trip` gespeichert | unberührte offene Aufgaben um die Verschiebung nachziehen (nie vor heute) | `UPDATE` |
| Reise abgesagt | `Trip` gespeichert | nichts ändert sich; die Reise zeigt „Was hängt an dieser Reise?“ (Travel TC7) | – |
| Absage: Einkaufseinträge gelöscht (Travel TC7) | Klick mit Rückfrage | offene `ShoppingItem` der Reise gelöscht, Zuordnung weg; Gekauftes bleibt | `TRIP_SHOPPING` · `UNLINK` |
| Aufgaben entfernt | Klick | offene Aufgaben archiviert, Verknüpfung weg | `UNLINK` |
| Reise / Aufgabe gelöscht | Reisen / Haushalt | Verknüpfung weg, andere Seite bleibt | `SOURCE_GONE` / `TARGET_GONE` |
| Packliste → Einkaufsliste (Travel TC5) | Klick „Auf Einkaufsliste“ | `ShoppingItem` je markiertem Punkt + `TripShoppingItem` | `TRIP_SHOPPING` · `CREATE` |
| Eintrag abgehakt / Haken zurück | `ShoppingItem` gespeichert | Reise zeigt „Gekauft“ / wieder „Auf der Einkaufsliste“ | `DONE` / `UPDATE` |
| Einkauf abgeschlossen (abgehakt entfernt) | `ShoppingItem` gelöscht | bleibt „Gekauft“ | – |
| Offener Eintrag / Packlisten-Punkt gelöscht | Haushalt / Reisen | Zuordnung weg, Eintrag bzw. Punkt bleibt | `TARGET_GONE` / `SOURCE_GONE` |
