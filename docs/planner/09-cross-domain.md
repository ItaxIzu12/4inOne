# Planner Phase 09 – Cross-Domain Connection Engine

Stand 17.12.2026. Auftrag: „Veyora Planner – Phase 09: Cross-Domain Connection Engine“ (der Produktname bleibt
**Lumiknot**, `docs/BRAND_GOVERNANCE.md`). Baut auf `09-time-coordination.md` (Fristen aus Projekte & Ziele, 11.12.)
und `docs/CONNECTION_ENGINE.md` auf. Es gibt **keine zweite Connection Engine**: alles Neue ist eine Erweiterung von
`backend/connections/` (abgeleitete Verbindungen `auto_links.py`, Paare `registry.py`, Wartung → Planner
`maintenance_planner.py`).

**Annahmen (ohne Rückfrage, weil eindeutig):**

- Der Bestand deckt den größten Teil des Auftrags schon ab (Bestandsaufnahme § 1). Gebaut wurden nur die Lücken (§ 2).
- „Verknüpfte Ereignisse ausblenden“ heißt: nur die Anzeige im eigenen Kalender, je Eintrag, rückgängig zu machen. Die
  Quelle und die Verbindung bleiben (Pausieren der ganzen Verbindung gab es schon, an der Quelle).
- Ein Klick auf einen verknüpften Eintrag öffnet jetzt zuerst den **Herkunftsdialog** (vorher: sofort in die Quelle).
  Ein Schritt mehr, dafür sieht man Herkunft und Ortszeit und kann ausblenden.
- Keine asynchrone Verarbeitung, keine Ereignis-Warteschlange: abgeleitete Einträge werden bei jedem Lesen berechnet,
  Home-Verbindungen laufen synchron in der Transaktion der Quelle (Signal). Damit entfallen verspätete, doppelte und
  ungeordnete Ereignisse als Fehlerklasse (§ 5).
- Keine KI, keine externen Dienste (§ 8).

## 1. Bestandsaufnahme (Audit, 17.12.2026)

| Auftrag | Schon vorhanden (Ort) | Lücke |
| --- | --- | --- |
| Zahlungsfristen | `PAYMENT_CALENDAR` (Finance V1): offene/bestätigte Vorkommen verbundener Regeln | – |
| Vertragskündigung | `CONTRACT_REMINDER`: „Kündigen bis“, „Kündigung vorbereiten“, „Vertragsende“ | **Verlängerung** fehlte |
| Finanzielle Zieldaten | `SAVINGS_REMINDER` (Sparziel), Fristen aus Projekte & Ziele (Phase 09, 11.12.) | – |
| Haushaltsaufgaben, Routinen | `HOUSEHOLD_TASKS` (dieselbe Aufgabe in Organisation › Aufgaben, Erledigen in der Quelle) | – |
| Wartungstermine | `DEVICE_MAINTENANCE` (früheste offene Wartung, Spiegel aus den Wartungsplänen), Wartung → Planner als echter Termin mit Status (`MaintenanceEventLink`, Home Phase 08) | **Garantieende** fehlte |
| Flug, Check-in, Hotel, Aktivitäten | `TRIP_CALENDAR` (Zeitraum, Stornofristen), `TRIP_ITINERARY` (Programmpunkte, Buchungsmomente: Abflug, Check-in öffnet, Check-in/-out, Mietwagen) | **Zeitzone**: Tag nach Server-Zeit statt Ortszeit; Zone nicht im Eintrag |
| Fristen für Reisedokumente | nur in Reisen und „Heute“ | **im Kalender** fehlte |
| Planner-intern | Aufgabe ↔ Zeitblock (Phase 06), Projekt ↔ Aufgaben/Meilensteine, Ziel ↔ Projekte und Erfolgskriterien (Phase 08), Notiz ↔ Ressourcen (`NOTE`-Paare), Erinnerung ↔ Quelle (`Reminder` am Termin/an der Aufgabe) | – |
| Ein-/Ausschalten | `AutoLink` aktiv/pausiert/aufgehoben je Quelle und Art | – |
| Nach Bereich filtern | Herkunft „Aus Bereichen“ (alle drei zusammen) | **je Bereich** fehlte |
| Herkunft sehen, zur Quelle | Marke („Aus Haushalt › Vertrag“), Klick → Quelle | **Herkunftsdialog** fehlte |
| Ausblenden ohne Löschen | – | **fehlte** |
| Konsistenzprüfung, Wiederherstellung | `prune_connections` (nur `Connection`) | **AutoLinks, Ausgeblendetes, Wartungstermine** fehlten |

