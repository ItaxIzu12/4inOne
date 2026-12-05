# Reisen – Sicherheit der Original-Bordkarten

Stand 05.12.2026. Ergänzt `TRAVEL_DOCUMENT_SECURITY.md`, `TRAVEL_SECURITY_MODEL.md` und `TRAVEL_THREAT_MODEL.md` für
den Original-Import (`TRAVEL_BOARDING_PASS_IMPORT.md`).

## 1. Schutzbedarf

Eine Bordkarte enthält Name und Buchungscode – bei vielen Airlines genügt das zum Umbuchen oder Stornieren. Das
Original ist deshalb so schutzbedürftig wie der Code selbst (bisher schon verschlüsselt, nur für die eigene Person).

## 2. Maßnahmen

| Bereich | Maßnahme | Ort |
|---|---|---|
| Zugriff | nur die eigene Person (`owner`), nur für Reisen, die sie sehen darf (`trips_visible_to`); Mitreisende und Fremde bekommen 404, auch für Zuordnen und Löschen | `boarding_views.py` |
| Zuordnung | nur sichtbare, nicht stornierte Flüge derselben Reise („Nur ich“-Flüge anderer sind unsichtbar) | `BoardingPassImportView`, `BoardingPassDetailView.patch` |
| Speicherung | Datei unverändert, **verschlüsselt** (Fernet, Schlüsselring `crypto.BOARDING`, `BOARDING_PASS_KEYS`), im privaten Speicher außerhalb von `MEDIA_ROOT`, zufälliger Speichername (`reisen/<owner>/bp-<uuid>`) | `BoardingPassFile`, `PrivateStorage` |
| Unversehrtheit | HMAC des Klartexts (`file_hash`) wird beim Download verglichen; abweichende oder unlesbare Datei → 410, nichts wird ausgeliefert | `BoardingPassOriginalView` |
| Download | `Cache-Control: no-store`, `X-Content-Type-Options: nosniff`, `Content-Security-Policy: default-src 'none'; sandbox`, `Referrer-Policy: no-referrer`; Wallet-Dateien immer als Anhang, PDF inline | `BoardingPassOriginalView` |
| Browser | Original wird per API mit Token als Blob geladen, nie über eine öffentliche URL; Blob-URL nach 60 s verworfen | `boarding-pass-more.ts` |
| Dateiprüfung | Größe vor dem Lesen, Typ am Inhalt **und** Endung, PDF ohne aktive Inhalte (auch in Objekt-Streams), ZIP: Einträge, entpackte Größe, Verhältnis, Pfade, Verschlüsselung; `pass.json` ≤ 512 KB; Bilder ≤ 40 MP; PDF höchstens 3 Seiten gerastert | `boarding_import.analyse`, `core/files.py`, `boarding.py` |
| Verarbeitung | nur lokal: zxing-cpp, pypdfium2, json; keine KI, kein externer Dienst, kein Netzwerkzugriff | `boarding.py` |
| Unbestätigtes | die Vorschau speichert nichts; abgelehnte Dateien landen nie im Speicher; schlägt das Speichern fehl, wird die bereits geschriebene Datei wieder gelöscht | `BoardingPassImportView._store` |
| Logs | kein Dateiname, kein Text, kein Code, kein Name in Logs; Dateien beim Aufräumen ohne Pfad gemeldet | `file_cleanup.py` |
| Missbrauch | Throttle `boarding_pass` (60/h je Person) für Vorschau, Import und alten Upload; höchstens 20 aktuelle Bordkarten je Reise; Originale zählen zum Reise-Kontingent (250 MB) | `BoardingPassWriteThrottle`, `documents.used_bytes` |
| Löschen | Original geht mit der letzten Bordkarte, die es trägt; mit der Reise (CASCADE) und dem Konto; Datei erst nach dem Commit entfernt | `file_cleanup._orphan_original`, `_cleanup('file')` |
| Aufbewahrung | `cleanup_expired`: Bordkarten 2 Tage nach Reiseende/Flugtag, Originale ohne Bordkarte und Originale abgelaufener Reisen | `core_hooks.cleanup_rules` |
| Export | Bordkarten-Angaben und Datei-Angaben ja; Code, `code_hash`, Datei und `file_hash` nicht | `datenexport/export.py` |
| Offline | Original nicht auf dem Gerät; nur der Code aktueller Karten (bestehend, beim Abmelden gelöscht) | `boarding-offline.ts` |

## 3. Geprüft durch Tests

`backend/reisen/test_boarding_import.py`: gültige PDF/Wallet-Dateien, Mehrsegment-Codes, beschädigte, leere, zu große,
getarnte und unzulässige Dateien, PDF mit JavaScript, Zip-Bombe, Wallet-Datei ohne Flug-Bordkarte, Buchungsbestätigung,
unlesbare Datei mit Pflicht zur Zuordnung, gleiche Datei, gleicher Code, neue Version, Mitreisende auf demselben Flug,
falsche Zuordnungen (andere Reise, storniert, „Nur ich“ anderer, unbekannt), Zugriff von Mitreisenden, Fremden und ohne
Anmeldung, Zugriff nach Verlassen der Reise, manipuliertes Original, Aufräumen mit Datei, Kontingent, Export.
`frontend/e2e-fullstack/bordkarte.spec.ts`: Import im Browser, Original Byte für Byte, Dublette.

## 4. Restrisiken

- Kein Virenscanner; PDFs werden nur auf aktive Inhalte geprüft und mit pypdfium2 gerastert (Bibliothek aktuell
  halten). Offen wie für alle Dokumente (`TRAVEL_THREAT_MODEL.md` § 4, O9).
- Schlüssel: ohne eigenes `BOARDING_PASS_KEYS` fällt der Schlüsselring auf `SECRET_KEY` zurück (O7).
- PDF-Betrachter des Geräts: Das Original wird im eingebauten Betrachter des Browsers geöffnet; aktive Inhalte sind
  vorher ausgeschlossen.
