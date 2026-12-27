# Lumiknot Travel – Erweiterungsarchitektur

Stand 18.12.2026. Wie Lumiknot Travel später um Außenanbindungen und KI ergänzt wird, **ohne** dass Reisen davon
abhängt. Gilt zusammen mit [`TRAVEL_MODULE_BOUNDARIES.md`](TRAVEL_MODULE_BOUNDARIES.md) (Grenzen),
[`TRAVEL_PRIVACY_CONCEPT.md`](TRAVEL_PRIVACY_CONCEPT.md) § 3 (externe Übertragungen) und der globalen
[`../AI_INTEGRATION.md`](../AI_INTEGRATION.md) (KI). Die einzelnen Kandidaten stehen in
[`TRAVEL_FUTURE_INTEGRATIONS.md`](TRAVEL_FUTURE_INTEGRATIONS.md), KI in
[`TRAVEL_AI_INTEGRATION.md`](TRAVEL_AI_INTEGRATION.md), die Reihenfolge in
[`TRAVEL_FUTURE_ROADMAP.md`](TRAVEL_FUTURE_ROADMAP.md).

## 1. Grundsatz

1. **Travel ist ohne jede optionale Integration vollständig nutzbar.** Jede Funktion hat einen Kernpfad aus eigenen
   Eingaben und festen Regeln (Buchung eintragen, Bordkarte per BCBP lesen, Kosten teilen, Erinnerungen). Eine
   Integration füllt höchstens vor, ergänzt oder benachrichtigt.
2. **Integrationen schreiben nie still.** Was von außen kommt, ist ein Vorschlag oder ein markierter Zusatz. In die
   Reise gelangt es nur über die bestehenden Serializer, Rechte und Bestätigung der Person
   (wie [`../AI_INTEGRATION.md`](../AI_INTEGRATION.md) § 1 Regel 2 und 3).
3. **Nur was gebraucht wird.** Ein Erweiterungspunkt entsteht mit der ersten Integration, die ihn nutzt, nicht
   vorher. Leere Adapter, ungenutzte Dienste oder ein allgemeines Plugin-System gibt es nicht.
4. **Ein Ort je Art.** Fachlogik bleibt in `backend/reisen/`. Anbieter-Code liegt in `backend/core/` (allgemeine
   Infrastruktur ohne Bereichswissen) oder `backend/integrations/<name>/` (austauschbarer, authentifizierter Dienst).
   KI läuft nur über den zentralen AI Service Adapter `backend/integrations/ai`.

## 2. Bestand: vorhandene Erweiterungspunkte

| Punkt | Ort | Muster, das neue Integrationen übernehmen |
|---|---|---|
| **AI Service Adapter** | `integrations/ai/` (`client.request`, `discovery`, `providers` Core/Mock, `capabilities`) | versionierte REST-Schnittstelle, Fähigkeiten-Abfrage `GET /v1/capabilities`, Mock-Provider, Fehlerarten, Sperre nach Fehlern, Standard aus (`AI_ENABLED=False`) |
| **Ortssuche** | `core/places.py` (Photon/OpenStreetMap) | Anbieter-URL als Einstellung (`PLACES_PROVIDER_URL`, leer = aus), Zeitlimit 3 s, Cache, **Einwilligung je Person** mit Widerruf (D41), eigene Orte als Grundlage |
| **Wechselkurse** | `core/fx.py` (EZB) | keine Nutzerdaten, Abruf im Hintergrund mit Sperre, Ergebnis in der Datenbank (`ExchangeRate`), Höchstalter, nie geraten |
| **Web Push** | `core/webpush.py`, `core/push_delivery.py` | optional (VAPID-Schlüssel), je Gerät eingeschaltet, Payload ohne Buchungsdaten |
| **Erinnerungen** | `reisen/reminders.py`, `reisen/push_reminders.py` (R1) | Glocke als Standard, Push zusätzlich; 5-Minuten-Lauf ohne neue Infrastruktur |
| **Hooks** | `core/registry.py` (`register`, Protokolle in `SIGNATURES`) | `core` ruft Bereiche nur über angemeldete Funktionen |
| **Connection Engine** | `connections/suggestions.py` (`RULES`), `connections/services.py` | Erkennen → Vorschlag → Bestätigen; Rechte vor Aktion |
| **Bordkarte** | `reisen/boarding*.py` | deterministisches Lesen (BCBP), Codes verschlüsselt (`reisen/crypto.py`) |
| **Dateien** | `core/files.prepare_upload`, Quarantäne, `reisen/documents.py` | Prüfung beim Hochladen, Verschlüsselung, Löschen ([`TRAVEL_DOCUMENT_SECURITY.md`](TRAVEL_DOCUMENT_SECURITY.md)) |
| **Offline** | PWA, `trip-offline-logic.ts`, `boarding-offline.ts` | nur auf Wunsch je Gerät und Reise, keine Buchungsnummern, Ablauf |
| **Datenexport, Kontolöschung** | `datenexport/export.py`, `CASCADE` | jede neue Tabelle mit Personenbezug kommt in den Export |

