# Lumiknot Home – Dokumente sicher ablegen (Home Phase 07)

> Stand 13.12.2026. Gesamtbild: [HOME_INVENTORY_MANAGEMENT.md](HOME_INVENTORY_MANAGEMENT.md). Gemeinsame Dateiregeln
> aller Bereiche: `backend/core/files.py`. Betrieb und Backup: `deploy/ANLEITUNG.md` § 8.

## 1. Was abgelegt wird

Dokumente sind Anhänge eines Gegenstands (`FolderAttachment`) mit einer **Art** (`doc_type`): Rechnung, Kaufbeleg,
Bedienungsanleitung, Garantieunterlage, Wartungsnachweis, Produktbild, Sonstiges. Optional gehören sie zu einer
Garantie/Frist (`coverage_id`) oder einem Historieneintrag der Wartung (`record_id`); beides muss zum selben
Gegenstand gehören, sonst 400. Ein Produktbild kann als Titelbild (`cover`) gesetzt werden; das erste hochgeladene
Bild wird es automatisch. Höchstens 30 Dokumente je Gegenstand (Verträge: 10).

## 2. Prüfung beim Hochladen (serverseitig)

| Regel | Umsetzung |
|---|---|
| Typ | nur PDF, JPG, PNG, WebP – geprüft am **Inhalt** (Signatur), nicht an Name oder angegebenem Typ; Endung muss zum Inhalt passen (`prepare_upload`, `NOTE_TYPES`) |
| Größe | höchstens 10 MB je Datei; 500 MB je Haushalt |
| Bilder | werden neu kodiert: ohne EXIF/GPS/Kameradaten, richtig gedreht, höchstens 4096 px Kante, höchstens 40 Mio. Pixel (Schutz vor „Bildbomben“) |
| PDF | mit aktiven Inhalten (JavaScript, eingebettete Dateien, Formular-Aktionen) abgelehnt |
| Name | `clean_name`: ohne Pfad, Steuer- und Header-Sonderzeichen, NFC, ≤ 160 Zeichen; nur Anzeigename |
| Speichername | zufällig, `haushalt/<Haushalt>/<uuid>` – der Originalname wird nie Teil des Pfads |
| Fehler | Schlägt das Speichern des Datensatzes fehl, wird die schon geschriebene Datei sofort entfernt |

Die Oberfläche prüft Typ und Größe vorab für eine schnelle Meldung; maßgeblich ist der Server.

## 3. Ablage

Dateien liegen im **privaten Speicher** (`PRIVATE_MEDIA_ROOT`, im Betrieb `/srv/4inone-data/private_media`) –
**außerhalb** von `MEDIA_ROOT` und außerhalb jedes von nginx ausgelieferten Ordners. Es gibt keine öffentliche URL;
die API liefert nie einen Dateipfad (Test `test_download_is_protected_and_has_safe_headers`, Full-Stack-Test prüft,
dass keine `/media/`-Adresse in der Antwort steht).

## 4. Laden nur über die geschützte Schnittstelle

`GET /api/v1/haushalt/ordner/<Gegenstand>/anhaenge/<Datei>/`:

- angemeldet, erwachsenes Mitglied **dieses** Haushalts (Kind-Konto 403, fremder Haushalt 404 – auch mit erratener ID);
- Datei wird über Django gestreamt (`FileResponse`), PDF und Bilder inline, alles mit `?download=1` als Download;
- Kopfzeilen: `X-Content-Type-Options: nosniff`, `Content-Security-Policy: sandbox; default-src 'none'; …`,
  `Cache-Control: no-store`, Dateiname aus `clean_name`;
- die App lädt Dateien als Blob mit dem Zugangs-Token und zeigt sie über eine kurzlebige Objekt-URL, die beim
  Schließen wieder freigegeben wird.

Ändern (`PATCH`: Art, Zuordnung, Anzeigename) dürfen alle Erwachsenen; **Löschen** nur, wer hochgeladen hat, oder ein
Admin.

## 5. Löschen

Wird ein Dokument, ein Gegenstand oder ein Historieneintrag gelöscht, entfernt das `post_delete`-Signal
(`haushalt/signals.py`) die Datei **nach** dem erfolgreichen Abschluss der Transaktion (`on_commit`) – bricht die
Transaktion ab, bleibt die Datei. Fehler beim Entfernen werden protokolliert und brechen nichts ab
(`inventory.remove_file`). Test: `test_deleting_document_item_and_records_removes_files`.

## 6. Verwaiste Dateien aufräumen

Bleibt trotzdem eine Datei ohne Datensatz liegen (Absturz zwischen Schreiben und Speichern, Rücksicherung eines
älteren Datenbankstands), findet sie der tägliche Lauf `manage.py cleanup_expired` (Timer `4inone-cleanup`) über den
Hook `ORPHAN_FILES` (`core/registry.py`, `haushalt/core_hooks.orphan_files`):

- durchsucht nur `haushalt/` im privaten Speicher und vergleicht mit allen `FolderAttachment.file`;
- lässt Dateien **jünger als eine Stunde** in Ruhe (ein laufender Upload wird nie getroffen);
- `--dry-run` zählt nur.

Test: `test_orphan_scan_removes_old_files_without_record_and_keeps_fresh_ones`.

## 7. Backup und Wiederherstellung

Das tägliche verschlüsselte Backup (`deploy/scripts/backup.sh`, Timer `4inone-backup`, `deploy/ANLEITUNG.md` § 8)
sichert Datenbank **und** `private_media` gemeinsam. Wiederherstellen heißt beides aus demselben Backup
zurückspielen: erst die Datenbank, dann `private_media.tar` nach `/srv/4inone-data/` (Befehle in § 8). Werden nur
Dateien eines älteren Stands zurückgespielt, entfernt der Aufräumlauf (§ 6) überzählige Dateien; fehlt eine Datei zu
einem Datensatz, schlägt das Laden fehl und die App zeigt eine Fehlermeldung im Detail – der Datensatz bleibt, die
Person kann die Datei neu hochladen.

Der Datenexport (`datenexport`) enthält die Dokumente des Haushalts als Dateien sowie Fristen, Wartungspläne und
-historie (Kosten anderer ausgenommen).

## 8. Tests

`backend/haushalt/test_inventar_phase07.py`: `test_documents_with_type_and_assignment`,
`test_first_product_photo_becomes_the_cover`, `test_maintenance_proof_is_linked_to_the_record`,
`test_unknown_type_and_foreign_assignment_are_rejected`, `test_invalid_and_too_large_files_are_rejected`,
`test_up_to_thirty_documents_per_item`, `test_download_is_protected_and_has_safe_headers`,
`test_deleting_document_item_and_records_removes_files`, `test_orphan_scan_removes_old_files_without_record_and_keeps_fresh_ones`,
`test_foreign_household_and_children_cannot_reach_inventory`; `test_ordner_anhaenge.py` (gemeinsame Anhangsregeln);
`reisen/test_security.py` (gemeinsame Prüfung `prepare_upload`); Frontend `folder-attachments.spec.ts` (Hochladen mit Art, falscher Typ, Löschen, axe),
`e2e-fullstack/inventar-phase07.spec.ts` (PDF ja, Text und getarntes PDF nein, geschützt laden, fremdes Konto 404).
