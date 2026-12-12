# Reisen – Übersicht als Travel Hub

Stand 08.12.2026. Unterbereich „Übersicht“ (`/reisen`, `features/travel/home/travel-home.*`). Erweitert
`TRAVEL_OVERVIEW.md` (05.12.2026); dort stehen die Bausteine, die unverändert bleiben (Hinweise, anstehende Buchungen,
Vorbereitung). Die Reihenfolge-Regeln stehen vollständig in `TRAVEL_DASHBOARD_PRIORITY_RULES.md`.

## 1. Ziel

Ein persönlicher Hub: Welche Reise ist dran, was ist heute oder als Nächstes zu tun, was wartet noch auf eine
Entscheidung? Nur aus tatsächlichen Daten der Reisen-Module. Nichts wird geschätzt, empfohlen oder von außen geholt.
Die Übersicht **ändert nichts**: Jede Zeile führt an die Stelle, an der man es erledigt.

## 2. Inhalte und Herkunft

| Inhalt | Baustein | Daten |
|---|---|---|
| Nächste Reise | Bordkarte (`app-trip-pass`), optional mit eigenem Titelbild | Reiseliste der Seite (`trips/`, schon geladen) |
| Reise-Countdown | „Tage bis zur Abreise“ in der Bordkarte | Reise |
| Bevorstehende Flüge | „Nächste Flüge“ | `flights/` |
| Anstehende Buchungen | „Anstehende Buchungen“ / unterwegs „Jetzt und als Nächstes“ | `bookings/?trip=` der Fokus-Reise |
| Vorbereitungsfortschritt | „Vorbereitung“ | Zähler im Reiseobjekt + Buchungen |
| Offene Checklisten | „Braucht deine Aufmerksamkeit“, „Offen bei weiteren Reisen“ | Reiseobjekt (`tasks_open`, `tasks_next_due`, Packliste) |
| Gespeicherte Reiseideen | „Gemerkte Ideen“ | `ideas/` |
| Reisebudget | „Budget & Sparen“ | Reiseobjekt (`budget_amount`, `budget_spent` nach Erstattungen) |
| Sparfortschritt | „Budget & Sparen“ | `connections/reisen/<id>/sparziel/` |
| Relevante Erinnerungen | „Braucht deine Aufmerksamkeit“ (Dokumente, Stornofristen, Check-in, fällige Aufgaben) | Dokumente, Buchungen, Flüge |
| Schnellaktionen | „Schnellzugriff“ und die Aktionen im Leerzustand | – |
| **neu** Auswahl bei mehreren Reisen | Chips über der Bordkarte | Reiseliste |
| **neu** Unterwegs: Bordkarten, heute, Unterkunft | „Heute unterwegs“ + `app-boarding-passes` | `events/?trip=` (nur unterwegs), Buchungen, `boarding-passes/` |
| **neu** Entwürfe: Planung, offene Entscheidungen, Budget | „Entwürfe planen“ | `drafts/` |
| **neu** Abgeschlossen: Historie, Kosten, Erinnerungen | „Rückblick“ | Reiseliste, `trips/<id>/my-note/` |
| **neu** Fehlerzustand | Hinweis „Nicht alles ließ sich laden (…)“ | – |

## 3. Zustände

Der Zustand ergibt sich aus der Fokus-Reise bzw. aus dem, was es ohne sie gibt (Regeln § 2 in
`TRAVEL_DASHBOARD_PRIORITY_RULES.md`):

- **Unterwegs:** zuerst „Heute unterwegs“:
  - der heutige Ablauf (Programmpunkte und Buchungen des Tages, wie im Reise-Detail, `itinerary()`);
  - „Heute Nacht“: Unterkunftsbuchung, die heute einschließt, sonst die Kurzangabe der Reise;
  - daneben die **Original-Bordkarten** (vorhandene Komponente, öffnet das Original), nur bei Flugreisen bzw. Reisen
    mit Flug.
  Danach „Jetzt und als Nächstes“ (kommende Transportabschnitte und Unterkünfte ohne Flüge), dann die nächsten Flüge.
- **Geplant, bald (≤ 14 Tage):** Countdown in der Bordkarte, Hinweise (Check-in-Fristen, Stornofristen, fällige
  Aufgaben), Vorbereitung, Flüge, Buchungen.
- **Geplant, später:** wie bald, Ideen vor den übrigen Listen.
- **Entwurf** (keine geplante Reise, aber Entwürfe ohne Termin): „Entwürfe planen“ zeigt je Entwurf das Ziel bzw.
  „Ziel offen“, das Budget, gesammelte Ideen und „Noch zu entscheiden: Zeitraum, Ziel, Budget“ (nur, was fehlt;
  der Zeitraum ist bei einem Entwurf immer offen). Antippen führt zu den Entwürfen unter Meine Reisen.
- **Abgeschlossen** (keine geplante Reise, keine Entwürfe, aber beendete Reisen): „Rückblick“ mit der zuletzt beendeten
  Reise:
  - „Tatsächlich ausgegeben“ in Reisewährung (Ausgaben minus Erstattungen), mit Plan und „… über dem Budget“;
  - „Meine Erinnerungen“: die eigene, private Notiz („Meine Notiz“), sonst „Notiz schreiben“;
  - darunter „Davor“: bis zu zwei ältere Reisen mit ihren Kosten.
  Der Rückblick erscheint auch im Zustand Entwurf, nach den Entwürfen.
