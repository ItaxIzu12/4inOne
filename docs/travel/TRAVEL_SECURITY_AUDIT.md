# Lumiknot Travel — Abschließende Sicherheitsprüfung

Stand 27.12.2026 · Branch `reisen/verbindungen-analyse`, Ausgangsstand `64c4f562` plus die hier beschriebenen Korrekturen.
Einzelne Befunde: `TRAVEL_SECURITY_FINDINGS.md` · Datenschutz: `TRAVEL_PRIVACY_REVIEW.md` · Grundlagen:
`TRAVEL_SECURITY_MODEL.md`, `TRAVEL_THREAT_MODEL.md`, `docs/audits/SECURITY_FOUNDATION_AUDIT.md`.

> **Keine Zusicherung.** Geprüft wurde der Code und eine lokale Umgebung mit Testdaten. Das ist kein Penetrationstest
> gegen ein laufendes Produktivsystem, keine Bestätigung vollständiger Sicherheit und keine rechtliche Prüfung nach
> DSGVO. Was nicht geprüft werden konnte, steht in § 5.

## 1. Ergebnis

| Schwere | gefunden | behoben | offen |
|---|---|---|---|
| kritisch | 0 | – | 0 |
| hoch | 0 | – | 0 |
| mittel | 11 | 7 | 4 |
| niedrig | 12 | 5 | 7 |

**Produktionsfreigabe:** Aus Sicht dieser Prüfung liegt kein ungelöstes kritisches oder hohes Problem vor, das eine
Freigabe blockiert. Die Freigabe hängt aber an den **Auflagen in § 6**; sie sind Betriebsaufgaben und im Code nicht
erfüllbar. Wird eine davon nicht erfüllt, gilt die Freigabe nicht.

**Kernfrage „fremde Reisen und Original-Bordkarten über manipulierte IDs“:** In keinem Test gelang ein Zugriff. Jede
Abfrage geht von den sichtbaren Reisen der angemeldeten Person aus, Bordkarten und Originale zusätzlich von der
Eigentümer:in. Fremd, unbekannt und übergroß ergibt dieselbe Antwort (404 bzw. leere Liste). Auch Mitreisende sehen
fremde Bordkarten nicht. Ehemalige Teilnehmende bekommen 404, auch für das eigene Original dieser Reise.

## 2. Vorgehen

1. Code gelesen: Reisen, Connection Engine, Datenexport, Anmeldung, Dateiprüfung, Frontend (Offline, Interceptor),
   nginx, Compose, Backup.
2. Vermutungen mit Probetests gegen die Testdatenbank geprüft (verformte Dateien, IDs, Parameter, Rechte nach dem
   Verlassen). Nie gegen die Entwicklungsdatenbank.
3. Bestätigte Probleme behoben, jedes mit bleibendem Test (`backend/reisen/test_security_audit.py` u. a.).
4. Automatische Prüfungen: siehe § 4.

## 3. Geprüfte Themen

| Thema | Befund | Verweis |
|---|---|---|
| Authentifizierung | Zugangs-Token nur im Speicher, Refresh-Cookie `httpOnly`, Token an die Sitzung gebunden, Rotation; Abmelden täuschte bei Netzfehler Erfolg vor (**behoben**) | F-07 |
| Autorisierung, objektbezogene Zugriffe, IDOR | zentrale Sichtbarkeit in `reisen/access.py`; Rollen beim Schreiben; Rechte-Matrix über alle Detail-Routen | § 1 |
| Datenisolation | drei Lücken an den Rändern: geteilte Dokumente nach dem Verlassen, Heimatwährung im Export, Offline-Kopien (**behoben**) | F-01, F-02, F-06 |
| XSS | kein `innerHTML`, kein `bypassSecurityTrust…`, Skripte nur `'self'`; Dateien nur PDF/Bild, `nosniff`, `sandbox` | – |
| CSRF | API mit Bearer-Token; Cookie-Endpunkte (Refresh, Abmelden) mit CSRF-Header | – |
| SQL Injection | nur ORM, kein rohes SQL im Anwendungscode; SQL-Fragmente als ID ergeben leere Listen | – |
| URL-Verarbeitung | Ideen-Links nur http(s), nie vom Server abgerufen, `noopener noreferrer`; NUL und übergroße Zahlen ergaben 500 (**behoben**) | F-04 |
| SSRF | Abrufe nur zu festen Zielen (EZB, Photon) oder geprüft: Kalender-Abos nur 443, DNS geprüft und festgehalten, Weiterleitungen erneut geprüft, 3 MB; Push nur zu bekannten Diensten | – |
| Uploads, PDF, PKPASS | Größe, Typ am Inhalt, Archiv- und Pixelgrenzen; verformte Dateien ergaben 500 statt einer Meldung (**behoben**); kein Virenscanner | F-03, F-15 |
| Path Traversal | Speichername zufällig, Originalname nie im Pfad | – |
| öffentliche Dokumenten-URLs | keine: privater Speicher ohne URL, Auslieferung nur über geprüfte Endpunkte | – |
| unberechtigte Downloads | Dokumente, Originale, Titelbilder, Ideenfotos: gleiche Abfrage wie die Liste | – |
| Logs | Anwendung: nur IDs und Fehlerarten; Zugriffslogs enthielten Suchtexte (**behoben**), Fehlerzeilen von nginx nennen sie noch | F-13, F-23 |
| Secrets, Konfiguration | 281 Commits durchsucht: nur Platzhalter; Schlüssel-Ableitung aus `SECRET_KEY` jetzt mit Warnung | F-10, F-11 |
| PWA-Caching | Service Worker hält nur die App selbst, `/api/` ausgenommen, Antworten `no-store` | – |
| Löschen, Aufbewahren | Kontolöschung ließ private Buchungen zurück (**behoben**) | F-05 |
| Backup, Wiederherstellung | verschlüsselt mit `age`, 14 Tage; Anleitung ergänzt, Rückspielung nur lokal erprobt | F-14 |
| Connection Engine | beide Enden sichtbar **und** schreibbar; Vorschläge beim Annehmen neu berechnet; keine Lücke gefunden | – |
| Abhängigkeiten | Python: 1 bekannte, hier nicht erreichbar; npm: 5 in Bauwerkzeugen (**behoben**) | F-12, F-17 |
| Docker, Produktion | nur `web` erreichbar, Backend ohne Root, nur lesbar, ohne Rechte; `nginx -t` und Compose gültig | – |

