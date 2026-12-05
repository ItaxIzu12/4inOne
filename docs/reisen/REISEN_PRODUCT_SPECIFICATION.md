# Lumiknot Reisen — Produktspezifikation „Persönlicher Reisebegleiter“

Stand: 30.11.2026 · Status: **verbindliche Entwicklungsgrundlage** (Auftrag „Lumiknot Travel – Premium Personal Travel
Management“ vom 30.11.2026, `docs/DECISIONS.md` D29). E1, E2, E3, E4, E7, E10 und E12 sind freigegeben (30.11./01.12.2026); die übrigen
Entscheidungen in § 14 sind vor Beginn der jeweiligen Stufe zu klären.
**Noch nicht implementiert.**

Zusammengehörige Dokumente:

| Dokument | Inhalt |
|---|---|
| `docs/reisen/REISEN_PRODUCT_SPECIFICATION.md` | dieses Dokument: Was Lumiknot Reisen sein soll |
| `docs/reisen/REISEN_GAP_ANALYSIS.md` | Abstand zwischen heutigem Stand und dieser Spezifikation |
| `docs/reisen/REISEN_V2_SCOPE.md` | was in die erste Ausbaustufe gehört, Reihenfolge, Abnahmekriterien |
| `docs/reisen/REISEN_CURRENT_STATE_AUDIT.md`, `REISEN_FEATURE_INVENTORY.md`, `REISEN_DEVELOPMENT_STATUS.md` | Bestandsanalyse vom 30.11.2026 |
| `docs/REISEN_V1.md` | heutiger, gebauter Stand (bleibt gültig, bis die neue Stufe ihn ablöst) |

**Pfade und Namen:** Der Auftrag nennt `docs/travel/TRAVEL_*.md`. Nach Projektkonvention liegen die Dateien unter
`docs/reisen/REISEN_*.md`. Die erste Ausbaustufe heißt im Auftrag „V1“. Weil `docs/REISEN_V1.md` den heute gebauten
Stand beschreibt, heißt sie im Projekt **„Reisen V2“**. Gemeint ist dasselbe wie „Lumiknot Travel V1“.

**Rang:** Diese Spezifikation ersetzt `docs/REISEN_V1.md` dort, wo sie etwas anderes festlegt (Navigation, Status,
Bildsprache). Sie steht unter `AGENTS.md`, `docs/DECISIONS.md`, `docs/AUTH_AND_PERMISSIONS.md` und
`docs/CONNECTION_ENGINE.md`. Markenänderungen (Farben, Bildsprache, Bereichs-Ausnahme) brauchen nach
`docs/BRAND_GOVERNANCE.md` § 5 Stufe C eine ausdrückliche Freigabe je Vorschlag (§ 14, E1–E3).

Kennzeichnung: **[G]** geprüft · **[D]** laut Doku · **[A]** Annahme oder Vorschlag · **[F]** Festlegung dieser
Spezifikation.

---

## 1. Produktbild

**Lumiknot Reisen ist ein persönliches Reiseorganisationssystem, kein Buchungsportal.** Gebucht wird, wo die Person
will. Lumiknot ist die ruhige Zentrale davor, währenddessen und danach: Ideen sammeln, Reisen planen, Buchungen und
Flüge im Blick behalten, Unterlagen griffbereit haben, Budget und Kosten verstehen.

Leitsätze [F]:

1. **Privat zuerst.** Alles ist persönlich, bis die Person es ausdrücklich teilt. Kein Dienst außerhalb des eigenen
   Lumiknot-Servers bekommt Reisedaten ohne ausdrückliche Entscheidung.
2. **Nichts erfinden.** Keine Bewertungen, Preise, Flugzeiten, Gates, Check-in-Fristen oder Bordkarten, die nicht von
   der Person oder aus ihrer eigenen Datei stammen. Fehlendes heißt „fehlt“, Unbestätigtes heißt „unbestätigt“.
3. **Echte Originale.** Bordkarten zeigen nur den Originalcode der Airline aus der importierten Datei. Lumiknot erzeugt
   nie Codes, Bordkarten oder Reisedokumente.
4. **Unterwegs nutzbar.** Flughafen, Hotel, Bahnsteig: das Wichtigste mit einem Daumen, bei schlechtem Netz oder
   offline.
5. **Eine Quelle je Information.** Ein Flug existiert einmal und erscheint in Ablauf, Übersicht, Kalender und Archiv
   abgeleitet, nicht kopiert (`AGENTS.md` § 2.4).
6. **Ruhig und erwachsen.** Modern Travel Editorial und Quiet Luxury, kein Template-Look (§ 11).

Nicht-Ziele [F]: Buchen, Preisvergleiche, Preisalarme, Hotel-/Flugpreisabfragen, weltweiter Reisekatalog,
Bewertungen, Live-Flugtracking, E-Mail-Postfachzugriff, verpflichtende externe Konten, KI-Analysen (§ 13).

---

## 2. Designreferenzen

Am 30.11.2026 geprüft [G]. Nicht zugängliche Inhalte werden **nicht** beschrieben.