## 2. Was dazukommt

| Teil | Verhalten |
| --- | --- |
| Vertragsverlängerung | Ein laufender Vertrag mit automatischer Verlängerung zeigt am eingetragenen Laufzeitende „Verlängert sich: ‹Vertrag›“ (`contract-renew:<id>`, Art `CONTRACT_REMINDER`). Gekündigt, beendet, ohne Verlängerung oder Ende vorbei → nichts. Kein Betrag (Datensparsamkeit). |
| Garantieende | Ein Gerät mit eingetragener Herstellergarantie zeigt „Garantie endet: ‹Gerät›“ (`warranty:<id>`, Art `DEVICE_MAINTENANCE`); ausgemustert → nichts. |
| Reisedokumente | Zu Reisen im Kalender: „Läuft ab: ‹Dokument›“ am Ablaufdatum und, falls eingetragen, „Erneuern: …“ am Erinnerungstag (`document:<id>`, `document-remind:<id>`, Art `TRIP_CALENDAR`). Nur eigene Dokumente, auch wenn sie für Mitreisende freigegeben sind. Abgesagte Reise → nichts. |
| Ortszeit | Buchungsmomente und Programmpunkte stehen am **Tag des Ortes** (Abflug 00:30 in Tokio steht am Tokioter Datum). Jeder Eintrag trägt `timezone` (IANA); der Herkunftsdialog zeigt „Fr., 21. Dez., 00:30 Uhr Ortszeit (Asia/Tokyo)“, wenn die Zone von der des Geräts abweicht. Ältere Einträge ohne Zone werden nie still umgerechnet. |
| Herkunftsdialog | Klick auf einen verknüpften Eintrag (Kalender, Agenda, Übersicht): Bereichssymbol in Bereichsfarbe, Marke, Titel, Wann/Am Ort/Wo/Quelle, Hinweis „Ändern, absagen oder löschen geht dort“, Knöpfe **„In ‹Bereich› öffnen“** und **„Im Kalender ausblenden“**. |
| Ausblenden | Nur im eigenen Kalender, je Eintrag. Filter › **„Ausgeblendet (n)“** listet sie im geladenen Zeitraum mit „Wieder zeigen“. Quelle und Verbindung bleiben; Pausieren/Fortsetzen der Verbindung behält die Wahl. |
| Filter je Bereich | Herkunft „Aus Finanzen“, „Aus Haushalt“, „Aus Reisen“ statt eines Chips „Aus Bereichen“. |
| Konsistenzprüfung | `manage.py check_connections [--fix]` (§ 6). |

## 3. Datenverantwortung

Grundregel: **Der Quellbereich bleibt Eigentümer.** Der Planner verweist oder projiziert nur.

| Art im Kalender/Planner | Eigentümer | Gespeichert im Planner? | Ändern/Löschen |
| --- | --- | --- | --- |
| Eigener Planner-Termin, Aufgabe, Zeitblock, Projekt, Meilenstein, Notiz | Organisation | ja (Original) | im Planner |
| Erinnerung (`Reminder`) | Organisation, hängt an Termin/Aufgabe | ja | im Planner; verschwindet mit dem Termin/der Aufgabe |
| Fristen aus Projekte & Ziele | Organisation (Projekt) | **nein**, bei jedem Lesen berechnet | am Projekt |
| Abgeleitete Einträge aus Finanzen, Haushalt, Reisen (`DerivedItem`) | der Quellbereich | **nein**, bei jedem Lesen berechnet | in der Quelle |
| Haushaltsaufgaben in Organisation › Aufgaben | Haushalt | nein (derselbe Datensatz) | Erledigen schreibt in die Haushalt-Aufgabe |
| Wartung als echter Termin (Home Phase 08) | Termin: Organisation; Wartung: Haushalt | Termin ja, Verbindung `MaintenanceEventLink` | Termin im Planner; Nachziehen nur Wartung → Termin |
| Manuelle Verknüpfung (`Connection`) | beide Seiten bleiben, wo sie sind | nur die Verknüpfung (Art + ID) | Aufheben löscht nur die Verknüpfung |
| Ausblenden (`HiddenDerivedItem`) | Person | nur Schlüssel + Quellreferenz, keine Inhalte | „Wieder zeigen“ |

