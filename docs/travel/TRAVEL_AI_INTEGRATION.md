# Lumiknot Travel – KI-Anbindung

Stand 18.12.2026. Wie Lumiknot Travel KI nutzen **darf**, wenn eine Fähigkeit freigegeben wird. Verbindlich ist der
globale Standard [`../AI_INTEGRATION.md`](../AI_INTEGRATION.md) (§ 0 Shared Personal AI Integration Standard, § 4.5
Fähigkeiten-Katalog) und `AGENTS.md` § 2.5. Dieses Dokument ergänzt nur das Reise-Spezifische. Heute ist **keine**
KI-Fähigkeit aktiv, und Travel braucht keine.

## 1. Regeln für Travel

1. **Nur über den zentralen AI Service Adapter** `backend/integrations/ai` (`client.request(capability, payload, user=…,
   area='reisen')`). Kein Modell, keine OCR-Engine, kein KI-SDK in `reisen` oder `connections`
   (`reisen/test_extension_boundaries.py`).
2. **Keine Pflicht:** `AI_ENABLED=False` ist Standard. Jede Reisefunktion arbeitet ohne KI gleich; die Oberfläche zeigt
   dann keinen Vorschlag und keinen ausgegrauten KI-Knopf.
3. **Fachlogik unabhängig:** Regeln und Validierung bleiben in `reisen` (Zeitzonen, Lebenszyklus, Rechte, Kosten). KI
   liefert nur Vorschläge, die dieselben Serializer und dieselbe Bestätigung durchlaufen wie eine Eingabe von Hand.
4. **Rechte und Datenauswahl vor dem Aufruf:** Der Reise-Service prüft `trips_visible_to`/`trips_editable_by` und
   „Nur ich“-Sichtbarkeit und schickt nur, was die Person sehen darf und die Fähigkeit braucht.
5. **Sensible Dokumente:** Ausweis, Visum, Bordkarten-Codes, Buchungsnummern und Zahlungsdaten gehen **nie** an eine
   externe KI. An den eigenen Personal AI Core nur, wenn die Person die Fähigkeit eingeschaltet hat und das einzelne
   Dokument ausdrücklich zum Auslesen freigibt. Verarbeitet der Core extern (seine Konfiguration), braucht es eine
   gesonderte, ausdrückliche Zustimmung je Fähigkeit (`AI_INTEGRATION.md` § 7 „Externe Anbieter“).
6. **Ausgabe ist Daten:** Vorschläge werden gegen das Schema geprüft, Fundstellen müssen wörtlich im Dokument stehen,
   IDs nur aus der Anfrage. Nie als Befehl, Link oder HTML ausführen.
7. **Mock in der Entwicklung:** Eine freigegebene Fähigkeit wird zuerst mit `AI_PROVIDER=mock` und ihrer Mock-Antwort
   aus `integrations/ai/capabilities.py` gebaut und getestet; Fake-Core (`integrations/ai/fake.py`) für Integrations-
   und E2E-Tests.

## 2. Was ohne KI schon da ist (Grundlage)

| Bedarf | Deterministische Grundlage |
|---|---|
| Bordkarte erfassen | BCBP-Barcode lesen (`reisen/boarding*.py`), kein KI-Einsatz |
| Packliste | Vorlagen und Regeln (`travel/shared/trip-suggestions.ts`, Checklisten-Vorlagen) |
| Vorschläge zur Reise | Connection Engine (`connections/suggestions.py`: Packliste, Kosten, Check-in-Aufgabe, Zuhause vorbereiten) |
| Erinnerungen | `reisen/reminders.py` (R1) aus eingetragenen Zeiten |
| Kosten | Wechselkurse EZB, Teilen und Ausgleich (`reisen/split.py`) |

## 3. Mögliche Fähigkeiten für Travel

Neue KI-Funktionen nutzen zuerst Fähigkeiten aus dem globalen Katalog. Neu benötigte werden dort (§ 4.5) als
Erweiterung des **gemeinsamen** Core beantragt, nicht in Lumiknot gebaut.

| Anwendung | Fähigkeit | Katalog | Eingabe (minimal) | Prüfung in Lumiknot | Ablauf |
|---|---|---|---|---|---|
| Buchungsbestätigung auslesen (FI-01) | `ocr` + `extract_document` (`kind: booking`) | vorhanden, vorgeschlagen | Text bzw. Seite der Bestätigung, ohne Zahlungsdaten-Seiten | Feld nur mit wörtlicher Fundstelle; Zeitzone aus Flughafen-Tabelle, nicht aus der KI; Buchungsnummer verschlüsselt | Vorschlag im Buchungsdialog, „Bitte prüfen“ |
| Reisedokument erkennen (FI-12) | `classify_image`, `extract_document` (`kind: travel_document`) | `kind` neu zu beantragen | nur Art und Ablaufdatum werden übernommen | Ablaufdatum wörtlich; Dokumentnummer wird **nicht** übernommen | Vorschlag beim Hochladen |
| Packliste ergänzen | `suggest_packing` | vorhanden, vorgeschlagen | Reiseart, Dauer, Zielklima, vorhandene Titel | nur Titel, Übernahme angehakt | Karte „Vorschläge zur Reise“ |
| Tagesplan aus Ideen (FI-13) | `suggest_day_plan` | **neu**, erst beantragen | Ideen-Titel, Orte als Text, Öffnungszeiten von Hand, Datum | nur IDs der gesendeten Ideen, Zeiten im Tag, keine neuen Orte | Vorschlag in „Ablauf“, Übernahme je Punkt |
| Reise zusammenfassen (Journal, FI-11) | `summarize_today` bzw. Variante | vorhanden, vorgeschlagen | Titel und Zeiten des Tages | reine Anzeige | Journal-Entwurf, editierbar |

Ein „persönlicher KI-Reiseassistent“ ist die Summe dieser Fähigkeiten an ihrem Ort. Ein Chat mit Lesezugriff auf alle
Reisedaten ist nicht geplant (`AI_INTEGRATION.md` § 4.4).

## 4. Ablauf, wenn eine Fähigkeit freigegeben wird

1. Steckbrief in `AI_INTEGRATION.md` § 4.5 (Status „vorgeschlagen“) und Freigabe durch den Nutzer.
2. `Capability` in `integrations/ai/capabilities.py` registrieren (Ergebnis-Serializer, Prüfung, Mock-Antwort).
3. Reise-Service: Rechte, Datenauswahl, Aufruf, Prüfung, Vorschlag; Einwilligung je Fähigkeit in den Einstellungen.
4. Tests: Mock, Fake-Core (Erfolg, Zeitlimit, ungültig, abgelehnt), Rechte (keine fremden Daten in der Anfrage), alle
   Reisetests mit `AI_ENABLED=False` unverändert grün, E2E mit und ohne Vorschlag.
5. Datenschutz: Eintrag in [`TRAVEL_PRIVACY_CONCEPT.md`](TRAVEL_PRIVACY_CONCEPT.md) § 3, Datenschutzerklärung.

## 5. Bewusst nicht

- Kein Modell, keine lokale KI, keine OCR-Engine in Lumiknot; kein Personal AI Core in diesem Repository.
- Keine KI, die bucht, storniert, eincheckt, Kosten bucht oder Rechte ändert.
- Keine Übertragung von Ausweis-, Visa- oder Bordkartendaten an externe KI-Dienste.
- Keine KI-Fähigkeit in dieser Phase; auch `suggest_day_plan` ist nur vorgeschlagen.