### Externe Integrationen

| Dienst | Entscheidung der Person | was hinausgeht | abschalten |
|---|---|---|---|
| Ortssuche (Photon) | ausdrücklich, Standard aus | nur der Suchtext | Profil; Betrieb `PLACES_PROVIDER_URL=''` |
| Web Push | ausdrücklich, je Gerät | kurzer Text, verschlüsselt | Profil, Abmelden; Betrieb: kein VAPID-Schlüssel |
| Kalender-Abo | Person trägt die Adresse selbst ein | Abruf dieser Adresse | Abo löschen |
| Erinnerungs-E-Mail | ausdrücklich, Standard aus | Titel von Terminen und Aufgaben | Profil |
| Google/Apple-Anmeldung | Person wählt sie | Anmeldung beim Anbieter | Betrieb: keine Zugangsdaten |
| Wechselkurse (EZB) | nicht nötig | nichts Persönliches | `FX_FETCH_ENABLED` |
| Fehlerberichte | Entscheidung des Betriebs | bereinigte technische Daten | kein DSN |
| KI | – | nichts, im Reisebereich keine | Standard aus |

## 4. Ausgeführte Prüfungen

| Prüfung | Ergebnis |
|---|---|
| Backend, alle Tests (vier parallele Teile) | 2733 bestanden, 0 fehlgeschlagen |
| davon neu: `reisen/test_security_audit.py` | 84 bestanden |
| `manage.py check`, `makemigrations --check` | ohne Befund, keine Migration |
| `check --deploy` mit Wegwerf-Werten (`core/test_security_baseline.py`) | keine Django-Sicherheitswarnung |
| Frontend-Unit-Tests, `ng build`, `check:architecture`, `check:brand`, `check:docs` | 1127 Unit-Tests bestanden, Build und alle drei Prüfungen ohne Befund |
| Browsertests Reisen (18 Dateien) | 131 bestanden, 1 fehlgeschlagen; der Fehler war schon vorher da (F-09), ist behoben und danach mit allen Offline-Tests 10-mal wiederholt: 70 bestanden |
| Full-Stack: Offline-Reise, Offline-Einkauf, Bordkarte | bestanden |
| Einstellungen › Abmelden mit Netzfehler: 390 und 1440 px, hell und dunkel, axe | bestanden |
| `nginx -t` (beide Wege), `docker compose config` | bestanden |
| Rückspielung mit Wegwerf-Datenbanken (`pg_dump`/`pg_restore`, Dateien) | Daten lesbar mit gleichem Schlüssel, **unlesbar** mit anderem |
| `pip-audit` | 1 (Pillow, F-17) |
| `npm audit` | 5: 2 kritisch, 1 hoch, 2 mittel nach Einstufung der Datenbank, alle in Bauwerkzeugen; nach dem Update 0 (F-12) |
| Secrets in der Git-Historie (eigenes Suchskript) | nur Platzhalter |

## 5. Nicht durchführbar oder nicht geprüft

- **Laufender Server:** Es gibt kein Produktivsystem zum Prüfen. TLS, Header, Firewall, Dateirechte, Timer,
  Plattenverschlüsselung, Log-Aufbewahrung und Backup-Ziel sind nur als Konfiguration gelesen.
- **Backup-Skript im Ganzen:** `age` ist hier nicht installiert. Verschlüsselung, Kopie an den zweiten Ort und die
  Anleitung auf dem Server sind ungeprüft; erprobt ist nur Sichern und Zurückspielen von Datenbank und Dateien.
- **`shellcheck` und `systemd-analyze`:** brauchen Linux (CI-Job `deploy`).
- **Statische Analyse und Secret-Scanner** (Semgrep, Bandit, gitleaks): nicht installiert, nicht nachinstalliert.
- **Fuzzing** von pdfium, Pillow und zxing: nicht durchgeführt, nur gezielte verformte Dateien.
- **Lasttest und Überlastung**, **echte Geräte** (iPhone, Android) und **Google/Apple/Push** gegen die echten Dienste.
- **Rechtliche Bewertung:** nicht Teil dieser Prüfung.

## 6. Auflagen vor der Produktionsfreigabe

1. Eigene `BOARDING_PASS_KEYS` und `TRAVEL_DOCUMENT_KEYS` setzen und getrennt vom Backup aufbewahren (F-11).
   `manage.py check --deploy` darf `4inone.W004` nicht mehr melden.
2. Ein echtes Backup auf dem Server zurückspielen, einschließlich `age` und der Schlüssel (F-14).
3. Zweiten Ort für Backups (`BACKUP_REMOTE`) und verschlüsselte Datenträger bestätigen (F-14, F-16).
4. Neue nginx-Konfiguration und neues Backend-Image einspielen (F-13), Logs nur kurz aufbewahren (F-23).
5. Impressum, Datenschutzerklärung und Nutzungsbedingungen: derzeit Platzhalter (`docs/GO_LIVE.md` Punkt 1).
6. Vor dem Start `pip-audit` und `npm audit` erneut ausführen.