Sensible Daten: Abgeleitete Einträge enthalten Titel und Datum, **nie Beträge** (Ausnahme: Finanzen › Geplant, dort
gehört der Betrag hin). Vertragsbeträge sieht nur, wer sie eingetragen hat (`haushalt.services.can_see_cost`).
Reisedokumente erinnern nur ihre Besitzerin. Protokolle (`AutoLinkEvent`, `HomeLinkEvent`) speichern nie Inhalte.

## 4. Referenzmodell

- **Stabile Quell-IDs:** Jede Verbindung nennt Art + Datenbank-ID der Quelle (`source_type`, `source_id`), nie Titel.
- **Eindeutige Schlüssel abgeleiteter Einträge:** `‹art›:‹id›[:‹datum›]`, z. B. `contract-renew:12`, `warranty:7`,
  `booking-in:42`, `booking-checkin:42`, `trip-event:5`, `document:3`, `payment:7:2026-12-01` (je Vorkommen). Innerhalb
  einer Antwort eindeutig (Test), über Abrufe stabil, solange die Quelle besteht.
- **Eindeutigkeit in der Datenbank:** `unique_auto_link` (Person, Art, Quelle), `unique_hidden_derived_item`
  (Person, Schlüssel), `Connection`-Paar eindeutig, `MaintenanceEventLink` je Person und Wartungsplan einer.
- **Planner-intern** dieselbe Logik: Fremdschlüssel innerhalb von Organisation (Aufgabe → Projekt/Meilenstein,
  Zeitblock → Aufgabe, Projekt → Ziel, Erinnerung → Termin/Aufgabe), über Bereichsgrenzen nur `Connection` bzw.
  `AutoLink` ohne Fremdschlüssel (Aufräumen über Signale).
- **Zyklen:** Abgeleitete Einträge sind nur lesbar und erzeugen nichts – ein Kreis ist nicht möglich. Wartung →
  Termin wirkt nur in diese Richtung (ein Termin ändert nie die Wartung). Ein Ziel kann kein Ziel haben, ein Projekt
  nicht sich selbst (`planner_serializers._validate_goal`). `Connection` erlaubt nur die Paare aus `ALLOWED_PAIRS`
  (keine Art mit sich selbst).

## 5. Ereignisflüsse

| Ereignis an der Quelle | Wirkung | Mechanismus |
| --- | --- | --- |
| angelegt / geändert (Datum, Zeit, Zone, Status) | beim nächsten Lesen neu berechnet | `auto_links.calendar_items` |
| abgesagt (Reise), storniert (Buchung), gekündigt/beendet (Vertrag), ausgemustert (Gerät), übersprungen (Zahlung) | erscheint nicht mehr | Regeln in `auto_links.py` / `booking_moments.visible_bookings` |
| gelöscht | Verbindungen weg (Protokoll „Quelle gelöscht“), Ausgeblendetes dieser Quelle weg | `signals.py` → `remove_for_source` |
| Zugang verloren (Haushalt verlassen, aus Reise entfernt) | sofort nichts mehr sichtbar | Sichtbarkeitsprüfung bei jedem Lesen (`_visible_sources`) |
| Wartung verschoben/erledigt/archiviert | echter Termin nachgezogen bzw. Status | `maintenance_planner.py` (synchron, Sicherungspunkt je Termin) |
| Verbindung pausiert / fortgesetzt / aufgehoben | nichts / wieder sichtbar / Zeile weg; Ausblenden bleibt | `AutoLink.status` |
| Eintrag ausgeblendet / wieder gezeigt | nur die eigene Anzeige | `HiddenDerivedItem` |

