# Lumiknot Travel — Navigationskarte

Stand 04.12.2026 · verbindlich. Wo jede Reisen-Funktion in der Navigation liegt. Adressen und Verhalten:
`TRAVEL_ROUTING.md`. Kopf, Untermenü, Pfad, Dialoge: `TRAVEL_APP_SHELL.md`. Grundlage: Produktspezifikation
`docs/reisen/REISEN_PRODUCT_SPECIFICATION.md` § 3.

---

## 1. Fünf globale Unterseiten – und nicht mehr

```
Lumiknot (globale Navigation: Start · Finanzen · Haushalt · Organisation · Reisen · Personen & Gruppen)
└── Reisen
    ├── Übersicht                  /reisen
    ├── Meine Reisen               /reisen/meine-reisen
    │   └── [eine Reise]           /reisen/meine-reisen?trip=<id>&tab=<reiter>   (auch /reisen?trip=<id>)
    │       ├── Übersicht          (ohne tab)
    │       ├── Ablauf             tab=ablauf          ← Aktivitäten, Programm, Transport im Ablauf
    │       ├── Buchungen          tab=buchungen       ← Unterkünfte, Flüge, Bahn, Mietwagen, Aktivitäten
    │       ├── Vorbereitung       tab=planung | packliste
    │       ├── Budget             tab=budget          ← Reisebudget, Ausgaben, Ausgleich
    │       └── Dokumente          tab=dokumente
    ├── Entdecken                  /reisen/entdecken
    ├── Flüge & Bordkarten         /reisen/fluege
    └── Dokumente & Checklisten    /reisen/dokumente
```

Die Liste steht genau einmal im Code: `TRAVEL_SUBPAGES` in `features/travel/shared/travel-subnav.ts`. Seitenleiste
(Desktop) und Reiterleiste (Tablet/Handy) lesen beide daraus; ein Unit-Test sichert die fünf Einträge und ihre
Reihenfolge (`travel-subnav.spec.ts`).
Seit 18.12.2026 erscheint die Liste in der schmalen Seitenleiste (Laptop, bis 1599 px) als Untermenü beim Darüberfahren,
dazu steht die Reiterleiste unter dem Titel wie am Tablet; eingerückt unter „Reisen“ steht sie nur bei breiter Leiste
(dann ohne Reiterleiste). In einer Reise gibt es keine Reiterleiste, der Pfad zeigt „Reisen › Meine Reisen“. Ist man in Reisen, hat das Symbol
kein Untermenü (19.12.2026) – die Unterseiten stehen auf der Seite.

**Nicht global:** Unterkünfte, Aktivitäten, Transport, Notizen und Reisebudget gehören zu einer einzelnen Reise und
stehen dort als Reiter bzw. Abschnitt (Notizen: Übersicht der Reise). Es gibt keine Menüpunkte und keine Adressen wie
`/reisen/unterkuenfte` – solche Adressen zeigen „Seite nicht gefunden“ (E2E `reisen-navigation.spec.ts`).

## 2. Aktive Markierung

| Adresse | Aktiv in der globalen Navigation | Aktiv im Untermenü |
|---|---|---|
| `/reisen` | Reisen | Übersicht |
| `/reisen?trip=5…` (aus der Übersicht geöffnet) | Reisen | **Meine Reisen** |
| `/reisen/meine-reisen` und `…?trip=5…` | Reisen | Meine Reisen |
| `/reisen/entdecken`, `/fluege`, `/dokumente` (auch mit `?idee=`, `#archiv`) | Reisen | die jeweilige Seite |
| `/demo/reisen/…` | wie oben | wie oben |

Regel: Eine geöffnete Reise gehört immer zu „Meine Reisen“, egal von wo sie geöffnet wurde (`travelSectionFor()`).
Genau ein Eintrag trägt `aria-current="page"`.

## 3. Wege in eine Reise

| Von | Ziel |
|---|---|
| Übersicht (Bordkarte, „Braucht deine Aufmerksamkeit“, Flüge) | `/reisen?trip=<id>[&tab=…]` |
| Meine Reisen (Bordkarte, Karten, Zeilen) | `/reisen/meine-reisen?trip=<id>` |
| Startseite, Kalender, Suche, Verbindungen | `/reisen?trip=<id>[&tab=…]` |
| Push-Mitteilung (Check-in, Abflug, Reisebeginn) | `/reisen/meine-reisen?trip=<id>[&tab=…]` (Backend `reisen/push_reminders.py`) |
| Flüge & Bordkarten, Dokumente & Checklisten | Reise-Name auf der Karte bzw. Zeile |

## 4. Wege zurück

| Wo | Weg |
|---|---|
| In einer Reise (Desktop/Tablet) | Pfad **Reisen › Meine Reisen › [Reise]** (Links), Untermenü in der Seitenleiste |
| In einer Reise (Handy) | **‹ Meine Reisen** über dem Titel, globale Leiste unten |
| Überall | Browser-Zurück: verlässt die Reise bzw. Seite (Reiterwechsel füllen den Verlauf nicht) |
| Offener Dialog mit Eingaben | Abbrechen, Kreuz, Escape, Zurück-Taste fragen „Änderungen verwerfen?“ |

## 5. Was sich am 04.12.2026 geändert hat

- Geöffnete Reise markiert „Meine Reisen“ (vorher war bei `/reisen?trip=` kein Eintrag aktiv).
- Pfad statt einzelnem Zurück-Knopf in der Reise.
- Einheitlicher Kopf aller fünf Unterseiten (Symbol, Titel, Untertitel, Schnellaktion) und Schnellaktion am Handy
  unten auch in Entdecken und Dokumente & Checklisten.
- Untermenü-Ziele 44 px, aktive Seite wird am Handy in die wischbare Leiste geholt.

Unverändert: alle Adressen, Weiterleitungen und Links; die globale Navigation der anderen Bereiche.
