# Reisen – Dokumentverwaltung

Stand 05.12.2026. Baut auf Reisen V2 Stufe 4 auf (`docs/REISEN_V1.md` › „Reisen V2 Stufe 4“). Sicherheit:
`TRAVEL_DOCUMENT_SECURITY.md`. Checklisten: `TRAVEL_CHECKLIST_SYSTEM.md`.

## 1. Ziel und Abgrenzung

- Reiseunterlagen an **einem** Ort: mit Ablaufdatum, Notiz, Reise und Buchung, optional mit Datei.
- **Kein Pflicht-Scan.** Für Reisepass und Personalausweis genügen Name und Ablaufdatum. Lumiknot verlangt nie eine
  Ausweiskopie. Legt jemand doch einen Scan ab, wird er verschlüsselt und bleibt privat (D32).
- Gültigkeit ist ein **Hinweis, keine Einreiseberatung**. Lumiknot kennt die Regeln der Länder nicht.
- Dateien liegen im bestehenden privaten Speicher (`PrivateStorage`, `core/files.prepare_upload`). Es gibt **keinen
  zweiten Speicher**: Bordkarten-Originale (`BoardingPassFile`) nutzen denselben Speicher und dasselbe Kontingent.

## 2. Arten

| Art (`category`) | Anzeige | Typisch |
|---|---|---|
| `BOOKING` | Buchungsbestätigung | Pauschalreise, Mietwagen-Voucher |
| `FLIGHT` | Flugunterlagen | Flugbuchungsbestätigung, E-Ticket |
| `HOTEL` | Hotelunterlagen | Hotelbestätigung |
| `TRANSPORT` | Transportbuchung (**neu**) | Bahn-, Bus-, Fährticket |
| `RESERVATION` | Reservierung (**neu**) | Restaurant, Museum, Führung |
| `INSURANCE` | Reiseversicherung | Auslandskranken-, Rücktrittsversicherung |
| `ID` | Ausweis / Reisepass | Ablaufdatum, Datei verschlüsselt, immer privat |
| `VISA` | Visum / Einreise | wie `ID` |
| `HEALTH` | Gesundheit | Impfnachweis |
| `OTHER` | Sonstiges | alles andere |

**Eigene Bezeichnung** (`custom_category`, 60 Zeichen) ersetzt die Art in der Anzeige, z. B. „Impfpass“. Unbekannte
Arten lehnt der Server ab.

## 3. Angaben

| Feld | Pflicht | Regel |
|---|---|---|
| `title` | ja | 120 Zeichen |
| `trip` | nein | nur Reisen, die die Person bearbeiten darf; ohne Reise = reiseunabhängig (Reisepass, Jahrespolice) |
| `booking` | nein | Buchung **derselben** Reise, die die Person sieht (`SET_NULL`) |
| `valid_until` | nein | Datum |
| `remind_days_before` | nein | **neu**: 1–365, nur mit `valid_until`. Wird das Datum entfernt, verfällt die Erinnerung. |
| `issuing_country` | nein | nur Ausweis/Visum |
| `note` | nein | persönliche Notiz, 500 Zeichen, in der Liste einzeilig |
| `visibility` | – | `PRIVATE` oder `TRIP` (nur mit Reise, nie bei Ausweis/Visum) |
| Datei | nein | PDF, JPG, PNG, WebP; 10 MB; Typ am Inhalt geprüft |

## 4. Erinnerung vor Ablauf (vorbereitet)

- Ohne eigene Erinnerung zeigt Lumiknot ein Dokument 30 Tage vor Ablauf unter **„Bitte prüfen“**. Abgelaufene
  Dokumente und Dokumente, die vor Reiseende ablaufen, stehen dort immer.
- Mit `remind_days_before` (Auswahl: 1 Woche, 1 Monat, 3 Monate, 6 Monate) beginnt der Hinweis an diesem Tag, z. B.
  6 Monate vor Ablauf eines Reisepasses.
