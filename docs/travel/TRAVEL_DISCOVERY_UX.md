# Lumiknot Travel — Entdecken (Oberfläche)

Stand 05.12.2026 · verbindlich für `/reisen/entdecken` (`features/travel/discover/`). System und Regeln:
`TRAVEL_DISCOVERY_SYSTEM.md`. Gestaltung: `DESIGN.md`, `docs/DESIGN_SYSTEM.md`, `TRAVEL_DESIGN_SYSTEM.md`,
`TRAVEL_IMAGE_GUIDELINES.md`.

---

## 1. Haltung

Eine ruhige, persönliche Sammlung – wie ein Notizbuch mit Bildern, nicht wie ein Katalog. Referenzen (Dribbble
„Travel Destination Discovery“, redaktionelle Reise-Apps) dienen nur als Anregung für Bildkarten und klare
Hierarchie; übernommen wird kein Layout und kein Bild. Verboten: erfundene Preise, Sterne, „Angebote“, Rabatt-Badges,
Stock- oder KI-Fotos, Verläufe, Glas, Bento-Raster.

## 2. Aufbau der Seite

1. Kopf (`app-travel-page-header`): „Entdecken“, Untertitel, primär „+ Idee“; am Handy zusätzlich „Idee hinzufügen“
   unten (`app-mobile-action`).
2. **Werkzeugleiste** im Muster von Meine Reisen (`role="search"`, „Ideen finden“):
   - Suchfeld `app-search-field` „Ideen durchsuchen“ (Name, Ort, Notiz oder Tag).
   - Ansicht `app-segmented` Alle · Favoriten · In Reisen; Art `app-select` (Alle Arten …).
   - Herkunft (Alle · Von mir · Aus dem Haushalt) nur, wenn jemand im Haushalt teilt.
   - Kategorien als eine waagerecht scrollbare Chip-Zeile (`.dc-chip`, `aria-pressed`, nochmal tippen hebt auf),
     danach eigene Kategorien; darunter häufige Tags (`#Wandern`, kleiner und leiser).
3. **Sammlungen:** ohne Filter zuerst „Favoriten“, dann „Weitere Ideen“ (bzw. „Alle Ideen“). Mit Filter eine Liste mit
   Anzahl („3 Ideen“) und „Filter zurücksetzen“.
4. Leerzustände: keine Ideen → Einladung, sich etwas zu merken; nichts gefunden → „Keine Idee passt zu deiner
   Auswahl.“ + „Filter zurücksetzen“.

## 3. Ideenkarte

Von oben nach unten, damit die Hierarchie ruhig bleibt:

- Bildfläche `app-travel-media`: eigenes Foto oder austauschbarer Platzhalter (Symbol der Art + Ort/Name). Rechts oben
  der **Favoriten-Knopf** (44 px, Herz; gemerkt = Akzentrand und weiche Fläche, Symbol bleibt Strichzeichnung;
  `aria-pressed`, Name „Madeira als Favorit merken“ / „… aus den Favoriten nehmen“). Nicht bei geteilten Ideen.
- Zeile in Großbuchstaben: Art · Kategorie (eigene Kategorie gewinnt).
- Name (Überschrift), ggf. „Von Max“ / „Im Haushalt geteilt“, Ort, Reisezeit, Notiz (drei Zeilen).
- Link nur als Host („example.org“, öffnet in neuem Tab, Bildschirmleser hören „öffnet eine fremde Seite“).
- Tags als leise Zeile `#Wandern #Insel`.
- **Herkunft** als Links: „Im Ablauf von „Portugal““ (→ Reiter Ablauf), „Unterkunft in „Portugal“ (geplant)“
  (→ Buchungen), „Im Entwurf „Madeira““, „In Reise „…““.
- Aktionen: „In Reise übernehmen“ bzw. „Reise daraus planen“ (Reiseziel) oder „Reise öffnen“, wenn daraus schon eine
  Reise wurde; „Als Entwurf merken“ nur ohne Reise/Entwurf; Bearbeiten (44 px). Geteilte Ideen: „Zu meinen Ideen“.

Raster: am Handy zwei Spalten, darüber automatisch ab 260 px Kartenbreite.

## 4. Dialoge

- **Idee hinzufügen/bearbeiten:** Art (Chips), Name, Ort/Land, Kategorie (sieben Chips), eigene Kategorie, „Wann
  passt es?“, Link (Hinweis: nur http/https, wird nie abgerufen), Notiz, **Tags** (mit Komma trennen, höchstens 8),
  **Als Favorit merken**, eigenes Foto, Teilen im Haushalt. Fehler zu Link oder Tags erscheinen vor dem Speichern.
- **In Reise übernehmen:** Satz, was entsteht („als Programmpunkt im Ablauf“ / „als geplante Unterkunft (noch nicht
  gebucht)“), dass die Idee bleibt, der Eintrag „aus Entdecken“ zeigt und nichts gebucht wird. Reise; bei
  Programmpunkten Tag und **Uhrzeit (optional)** – ohne Uhrzeit steht der Punkt oben im Tag.
- **Dublette:** Hinweisblock im Dialog (Info-Symbol in Bernstein, Text `--text-primary`, Fläche `--surface-pressed` –
  keine Fehlerfarbe): „„Lello“ steht schon im Ablauf von „Portugal“. Willst du sie trotzdem noch einmal
  übernehmen?“. Der Hauptknopf heißt dann „Trotzdem übernehmen“; Reise wechseln hebt den Hinweis auf.

## 5. In der Reise

Programmpunkte zeigen am Ende der Meta-Zeile „aus Entdecken“, Unterkünfte im Kopf „Aus Entdecken“ (Stern, Stil wie
„Nur ich“). Mehr nicht – die Idee bleibt privat.

## 6. Barrierefreiheit und Handy

Alle Ziele ≥ 44 px (auch Tag-Chips, nur leiser); Chip-Gruppen mit `role="group"` und Namen;
Ergebnisanzahl `aria-live="polite"`; Hinweise mit `role="status"`/`role="alert"`. Geprüft mit axe (hell/dunkel) und
bei 390 px ohne Querscrollen (`e2e/reisen-entdecken.spec.ts`).
