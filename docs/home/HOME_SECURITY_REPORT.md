# Lumiknot Home – Sicherheits- und Datenschutzbericht (Phase 11)

Stand 14.12.2026. Projektbezogene Prüfung der Haushaltssektion mit ihren Verbindungen (Connection Engine, Finanzen,
Planner, Reisen). Grundlage: Code, automatische Tests, Werkzeuge. **Kein externer Penetrationstest**, keine Prüfung
der realen Hosting-Umgebung.

## 1. Geprüft und bestanden

| Thema | Befund | Beleg |
| --- | --- | --- |
| Objektbezogene Autorisierung | Jede Abfrage ist auf den Haushalt der anfragenden Person beschränkt; fremde IDs → **404** (nicht 403, damit Existenz nicht bestätigt wird) | `test_use_cases_phase11.py::test_use_case_g…` (23 Angriffe auf Aufgaben, Listen, Einträge, Vorräte, Chargen, Gegenstände, Dokumente, Wartung, Planner-, Finanz- und Reiseverbindungen), dazu die IDOR-Tests jeder Phase |
| Cross-User-Datenzugriff | Listen, Übersicht, Dashboard und Verbindungen der fremden Person enthalten keinen fremden Namen; fremde IDs in eigenen Anfragen (Eintrag auf fremder Liste, Verbindung zu fremder Aufgabe) abgelehnt | ebd., `connections/tests/test_connection_security.py` |
| Private Beträge | Finanzbuchungen aus Einkauf/Anschaffung gehören nur der buchenden Person; andere Haushaltsmitglieder sehen weder Buchung noch Betrag | Use Case B, `test_only_the_buyer_books…`, `test_asset_cost_stays_private…` |
| Rollen | Kind-Konten: erledigen, abhaken, verbrauchen; nicht verwalten, buchen, Dokumente sehen (403) | Phasentests 04–08 |
| Authentifizierung | JWT-Access nur im Speicher (nie localStorage), Refresh als httpOnly-Cookie; Abmelden entwertet das Access-Token sofort | `test_persistence_restart.py` (echter Server: nach Logout 401), `auth.service.ts` |
| CSRF | Datenendpunkte nutzen Bearer-Token (kein Cookie → kein CSRF-Vektor); die Cookie-Endpunkte Anmelden, Registrieren, Refresh, Abmelden sind `csrf_protect` | `core/auth_views.py`, Neustart-Test mit echtem CSRF-Header |
| XSS | Angular escapt; keine `innerHTML`, `bypassSecurityTrust*`, `insertAdjacentHTML` in Haushalt und gemeinsamen Bausteinen; CSP `script-src 'self'` in nginx | Suche im Code, `deploy/nginx/snippets/4inone-security-headers.conf` |
| Datei-Uploads | Typ per Inhalt erkannt (nicht Endung), 10 MB je Datei, 30 je Gegenstand, Fotos neu kodiert ohne EXIF/GPS, PDFs mit Skripten/eingebetteten Dateien/Formularaktionen **abgelehnt**, Namen bereinigt | `core/files.py`, `test_invalid_and_too_large_files_are_rejected` |
| Dokumenten-Downloads | Nur über den API-Endpunkt mit Rechteprüfung; Dateien liegen außerhalb von `MEDIA_ROOT`; `Content-Disposition: attachment`, `nosniff`; ohne Anmeldung 401, fremd 404, Kind 403 | `test_download_is_protected_and_has_safe_headers`, Neustart-Test |
| Verwaiste Dateien | Dateien ohne Datensatz werden täglich entfernt (frische erst nach Wartezeit) | `cleanup`-Timer, `test_orphan_scan…` |
| Geheimnisse | Keine Schlüssel, Tokens oder `.env` im Repository (nur `.env.example`); `SECRET_KEY` Pflicht aus der Umgebung, `DEBUG` standardmäßig aus; eigener Schlüssel für Bordkarten | `git ls-files`-Suche, `config/settings.py` |
| Produktionshärtung | Bei `DEBUG=False`: SSL-Redirect, sichere Cookies, HSTS, `X-Frame-Options: DENY`; eigene Systemchecks verhindern SQLite, Konsolen-Mail und Uploads im Programmverzeichnis in Produktion | `manage.py check --deploy` |
| Logs | Keine Namen, E-Mails, Titel oder Beträge in Log-Meldungen der Haushalts- und Verbindungsmodule | Suche im Code |
| Abhängigkeiten | Python: `pip-audit` **0 bekannte Lücken**. npm: 1 mittlere Lücke in `css-what` (nur Build-Werkzeug) → **behoben** durch Minor-Update 8.0.0 → 8.1.0 (nur `package-lock.json`); danach `npm audit` 0 | Befehle in [HOME_TEST_REPORT.md](HOME_TEST_REPORT.md) |
| Gleichzeitigkeit / Idempotenz | Abschluss, Übernahme, Erledigung, Verbrauch, Planner- und Reiseverbindungen je genau einmal, auch bei parallelen Anfragen | Use Case H, Phasentests 05–08 |

## 2. Offene Risiken

| # | Risiko | Schwere | Begründung | Maßnahme |
| --- | --- | --- | --- | --- |
| S1 | Anlegen von Aufgabe, Liste, Produkt, Gegenstand ist nicht idempotent (kein `client_id` wie bei Einkaufseinträgen). Wiederholt der Browser eine Anfrage nach Netzabbruch, kann ein Duplikat entstehen | niedrig | Formulare sperren den Knopf während des Speicherns; Duplikat sichtbar und löschbar; kein Datenverlust | bei Offline-Ausbau `client_id` für alle Anlege-Endpunkte |
| S2 | Kein Virenscanner für Uploads | niedrig | Nur Bilder (neu kodiert) und PDFs ohne aktive Inhalte werden angenommen; Download als Anhang | optional ClamAV im Heimserver |
| S3 | Fehlgeschlagene Finanzbuchung beim Einkaufsabschluss liefert 500 mit allgemeiner Meldung | niedrig | Alles wird zurückgerollt, keine vorgetäuschte Bestätigung; Wiederholen gelingt einmal (Use Case H) | eigene 503-Meldung „Buchung gerade nicht möglich“ |
| S4 | Backups werden mit `age` verschlüsselt; der isolierte Wiederherstellungstest lief **ohne** Verschlüsselungsschritt (age lokal nicht installiert) | mittel (betrieblich) | Ver-/Entschlüsselung ist Standard-`age`, aber auf dem Zielgerät ungeprüft | Restore einmal auf dem Heimserver mit dem echten Schlüssel üben (Anleitung `deploy/docker/ANLEITUNG.md`) |
| S5 | HSTS mit `preload` und `includeSubDomains` | niedrig | Bei Betrieb nur im Heimnetz mit wechselnder Domain kann HSTS-Preload stören | vor Go-Live Domain-Strategie festlegen (`docs/GO_LIVE.md`) |

**Keine kritischen oder hohen offenen Sicherheits- oder Datenintegritätsprobleme gefunden.**

## 3. Datenschutz

Gespeichert werden nur Daten, die der Haushalt selbst eingibt (Aufgaben, Listen, Vorräte, Gegenstände, Dokumente).
Namen der Mitglieder sind innerhalb des Haushalts sichtbar; Beträge, Kaufpreise und Finanzbuchungen sind privat.
Fotos verlieren beim Hochladen Standort- und Kameradaten. Die Datenauskunft (`datenexport`) enthält Inventar, aber nicht
die Kosten anderer Personen (`test_export_contains_inventory_but_not_other_peoples_costs`). Keine Daten an Dritte; keine
KI-Verarbeitung.