| Referenz | Zugang | Was wir übernehmen (Inspiration, keine Kopie) |
|---|---|---|
| Dribbble „Travel Destination Discovery Mobile App UI“ | **nicht zugänglich** (leere Antwort, HTTP 202) | – (Inhalt unbekannt; Rolle laut Auftrag: Entdecken) |
| trip.com | **nicht gelesen** (Weiterleitung auf eine Regionsseite, nicht verfolgt) | – (Rolle laut Auftrag: Buchungsdetails) |
| tripsy.app | zugänglich, nur Werbetext | Reservierungen aus Flug, Unterkunft und Aktivität in **einem** Ablauf; Dokumente und Notizen je Reise; Ausgaben in mehreren Währungen; geteilte Reisen. Nicht übernommen: Import per Mail-Weiterleitung, Live-Alarme (V2-Grenzen). |
| wanderlog.com | zugänglich (Werbetext, teils nur als Zusammenfassung gelesen) | Tagesweise Planung, Liste „später besuchen“ als Vorbild für Entdecken, Packlisten, Kosten teilen. Nicht übernommen: Karte, Routen-Optimierung, Preisvergleich. |
| flighty.com | zugänglich, nur Werbetext | Flug als **Strecke** „FRA ✈ HND“ mit Statuszeile darunter, kompakte Statuskarten. Nicht übernommen: Live-Status, Verspätungsprognosen (externer Dienst). |
| a1.gallery | zugänglich, Website-Sammlung ohne Reise-App | nur Quelle für Referenzen, keine eigene Vorgabe |
| Figma `9:23` (Reisen › Übersicht, Desktop 1440) | zugänglich [G], Kopie: `docs/audits/reisen-referenzen-2026-11-30/figma-9-23-uebersicht-desktop.png` | siehe unten |
| Figma `9:277` | **nicht zugänglich** (Abruflimit des Figma-Tarifs) | – (Inhalt unbekannt) |
| Figma `9:329` (Flüge & Bordkarten, Handy 390) | zugänglich [G], Kopie: `docs/audits/reisen-referenzen-2026-11-30/figma-9-329-fluege-mobil.png` | siehe unten |

**Figma 9:23, Übersicht am Desktop [G]:**

- Globale Sidebar „Bereiche“, darunter das Untermenü „Reisen“ mit Übersicht, Meine Reisen, Entdecken,
  Flüge & Bordkarten sowie Dokumente & Checklisten.
- Kopf „Reisen“ mit Unterzeile und der Hauptaktion „+ Reise erstellen“.
- Große Karte in Deep Ocean: „Deine nächste Reise“, Titel, Zeitraum · Dauer, Status, Knopf „Reise öffnen“. Rechts eine
  getrennte Fotofläche, der Text liegt **nicht** auf dem Foto.
- Raster 2 × 2:
  - Reisevorbereitung („2 von 5 erledigt“, Balken, Checkliste);
  - Nächster Flug (FRA → HND, „Hinflug · Beispiel“, Datum · geplant);
  - Gespeicherte Reiseideen (zwei Fotokarten);
  - Reisebudget („2.100 € von 3.500 € angespart“, Balken, Hinweis „Mit Finanzen verknüpft“ in Finanzgrün).
- Fuß „Beispieldaten · Fotoflächen als Platzhalter“.

**Figma 9:329, Flüge & Bordkarten am Handy [G]:**

- Kopf mit Bildmarke, Titel und Menü.
- „Deine Flüge“ mit Flugkarte (wie oben).
- Karte „Check-in · Noch nicht verfügbar · Frist nach Buchung hinterlegen“ mit Kalendersymbol.
- „Bordkarten“ mit leerem Zustand „Noch keine Bordkarte · PDF oder PKPASS hinzufügen“ und Knopf „Datei importieren“.
- „Flugarchiv · Abgeschlossene Flüge anzeigen“.
- Untere Navigation mit fünf Einträgen.

**Abweichungen der Figma-Entwürfe von verbindlichen Regeln** (werden so **nicht** übernommen) [G]:

- Die Entwürfe zeigen noch das alte Logo „veyora“. Es gilt `<app-brand>` mit Lumiknot (`docs/LOGO_USAGE.md`).
- Die untere Navigation nennt „Planer“. Der Bereichsname bleibt „Organisation“ (Bereichsnamen sind Stufe C).
- „Reisebudget … angespart“ vermischt Budget und Sparziel. Die Spezifikation trennt beides (§ 4.7).

---

## 3. Informationsarchitektur

### 3.1 Bereichs-Navigation [F]

```
Reisen
├── Übersicht                 /reisen
├── Meine Reisen              /reisen/meine-reisen
│   └── [Reise]               /reisen/meine-reisen/<id>?tab=…
├── Entdecken                 /reisen/entdecken
├── Flüge & Bordkarten        /reisen/fluege
└── Dokumente & Checklisten   /reisen/dokumente
```

- **Desktop (≥ 1101 px):** Untermenü in der globalen Sidebar unter dem aktiven Bereich (wie Figma 9:23).
  **Tablet (761–1100 px):** schmale Symbolleiste (heutiges Muster), Untermenü als Reiterleiste im Seitenkopf.
  **Handy:** globale, feste untere Navigation (vorhanden). Das Untermenü wird zur waagerecht scrollbaren Reiterleiste
  unter dem Seitentitel.
- **Kompatibilität [F]:** Alte Adressen `/reisen?trip=<id>&tab=…`, `?tab=packlisten|erinnerungen` und Links aus
  Dashboard, Kalender, Suche und Verbindungen führen weiter zur richtigen Reise (Umleitung mit Query-Parametern).
  `/reisen` zeigt künftig die Übersicht statt der Reiseliste.

### 3.2 Reise-Detail: Reiter [F]

| Reiter | Inhalt | Heute |
|---|---|---|
| **Übersicht** | Kopf mit Titelbild, Ziel, Zeitraum, Status. Nächste Schritte nach Reisestatus (§ 4.1), Eckdaten, geteilte Reisenotiz, **private Notiz** | Übersicht |
| **Ablauf** | Zeitachse je Tag: Programmpunkte **und** abgeleitete Buchungen (Flug, Zug, Mietwagen, Transfer, Check-in/-out). Mehrspaltig am Desktop. | Ablauf |
| **Buchungen** | Unterkünfte, Flüge, Zugfahrten, Mietwagen, Transfers, Aktivitäten mit Buchungsstatus | neu |
| **Vorbereitung** | Aufgaben (Reisevorbereitungsliste) und Packliste, beide mit Vorlagen | Planung + Packliste |
| **Budget** | wie heute, dazu Verbindung zu Sparziel und Finanzen | Budget |
| **Dokumente** | Unterlagen dieser Reise (Bestätigungen, Versicherung …) und Gültigkeitshinweise | neu |

Alte Reiter-Adressen: `planung` und `packliste` öffnen „Vorbereitung“ am passenden Abschnitt.

---

## 4. Funktionen

