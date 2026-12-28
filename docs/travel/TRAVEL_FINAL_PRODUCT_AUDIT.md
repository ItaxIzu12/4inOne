# Lumiknot Travel – Abschlussprüfung V1

Stand 27.12.2026, Branch `reisen/v1-abschluss` auf `main` (`b666fc46`). Geprüft: Code, Tests, Produktions-Build und
Screenshots der laufenden Anwendung (Demo-Daten). Keine Mockups. Nachweise: [`final-audit/`](final-audit/).

**Ergebnis: Ready with documented limitations.** Das gilt für die Software. **Die Produktivschaltung ist noch nicht
freigegeben**: Fünf Punkte außerhalb des Codes (§ 6) müssen vorher erledigt sein.

Verwandte Dokumente: [Checkliste](TRAVEL_V1_RELEASE_CHECKLIST.md) · [Release Notes](TRAVEL_V1_RELEASE_NOTES.md) ·
[Bekannte Einschränkungen](TRAVEL_KNOWN_LIMITATIONS.md)

## 1. Prüfgrundlage

| Im Auftrag genannt | Tatsächliche Datei |
|---|---|
| `TRAVEL_PRODUCT_SPECIFICATION.md` | `docs/reisen/REISEN_PRODUCT_SPECIFICATION.md` |
| `TRAVEL_V1_SCOPE.md` | `docs/reisen/REISEN_V2_SCOPE.md` (Umfang, den das Produkt „Travel V1“ nennt) |
| `TRAVEL_DEVELOPMENT_STATUS.md` | `docs/reisen/REISEN_DEVELOPMENT_STATUS.md` (bewusst nur ein Statusdokument) |
| `TRAVEL_QUALITY_STANDARDS.md`, `TRAVEL_DEFINITION_OF_DONE.md` | in diesem Ordner |

## 2. Funktionen gegen Spezifikation und Umfang

**✅** vollständig · **◐** teilweise · **✗** fehlt · **–** bewusst nicht in V1

| Bereich | Stand | Beleg oder Lücke |
|---|---|---|
| Übersicht | ✅ | nächste Reise als Bordkarte, Fristen, Vorbereitung, Budget, nächste Flüge, Ideen; ausblendbar und sortierbar |
| Meine Reisen | ✅ | Suche, Filter, Sortierung, Karten/Liste, Entwürfe, Archiv, eigenes Titelbild |
| Entdecken | ✅ | Ideen mit Art, Kategorie, Tags, Favoriten, Haushalt; Übernahme in eine Reise nur nach Bestätigung |
| Flüge & Bordkarten | ◐ | Flüge, Umstiege, Ortszeit, Check-in, Import, Original, offline vorhanden. **„Passagiere“ (Spez. § 4.4) hat kein Feld** |
| Dokumente & Checklisten | ✅ | Suche, Gültigkeit, verschlüsselte Ausweise, Vorlagen |
| Reise › Übersicht, Ablauf | ✅ | Zeitachse je Tag aus Programmpunkten und Buchungen, „Heute unterwegs“, Rückblick |
| Unterkünfte | ◐ | Art, Adresse, Kontakt, Storno, Kosten. **Link „In Karten öffnen“ (Spez. § 6) fehlt**; „Adresse kopieren“ ist da |
| Transport | ◐ | alle Arten samt Fähre und Bus. **Zugnummer, Wagen/Platz und Fahrzeugklasse haben keine eigenen Felder**, nur Anbieter und Notiz |
| Aktivitäten | ✅ | als Programmpunkt oder Buchung |
| Reisebudget | ✅ | Kategorien, 30 Währungen, Erstattungen, „Wer schuldet wem“, Übernahme aus Buchungen |
| Notizen | ✅ | gemeinsame Reisenotiz und private Notiz getrennt |
| Rechte und Teilen | ✅ | Eigentum, Bearbeiten, Ansehen; Fremde erhalten 404 |
| Verbindungen | ✅ | Kalender, Ablauf, Finanzen, Abwesenheit im Haushalt, Vorschläge, Zuhause vorbereiten, Einkaufsliste, Folgen einer Absage |
| Erinnerungen | ✅ im Code | R1–R6; Zustellung auf echten Geräten **nicht geprüft** |
| Offline | ✅ im Code | Reisen, Dokumente, Bordkarten; auf echten Geräten **nicht geprüft** |
| Live-Flugstatus, Buchen, Preise, Karten, Wetter, Mail-Abruf, KI | – | `REISEN_V2_SCOPE.md` § 3 |

