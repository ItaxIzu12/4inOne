# Planner Phase 07 – Persönliche Notizen & Wissen

Stand 10.12.2026. Grundlage: `00-masterprompt.md`, `02-backend-architecture.md` (Ordner, Schlagwörter, Archiv,
Versionen), `03-design-system.md`, `06-tasks.md` (Navigation, Rückgängig). Notizen sind der vierte Reiter der
Organisation (`/organisation?tab=notes`). Phase 07 macht aus der Zettelwand mit Dialog eine ruhige, private
Schreibumgebung: eigener Editor mit wenigen Formaten, Autosave, Ordner, Schlagwörter, Favoriten, Archiv, Export und
Verknüpfungen. Lumiknot Notes ist bewusst **keine** Notion-Kopie: keine Blöcke, keine Datenbanken, keine Seiten in
Seiten, keine Einbettungen.

Code:

- Frontend `frontend/src/app/features/organization/notes/` – `org-notes.*` (Navigation, Liste, Schreibfläche,
  Konflikte, andere Tabs), `note-editor.*` (TipTap-Editor mit Leiste), `note-autosave.ts` (Speichern ohne Angular);
  Format ohne Angular in `shared/note-format.ts`; Navigation gemeinsam mit den Aufgaben in `shared/planner-nav.scss`.
- Backend `backend/organisation/` – `note_format.py` (Prüfen, Säubern, Maskieren, Klartext), `PersonalNote.body_format`
  (`models.py`), Prüfung im `PersonalNoteSerializer` (`serializers.py`), `NoteViewSet.restore`/`export` (`views.py`).
- Connection Engine: Art `NOTE` (`connections/models.py`, `registry.py`), Suche im Inhalt (`services.py`).
- Migrationen: `organisation/0015_note_format.py`, `connections/0011_note_object_type.py`.

## 1. Editor-Architektur

**Entscheidung (10.12.2026, vom Nutzer gewählt): TipTap 3** (`@tiptap/core`, `@tiptap/pm`, `@tiptap/starter-kit`,
`@tiptap/extension-list`, `@tiptap/extensions`, je `^3.35.2`, MIT-Lizenz, geprüft). Begründung: ProseMirror ist das
erprobte Fundament für Rich Text mit eigenem Schema; TipTap liefert Rückgängig/Wiederholen, Listen, Checklisten,
Markdown-Kürzel beim Tippen und Barrierefreiheit der Checkboxen, ohne dass Lumiknot einen Editor selbst schreibt. Ein
`contenteditable` mit `execCommand` wäre veraltet und unsicher (HTML im DOM), eine Textarea mit Markdown zu technisch.
Kein Angular-Wrapper-Paket: der Editor hängt direkt an einem Element der Komponente (`afterNextRender`).

| Teil | Aufgabe |
| --- | --- |
| `NoteEditor` | Hält eine TipTap-Instanz. Eingang `content` (`key`, `revision`, `body`, `format`), Ausgang `changed` (Markdown). Neue Notiz oder neuer Stand von außen ersetzt den Inhalt **ohne** Änderungsmeldung und mit frischem Verlauf – „Rückgängig“ holt nie den Text der vorher geöffneten Notiz zurück. |
| Schema | StarterKit mit Überschrift 1–3, Absatz, Zeilenumbruch, fett, kursiv, Aufzählung, nummerierte Liste, Link, Rückgängig/Wiederholen; dazu `TaskList`/`TaskItem` (verschachtelbar) und `Placeholder`. **Abgeschaltet:** Code, Codeblock, Zitat, Trennlinie, durchgestrichen, unterstrichen. Was beim Einfügen nicht ins Schema passt, wird Text. |
| Leiste | Absatzformat (Text, Überschrift 1–3) · Fett · Kursiv · Aufzählung · Nummeriert · Checkliste · Link · Rückgängig · Wiederholen. `role="toolbar"`, Knöpfe mit `aria-pressed`, ≥ 40 px (Handy 44 px). |
| Kürzel | ⌘/Strg+B, I, Z, ⇧Z, K (Link); beim Tippen `# `, `## `, `### `, `- `, `1. `, `[ ] `. |
| Links | Eigene Eingabe unter der Leiste; „lumiknot.de“ wird `https://…`, eine Mail-Adresse `mailto:…`. Alles außer http, https, mailto, tel wird abgelehnt („Bitte eine Web-Adresse, E-Mail oder Telefonnummer …“). Links öffnen nicht beim Klicken im Editor, haben `rel="noopener noreferrer nofollow"`. |
| Handy | Leiste fest am unteren Rand; ihr Abstand folgt der Bildschirmtastatur (`visualViewport` → `--kb-offset`), damit sie über der Tastatur bleibt. Absatzformat dann nur als Symbol. |

