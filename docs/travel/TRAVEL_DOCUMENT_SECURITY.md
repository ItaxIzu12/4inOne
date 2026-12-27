# Lumiknot Travel — Dokument- und Dateisicherheit

Stand 04.12.2026 · verbindlich. Wie Reisedokumente, Ideenfotos und Bordkarten-Dateien geprüft, gespeichert,
ausgeliefert und gelöscht werden. Code: `core/files.py` (gemeinsame Prüfung aller Uploads), `reisen/documents.py`,
`reisen/document_views.py`, `reisen/idea_views.py`, `reisen/boarding.py`, `reisen/file_cleanup.py`, `reisen/crypto.py`.

Kennzeichnung: ✅ umgesetzt und getestet · ⚠️ teilweise · ❌ nicht umgesetzt.

---

## 1. Was wo landet

| Datei | gespeichert? | wie |
|---|---|---|
| Reisedokument (PDF, PNG, JPG, WebP) | ja, optional – ein Dokument geht auch ohne Datei | privater Speicher; Ausweis/Visum verschlüsselt |
| Foto einer Reiseidee | ja | privater Speicher, ohne EXIF neu kodiert |
| Bordkarte (.pkpass, Screenshot, PDF) | **nein** – nur der ausgelesene Code | Code verschlüsselt in der Datenbank; die Datei wird nur im Speicher gelesen |
| Buchungsnummer | – | verschlüsselt in der Datenbank, Antworten zeigen nur `reference_hint` |

## 2. Speicherung

| Maßnahme | Stand |
|---|---|
| Ablage in `PRIVATE_MEDIA_ROOT` außerhalb von `MEDIA_ROOT` und Code, ohne URL (`base_url=None`) – nie direkt vom Webserver erreichbar | ✅ `core/files.private_storage`, Systemprüfung `core/checks.py` |
| Speichername zufällig (`reisen/<Konto>/<uuid>`), der Originalname ist nie Teil des Pfads – kein Path Traversal möglich | ✅ `travel_document_path`, `test_manipulated_filenames…` |
| Speicherort wird bei jedem Zugriff gelesen (Tests schreiben nie in den echten Speicher) | ✅ seit 04.12.2026 (`PrivateStorage`; vorher landeten Testdateien im Entwicklungsordner) |
| Ausweis und Visum zusätzlich verschlüsselt (Fernet, Schlüsselring `crypto.DOCUMENTS`) | ✅ |
| übrige Dokumente und Fotos verschlüsselt | ❌ im Klartext auf dem Volume; Schutz durch Rechte des Volumes und das verschlüsselte Backup. Plattenverschlüsselung des Servers ist Sache des Betriebs und hier **nicht geprüft** |
| Kontingent 250 MB je Person (Dokumente plus Fotos), höchstens 2000 Dokumente | ✅ |

## 3. Prüfung beim Hochladen (`core/files.prepare_upload`)

| Prüfung | Stand |
|---|---|
| Größe höchstens 10 MB je Datei (vor dem Lesen) | ✅ `test_too_large_file_is_rejected` |
| Typ am **Inhalt** (Magic Bytes), nicht am Namen; Endung muss zum Inhalt passen | ✅ |
| nur nicht-aktive Formate; HTML/SVG/Markup nie, auch nicht als „Text“ | ✅ |
| Reisedokumente nur PDF, PNG, JPG, WebP | ✅ `test_disallowed_file_types…` |
| Bilder neu kodiert: ohne EXIF/GPS, gedreht, höchstens 4096 px; mehr als 40 Megapixel abgelehnt (Dekompressionsbombe) | ✅ |
| **PDF mit aktiven Inhalten abgelehnt**: `/JavaScript`, `/JS`, `/Launch`, `/EmbeddedFile(s)`, `/RichMedia`, `/XFA`, `/SubmitForm`, `/ImportData` – auch als `#xx` kodierte Namen und in Flate-gepackten Objekt-Streams (`/ObjStm`, höchstens 200 Streams und 20 MB entpackt) | ⚠️ seit 04.12.2026, Prüfung am Text: Streams mit anderen Filtern (LZW, ASCIIHex …) und verschlüsselte PDFs werden nicht entpackt (§ 6) |
| Archive (Word/Excel, Wallet-Datei): höchstens 2000 Einträge, 100 MB entpackt, Verhältnis höchstens 200:1, keine verschlüsselten Einträge, keine Pfade mit `..`, `/` oder Laufwerk | ✅ seit 04.12.2026 (`archive_is_safe`), `test_manipulated_archives…`, `test_manipulated_wallet_file…` |
| Wallet-Datei: nur `pass.json`, höchstens 512 KB entpackt; Datei höchstens 5 MB | ✅ |
| Bordkarten-PDF: höchstens 3 Seiten gerendert, 4000 px, Bild höchstens 40 Megapixel | ✅ |
| Bordkarten-PDF auf aktive Inhalte prüfen | ❌ bewusst nicht: die Datei wird nicht gespeichert und von pdfium ohne Formular-/Skript-Umgebung nur gerastert. Restrisiko ist eine Lücke in pdfium (§ 6) |
| Virenscanner (z. B. ClamAV) | ❌ nicht vorhanden |

