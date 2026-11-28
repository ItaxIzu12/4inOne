# Lumiknot — Security & Privacy Foundation Audit

Stand 28.11.2026, main `cea8d15` plus die unten genannten neuen Tests. Prüfung in der eigenen Entwicklungs- und
Testumgebung, nur lesend bzw. nicht destruktiv; keine produktiven Secrets oder Daten berührt.

> **Keine Zusicherung:** Dieser Bericht belegt eine belastbare Sicherheitsgrundlage, aber **nicht**, dass Lumiknot
> vollständig sicher oder DSGVO-konform ist. Kein Penetrationstest gegen ein laufendes System, keine rechtliche
> Prüfung. Nicht geprüfte Bereiche stehen in Abschnitt 6.

## 1. Ergebnis in Kürze

| Schwere | Anzahl | Themen |
|---|---|---|
| Critical | 0 | – |
| High | 0 | – |
| Medium | 2 | Django-Admin ohne zweiten Faktor (**behoben**: in Produktion aus); Zwei-Faktor-Geheimnisse unverschlüsselt in der Datenbank |
| Low | 5 | Konto-Erkennung bei der Registrierung; GitHub Actions nicht auf Commit gepinnt; Bordkarten-Schlüssel standardmäßig vom SECRET_KEY abgeleitet; Rate-Limits pro Prozess als Standard; Web-Container mit nginx-Master als root |
| Informational | 5 | ungenutzte Abhängigkeit, HSTS-Preload nur in Django, CSP `style-src 'unsafe-inline'`, Monitoring-Tunnel öffentlich, `AI_APPLICATION_ID=4inone` |

Die Grundlage ist **stark**: sichere Standards (alles erfordert Anmeldung), konsequent eigentümerbezogene Abfragen,
eine Berechtigungsmatrix in Tests, sauber gehärtete Uploads und ausgehende Abrufe, kurze Token-Laufzeiten mit
Rotation, gehärtete Container und keine bekannten Schwachstellen in Abhängigkeiten. Die offenen Punkte betreffen
Härtung, nicht offene Türen.

## 2. Befunde

### Medium

**M1 – Django-Admin meldet nur mit Passwort an.**
- *Dateien:* `backend/config/urls.py` (`ADMIN_URL_PATH`), `backend/monitoring/management/commands/monitoring_admin.py`.
- *Ursache:* Das eigene Admin-Panel verlangt bestätigte Zwei-Faktor-Anmeldung (`monitoring/permissions.py`), das
  Django-Admin nicht. `is_staff` (vom Befehl `monitoring_admin` gesetzt) erlaubt auch den Django-Admin-Login.
- *Auswirkung:* Wer das Passwort eines Superusers erbeutet, hat Vollzugriff auf Nutzer und registrierte Modelle,
  ohne zweiten Faktor. Gemildert durch den nicht erratbaren Pfad, django-axes (5 Fehlversuche → 1 h Sperre) und HTTPS.
- *Maßnahme – umgesetzt 28.11.2026 (freigegeben):* neuer Schalter `ADMIN_ENABLED` (Standard = `DEBUG`), der
  Django-Admin ist in Produktion also aus und seine Adresse liefert 404. Bei Bedarf kurz `ADMIN_ENABLED=True` setzen;
  `manage.py check --deploy` warnt dann (`4inone.W003`). Tests: `core/test_security_baseline.py`
  (`test_django_admin_only_when_enabled`, `test_django_admin_is_off_by_default_in_production`).

**M2 – Zwei-Faktor-Geheimnisse liegen im Klartext in der Datenbank.**
- *Dateien:* `django_otp.plugins.otp_totp` (Tabelle `otp_totp_totpdevice`), genutzt in `backend/core/mfa_views.py`.
- *Ursache:* Standardverhalten von django-otp.
- *Auswirkung:* Gelangt die Datenbank (oder ein unverschlüsseltes Backup) nach außen, ist der zweite Faktor wertlos.
  Gemildert: Backups sind mit `age` verschlüsselt (`deploy/scripts/backup.sh`), PostgreSQL nur im internen Netz.
