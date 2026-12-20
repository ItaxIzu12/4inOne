# Lumiknot Travel – Zukünftige Integrationen

Stand 18.12.2026. Steckbriefe der möglichen Erweiterungen als **zukünftige Architekturentscheidungen**. Nichts davon ist
umgesetzt oder freigegeben. Bauplan und Regeln: [`TRAVEL_EXTENSION_ARCHITECTURE.md`](TRAVEL_EXTENSION_ARCHITECTURE.md);
KI: [`TRAVEL_AI_INTEGRATION.md`](TRAVEL_AI_INTEGRATION.md) und [`../AI_INTEGRATION.md`](../AI_INTEGRATION.md);
Reihenfolge: [`TRAVEL_FUTURE_ROADMAP.md`](TRAVEL_FUTURE_ROADMAP.md). Bewusst ausgeschlossen bleibt nach
[`../reisen/REISEN_V2_SCOPE.md`](../reisen/REISEN_V2_SCOPE.md): Buchen in Lumiknot, Preise und Preisabfragen,
Live-Flugstatus, Online-Check-in in Lumiknot.

## 1. Übersicht

Art: **F** = Funktion ohne Außenanbindung, **A** = Außenanbindung, **K** = KI über den Personal AI Core.

| Nr. | Erweiterung | Art | Daten verlassen Lumiknot? | Grundlage heute | Ort (geplant) | Einschätzung |
|---|---|---|---|---|---|---|
| FI-01 | E-Mail-basierter Buchungsimport | A + K | ja (Postfach bzw. Weiterleitung; Inhalt an den AI Core) | Buchung von Hand, Bordkarten-Import (BCBP), Idee „Bestätigung hochladen“ | `integrations/mail_import/`, Auslesen über `extract_document` | hoher Nutzen, hohes Risiko; erst nach F1 der Roadmap |
| FI-02 | Flugstatusanbieter | A | ja (Flugnummer, Datum) | Flug mit Zeiten, Terminal, Gate von Hand | `integrations/flight_status/` | mittel; kostenpflichtige APIs, heute Ausschluss |
| FI-03 | Flugpreisalarme | A | ja (Strecke, Datum) | – | – | nicht geplant (Preise ausgeschlossen) |
| FI-04 | Hotelinformationen | A | ja (Name/Ort) | Unterkunft mit Adresse, Kontakt, Check-in-Zeiten von Hand | `core/places.py` erweitern | gering; Ortssuche reicht als erster Schritt |
| FI-05 | Kartenanbieter | A | je nach Form | Orte und Adressen als Text | zuerst nur Links, keine API | niedrig im Aufwand als Link, hoch als eingebettete Karte |
| FI-06 | Währungsdienste | A | nein | `core/fx.py` (EZB) | vorhanden | erledigt; zweiter Anbieter nur bei Bedarf |
| FI-07 | Meilen und Loyalitätsprogramme | F (später A) | zunächst nein | – | `reisen` bzw. Profil | Mitgliedsnummern sind sensibel; erst manuell |
| FI-08 | Gemeinsame Reiseplanung | F | nein | Mitreisende mit Rollen, Einladungen, Ideen, Kosten teilen | `reisen` | weitgehend vorhanden; Ausbau ohne Integration |
| FI-09 | Reisebegleiter (unterwegs) | F (+K) | nein | Reise-Startseite, „Heute“, Erinnerungen (R1), Offline | `reisen`, Frontend | Ausbau vorhandener Ansichten |
| FI-10 | Offline-Dokumentenverwaltung | F | nein | PWA-Offline je Reise, Bordkarten offline, Ausweis nur nach Bestätigung | Frontend | vorhanden, ausbaubar |
| FI-11 | Reisejournal | F | nein | private Notiz je Reise (`TripPrivateNote`), Ideen mit Bild | `reisen` | neue Funktion, keine Integration |
| FI-12 | Lokale KI-Dokumentenerkennung | K | nur an den eigenen AI Core | Bordkarte per BCBP, Dokumente mit Ablaufdatum von Hand | `integrations/ai` (`ocr`, `extract_document`) | über den Core, nie ein Modell in Lumiknot |
| FI-13 | Persönlicher KI-Reiseassistent | K | nur an den eigenen AI Core | Connection Engine, Vorschläge zur Reise, Packliste | `integrations/ai`, Aufruf aus `reisen` | Folge einzelner Fähigkeiten, kein Chat mit Vollzugriff |

## 2. Steckbriefe

Jeder Steckbrief nennt: Bedarf · Kernpfad ohne Integration · Ansatz · Daten und Datenschutz · Authentifizierung ·
Fehler und Zeitlimit · Deaktivieren und Widerrufen · offene Entscheidung.

