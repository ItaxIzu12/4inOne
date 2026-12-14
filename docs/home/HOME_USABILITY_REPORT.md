# Lumiknot Home – Usability-Bericht (Home Phase 10)

Stand 14.12.2026. Blick auf vollständige Abläufe, besonders für Menschen mit wenig Technikerfahrung und ältere
Nutzerinnen und Nutzer. Layout: [HOME_RESPONSIVE_AUDIT.md](HOME_RESPONSIVE_AUDIT.md), Barrierefreiheit:
[HOME_ACCESSIBILITY_AUDIT.md](HOME_ACCESSIBILITY_AUDIT.md).

> Es gab **keine Tests mit echten Nutzerinnen und Nutzern**. Die Bewertung beruht auf durchgespielten Abläufen im
> Demo-Haushalt (Handy 390 px und 320 px, Rechner 1280 px) und den automatischen Ablauf-Tests.

## 1. Abläufe

| Ablauf | Schritte am Handy | Geprüft durch | Ergebnis |
| --- | --- | --- | --- |
| Aufgabe anlegen und erledigen | Hauptknopf unten „Aufgabe hinzufügen“ → Titel → Speichern; Kreis antippen, „Rückgängig“ in der Meldung | `haushalt-aufgaben`, `haushalt-routinen-phase04`, Audit (Formular in 8 Breiten und 3 Querformaten) | ✅; bei 320 px war der Titel in „Heute“ unlesbar → behoben (U2) |
| Routine verschieben | vorher: Menü → „Bearbeiten“ → Datumsfeld suchen → Speichern | Hand, neuer Test „a routine can be moved from its row menu on the phone“ | **verbessert (U1)**: „Auf morgen verschieben“ und „Eine Woche später“ direkt im Zeilenmenü |
| Einkaufsliste nutzen und abschließen | Artikel eintippen → Hinzufügen; Kreis antippen; Einkaufsmodus; „Abschließen“ → Laden/Betrag → Abschluss | `haushalt-einkauf-phase05`, Audit (Liste, Modus, Abschluss) | ✅; Knöpfe am Handy auf 44 px (U3), Einheiten im Modus lesbar (U4), Mengenfeld ohne Zoom (U5) |
| Vorrat erfassen und verbrauchen | Hauptknopf „Vorrat hinzufügen“; „Verbrauchen“ an der Zeile oder in der Übersicht → Menge → Bestätigen | `haushalt-vorraete-phase06`, `haushalt-dashboard-phase09`, Audit | ✅ |
| Gegenstand anlegen | Hauptknopf „Gegenstand hinzufügen“ → Art, Name, Raum → Speichern | `haushalt-inventar-phase07`, Audit | ✅ |
| Rechnung hochladen | Gegenstand → Reiter „Dokumente“ → Art wählen → „Dokument hinzufügen“ | `haushalt-inventar-phase07`, Hand (390 px) | ✅; gewählter Reiter lag abgeschnitten am Rand → behoben (U6) |
| Wartungstermin verwalten | Gegenstand → „Wartung“ → Plan anlegen / „Erledigt“ | `haushalt-inventar-phase07`, Audit (Wartung in 8 Breiten) | ✅ |
| Finanztransaktion verknüpfen | Einkauf abschließen → Block „In Finanzen“; Gegenstand → „Anschaffung in Finanzen“ | `home-verbindungen-phase08`, `connections-demo` | ✅ automatisch; in dieser Phase nicht erneut von Hand durchgespielt |
| Verbindungsproblem | Einkaufsliste offline: Hinweis „Du bist offline …“, Änderungen warten und werden übertragen; andere Bereiche: Fehler je Karte bzw. am Dialog | Full-Stack `offline.spec.ts`, `einkauf-phase05.spec.ts` (Phase 05), Unit-Tests der Fehlerzustände | ✅ in Phase 05/09 geprüft; in Phase 10 **nicht erneut ausgeführt** |

## 2. Verbesserungen dieser Phase

| # | Befund | Änderung |
| --- | --- | --- |
| U1 | Eine Routine auf einen anderen Tag zu legen brauchte das ganze Bearbeiten-Formular – für Ungeübte schwer zu finden, und man konnte versehentlich den Rhythmus ändern | Zeilenmenü der Routinen: „Auf morgen verschieben“, „Eine Woche später“ (wie in der Aufgabenliste, nur dieser Termin, der Rhythmus bleibt; nicht bei pausierten Routinen); „Bearbeiten (anderer Tag, Rhythmus …)“ sagt, was dort geht |
| U2 | Übersicht bei 320 px: Aufgabentitel brach Buchstabe für Buchstabe | Fälligkeit unter den Titel |
| U3 | Einkauf/Routinen am Handy: Abhak-Kreis und „…“ zu eng beieinander, Fehlgriffe wahrscheinlich | 44-px-Spalten |
| U4 | Einkaufsmodus: „Becher“, „Stück“, „von Sophie“ überlagerten sich | eigene Spalten |
| U5 | Tippen in Suche oder Mengenfeld zoomte auf iPad/großen Handys die Seite heran | 16 px Schrift in Eingaben auf Touch-Geräten |
| U6 | Gegenstand am Handy: gewählter Reiter halb verdeckt | rückt ins Bild |
| U7 | Fokusring fehlte auf vielen Knöpfen in Übersicht und Vorräten – wer mit Tastatur arbeitet, sah nicht, wo er ist | Ring wieder sichtbar |

## 3. Bewährt und unverändert

- **Ein Hauptknopf pro Seite** unten am Handy (`app-mobile-action`), oben rechts am Rechner – immer an derselben Stelle.
- **Rückgängig statt Rückfrage** bei Erledigen, Abhaken, Verbrauchen; Rückfrage nur bei Löschen und verworfenen Eingaben.
- **Klartext statt Fachbegriffen**: „Wird knapp“, „seit gestern überfällig“, „Ob ein Lebensmittel noch gut ist, kann
  Lumiknot nicht beurteilen“.
- **Erfolg erst nach der Serverantwort**, Fehler mit Satz, was passiert ist.
- Globale untere Navigation bleibt; die Haushalt-Reiter liegen darüber.

## 4. Empfehlungen für später (nicht umgesetzt)

- Kurzer Test mit zwei bis drei echten Nutzerinnen/Nutzern (z. B. 65+) für Einkaufsmodus und Vorrat verbrauchen.
- Pfeiltasten in Reiterleisten (bereichsübergreifend, siehe Barrierefreiheits-Audit § 4).
- Filter-Chips der Routinen und Laden-Chip auf 44 px Höhe am Touch-Gerät, wenn das Gesamtbild es zulässt.