Die drei Lücken blockieren V1 nicht: Die Angaben passen in Notiz oder Anbieter, und keine Abnahmeregel hängt daran.

### Abnahmekriterien (`REISEN_V2_SCOPE.md` § 6)

| Kriterium | Ergebnis | Nachweis |
|---|---|---|
| FRA → HND in Ortszeit, „+1“, Gerätezeit, Check-in zur richtigen UTC-Zeit | erfüllt | `test_flights.py`, `test_flight_system.py`, `e2e-fullstack/fluege.spec.ts` |
| Keine erfundene Check-in-Frist, nur Originalcode | erfüllt | `test_flights.py`, `bordkarte.spec.ts`; Text heißt heute „Keine Check-in-Frist hinterlegt“ |
| Ein Flug, ein Objekt in allen Ansichten | erfüllt | `test_qa_travel.py`, `reise-szenarien.spec.ts` |
| Fremde 404, „nur ich“ bleibt privat, Buchungsnummer verschlüsselt | erfüllt | `core/test_permission_matrix.py`, `test_security_audit.py` |
| Datenexport vollständig, Offline-Daten gelöscht beim Abmelden | erfüllt | Vollständigkeitstest `datenexport`, `reise-offline.spec.ts` |
| WCAG 2.2 AA, 320 px bis Desktop, keine Stock- oder KI-Bilder | automatisch erfüllt | axe ohne Befund; Screenreader und echte Geräte nicht geprüft |

## 3. Designbewertung

Skala 1–10. 7 heißt „gut, mit benennbarer Schwäche“, 9 „kaum etwas zu verbessern“. Bewertet ist der Stand **nach** den
Korrekturen aus § 5. Bei „KI-Muster“ heißt ein hoher Wert: wirkt nicht generisch. Messwerte: 36 Ansichten (12 Seiten,
Rechner hell, 390 px hell und dunkel), axe mit WCAG-2.0- bis 2.2-AA-Regeln.

| Kriterium | Übersicht | Meine Reisen | Entdecken | Flüge | Dokumente | Reisedetail |
|---|---:|---:|---:|---:|---:|---:|
| Markenidentität | 8 | 8 | 7 | 8 | 6 | 8 |
| Logo | 7 | 7 | 7 | 7 | 7 | 7 |
| Eigenständigkeit | 8 | 8 | 6 | 8 | 5 | 7 |
| Professionelle Wirkung | 8 | 8 | 7 | 8 | 7 | 7 |
| Quiet Luxury | 7 | 7 | 5 | 7 | 6 | 6 |
| KI-Muster | 7 | 8 | 6 | 8 | 7 | 7 |
| Hierarchie | 7 | 8 | 5 | 7 | 6 | 6 |
| Typografie | 8 | 8 | 7 | 7 | 7 | 7 |
| Kontraste | 9 | 9 | 9 | 9 | 9 | 9 |
| Konsistenz | 8 | 8 | 8 | 8 | 7 | 7 |
| Bedienbarkeit | 8 | 8 | 6 | 7 | 7 | 7 |
| Ältere Nutzer | 7 | 7 | 5 | 6 | 7 | 6 |
| Mobile UX | 7 | 7 | 6 | 8 | 6 | 6 |
| Barrierefreiheit | 8 | 8 | 8 | 8 | 8 | 8 |
| **Durchschnitt** | **7,6** | **7,8** | **6,6** | **7,6** | **6,8** | **7,0** |

