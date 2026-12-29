# Lumiknot Travel — App Shell

Stand 04.12.2026 · verbindlich. Wie Reisen in die globale Lumiknot-Oberfläche eingebettet ist: Seitenleiste,
Untermenü, Seitenkopf, Pfad, Schnellaktionen, Dialoge, Rücknavigation. Adressen: `TRAVEL_ROUTING.md`. Struktur:
`TRAVEL_NAVIGATION_MAP.md`. Tokens/Bausteine: `TRAVEL_DESIGN_SYSTEM.md`, `TRAVEL_COMPONENT_LIBRARY.md`.

---

## 1. Grundsatz

Reisen hat **keine eigene Shell**. Jede Reisen-Seite steht in `app-shell` (globale Seitenleiste, Kopfzeile mit
Suche, Datum, Mitteilungen und Konto, feste Leiste unten am Handy). Reisen ergänzt nur das Untermenü – in der globalen
Seitenleiste bzw. als Reiterleiste – und färbt seinen Inhalt mit Travel Editorial. Andere Bereiche sind unverändert.

## 2. Größen

| Breite | Globale Navigation | Reisen-Untermenü |
|---|---|---|
| **Rechner ≥ 1101 px** | volle Seitenleiste mit Bereichen | eingerückt unter „Reisen“ in der Seitenleiste (`app-shell` › `.subnav`) |
| **Tablet 761–1100 px** | schmale Symbolleiste | Reiterleiste unter dem Seitenkopf (`app-travel-subnav`) |
| **Handy ≤ 760 px** | feste Leiste unten (Start · Finanzen · Haushalt · Organisation · Reisen) | wischbare Reiterleiste unter dem Seitenkopf; die aktive Seite wird ins Bild geholt |

Untermenü-Einträge sind echte Links (Mittelklick, Lesezeichen, Zurück-Taste), mindestens 44 px hoch, aktive Seite mit
`aria-current="page"` und weißem Feld auf der Spur. In einer geöffneten Reise steht die Reiterleiste nicht (dort
führen der Pfad und die sechs Reiter der Reise); die Seitenleiste am Rechner bleibt.

## 3. Seitenkopf (`app-travel-page-header`)

Ein Kopf für alle fünf Unterseiten: Bereichssymbol (60 px, Handy 44 px, Soft Sky mit Reise-Blau), Titel `h1`
(`--fs-page`, Handy 24 px), Untertitel (am Handy ausgeblendet), Schnellaktion rechts, darunter das Untermenü.

| Seite | Symbol | Titel | Schnellaktion (Rechner oben, Handy unten) |
|---|---|---|---|
| Übersicht | Reise | Reisen | „+ Reise“ / „Reise erstellen“ (sobald es Reisen gibt) |
| Meine Reisen | Reise | Meine Reisen | „+ Reise“ / „Reise erstellen“ |
| Entdecken | Stern | Entdecken | „+ Idee“ / „Idee hinzufügen“ |
| Flüge & Bordkarten | Ticket | Flüge & Bordkarten | – (Flüge entstehen als Buchung; „Flug erfassen“ steht im Inhalt) |
| Dokumente & Checklisten | Ordner | Dokumente & Checklisten | „+ Dokument“ / „Dokument hinzufügen“ |

Die Schnellaktion kommt als `[headerAction]` von der Seite (deren Knopf-Stil). Am Handy blendet der Kopf sie aus;
derselbe Befehl steht als `app-mobile-action` unten über der Navigation (Daumenbereich, mit Text). Offene Dialoge
blenden ihn aus.

## 4. Kopf einer Reise und Pfad

```
Reisen › Meine Reisen › Berlin Wochenende          ← Pfad (nav „Pfad“, Links, aktuelle Reise aria-current)
[✈]  Berlin Wochenende                 [Bearbeiten]
     Fr., 12. – So., 14. Nov. · Berlin · Geplant
[Übersicht] [Ablauf] [Buchungen] [Vorbereitung] [Budget] [Dokumente]
```

- **Rechner/Tablet:** voller Pfad. „Reisen“ führt zur Übersicht, „Meine Reisen“ zur Liste.
- **Handy:** nur „‹ Meine Reisen“ (44 px), wie eine Zurück-Taste. Titel 24 px, Zeitraum bleibt sichtbar.
- „Bearbeiten“ nur mit Recht; bleibt am Handy sichtbar (kein Ersatz unten).
- Reiter: `role="tablist"`, Pfeiltasten, Adresse `?tab=`; am Handy wischbar.

## 5. Dialoge, Blätter und verworfene Eingaben

- Alle Formulare sind `app-modal-form` (global). Am Handy (≤ 640 px) erscheinen sie als **Blatt von unten**
  (Radius oben, Fußknöpfe über dem sicheren Bereich, Fokusfalle, Escape schließt). Keine eigenen Reise-Dialoge.
- **Rückfrage vor dem Verwerfen** (in Reisen immer, in den übrigen Bereichen mit `navigationV3`; `CONFIRM_DISCARD`): Sobald im Dialog etwas
  eingegeben wurde, fragen Abbrechen, Kreuz, Escape, die Zurück-Taste und Links nach – im Dialog selbst, statt der
  Fußknöpfe: „Änderungen verwerfen? Deine Eingaben in diesem Dialog gehen verloren.“ mit **Weiter bearbeiten**
  (Hauptknopf, bekommt den Fokus) und **Verwerfen**. Escape während der Frage = weiter bearbeiten. Neuladen oder
  Schließen des Tabs zeigt die Rückfrage des Browsers.
- Ohne Eingabe schließt jeder Dialog sofort. Hinweis-Zustände, in denen „Abbrechen“ zurück zum Formular führt
  („Daten prüfen“ bei Überschneidung oder Dublette), fragen nicht (`[discardGuard]="false"`).
- Als Eingabe zählen Tippen und Auswahl in Feldern (`input`/`change`); vorbelegte Werte nicht.

## 6. Keine Überbreite

Alle Reisen-Seiten und Dialoge passen ohne waagerechtes Scrollen bei 320, 360, 390, 430 px, Tablet und Rechner
(`reisen-a11y.spec.ts`, `reisen-navigation.spec.ts`). Breite Inhalte (Reiter, Untermenü, Kategorien) wischen in ihrer
eigenen Leiste; lange Reise-Namen brechen um bzw. kürzen im Pfad mit „…“.

## 7. Barrierefreiheit

Sprunglink „Zum Hauptinhalt“, eine `h1` je Seite, Navigationen mit Namen („Hauptnavigation“, „Mobile Navigation“,
„Reisen“, „Pfad“), sichtbarer Fokus, Ziele ≥ 44 px am Handy, axe ohne Befund hell und dunkel.

## 8. Bewusst nicht geändert

- Navigation, Köpfe und Dialoge der anderen Bereiche (die Rückfrage ist dort aus).
- Adressen und Weiterleitungen (`TRAVEL_ROUTING.md` § 2).
- Die schmale Symbolleiste am Tablet zeigt kein Reisen-Untermenü; dort übernimmt die Reiterleiste im Kopf.
