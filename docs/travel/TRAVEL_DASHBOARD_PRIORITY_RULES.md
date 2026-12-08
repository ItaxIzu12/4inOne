# Reisen – Prioritätsregeln der Übersicht

Stand 08.12.2026. Feste Regeln, nach denen der Travel Hub (`TRAVEL_DASHBOARD.md`) Reise und Reihenfolge wählt. Code:
`features/travel/shared/overview-logic.ts` (`focusCandidates`, `focusTrip`, `focusChoices`, `homeMode`,
`homeSections`, `draftRows`, `completedTrips`, `actualCosts`). Lebenszyklus: `TRAVEL_LIFECYCLE_SYSTEM.md`.

Grundsatz: Es gibt **keine Gewichtung und keine Empfehlung**. Gleiche Daten ergeben immer dieselbe Seite. „Heute“ ist
der Kalendertag des Geräts.

## 1. Fokus-Reise

1. In Frage kommen nur **offene** Reisen (Lebenszyklus „geplant“ oder „unterwegs“). Abgesagte, abgeschlossene und
   archivierte Reisen nie.
2. Reihenfolge der Kandidaten:
   - erst **laufende** Reisen, früheste Rückkehr zuerst;
   - dann **kommende**, früheste Abreise zuerst;
   - bei Gleichstand die kleinere ID.
3. Ohne Auswahl ist der erste Kandidat die Fokus-Reise.
4. Mit Auswahl (`?fokus=<id>`) gilt die gewählte, **solange sie Kandidat ist**. Sonst gilt 3.
5. Auswahl anbieten nur bei mindestens 2 Kandidaten, höchstens die ersten 4. Weitere stehen unter Meine Reisen und
   „Offen bei weiteren Reisen“.

## 2. Zustand der Übersicht

| Bedingung (in dieser Reihenfolge) | Zustand |
|---|---|
| Fokus-Reise läuft heute | **unterwegs** |
| Fokus-Reise beginnt in ≤ 14 Tagen (`SOON_TRIP_DAYS`) | **bald** |
| Fokus-Reise beginnt später | **später** |
| keine Fokus-Reise, aber Entwürfe ohne Termin | **Entwurf** |
| keine Fokus-Reise, keine Entwürfe, aber abgeschlossene Reisen | **abgeschlossen** |
| sonst | **keine Reise** |

Wer schon plant (Entwurf), sieht zuerst die Planung. Der Rückblick steht dann darunter.

## 3. Reihenfolge der Bausteine

Unter der Bordkarte bzw. dem Leerzustand, von oben nach unten. Leere Bausteine fallen weg. Der Schnellzugriff steht
immer am Ende.

| Zustand | Reihenfolge |
|---|---|
| unterwegs | Hinweise · **Heute unterwegs** (heutiger Ablauf, Unterkunft heute Nacht, Original-Bordkarten) · Jetzt und als Nächstes · Flüge · Budget & Sparen vor Vorbereitung · weitere Reisen · Ideen |
| bald | Hinweise · Vorbereitung und Budget · Flüge · Buchungen · weitere Reisen · Ideen |
| später | Hinweise · Vorbereitung und Budget · Flüge · Buchungen · Ideen · weitere Reisen |
| Entwurf | Hinweise · **Entwürfe planen** · Ideen · **Rückblick** · weitere Listen |
| abgeschlossen | Hinweise · **Rückblick** · Ideen · weitere Listen |
| keine Reise | Hinweise · Ideen · weitere Listen |

Warum so:

- **Unterwegs** zählt, was heute passiert. Geld kommt vor Vorbereitung, weil unterwegs bezahlt wird und kaum noch
  gepackt.
- **Bald** gehen Fristen (Check-in, Storno, fällige Aufgaben) und Vorbereitung vor.
- **Später** ist Zeit für Ideen.
- **Entwurf:** Offene Entscheidungen vor allem anderen.
- **Abgeschlossen:** Was war, was hat es gekostet.

## 4. Hinweise („Braucht deine Aufmerksamkeit“)

Unverändert aus `TRAVEL_OVERVIEW.md` § 4:

- Dokumente;
- kostenlos stornieren bis ≤ 14 Tage;
- Online-Check-in öffnet in ≤ 2 Tagen oder ist offen (**Check-in-Fristen**);
- Vorbereitungsaufgaben überfällig, heute oder in ≤ 3 Tagen fällig.

Höchstens 5, nach Stichtag, Rot vor Gelb, Titel. Sie gelten für alle offenen Reisen, nicht nur für die Fokus-Reise:
eine Frist der zweiten Reise darf nicht verloren gehen.

## 5. Inhalte je Baustein

- **Heute unterwegs:**
  - Einträge des heutigen Tages aus `itinerary()` (Programm und Buchungen, Ortszeit), sonst „Für heute steht nichts im
    Ablauf.“;
  - „Heute Nacht“ = nicht stornierte Unterkunftsbuchung mit Check-in ≤ heute < Check-out, sonst die Kurzangabe
    `accommodation`;
  - Bordkarten nur, wenn die Reise mit dem Flugzeug geht oder einen nicht stornierten Flug hat.
- **Jetzt und als Nächstes / Anstehende Buchungen:**
  - nicht storniert, ohne Flüge, noch nicht vorbei, höchstens 3;
  - eine laufende Unterkunft ist „jetzt“.
- **Entwürfe planen:**
  - höchstens 3, zuletzt bearbeitete zuerst;
  - „Noch zu entscheiden“ in fester Reihenfolge Zeitraum → Ziel → Budget, nur was fehlt (Budget fehlt bei leer
    oder 0);
  - „n Ideen gesammelt“ nur ab 1.
- **Rückblick:**
  - die zuletzt beendete Reise (nach Enddatum, abgesagte nie);
  - Kosten = `budget_spent` (Ausgaben minus Erstattungen, Reisewährung), mit Plan nur bei Budget > 0, „über dem
    Budget“ nur dann;
  - Erinnerung = eigene private Notiz;
  - „Davor“ bis zu 2 weitere.

## 6. Fehler und fehlende Daten

- Fehlt eine Zusatzangabe, gilt sie als leer, damit der Baustein wegfällt oder seinen ruhigen Leertext zeigt. Ein
  Hinweis nennt, was fehlt. Der Zustand wird **nicht** aus fehlenden Daten abgeleitet: Ohne Entwürfe-Antwort gilt
  „keine Entwürfe“, und das sagt der Hinweis dazu.
- Fehlende Felder einer Reise (kein Budget, kein Ziel, keine Unterkunft) erzeugen keine Platzhalterzahlen, nur
  Worte („Noch kein Budget.“, „Ziel offen“).

## 7. Tests

`shared/overview-logic.spec.ts` (Regeln 1–5), `home/travel-home.spec.ts` (Zustände, Fehler, Anfragen),
`e2e/reisen-dashboard.spec.ts` (Auswahl, Adresse, Rückfall).