### 3.1 Übersicht

| Kriterium | Note | Beobachtung |
|---|---|---|
| Markenidentität | 8 | Bordkarte in Deep Ocean mit Perforation und Countdown trägt das Thema Reisen |
| Logo | 7 | am Rechner in der schmalen Leiste nur das Zeichen, Wortmarke erst ausgeklappt oder am Handy |
| Eigenständigkeit | 8 | Strecke „Düsseldorf – Berlin“ als Ticket statt Kennzahlen-Kacheln |
| Professionelle Wirkung | 8 | abgeschnittenes Datum und doppeltes „Hinflug“ behoben |
| Quiet Luxury | 7 | ruhige Fläche, aber bis zu acht Karten untereinander |
| KI-Muster | 7 | kein Verlauf, kein Glas; „Vorbereitung“ und „Budget“ sind dennoch übliche Dashboard-Karten |
| Hierarchie | 7 | nächste Reise klar vorn; danach wirken alle Abschnitte gleich wichtig |
| Typografie | 8 | eine Schrift, eine h1; 12 % der Texte in 12 px |
| Kontraste | 9 | axe ohne Befund, hell und dunkel |
| Konsistenz | 8 | Kopf sitzt jetzt auf allen fünf Seiten an derselben Stelle |
| Bedienbarkeit | 8 | jede Karte führt direkt in den passenden Reiter |
| Ältere Nutzer | 7 | klare Worte, große Ziele; 3172 px Seitenlänge am Handy |
| Mobile UX | 7 | fester Hauptknopf gut erreichbar, verdeckt beim Einstieg den unteren Rand der Bordkarte |
| Barrierefreiheit | 8 | automatisch ohne Befund, Tastaturtest vorhanden; Screenreader nicht geprüft |

### 3.2 Meine Reisen

| Kriterium | Note | Beobachtung |
|---|---|---|
| Markenidentität | 8 | nächste Reise als Bordkarte, weitere mit Kalenderblatt |
| Logo | 7 | wie Übersicht |
| Eigenständigkeit | 8 | Countdown und Ticket statt Bildkacheln von Buchungsportalen |
| Professionelle Wirkung | 8 | saubere Karten, Status immer als Wort |
| Quiet Luxury | 7 | großzügig, aber drei Bedienreihen vor der ersten Reise |
| KI-Muster | 8 | keine Füllbilder, keine erfundenen Bewertungen |
| Hierarchie | 8 | Bevorstehend, Vergangen, Abgesagt klar getrennt |
| Typografie | 8 | höchstens 4 % der Texte in 12 px |
| Kontraste | 9 | axe ohne Befund |
| Konsistenz | 8 | gleiche Filterbausteine wie Entdecken |
| Bedienbarkeit | 8 | Suche, Filter und Sortierung ohne Umweg |
| Ältere Nutzer | 7 | „⋯“ für weitere Aktionen muss man kennen |
| Mobile UX | 7 | erste Reise beginnt bei rund 490 von 844 px |
| Barrierefreiheit | 8 | wie Übersicht |

### 3.3 Entdecken

