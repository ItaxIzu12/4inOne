# Lumiknot Travel — Bedrohungsmodell

Stand 04.12.2026 · verbindlich. Was wir schützen, vor wem, wie (STRIDE) und welche Risiken bewusst bleiben. Details:
`TRAVEL_SECURITY_MODEL.md` (Rechte), `TRAVEL_DOCUMENT_SECURITY.md` (Dateien), `TRAVEL_PRIVACY_CONCEPT.md`
(Datenschutz).

Kennzeichnung: ✅ umgesetzt und getestet · ⚠️ teilweise · ❌ nicht umgesetzt.

---

## 1. Schützenswerte Werte

| Wert | warum |
|---|---|
| Ausweis- und Visum-Scans | Identitätsdiebstahl |
| Buchungsnummern, Bordkarten-Codes | Zugriff auf die Buchung beim Anbieter (umbuchen, stornieren, einchecken) |
| Reisezeitraum und Unterkunft | verrät, wann eine Wohnung leer steht und wo sich jemand aufhält |
| übrige Dokumente, Fotos, Ausgaben | Privatsphäre |
| Verfügbarkeit des Servers | Speicher und CPU (Dateiverarbeitung) |
| Schlüssel (`SECRET_KEY`, Dokument- und Bordkarten-Schlüssel) | entschlüsseln alles Verschlüsselte |

## 2. Angreifer

| Angreifer | Fähigkeiten |
|---|---|
| fremde angemeldete Person | gültiges Konto, rät IDs, manipuliert Requests |
| Mitreisende:r mit `VIEWER`/`EDITOR` | sieht die Reise, versucht mehr zu sehen oder zu ändern |
| ehemalige:r Teilnehmende:r | kennt alte IDs |
| präparierte Datei | PDF, Office-Datei, Wallet-Datei oder Bild mit Schadinhalt oder Bombe |
| Gerätezugriff | geteiltes, verlorenes oder ungesperrtes Gerät |
| Betrieb/Backup-Leck | Zugriff auf Volume, Datenbank-Dump oder Logs |
| Netzwerk | Mitlesen, Manipulation unterwegs |

## 3. Bedrohungen (STRIDE)

