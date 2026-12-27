# Lumiknot Travel — Datenschutzprüfung

Stand 27.12.2026. Prüft, ob der Code die Zusagen aus `TRAVEL_PRIVACY_CONCEPT.md` einhält.

> Technische Prüfung, **keine rechtliche**. Ob Lumiknot die DSGVO erfüllt, ist hier nicht beurteilt. Dafür fehlen u. a.
> Datenschutzerklärung (derzeit Platzhalter), Verzeichnis der Verarbeitungstätigkeiten, Auftragsverarbeitung mit dem
> Hoster und eine Prüfung, ob eine Folgenabschätzung nötig ist.

## 1. Zusagen und Befund

| Zusage | Befund |
|---|---|
| Bordkarten und Originale nur für die eigene Person | eingehalten, auch gegenüber Mitreisenden |
| Ausweis und Visum nie teilbar, verschlüsselt | eingehalten |
| Buchungsnummer verschlüsselt, Antwort nur gekürzt | eingehalten; ganz nur für die Person, die sie eingetragen hat |
| Heimatwährung anderer nie sichtbar | in der API eingehalten, im Export verletzt → **behoben** (F-02) |
| Zugriff endet mit der Teilnahme | für die Reise eingehalten; geteilte Dokumente und Offline-Kopien blieben → **behoben** (F-01, F-06) |
| Kontolöschung entfernt alles der Person | private Buchungen in Reisen anderer blieben → **behoben** (F-05) |
| Abmelden leert das Gerät | eingehalten; bei Netzfehler wurde Erfolg vorgetäuscht → **behoben** (F-07) |
| keine Inhalte in Logs | Anwendung eingehalten; Zugriffslogs enthielten Suchtexte → **behoben** (F-13); Fehlerzeilen von nginx nennen sie noch (F-23) |

## 2. Weitergabe an andere

- **Mitreisende** sehen Anzeigename, Rolle, gemeinsame Inhalte und für die Reise geteilte Dokumente. Keine E-Mail-Adresse.
- **Haushalt:** Abwesenheit (Name, Zeitraum) und Ideen nur, wenn die Person es einschaltet.
- **Externe Dienste:** nur nach eigener Entscheidung oder ohne Personenbezug (Tabelle in `TRAVEL_SECURITY_AUDIT.md` § 3).
  Links in Buchungen und Ideen ruft der Server nie ab.

## 3. Verlassen einer Reise

| Daten der Person | danach |
|---|---|
| eigene Dokumente | bleiben bei ihr, werden privat, ohne Verweis auf die Reise |
| eigene Ideen | bleiben, ohne Verweis auf die Reise |
| Zuständigkeit für Aufgaben | wird entfernt |
| gemeinsame Einträge, Ausgaben | bleiben in der Reise |
| eigene „Nur ich“-Buchungen, Notizen, Erinnerungen, Bordkarten | bleiben gespeichert, für niemanden sichtbar; Bordkarten bis 2 Tage nach Reiseende (F-19, Entscheidung offen) |
| Offline-Kopie | verschwindet beim nächsten Laden mit Netz |

## 4. Aufbewahrung und Rechte der Person

| Thema | Stand |
|---|---|
| Bordkarten | 2 Tage nach Flug bzw. Reiseende, setzt den täglichen Lauf `cleanup_expired` voraus |
| Backups | 14 Tage; so lange können gelöschte Daten dort noch liegen |
| Auskunft und Mitnahme | Export als ZIP mit eigenen Dokumenten; Bordkarten-Code und Original sind bewusst nicht enthalten und einzeln abrufbar |
| Löschen | einzeln, je Reise oder mit dem ganzen Konto; Dateien erst nach dem Commit |
| Berichtigen | eigene Einträge bearbeitbar; Angaben einer Bordkarte beim Import, danach durch erneuten Import |
| gemeinsame Einträge nach Kontolöschung | bleiben ohne Personenbezug zum Konto; frei eingetippte Namen in Titeln oder Notizen bleiben stehen |
| Buchungsnummer in gemeinsamen Buchungen nach Kontolöschung | bleibt verschlüsselt gespeichert, abrufbar für niemanden; andere sehen weiter nur die gekürzte Fassung |

## 5. Verbleibende Risiken

| Risiko | Schwere |
|---|---|
| Suchtexte in Fehlerzeilen von nginx (F-23) | niedrig |
| Dokumente außer Ausweis/Visum und Datenbank unverschlüsselt auf dem Server (F-16) | mittel |
| gemeinsamer Schlüssel ohne eigene Einstellung (F-11) | mittel |
| ungesperrtes Gerät: Offline-Daten lesbar (F-18) | niedrig |
| Reste nach dem Verlassen (F-19) | niedrig |

## 6. Vor dem Start zu klären (rechtlich oder im Betrieb)

Datenschutzerklärung mit allen Diensten aus § 2, Aufbewahrung der Zugriffslogs, Vertrag mit dem Hoster, Ort des
zweiten Backups, Meldeweg bei Datenpannen.