| Kriterium | Note | Beobachtung |
|---|---|---|
| Markenidentität | 7 | Karten in Deep Ocean passen zur Bordkarte |
| Logo | 7 | wie Übersicht |
| Eigenständigkeit | 6 | Raster aus Karten mit Herz ist ein bekanntes Merklisten-Muster |
| Professionelle Wirkung | 7 | Knöpfe brechen am Rechner nicht mehr um; im schmalen Zweispalter am Handy weiterhin zweizeilig |
| Quiet Luxury | 5 | fünf Filterreihen vor dem ersten Inhalt |
| KI-Muster | 6 | einfarbige leere Titelflächen wirken austauschbar, wenn kein eigenes Foto da ist |
| Hierarchie | 5 | zwei Umschalter mit „Alle“ direkt untereinander; Titel steht oft doppelt („Madeira“ auf Fläche und darunter) |
| Typografie | 7 | 16–17 % der Texte in 12 px |
| Kontraste | 9 | axe ohne Befund |
| Konsistenz | 8 | Hauptknopf und Links jetzt blau statt schwarz |
| Bedienbarkeit | 6 | mächtige Filter, für wenige Ideen zu viel |
| Ältere Nutzer | 5 | Unterschied der beiden „Alle“ ist nicht erklärt |
| Mobile UX | 6 | erste Idee beginnt bei rund 650 von 844 px |
| Barrierefreiheit | 8 | wie Übersicht |

### 3.4 Flüge & Bordkarten

| Kriterium | Note | Beobachtung |
|---|---|---|
| Markenidentität | 8 | ruhige Flugkarte, gleiche Linie wie auf der Bordkarte |
| Logo | 7 | wie Übersicht |
| Eigenständigkeit | 8 | Ortszeit mit Zone und Umstieg als eigene Zeile |
| Professionelle Wirkung | 8 | „Selbst eingetragen · kein Live-Status“ ist ehrlich |
| Quiet Luxury | 7 | gute Leere um DUS → VRN; Check-in-Fläche in Grau etwas schwer |
| KI-Muster | 8 | zeigt Sachinformation statt Schmuck |
| Hierarchie | 7 | „Reise für neue Flüge“ steht vor den Flügen, obwohl es nur beim Erfassen zählt |
| Typografie | 7 | große Codes gut lesbar; 20–21 % der Texte in 12 px, höchster Wert |
| Kontraste | 9 | axe ohne Befund; Code-Fläche bewusst weiß für Scanner |
| Konsistenz | 8 | Akzentfarbe jetzt wie in der Reise |
| Bedienbarkeit | 7 | Bordkarte mit einem Tipp; kein Hauptknopf unten wie auf den anderen Seiten |
| Ältere Nutzer | 6 | „MESZ“, „Terminal“ und Zeiten teils in 12 px |
| Mobile UX | 8 | Karte passt bei 390 px ohne Querscrollen |
| Barrierefreiheit | 8 | Strecke zusätzlich als vorgelesener Satz |

### 3.5 Dokumente & Checklisten

| Kriterium | Note | Beobachtung |
|---|---|---|
| Markenidentität | 6 | sachliche Liste ohne Reisebezug |
| Logo | 7 | wie Übersicht |
| Eigenständigkeit | 5 | könnte zu jeder Dokumentenablage gehören |
| Professionelle Wirkung | 7 | Gültigkeit und „Nur ich“ stehen direkt am Dokument |
| Quiet Luxury | 6 | ruhig, aber enge Überschriften über den Karten |
| KI-Muster | 7 | nüchtern, keine Schmuckelemente |
| Hierarchie | 6 | „Bitte prüfen“ richtig zuerst; Vorlagen erst ganz unten, obwohl sie im Seitentitel stehen |
| Typografie | 7 | höchstens 4 % in 12 px; Überschriften kleben an den Karten |
| Kontraste | 9 | axe ohne Befund |
| Konsistenz | 7 | eigenes Suchfeld statt des Bausteins der anderen Seiten |
| Bedienbarkeit | 7 | Ansehen, Bearbeiten, Löschen klar |
| Ältere Nutzer | 7 | kurze Liste, verständliche Worte |
| Mobile UX | 6 | Stift in eigener Zeile lässt viel Leerraum je Karte |
| Barrierefreiheit | 8 | wie Übersicht |

### 3.6 Reisedetail (sechs Reiter)