| # | Kategorie | Bedrohung | Gegenmaßnahme | Stand |
|---|---|---|---|---|
| T1 | Spoofing | fremde Sitzung übernehmen | HTTPS, sichere Cookies, HSTS, CSRF-Schutz | ✅ |
| T2 | Spoofing | `owner`/`created_by` im Request fälschen | Felder serverseitig gesetzt, Eingabe ignoriert | ✅ |
| T3 | Tampering | fremde Reise, Ausgabe, Bordkarte über ID ändern (IDOR) | sichtbarkeitsgefilterte Abfragen, 404 | ✅ `test_security.py` |
| T4 | Tampering | Rolle hochstufen, als `VIEWER` schreiben | Rollenprüfung, `TripContentAccessPermission` | ✅ |
| T5 | Tampering | Verknüpfung auf fremdes Objekt anlegen | Connection Engine prüft beide Enden | ✅ |
| T6 | Tampering | Path Traversal über Dateinamen | zufälliger Speichername, bereinigter Anzeigename | ✅ |
| T7 | Repudiation | Änderungen nicht nachvollziehbar | `created_by`, Zeitstempel; kein vollständiges Änderungsprotokoll je Feld | ⚠️ |
| T8 | Information Disclosure | fremde Reise/Dokumente sehen oder herunterladen | Abfrage, 404, Ausweis nie teilbar | ✅ |
| T9 | Information Disclosure | ID-Existenz erraten (403 vs. 404) | Unsichtbar = 404 | ✅ |
| T10 | Information Disclosure | Buchungsnummer in Antworten, Logs, Fehlern | verschlüsselt, `reference_hint`, Log-Test, generische 500er | ✅ |
| T11 | Information Disclosure | Volume- oder Dump-Leck | Ausweis/Visum, Buchungsnummer, Bordkarte verschlüsselt; Backup mit `age` | ⚠️ übrige Dateien und DB im Klartext |
| T12 | Information Disclosure | Schlüssel aus `SECRET_KEY` abgeleitet – ein Leck öffnet Sitzungen **und** Dokumente | eigene Schlüssel möglich, `check --deploy` warnt (`4inone.W004`) | ⚠️ in den Anleitungen genannt, Setzen ist Betriebssache |
| T13 | Information Disclosure | Gerät verloren: Offline-Daten, Bordkarten-Code | Offline nur auf Wunsch, Ausweis nur nach Bestätigung, Ablauf, Löschen beim Abmelden | ⚠️ Schutz nur durch die Gerätesperre |
| T14 | Information Disclosure | Suchtext an externen Ortsdienst ohne Zustimmung | Opt-in je Person (D41), Proxy ohne IP/Konto, abschaltbar | ✅ seit 04.12.2026 |
| T15 | Information Disclosure | Standort im Foto (EXIF) | Neukodierung ohne Metadaten | ✅ |
| T16 | Information Disclosure | Antworten im Browser-/Proxy-Cache | `Cache-Control: no-store` | ✅ |
| T17 | Information Disclosure | ehemalige Teilnehmende behalten Zugriff | Zugriff aus der Teilnahme, sofort weg; ihre geteilten Dokumente werden privat, Offline-Kopien verschwinden beim nächsten Laden | ✅ erweitert 27.12.2026 |
| T18 | Information Disclosure | Dateien bleiben nach Löschung liegen | Löschen nach Commit, auch bei Kontolöschung | ✅ seit 04.12.2026; ⚠️ Altbestand |
| T19 | Denial of Service | Zip-Bombe, Dekompressionsbombe, riesiges PDF | Größen-, Eintrags-, Verhältnis-, Pixel-, Seitenlimits | ✅ |
| T20 | Denial of Service | 25-stellige ID → 500 (bigint-Überlauf) | ID-Konverter 1–18 Ziffern; NUL-Zeichen, übergroße Zahlen und verformte Bordkarten-Dateien ergeben 400 | ✅ seit 04.12. bzw. 27.12.2026 |
| T21 | Denial of Service | Massen-Uploads, Speicher füllen | Kontingent 250 MB, Schreib- und Upload-Limits | ✅ |
| T22 | Denial of Service | Massen-Downloads | kein eigenes Limit, nur eigene Dateien | ⚠️ |
| T23 | Elevation of Privilege | PDF mit Skript/Launch/eingebetteter Datei | Ablehnung aktiver PDF-Inhalte | ⚠️ heuristisch (§ 4) |
| T24 | Elevation of Privilege | HTML/SVG als Dokument → XSS beim Öffnen | nur PDF/Bild, Typ am Inhalt, `nosniff` | ✅ |
| T25 | Elevation of Privilege | Lücke in Pillow/pdfium | Limits, `pip-audit` in der CI | ⚠️ kein Virenscanner, keine automatischen Updates |
| T26 | Elevation of Privilege | Schadcode für Programme der herunterladenden Person | – | ❌ kein Virenscanner |

## 4. Restrisiken und offene Punkte

Vollständige Liste mit Einstufung seit 27.12.2026: `TRAVEL_SECURITY_FINDINGS.md` § 2.

| Punkt | Bewertung | nächster Schritt |
|---|---|---|
| eigene Schlüssel im Betrieb (T12) | mittel | `TRAVEL_DOCUMENT_KEYS`, `BOARDING_PASS_KEYS` auf dem Server setzen (Anleitungen seit 27.12.2026 ergänzt) |
| Klartext-Dateien und Datenbank auf dem Server (T11) | mittel | Plattenverschlüsselung im Betrieb prüfen; Verschlüsselung aller Dokumente wäre eine Datenmigration (Freigabe) |
| PDF-Prüfung heuristisch (T23) | niedrig bis mittel | echter PDF-Parser oder Virenscanner (neue Abhängigkeit/Infrastruktur, Freigabe) |
| kein Virenscanner, keine Quarantäne (T25, T26) | mittel | ClamAV als eigener Dienst (Freigabe) |
| verwaiste Dateien aus Kontolöschungen vor dem 04.12.2026 (T18) | niedrig | Aufräumbefehl mit Probelauf (Datenlöschung, Freigabe) |
| Offline-Daten unverschlüsselt (T13) | niedrig | bewusst; Hinweis in der Oberfläche bleibt |
| kein Feld-Änderungsprotokoll (T7) | niedrig | erst bei Bedarf |
| Downloads ohne Limit (T22) | niedrig | bei Bedarf eigenes Throttle |