Neue Symbole im bestehenden Satz `app-icon` (keine zweite Bibliothek): `bold`, `italic`, `heading`, `list-ordered`,
`list-checks`, `undo`, `redo`.

## 2. Speicherformat

**Lumiknot-Markdown** im bestehenden Feld `body` (höchstens 50 000 Zeichen), gekennzeichnet durch
`body_format = 'markdown'`. Es wird **nie HTML gespeichert** und nie HTML gerendert.

| Element | Schreibweise |
| --- | --- |
| Überschrift | `# `, `## `, `### ` |
| Absatz | Leerzeile dazwischen; ein einzelner Zeilenumbruch bleibt Zeilenumbruch im Absatz |
| fett / kursiv | `**fett**`, `_kursiv_` (beim Lesen auch `*kursiv*`; `_` im Wort und `__` bleiben Text) |
| Aufzählung / nummeriert | `- Punkt`, `1. Punkt`; zwei Leerzeichen Einrückung je Ebene |
| Checkliste | `- [ ] offen`, `- [x] erledigt` |
| Link | `[Text](https://…)` – nur http, https, mailto, tel |
| Maskieren | `\` vor `\ * _ [ ]` und vor Zeilenanfängen, die sonst Markdown wären (`\# `, `\- `, `1\. `) |

- Der Browser liest Markdown direkt in das JSON-Dokument des Editors (`markdownToDoc`) und schreibt es zurück
  (`docToMarkdown`) – ohne Umweg über HTML. Hin und zurück ist verlustfrei (Unit-Test „Rundreise“).
- **Ältere Notizen** behalten `body_format = 'text'` (Migration `0015` setzt bestehende Zeilen auf `text`, neue auf
  `markdown`). Sie werden als Klartext gelesen – nichts darin wird als Markdown gedeutet; Zeilen mit „•“/„-“ werden
  Aufzählung wie vorher. Beim ersten Bearbeiten speichert der Editor sie maskiert als Markdown.
- Schnellnotizen werden beim Speichern maskiert (`escapeMarkdown`), damit `*` und `[` darin Text bleiben.
- Vorschau, Suche und Titel ohne Titel nutzen Klartext ohne Markdown-Zeichen (`noteText`, `noteLines`, `noteTitle`).

## 3. Bedienung

- **Navigation** (am Rechner links, 200 px; unter 1200 px und am Handy eine wischbare Zeile): Alle Notizen · Favoriten
  · Zuletzt bearbeitet (7 Tage) · Archiv (lädt beim ersten Öffnen), darunter Ordner (anlegen, umbenennen, löschen mit
  Bestätigung – die Notizen bleiben ohne Ordner) und benutzte Schlagwörter als Filter. Ansicht und Sortierung merkt
  sich das Gerät (`4io-org-notizen-ansicht`, `4io-org-notizen-sortierung`).
- **Liste** (300 px): Kopf mit Zahl und „Neue Notiz“, Suche über Titel und Klartext, Sortierung (zuletzt bearbeitet,
  zuletzt erstellt, Titel A–Z), „Schnell notieren …“ (Enter speichert ohne Editor). Zeilen statt Karten: Titel, eine
  Zeile Vorschau, Ordner · Anhänge · Datum, Stern (Favorit, `pinned`) beim Überfahren oder wenn gesetzt.
- **Schreibfläche**: Status links oben, Stern, Menü (Als Markdown/Text exportieren, Archivieren/Wiederherstellen,
  Löschen). Titel groß und ohne Rahmen (Enter springt in den Text), darunter Ordner-Auswahl und Schlagwörter
  (`#name`, „+ Schlagwort“ legt fehlende an). Dann Leiste und Text (Lesebreite 70 Zeichen, Zeilenhöhe 1,65), darunter
  Anhänge (werden sofort hochgeladen) und „Verknüpft mit“.
