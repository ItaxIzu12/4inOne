# Lumiknot Travel — Meine Reisen

Stand 05.12.2026 · verbindlich. „Meine Reisen“ ist die persönliche Reiseverwaltung: alle Reisen finden, ordnen,
anlegen, bearbeiten, duplizieren, archivieren und löschen. Adressen: `TRAVEL_ROUTING.md`. Lebenszyklus:
`TRAVEL_LIFECYCLE_SYSTEM.md`, `TRAVEL_STATUS_TRANSITIONS.md`. API: `TRAVEL_API_REFERENCE.md` § 3.1. Bausteine:
`TRAVEL_COMPONENT_LIBRARY.md`. Bilder: `TRAVEL_IMAGE_GUIDELINES.md`.

---

## 1. Aufbau der Seite (`/reisen/meine-reisen`)

```
[✈] Meine Reisen                                   [+ Reise]
[Übersicht] [Meine Reisen] [Entdecken] [Flüge] [Dokumente]

[🔍 Name, Ziel, Ort oder Beschreibung                       ]
[Alle] [Geplant 3] [Unterwegs 1] [Entwürfe 1] [Abgeschlossen 4] [Abgesagt 1] [Archiv 2]    [Nach Reisedatum ▾] [Karten|Liste]

Ohne Suche/Filter (Standard):          Mit Suche, Filter, anderer Sortierung oder „Liste“:
  Jetzt unterwegs  – Bordkarte           „3 Reisen“
  Bevorstehend     – Bordkarte + Karten   Karten (mit Status) oder Zeilen, je mit Menü „…“
  Vergangen        – Zeilen (3, „Alle“)   Nichts gefunden → „Filter zurücksetzen“
  Abgesagt         – eingeklappt
Entwürfe ohne Termin (eigene Liste)
```

- **Kein großer Kopf, kein Foto nötig.** Der Seitenkopf ist der gemeinsame `app-travel-page-header`; die Karten
  tragen Kalenderblatt, Name, Orte, Zeitraum, Status bzw. Countdown und den Stand der Vorbereitung.
- **Die Standardansicht bleibt die redaktionelle Gliederung** (Bordkarte für die laufende/nächste Reise, darunter
  Karten und kompakte Zeilen). Sobald gesucht, gefiltert, anders sortiert oder „Liste“ gewählt wird, erscheint eine
  flache Ergebnisliste mit Anzahl – als Karten oder Zeilen.
- **Archivierte Reisen** stehen nur im Filter „Archiv“; in Übersicht und Gliederung erscheinen sie nicht.
- **Entwürfe** (Reisen ohne Termin, E5) bleiben eine eigene Liste unter den Reisen; die Suche gilt auch für sie, der
  Filter „Entwürfe“ zeigt nur sie. Ohne Reise steht die leere Karte „Noch keine Reisen“ mit genau einem
  „Reise erstellen“, darunter die Entwürfe.
- **Zustände:** Laden („Deine Reisen werden geladen …“), Fehler mit „Erneut versuchen“, leer, nichts gefunden – alle
  vorhanden. Echte Daten kommen aus der API; die Demo (`/demo/reisen/meine-reisen`) nutzt `DemoReisenApi`, getrennt.

## 2. Aktionen

Jede Karte und Zeile öffnet die Reise (ein Knopf). Daneben steht – nur mit Recht an der Reise selbst
(`my_role = OWNER`, wie `TripAccessPermission`) – das Menü **„Aktionen für <Reise>“** (`app-row-menu`, global):

| Aktion | Wann | Wirkung |
|---|---|---|
| Bearbeiten | immer | öffnet „Reise bearbeiten“ (gleicher Dialog wie in der Reise) |
| Duplizieren | immer | Dialog: Name (Vorschlag „<Reise> (Kopie)“), **erster Tag (Pflicht, nicht vor heute)**, Schalter Packliste · Aufgaben · Ablauf · Budget (alle an). Danach öffnet sich die Kopie |
| Archivieren | Lebenszyklus abgeschlossen oder abgesagt | legt die Reise ins Archiv; Meldung „liegt jetzt im Archiv (Filter „Archiv“)“ |
| Aus dem Archiv holen | archiviert | zurück in die Liste |
| Löschen | immer | Rückfrage „Reise löschen?“ mit Folgen; bei erledigten Reisen Hinweis „stattdessen archivieren“ |

Mitreisende mit Rolle Bearbeiten oder Ansehen sehen kein Menü; der Server lehnt die Aktionen für sie ab (403).

### Was beim Duplizieren übernommen wird – und was nie

| Übernommen (abschaltbar) | Anpassung |
|---|---|
| Ziel, weitere Orte, Abreiseort, Beschreibung, Reiseart, Verkehrsmittel, Gepäck, Wetter, Währung, Zeitzone | unverändert |
| Packliste | alles wieder **ungepackt** |
| Aufgaben | wieder **offen**, **ohne Zuständige**, Fälligkeit um denselben Abstand verschoben |
| Ablauf | Programmpunkte um denselben Abstand verschoben |
| Budget | Gesamtbudget und Kategorien |

**Nie kopiert:** Buchungen (enthalten Buchungsnummern), Ausgaben und Ausgleiche (Geldbewegungen), Dokumente und
Bordkarten (privat, verschlüsselt), Teilnehmende (niemand wird ungefragt Mitglied), Verbindungen, Titelbild,
Unterkunft/Stornofrist (gehören zu einer Buchung). Die Kopie gehört der Person, die dupliziert, und ist „geplant“.

