# Lumiknot Home – Einkaufen und Abschluss (Home Phase 05)

> Stand 12.12.2026. Listen und Datenmodell: [HOME_SHOPPING_LISTS.md](HOME_SHOPPING_LISTS.md); ohne Netz:
> [HOME_SHOPPING_OFFLINE_BEHAVIOR.md](HOME_SHOPPING_OFFLINE_BEHAVIOR.md).

## 1. Grundsatz: Abhaken ist kein Einkauf

Abhaken markiert nur „liegt im Wagen“. Es erzeugt **keinen** Vorratseintrag, **keine** Finanzbuchung und **keinen**
Historieneintrag (Test `test_einkauf_phase05.py`, „check/undo has no side effects“). Erst der ausdrückliche
**Abschluss** macht aus dem Wagen einen Einkauf. Die Leiste unten sagt das: „2 im Wagen · noch nichts gebucht“.

## 2. Im Laden (Einkaufsmodus, Handy)

- Liste ⋯ › „Einkaufsmodus starten“ (bleibt je Gerät gemerkt).
- Oben: „Noch 8 von 11“ mit Fortschrittsbalken; nur offene Artikel, sortiert nach Bereichen wie im Laden.
- Große Haken (≥ 44 px); ein abgehakter Artikel bleibt kurz durchgestrichen an seinem Platz (kein Verrutschen beim
  schnellen zweiten Tippen), dann wandert er nach „Im Wagen“.
- **Daumenleiste** unten (über der Navigation): „Einkauf abschließen“, nach dem Abhaken fünf Sekunden
  „„Bananen“ im Wagen · Rückgängig“, und ein Eingabefeld „Noch etwas?“ mit +. Alles mit einer Hand erreichbar.
- „Nach oben“ ist am Handy in dieser Ansicht ausgeblendet, damit es nie auf „Abschließen“ liegt.

## 3. Abschluss

Dialog „Einkauf abschließen“ (`shopping-checkout.ts`):

1. **Was wirklich gekauft wurde:** alle abgehakten Artikel, zunächst „gekauft“. Antippen = nicht bekommen → bleibt
   auf der Liste (wieder offen). Je gekauftem Artikel lässt sich die Menge korrigieren („3 l“ statt „2 l“).
2. **Eingekauft am:** heute vorgeschlagen; nicht in der Zukunft, höchstens ein Jahr zurück.
3. **Geschäft** (optional, ≤ 80 Zeichen): zuletzt genutzte Geschäfte als Chips.
4. **Betrag** (optional, nur für Erwachsene): Vorschlag aus den letzten Einkäufen (Preis je Artikel × gekaufte
   Artikel), Regler, ±50 Cent, genauer Betrag laut Bon. „… als Ausgabe buchen“ oder „Ohne Betrag abschließen“.

Lädt die Liste neu, während der Dialog offen ist (zurück in den Tab, wieder Netz), bleiben alle Eingaben und die
Anfrage-ID erhalten; neu abgehakte Artikel kommen als „gekauft“ dazu. Ein getippter Betrag wird nie von einem Vorschlag
überschrieben. Frisch beginnt der Dialog nur beim Öffnen.

Ergebnis (`haushalt/shopping.py complete_purchase`, eine Datenbank-Transaktion, Liste gesperrt):

| Was | Ergebnis |
| --- | --- |
| gekaufte Artikel | Momentaufnahme `ShoppingTripItem` (Name, bestätigte Menge, `planned_quantity` falls abweichend, Bereich, Notiz), dann von der Liste entfernt |
| nicht bekommene Artikel | bleiben auf der Liste, Haken wird zurückgenommen |
| Betrag | wie bisher **eine** private Ausgabe in den Finanzen der Person, die abschließt (ADR-001), Datum = Einkaufsdatum, Kategorie Lebensmittel; Entscheidung 12.12.2026 „Buchen bleibt“ |
| Historie | `ShoppingTrip` mit `uid`, Datum, Geschäft, Betrag, Liste (Name wird mitgespeichert) |
| Fehler (z. B. Buchung scheitert) | alles wird zurückgerollt, die Liste bleibt unverändert |

Ohne `lines` (ältere Clients) gilt: alle abgehakten Artikel sind gekauft – das bisherige Verhalten.

## 4. Schutz vor doppeltem Abschluss

Jede geöffnete Abschlussrunde bekommt eine `request_id` (UUID). Kommt dieselbe ID noch einmal (Doppeltipp, Wiederholen
nach Verbindungsabbruch, zweite Registerkarte), antwortet der Server **200 mit demselben Einkauf und
`"replayed": true`** – ohne zweite Historie und ohne zweite Buchung. Eine eindeutige Datenbankbedingung
(Haushalt, `request_id`) fängt auch gleichzeitige Anfragen ab. Ohne ID verhindert die Sperre der Liste, dass derselbe
Wagen zweimal abgeschlossen wird: der zweite Aufruf findet nichts Abgehaktes mehr (400).

Bei Verbindungsabbruch zeigt der Dialog: „Keine Verbindung – der Einkauf ist noch nicht abgeschlossen. Einfach noch
einmal tippen, sobald du Netz hast; doppelt wird nichts gespeichert.“ Der Dialog bleibt mit allen Eingaben offen.

## 5. Historie

Liste ⋯ › „Einkaufshistorie“ (am Rechner auch in der rechten Spalte): Einkäufe dieser Liste oder aller Listen, neueste
zuerst, mit Datum, Geschäft, Anzahl, Betrag; aufgeklappt die Artikel mit Menge und „geplant: …“. Die Momentaufnahme
ändert sich nie – auch nicht, wenn die Liste umbenannt, geleert oder gelöscht wird. Ob gebucht wurde, sieht nur die
Person, die eingekauft hat (Buchung liegt in ihren privaten Finanzen); der Haushalt sieht den Betrag.

## 6. Spätere Übernahme in Vorräte und Finanzen (Prompt 08)

Vorbereitet, nicht gebaut: `ShoppingTrip.uid` und `ShoppingTripItem.uid` sind stabile Ursprungsreferenzen,
`source_item_id` verweist auf den Listeneintrag. Die Oberfläche zeigt keine Knöpfe für Übernahmen, die es noch nicht
gibt.