**Grenze, jetzt per Test gesichert (18.12.2026):** `reisen` und `connections` öffnen selbst keine Netzverbindung und
binden keine KI- oder OCR-Bibliothek ein (`reisen/test_extension_boundaries.py`). `urllib.parse` zum Zerlegen von
Adressen bleibt erlaubt.

## 3. Bauplan einer Außenanbindung

Jede künftige Integration erfüllt die folgenden Punkte, bevor sie freigegeben wird. Der Steckbrief steht in
[`TRAVEL_FUTURE_INTEGRATIONS.md`](TRAVEL_FUTURE_INTEGRATIONS.md).

| Thema | Regel |
|---|---|
| **Ort** | Allgemeiner Dienst ohne Bereichswissen und ohne Konto der Person → `core/<dienst>.py` (wie `fx`, `places`). Dienst mit Anbieterwahl, Zugangsdaten je Person oder eigenem Protokoll → `integrations/<dienst>/` mit `config.py`, `client.py`, `errors.py`, `fake.py` (wie `integrations/ai`). Reisen ruft nur eine fachliche Funktion auf (z. B. `flight_status(number, date) -> Status \| None`) |
| **Konfiguration** | Umgebungsvariablen in `config/settings.py` und `.env.example`: URL, Token oder `…_FILE` (Docker-Secret), Zeitlimit. **Leer heißt aus.** Kein Standardwert, der Daten an Dritte schickt, ohne dass Betreiber oder Person zugestimmt haben |
| **Feature Flags** | Kein Flag-Framework. Ein Schalter besteht aus zwei Ebenen: Betreiber (Einstellung gesetzt) **und** Person (Einwilligung in `core.UserPreference`, Standard aus, wenn Daten der Person das Haus verlassen). Die Oberfläche erfährt die Verfügbarkeit aus der Antwort der zuständigen Bereichs-API (Feld wie `available: false`), nicht aus einem globalen Flag-Endpunkt |
| **Capability-Ermittlung** | Betreiberseitig: `available()` je Dienst (Einstellung gesetzt, Sperre nicht aktiv). Bei Diensten mit Funktionsumfang wie dem AI Core: Abfrage beim Dienst (`GET /v1/capabilities`), zwischengespeichert; genutzt wird nur, was in der erwarteten Version angeboten wird |
| **Versionierung** | Externe API-Version fest in URL oder Header; intern ein eigenes, versioniertes Ergebnisformat (Dataclass bzw. DRF-Serializer), das Reisen sieht. Ein Anbieterwechsel ändert nur den Client |
| **Austauschbare Anbieter** | Erst bei einem zweiten echten Anbieter eine Auswahl-Einstellung (`<DIENST>_PROVIDER`) mit Protokoll-Klasse. Vorher ein Client, aber hinter der fachlichen Funktion, damit der Wechsel nur dort stattfindet |
| **Authentifizierung** | Dienst-Token nur im Backend, nie im Frontend, nie im Log. Zugangsdaten je Person (OAuth, IMAP) verschlüsselt mit eigenem Schlüsselring wie `reisen/crypto.py`, nur die nötigen Berechtigungen (lesen statt schreiben), Ablauf und Erneuerung im Client |
| **Zeitlimits** | Im Request synchron höchstens 3 s (Ortssuche) bis 8 s (KI); alles Längere als Management-Befehl im vorhandenen Timer (`deploy/systemd/*.timer`, `deploy/docker/run-task.sh`). Keine Warteschlange, bis ein Anwendungsfall sie nachweislich braucht |
| **Fehlerbehandlung** | Eigene Fehlerarten (`…Unavailable`, `…Timeout`, `…InvalidResponse`). Sperre nach wiederholten Fehlern (Cache-Schlüssel wie `core/fx.py`). Jeder Fehler endet in „kein Ergebnis“ und blockiert nie das Speichern. Keine Wiederholung im Request |
| **Datenschutz** | Nur das Nötigste senden (Suchtext statt Reise, Flugnummer + Datum statt Buchung). Keine Personendaten in URL-Parametern, wenn der Anbieter POST erlaubt. Logs nur Dienst, Dauer, Ergebnisart. Eintrag in [`TRAVEL_PRIVACY_CONCEPT.md`](TRAVEL_PRIVACY_CONCEPT.md) § 3 vor dem ersten Aufruf |
| **Deaktivieren und Widerrufen** | Betreiber: Einstellung leeren → kein Aufruf mehr, Oberfläche ohne Hinweis. Person: Schalter aus bzw. „Verbindung trennen“ → Zugangsdaten und noch nicht bestätigte Vorschläge sofort löschen, beim Anbieter widerrufen, soweit er das anbietet. Schon bestätigte Daten bleiben als eigene Daten der Person (mit Herkunftsmerkmal) |
| **Herkunft** | Übernommene Daten bekommen mit der ersten Import-Integration ein Herkunftsmerkmal (`source`, `external_id` für Abgleich ohne Doppelte), additiv migriert. Heute nicht vorhanden und bewusst nicht vorab angelegt |
| **Tests** | Fake-Server wie `integrations/ai/fake.py`; Tests für aus, nicht erreichbar, Zeitlimit, ungültige Antwort, Widerruf; alle bestehenden Tests laufen mit ausgeschalteter Integration grün |
| **Betrieb** | Self-Hosting und Docker: kein neuer Dienst-Container ohne Freigabe, Zugangsdaten als Docker-Secret, Ausfall des Anbieters ist kein Ausfall von Lumiknot |