**Idempotenz und Duplikate:** Verbinden zweimal = eine Zeile (Constraint + `IntegrityError` abgefangen); Ausblenden
zweimal = 200 mit derselben Zeile; Wieder zeigen zweimal = 204. Abgeleitete Einträge können sich nicht verdoppeln,
weil sie nicht gespeichert sind. Programmpunkte, die schon als verknüpfter eigener Termin existieren, erscheinen nicht
ein zweites Mal (`_linked_event_keys`).

**Fehler und Wiederholung:** Lesen ist nebenwirkungsfrei und darf beliebig wiederholt werden. Schreiben (Verbinden,
Ausblenden) läuft in `transaction.atomic`; ein Fehler lässt nichts halb zurück. Fehler im Nachziehen eines
Wartungstermins setzen `FAILED` („Erneut abgleichen“), die Wartung selbst bleibt gespeichert. Im Kalender bleibt ein
Fehler beim Laden der abgeleiteten Einträge still – eigene Termine funktionieren weiter.

**Rechte:** Jede Quelle wird bei jedem Lesen gegen ihre eigene Regel geprüft (`registry.py`). Ausblenden geht nur für
einen Eintrag, den die Person an dem genannten Tag wirklich sieht (sonst 404, nichts über fremde Quellen erfragbar);
Quelle und ID der Zeile stammen aus dem berechneten Eintrag, nie aus der Anfrage.

## 6. Konsistenzprüfung und Wiederherstellung

`backend/connections/consistency.py`, Aufruf `manage.py check_connections` (zählt) bzw. `--fix` (repariert):

| Prüfung | Reparatur |
| --- | --- |
| `Connection` ohne Objekt | löschen (wie `prune_connections`) |
| `AutoLink` ohne Quelle | löschen, Protokoll „Quelle gelöscht“ |
| `HiddenDerivedItem` ohne Quelle | löschen |
| `MaintenanceEventLink` aktiv, Termin fehlt | Status „Termin gelöscht“ wie beim Löschen im Planner („Neu eintragen“ wird angeboten) |

Reste entstehen nur an den Signalen vorbei (Raw-SQL, Importe, direkte Eingriffe). Quelldaten der Bereiche werden nie
verändert; zweimal laufen lassen ändert nichts mehr. Empfehlung für den Betrieb: wie `prune_connections` gelegentlich
oder nach Datenimporten – ein Zeitplan ist nicht eingerichtet (keine neue Infrastruktur ohne Auftrag).

## 7. Backend

| Änderung | Datei | Test |
| --- | --- | --- |
| `HiddenDerivedItem` (Person, Schlüssel, Quellreferenz), Migration `connections 0013` | `connections/models.py` | `test_planner_cross_domain.py` |
| Verlängerung, Garantieende, Reisedokumente, Ortszeit, `timezone` im Eintrag, `hidden`-Feld | `connections/auto_links.py`, `reisen/booking_moments.py` (`place_day`, `Moment.timezone`) | dito |
| `GET auto/calendar/?hidden=1` (mit Ausgeblendetem, `Cache-Control: no-store`), `POST auto/hidden/ {key, date}`, `DELETE auto/hidden/?key=` | `connections/views.py`, `urls.py` | dito |
| Aufräumen beim Löschen der Quelle | `auto_links.remove_for_source` | dito |
| Konsistenzprüfung | `connections/consistency.py`, `management/commands/check_connections.py` | dito |

## 8. Frontend

- `shared/features/connections/auto-links-api.service.ts`: `timezone`, `hidden`; `calendar(…, includeHidden)`,
  `hide`, `unhide`. Demo (`demo-auto-links-api.ts`): Ausblenden, Verlängerung, Garantieende wie der Server.
- `features/organization/shared/calendar-logic.ts`: Herkunft `finance` / `home` / `travel`, `AREA_INFO`, `areaOf`.
- `features/organization/calendar/org-source-sheet.*` (neu): Herkunftsdialog.
- `features/organization/calendar/org-calendar.*`: Bereichssymbol und -farbe an allen verknüpften Einträgen
  (Monat, Agenda), Filtergruppe „Ausgeblendet“.
