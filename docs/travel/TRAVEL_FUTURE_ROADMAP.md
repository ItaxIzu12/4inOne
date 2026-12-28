# Lumiknot Travel – Zukunfts-Roadmap

Stand 27.12.2026. Reihenfolge der Erweiterungen aus [`TRAVEL_FUTURE_INTEGRATIONS.md`](TRAVEL_FUTURE_INTEGRATIONS.md)
nach Nutzen, Risiko und Abhängigkeit. **Jede Stufe braucht eine eigene Freigabe.** Erinnerungen R1–R6 und
Connection-Erweiterungen TC1–TC7 sind gebaut. V1 ist geprüft
([`TRAVEL_FINAL_PRODUCT_AUDIT.md`](TRAVEL_FINAL_PRODUCT_AUDIT.md)); keine Stufe ab F1 ist begonnen. Regeln:
[`TRAVEL_EXTENSION_ARCHITECTURE.md`](TRAVEL_EXTENSION_ARCHITECTURE.md), KI: [`TRAVEL_AI_INTEGRATION.md`](TRAVEL_AI_INTEGRATION.md).

## 1. Leitlinie

Erst Funktionen ohne Außenanbindung, dann Anbindungen ohne Personendaten, dann Anbindungen mit Einwilligung, zuletzt
KI über den Personal AI Core. So bleibt Travel in jeder Stufe ohne die nächste vollständig nutzbar.

**Vor F1:** zuerst die Release-Blocker B1–B5 und der Gerätetest
([`TRAVEL_V1_RELEASE_CHECKLIST.md`](TRAVEL_V1_RELEASE_CHECKLIST.md)), danach die Vereinfachungen aus der
Abschlussprüfung § 8: Filter in „Entdecken“ zusammenfassen, Reiseübersicht kürzen, Screenreader-Durchgang. Kleine
Feldlücken (Passagiere, Zugnummer, Wagen/Platz) passen als additive Migration zu F1, „In Karten öffnen“ bleibt F2.

## 2. Stufen

| Stufe | Inhalt | Integration | Voraussetzung | Migration |
|---|---|---|---|---|
| **F0 ✓ 18.12.2026** | Erweiterungsarchitektur, Steckbriefe, KI-Regeln, Grenztest `reisen/test_extension_boundaries.py` | keine | – | nein |
| **F1** | Ohne Außenanbindung: Reisejournal (FI-11), „Auf diesem Gerät gespeichert“ für Offline-Dokumente (FI-10), Reisebegleiter-Ausbau der Reise-Startseite (FI-09), Abstimmung über Ideen (FI-08) | keine | Freigabe je Funktion (FI-E6) | Journal: ja, additiv (`reisen`) |
| **F2** | Anbindungen ohne Personendaten bzw. mit Klick als Zustimmung: „In Karten öffnen“ als Link (FI-05), Ortssuche in Unterkunft und Programmpunkten (FI-04, FI-E3) | Link; vorhandenes `core/places.py` | FI-E3, FI-E4 | nein |
| **F3** | Buchungsbestätigung hochladen und auslesen (FI-01 Stufe 1) | `integrations/ai` (`ocr`, `extract_document`) | erste KI-Fähigkeit (`../AI_INTEGRATION.md` § 10 Schritt B), Personal AI Core mit `/v1/capabilities`, EX-4 Herkunftsmerkmal | ja, additiv (`source`, `external_id`) |
| **F4** | Weitere KI-Fähigkeiten an ihrem Ort: Reisedokument erkennen (FI-12), Packliste ergänzen, Tagesplan aus Ideen (FI-13), Journal-Entwurf | `integrations/ai` | F3 erprobt; je Fähigkeit Katalog-Eintrag und Freigabe | nein |
| **F5** | Postfach-Abruf bzw. Weiterleitungsadresse für Buchungen (FI-01 Stufe 2) | `integrations/mail_import/` | F3 bewährt, FI-E1 | ja, additiv (Zugang verschlüsselt) |
| **F6** | Flugstatus (FI-02), Meilenprogramme (FI-07) | `integrations/flight_status/`, Profil | FI-E2, FI-E5, Anbieter und Kosten geklärt | je additiv |
| — | Flugpreisalarme (FI-03), Buchen in Lumiknot | – | nicht geplant | – |

## 3. Querschnitt je Stufe

- Tests nach [`TRAVEL_EXTENSION_ARCHITECTURE.md`](TRAVEL_EXTENSION_ARCHITECTURE.md) § 3 (aus, Ausfall, Zeitlimit,
  ungültige Antwort, Widerruf) und vollständige Suite mit ausgeschalteter Integration.
- Datenschutz: [`TRAVEL_PRIVACY_CONCEPT.md`](TRAVEL_PRIVACY_CONCEPT.md) § 3 vor dem ersten externen Aufruf ergänzen;
  Datenexport und Kontolöschung für neue Tabellen.
- Betrieb: kein neuer Container und keine Warteschlange ohne eigene Freigabe; Hintergrundabrufe im vorhandenen
  5-Minuten-Timer.
- Statuszeile in [`../reisen/REISEN_DEVELOPMENT_STATUS.md`](../reisen/REISEN_DEVELOPMENT_STATUS.md).

## 4. Offene Entscheidungen

FI-E1 bis FI-E6 in [`TRAVEL_FUTURE_INTEGRATIONS.md`](TRAVEL_FUTURE_INTEGRATIONS.md) § 3, EX-4 in
[`TRAVEL_EXTENSION_ARCHITECTURE.md`](TRAVEL_EXTENSION_ARCHITECTURE.md) § 5, erste KI-Fähigkeit in
[`../AI_INTEGRATION.md`](../AI_INTEGRATION.md) § 11.