### FI-01 E-Mail-basierter Buchungsimport

- **Bedarf:** Buchungsbestätigungen nicht abtippen (Idee „Bestätigung hochladen“, Prüfstand-Vergleich trip.com).
- **Kernpfad:** Buchung von Hand, Bordkarte per Foto/Datei (BCBP) – bleibt immer vollständig.
- **Ansatz (empfohlen, zweistufig):** (1) Hochladen einer gespeicherten Bestätigung (PDF/EML) über den vorhandenen
  Upload mit Quarantäne; Auslesen über `extract_document` (`kind: booking`) im AI Core, Felder nur mit wörtlicher
  Fundstelle vorausgefüllt, Speichern über `TripBookingSerializer`. (2) Erst danach eine Weiterleitungsadresse oder
  ein Postfach-Abruf (IMAP, nur lesend, nur ein eigener Ordner).
- **Daten:** Bestätigungen enthalten Namen, Buchungsnummern, Zahlungsdaten. Buchungsnummer nur verschlüsselt wie
  `reference_ciphertext`; Rohmail nach Übernahme, spätestens nach 24 Stunden löschen.
- **Auth:** IMAP-Zugang bzw. OAuth je Person, verschlüsselt, widerrufbar; keine Vollzugriff-Berechtigung.
- **Fehler:** Auslesen asynchron (Management-Befehl im Timer), Ergebnis als Vorschlag in „Vorschläge zur Reise“.
- **Widerruf:** „Postfach trennen“ löscht Zugang, Rohmails und offene Vorschläge.
- **Offen:** FI-E1 – Upload zuerst (empfohlen) oder gleich Postfach? Voraussetzung: erste KI-Fähigkeit
  (`AI_INTEGRATION.md` § 10 Schritt B) und Herkunftsmerkmal (EX-4).

### FI-02 Flugstatusanbieter

- **Bedarf:** Verspätung, Gate, Annullierung ohne Airline-App.
- **Kernpfad:** Zeiten, Terminal, Gate von Hand; Erinnerungen aus eingetragenen Zeiten (R1).
- **Ansatz:** fachliche Funktion `flight_status(flight_number, date)` hinter `integrations/flight_status/`; Abruf im
  5-Minuten-Lauf nur für Flüge der nächsten 24 Stunden, nie im Request. Ergebnis als markierter Zusatz („laut Anbieter
  20 Minuten später“), **keine** stille Änderung von `starts_at`; Übernehmen durch die Person.
- **Daten:** nur Flugnummer und Datum, keine Namen, keine Buchungsnummern.
- **Auth:** Dienst-Token des Betreibers (Docker-Secret); Kosten und Kontingent beim Betreiber.
- **Fehler:** Zeitlimit 5 s im Hintergrund, Sperre nach Fehlern; Ausfall = keine Anzeige.
- **Widerruf:** Betreiber leert die Einstellung; Person kann den Abgleich je Flug ausschalten.
- **Offen:** FI-E2 – Ausschluss aus `REISEN_V2_SCOPE.md` aufheben? Anbieterwahl (kostenpflichtig, Lizenzbedingungen).

### FI-03 Flugpreisalarme

- **Entscheidung:** nicht geplant. Preise und Preisabfragen sind ausgeschlossen (`REISEN_V2_SCOPE.md`), brauchen
  Vergleichsportale mit Nutzungsbedingungen gegen automatisches Abfragen und widersprechen „Lumiknot organisiert,
  verkauft nicht“. Wiedervorlage nur auf ausdrücklichen Wunsch.

### FI-04 Hotelinformationen

- **Bedarf:** Adresse, Telefon, Check-in-Zeiten nicht abtippen.
- **Kernpfad:** Felder von Hand.
- **Ansatz:** zuerst die vorhandene Ortssuche (`core/places.py`, Photon) im Adressfeld der Unterkunft anbieten, mit
  derselben Einwilligung je Person (D41). Keine Hotel-Datenbank, keine Bewertungen.
- **Offen:** FI-E3 – Ortssuche in Reisen einschalten (heute dort aus)?

### FI-05 Kartenanbieter

- **Ansatz (Stufe 1, ohne API):** Link „In Karten öffnen“ mit `geo:`-URI bzw. OpenStreetMap-Link aus der Adresse; der
  Klick ist die Zustimmung, vorher geht nichts nach außen.
- **Stufe 2 (eingebettete Karte):** nur selbst gehostete Kacheln oder ein Anbieter mit Einwilligung; Kacheln verraten
  den Ort der Reise. Nicht vor eigener Freigabe.
- **Offen:** FI-E4 – reicht der Link?