- `features/organization/organization.*`: lädt mit Ausgeblendetem, trennt sie, Dialog, Aus-/Einblenden.

**Persönliche KI:** Nichts hängt von KI ab. Die Bausteine (berechnete Einträge mit stabilen Schlüsseln, Herkunft,
Ortszone) sind eine saubere Schnittstelle, die eine spätere, freigegebene Personal AI nur lesen müsste.

## 9. Design und Barrierefreiheit

Kein neues Token, keine neue Farbe, kein neues Symbol: Bereichsfarben `--finance-accent`, `--household-accent`,
`--travel-accent` (und `-soft` im Dialog), Symbole `finance`, `household`, `travel`, `eye-off`, `arrow`. Farbe nie allein:
jeder verknüpfte Eintrag hat Bereichssymbol **und** Marke als Text; die Filterchips heißen „Aus Finanzen/Haushalt/
Reisen“. Der Dialog nutzt `app-modal` (Fokus, Escape), Überschrift über `aria-labelledby`; Knöpfe 44 px hoch wie die
Seitenaktionen der Organisation (`.primary`/`.secondary`, im Dialog gekapselt). „Wieder zeigen“ trägt den Titel im zugänglichen Namen. axe ohne Verstöße bei
390/1440 px, hell und dunkel.

## 10. Tests (17.12.2026)

| Ebene | Datei | Inhalt |
| --- | --- | --- |
| Backend | `connections/tests/test_planner_cross_domain.py` (14) | Verlängerung folgt Quelle, kein Betrag; ohne Verlängerung nur Vertragsende; Garantie und Ausmusterung; Dokumente privat, Änderung/Absage/Löschen; Flug nach Mitternacht Ortszeit + Zeitänderung + Stornierung; Programmpunkt mit/ohne Zone; Ausblenden (Quelle bleibt, idempotent, zurücknehmen); nur Sichtbares ausblendbar (Fremde, falscher Tag, unbekannt, zu lang, kaputtes Datum, ohne Anmeldung); je Person; Pause/Fortsetzen behält Wahl; Quelle gelöscht räumt auf; wiederholtes Lesen gleich und eindeutig; Konsistenzprüfung findet und repariert vier Arten Reste, zweiter Lauf sauber |
| Unit | `calendar/org-source-sheet.spec.ts` (3), `shared/calendar-logic.spec.ts` (+1) | Dialog: Herkunft, Ortszeit, Aktionen, ohne Schlüssel kein Ausblenden; Filter je Bereich |
| E2E | `e2e/planner-cross-domain.spec.ts` (5), `connections-v2.spec.ts`, `planner-calendar.spec.ts` | Herkunft → Quelle, Ausblenden → „Ausgeblendet“ → Wieder zeigen, Filter je Bereich, Handy 390 px hell/dunkel mit axe |

## 11. Grenzen

- Ausblenden gilt je Eintrag; bei Zahlungen je **Vorkommen** (Schlüssel mit Datum) – eine ganze Zahlungsreihe blendet
  man über „Pausieren“ an der Quelle aus.
- Die Liste „Ausgeblendet“ zeigt nur den geladenen Kalenderzeitraum.
- Reisedokumente ohne Reise (z. B. Reisepass allgemein) erscheinen nicht im Kalender; sie haben keine Quelle, an die
  sich eine Verbindung hängen könnte. Sie bleiben in Reisen › Dokumente und „Heute“.
- `DEVICE_MAINTENANCE` zeigt die früheste offene Wartung eines Geräts, nicht jeden Wartungsplan einzeln; einzelne
  Wartungen gehören als echte Termine über „Wartung → Planner“ in den Kalender.
- Die Demo rechnet Buchungsmomente, Reisedokumente und Ortszeiten nicht nach (wie schon zuvor die Buchungen).
- Der Raster-/Monatskalender zeigt Uhrzeiten in der Zone des Geräts; die Ortszeit steht im Herkunftsdialog.
- Keine geplante Ausführung von `check_connections`.