- **Neue Notiz** übernimmt Ordner, Schlagwort-Filter und Favoriten-Ansicht; sie entsteht erst mit dem ersten Zeichen
  (leere Notizen werden nie angelegt). Von außen: Kopfknopf „Notiz erstellen“, Übersicht „Schnell anlegen“, Startseite
  `?neu=notiz`, Deep-Link `?kind=note&id=…` (Suche, Verknüpfungen) öffnet die Notiz im Reiter.
- **Handy** (≤ 900 px): erst die Liste, eine Notiz öffnet den Editor im ganzen Bildschirm (über Kopfzeile und unterer
  Navigation, `--z-overlay`), oben „‹ Notizen“ (speichert sofort), Leiste über der Tastatur.

## 4. Autosave und Konflikte

`NoteAutosave` (ohne Angular, Unit-Tests in `note-autosave.spec.ts`):

| Regel | Umsetzung |
| --- | --- |
| Verzögert | 1 s nach der letzten Änderung; sofort beim Wechsel der Notiz, „‹ Notizen“, Tab im Hintergrund (`visibilitychange`), Verlassen der Seite und Zerstören des Bausteins. |
| Eine Anfrage | Nie zwei Anfragen gleichzeitig. Was während einer Anfrage geschrieben wird, geht danach mit der **neuen** Version raus. Eine ältere Antwort kann so keinen neueren Stand überschreiben. |
| Version | Jede Änderung trägt die zuletzt bestätigte `version`; der Server lehnt Veraltetes mit 409 ab (`VersionedMixin`). Favorit, Ordner, Schlagwörter laufen durch dieselbe Warteschlange (`setMeta`), sonst würden sie die Version erhöhen und einen falschen Konflikt erzeugen. |
| „Gespeichert“ | Erst nach bestätigter Antwort **und** nur, wenn seitdem nichts Neues geschrieben wurde. Anzeige: Ungespeicherte Änderungen · Speichert … · Gespeichert HH:MM · Speichern fehlgeschlagen – neuer Versuch gleich · Offline – wird gespeichert, sobald die Verbindung zurück ist · Fehlermeldung · Woanders geändert (`role="status"`, `aria-live="polite"`). |
| Fehler | Ohne Verbindung (0), 5xx und 429: erneut nach 2 s, 5 s, 15 s, 30 s, danach alle 30 s. Prüffehler (400): Meldung des Servers, **kein** automatisches Wiederholen, „Erneut versuchen“. Der Text bleibt immer im Editor. Zu lange Notizen (> 50 000) werden gar nicht erst geschickt (Hinweis). |
| Konflikt (409) | Zustand „Woanders geändert“, die Fassung des Servers wird geladen, gespeichert wird erst nach einer Wahl: **Meine Fassung behalten** (überschreibt bewusst mit der neuen Version), **Andere Fassung laden** (verwirft den eigenen Stand), **Meine als Kopie sichern** (neue Notiz „… (Kopie)“, dann die andere Fassung). |
| Andere Tabs | `BroadcastChannel('lumiknot-notes')` meldet nach jedem Speichern nur **Id und Version** (nie Inhalt). Ist in diesem Tab nichts offen, wird der neuere Stand übernommen; ist etwas offen, meldet die nächste Speicherung den Konflikt. Gelöscht/archiviert woanders: Liste und Schreibfläche folgen. |
| Verlassen | Seite schließen mit offenen Änderungen: Speichern wird angestoßen und der Browser fragt nach (`beforeunload`). Notiz wechseln bei Fehler oder Konflikt: Bestätigung „Änderungen verwerfen?“. Ohne Verbindung darf gewechselt werden – die Speicherung läuft im Hintergrund weiter. |
| Last | Höchstens etwa eine Anfrage je Sekunde und Notiz; das Schreib-Limit `organisation_write` (120/min) reicht. Bewusst **keine** Kopie im Gerätespeicher (`localStorage`): Notizinhalte bleiben nach dem Abmelden nicht auf geteilten Geräten liegen. |

## 5. Sicherheit

- **Kein HTML**: gespeichert wird Markdown; der Browser baut daraus ProseMirror-Knoten, nie `innerHTML`. `<script>`
  oder `<img onerror>` in einer Notiz bleiben sichtbarer Text (E2E „XSS“).
