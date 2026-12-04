# Lumiknot Travel — Bildrichtlinien

Stand 04.12.2026 · verbindlich. Welche Bilder im Reise-Inhalt erlaubt sind, wie sie gezeigt werden und was ohne Bild
erscheint. Grundlage: Bildsprache Reisen (`docs/SECTION_IDENTITY.md`, E3), Bildregeln der Marke
(`docs/BRAND_GUIDELINES.md` › Bildsprache), Dateiprüfung (`docs/travel/TRAVEL_DOCUMENT_SECURITY.md`). Herkunft jedes
fremden Bildes: `TRAVEL_IMAGE_SOURCES.md`.

---

## 1. Erlaubte Bildquellen

| Quelle | Wo | Bedingung |
|---|---|---|
| **eigene Fotos der Person** | Ideenkarte, später Titelbild der Reise und Kopf der nächsten Reise | hochgeladen über `core/files.py` (Typ am Inhalt, 10 MB, ohne EXIF/Standort, neu kodiert), privat, Anzeige über den geschützten Endpunkt |
| **typografischer Platzhalter** | überall, wo kein eigenes Foto da ist | `app-travel-media` ohne `src`: Deep Ocean, Symbol, Ort in Manrope |
| **Symbole** | Listen, Knöpfe, Platzhalter | nur `app-icon` |
| **Produktansichten** | Landing-Seite („Reisen“) | echte Demo-Screenshots aus Lumiknot, im Register geführt |
| **fremde Fotos** | – | nur mit geklärter Lizenz und Eintrag in `TRAVEL_IMAGE_SOURCES.md` **vor** dem Einbinden; Stockfotos in Alltagsansichten bleiben ausgeschlossen (Marke, Stufe C) |

**Nie:** KI-generierte Landschaften oder Personen, Stockfotos als Stimmung, Vorschaubilder fremder Webseiten (Links
werden nie abgerufen), Screenshots oder Fotos als Seitenhintergrund, Bilder ohne bekannte Herkunft, Bilder von
Ausweisen als Deko.

## 2. Darstellung

- **Fläche statt Hintergrund:** Fotos stehen in einer eigenen Fläche (`app-travel-media`), Seitenverhältnis 16:10
  (Karte) – Titelbilder später 21:9 auf Desktop, 16:10 am Handy.
- **Kein Text auf Fotos.** Titel, Ort und Aktionen stehen neben oder unter dem Bild. Damit entfällt jede
  Kontrastfrage auf dem Foto, und Verlauf-Scrims sind nicht nötig (die bräuchten eine eigene Freigabe, E3).
- `object-fit: cover`, zentriert; Radius und Rand kommen von der Karte, das Bild hat keinen eigenen Rahmen oder Schatten.
- `loading="lazy"`, `decoding="async"`; Größe begrenzt der Upload (höchstens 4096 px Kante).
- **Alternativtext:** Standard `alt=""`, weil der Kartentitel (z. B. „Madeira“) direkt daneben steht. Beschreibt das
  Foto mehr als der Titel, setzt die Komponente `alt`.
- **Dunkelmodus:** Fotos unverändert (kein Abdunkeln, keine Filter); der Platzhalter bleibt Deep Ocean.

## 3. Platzhalter

Der Platzhalter ist kein „Bild fehlt“, sondern die ruhige typografische Fläche der Marke: Deep Ocean, Symbol der Art
(Ort, Unterkunft, Aktivität …) und der Ort in großer Manrope-Schrift (`--travel-text-inverse`, 12,2:1). Keine Grafik,
kein Muster, kein Verlauf. Er ist austauschbar: Sobald die Person ein Foto hinzufügt, steht dasselbe Seitenverhältnis
mit dem Foto da – das Layout springt nicht.

## 4. Datenschutz

- Fotos sind privat; im Haushalt geteilte Ideen zeigen das Foto nur, wenn die Person es ausdrücklich mit teilt.
- Standort, Kamera und Aufnahmezeit werden beim Hochladen entfernt (der Dialog sagt das).
- Offline werden Fotos nicht gespeichert.

## 5. Prüfliste für neue Bildflächen

1. Kommt das Bild von der Person selbst oder steht es im Register?
2. Steht kein Text auf dem Bild, und gibt es einen Platzhalter ohne Bild?
3. Ist `alt` bewusst gesetzt (leer neben einem Titel, sonst beschreibend)?
4. Bleibt das Layout ohne Bild gleich groß?
5. Desktop und 390 px, hell und dunkel, axe ohne Befund?