| Kriterium | Note | Beobachtung |
|---|---|---|
| Markenidentität | 8 | Bordkarte bleibt der Anker |
| Logo | 7 | wie Übersicht |
| Eigenständigkeit | 7 | Linie „Bis zur Abreise“ und Ablauf sind eigen, die Seitenkacheln üblich |
| Professionelle Wirkung | 7 | Lücke in der linken Spalte am Rechner, wenn rechts mehr steht |
| Quiet Luxury | 6 | viele Erklärtexte, etwa sechs Zeilen unter „Bordkarten“ |
| KI-Muster | 7 | keine Zierelemente, aber viele gleich große Karten |
| Hierarchie | 6 | Vorschläge, Offline, Zuhause und Verbindungen stehen gleichrangig untereinander |
| Typografie | 7 | 7 % der Texte in 12 px |
| Kontraste | 9 | axe ohne Befund |
| Konsistenz | 7 | Ablauf und Budget nutzen am Rechner nur rund 70 % der Breite, die Übersicht die ganze |
| Bedienbarkeit | 7 | alles in höchstens zwei Schritten; drei gefüllte Knöpfe „Verknüpfen“ konkurrieren |
| Ältere Nutzer | 6 | 4014 px Seitenlänge am Handy |
| Mobile UX | 6 | sechs Reiter passen nicht, „Dokumente“ ist angeschnitten; Abstand jetzt größer |
| Barrierefreiheit | 8 | Reiter mit Pfeiltasten, axe ohne Befund |

## 4. Technische Bewertung

| Thema | Note | Nachweis und Schwäche |
|---|---|---|
| Architektur | 8 | Travel greift nicht direkt auf andere Bereiche zu (`check:architecture`, `test_extension_boundaries.py`); Verbindungen liegen in `connections` |
| Wartbarkeit | 7 | klare Module; `travel.ts` 812 Zeilen und `demo-travel-api.ts` 1248 Zeilen, die Demo spiegelt Fachregeln |
| Datenintegrität | 8 | DB-Regeln für Zeiträume und Beträge, `Decimal`, Idempotenz, nur additive Migrationen |
| Sicherheit | 7 | kein offener kritischer oder hoher Befund; vier mittlere und sieben niedrige offen (`TRAVEL_SECURITY_FINDINGS.md` § 2) |
| Datenschutz | 7 | Export, Löschung, „nur ich“ und Verschlüsselung geprüft; Rechtstexte fehlen (§ 6) |
| API-Kompatibilität | 8 | `test_api_contract.py`; diese Prüfung ändert keine Antwort |
| Leistung | 7 | siehe § 4.1; erster Aufruf mit langsamem Netz 4 bis 6 s |
| Testabdeckung | 8 | alle Ebenen vorhanden (§ 7); keine gemessene Prozentzahl, keine echten Geräte |
| PWA | 7 | Manifest, Service Worker und Offline-Tests; Installation und Push auf Geräten ungeprüft |
| Connection Engine | 8 | nur mit Bestätigung, ohne Dubletten; Tests für Rechte, Absage und Aufräumen |
| Shared Personal AI Integration Standard | 8 | eingehalten: kein KI-Code in `reisen`, Test sichert die Grenze; praktisch noch unerprobt, da keine Fähigkeit aktiv ist |
| Erweiterbarkeit | 8 | Steckbriefe und Grenzen in `TRAVEL_EXTENSION_ARCHITECTURE.md` |

### 4.1 Leistung, gemessen

- **Build:** Start 437 kB roh, rund 116 kB übertragen. Bereich Reisen als eigener Teil: 602 kB roh, rund 83 kB übertragen.
- **Laden (Produktions-Build, Demo, 390 px, leerer Cache):** ohne Drosselung 0,2–0,4 s bis zum Inhalt. Mit 1,6 Mbit/s,
  150 ms Verzögerung und vierfach gebremster CPU 4,3–6,0 s. Layout-Verschiebung 0. Der lokale Testserver nutzt HTTP/1.1,
  der echte Server wurde nicht gemessen. Einzelmessungen am gedrosselten Netz, keine Statistik.
