# Lumiknot Travel – Mobile Bedienung

Stand 18.12.2026. Beschreibt, wie Reisen auf dem Handy und unterwegs bedient wird, und was die Prüfung vom 18.12.2026
dazu ergeben hat. Messwerte und Bildschirmfotos: [`TRAVEL_RESPONSIVE_AUDIT.md`](TRAVEL_RESPONSIVE_AUDIT.md). Offline:
[`TRAVEL_PWA_READINESS.md`](TRAVEL_PWA_READINESS.md).

## 1. Aufbau nach Breite

| Breite | Navigation | Inhalt |
|---|---|---|
| ≤ 760 px | untere Leiste fest (`.mobile-nav`, Abstand `env(safe-area-inset-bottom)`); Hauptaktion als `app-mobile-action` darüber (80 px + Safe Area) | eine Spalte; Reiter und Untermenü als Wischleisten; Pfad als „← Meine Reisen“ |
| 761–1100 px | Seitenleiste nur mit Symbolen (80 px); scrollt selbst, wenn das Fenster niedrig ist (Handy quer) | eine bis zwei Spalten |
| ≥ 1101 px | volle Seitenleiste mit Reisen-Untermenü | bis 1280 px breit, mittig; Karten zweispaltig |

Handy quer (z. B. 844 × 390) fällt in die mittlere Stufe: Symbolleiste links, keine untere Leiste. Bis 18.12.2026 waren
dort die unteren Ziele der Leiste nicht erreichbar (Audit A1).

## 2. Unterwegs schnell ans Original

Das Original (Bordkarte, Ticket, Buchungsbestätigung) ist von jeder Stelle mit höchstens zwei Tipps erreichbar:

| Ort | Weg |
|---|---|
| Übersicht | Karte „Bordkarten“ mit „Zeigen“ für die laufende oder nächste Reise |
| Kopfkarte einer Reise | Bordkarten-Chips je Flug (`button.pass__chip`, Klickfläche 44 px seit A2) |
| Flüge | Knopf „Bordkarte“ an jeder Flugkarte |
| Buchungen | „Original öffnen“ direkt an der Buchung (`button.bk__doc`, Klickfläche 44 px seit A3) |
| Dokumente | Liste aller Dateien der Reise |
| Ohne Netz | `/offline` zeigt offline genommene Bordkarten, Reisen und Dokumente; Reisen verlinkt dorthin, wenn das Laden ohne Verbindung scheitert (A4) |

Bordkarten-Codes werden erst beim Öffnen erzeugt (`bwip-js` wird nur dann nachgeladen,
`shared/boarding/boarding-pass-view.ts`).

## 3. Bedienregeln für Reisen am Handy

- **Klickflächen mindestens 44 px.** Wo ein Knopf optisch kleiner sein soll (Chips 36 px in dichten Reihen), wird die
  Fläche unsichtbar per `::before` vergrößert. Muster: `position: relative` am Knopf, `::before` mit
  `position: absolute; inset: -4px 0` (mit 1 px Rahmen `-5px`), dazwischen mindestens 8 px Abstand, damit sich die
  Flächen nicht überlappen.
- **Formulare** nutzen `app-field` mit sichtbaren Beschriftungen. Beträge mit `inputmode="decimal"`, Zahlen mit
  `numeric`, Links mit `url`. Damit öffnet das Handy die passende Tastatur.
- **Dialoge** sind bis 640 px Bottom-Sheets (`shared/ui/modal`): höchstens 92 dvh hoch, Inhalt scrollt, Aktionen
  bleiben unten sichtbar, unten Abstand für die Safe Area. Eingaben verwerfen fragt nach („Änderungen verwerfen?“).
- **Ablauf** ist eine Tagesagenda mit Uhrzeit, Symbol und Titel je Eintrag, einspaltig auch bei 320 px.
- **Reiseübersichten** sind kompakt: Kopfkarte mit Countdown, Ziel, Zeitraum und Personen; darunter nur, was als
  Nächstes ansteht.
- **Wischleisten zeigen, dass es weitergeht** (seit 18.12.2026): `appScrollHint` an der Leiste; der Rand blendet über
  24 px aus, nur auf der Seite, hinter der noch etwas liegt. Neue Wischleisten bekommen die Direktive mit.
- **Keine Überbreite:** Breite Reihen (Filter, Kategorien, Reiseauswahl) wischen innerhalb ihrer Leiste, die Seite
  selbst scrollt nie waagerecht. Abgesichert durch `e2e/reisen-responsive.spec.ts`.
- **Safe Areas:** `viewport-fit=cover` in `index.html`; untere Leiste, schwebende Aktion und Bottom-Sheets rechnen
  `env(safe-area-inset-bottom)` ein.

## 4. Ohne Netz und bei langsamer Verbindung

- Ladezustände sagen, was lädt („Deine Reisen werden geladen …“) und sind `role="status"`.
- Scheitert das Laden **ohne Verbindung** (HTTP-Status 0 oder `navigator.onLine === false`), sagt Reisen das
  ausdrücklich und verweist auf die Offline-Kopien. Bei anderen Fehlern bleibt die allgemeine Meldung mit
  „Erneut versuchen“.
- Was ohne Netz geht, steht in `TRAVEL_PWA_READINESS.md`. Versprochen wird nur, was ausdrücklich offline genommen
  wurde.

## 5. Nicht geprüft und offen

- **Bildschirmtastatur:** Bottom-Sheets nutzen `dvh`. Auf iOS legt sich die Tastatur über die Seite, ohne `dvh` zu
  verkleinern. Der Browser scrollt das fokussierte Feld ins Bild, die festen Aktionen können dann aber hinter der
  Tastatur liegen. Auf einem echten Gerät prüfen. Eine mögliche Lösung (`interactive-widget=resizes-content` oder
  `visualViewport`) wäre eine Änderung an der globalen Hülle und braucht eine Freigabe.
- **Echte Geräte** (iOS Safari, Android Chrome) und Querformat mit Notch.
- ~~Globale Klickflächen unter 44 px und Wischleisten ohne Hinweis~~ erledigt 18.12.2026 (`TRAVEL_RESPONSIVE_AUDIT.md`
  § 6). Die Prüfung im iOS-Simulator scheiterte am fehlenden Xcode und bleibt offen.