### FI-06 Währungsdienste

- **Stand:** umgesetzt (`core/fx.py`, EZB, keine Nutzerdaten, Kurse in der Datenbank, Höchstalter 7 Tage). Ein zweiter
  Anbieter (z. B. für Währungen ohne EZB-Kurs) folgt dem Muster EX-5, erst bei Bedarf.

### FI-07 Meilen und Loyalitätsprogramme

- **Ansatz:** zuerst ohne Anbindung: Programm und Mitgliedsnummer je Person im Profil (verschlüsselt, nur die Person
  sieht sie), Vorschlag zur Buchung „Meilen eintragen?“. Anbindung an Programme nur, wenn sie offene Schnittstellen
  bieten; Kontostand-Abfragen mit Zugangsdaten der Person sind nicht geplant (Credential-Speicher bei Dritten).
- **Offen:** FI-E5 – überhaupt gewünscht?

### FI-08 Gemeinsame Reiseplanung

- **Stand:** vorhanden: Mitreisende mit Rollen (ansehen/bearbeiten), Einladungen, „Nur ich“-Buchungen, Ideen teilen,
  Kosten teilen und ausgleichen, Erinnerungen an alle (R1).
- **Ausbau ohne Integration:** Abstimmung über Ideen, Zuständigkeiten je Aufgabe. Keine Echtzeit-Synchronisierung
  (WebSockets) ohne eigene Freigabe; heute laden Ansichten nach Aktionen neu.

### FI-09 Reisebegleiter (unterwegs)

- **Ansatz:** Ausbau der vorhandenen Reise-Startseite und „Heute“: nächster Abschnitt, Check-in, Bordkarte,
  Unterkunft, offline verfügbar. KI höchstens als Fähigkeit nach `TRAVEL_AI_INTEGRATION.md` § 3, nie Voraussetzung.

### FI-10 Offline-Dokumentenverwaltung

- **Stand:** offline je Gerät und Reise; Ausweis und Visum nur nach „Trotzdem offline speichern“; Bordkarten-Codes bis
  1 Tag nach dem Flug; alles weg beim Abmelden ([`TRAVEL_PRIVACY_CONCEPT.md`](TRAVEL_PRIVACY_CONCEPT.md) § 7).
- **Ausbau:** Übersicht „Auf diesem Gerät gespeichert“ mit Löschen je Dokument. Keine Verschlüsselung im Browser
  (Schlüssel läge auf demselben Gerät).

### FI-11 Reisejournal

- **Ansatz:** eigene Funktion in `reisen`: Einträge je Tag (Text, Fotos über den vorhandenen Upload), Standard privat,
  teilbar mit Mitreisenden. Keine Außenanbindung; Fotos ohne EXIF-Standort speichern. Zusammenfassung per KI nur als
  spätere Fähigkeit.

### FI-12 Lokale KI-Dokumentenerkennung

- **Ansatz:** ausschließlich über den Personal AI Core (`ocr`, `extract_document`), der lokal auf eigener Hardware
  läuft. Lumiknot bindet kein Modell und keine OCR-Engine ein (`AGENTS.md` § 2.5). Details:
  [`TRAVEL_AI_INTEGRATION.md`](TRAVEL_AI_INTEGRATION.md) § 3–4.

### FI-13 Persönlicher KI-Reiseassistent

- **Ansatz:** kein eigener Assistent mit freiem Datenzugriff, sondern einzelne Fähigkeiten, angestoßen an der
  passenden Stelle (Packliste, Tagesplan, Zusammenfassung). Siehe [`TRAVEL_AI_INTEGRATION.md`](TRAVEL_AI_INTEGRATION.md)
  § 3 und [`../AI_INTEGRATION.md`](../AI_INTEGRATION.md) § 4.4.

## 3. Offene Entscheidungen

| Nr. | Frage | Empfehlung |
|---|---|---|
| FI-E1 | Buchungsimport: Upload einer Bestätigung oder Postfach-Abruf zuerst? | Upload zuerst, nach der ersten freigegebenen KI-Fähigkeit |
| FI-E2 | Live-Flugstatus trotz Ausschluss in `REISEN_V2_SCOPE.md`? | vorerst nein; frühestens nach Beta mit Nutzerbedarf |
| FI-E3 | Ortssuche (Photon) in Reisen einschalten? | ja, mit derselben Einwilligung wie in Terminen |
| FI-E4 | Karten: Link oder eingebettete Karte? | Link |
| FI-E5 | Meilen und Loyalitätsprogramme aufnehmen? | erst nach Rückmeldung aus der Beta |
| FI-E6 | Reisejournal als neue Funktion? | ja, ohne Integration, eigene Freigabe |