### 4.1 Übersicht (Bereich) [F]

Bausteine (nur mit echten Daten; leere Bausteine fallen weg statt Platzhalter zu zeigen):

| Baustein | Inhalt |
|---|---|
| Nächste Reise | Titelbild oder ruhige typografische Fläche, Ziel, Zeitraum, Countdown oder „Tag 2 von 9“, Status, „Reise öffnen“ |
| Bevorstehende Flüge | nächste 1–3 Flüge als Flugkarte (§ 4.4), Check-in-Hinweis, Bordkarte mit einem Tipp |
| Reisevorbereitung | „x von y erledigt“ aus Aufgaben und Packliste (gezählt, **kein Score**, `REISEN_V1.md`) |
| Offene Checklisten | fällige Aufgaben, ungepackte Kategorien |
| Anstehende Buchungen | Buchungen mit Status „geplant“ oder „angefragt“ sowie bald ablaufende Stornofristen |
| Gespeicherte Reiseideen | bis zu 4 aus Entdecken |
| Budget und Sparfortschritt | Budget vs. ausgegeben (Reisewährung). **Getrennt** davon der Fortschritt eines verknüpften Sparziels (nur wenn verbunden, Quelle Finanzen) |
| Schnellaktionen | Reise erstellen · Flug erfassen · Bordkarte importieren · Dokument hinzufügen · Idee speichern |

**Priorisierung nach Reisestatus (deterministische Regeln, keine KI):**

| Lage | Oben |
|---|---|
| Flug in ≤ 48 h | Flugkarte mit Check-in-Status und Bordkarte, darunter Anreise-Aufgaben |
| unterwegs | „Heute“-Ablauf, aktuelle Unterkunft (Adresse, Check-out), nächster Transport, Bordkarte des Rückflugs |
| Abreise in ≤ 14 Tagen | Vorbereitung, offene Buchungen, Stornofristen, Dokumente mit Ablaufhinweis |
| Abreise später | nächste Reise, Budget/Sparfortschritt, Ideen |
| Reise vorbei (≤ 14 Tage) | offene Kostenaufteilung, Ausgaben vervollständigen, „Ins Archiv“ |
| keine Reise | Ideen, „Reise erstellen“, leerer Zustand mit einem Satz Nutzen |

### 4.2 Meine Reisen und Status [F]

| Status (Spezifikation) | Anzeige | Speicherung (kompatibel) |
|---|---|---|
| `draft` | Entwurf | neuer Wert `DRAFT`. Erscheint nicht in Kalender, Heute, Finanzen und Überschneidungsprüfung. |
| `planned` | Geplant | `PLANNED`. Der bisherige Wert `CONFIRMED` bleibt gültig und wird als „Geplant · bestätigt“ gezeigt (keine Datenmigration). |
| `ongoing` | Unterwegs | **abgeleitet** aus Zeitraum und Zeitzone, nie gespeichert (wie heute). Gilt nicht für Entwurf oder Abgesagt. |
| `completed` | Abgeschlossen | `DONE`. Vergangene Reisen gelten auch ohne Umstellung als vorbei (wie heute). |
| `cancelled` | Abgesagt | `CANCELLED` |

- Liste: Bevorstehend (inkl. unterwegs) · Entwürfe · Vergangen · Abgesagt, Suche und Jahr-Filter für Vergangenes.
- Reise-Detail enthält: Reiseziel, Zeitraum, Titelbild, Tagesplanung, Aktivitäten, Unterkünfte, Flüge, Zugfahrten,
  Mietwagen, Transfers, Budget, Dokumente, persönliche Notizen (§ 3.2).
- **Titelbild:** nur von der Person hochgeladen (`core/files.py`, EXIF/Standort entfernt, privat gespeichert) oder aus
  einer eigenen Reiseidee übernommen. **Keine** Stock-, KI- oder Kataloggrafiken. Ohne Bild gibt es eine ruhige
  typografische Fläche (Ziel, Route) in Deep Ocean.
- Entwurf: Entwürfe ohne Datum gibt es seit 03.12.2026 (E5, D36). Früher galt: Ob Entwürfe ohne Datum möglich sind, war Entscheidung E5 (§ 14). Bis dahin gilt [F]: Ideen ohne Datum
  liegen in Entdecken, ein Entwurf hat einen Zeitraum.

### 4.3 Buchungen in der Reise [F]

Ein gemeinsames Konzept **Buchung** mit Art und artspezifischen Angaben:

| Art | Pflicht | Optional |
|---|---|---|
| Unterkunft | Name, Check-in-Datum, Check-out-Datum | Adresse, Check-in/-out-Uhrzeit, Zimmer, Stornofrist, Buchungsnummer, Anbieter, Kosten, Notiz |
| Flug | Abflug- und Ankunftsflughafen (IATA), lokale Abflugzeit, Zeitzonen | siehe § 4.4 |
| Zugfahrt | von, nach, lokale Abfahrt | Ankunft, Zugnummer, Wagen/Platz, Buchungsnummer |
| Mietwagen | Abholort, Abholzeit, Rückgabeort, Rückgabezeit | Anbieter, Fahrzeugklasse, Buchungsnummer |
| Transfer | von, nach, Zeit | Anbieter, Treffpunkt, Telefon |
| Aktivität | Titel, Datum | Uhrzeit, Ort, Ticketnummer (heutiger Programmpunkt bleibt dafür nutzbar) |

- **Buchungsstatus:** Geplant (noch nicht gebucht) · Gebucht · Bestätigt · Storniert. Ohne Angabe gilt „Geplant“.
  Lumiknot setzt nie selbst „bestätigt“.
- **Fehlende oder unbestätigte Angaben** stehen sichtbar als „fehlt“ oder „unbestätigt“ (z. B. „Gate · folgt“,
  „Check-in · Frist nicht hinterlegt“), nie leer oder geraten.
- Buchungsnummern sind sensibel. Sie werden verschlüsselt gespeichert, gekürzt angezeigt, ganz nur auf Tippen und nur
  für die Person, die sie eingetragen hat (Muster Bordkarte).