- **Links nach Allowlist**: http, https (mit Host), mailto, tel – im Browser (`isSafeUrl`, Link-Eingabe, TipTap
  `isAllowedUri`, Lesen und Schreiben) und **auf dem Server** (`note_format.safe_url`, `validate_body`): unsichere
  Links (`javascript:`, `data:`, `vbscript:`, `file:`, `//host`, mit Steuerzeichen) → 400 „Links sind nur mit http,
  https, mailto oder tel erlaubt.“. Maskierte Klammern `\[x\](…)` sind Text.
- **Säubern auf dem Server**: Steuerzeichen und Richtungszeichen (Bidi) werden entfernt (NUL lehnt DRF ab), Länge
  höchstens 50 000, leere Notiz 400. Archivierte Notizen lassen sich nur wiederherstellen, nicht bearbeiten (400).
- **Rechte**: `OwnedViewSet` – fremde Notizen 404 (lesen, ändern, archivieren, exportieren, löschen).
  `OwnedRelatedField` lehnt fremde Ordner, Schlagwörter und Projekte ab. Verknüpfungen nur zwischen eigenen,
  sichtbaren Einträgen (Registry `visible`/`editable`).
- **Logs**: Notizinhalte erscheinen nicht in Logs (Test `test_note_content_is_not_logged`); Fehlermeldungen nennen nur
  Felder. Der BroadcastChannel trägt nur Id und Version.
- **Export**: `Content-Disposition: attachment`, `X-Content-Type-Options: nosniff`, Dateiname bereinigt.

## 6. Verknüpfungen

Neue Art `NOTE` („Notiz“, Symbol `file-text`) in der Connection Engine, Beziehung „Gehört zusammen“ zu Aufgabe, Termin,
Projekt/Ziel, Reise, Gerät und Vertrag. Gespeichert wird nur der Verweis (Art + Id), nie kopierter Inhalt. Titel in
Verknüpfungen: Titel oder erste Zeile ohne Markdown (≤ 60 Zeichen); Untertitel „Notiz · Ordner · Archiviert“. Die
Auswahl sucht auch im Inhalt. Löschen einer Notiz entfernt ihre Verknüpfungen (`post_delete` wie bei allen Arten).
Ziel des Links: `/organisation?kind=note&id=…`. Demo: gleiche Paare in `DEMO_PAIRS`.

## 7. Export, Archiv, Wiederherstellen

- `GET notes/<id>/export/?as=md|txt` (nicht `?format=` – den Parameter nutzt DRF für die Antwortart). Markdown: `# Titel`
  (maskiert), Leerzeile, Inhalt; ältere Klartext-Notizen maskiert. Text: Titel, Leerzeile, Klartext (Listen mit „•“,
  „1.“, „[x]“, Links als „Text (URL)“).
- **Archivieren** (`POST …/archive/`): Notiz verschwindet aus allen Ansichten außer „Archiv“, bleibt mit Anhängen,
  Ordner und Verknüpfungen erhalten, ist nur lesbar; „Rückgängig“ in der Rückmeldung.
- **Wiederherstellen** (`POST …/restore/`): zurück in „Alle Notizen“; liegt sie in einem inzwischen archivierten
  Ordner, kommt sie ohne Ordner zurück.
- **Löschen**: mit Bestätigung, endgültig samt Anhängen; Archivieren wird als Alternative genannt.
- Datenexport des Kontos (`datenexport`) enthält `body_format` automatisch (kein neues Modell).

## 8. API-Verträge

| Endpunkt | Neu in Phase 07 |
| --- | --- |
| `notes/` POST/PATCH | `body_format` (`markdown` Standard, `text` nur ältere), Prüfung von Länge, Links, Steuerzeichen; PATCH mit `version` (409 bei veraltet); archivierte nur `pinned` |
| `notes/<id>/restore/` | Ordner wird geleert, wenn er archiviert ist |
| `notes/<id>/export/?as=md\|txt` | Datei-Download |
| `connections/…` | Art `NOTE` in Optionen, Kandidaten (Suche im Inhalt), Liste, Zusammenfassung |

## 9. Tests (10.12.2026)

