# Lumiknot Travel — Datenschutzkonzept

Stand 04.12.2026 · verbindlich. Welche personenbezogenen Daten Reisen verarbeitet, wie sie geschützt, aufbewahrt und
gelöscht werden und was das Gerät offline speichert. Rechte und Zugriff: `TRAVEL_SECURITY_MODEL.md` · Dateien:
`TRAVEL_DOCUMENT_SECURITY.md`. Projektweit: `docs/SECURITY.md`, `docs/MONITORING.md`.

Kennzeichnung: ✅ umgesetzt und getestet · ⚠️ teilweise · ❌ nicht umgesetzt.

---

## 1. Datenkategorien

| Kategorie | Beispiele | Schutzbedarf | Schutz |
|---|---|---|---|
| Reiseplanung | Ziel, Zeitraum, Packliste, Aufgaben, Programm | mittel | Rechte je Reise |
| Buchungsnummern | PNR, Hotel-Buchungscode | **hoch** (Zugang zur Buchung beim Anbieter) | verschlüsselt (`crypto.BOARDING`), Antwort nur gekürzt (`reference_hint`), ganz nur für die Person, die sie eingetragen hat |
| Bordkarten-Codes | BCBP mit Name, PNR, Flug, Sitz | **hoch** | verschlüsselt, nur die eigene Person, Löschung 2 Tage nach dem Flug, Datei nie gespeichert |
| personenbezogene Flugdaten | Name auf der Bordkarte, Flugnummer, Sitz | hoch | nur in der eigenen Bordkarte; Flugbuchungen folgen der Buchungs-Sichtbarkeit |
| Originaldokumente | Ausweis-, Visum-Scan | **sehr hoch** | verschlüsselt, nie teilbar, offline nur nach ausdrücklicher Bestätigung |
| übrige Dokumente, Fotos | Versicherung, Hotelbestätigung, Ideenfoto | mittel bis hoch | privater Speicher, Fotos ohne EXIF/GPS |
| Bundesland (Profil) | freiwillig, für Feiertage bei den Urlaubstagen (E3) | niedrig | Nur für die Person selbst, nie für Mitreisende sichtbar; wird nirgendwohin gesendet; im Datenexport enthalten |
| Ausgaben | Beträge, wer bezahlt hat | mittel | Rechte je Reise; Heimatwährung anderer nie sichtbar |
| Mitreisende | Anzeigename, Rolle | niedrig | keine E-Mail-Adressen an andere |

## 2. Datensparsamkeit

| Regel | Stand |
|---|---|
| **Kein Ausweis nötig.** Ein Reisedokument geht ohne Datei (Name, Gültigkeit, Notiz); Ausweisnummern werden nicht abgefragt | ✅ |
| Bordkarten: nur der Code, nicht das Bild oder PDF | ✅ |
| Fotos ohne Metadaten (Standort, Kamera, Zeit) | ✅ |
| Ortssuche: nur mit Zustimmung (D41); dann nur der Suchtext über den Server (ohne IP und Konto), ab 3 Zeichen, 24 h im Cache. Reiseziel, Abreiseort und Unterkunft sind derzeit einfache Textfelder ohne Ortssuche | ✅ |
| Links in Ideen werden nie abgerufen | ✅ |
| Flughäfen und Zeitzonen lokal (`airportsdata`), kein Flug- oder Wetterdienst | ✅ |
| Personal AI Core, KI-Auswertung von Dokumenten | ❌ bewusst nicht (`AGENTS.md` § 2.5) |

## 3. Externe Übertragungen

| Ziel | was | Zustimmung | Stand |
|---|---|---|---|
| Ortsvorschläge (Photon/komoot, OpenStreetMap) | Suchtext beim Tippen in Ort-Feldern (derzeit Termine; in Reisen ausgeschaltet) | **ausdrücklich, je Person** (D41): Standard aus; das Ort-Feld fragt einmal („Orte weltweit vorschlagen“ / „Nur meine Orte“), Widerruf unter Einstellungen › Profil; betreiberseitig mit `PLACES_PROVIDER_URL=''` ganz abschaltbar | ✅ seit 04.12.2026, `core/test_places.py`, Full-Stack `ortssuche` |
| Wechselkurse (EZB) | nichts Personenbezogenes | – | ✅ |
| Web Push (Browser-Hersteller) | Titel und kurzer Text der Erinnerung, verschlüsselt (VAPID/RFC 8291) | ja, je Gerät eingeschaltet (E9) | ✅ |
| Fehlerberichte (Sentry, wenn konfiguriert) | technische Daten ohne Request-Body, Cookies, Query, Header außer Allowlist | Betreiberentscheidung | ✅ `monitoring/sentry.py` |
| Analytics | – | – | ✅ keine im Reisebereich |

## 4. Logs, Fehlermeldungen, Monitoring

