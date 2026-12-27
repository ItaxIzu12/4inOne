# Lumiknot Home – Haltbarkeit und Hinweise (Home Phase 06)

> Stand 12.12.2026. Umsetzung: `pantry.expiry_state`, `stock_state` (Backend), `expiryState`, `expiryText`,
> `EXPIRY_ADVICE`, `DISCLAIMER` (`pantry-rules.ts`). Überblick: [HOME_PANTRY_MANAGEMENT.md](HOME_PANTRY_MANAGEMENT.md).

## 1. Drei Arten

| Art | Bedeutung | Nach dem Datum |
|---|---|---|
| **MHD** (Mindesthaltbarkeitsdatum) | bis dahin garantiert der Hersteller die Eigenschaften | **nicht** automatisch verdorben: „MHD überschritten – oft noch gut. Prüfe Aussehen, Geruch und Geschmack, bevor du es isst.“ |
| **Verbrauchsdatum** („zu verbrauchen bis“, leicht verderbliche Lebensmittel wie Hackfleisch) | letzter Tag zum Verzehr | „Verbrauchsdatum überschritten – nicht mehr essen, sondern entsorgen.“ Wird nie vorgeschlagen; Verbrauch nur nach Bestätigung |
| **Unbekannt** | kein Datum (Drogerie, Putzmittel, lose Ware) | keine Hinweise zur Haltbarkeit |

Das Datum selbst gilt noch als gültig (überschritten erst am Tag danach). Erlaubt sind Daten ab 2000 und höchstens
30 Jahre in der Zukunft.

## 2. Zustände je Charge und Produkt

`verbrauch_ueberschritten` · `mhd_ueberschritten` · `bald` (heute bis heute + Warnfenster) · `ok` · `keine`.
Ein Produkt zeigt den schwersten Zustand seiner offenen Chargen. Das **Warnfenster** ist eine Haushaltseinstellung
(`expiry_warning_days`, Standard 3, 0–30); sie ist über die Einstellungs-API (`haushalt/stammdaten/einstellungen/`) änderbar, ein
Regler in „Räume & Einstellungen“ ist noch nicht gebaut.

Bestand: `leer` (keine Menge), `niedrig` (Mindestbestand erreicht oder unterschritten), `ok`.

## 3. Wo Hinweise erscheinen

Nur in der App (Entscheidung 12.12.2026): Karte „Im Blick behalten“ in Vorräte, Abzeichen in der Liste, Hinweise im
Detail und im Verbrauchsdialog. Keine Push-Mitteilung, kein täglicher Job, keine E-Mail.

## 4. Keine Sicherheitsgarantie

Jede Hinweisfläche trägt: „Die Hinweise beruhen auf den eingetragenen Daten. Ob ein Lebensmittel noch gut ist, kann
Lumiknot nicht beurteilen.“ Texte sagen nie „sicher“ oder „noch gut“ als Tatsache; bei MHD heißt es „oft noch gut“
und „prüfe“, beim Verbrauchsdatum eindeutig „nicht mehr essen“.
