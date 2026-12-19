# Lumiknot Travel — Unterkünfte

Stand 05.12.2026 · verbindlich. Unterkünfte sind Buchungen der Art `STAY` (`TripBooking`). Ablauf:
`TRAVEL_PLANNING_SYSTEM.md`. API: `TRAVEL_API_REFERENCE.md` § 3. Dokumente: `TRAVEL_DOCUMENT_SECURITY.md`.

---

## 1. Was gespeichert wird

| Angabe | Feld | Hinweis |
|---|---|---|
| Name | `title` | Pflicht |
| Art | `stay_type` | Hotel, Ferienwohnung, Hostel, Ryokan, Privat, Sonstige – optional; nur bei `STAY`, sonst leert das Backend es |
| Adresse | `address` | frei, ohne Kartenanbieter |
| Check-in | `start_date`, `start_time`, `start_tz` | Uhrzeit optional („Check-in-Zeit fehlt“ als Lücke) |
| Check-out | `end_date`, `end_time` | Datum Pflicht; gleiche Zone wie der Check-in |
| Status | `status` | Geplant, Gebucht, Bestätigt, Storniert |
| Buchungsreferenz | `reference` → verschlüsselt, nur gekürzt lesbar | ganz nur für die Person, die sie eingetragen hat |
| Kontakt | `contact_phone`, `contact_email` | optional; E-Mail wird geprüft; in der Ansicht als `tel:`/`mailto:`-Link |
| Stornofrist | `free_cancellation_until` | erscheint in „Noch zu klären“ und den Hinweisen |
| Kosten | `cost_amount`, `cost_currency` | optional |
| Dokumente | `TravelDocument.booking` | Bestätigung, Rechnung … (§ 3) |
| Sichtbarkeit | `visibility` | für Mitreisende oder nur ich |

Mehrere Unterkünfte je Reise sind normal (Rundreise, Ryokan + Stadthotel); jede erscheint mit eigenem Check-in und
Check-out im Ablauf. Überschneiden sich zwei Aufenthalte, warnt der Buchungsdialog nur bei gleicher Art und gleichem
Tag (mögliche Dublette) – zwei Zimmer sind erlaubt.

## 2. Aufenthaltsdauer

`shared/planning-logic.ts › stayNights` zählt die **Kalendertage zwischen Check-in- und Check-out-Datum** (Ortszeit),
nie aus Uhrzeiten oder UTC – so stimmt die Zahl auch bei Zeitumstellung und über Monatsgrenzen. Anzeige:
„3 Nächte (Mo., 11. Aug. – Do., 14. Aug.)“, gleicher Tag = „Tagesaufenthalt“. Check-out am selben Tag vor dem
Check-in lehnen Backend (`400 {"end_time"}`) und Dialog ab.

## 3. Dokumente zur Unterkunft

- In der Buchungsansicht hat jede Buchung „+ Dokument“: der Dokumentdialog öffnet mit Reise und Buchung vorausgewählt.
  Im Dokumentdialog selbst gibt es „Gehört zur Buchung“ (nur Buchungen der gewählten Reise).
- Zugeordnete Dokumente stehen als Chips unter der Buchung und öffnen den Dokumentdialog.
- Backend: `TravelDocument.booking` (`SET_NULL` – Buchung gelöscht, Dokument bleibt). Die Buchung muss zur selben Reise
  gehören und für die Person sichtbar sein (keine „Nur ich“-Buchung anderer), sonst `400 {"booking"}`. Die
  Sichtbarkeit des Dokuments bleibt seine eigene (privat oder für Mitreisende).

## 4. Ansicht (Reiter Buchungen)

Name · Art · Status · „Nur ich“; Zeitraum mit Ortszeiten; Nächte; Kontakt-Links; Anbieter · Adresse · Kosten;
Buchungsnummer gekürzt mit „Anzeigen“; Dokument-Chips; Lücken („Adresse fehlt“, „Buchungsnummer fehlt“). Bilder sind
nicht nötig und verdrängen nichts.

## 5. Bestehende Freitext-Unterkunft

Die ältere Freitext-Unterkunft an der Reise (`Trip.accommodation`) bleibt lesbar und lässt sich mit „In Buchung
umwandeln“ übernehmen (E4) – nichts wird still migriert.