| Ebene | Datei | Inhalt |
| --- | --- | --- |
| Backend | `organisation/test_planner_notes.py` (24) | Format und Rundreise, Bearbeiten mit Version und 409, ältere Klartext-Notizen, Länge/leer, 8 unsichere Link-Formen, sichere Schemata, HTML als Text + Steuerzeichen, maskierte Klammern, keine Inhalte im Log, Ordner/Schlagwörter/Favorit, fremde Ordner/Schlagwörter/Projekte, Archiv (verbergen, sperren, wiederherstellen, Ordner-Regel), Export md/txt, Isolation, Verknüpfungen |
| Backend | `connections/tests/test_matrix.py`, `test_registry_contract.py`, `test_connections.py` | `NOTE` in Fabrik, Vertrag gegen die Domain-API (Sichtbarkeit für Eigentümer, Mitbewohner, Kind, Fremde) und Optionen |
| Unit | `shared/note-format.spec.ts` (8) | Lesen, Rundreise, Maskieren, XSS, Allowlist, ältere Notizen, Klartext, Unterstriche |
| Unit | `notes/note-autosave.spec.ts` (8) | Verzögerung + Bestätigung, eine Anfrage, Offline-Wiederholung, Prüffehler, Konflikt mit Wahl, Fassung übernehmen, leere neue Notiz, Felder in der Warteschlange |
| E2E | `e2e/planner-notes.spec.ts` (12) | Anlegen mit Leiste und Kürzeln, Rundreise, Rückgängig nicht über Notizen hinweg, Suche; Links; Archiv/Rückgängig/nur lesen/Wiederherstellen; Export; Ordner, Favorit, ältere Notiz; Speicherfehler mit Wiederholung; Prüffehler; drei Konfliktwege; XSS; Handy-Vollbild; axe bei 390/1440 hell/dunkel |
| E2E | `e2e/organisation.spec.ts` | Notiz im Ende-zu-Ende-Lauf (360/1440) mit Editor und Autosave, Schnellnotiz |

Ergebnisse der Läufe: siehe § 11.

## 10. Bewusst nicht in Phase 07

Keine Blöcke, Tabellen, Bilder im Text, Einbettungen, Unterseiten, Vorlagen oder Zusammenarbeit in Echtzeit; kein
Markdown-Import; keine Volltextsuche auf dem Server über alle Notizen (die Liste sucht im Browser über die geladenen
Notizen, die Verknüpfungsauswahl auf dem Server); keine Offline-Kopie im Gerät; keine KI. Ordner haben eine Ebene.
Phase 08 ist nicht begonnen.

## 11. Ergebnisse der Läufe (10.12.2026)

Alle Läufe auf Testdatenbanken bzw. gegen die Demo und gemockte Server – keine Nutzerdaten.

| Lauf | Ergebnis |
| --- | --- |
| Backend `pytest -q` (gesamt) + `manage.py check` + `makemigrations --check` | 2092 bestanden, 1 fehlgeschlagen; check und Migrationen ohne Befund. Der Fehler (`test_qa2_04…`) lag am Test: er suchte „39“ im ganzen Ergebnis und traf die Id des Vertrags, sobald die Id-Folge (mehr Zeilen durch `NOTE`) eine 39 enthielt. Jetzt sucht er den Betrag selbst; Datei danach 35/35. |
| `test_planner_notes.py` | 24/24 |
| `npx ng test --watch=false` | 914/914 (125 Dateien); angepasst: Paar-Zahl der Demo-Verknüpfungen 16 → 22 |
| `npx ng build` | ohne Warnungen |
| `check:architecture`, `check:brand`, `check:docs` | ohne Befund |
| Playwright `planner-notes` | 12/12 (mit `--repeat-each 2` 24/24) |
| Playwright `organisation`, `planner-tasks`, `planner-overview`, `planner-calendar`, `connections-demo`, `note-attachments`, `persistence-audit` | 68/68 (zusammen mit `planner-notes`); `note-attachments` und `persistence-audit` auf Autosave umgestellt (kein Dialog, kein Speichern-Knopf mehr), `connections-demo` bietet am Gerät zusätzlich „Notiz“ an |
| Browser (Demo, 1440 und 375 px) | Darstellung, Autosave-Status, neue Notiz, Rückgängig je Notiz, Handy-Vollbild geprüft; dunkel über die axe-Läufe (390/1440) abgedeckt |

Gefunden und behoben beim Abschluss: Anhangszahl in der Zeile sagte für Screenreader „1 Anhänge“ (jetzt „1 Anhang“).