- Kosten einer Buchung können als Reiseausgabe übernommen werden. Das legt eine `TripExpense` an, nach Bestätigung und
  ohne Kopie in Finanzen.
- Jede Buchung erscheint abgeleitet im **Ablauf** (Abflug/Ankunft, Check-in/Check-out, Abholung/Rückgabe).
  Programmpunkte bleiben für alles ohne Buchung.
- Sichtbarkeit in geteilten Reisen: „für Mitreisende“ (Standard bei Unterkunft, Mietwagen, Aktivität) oder „nur ich“
  (Standard bei Flug, Zug: persönliche Plätze und Codes).

### 4.4 Flüge & Bordkarten [F]

**Manuelle Flugerfassung** (Formular in einem Bottom Sheet am Handy):

- Fluggesellschaft (Freitext, optional IATA-Code), Flugnummer.
- Abflughafen und Ankunftsflughafen (IATA, Name). Zeitzone automatisch aus einer lokalen Flughafenliste oder von Hand
  (Entscheidung E7).
- Lokale Abflugzeit und lokale Ankunftszeit **mit jeweils eigener Zeitzone**. Ankunft am Folgetag wird als „+1“
  gezeigt.
- Terminal, Gate (meist „folgt“), Reiseklasse (Economy · Premium Economy · Business · First), Sitzplatz, Passagiere
  (Teilnehmende dieser Reise), Buchungsnummer (verschlüsselt), Buchungsstatus.
- Check-in: „öffnet am“ und „schließt um“, von der Person eingetragen, mit Quelle („laut Airline“ / „eigene
  Erinnerung“). Ohne Eintrag erscheint „Keine Check-in-Frist hinterlegt“ – ohne pauschale Stundenangabe (seit
  05.12.2026; Fristen hängen von Airline und Tarif ab). Lumiknot errechnet **keine** Frist. „Als eingecheckt markieren“
  setzt die Person selbst.
- Seit 05.12.2026 (Flight Management, `docs/travel/TRAVEL_FLIGHT_SYSTEM.md`): Abschnitt (Hinflug/Rückflug), Gepäck,
  Anschlussflüge als abgeleitete Verbindungen mit Umstiegszeit, Dauer aus den Zeitpunkten, Ortszeiten an Tagen der
  Zeitumstellung mit Pflichtwahl (`TRAVEL_FLIGHT_TIMEZONE_RULES.md`), Bordkarte nur bei eindeutigem Flug.

**Flugkarte (Darstellung, inspiriert von Flighty, eigene Gestaltung):**

```
LH 716 · Lufthansa                    Hinflug  Gebucht  Nur ich
FRA                 12 Std. 25 Min.                HND
13:25 MESZ     ┄┄┄┄┄┄┄┄✈┄┄┄┄┄┄┄┄          08:50 JST
Mo., 11. Aug.           +1 Tag            Di., 12. Aug.
Terminal 1 · Sitz 34K · Economy · Gepäck 1 × 23 kg      (nur vorhandene Angaben)
[Check-in öffnet So., 10. Aug. · 13:25 MESZ · laut Airline   Als eingecheckt markieren]
Selbst eingetragen · kein Live-Status                    [Bordkarte]
```

Gestaltung verbindlich in `docs/travel/TRAVEL_FLIGHT_UX.md`.

**Bordkarten (vorhanden, erweitert):**

- Import aus `.pkpass`, PDF und Screenshot (vorhanden, Bordkarte Schritt 1).
- Aus dem BCBP-Code einer Bordkarte schlägt Lumiknot einen Flug vor (Strecke, Flugnummer, Datum, Sitz). Gespeichert
  wird erst nach Bestätigung, ohne KI (deterministisches Parsen, vorhanden in `reisen/boarding.py`).
- Bordkarte ↔ Flug verbunden: Die Flugkarte zeigt „Bordkarte“, die Bordkarte nennt den Flug.
- **Original-Bordkartenverwaltung:** Liste aller eigenen Bordkarten je Reise, Vollbild mit echtem Code, Löschen.
  Lumiknot erzeugt **nie** einen Code.
- **Erinnerungen:** Check-in öffnet, Abflug in 3 h (Bordkarte bereit?), über In-App-Benachrichtigung
  (`core.Notification`), Kalender (abgeleitet) und das bestehende E-Mail-Digest. Web-Push seit 03.12.2026 (E8, D36).
- **Persönliches Flugarchiv:** vergangene Flüge nach Jahr (Datum, Strecke, Airline, Flugnummer, Klasse). Bordkarten
  selbst werden weiter nach der Reise gelöscht (Buchungscode), die Flugdaten bleiben. Keine Entfernungs- oder
  CO₂-Werte in V2 (bräuchten Koordinatendaten).
- Nicht in V2: Live-Status, Gate-Änderungen, Verspätungen, Online-Check-in in Lumiknot.

### 4.5 Entdecken [F]

Persönliche Ideensammlung, **kein Katalog**:

- Eintragsarten: Reiseziel, Sehenswürdigkeit, Unterkunft, Webseite/Link, Notiz.
- Felder: Titel, Ort/Land (Freitext), Kategorie (Natur · Städte · Kultur · Erholung · Kulinarik · Abenteuer, dazu eigene
  Kategorien), Tags, Favorit (seit 05.12.2026, `docs/travel/TRAVEL_DISCOVERY_SYSTEM.md`), Link
  (wird **nicht** automatisch abgerufen, keine Vorschaubilder von fremden Seiten), Notiz, eigenes Foto (optional),
  „Wann passt es?“ (Monat oder Jahreszeit, optional).
- Ansichten: alle · nach Kategorie · gemerkt für eine Reise. Am Handy Karten in zwei Spalten, am Desktop drei bis vier.
- **Übernahme in eine Reise** (immer mit Bestätigung):
  - Reiseziel → „Reise daraus planen“: Reise-Dialog mit Ziel, Foto und Notiz vorausgefüllt.
  - Sehenswürdigkeit oder Aktivität → als Programmpunkt in eine Reise.
  - Unterkunft → als geplante Unterkunftsbuchung.

  Die Idee bleibt erhalten und zeigt „In Reise ‚Japan 2027‘“.
