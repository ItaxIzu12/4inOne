# Lumiknot Travel — Befunde der Sicherheitsprüfung

Stand 27.12.2026. Überblick und Auflagen: `TRAVEL_SECURITY_AUDIT.md`. Tests, wenn nicht anders genannt:
`backend/reisen/test_security_audit.py`.

**Einstufung:** *kritisch* – fremde Daten oder Konten ohne Hürde erreichbar · *hoch* – vertrauliche Daten anderer mit
einem gewöhnlichen Konto erreichbar · *mittel* – begrenzter Abfluss, gebrochene Löschzusage oder fehlende zweite
Schutzschicht · *niedrig* – Härtung, Fehlverhalten ohne Abfluss.

## 1. Behoben

| # | Schwere | Befund | Auswirkung | Korrektur |
|---|---|---|---|---|
| F-01 | mittel | Wer eine Reise verließ oder entfernt wurde, teilte seine Dokumente dort weiter, konnte sie sogar neu teilen und sah den aktuellen Reisetitel | Mitreisende sahen Dateien einer Person, die nicht mehr dabei ist; umgekehrt sah die Person den Titel weiter. Ausweis und Visum waren nie betroffen (nicht teilbar) | Beim Verlassen werden die eigenen Dokumente privat und lösen sich von der Reise, Ideen ebenso (`reisen/views.py`). Zusätzlich gelten Dokumente Ehemaliger auch im Altbestand nicht mehr als geteilt (`document_views.py`) |
| F-02 | mittel | Datenexport enthielt bei gemeinsamen Ausgaben die Heimatwährung anderer und die ID ihrer „Nur ich“-Buchung; die API verbirgt beides | Mitreisende erfuhren mehr, als die App zeigt | gleiche Grenzen im Export (`datenexport/export.py`) |
| F-03 | niedrig | Verformte Wallet-Dateien und PDFs beendeten die Anfrage mit 500 | unklare Meldung, Fehlerlog-Rauschen; nichts gespeichert, kein Abfluss | Typprüfung jedes Felds, Steuerzeichen entfernt, Fehler von pdfium und zlib abgefangen (`reisen/boarding.py`) |
| F-04 | niedrig | NUL-Zeichen, halbe Unicode-Zeichen, „²“ und sehr lange Zahlen in Suche, Filtern und Beträgen ergaben 500 | wie F-03 | 400 bzw. „unbekannt“ (`core/exception_handlers.py`, `reisen/api_query.py`, `reisen/access.py`, `connections/`) |
| F-05 | mittel | Nach dem Löschen eines Kontos blieben dessen „Nur ich“-Buchungen in Reisen anderer liegen, unsichtbar für alle, mit verschlüsselter Buchungsnummer | gebrochene Löschzusage | werden mit dem Konto gelöscht (`reisen/file_cleanup.py`); gemeinsame Buchungen bleiben. In der Entwicklungsdatenbank gab es keine Altfälle |
| F-06 | mittel | Offline-Kopien einer Reise blieben auf dem Gerät, nachdem der Zugriff entzogen oder die Reise gelöscht war | Reise, Bordkarten-Code und geteilte Dokumente bis zum Ablauf weiter lesbar | verschwinden beim nächsten Laden der Reisen (`trip-offline-sync.ts`). Ohne Netz bleibt die Kopie bis zum Ablauf |
| F-07 | mittel | Einstellungen › Abmelden führte bei einem Fehler trotzdem zur Anmeldeseite | Person glaubt, abgemeldet zu sein; Sitzung und Offline-Daten bleiben | Meldung „Du bist auf diesem Gerät noch angemeldet“, keine Weiterleitung (`settings.ts`) |
| F-08 | niedrig | Beim Ersetzen einer Datei wurde die alte vor dem Speichern gelöscht | Datenverlust, wenn das Speichern scheitert | alte Datei erst nach dem Commit löschen (Dokumente, Ideenfotos) |
| F-09 | niedrig | Ein sehr früher Klick auf „Offline“ entfernte die Kopie eines Dokuments nicht | Kopie bleibt entgegen der Absicht auf dem Gerät | wartet auf den Stand des Geräts (`document-list.ts`) |
| F-10 | niedrig | Fehlende eigene Schlüssel fielen im Betrieb nicht auf | F-11 bleibt unbemerkt | `check --deploy` warnt mit `4inone.W004` |
| F-12 | mittel | `npm audit`: `vite` 8.3.5 (kritisch, Codeausführung über einen im Netz erreichbaren Entwicklungsserver), `domutils` 4.0.2 (hoch), `semver` 7.8.5 (mittel), dazu `@angular/build` und `@angular/cli` als Abhängige | nur Bauwerkzeuge, nicht in der ausgelieferten App; Risiko für den Entwicklungsrechner | `@angular/build`, `@angular/cli` und `@angular/ssr` 22.3.2, `domutils` 4.1.2; damit `vite` 8.3.8 und `semver` 7.8.6. `npm audit` meldet 0. Das Angular-Framework selbst bleibt auf 22.2.5 |
| F-13 | mittel | Zugriffslogs von nginx und gunicorn enthielten vollständige Adressen, also auch Suchtexte (`?q=…`) und den Referer | Reiseziele oder Namen im Log des Servers | nur noch der Pfad, ohne Referer (`deploy/nginx/4inone.conf`, `deploy/docker/nginx/4inone.conf.template`, `deploy/docker/backend.Dockerfile`); mit echtem nginx und gunicorn geprüft, Test in `core/test_deploy_schedule.py` |