- *Maßnahme (Freigabe nötig):* Schlüssel verschlüsselt speichern (eigenes Gerätemodell oder Feldverschlüsselung mit
  eigenem Schlüssel, Migration der bestehenden Geräte). Datenmigration → eigener Schritt mit Rollback.

### Low

| # | Befund | Dateien | Auswirkung | Maßnahme |
|---|---|---|---|---|
| L1 | Registrierung meldet „E-Mail-Adresse wird bereits verwendet“ (Konto-Erkennung). Passwort-Reset antwortet dagegen einheitlich. | `core/auth_views.py` (`validate_email`) | Angreifer können prüfen, ob eine Adresse ein Konto hat; gebremst durch 3 Registrierungen/Stunde je IP | einheitliche Antwort + Hinweis per E-Mail an die bestehende Adresse – UX-Entscheidung, Freigabe |
| L2 | GitHub Actions über Haupt-Tags (`@v7`) statt Commit-SHA eingebunden | `.github/workflows/*.yml` | Lieferkettenrisiko bei kompromittierter Action; `permissions: contents: read` begrenzt den Schaden | Actions auf SHA pinnen, Dependabot für Actions |
| L3 | Bordkarten-Schlüssel ist ohne `BOARDING_PASS_KEYS` vom `SECRET_KEY` abgeleitet (SHA-256, kein KDF) | `reisen/boarding.py`, `.env.example` | Schlüsselkopplung: ein geleakter SECRET_KEY entschlüsselt auch Bordkarten. Ableitung ist bei zufälligem Schlüssel ausreichend | in Produktion eigenen `BOARDING_PASS_KEYS` setzen (Betrieb), in `deploy/ANLEITUNG.md` als Pflicht markieren |
| L4 | Rate-Limits zählen standardmäßig je Prozess (LocMem) | `config/settings.py` (`CACHES['throttle']`) | mit mehreren Workern ein Vielfaches der Grenze; `check --deploy` warnt (`4inone.W001`) | Produktion: `RATE_LIMIT_CACHE=database` (Betrieb) |
| L5 | Web-Container: nginx-Master läuft als root (Standard-Image) | `deploy/docker/web.Dockerfile` | nur Härtung; Backend-Container läuft bereits als eigener Nutzer mit `read_only`, `no-new-privileges`, `cap_drop` | `nginxinc/nginx-unprivileged` oder gleiche Härtung wie das Backend |

### Informational

- **I1** `django-cryptography` steht in `backend/requirements.txt`, wird aber nirgends importiert → entfernen
  (weniger Angriffsfläche), nach Rückfrage.
- **I2** HSTS-Preload ist in Django gesetzt, der nginx-Header (`deploy/nginx/snippets/4inone-security-headers.conf`)
  ohne `preload` – vereinheitlichen, bevor die Domain in die Preload-Liste soll.
- **I3** CSP der Oberfläche erlaubt `style-src 'unsafe-inline'` (Angular-Komponentenstile); Skripte nur `'self'`.
- **I4** Monitoring-Tunnel (`monitoring/views.py`) ist öffentlich, aber mit Rate-Limit, Größengrenze (512 KB) und
  Bereinigung personenbezogener Felder (Tests in `monitoring/tests.py`).
- **I5** `AI_APPLICATION_ID=4inone` ist ein Vertragswert mit dem Personal AI Core (`docs/REBRANDING_MIGRATION.md`).

## 3. Geprüfte Bereiche und Befund

### 3.1 Authentifizierung und Autorisierung