- Privat, außer ausdrücklich im Haushalt geteilt (E9, D36: nur lesen, Foto nur auf Wunsch).

### 4.6 Dokumente & Checklisten [F]

**Dokumente:**

- Kategorien: Buchungsbestätigung · Flugunterlagen · Hotelunterlagen · Reiseversicherung · Visum/Einreise ·
  Gesundheit · Sonstiges, dazu **eigene Kategorien**.
- Ein Dokument gehört einer Reise oder ist reiseunabhängig (z. B. Versicherungspolice für das ganze Jahr).
- Datei optional (PDF, Bild über `core/files.py`, 10 MB, Inhaltsprüfung, EXIF entfernt, private Ablage, Abruf nur über
  geprüfte Endpunkte mit `no-store`).
- **Gültigkeit:** „gültig bis“ mit Erinnerung, z. B. „Reisepass läuft 3 Monate nach Rückkehr ab – manche Länder
  verlangen mehr“. Diese Regel ist nur ein Hinweis, keine Einreiseberatung.
- **Ausweisdokumente:** Es ist nie Pflicht, einen Ausweis zu speichern. Für die Erinnerung genügen Art, Ausstellerland
  und Ablaufdatum, ohne Nummer und ohne Scan. Wer trotzdem einen Scan ablegt, bekommt einen deutlichen Hinweis.
  Verschlüsselung solcher Dateien: Entscheidung E10.
- Sichtbarkeit: **nur ich** (Standard). Optional pro Dokument „für Mitreisende dieser Reise“ (z. B.
  Hotelbestätigung).
- **Offline:** pro Dokument „auf diesem Gerät verfügbar“ (opt-in), beim Abmelden gelöscht.

**Checklisten:**

- Packliste (vorhanden) und Reisevorbereitungsliste (heutige Reise-Aufgaben).
- **Wiederverwendbare Vorlagen:** eigene Vorlagen aus einer bestehenden Liste speichern („Städtetrip Winter“). Beim
  Anwenden nur angehakte Einträge übernehmen (heutiges Vorschlags-Muster). Die festen Regel-Vorlagen
  (`trip-suggestions.ts`) bleiben.
- Seite „Dokumente & Checklisten“ bündelt reiseübergreifend: ablaufende Dokumente, offene Checklisten aller kommenden
  Reisen, Vorlagen verwalten.

### 4.7 Budget, Sparen, Kosten [F]

- Reisebudget, Kategorien, Ausgaben in Fremdwährung, Wer schuldet wem: wie heute (`REISEN_V1.md`).
- **Sparfortschritt** kommt ausschließlich aus einem verknüpften Sparziel in Finanzen (Quelle: Finanzen) und steht
  getrennt vom Budget.
- „Reisebudget in Finanzen planen“ (`TRIP_FINANCE`) künftig in der Heimatwährung (Entscheidung E6, betrifft Finanzen).

### 4.8 Notizen [F]

- Reisenotiz (vorhanden, `Trip.notes`): für alle Mitreisenden sichtbar.
- **Meine Notiz** (neu): je Person und Reise, nur für sie sichtbar.

---

## 5. Zeitzonen [F]

- Jede zeitgebundene Angabe einer Reise (Buchung, Programmpunkt) speichert **lokale Uhrzeit + IANA-Zeitzone** des
  Ortes. Der Zeitpunkt in UTC wird daraus berechnet und für Sortierung, Erinnerungen und Kalender genutzt.
- Anzeige immer in der Ortszeit mit Kürzel (MESZ, JST). Bei abweichender Gerätezeit zusätzlich „16:25 bei dir“.
  Ankunft an einem anderen Kalendertag mit „+1“ bzw. „−1“.
- Die Reise bekommt eine optionale Zielzeitzone. Daraus folgen „unterwegs“, „Tag x von y“ und der Standard für neue
  Programmpunkte.
- **Bestand [G]:** Programmpunkte werden heute im Browser in UTC umgerechnet (`toISOString`) und damit in der
  Zeitzone des eingebenden Geräts verstanden. Wer in Berlin „10:00“ für Tokio plant, bekommt in Tokio 17:00 angezeigt
  [A: aus dem Code abgeleitet]. Migration: Altdaten behalten ihren Zeitpunkt, erhalten die Zeitzone der Reise nur auf
  Wunsch („Zeiten prüfen“). Es gibt keine stille Umrechnung.
- Reise-Daten (erster/letzter Tag) bleiben reine Kalenderdaten.

## 6. Responsive Design und Nutzung unterwegs [F]

| | Desktop | Handy |
|---|---|---|
| Navigation | globale Sidebar + Reise-Untermenü | globale feste untere Navigation, Reiterleiste |
| Reise | Kopf + mehrspaltig (Ablauf links, Buchungen/Details rechts) | Kopf kompakt, Reiter scrollbar, eine Spalte |
| Ablauf | Tagesspalten oder Liste mit Seitenleiste | vertikale Zeitachse |
| Formulare | Dialog | **Bottom Sheet** (vorhanden: `shared/ui/modal` wird ≤ 640 px zum Sheet [G]) |
| Buchungsdetails | übersichtliche Tabelle/Karten | Karte mit Wichtigstem, Details aufklappbar |

Situationen:

- **Flughafen:** Bordkarte in höchstens zwei Tipps aus jeder Reiseansicht und aus der Übersicht. Vollbild, Helligkeit,
  Bildschirm bleibt an, offline. Flugkarte mit Terminal, Gate und Sitz, soweit eingetragen (seit 05.12.2026 kein
  „folgt“ mehr).
- **Hotel:** Unterkunftskarte mit Adresse (kopieren, in Karten-App öffnen über einen normalen Link, nur auf Tippen),
  Check-out-Zeit und Buchungsnummer (auf Tippen).