- **Keine Reise:** „Gerade ist keine Reise geplant“ mit **Reise erstellen** und **Idee merken**, darunter Ideen und
  offene Listen, falls vorhanden.

## 4. Mehrere Reisen

- Gibt es mehr als eine laufende oder kommende Reise, steht über der Bordkarte eine **Auswahl** (bis zu 4 Chips:
  Titel und „unterwegs“ / „heute“ / „morgen“ / „in 12 Tagen“). Darunter steht die Regel in Worten: „Ohne Auswahl steht
  die laufende Reise vorn, sonst die nächste.“
- Die Wahl steht in der Adresse (`/reisen?fokus=2`): Zurück, Neuladen und Teilen zeigen dieselbe Reise. Wer die
  Reise der Regel wählt, entfernt den Parameter.
- Eine gewählte Reise, die nicht mehr in Frage kommt (abgeschlossen, abgesagt, unbekannt), fällt still auf die Regel
  zurück.
- Ist die gewählte nicht die Reise der Regel, heißt die Bordkarte „Ausgewählt“ statt „Als Nächstes“.
- Alle Bausteine der Fokus-Reise (Buchungen, Vorbereitung, Budget, Sparen, heute) folgen der Wahl. Die übrigen
  Reisen stehen unter „Offen bei weiteren Reisen“.

## 5. Laden und Performance

| Wann | Anfragen |
|---|---|
| Seite öffnen | Reisen (von der Elternseite, einmal) · parallel `flights/`, `documents/`, `ideas/`, `drafts/` |
| Fokus-Reise (je Wechsel) | parallel `bookings/?trip=`, `connections/reisen/<id>/sparziel/`; **nur unterwegs** dazu `events/?trip=`; Bordkarten nur bei Flugreisen (Komponente) |
| Rückblick sichtbar | `trips/<id>/my-note/` für die **eine** zuletzt beendete Reise |

- Keine Anfrage je Reise in der Liste. Zähler, Fälligkeiten und Budget kommen per Subquery mit der Reiseliste
  (`annotate_trip_counts`, Test „keine Abfrage je Reise“ in `reisen/test_overview.py`). Für den Hub ist kein neuer
  Endpunkt und keine Migration nötig.
- Alle Ableitungen sind reine Funktionen in `shared/overview-logic.ts` hinter `computed()`; sie rechnen nur bei
  geänderten Eingaben neu.
- Antworten einer inzwischen abgewählten Reise werden verworfen.

## 6. Fehlerzustände

- Jede Zusatzanfrage fällt einzeln weich aus: Der Baustein bleibt leer, der Rest der Seite bleibt nutzbar.
- Ein ruhiger Hinweis oben nennt, was fehlt: „Nicht alles ließ sich laden (Flüge, Sparziele). Der Rest ist aktuell.“
  Dazu **Erneut versuchen**: Es lädt nur die fehlende Gruppe (Basisdaten, Fokus-Reise oder Notiz).
- Schlägt die Reiseliste selbst fehl, zeigt die Elternseite ihren bekannten Fehlerzustand.

## 7. Design

Modern Travel Editorial wie in Reisen (`TRAVEL_DESIGN_SYSTEM.md`), keine Landingpage:

- Kein Hero-Bild. Fotografie nur, wenn die Reise ein **eigenes** Titelbild hat: ein flacher Streifen (21:6) über der
  Bordkarte. Nie Stock oder KI (`TRAVEL_IMAGE_GUIDELINES.md`).
- Keine zusätzlichen Kennzahlen: Der Countdown steht einmal (Bordkarte), Budget und Sparen einmal.
- Wichtige Aktionen in einem Tipp: Bordkarte → Reise, jede Zeile → Ziel-Reiter, Schnellzugriff am Ende, am Handy
  „Reise erstellen“ als schwebender Knopf.
- Details zu Klassen und Tokens: `docs/DESIGN_SYSTEM.md` › „Reisen: Travel Hub“.

## 8. Bewusst nicht

- Keine Wetter-, Preis- oder Live-Flugdaten und keine externen Dienste.
- Keine Gewichtung oder Empfehlungen. Die Reihenfolge folgt nur dem Zustand.
- Kein Bearbeiten im Hub. Notizen, Entwürfe und Bordkarten bearbeitet man an ihrer Stelle; die Bordkarten-Komponente
  bringt ihren eigenen Import mit.
- Entwürfe haben keinen eigenen Deep-Link. „Entwürfe planen“ führt zu Meine Reisen.

## 9. Tests

- Logik `shared/overview-logic.spec.ts` › „Travel Hub“: mehrere laufende Reisen, Wahl und Rückfall, Chips,
  Zustände ohne Fokus, Entwurfszeilen, Rückblick und Kosten.
- Komponente `home/travel-home.spec.ts` (8):
  - leer, Entwurf, abgeschlossen, geplant, unterwegs;
  - mehrere Reisen mit Adresse;
  - API-Fehler mit „Erneut versuchen“ (lädt nur das Fehlende);
  - fehlende Daten;
  - Anzahl der Anfragen (Buchungen/Sparziele je einmal, Ablauf nur unterwegs, Notiz nur einmal).
- `e2e/reisen-dashboard.spec.ts` (390/1440 px, axe hell/dunkel): Auswahl, Adresse, Neuladen, Rückfall bei unbekannter
  Reise, kein waagerechtes Scrollen.