| Thema | Befund |
|---|---|
| Registrierung, Anmeldung | Passwortregeln serverseitig (12+, BSI/LKA-Richtlinie, gängige Passwörter, Ähnlichkeit); Argon2 als Hash, alte Hashes werden beim Login umgestellt |
| MFA | TOTP mit Backup-Codes; Admin-Panel erzwingt bestätigte MFA; Social-Login fragt MFA nach (siehe M1, M2) |
| Sessions, Token | Access-Token 15 min, nur im Speicher; Refresh-Token 7 Tage als httpOnly-Cookie (`Secure`, `SameSite=Strict`), Rotation mit Blacklist; Abmelden eines Geräts entwertet auch dessen Access-Token (`SessionBoundJWTAuthentication`); Passwortwechsel widerruft Token |
| Account Recovery | Reset-Token gehasht gespeichert, 30 min gültig, einmalig, alle offenen Tokens werden beim Einlösen entwertet |
| Rate Limiting | eigene Grenzen für Login, Registrierung, Reset, MFA, Social Login, Einladungen, Exporte, Schreibzugriffe; zusätzlich django-axes |
| Rollen, Berechtigungen | Standard `IsAuthenticated`; Abfragen über Eigentümer-Basisklassen (`PrivateViewSet`, `OwnedViewSet`, `TripScopedViewSet`, `visible_events`); Rechte-Matrix-Tests (`haushalt`, `connections/tests/test_matrix.py`, `test_permission_matrix.py`) |
| Privat vs. gemeinsam | Finanzen nie teilbar (ADR-001), Haushalt und Reisen mit Rollen, Kalenderfreigaben je Kalender; Verknüpfungen geben keine Rechte |

### 3.2 Anwendungssicherheit (OWASP)

| Risiko | Befund |
|---|---|
| Broken Access Control / IDOR | keine Viewset ohne Eigentümerfilter gefunden (alle `objects.all()` werden in `get_queryset` eingeschränkt); 26 Testdateien prüfen 403/404 für Fremde |
| SQL Injection | kein `raw()`, `extra()` oder `cursor.execute` außerhalb von Migrationen und Tests |
| XSS | Angular escapt; kein `innerHTML`, `bypassSecurityTrust…` oder `document.write` im Frontend; CSP `script-src 'self'` |
| CSRF | API über `Authorization`-Header; Cookie-Endpunkte (Refresh, Logout) mit `SameSite=Strict` und CORS-Allowlist |
| SSRF | Kalender-Abos: nur https/443, keine Zugangsdaten in URLs, DNS-Auflösung gegen nicht-öffentliche Adressen, Verbindung auf die geprüfte IP gepinnt, jede Weiterleitung neu geprüft, 3 MB-Grenze; Orte/Wechselkurse nur feste Adressen |
| Datei-Uploads | 10 MB je Datei, 500 MB Kontingent, Prüfung am Inhalt (Signaturen, kein HTML/SVG/Script), Auslieferung mit `nosniff`, Sandbox-CSP und `no-store`; Bordkarten mit eigenen Grenzen |
| Eingabevalidierung | DRF-Serializer; Idempotenz-Schlüssel gegen doppelte Anlagen (`core/idempotency.py`) |
| API-Missbrauch | Rate-Limits je Bereich, Export 2/min |
| Fehlkonfiguration | `DEBUG` standardmäßig aus, `SECRET_KEY` Pflicht, Admin-Pfad konfigurierbar, eigene `check --deploy`-Regeln; Produktionsprüfung ohne Sicherheitswarnung (neuer Test) |
| Abhängigkeiten | `npm audit` (alle Pakete): 0 Schwachstellen; `pip-audit -r requirements.txt`: keine bekannten Schwachstellen |

### 3.3 Daten und Privatsphäre

