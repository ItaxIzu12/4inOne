# Lumiknot Home – Bereitschaft für den Betrieb auf dem Heimserver

Stand 14.12.2026. Bewertet den Haushaltsteil im bestehenden Betriebsaufbau (`deploy/docker/compose.yml`, systemd-Weg in
`deploy/ANLEITUNG.md`). **Keine produktive Bereitstellung durchgeführt**; die Zielumgebung (privater Linux-Heimserver)
wurde nicht geprüft.

## 1. Prüfpunkte

| Punkt | Stand | Bewertung |
| --- | --- | --- |
| Persistente Datenbank | PostgreSQL 16 in `${DATA_DIR}/postgres` (Bind-Mount), Healthcheck `pg_isready` | ✅ |
| Persistente Dokumente | `${DATA_DIR}/private_media` → `/data/private_media`, außerhalb des Images und außerhalb von `MEDIA_ROOT`; Systemcheck warnt, wenn Uploads im Programmverzeichnis lägen | ✅ |
| Umgebungsvariablen | aus env-Dateien unter `/srv/4inone-data`, Pflichtwerte mit `:?`-Abbruch, nie im Image; `.env.example`/`env.example` als Vorlage | ✅ |
| Migrationen | bewusst **nicht** automatisch beim Start: `c run --rm backend python manage.py migrate` vor dem Start bzw. bei jedem Update (`deploy/docker/ANLEITUNG.md`); alle Home-Migrationen im Repo, `makemigrations --check` sauber; Restore-Test: keine offenen Migrationen | ✅ (Schritt im Update nicht vergessen) |
| Healthchecks | postgres, redis, backend; `web` startet erst nach gesundem Backend | ✅ |
| Backup | `run-task.sh backup` (Timer): `pg_dump` im Container + Dokument-tar, mit `age` verschlüsselt, Aufbewahrung `KEEP_DAYS`, optional extern | ✅ Ablauf; ⚠️ Verschlüsselung nur dokumentiert, nicht hier getestet |
| Wiederherstellung | in Phase 11 isoliert geprüft (zwei Wegwerf-Postgres, Restore nach Anleitung, Daten + Dokument Byte für Byte) | ✅ isoliert; ⚠️ auf dem Zielgerät noch nie geübt |
| Scheduler | Timer für Erinnerungen und Wartungs-Push (`push`, alle 5 min), Aufräumen inkl. verwaister Haushaltsdokumente (`cleanup`), Kalender, Backup, Prune; Vollständigkeit per Test `core/test_deploy_schedule.py` | ✅ |
| Ressourcen | Grenzen je Dienst: postgres 512 MB/1 CPU, backend 512 MB/1,5 CPU, redis 96 MB, web 64 MB; Logs 3 × 10 MB | ✅ für eine Familie |
| Härtung | Backend read-only, `no-new-privileges`, alle Capabilities entfernt; nur `web` nach außen; HSTS, CSP, sichere Cookies bei `DEBUG=False` | ✅ |
| Rate-Limits | in Docker `RATE_LIMIT_CACHE=database` (über Prozesse hinweg) | ✅ |

## 2. Vor der Produktionsfreigabe zu erledigen

1. Zielserver einrichten nach `deploy/docker/ANLEITUNG.md`; `manage.py check --deploy` auf dem Server ohne Fehler.
2. **Einmal Backup und Restore auf dem Zielgerät üben**, mit dem echten `age`-Schlüssel (Schlüssel getrennt vom Server
   aufbewahren).
3. Domain und TLS festlegen (HSTS-Preload bedenken, Sicherheitsbericht S5).
4. Push-Benachrichtigungen mit echten Geräten prüfen (VAPID-Schlüssel).
5. Die eigene Entwicklungsdatenbank auf Phase 08 migrieren (mit Backup) – betrifft nur den Entwicklungsrechner.

## 3. Ergebnis

Der Haushaltsteil ist **betriebsbereit vorbereitet**. Eine tatsächliche Produktionsfreigabe setzt die Punkte in § 2
voraus, vor allem die geprüfte Wiederherstellung auf der Zielhardware.
