# Lumiknot Home – Lebenszyklus der Verbindungen (Home Phase 08)

> Stand 13.12.2026. Gehört zu [HOME_CONNECTION_ENGINE.md](HOME_CONNECTION_ENGINE.md). Je Verbindung: Anlegen,
> Ändern, Wiederholen, Fehler, Stornieren, Löschen.

## 1. Einkauf → Finanzen

| Fall | Verhalten |
|---|---|
| Anlegen | nur die Person, die eingekauft hat; neue Ausgabe (Betrag > 0 bis 999.999,99 €, Datum im Buchungszeitraum der Finanzen – höchstens ein Jahr voraus –, Kategorie eigen oder neu) oder vorhandene eigene Ausgabe verknüpfen |
| Wiederholen | zweiter Versuch → 409 `already_booked`; gleichzeitige Anfragen → genau eine Buchung (Sperre auf den Einkauf) |
| Ziel schon vergeben | Ausgabe gehört schon einem anderen Einkauf oder einer Reiseausgabe → 409 `transaction_taken` |
| Fehler | alles oder nichts (atomar) – keine halbe Buchung |
| Ändern | Betrag/Kategorie ändert man in Finanzen; der Einkauf zeigt immer die aktuelle Buchung |
| Stornieren | „Buchung zurücknehmen“ legt die hier angelegte Ausgabe in den Papierkorb (wiederherstellbar); „Verknüpfung lösen“ lässt sie stehen |
| Löschen | Ausgabe in Finanzen gelöscht → Einkauf gilt als nicht gebucht; Einkauf gelöscht → Ausgabe bleibt |

## 2. Einkauf → Vorräte

| Fall | Verhalten |
|---|---|
| Anlegen | je Artikel: vorhandenes Produkt (auch Kind) oder neues Produkt (nur Erwachsene), Menge, Einheit, Lagerort, Haltbarkeit |
| Wiederholen | gleicher Artikel → `already`; gleiche `request_id` → Antwort wiederholt; gleichzeitig → ein Zugang |
| Teilweise | jede Zeile eigener Savepoint; Ergebnis je Zeile `added/already/failed` mit Grund (archiviert, unpassende Einheit, Rechte) |
| Ändern | Menge/Haltbarkeit später im Vorrat (Korrektur, Charge bearbeiten) |
| Stornieren | „Zurücknehmen“ = Storno-Bewegung; danach erneut übernehmbar (`UID:2`) – nie doppelt gezählt |
| Löschen | Produkt gelöscht → Übernahme gilt als offen; Einkauf ist unveränderlich |

## 3. Niedriger Vorrat → Einkaufsliste

| Fall | Verhalten |
|---|---|
| Vorschlag | Produkte „niedrig“ oder „leer“ (leer nur mit Mindestbestand oder früherem Bestand) |
| Eintragen | auf eine gewählte, nicht archivierte Liste; Menge = Mindestbestand; **nie** zweiter offener Eintrag (gleiches Produkt oder gleicher Name auf irgendeiner offenen Liste), **nie** Menge erhöht |
| Automatik | Standard aus; Erwachsene wählen eine Liste. Nur beim Übergang „ok“ → knapp durch abnehmende Vorgänge; Eintrag in eigenem Savepoint, Fehler wird protokolliert und bricht den Verbrauch nicht ab |
| Liste archiviert/gelöscht | Automatik gilt als aus |
| Eintrag gelöscht | kein erneutes Anlegen, bis der Bestand wieder „ok“ war und erneut fällt |

## 4. Anschaffung → Finanzen

| Fall | Verhalten |
|---|---|
| Anlegen | Kaufpreis als Vorschlag nur für die Person, die ihn sehen darf, und nur in EUR |
| Doppelte Ausgabe | Einkaufsbuchung, die den Gegenstand nennt (± 14 Tage), oder gleicher Betrag (± 3 %, ± 3 Tage) → 409 `possible_duplicate` mit Kandidaten; „Damit verknüpfen“ oder ausdrücklich `confirm_new` |
| Wiederholen | eine Buchung je Gegenstand und Person (`unique (owner, entry_id)`); gleichzeitig → eine |
| Mehrere Gegenstände | eine vorhandene Ausgabe darf mehrere Gegenstände decken |
| Stornieren | hier angelegt und von keinem anderen Gegenstand genutzt → Papierkorb; sonst nur getrennt; Engine-Verbindung wird entfernt |
| Löschen | Gegenstand oder Buchung (hart) gelöscht → nur die Zuordnung verschwindet |

## 5. Wartung → Planner

| Status | Bedeutung | Aktionen |
|---|---|---|
| `ACTIVE` | Termin = nächste Fälligkeit | Lösen (mit Wahl) |
| `DIVERGED` | Termin im Planner von Hand verschoben | Angleichen, Lösen |
| `DONE` | einmalige Wartung erledigt | Lösen |
| `SOURCE_ARCHIVED` | Gerät oder Plan archiviert, Termin bleibt | (zurückholen → `ACTIVE`) |
| `EVENT_DELETED` | Termin im Planner gelöscht | Neu eintragen |
| `FAILED` | Nachziehen fehlgeschlagen | Erneut versuchen (gleicht an, kein zweiter Termin) |

Verschieben, Erledigen (nächster Termin) und Zurücknehmen einer Erledigung ziehen den Termin nach, solange er nicht
von Hand verschoben wurde. Jede erwachsene Person hat **ihren eigenen** Termin. Ein Termin wird nur gelöscht, wenn
man beim Lösen „Termin auch löschen“ wählt. Wartungsplan gelöscht → Verknüpfung weg, Termin bleibt.

## 6. Reise → Haushaltsvorbereitung

| Fall | Verhalten |
|---|---|
| Vorlagen | Müll (1 Tag vorher), Verderbliches (2, ab 2 Reisetagen empfohlen), Wäsche (3), Pflanzen (4, ab 3 Reisetagen), Fenster (am Abreisetag) |
| Anlegen | Erwachsene mit Haushalt, die die Reise bearbeiten dürfen; Fälligkeit zwischen heute und Reisebeginn; eine Aufgabe je Vorlage und Reise (`exists` beim zweiten Mal) |
| Reise verschoben | offene, nicht von Hand geänderte Aufgaben ziehen um die Verschiebung mit (nie vor heute); mehrfaches Speichern ändert nichts doppelt |
| Reise abgesagt | Aufgaben bleiben; in der Reise „Was hängt an dieser Reise?“ › „Archivieren“ (Travel TC7; archiviert, nicht gelöscht) |
| Reise begonnen/kein Start | keine neuen Aufgaben (400) |
| Löschen | Reise gelöscht → Aufgaben bleiben; Aufgabe gelöscht → Vorlage wieder frei |