| Thema | Befund |
|---|---|
| PostgreSQL | eigener Nutzer, nur im internen Docker-Netz (Produktion) bzw. an 127.0.0.1 (lokal); Daten als Bind-Mount außerhalb des Codes |
| Verschlüsselung | Bordkarten-Codes mit Fernet/MultiFernet und Schlüsselwechsel; übrige Daten im Klartext in der Datenbank (Festplattenverschlüsselung ist Betriebssache); siehe M2, L3 |
| Secrets | nur aus `.env`/Dateien, nicht im Image; `.env` in `.gitignore`; AI-Token auch als Datei (Docker-Secret) |
| Finanzen | privat je Person, nicht teilbar |
| Dateien | private Ablage `PRIVATE_MEDIA_ROOT`, Auslieferung nur über geprüfte Ansicht |
| Export | `datenexport` mit Rate-Limit, ZIP im Speicher/Temp; Tests in `datenexport/tests.py` |
| Konto-Löschung | Tests in `core/test_delete_account.py` |
| Backups | verschlüsselt mit `age`, Schlüssel getrennt (`4inone-backup.key`); **Wiederherstellung hier nicht getestet** |
| Logs | keine Logausgaben mit E-Mail, Passwort oder Token gefunden; axes ohne ausführliche Logzeilen; Sentry/GlitchTip mit Bereinigung (Tests) |
| Browser | Offline-Einkaufsliste und Offline-Bordkarten im localStorage, beim Abmelden gelöscht; Seitenzählung ohne Token-Adressen |

### 3.4 Connection Engine

Eigene Sicherheitstests (`connections/tests/test_connection_security.py`, `test_matrix.py`, `test_registry_contract.py`):
Verknüpfungen nur zwischen sichtbaren Objekten, keine Rechteerweiterung, Vorschläge erklärt und zustimmungspflichtig,
Idempotenz für Anlagen. Doppelte Finanzbuchungen werden über Idempotenz-Schlüssel und eindeutige Bedingungen
verhindert. Gleichzeitige Änderungen: transaktional, aber **kein eigener Lasttest** (Abschnitt 6).

### 3.5 Infrastruktur