- **Datenbank:** Zwei Listen brauchten mehr Abfragen, je mehr Daten vorhanden waren: Ausgaben 6 → 14 und Mitreisende
  5 → 21 (von 2 auf 10 Reisen). Behoben; `reisen/test_query_counts.py` prüft jetzt 15 Listen.

## 5. In dieser Prüfung behoben

| Befund | Änderung |
|---|---|
| Datum auf der Bordkarte links abgeschnitten („8.“ halb sichtbar) | `shared/trip-pass.scss` |
| Hauptknopf und Links auf Entdecken, Flüge und Dokumente schwarz statt blau | Akzent zentral in `shared/trip-common.scss` |
| Seitenkopf sprang zwischen den Unterseiten um 4 px (Handy) bzw. 16 px (Rechner), am Handy zusätzlich 9 px seitlich | Innenabstände angeglichen |
| „Hinflug“ doppelt auf der Flugkarte | Schild entfällt, wenn der Titel gleich lautet |
| Kürzel der Mitreisenden überdeckten sich | `trip-overview.scss` |
| Knöpfe der Ideenkarten am Rechner in drei Zeilen | brechen als Ganzes um |
| Sechs Reiter am Handy ohne Abstand | `--area-tabs-pad` im gemeinsamen Baustein, Standard unverändert |
| „Eigene Vorlagen“ größer als die Nachbarlinks | `shared/template-menu.ts` |
| Abfragen wuchsen mit der Datenmenge | `reisen/serializers.py`, `reisen/views.py` |

Absicherung: `frontend/e2e/reisen-darstellung.spec.ts` und `backend/reisen/test_query_counts.py`.

## 6. Release-Blocker

Kein Blocker im Code. Vor der Produktivschaltung mit echten Personen:

| # | Blocker | Zuständig |
|---|---|---|
| B1 | Impressum, Datenschutzerklärung und Nutzungsbedingungen sind Platzhalter (`docs/GO_LIVE.md` Punkt 1) | Betreiber, rechtliche Prüfung |
| B2 | Eigene `BOARDING_PASS_KEYS` und `TRAVEL_DOCUMENT_KEYS` auf dem Server (F-11) | Betrieb |
| B3 | Ein echtes Backup auf dem Server zurückspielen, mit Schlüsseln (F-14) | Betrieb |
| B4 | Zweiter Backup-Ort und verschlüsselte Datenträger bestätigen (F-14, F-16) | Betrieb |
| B5 | Neue Version ausliefern: Migrationen bis `reisen/0034`, nginx-Konfiguration, kurze Log-Aufbewahrung | Betrieb |

## 7. Definition of Done

| Abschnitt | Stand | Nachweis |
|---|---|---|
| § 1 Vor dem Start | erfüllt | eigener Branch, sauberer Stand, Doku gelesen |
| § 2 Daten und Backend | erfüllt | `makemigrations --check` ohne Änderung, Rechte-Matrix, Export-Test |
| § 2 Oberfläche | erfüllt mit Einschränkung | Zustände, Breiten und Ziele getestet; einzelne 12-px-Texte und lange Seiten bleiben |
| § 3 Tests | erfüllt; echte Geräte offen | Tabelle unten |
| § 4 Dokumentation | erfüllt | Status, Design-Doku und diese vier Dokumente |
| § 5 Bericht | erfüllt | Übergabe zum Auftrag |

### Tests dieser Prüfung

Ausgeführt am 27. und 28.12.2026 auf dem Stand dieser Prüfung.

| Ebene | Ergebnis |
|---|---|
| Backend, ganze Suite in vier Teilen | 2.754 bestanden (762 · 407 · 686 · 899) |
| `manage.py check`, `makemigrations --check` | kein Befund, keine offene Migration |
| Frontend Unit | 1.127 bestanden |
| Chromium, ganze Suite | 1.075 bestanden, 16 übersprungen |
| WebKit (Safari-Emulation) | 74 bestanden, 2 übersprungen |
| Full Stack gegen echtes Backend | 39 bestanden |
| axe, 36 Ansichten | 0 Befunde, keine Überbreite |
| `ng build`, `build:pages`, `tsc`, Struktur-, Marken- und Doku-Prüfung | bestanden |
| `npm audit` | 0 Meldungen |