- **Unterwegs:** „Heute“ mit Zeitachse, nächster Transport, offline lesbar.

Pflicht: Touch-Ziele ≥ 44 px (Hauptaktionen 48 px), 320 px bis Desktop ohne Querscrollen, WCAG 2.2 AA hell und
dunkel, `prefers-reduced-motion`, Tastatur.

## 7. Offline und PWA [F]

- Offline verfügbar (nur eigene Daten, nur auf Wunsch je Gerät, beim Abmelden gelöscht): kommende und laufende Reise
  mit Ablauf, Buchungen, Unterkunft, Flugkarten, Bordkarten, als offline markierte Dokumente.
- Sensible Werte (Buchungsnummern, Bordkarten-Code) liegen offline nur so lange wie nötig und werden nach der Reise
  auch lokal gelöscht. Damit ist Audit-Risiko R2 behoben.
- Speicher: IndexedDB für strukturierte Daten und Dateien, Größengrenze je Gerät, Stand-Anzeige („Offline-Stand von
  heute, 08:12“).
- Service Worker: App-Shell wie heute. Reisedaten laufen über die eigene Offline-Kopie, **nicht** über einen
  HTTP-Cache der API.

## 8. Connection Engine [F]

Alle Verbindungen sind freiwillig, abgeleitet, einzeln abschaltbar und rechtegeprüft (`AGENTS.md` § 2.4). Quelle
bleibt immer der ursprüngliche Bereich.

| Verbindung | Richtung | Umsetzung | Heute |
|---|---|---|---|
| Budget → Finanzen „Geplant“ | Reisen → Finanzen | `TRIP_FINANCE`, künftig in Heimatwährung | vorhanden (nur EUR) |
| Sparziel | Finanzen → Reisen | Relation `FUNDED_BY`. Fortschritt in der Reise-Übersicht gelesen, nicht kopiert. | Relation vorhanden, Anzeige neu |
| Ausgaben | beide | Reiseausgabe ↔ vorhandene Transaktion **verknüpfen** (Relation vorhanden). Aus einer Reiseausgabe eine Transaktion anlegen nur nach Bestätigung (E11, gebaut 03.12.2026, D36). Nie doppelt zählen. | Relation vorhanden |
| Urlaubstage | Reisen → Organisation | Reisezeitraum im Kalender (`TRIP_CALENDAR`, vorhanden). Ein Urlaubstage-Konto gibt es in Organisation nicht [G] → nicht in V2. | teilweise |
| Aktivitäten | Reisen → Organisation | Programmpunkte im Kalender (`TRIP_ITINERARY`, vorhanden) | vorhanden |
| Flüge, Check-in-Fristen | Reisen → Organisation | neue abgeleitete Kalendereinträge aus Buchungen (Abflug, Check-in öffnet), eine Quelle: die Buchung | neu |
| Reisevorbereitung | Reisen ↔ Haushalt | Haushaltsaufgabe verknüpfen (Relation `AFFECTS`, vorhanden), z. B. „Pflanzen gießen lassen“ | vorhanden |
| Geplante Abwesenheit | Reisen → Haushalt | **neu, opt-in je Reise:** Haushaltsmitglieder sehen „Sophie ist vom 11.–24. Aug. unterwegs“, ohne Ziel und ohne Details. Abschaltbar, keine Rechte an der Reise. | neu |

## 9. Datenmodell (Vorschlag, additiv) [A]

Alle Änderungen sind additiv (`AGENTS.md` § 2.7). Bestehende Felder bleiben.

| Modell | Zweck | Kernfelder |
|---|---|---|
| `Trip` (+) | Status `DRAFT`, Zielzeitzone, Titelbild | `status` += `DRAFT`, `timezone`, `cover_image` (privat), `absence_visible_to_household` |
| `TripBooking` (neu, TripScoped) | eine Buchung jeder Art | `kind`, `title`, `status`, `provider`, `starts_local`, `starts_tz`, `ends_local`, `ends_tz`, `starts_at_utc`/`ends_at_utc` (berechnet), `from_place`, `to_place`, `address`, `reference_ciphertext`, `reference_hint`, `visibility`, `created_by`, `cost_amount`/`cost_currency` (optional), `note` |
| `FlightDetail` (neu, 1:1 zu Buchung Art Flug) | Flugangaben | `airline_name`, `airline_code`, `flight_number`, `from_iata`, `to_iata`, `terminal`, `gate`, `cabin`, `seat`, `checkin_opens_at`, `checkin_closes_at`, `passengers` (M2M Nutzer) |
| `BoardingPass` (+) | Verbindung zum Flug | `booking` (FK `SET_NULL`, optional) |
| `TripEvent` (+) | Ortszeit | `timezone` (optional) |
| `TripIdea` (neu) | Entdecken | `owner`, `kind`, `title`, `place`, `country`, `category`, `custom_category`, `url`, `note`, `image`, `season`, `trip` (FK `SET_NULL`) |
| `TravelDocument` (neu) | Dokumente | `owner`, `trip` (optional), `category`, `custom_category`, `title`, `valid_until`, `file` (privat, optional), `visibility`, `issuing_country` (nur bei Ausweis, optional) |
| `ChecklistTemplate` / `ChecklistTemplateItem` (neu) | eigene Vorlagen | `owner`, `kind` (Packliste/Vorbereitung), `title`; Eintrag `title`, `category` |
| `TripPersonalNote` (neu) | private Notiz | `trip`, `user`, `body` (unique trip+user) |
| `connections.AutoKind` (+) | neue Ableitungen | `TRIP_BOOKINGS_CALENDAR`, `TRIP_ABSENCE` |

Die heutigen Felder `accommodation`, `accommodation_area`, `free_cancellation_until`, `transport_type` und
`transport_note` bleiben lesbar. Eine Übernahme in `TripBooking` ist eine Datenmigration und braucht eine Freigabe
(Entscheidung E4). Bis dahin zeigt die Reise beide Quellen ohne Doppelung.

## 10. API (Vorschlag) [A]

