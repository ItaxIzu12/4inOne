# Lumiknot Home – Navigationsstruktur (Phase 03)

> Stand 11.12.2026. Code: `features/household/household.ts` / `household.html`. Entscheidungen des Nutzers vom
> 11.12.2026: „Geräte → Inventar, Verträge → Übersicht“ und „Vorräte sichtbar, als ‚in Vorbereitung‘ markiert“.

## 1. Ebenen

| Ebene | Baustein | Inhalt |
|---|---|---|
| 1 | globale Seitenleiste (Desktop) / untere Navigation (Mobil) | „Haushalt“ – unverändert, kein neuer Eintrag |
| 2 | `app-area-tabs` unter dem Seitenkopf | genau fünf Unterseiten (§ 2) |
| 3 | Ansichten innerhalb einer Unterseite | Aufgaben: Alle / Routinen …; Übersicht › Verträge |
| — | eigene Route `haushalt/einrichten` | Räume & Einstellungen (Zahnrad im Seitenkopf, Phase 02) |

Keine weitere Navigationsebene, keine doppelten Überschriften: Der Seitenkopf heißt „Haushalt“; die Unterseite ist am
gewählten Reiter erkennbar und wird nicht als zweite Überschrift wiederholt.

## 2. Unterseiten

| Reiter (kurz am Handy) | `?tab=` | Inhalt | Hauptaktion im Kopf |
|---|---|---|---|
| Übersicht | (keiner) | Heute fällig, Räume, Demnächst, Einkauf, **Verträge** (nur Erwachsene) | keine |
| Übersicht › Verträge | `?bereich=vertraege` | Vertragsliste und -details, Link „← Übersicht“ | Vertrag hinzufügen |
| Aufgaben & Routinen (Aufgaben) | `aufgaben` (`&ansicht=wiederkehrend` …) | Aufgaben, Routinen als Ansicht | Aufgabe hinzufügen |
| Einkaufslisten (Einkauf) | `einkaufen` | Listen, Einkaufsmodus | Liste erstellen |
| Vorräte | `vorraete` | „In Vorbereitung“ – keine Aktion, kein Beispielinhalt | keine |
| Inventar | `inventar` | Geräte (ohne Umschalter Geräte \| Verträge) | Gerät hinzufügen |

**Warum Reiter statt Unterpunkten in der Seitenleiste (Figma 7-2):** Alle vier Bereiche nutzen seit 09.12.2026 das
globale Muster `app-area-tabs` (`docs/DESIGN_SYSTEM.md`). Unterpunkte nur für Haushalt würden die globale Seitenleiste
und die mobile Navigation aufbrechen. Die Reihenfolge und Namen aus dem Entwurf sind übernommen.
**Nachtrag 18.12.2026:** Die Reiter bleiben. Zusätzlich zeigt die Seitenleiste am Rechner für **alle vier** Bereiche
gleich ein Untermenü beim Darüberfahren oder mit der Tastatur (`layout/app-shell-nav.scss`); Quelle ist dieselbe Liste
(`features/household/shared/household-subpages.ts`), nichts bricht aus dem globalen Muster aus.

**Warum Verträge unter Übersicht:** Verträge waren in V1 Teil von „Zuhause“; Inventar ist für Dinge, Verträge sind
keine. Ein eigener sechster Reiter war nicht beauftragt. Die Karte „Verträge“ in der Übersicht führt hinein; für
Kind-Konten ist sie verborgen (Kosten, Backend liefert 403).

## 3. Vorräte

Die Unterseite ist sichtbar, damit die Struktur von Anfang an stimmt, sagt aber klar „In Vorbereitung“ und bietet
keine Aktion, keine Zahlen und keine Beispiele. Einziger Verweis: Lagerorte und Einheiten unter Räume & Einstellungen
anlegen (bereits funktionsfähig, Phase 02).

## 4. Tiefe Links und Weiterleitungen

Alle alten Links funktionieren weiter; die Adresse wird beim Öffnen auf die neue Form umgeschrieben (`replaceUrl`).

| Alt | Neu |
|---|---|
| `?tab=heute`, `?tab=uebersicht` | Übersicht |
| `?tab=zuhause`, `?tab=zuhause&bereich=geraete` | `?tab=inventar` |
| `?tab=zuhause&bereich=vertraege` (`&vertrag=…`) | `?bereich=vertraege` (`&vertrag=…`) |
| `?tab=ordner` | `?bereich=vertraege` |
| `?tab=einkauf` | `?tab=einkaufen` |
| `?tab=routinen` | `?tab=aufgaben&ansicht=wiederkehrend` |
| `?entry=<id>` | öffnet den Eintrag; ein Vertrag in Inventar (oder umgekehrt) wechselt die Unterseite |

Eigene Links zeigen direkt auf die neue Form: Startseite (Fristen, „Für dich“), globale Suche, Verbindungen
(Frontend `connections-section.ts`, Backend `connections/search.py`), Finanzen › Verträge.

## 5. Tastatur und Fokus

`app-area-tabs` (global): Pfeil links/rechts wechselt den Reiter und setzt den Fokus, Pos1/Ende springen an den
Anfang/das Ende; Reiter sind `role="tab"` mit `aria-selected`, die Fläche `role="tabpanel"` mit `aria-labelledby`.
Der Link „← Übersicht“ ist ein Knopf mit 44 px Höhe und sichtbarem Fokusring.