Der erste Full-Stack-Lauf hatte einen Fehler (38 von 39): Der Test rechnete „heute“ in UTC und scheiterte zwischen 0 und
1 Uhr. In der CI von `main` (`b666fc46`) war der Job `fullstack` rot, weil ein Test nicht auf das Speichern eines
Häkchens wartete; `backend`, `browser`, `frontend` und `deploy` waren grün. Beide Tests sind korrigiert, danach 39 von 39.
In der CI von PR 22 scheiterte derselbe Datumstest kurz nach Mitternacht noch einmal, weil der Testbrowser dort in UTC
lief; seitdem ist die Zeitzone der Full-Stack-Tests fest auf Europe/Berlin gesetzt. Das Produkt war nicht betroffen.
Das Häkchen-Verhalten steht in den [Einschränkungen](TRAVEL_KNOWN_LIMITATIONS.md) § 3.

**Nicht geprüft:** echte iPhones und Android-Geräte, Push, Kamera-Scan, Screenreader, Lasttest, Server und
Wiederherstellung, Rechtstexte.

## 8. Verbleibende Aufgaben nach Priorität

| Prio | Aufgabe |
|---|---|
| 1 | B1–B5 aus § 6 |
| 1 | Nach der Auslieferung auf einem echten iPhone und Android: Installation, Push, Bordkarte offline, Kamera-Scan |
| 2 | Entdecken entlasten: die beiden „Alle“-Umschalter und die Filterreihen zusammenfassen |
| 2 | Reise › Übersicht kürzen und ordnen, Lücke in der linken Spalte schließen |
| 2 | Screenreader-Durchgang mit VoiceOver und zwei bis drei ältere Testpersonen |
| 2 | Virenscanner für Uploads entscheiden (F-15) |
| 3 | 12-px-Texte auf Flüge und Entdecken anheben |
| 3 | Felder für Passagiere, Zugnummer, Wagen/Platz; „In Karten öffnen“ (F2) |
| 3 | Suchfeld in Dokumente auf den gemeinsamen Baustein umstellen |
| 3 | Verwaiste Dateien aufräumen (F-22, mit Probelauf und Freigabe) |

Die Punkte der Priorität 2 und 3 brauchen je eine eigene Freigabe. V2 wurde nicht begonnen.

## 9. Kritisches Gesamtfazit

Lumiknot Travel erfüllt den vereinbarten V1-Umfang bis auf drei kleine Feldlücken. Am stärksten sind Zeitzonen,
Rechte, Bordkarten und der ehrliche Umgang mit fehlenden Daten. Die Bordkarte gibt dem Bereich ein eigenes Gesicht.

Schwächer ist die Fülle. „Entdecken“ zeigt vor dem ersten Inhalt fünf Filterreihen, die Reiseübersicht ist am Handy
fast fünf Bildschirme lang. Beides ist bedienbar, widerspricht aber dem Anspruch „Quiet Luxury“ und strengt ältere
Personen am meisten an. „Dokumente“ ist solide, aber ohne eigenen Charakter.

Diese Prüfung fand trotz vieler grüner Tests noch sichtbare Fehler und zwei wachsende Datenbankabfragen. Grüne Tests
allein belegen also keine Fehlerfreiheit. Und die Bewertung stammt von der prüfenden KI, nicht von echten Nutzenden.

Für eine geschlossene Testgruppe mit Beispieldaten ist der Stand geeignet. Für echte Personen mit echten Ausweisen
und Bordkarten erst, wenn B1–B5 nachweislich erledigt sind.
