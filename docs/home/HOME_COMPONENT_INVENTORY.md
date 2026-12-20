# Lumiknot Home – Komponenteninventar (Phase 03)

> Stand 11.12.2026. Welche globalen Bausteine Haushalt nutzt, wo Lücken waren und was bewusst bleibt. Haushalt baut
> keine eigene Komponentenbibliothek; fehlt etwas, wird der globale Baustein erweitert (`docs/DESIGN_SYSTEM.md`).

## 1. Inventar

| Typ (Auftrag) | Globaler Baustein | Im Haushalt | Stand |
|---|---|---|---|
| Seitenkopf | `app-shell` + `.page-head` | Titel „Haushalt“, Personen, Einstellungen, eine Hauptaktion | ✅ |
| Bereichsnavigation | `app-area-tabs` | fünf Unterseiten, Kurzformen am Handy | ✅ Phase 03 |
| Mobile Hauptaktion | `app-mobile-action` | wie die Kopfaktion | ✅ |
| Karten | `.card` (global) | Übersicht, Vorräte, Einstellungen | ✅ |
| Knöpfe / Icon-Knöpfe | `.btn-primary`/`.btn-secondary`/`.icon-btn`, `app-icon` | überall | ✅ |
| Formularfelder | `app-field`, `form-controls.css` | Aufgaben-, Geräte-, Vertrags-, Listenformular | ✅ |
| Auswahl / Dropdown | `app-select` (+ `app-room-select`, `app-category-select`, `app-storage-location-select` als dünne Hüllen, Phase 02) | Formulare, Filter | ✅ |
| Datum | `app-date-picker` | Fälligkeit, Laufzeiten, Garantie | ✅ |
| Checkbox / Erledigt | `app-done-toggle`, `choice-controls.css` | Aufgaben, Einkauf | ✅ |
| Listen / Zeilenmenü | Listenmuster + `app-row-menu` | Routinen, Inventar, Einkauf | ✅ |
| Filter / Segmente | `app-segmented`, `aria-pressed`-Gruppen | Aufgaben (Gruppieren), Einstellungen | ✅ |
| Suche | `app-search-field` | Aufgaben, Inventar, Verträge | ✅ Phase 03 (vorher eigene Kopien) |
| Dialog mit Formular | `app-modal-form` (Titel, Schließen, Speichern, Fehler unten) | Aufgabe, Gerät, Vertrag, Liste, Artikel | ✅ |
| Dialog ohne Formular | `app-modal` | „Wer ist dabei?“ (nur Info), „Einkauf abschließen“ (eine Aktion) | ✅ bewusst |
| Bottom Sheet | `app-modal` am Handy / Detail als Sheet (`.detail.is-open`) | Inventar- und Vertragsdetail < 761 px | ✅ |
| Bestätigung | `app-confirm-dialog` | Stammdaten löschen | ✅; Löschen von Geräten, Verträgen, Listen über die eingebaute Rückfrage von `app-modal-form` („Wirklich löschen? …“) |
| Status | `.pill`/`.tag` (global) | Fälligkeit, „Außer Betrieb“, „archiviert“ | ✅ |
| Leerzustand | `app-state-block kind="empty"` bzw. Willkommen der Übersicht | Einstellungen, Kind-Konto in Inventar/Verträgen | ✅ Phase 03 |
| Skelett / Laden | `app-state-block kind="loading"` | Übersicht, Aufgaben, Routinen, Einkauf, Inventar, Verträge | ✅ Phase 03 (vorher Text „wird geladen …“) |
| Fehler | `app-state-block kind="error"` mit „Erneut versuchen“ | dieselben sechs Ansichten | ✅ Phase 03 (vorher eigene `.load-error`-Box) |
| Speichern / Rückgängig | `app-save-feedback` | Seitenhülle, Einstellungen | ✅ |
| Unterseite in Vorbereitung | `.card` + Status „In Vorbereitung“ | Vorräte | ✅ Phase 03, ohne Aktion |

## 2. Dialogregeln

- Titel als `h2`, mit `labelledBy` verbunden; „Schließen“ oben rechts; Escape schließt (globales `app-modal`).
- Ein Speichern-Knopf unten rechts mit Verb („Speichern“, „Anlegen“); Abbrechen daneben.
- Validierung: Feldfehler am Feld (`app-field`), Serverfehler unten im Dialog in Klartext; der Fokus springt beim Öffnen
  auf das erste Feld und kehrt beim Schließen zum auslösenden Knopf zurück (globales `app-modal`).

## 3. Bewusst geblieben

- `.load-error` in `shared/household-common.scss` bleibt für den Hinweis „Dieser Vertrag existiert nicht.“ (ein Satz,
  kein Neuladen nötig).
- Kennzahlen-Kacheln in Inventar/Verträgen (V1) sind Filter, keine Dekoration; die Premium-Gestaltung folgt später.
- Die Kopfkarte der Übersicht nutzt noch die Füllfläche (Primary); Walnut (`--household-deep`) steht als Token bereit
  und ist für die Gestaltungsphase vorgesehen.