Unter `/api/v1/reisen/`, gleiche Muster wie heute (`TripScopedViewSet`, `?trip=`, Rechte, `no-store`, Idempotenz bei
Anlage):

- `bookings/` (CRUD, Filter `?trip=&kind=`), `bookings/<id>/reference/` (ganze Buchungsnummer, nur Ersteller:in, gezielt
  abrufbar)
- `flights/` (Lesesicht über alle eigenen Flüge: kommend, Archiv `?archive=1&year=`)
- `ideas/` (CRUD, nur eigene), `ideas/<id>/to-trip/` (Vorschlag, speichert erst mit Bestätigung)
- `documents/` (CRUD, Upload multipart), `documents/<id>/file/` (Download geprüft)
- `checklist-templates/` (CRUD), `checklist-templates/<id>/apply/?trip=`
- `trips/<id>/my-note/` (GET/PUT)
- `overview/` (Bereichs-Übersicht in einer Antwort, priorisiert nach § 4.1)

## 11. Gestaltung [F/A]

### 11.1 Richtung

Modern Travel Editorial + Quiet Luxury im **einen** Lumiknot-Designsystem:

- echte, eigene Reisefotos in gezielten Flächen: Titelbild der Reise, Ideenkarten, Kopf der nächsten Reise. Nie als
  Seitenhintergrund (CLAUDE.md: keine Screenshots/Bilder als Hintergrund);
- abgerundete Karten mit vorhandenen Radius-Tokens (keine übergroßen Radien);
- dezente, mehrschichtige Schatten als neue **Komponenten-Tokens** des Bereichs (Stufe B, Werte im Design-Schritt);
- Bildüberlagerungen nur zurückhaltend und nur, wo Text auf einem Foto unvermeidbar ist. Bevorzugt Text **neben**
  dem Foto (Figma 9:23). Verlauf-Scrims nur mit Freigabe (E3, `AGENTS.md` § 6: keine Verläufe);
- Flugkarten nach § 4.4, typografisch, ohne 3D-Flugzeuge oder Illustrationen;
- klare Hierarchie: eine Hauptaussage je Karte, Status in Worten (nicht nur Farbe).

Verboten bleibt: generische KI-Layouts, Glas, Neon, Bento-Raster ohne Inhalt, Stock-/KI-Bilder, erfundene Bewertungen,
Preise oder Buchungsdaten, künstliche 3D-Flugzeuge.

### 11.2 Travel-Farbwelt

Vom Auftrag vorgegeben. Einordnung in die Token-Ebenen (`docs/DESIGN_TOKENS.md`), Kontrast nach WCAG 2.x am 30.11.2026
gerechnet [G]:

| Name | Wert | Vorgesehene Rolle | Kontrast | Einschränkung |
|---|---|---|---|---|
| Primary | `#126F9C` | `--lk-travel-ink` (heute `#197390`): Text, Links, Knöpfe | 5,56:1 auf Weiß · 5,17 auf Cloud · 5,00 auf Soft Sky | ✅ AA für Text |
| Accent | `#249BD1` | `--lk-travel-brand` (heute `#2197be`): Flächen, Balken, Symbole | 3,14:1 auf Weiß · **2,92 auf Cloud** · weiße Schrift darauf 3,14 | ❌ nicht für normalen Text. Nur große Schrift/Grafik auf Weiß. Auf Cloud keine Grafik ohne Kontur. |
| Deep Ocean | `#12394E` | Kopf-/Herokarte, Fläche hinter Fotos, dunkle Bereichsfläche | Weiß darauf 12,2:1 · Soft Sky 10,98 · Accent 3,88 · **Primary 2,20** | Primary nie auf Deep Ocean |
| Soft Sky | `#E8F5FC` | `--lk-travel-tint` (heute `#e4f3f7`): Hinterlegung aktiv/ausgewählt | Text darauf 12,93 | ✅ |
| Cloud | `#F4F7FA` | Bereichs-Inhaltsfläche | Text darauf 13,36 | kühler als das globale warme Papier → **Ausnahme nötig** (E2) |
| Text | `#172C3C` | Text im Reise-Inhalt | 13,36 auf Cloud | ersetzt im Bereich die globale Tinte → **Ausnahme nötig** (E2) |
| Border | `#DFE7ED` | Haarlinien, Kartenränder | 1,25:1 auf Weiß | ❌ nur dekorativ. Formularfelder und Fokus brauchen ≥ 3:1 (vorhandene Tokens). |

- **Dunkelmodus:** Der Auftrag nennt keine Werte. Sie werden im Design-Schritt abgeleitet und gemessen (heute
  `--lk-travel-ink-dark`, `-tint-dark`, `-fill-dark`). Pflicht ist dabei, den Kontrastfehler aus dem Audit (weiße
  Schrift auf `#6cc3e0`) zu beheben.
- **Logo:** Das blaue Orbit-Element der Bildmarke (`core/brand/brand.config.ts`) bleibt unverändert, solange keine
  eigene Freigabe vorliegt.
- **Umfang:** Primary, Accent und Soft Sky ersetzen die Reise-Primitiven (Stufe C, Markenfarben). Cloud, Text, Border
  und Deep Ocean als Reise-eigene Flächen sind eine **Bereichs-Ausnahme** wie „Finance Evergreen“
  (`docs/SECTION_IDENTITY.md`). Dort steht heute „Kein anderer Bereich leitet daraus eigene Flächen ab“, deshalb braucht
  es eine ausdrückliche Freigabe (E1, E2).

### 11.3 Bildsprache

`docs/SECTION_IDENTITY.md` legt heute fest: Reisen zeigt **Orte und Wege**, nicht Fotos als Hintergrund.
`DESIGN.md` sagt: „Keine Coverbilder (es gibt keine echten Bilder je Reise)“. Die Spezifikation führt **eigene**
Fotos als Titelbild und Ideenbild ein. Damit entfällt der Grund „keine echten Bilder“. Die Regel wird angepasst zu
„eigene Fotos in gezielten Flächen, nie als Hintergrund, nie Stock/KI“. Das ist eine Änderung der Bildsprache, Stufe C
(E3).