| Thema | Befund |
|---|---|
| Docker | Backend als eigener Nutzer (uid 10001), `read_only`, `no-new-privileges`, `cap_drop`, Speicher-/CPU-Grenzen; nur `web` öffnet Ports; siehe L5 |
| Netzwerk | Netze `internal`/`edge`; Datenbank, Redis, Monitoring nur intern bzw. an 127.0.0.1 |
| CORS | Allowlist aus der Umgebung, kein Wildcard, Credentials nur für erlaubte Herkunft |
| Header | Django: HSTS (1 Jahr, Subdomains, Preload), sichere Cookies, `X-Frame-Options DENY`, SSL-Redirect; nginx: CSP, HSTS, `nosniff`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`, `server_tokens off`, TLS 1.2/1.3 |
| CI | `permissions: contents: read`, getrennte Jobs, Prüfung der Betriebsdateien; siehe L2 |
| Entwicklung vs. Produktion | Produktionswerte nur über Umgebung; `check --deploy` erkennt SQLite, LocMem-Grenzen, Dateien im Code |

### 3.6 Personal AI Integration

Standardmäßig aus. Wenn aktiv: Freigabeliste der Fähigkeiten, Personen nur als HMAC-Pseudonym (`subject_for`),
keine Konto-IDs oder E-Mails im Auftrag (Test), Bearer-Token aus Umgebung oder Datei, http nur im internen Netz,
sonst https mit optionalem eigenem CA-Bündel, Größen- und Zeitlimits, Ergebnisprüfung gegen Schema und Eingabe,
Fehler ohne Interna; Startprüfungen (`integrations/checks.py`). Keine neuen KI-Funktionen umgesetzt.

## 4. Umgesetzte Maßnahmen

| Änderung | Datei | Zweck |
|---|---|---|
| Neue Tests: öffentliche Endpunkte nur aus einer geprüften Liste (16 Auth-, Monitoring- und Seitenzähl-Endpunkte) | `backend/core/test_security_baseline.py` | verhindert, dass ein neuer Endpunkt versehentlich ohne Anmeldung erreichbar wird |
| Neue Tests: sichere Standards (IsAuthenticated, Argon2, Passwortlänge, Token-Laufzeit und Rotation, kein CORS-Wildcard, strenge CSP, Admin-Pfad ≠ `admin/`) | dieselbe Datei | Schutz vor schleichender Aufweichung |
| Django-Admin in Produktion aus (`ADMIN_ENABLED`, Standard = `DEBUG`), Warnung `4inone.W003` bei eingeschaltetem Admin in Produktion | `config/settings.py`, `config/urls.py`, `core/checks.py`, `.env.example`, `deploy/docker/env.example`, `deploy/ANLEITUNG.md` | behebt M1 |
| Neuer Test: `manage.py check --deploy` mit Produktionswerten ohne `security.*`-Befund | dieselbe Datei | erkennt Fehlkonfiguration (gegengeprüft: mit `DEBUG=True` und kurzem Schlüssel meldet Django W004, W008, W009, W012, W016, W018) |

Keine Änderung an Fachlogik, Datenmodellen oder Berechtigungen. M1 ist nach Freigabe behoben; M2, L1, L2, L5 und I1
brauchen eine Freigabe; L3 und L4 sind Betriebseinstellungen.

## 5. Testergebnisse (28.11.2026, lokal)

| Prüfung | Ergebnis |
|---|---|
| Backend `pytest` (allein ausgeführt) | **1376 bestanden** (inkl. 5 neue Sicherheitstests) |
| `manage.py check` / `makemigrations --check` | keine Befunde / keine offenen Migrationen |
| `manage.py check --deploy` mit Produktionswerten | keine Befunde |
| `npm audit` / `pip-audit` | 0 / keine bekannten Schwachstellen |
| `deploy/ci/check-deploy.sh nginx compose` | bestanden |
| Frontend: Typprüfung, Unit, Build | sauber, 574 bestanden, Build ok |
| Playwright chromium / mobile-safari / Full-Stack | 440 bestanden, 5 fehlgeschlagen / 73 bestanden, 1 fehlgeschlagen / 15 bestanden – die Ausfälle entstanden, weil parallel eine zweite Sitzung dieselben Ports und dieselbe Testdatenbank nutzte; allein wiederholt: `landing-journey` + `dashboard-v1` 45/45 (chromium), `landing-journey` 22/22 (mobile-safari) |
| GitHub CI für `cea8d15` | alle Jobs grün |
| `shell`/`systemd`-Prüfung der Betriebsdateien | nur unter Linux, im CI-Job `deploy` grün; lokal nicht ausgeführt |

## 6. Nicht geprüft

- Penetrationstest gegen ein laufendes System, TLS- und Header-Prüfung des echten Servers (`deploy/ANLEITUNG.md`
  enthält die Checkliste).
- Vollständige manuelle Prüfung jedes Endpunkts: stichprobenartig plus die vorhandene Berechtigungs-Testsuite.
- DSGVO-Konformität (Verzeichnis, Auftragsverarbeitung, Löschfristen im Betrieb) – rechtliche Prüfung nötig.
- Wiederherstellung eines Backups; Schlüsselverwaltung auf dem Server.
- Container-Image-Scan (Betriebssystempakete), z. B. mit Trivy – kein Werkzeug installiert.
- Last- und Nebenläufigkeitstests der Connection Engine über die vorhandenen Idempotenz-Tests hinaus.
- Native App-Hülle (Capacitor), GlitchTip-Instanz, Mail-Server.

## 7. Empfohlene Reihenfolge

1. ~~**M1** Django-Admin absichern~~ – erledigt (in Produktion aus).
2. **L3/L4** im Betrieb setzen: eigener `BOARDING_PASS_KEYS`, `RATE_LIMIT_CACHE=database`.
3. **M2** TOTP-Geheimnisse verschlüsseln (Freigabe, Datenmigration mit Rollback).
4. **L2** Actions auf SHA pinnen; **I1** ungenutzte Abhängigkeit entfernen.
5. **L1** Registrierung ohne Konto-Erkennung (UX-Entscheidung).
6. Vor dem Livegang: Backup-Wiederherstellung testen, Server-Header prüfen, Image-Scan, Datenschutz-Fachprüfung.