F-06, F-07 und F-09 sind durch Frontend-Tests abgedeckt (`boarding-offline.spec.ts`, `trip-store.spec.ts`,
`settings.spec.ts`, `e2e/reisen-offline.spec.ts`, `e2e-fullstack/reise-offline.spec.ts`), F-10 durch
`core/test_security_baseline.py`.

## 2. Offen

| # | Schwere | Befund | Einschätzung | nächster Schritt |
|---|---|---|---|---|
| F-11 | mittel | Ohne `BOARDING_PASS_KEYS` und `TRAVEL_DOCUMENT_KEYS` hängen Ausweise und Bordkarten am `SECRET_KEY` (T12, O7) | ein Leck öffnet Sitzungen und Dokumente | **Auflage 1**; Vorlagen und Anleitungen nennen die Schlüssel seit 27.12.2026, setzen muss sie der Betrieb |
| F-14 | mittel | Das Zurückspielen eines echten Backups ist auf dem Server nie erprobt. Die Anleitungen nennen seit 27.12.2026 die nötigen Schlüssel und löschen die entpackten Daten wieder (vorher fehlte beides) | Datenverlust im Ernstfall, wenn Schlüssel oder `age`-Datei fehlen | Probe auf dem Server (**Auflage 2**) |
| F-15 | mittel | Kein Virenscanner; PDF-Prüfung erkennt aktive Inhalte nur am Aufbau (T23, T25, T26, O9) | Dateien werden nur im Browser angezeigt, nie auf dem Server ausgeführt | eigener Dienst, Freigabe |
| F-16 | mittel | Übrige Dokumente, Fotos und Datenbank liegen unverschlüsselt auf dem Server (T11); Zwei-Faktor-Geheimnisse ebenso (Foundation Audit M2) | Schutz nur durch Dateirechte und Datenträger | Plattenverschlüsselung bestätigen (**Auflage 3**); Verschlüsselung im Code wäre eine Datenmigration, Freigabe |
| F-17 | niedrig | Pillow 13.0.0, CVE-2026-137940, noch keine Korrektur | betrifft `ImageMath`, hier nicht verwendet; Ausnahme in der CI ist freigegeben | aktualisieren, sobald eine Version erscheint |
| F-18 | niedrig | Offline-Daten liegen unverschlüsselt auf dem Gerät (T13) | bewusst, Hinweis in der Oberfläche | – |
| F-19 | niedrig | Nach dem Verlassen bleiben eigene Bordkarten (bis 2 Tage nach Reiseende), private Notizen und Erinnerungen gespeichert, sind für die Person aber nicht mehr sichtbar. Im Altbestand behalten Dokumente Ehemaliger den Reisetitel, bis sie die Reise lösen | nur eigene Daten, im Export enthalten; Titel nur für die ehemalige Teilnehmer:in | entscheiden, ob sie beim Verlassen gelöscht werden sollen (Datenlöschung, Freigabe) |
| F-20 | niedrig | Signatur von Wallet-Dateien wird nicht geprüft | eine gefälschte Datei schadet nur der eigenen Anzeige | – |
| F-21 | niedrig | Downloads ohne eigenes Limit, kein Änderungsprotokoll je Feld (T7, T22) | nur eigene und geteilte Dateien | bei Bedarf |
| F-22 | niedrig | Verwaiste Dateien aus Kontolöschungen vor dem 04.12.2026 (T18, O8) | nur lokal bzw. auf dem Server im privaten Speicher | Aufräumen mit Probelauf, Freigabe |
| F-23 | niedrig | Fehlerzeilen von nginx (z. B. Backend nicht erreichbar) nennen weiter die volle Adresse | selten, nur bei Störungen; nginx kann das nicht abschalten | kurze Aufbewahrung; Hinweise unterhalb von „error“ werden nicht mehr geschrieben |

## 3. Vermutet und widerlegt

- Übergroße IDs in Adressen der Connection Engine: 404, kein Fehler.
- Umhängen von Einträgen in fremde Reisen, fremde Zuständige, Zahlende, Buchungen: abgelehnt.
- Seiten mit extremen Maßen in PDFs: werden auf 4000 px begrenzt, kein Absturz.
- Kopfzeilen über Dateinamen: Namen werden bereinigt, keine Einschleusung.
- Zugriff ehemaliger Teilnehmender auf Reise, Bordkarte oder Original: 404.