### Quarantäne

Verdächtige Dateien werden **abgelehnt und nie gespeichert**: Die Prüfung läuft im Speicher bzw. in Djangos
temporärer Upload-Datei, bevor etwas im privaten Speicher landet. Abgelehnt heißt damit: nicht in Umlauf. Eine
eigene Quarantäne-Ablage mit späterer Freigabe gibt es nicht ❌. Sie wäre erst mit einem Virenscanner sinnvoll und
bräuchte eine Freigabe für die Infrastruktur.

## 4. Auslieferung (`documents/<id>/file/`, `ideas/<id>/image/`)

| Maßnahme | Stand |
|---|---|
| nur über Endpunkte mit derselben Sichtbarkeitsabfrage wie die Liste; fremd → 404 | ✅ `test_downloads_only_for_owner_or_shared…` |
| Ausweis/Visum nie für Mitreisende, auch nicht nachträglich teilbar | ✅ |
| `Content-Type` aus der Prüfung (nicht vom Client), `X-Content-Type-Options: nosniff`, `Cache-Control: no-store` | ✅ |
| `Content-Disposition` mit bereinigtem Namen (ohne Pfad, Steuerzeichen, `"<>|*?:;`) – keine Header-Injektion | ✅ `test_manipulated_filenames…` |
| inline nur für PDF und Bilder, sonst Download | ✅ |

## 5. Löschen

| Weg | Datei weg? | Stand |
|---|---|---|
| Dokument oder Idee löschen | ja, nach dem Commit | ✅ `reisen/file_cleanup.py` |
| Datei ersetzen oder entfernen | alte Datei nach dem Commit | ✅ seit 27.12.2026 auch beim Ersetzen |
| Konto löschen (CASCADE) | ja, nach dem Commit | ✅ seit 04.12.2026; vorher blieben Dateien liegen |
| Löschen in der Datenbank scheitert | Datei bleibt (kein Datenverlust ohne Commit) | ✅ `test_failed_database_delete_keeps_the_file` |
| Reise löschen | Dokumente bleiben bei der Eigentümerin (`trip` wird leer) | ✅ gewollt: Ausweis gehört der Person, nicht der Reise |
| Bordkarten | automatisch 2 Tage nach Reiseende bzw. Flugtag (`cleanup_expired`) | ✅ |
| Dateien aus Kontolöschungen **vor** dem 04.12.2026 | bleiben verwaist im Speicher | ⚠️ kein Aufräumbefehl; Liste und Löschung nur nach Freigabe (Datenlöschung) |
| sicheres Überschreiben auf dem Datenträger | – | ❌ Dateisystem-Löschung; auf SSDs ohnehin nicht verlässlich. Schutz: verschlüsselte Ausweise, Plattenverschlüsselung im Betrieb |

## 6. Restrisiken

- Die PDF-Prüfung ist eine Strukturprüfung, kein vollständiger Parser. Ein PDF kann aktive Inhalte in Streams mit
  exotischen Filtern verstecken. Mildernd: PDFs werden nur im PDF-Betrachter des Browsers angezeigt, der Skripte
  isoliert oder gar nicht ausführt, und nie auf dem Server ausgeführt.
- pdfium (Bordkarten) und Pillow (Bilder) parsen fremde Dateien. Mildernd: Größen- und Pixelgrenzen, der Container
  hat nur zwei beschreibbare Pfade, die CI prüft Python-Abhängigkeiten mit `pip-audit`. Automatische Updates
  (z. B. Dependabot) gibt es nicht ⚠️.
- Kein Virenscanner: Eine Datei kann harmlos aussehen und trotzdem Schadcode für andere Programme enthalten, etwa für
  einen PDF-Leser mit bekannter Lücke, der die heruntergeladene Datei öffnet.