## 12. Sicherheit, Datenschutz, Datenisolation [F]

- **Rechte:** alle neuen Objekte über die vorhandenen Regeln (Ersteller, Teilnehmer, Rolle). Zusätzlich
  Sichtbarkeit je Objekt (`nur ich` / `Mitreisende`). Fremde bekommen 404. Neue Detail-Endpunkte kommen in
  `core/test_permission_matrix.py`.
- **Persönliche Objekte** (Flugdetails mit Sitz/Code, Bordkarten, Dokumente „nur ich“, Ideen, private Notiz) sieht nur
  die Person, auch in geteilten Reisen.
- **Uploads:** nur über `core/files.py` (Typ am Inhalt erkannt, 10 MB, EXIF/Standort entfernt, private Ablage ohne
  URL). Download nur über geprüften Endpunkt, `Content-Disposition: attachment` für Nicht-Bilder, `no-store`.
  Speicherkontingent je Person (Wert nach `docs/ARCHITECTURE.md` § 7, Entscheidung E10).
- **Verschlüsselung:** Buchungsnummern und Bordkarten-Codes wie heute (`BOARDING_PASS_KEYS`-Muster). Dateien von
  Ausweisdokumenten: E10.
- **Ratenbegrenzung:** `reisen_write` (Muster `finanzen_write`), Obergrenzen je Reise und Person.
- **Externe Abrufe:** keine. Links aus Entdecken werden nie serverseitig abgerufen (keine SSRF-Fläche, kein Tracking).
  Flughafen-Zeitzonen aus einer lokalen Liste.
- **Datenexport und Aufräumen:** alle neuen Modelle im Export (Vollständigkeitstest). Bordkarten-Codes und
  Offline-Kopien werden nach der Reise gelöscht, Flugarchiv und Dokumente bleiben, bis die Person sie löscht.
- **Logs:** nur IDs, Dauer und Ergebnis, keine Inhalte.

## 13. KI und externe Dienste [F]

- Keine KI-Modelle, OCR-Engines oder KI-SDKs in Lumiknot. Alles funktioniert mit `AI_ENABLED=False`.
- Spätere KI nur über `backend/integrations/ai` und den Katalog `docs/AI_INTEGRATION.md` § 4.5:
  - `extract_document`: Buchung aus PDF übernehmen, Bordkarte Schritt 2;
  - `suggest_packing`.

  Beides ist nicht Teil dieser Stufe und braucht eine eigene Freigabe.
- Externe Dienste (Flugstatus, Karten, Wetter, Mail-Empfang, Web-Push-Dienste) werden nie ohne ausdrückliche
  Entscheidung der Person aktiviert. In V2 sind sie nicht enthalten.

## 14. Offene Entscheidungen

| # | Entscheidung | Empfehlung | Stufe |
|---|---|---|---|
| E1 | Travel-Farbwelt (Primary, Accent, Soft Sky) als neue Reise-Primitiven | übernehmen, Accent nur für Flächen/Grafik | **freigegeben 30.11.2026** |
| E2 | Bereichs-Ausnahme „Travel Editorial“ (Cloud, Text, Border, Deep Ocean, Schatten) analog Finance Evergreen | übernehmen, nur im Reise-Inhalt, Shell bleibt gemeinsam | **freigegeben 30.11.2026** |
| E3 | Bildsprache: eigene Fotos als Titel-/Ideenbild, Scrims nur ohne Verlauf | übernehmen | **freigegeben 30.11.2026** |
| E4 | Alte Unterkunfts-/Transportfelder in Buchungen überführen (Datenmigration) | erst anzeigen, dann auf Wunsch je Reise „in Buchung umwandeln“, keine automatische Migration | **freigegeben 30.11.2026** |
| E5 | Entwürfe ohne Datum erlauben (Spalten nullable) oder Ideen ohne Datum nur in Entdecken | Entwurf mit Zeitraum, Ideen in Entdecken | **gebaut 03.12.2026** (`docs/DECISIONS.md` D36, ersetzt D35): Entwürfe ohne Datum unter „Meine Reisen“ |
| E6 | `TRIP_FINANCE` in Heimatwährung | ja, mit Finanzen abstimmen | **freigegeben 02.12.2026** (`docs/DECISIONS.md` D33): Finanzen V1 rechnet nur in Euro – Umrechnung zum Richtkurs in Euro |
| E7 | Flughafen-Zeitzonen: Paket `airportsdata` (MIT, IATA → Zeitzone) oder eigene kuratierte Liste oder nur manuelle Auswahl | Paket nach Lizenzprüfung, sonst manuelle Auswahl mit Suche | **freigegeben 30.11.2026**: `airportsdata==20261103` (MIT, ohne Abhängigkeiten, Python ≥ 3.12; geprüft auf PyPI am 30.11.2026), Rückfall manuelle Auswahl |
| E8 | Web-Push für Check-in-Erinnerungen | nicht in V2 (neue Infrastruktur, VAPID). In-App, Kalender, E-Mail-Digest genügen. | **gebaut 03.12.2026** (D36): Web Push für Check-in, Abflug, Reisebeginn |
| E9 | Ideen teilen | nicht in V2 | **gebaut 03.12.2026** (D36): im Haushalt teilen, nur lesen |
| E10 | Verschlüsselung von Dokumentdateien und Speicherkontingent | Ausweis-Scans verschlüsselt; Kontingent 250 MB je Person [A] | **freigegeben 01.12.2026** (`docs/DECISIONS.md` D32) |
| E11 | Aus Reiseausgabe Transaktion in Finanzen anlegen | nicht in V2, nur verknüpfen | **gebaut 03.12.2026** (D36): übernehmen oder verknüpfen, nie doppelt |
| E12 | Freeze aus `docs/REISEN_V1.md` aufheben (Reisen ist der nächste Ausbaubereich) | ja, mit dieser Spezifikation | **freigegeben 30.11.2026** (`docs/DECISIONS.md` D29) |
