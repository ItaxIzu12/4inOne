# Go-Live-Checkliste (Stand 25.10.2026)

Was technisch vorbereitet ist und was vor dem Livegang noch **von dir** kommen muss.
Die Einrichtung des Servers Schritt für Schritt (von null): [`deploy/ANLEITUNG.md`](../deploy/ANLEITUNG.md).

## Muss vor dem Livegang erledigt sein

0. **Testversion auf GitHub Pages entfernen** (06.11.2026, nur zum Testen mit Freunden): Workflow, Pages-Build und
   `DEMO_ONLY` ausbauen und die Seite abschalten — Liste in [`GITHUB_PAGES_DEMO.md`](GITHUB_PAGES_DEMO.md#vor-dem-livegang-entfernen).

1. **Impressum, Datenschutzerklärung, Nutzungsbedingungen** — derzeit Platzhalter (`frontend/src/app/features/
   impressum|datenschutz|nutzungsbedingungen`). Impressum mit Name, Anschrift, E-Mail (§ 5 DDG). Die
   Datenschutzerklärung muss u. a. nennen:
   - Konto und Anmeldung (E-Mail, Name, Passwort-Hash, Sitzungen, Zwei-Faktor),
   - die Inhalte in Finanzen, Haushalt, Organisation, Reisen und hochgeladene Dateien,
   - **Besucherzählung**: nur Tageszähler je öffentlicher Seite und Gerätegröße (Handy/Computer), keine Cookies, keine
     IP-Adresse, keine Kennung; „Do Not Track“/„Global Privacy Control“ werden beachtet; Löschung nach
     `PAGEVIEW_RETENTION_DAYS` (Standard 730 Tage),
   - technisch notwendige Cookies (`refresh_token`, `csrftoken`, dazu der Hinweis `4io_signed_in=1`: kein Geheimnis,
     keine Kennung, nur „angemeldet: ja“, damit der Webserver unter `/` die App statt der Landingpage ausliefert;
     läuft nach 7 Tagen ab bzw. wird beim Abmelden gelöscht) und die eine Browser-Einstellung im Einkaufsmodus.
   - **Auskunft und Datenübertragbarkeit (Art. 15/20):** Selbstbedienung unter Einstellungen → Profil → „Daten
     herunterladen“ (ZIP, Inhalt siehe `docs/PROFILE_AND_SETTINGS.md`).
   Danach den Platzhalter-Hinweis in `layout/legal-page/legal-page.html` entfernen.
2. **Domain eintragen:** `cd frontend && npm run seo -- https://deine-domain.de` — erzeugt `sitemap.xml`, ergänzt
   `robots.txt` und setzt die vollen Adressen für das Teilen-Bild.
3. **Server-Umgebung** (`.env`, siehe `.env.example`; `manage.py check --deploy` muss ohne Fehler laufen):
   `DEBUG=False`, eigener `SECRET_KEY`, `ALLOWED_HOSTS`, `DATABASE_URL` (PostgreSQL), `EMAIL_HOST`/… (echter
   Mailserver), `RATE_LIMIT_CACHE=database` + einmal `manage.py createcachetable`,
   `PRIVATE_MEDIA_ROOT` auf ein gesichertes Volume, `ADMIN_URL_PATH` auf einen eigenen Wert, `BEHIND_PROXY=True`
   nur hinter genau einem vertrauenswürdigen Proxy. Dazu `BOARDING_PASS_KEYS` und `TRAVEL_DOCUMENT_KEYS` mit eigenen
   Zufallswerten (sonst warnt `check --deploy` mit `4inone.W004`).
3a. **Schlüssel getrennt aufbewahren:** `SECRET_KEY`, `BOARDING_PASS_KEYS` und `TRAVEL_DOCUMENT_KEYS` stehen **nicht** im
   Backup. Ohne sie sind Ausweise, Bordkarten und Buchungsnummern nach dem Zurückspielen unlesbar (am 27.12.2026
   erprobt). Zusammen mit dem privaten `age`-Schlüssel offline ablegen. Die Rückspielung einmal auf dem Server proben;
   den entpackten Ordner vorher mit Rechten 700 anlegen und danach löschen (er enthält alle Daten im Klartext).
4. **Zeitpläne (systemd-Timer, `deploy/ANLEITUNG.md` › 8):** `4inone-backup` (02:45), `4inone-cleanup` (03:15:
   `cleanup_expired` + `prune_connections` – Löschzusagen wie Bordkarten nach der Reise), `4inone-prune` (03:30:
   `prune_website`, `prune_auth_events`), `4inone-reminders` (07:00), `4inone-calendars` (stündlich), `4inone-push`
   (alle 5 Minuten, Reisen V2 E8). Alle aktiv: `systemctl list-timers | grep 4inone` zeigt sechs Einträge.
4d. **Push-Mitteilungen (optional, seit 03.12.2026):** `python manage.py generate_vapid_keys` einmal ausführen,
   `VAPID_PRIVATE_KEY` und `VAPID_SUBJECT` in die `.env`, Dienst neu starten. Ohne diese Werte bleibt Push aus (die
   Profilseite sagt das). Push braucht HTTPS und den Service Worker (Produktionsbuild); auf iPhone/iPad nur, wenn
   Lumiknot zum Home-Bildschirm hinzugefügt wurde (iOS 16.4+).
4c. **Erinnerungen und Kalender-Abos (seit 22.11.2026, Timer `4inone-reminders` und `4inone-calendars`):** täglich um 7 Uhr `python manage.py send_reminder_emails`
   (O1, nur an Personen, die „Erinnerung per E-Mail“ im Profil eingeschaltet haben; mehrfaches Ausführen am selben Tag
   schickt nichts doppelt; Probelauf mit `--dry-run`) und stündlich `python manage.py refresh_calendar_subscriptions`
   (O3, ruft abonnierte ICS-Kalender neu ab). Der Server braucht dafür ausgehendes HTTPS (Port 443); interne Adressen
   blockt der Code selbst (organisation/subscriptions.py) – zusätzlich eine Egress-Regel gegen interne Netze ist sinnvoll.
   Migrationen vorher: `connections 0006`, `core 0021`, `organisation 0009`.
   Offline-Einkaufsliste: der Produktions-Build enthält `ngsw-worker.js`/`ngsw.json` – nginx liefert sie ohne Cache aus
   (Regel in `deploy/nginx/4inone.conf`). In der Datenschutzerklärung nennen: die zuletzt geladene Einkaufsliste liegt
   im Browser des Geräts und wird beim Abmelden gelöscht. In der Datenschutzerklärung nennen: die
   Erinnerungs-E-Mail enthält Titel von Terminen/Aufgaben; beim Abo ruft der Server die angegebene Adresse ab.
4b. **Anmeldung mit Google/Apple** (optional): Zugangsdaten und Rückruf-Adressen nach [`SOCIAL_LOGIN.md`](SOCIAL_LOGIN.md), `OAUTH_CALLBACK_BASE` auf die HTTPS-Adresse; in der Datenschutzerklärung Google und Apple als Anmeldewege nennen (es werden nur Name und E-Mail übertragen).
4a. **Fehler-Monitoring:** GlitchTip auf dem Server einrichten und `SENTRY_DSN` setzen, Admin-Zugang per
   `manage.py monitoring_admin` — [`MONITORING.md`](MONITORING.md#auf-dem-server). In der Datenschutzerklärung nennen.
5. **Webserver (nginx):** fertige Konfiguration in `deploy/nginx/` — `4inone.conf` plus zwei Snippets nach
   `/etc/nginx/snippets/`. Darin vor dem Einsatz Domain, Pfad zu `frontend/dist/frontend/browser` und den Admin-Pfad
   (`ADMIN_URL_PATH`) eintragen, dann `nginx -t`. Sie regelt:
   - **Vorgerenderte Seiten:** `/`, `/impressum`, `/datenschutz`, `/nutzungsbedingungen`, `/barrierefreiheit` liegen als
     fertiges HTML im Build (`app.routes.server.ts`); alle anderen Adressen bekommen `index.csr.html` (die App).
   - **Startseite `/`:** mit Cookie `4io_signed_in=1` die App (Dashboard), sonst die vorgerenderte Landingpage
     (`Vary: Cookie`). Wer angemeldet ist, aber den Hinweis noch nicht hat (z. B. direkt nach dem Update), wird einmal
     neu geladen (`app.config.ts`).
   - `/api/` und der Admin-Pfad an gunicorn auf `127.0.0.1:8000`, `X-Forwarded-For` nur mit der echten Gegenstelle;
     Django dazu mit `BEHIND_PROXY=True`. Uploads bis 12 MB.
   - HTML mit `Cache-Control: no-cache`, gehashte Dateien (`main-/chunk-/styles-XXXX`) ein Jahr `immutable`.
   - Unbekannte Adressen zeigen die 404-Seite mit `noindex`, aber HTTP-Status 200 (die App kennt ihre Routen erst im
     Browser).
   Lokal nicht mit echtem nginx getestet (auf dem Entwicklungsrechner nicht installiert); das Verhalten wurde mit einem
   kleinen Node-Server nachgestellt (gleiche Weiche, gleiche Header) und im Browser geprüft.
6. **Sicherheits-Header für die Angular-Seite** — stehen in `deploy/nginx/snippets/4inone-security-headers.conf`
   (in jeder `location` eingebunden, weil nginx sonst die Header des server-Blocks verwirft): CSP mit
   `script-src 'self'` und `connect-src 'self'`, HSTS, `nosniff`, `X-Frame-Options: DENY`/`frame-ancestors 'none'`,
   `Referrer-Policy`, `Permissions-Policy`, `Cross-Origin-Opener-Policy`. Getestet am 25.10.2026 mit dem
   Produktions-Build (vorgerenderte Landingpage, Rechtsseiten, Demo, Login): kein CSP-Verstoß. Damit das so bleibt:
   `inlineCritical: false` (`angular.json`) und Hydration ohne Event-Replay (`withNoIncrementalHydration()` in
   `app.config.ts`) — beides würde sonst Inline-Skripte ins HTML legen. Ein e2e-Test prüft das
   (`landing-journey.spec.ts`). Liegt die API auf einer anderen Domain, diese in `connect-src` ergänzen.
7. **Django-Admin-Gestaltung (seit 25.11.2026):** `STATIC_ROOT` = `backend/staticfiles/`; `collectstatic` läuft in
   `deploy/scripts/update.sh` bzw. im Image `web`; nginx liefert `/static/` aus (beide Konfigurationen).

## Bereits erledigt

- Platzhalter-Hinweis auf den Rechtsseiten nennt keine internen Dateien mehr (25.10.2026).
- Kein Cookie-Banner nötig: nur technisch notwendige Cookies, Schrift selbst gehostet, kein Tracking von Dritten.
- Seitentitel und Meta-Beschreibung je öffentlicher Seite, Teilen-Bild (Open Graph / Twitter), Favicon,
  Apple-Touch-Icon, Manifest-Icons, `robots.txt`, 404-Seite. Ein Kontaktformular gibt es bewusst nicht (entfernt 21.10.2026); Kontaktweg ist die E-Mail im Impressum.
- Sicherheits-Updates: Django 6.1.1, PyJWT 2.15.0; `pip-audit` und `npm audit` ohne Befund.

## Besucherzahlen ansehen

Im Django-Admin unter „Öffentliche Website › Seitenaufrufe“ (Filter nach Seite, Gerät, Tag).
