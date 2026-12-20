# Lumiknot Home – Einheiten bei Vorräten (Home Phase 06)

> Stand 12.12.2026. Gemeinsame Einheitenlogik: `backend/haushalt/units.py` (wie Einkauf, Phase 05), Vorräte:
> `pantry.to_base`/`from_base`, Frontend `pantry-rules.ts`. Überblick: [HOME_PANTRY_MANAGEMENT.md](HOME_PANTRY_MANAGEMENT.md).

## 1. Größen und Basiseinheiten

| Größe | Basiseinheit | Standardeinheiten | Eigene Einheiten (Stammdaten) |
|---|---|---|---|
| Stück (`COUNT`) | Stück | Stück | z. B. „Kiste“ = 6 Stück |
| Gewicht (`MASS`) | g | g, kg | z. B. „Sack“ = 25 000 g |
| Volumen (`VOLUME`) | ml | ml, l | z. B. „Kasten“ = 12 000 ml |

Chargen speichern die Menge **in der Basiseinheit** (Dezimal mit sechs Nachkommastellen) und zusätzlich die Einheit,
in der sie erfasst wurde. Bewegungen speichern die Änderung in der Basiseinheit und die erfasste Menge.

## 2. Umrechnen nur innerhalb einer Größe

- Erlaubt: 500 g zu einem Produkt in kg, 1 Kiste zu einem Produkt in Stück.
- Abgelehnt (`incompatible_unit`): Liter zu einem Produkt in Gramm, Stück zu einem Produkt in Gramm – Dichte oder
  Stückgewicht wären geraten. Die Auswahl im Dialog bietet nur passende Einheiten an.
- Mengen: größer 0, höchstens drei Nachkommastellen, Obergrenze wie Einkauf; Stück-Größen nur ganze Stück in der
  Basiseinheit (½ Kiste à 6 = 3 Stück geht, ½ Stück nicht).

## 3. Anzeige

Gesamtmenge und Verlauf in der **Standardeinheit des Produkts** (2,5 l), Chargen in ihrer erfassten Einheit (500 ml),
auf drei Nachkommastellen gerundet, deutsches Komma.

## 4. Einheit eines Produkts ändern

Ohne Bestand frei. Mit Chargen nur innerhalb derselben Größe (g ↔ kg); der Mindestbestand wird dann umgerechnet.
Ein Wechsel der Größe braucht ein neues Produkt.

## 5. Stammdaten

Eine eigene Einheit, ein Lagerort oder eine Kategorie, die von Produkten, Chargen oder Bewegungen verwendet wird,
lässt sich nicht löschen (409 mit Zählern „Vorratsprodukte“, „Vorratschargen“), nur archivieren.