## 4. Was in dieser Phase umgesetzt ist

| Umgesetzt | Warum |
|---|---|
| Grenztest `reisen/test_extension_boundaries.py` | Sichert die Kernaussage „Travel ohne Integrationen nutzbar“ und den Ort künftiger Anbieter, ohne Code auf Vorrat |
| Diese Doku und die drei Begleitdokumente | Entscheidungsgrundlage für jede spätere Integration |

**Bewusst nicht umgesetzt:** Anbieter-Schnittstellen für Flugstatus, Hotels, Karten oder Meilen, ein
Feature-Flag-System, ein Integrationsregister, ein `source`-Feld, neue KI-Fähigkeiten. Für keine davon gibt es heute
eine freigegebene Funktion, die sie nutzt. Wechselkurse, Ortssuche, Push und der AI Service Adapter sind schon da und
decken die Muster ab.

## 5. Entscheidungen

| Nr. | Entscheidung | Status |
|---|---|---|
| EX-1 | Kein Flag-Framework; Schalter = Betreiber-Einstellung + Einwilligung der Person | gilt |
| EX-2 | Anbieter-Code nur in `core/` oder `integrations/<name>/`, nie in `reisen/` | gilt, per Test gesichert |
| EX-3 | Integrationen liefern Vorschläge; Speichern nur über bestehende Serializer nach Bestätigung | gilt |
| EX-4 | Herkunftsmerkmal (`source`, `external_id`) erst mit der ersten Import-Integration | offen bis dahin |
| EX-5 | Austauschbarkeit über eine fachliche Funktion; Auswahl-Einstellung erst ab dem zweiten Anbieter | gilt |

Weitere, je Integration offene Entscheidungen: [`TRAVEL_FUTURE_INTEGRATIONS.md`](TRAVEL_FUTURE_INTEGRATIONS.md) § 3.
