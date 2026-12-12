# Reisen – Übersicht

Stand 05.12.2026. Unterbereich 1 von 5 (`TRAVEL_ARCHITECTURE_PRINCIPLES.md` § 3), Route `/reisen`. Baut auf Reisen V2
Stufe 6 auf (`docs/REISEN_V1.md` › „Reisen V2 Stufe 6“). Reise-Detail: `TRAVEL_TRIP_DETAIL.md`. Seit 08.12.2026
als Travel Hub erweitert (Auswahl bei mehreren Reisen, Entwurf, Rückblick, unterwegs „Heute“, Fehlerhinweis):
`TRAVEL_DASHBOARD.md`, Regeln `TRAVEL_DASHBOARD_PRIORITY_RULES.md` (ersetzen § 3 unten).

## 1. Ziel

Auf einen Blick: Welche Reise ist dran, was muss ich jetzt tun, was kommt als Nächstes? Die Übersicht **ändert
nichts**. Jede Zeile führt an die Stelle, an der man es erledigt. Alle Regeln sind fest und nachvollziehbar
(`shared/overview-logic.ts`); nichts wird geschätzt oder empfohlen.

## 2. Anforderungen und Umsetzung

| Anforderung (Produktspezifikation) | Baustein | Regel |
|---|---|---|
| Nächste Reise | Bordkarte oben (`app-trip-pass`) | laufende Reise (früheste Rückkehr), sonst die nächste; nie abgesagte oder abgeschlossene (`focusTrip`) |
| Bevorstehende Flüge | „Nächste Flüge“ | die nächsten zwei Flüge aller Reisen (`flights/`) |
| Reisevorbereitungsstatus | „Vorbereitung“ | Packliste, Aufgaben, Buchungen, Ablauf der Fokus-Reise, nur Eingetragenes (`preparation`) |
| Offene Checklisten | „Braucht deine Aufmerksamkeit“, „Offen bei weiteren Reisen“ | **neu:** überfällige/bald fällige Aufgabe; offene Listen der übrigen Reisen (höchstens 3) |
| Anstehende Buchungen | **neu:** „Anstehende Buchungen“ / unterwegs „Jetzt und als Nächstes“ | Buchungen der Fokus-Reise ohne Flüge, nicht storniert, nicht vorbei, höchstens 3 (`upcomingBookings`) |
| Gespeicherte Reiseideen | „Gemerkte Ideen“ | eigene Ideen ohne Reise, neueste zuerst, höchstens 3 |
| Reisebudget und Sparfortschritt | „Budget & Sparen“ | Budget der Reise und verknüpfte Sparziele aus Finanzen, getrennt |
| Schnellaktionen | „Schnellzugriff“ | Reise erstellen (am Handy der schwebende Knopf), Flug erfassen, Dokument ablegen, Idee merken |
| Dynamische Priorisierung nach Reisestatus | **neu:** Reihenfolge der Bausteine (`homeMode`, `homeSections`) | siehe § 3 |

Dazu, **neu**: Ohne geplante Reise verlinkt die Karte „Gerade ist keine Reise geplant“ vorhandene Entwürfe ohne
Termin („2 Entwürfe ohne Termin →“ nach Meine Reisen).

## 3. Reihenfolge nach Reisestatus

| Zustand der Fokus-Reise | Reihenfolge unter der Bordkarte |
|---|---|
| **unterwegs** | Hinweise · Jetzt und als Nächstes · Flüge · Budget & Sparen vor Vorbereitung · weitere Reisen · Ideen |
| **bald** (≤ 14 Tage, `SOON_TRIP_DAYS`) | Hinweise · Vorbereitung und Budget · Flüge · Buchungen · weitere Reisen · Ideen |
| **später** | Hinweise · Vorbereitung und Budget · Flüge · Buchungen · Ideen · weitere Reisen |
| **keine Reise** | Hinweise · Ideen · weitere Reisen |

Leere Bausteine fallen weg. Hinweise stehen immer zuerst, wenn es welche gibt. Der Schnellzugriff steht immer am
Ende.

## 4. „Braucht deine Aufmerksamkeit“

Höchstens 5 Zeilen, sortiert nach Stichtag, dann Rot vor Gelb, dann Titel:

1. Dokumente: abgelaufen, vor Ende einer kommenden Reise ablaufend, in 30 Tagen oder ab der eigenen Erinnerung
   (`remind_days_before`, `TRAVEL_DOCUMENT_MANAGEMENT.md` § 4).
2. Kostenlos stornieren bis in 14 Tagen (Unterkunft und Buchungen).
3. Online-Check-in öffnet in 2 Tagen oder ist offen.
4. **Neu:** Vorbereitungsaufgaben. Die früheste offene Fälligkeit je kommender Reise ist überfällig (rot, „seit 8. März“),
   heute fällig (rot) oder in 1–3 Tagen fällig (gelb, `TASKS_SOON_DAYS`). Antippen öffnet die Vorbereitung.

Die Regel gilt auch für „Noch zu klären“ im Reise-Detail (`tripOpenPoints` nutzt dieselben Hinweise).

## 5. Anstehende Buchungen

- Nur die Fokus-Reise, ohne Flüge (die haben ihre Karte), ohne Stornierte.
- „Noch nicht vorbei“ heißt: Ende (sonst Beginn) liegt nach jetzt. Eine Unterkunft zwischen Check-in und Check-out
  ist **„jetzt“**.
- Status „Geplant“ steht als **„noch nicht gebucht“** in der Zeile, in Worten, die Farbe kommt nur hinzu.
- Zeit in Ortszeit der Buchung (`bookingWhen`).

## 6. Daten und API

- Neu im Reiseobjekt: `tasks_next_due` (Datum oder `null`), die früheste Fälligkeit offener Aufgaben. In der Liste
  per Subquery in `annotate_trip_counts` (keine zusätzliche Abfrage je Reise, Test), sonst im Serializer gezählt.
  Überfällig oder bald entscheidet das Gerät mit seinem eigenen „heute“.
- Zusätzlich geladen: `drafts/` (nur die Anzahl). Fehlt eine Zusatzangabe, bleibt der Rest nutzbar (`catchError`).
- Keine Migration, keine neuen Endpunkte.

## 7. Bewusst nicht

- Keine Gewichtung oder „intelligente“ Empfehlung: Die Reihenfolge ergibt sich nur aus dem Zustand.
- Keine Wetter-, Preis- oder Live-Daten (externe Dienste brauchen eine Freigabe).
- Verbindungen zu Haushalt/Aufgaben (Connections) erst nach den vier Bereichen.

## 8. Tests

Backend `reisen/test_overview.py` (früheste Fälligkeit, ohne Termin/erledigt, ohne Annotation, keine Abfrage je
Reise, Sichtbarkeit). Frontend `shared/overview-logic.spec.ts` (Aufgaben-Hinweise, anstehende Buchungen,
Reihenfolge). `e2e/reisen.spec.ts`: Reihenfolge „bald“ mit axe, Vorlage mit Termin → „Aufgabe überfällig“ → Vorbereitung.