## 3. Suche, Filter, Sortierung, Ansicht

Logik: `features/travel/list/trip-list-logic.ts` (reine Funktionen, Unit-Tests).

- **Suche** in Name, Ziel, weiteren Orten, Abreiseort und Beschreibung; alle Wörter müssen vorkommen; Groß/klein und
  Akzente egal („malaga“ findet „Málaga“). Globales `app-search-field` (Escape leert).
- **Status** folgt dem Lebenszyklus (`shared/trip-lifecycle.ts` = `reisen/lifecycle.py`), nicht dem gespeicherten
  Feld: Geplant · Unterwegs · Entwürfe · Abgeschlossen · Abgesagt · Archiv, jeweils mit Anzahl. Leere
  Sonderfilter (Entwürfe, Abgesagt, Archiv) blenden sich aus. Globales `app-segmented`, am Handy wischbar.
- **Sortierung:** Nach Reisedatum (Kommendes zuerst, dann Vergangenes, jüngstes oben) · Neueste zuerst · Nach Name ·
  Zuletzt geändert. Globales `app-select`.
- **Ansicht:** Karten oder Liste; die Wahl bleibt auf dem Gerät (`localStorage`
  `lumiknot.reisen.meine-reisen.ansicht`, keine persönlichen Daten).
- Suche und Filter gelten bis zum Verlassen der Seite (nicht in der Adresse – bewusst schlicht).

## 4. Daten einer Reise (Ergänzungen)

| Feld | Bedeutung |
|---|---|
| `places` | weitere Orte (Rundreise), höchstens 12, je 160 Zeichen; getrimmt, Doppelte (Groß/klein egal) entfallen |
| `archived_at` / `archived` | Zeitpunkt des Archivierens; nur über `archive`/`unarchive` |
| `cover`, `cover_type`, `cover_size` / `has_cover` | eigenes Titelbild, privat gespeichert (`reisen/<owner>/titelbilder/…`) |

Im Editor: „Weitere Orte“ als Eingabe mit „Ort hinzufügen“ (auch Enter) und Chips mit „<Ort> entfernen“ (44 px);
„Titelbild“ erst für eine gespeicherte Reise. Reisen ohne Flug, ohne Bild und ohne vollständige Planung sind normal:
Ziel und Zeitraum sind Pflicht (Entwürfe ohne Zeitraum gibt es separat), alles andere optional.

## 5. Titelbild

- Nur **eigene Fotos** (JPG, PNG, WebP; Prüfung `core/files.prepare_upload`, Metadaten entfernt), nie Stock oder KI.
- Lesen alle Beteiligten (`GET trips/<id>/cover/`, `nosniff`, `no-store`); setzen/entfernen nur mit Bearbeitungsrecht.
- Zählt zum Reisen-Speicher (250 MB) der Person, **der die Reise gehört** (`reisen/documents.used_bytes`).
- Ersetzen und Entfernen löschen die alte Datei nach dem Commit; Löschen der Reise räumt sie über
  `reisen/file_cleanup.py` weg. Der Datenexport enthält sie (`reisen-titelbilder/`).
- Anzeige: `app-trip-cover-image` lädt die Datei als Blob in `app-travel-media`; ohne Bild steht nichts (kein
  Platzhalterfeld in Karten). Die Demo speichert keine Fotos.

## 6. Barrierefreiheit und Handy

Werkzeugleiste als `role="search"`; Status und Ansicht als Radiogruppen mit Pfeiltasten; Ergebnisanzahl
`aria-live`; Menü mit Pfeiltasten/Escape; alle Ziele ≥ 44 px; keine Überbreite bei 390 px (Leiste bricht in Zeilen
um, Filter wischen). axe ohne Befund hell und dunkel (`e2e/reisen-meine-reisen.spec.ts`).

## 7. Tests

- Backend `reisen/test_my_trips.py`: Orte (Trimmen, Doppelte, Grenzen), Anlegen/Bearbeiten/Löschen ohne Flug und
  Bild, Duplizieren (übernommen / nie kopiert, Optionen, Validierung), Rechte (EDITOR 403, Fremde 404, OWNER-Rolle
  darf), Archiv (nur erledigt, Filter `?archived=`, nicht direkt schreibbar), Titelbild (Upload, Lesen durch
  Mitreisende, Schreibverbot, nur Fotos, Kontingent, Aufräumen beim Ersetzen/Entfernen/Löschen).
- Unit `list/trip-list-logic.spec.ts`: Suche, Filter, Zählung, Sortierung, Archivierbarkeit.
- E2E `e2e/reisen-meine-reisen.spec.ts`: Suche/Filter/Sortierung/Ansicht inkl. Neuladen, Archivieren und
  Zurückholen, Löschen mit Abbrechen und Bestätigen, Duplizieren mit Pflichtdatum, Orte im Editor, Handy 390, axe.

## 8. Bewusst nicht gebaut

- Duplizieren eines Entwurfs (Entwürfe haben keinen Zeitraum; „Entwurf anlegen“ genügt).
- Mehrfachauswahl und Sammelaktionen; Suche/Filter in der Adresse.
- Titelbild beim ersten Anlegen (erst speichern, dann Foto wählen – ein Schritt weniger im Erstellen-Dialog).
- Kartenansicht der Orte (keine Kartendienste ohne Freigabe).