| Regel | Stand |
|---|---|
| Kein Request-Body, keine Buchungsnummer, kein Barcode, kein Dateiname im Log | ✅ `test_sensitive_values_never_reach_the_log` (Bordkarte, Buchung, Ausweis, abgelehntes PDF) |
| 500er zeigen nur „Ein interner Fehler ist aufgetreten.“, Details nur im Log | ✅ `core/exception_handlers.py` |
| Sentry: `max_request_body_size='never'`, `scrub_event` entfernt Daten, Cookies, Query, Header | ✅ |
| Fehlermeldungen nennen nie fremde Objekte (404 statt 403) | ✅ |
| Aufräum-Warnungen ohne Speicherpfad (enthält die Konto-ID) | ✅ `reisen/file_cleanup.py` |

## 5. Aufbewahrung und Löschung

| Daten | Aufbewahrung | Löschung |
|---|---|---|
| Bordkarten | bis 2 Tage nach Reiseende bzw. Flugtag | automatisch (`cleanup_expired`, Timer 03:15) ✅ |
| Reisen, Inhalte, Dokumente, Ideen | bis die Person sie löscht | sofort samt Datei ✅ |
| Konto | – | alles der Person samt Dateien ✅ (Dateien seit 04.12.2026, „Nur ich“-Buchungen in Reisen anderer seit 27.12.2026); gemeinsame Reisen bleiben für die anderen bestehen, ohne die Person |
| Reise verlassen | eigene Dokumente und Ideen bleiben bei der Person, privat und ohne Verweis auf die Reise | ✅ seit 27.12.2026 (`TRAVEL_PRIVACY_REVIEW.md` § 3) |
| Offline-Kopien | Reise bis 1 Tag nach Ende, Bordkarten bis 1 Tag nach dem Flug | automatisch beim Lesen, alles beim Abmelden ✅; ohne Zugriff auf die Reise beim nächsten Laden mit Netz ✅ |
| Backups | 14 Tage (`KEEP_DAYS`), `age`-verschlüsselt, an einen zweiten Ort | gelöschte Daten verschwinden spätestens nach 14 Tagen aus den Backups ✅ (Betrieb) |
| verwaiste Dateien aus Kontolöschungen vor dem 04.12.2026 | – | ⚠️ kein Aufräumbefehl, Löschung nur nach Freigabe |
| Datenexport | auf Anfrage, mit entschlüsselten Dokumenten | ✅ `datenexport` |

## 6. Verschlüsselung und Schlüssel

| Ebene | Stand |
|---|---|
| Transport: HTTPS, HSTS, sichere Cookies | ✅ Produktion |
| ruhende Daten: Buchungsnummern, Bordkarten-Codes, Ausweis/Visum mit Fernet (AES-128-CBC + HMAC) | ✅ |
| ruhende Daten: übrige Dokumente, Fotos, Datenbank | ⚠️ im Klartext auf dem Server; Plattenverschlüsselung ist Betriebssache und **nicht geprüft** |
| Backups mit `age` verschlüsselt | ✅ Betrieb |
| Schlüssel: `BOARDING_PASS_KEYS`, `TRAVEL_DOCUMENT_KEYS` (erster verschlüsselt, weitere entschlüsseln – Rotation ohne Datenverlust) | ✅ Code |
| Ohne eigene Schlüssel wird aus `SECRET_KEY` abgeleitet; `deploy/docker/env.example` nennt die beiden Variablen nicht | ⚠️ Empfehlung: im Betrieb eigene Schlüssel setzen und getrennt vom Backup aufbewahren (Änderung an `deploy/` erst mit Freigabe) |
| Secrets nur über Umgebung, nie im Repository | ✅ `docs/SECURITY.md` |

## 7. PWA und Offline-Speicher

Offline-Daten liegen **unverschlüsselt** im Browser (IndexedDB, localStorage). Eine Verschlüsselung im Browser
schützt nicht: Der Schlüssel müsste auf demselben Gerät liegen, damit die Daten ohne Netz lesbar sind. Schutz ist
das gesperrte Gerät.

| Regel | Stand |
|---|---|
| Offline nur auf Wunsch je Gerät und Reise | ✅ |
| keine Buchungsnummern offline (nur `reference_hint`) | ✅ |
| Ausweis/Visum offline nur nach „Trotzdem offline speichern“ | ✅ |
| Bordkarten-Codes offline im localStorage im Klartext (für das Gate ohne Netz) | ⚠️ bewusst; läuft 1 Tag nach dem Flug ab |
| alles weg beim Abmelden und bei abgelaufenen Reisen; stornierte oder vorzeitig beendete Reisen sofort | ✅ |
| Schutz bei geteiltem oder verlorenem Gerät ohne Bildschirmsperre | ❌ nicht möglich – Hinweis in der Oberfläche |
| Service Worker cacht keine API-Antworten mit privaten Daten (`no-store`) | ✅ |