- `reminderDate()` (`shared/document-logic.ts`) liefert den Tag der Erinnerung. Das ist die Grundlage für spätere
  Benachrichtigungen (Push, E-Mail-Zusammenfassung). **Diese Benachrichtigungen sind nicht gebaut.** Heute wirkt die
  Erinnerung nur in der Anzeige („Bitte prüfen“, Ton bernstein).

## 5. Seite „Dokumente & Checklisten“

- **Suche** über Name, eigene Bezeichnung, Art, Reise, Notiz und Dateiname, ohne Groß-/Kleinschreibung.
- **Filter:** Art (Auswahl) und Status als Chips: Alle · Bitte prüfen · Mit Datei · Ohne Datei. Darunter steht
  „n von m Dokumenten“ mit „Filter zurücksetzen“; ohne Treffer ein kurzer Hinweis.
- Gliederung wie bisher: Bitte prüfen → Reiseunabhängig → je Reise. Der Filter wirkt auf alle Abschnitte.
- Je Dokument: Symbol der Art, Name, Gültigkeit in Worten (Farbe nur zusätzlich), Reise, Sichtbarkeit, Notiz.
  **Öffnen** (Vorschau im Browser), **Herunterladen** (mit gespeichertem Dateinamen), Offline (Stufe 7), Bearbeiten.
- Die Liste ist ruhig, ohne Bilder; auf dem Handy untereinander, Ziele ≥ 44 px.

## 6. Bearbeiten und Löschen

- Alle Angaben lassen sich ändern (`PATCH`), auch die Datei ersetzen.
- **Datei entfernen** (`remove_file: true`): Die Datei wird gelöscht, die Angaben bleiben. Die Datei verschwindet erst
  nach dem Commit aus dem Speicher (`transaction.on_commit`), so bleibt bei einem Fehler nichts halb gelöscht.
- **Dokument löschen**: Rückfrage im Dialog; Datei über `reisen/file_cleanup.py` nach dem Commit.
- Nur die Besitzerin oder der Besitzer darf ändern und löschen. Mitreisende sehen geteilte Dokumente nur (403 beim
  Ändern, 404 für Fremde).

## 7. Vorschau und Download

`GET documents/<id>/file/` mit `Cache-Control: no-store`, `X-Content-Type-Options: nosniff`,
`Content-Security-Policy: default-src 'none'; img-src 'self' data: blob:; style-src 'unsafe-inline'; sandbox` und
`Referrer-Policy: no-referrer`. Der Browser lädt die Datei mit dem Token als Blob, nie über eine öffentliche Adresse.
Die Blob-Adresse wird nach 60 s verworfen.

## 8. API

| Endpunkt | Änderung |
|---|---|
| `GET/POST documents/`, `GET/PATCH/DELETE documents/<id>/` | neue Arten `TRANSPORT`, `RESERVATION`; Feld `remind_days_before`; `remove_file` (nur schreiben) |
| `GET documents/<id>/file/` | zusätzlich CSP und `Referrer-Policy` |

Migration `reisen/0029_documents_checklists` (nur hinzufügend: ein Feld, zwei Auswahllisten erweitert,
`category` 10 → 12 Zeichen).

## 9. Verbindungen zu anderen Bereichen

Nicht gebaut, bewusst (Memory „Bereiche vor Connections“): Eine Versicherung könnte als Vertrag im Haushalt
erscheinen, ein ablaufender Reisepass als Aufgabe. Beides ginge über die Connection Engine (`backend/connections/`)
und wird erst gebaut, wenn alle vier Bereiche fertig sind. Bis dahin entsteht nichts doppelt.

## 10. Tests

`backend/reisen/test_documents_checklists.py`: alle Arten mit Reise und Buchung, eigene/unbekannte Art,
Erinnerungsregeln, Datei entfernen (Speicher nach dem Commit), Vorschau-/Download-Header, Rechte (Mitreisende,
Fremde, fremde Reise und Buchung). `backend/reisen/test_documents.py` (bestehend). Frontend:
`shared/document-logic.spec.ts` (Erinnerung, Suche, Filter), `e2e/reisen.spec.ts` (Suche und Filter mit axe).
