# Lumiknot Home – Einkaufen ohne Netz (Home Phase 05)

> Stand 12.12.2026. Entscheidung des Nutzers (12.12.2026): „Auch hinzufügen und bearbeiten“ – offline hinzufügen,
> ändern und entfernen werden gemerkt; abschließen bleibt online.

## 1. Bestand vor Phase 05

PWA mit Service Worker (`ngsw`), Startseite ohne Netz `/offline`, Offline-Stand der Einkaufslisten im Browser-Speicher
(`4io-offline-einkauf`), Warteschlange nur für Abhaken (`4io-offline-einkauf-warteschlange`), Löschen beim Abmelden
(`core/offline/offline-keys.ts clearOfflineData`). Das bleibt; Phase 05 erweitert die Warteschlange.

## 2. Was ohne Netz geht

| Aktion | Ohne Netz |
| --- | --- |
| Liste ansehen (zuletzt geladener Stand jeder geöffneten Liste) | ja |
| Artikel hinzufügen (auch Schnelleingabe mit Menge, Vorschläge) | ja – vorläufige Zeile, Bereich lokal geraten |
| Abhaken, zurücknehmen, bearbeiten (Name, Menge, Bereich, Notiz) | ja |
| Entfernen | ja |
| Einkauf abschließen | **nein** – Hinweis „geht nur mit Netz“; Häkchen bleiben gespeichert |
| Listen anlegen/umbenennen/duplizieren/archivieren, Vorlagen, Historie | nein (Menüeinträge gesperrt) |

Hinweis oben: „Du bist offline. Stand von 15:04 Uhr. … (3 Änderungen warten). Einkauf abschließen geht erst wieder
mit Netz.“ Schlägt eine Anfrage mitten in der Bedienung wegen fehlenden Netzes fehl, wechselt der Reiter auf den
Offline-Stand und merkt die Änderung, statt sie zu verwerfen.

## 3. Warteschlange (`shared/offline-shopping.ts`)

Jede Änderung ist ein Eintrag `{op: add|update|delete, key, owner, …}`:

- **`owner`** = E-Mail der angemeldeten Person. Übertragen wird nur, was dieser Person gehört; Änderungen einer
  anderen Person (gleiches Gerät, anderes Konto) werden verworfen und gezählt, **nie unter fremdem Konto gesendet**.
  Beim Abmelden ist ohnehin alles vom Gerät gelöscht.
- **Hinzufügen** bekommt eine vorläufige ID `tmp-…` und eine Geräte-ID `client_id`. Das Backend legt je Liste und
  `client_id` höchstens einen Eintrag an; kommt dieselbe Anlage zweimal an (Netz bricht nach dem Senden ab), antwortet
  es mit dem vorhandenen Eintrag → **kein Doppel**. Nach der Anlage ersetzt die Warteschlange `tmp-…` in späteren
  Änderungen durch die echte ID.
- **Ändern** desselben Eintrags wird zusammengefasst; das zuletzt Gesetzte gewinnt (auch gegenüber Änderungen anderer
  Haushaltsmitglieder in der Zwischenzeit – bewusst einfach, es geht um Häkchen und Mengen).
- **Entfernen** verwirft offene Änderungen an diesem Eintrag; ein offline angelegter und wieder entfernter Eintrag wird
  gar nicht gesendet. 404 beim Entfernen gilt als erledigt.

## 4. Übertragen

Beim Wiederkehren des Netzes (`online`), beim Öffnen des Reiters und beim Zurückkehren in den Tab: der Reihe nach,
jede Änderung genau einmal, erledigte sofort aus der Warteschlange entfernt.

| Antwort | Folge |
| --- | --- |
| 2xx | erledigt |
| Netzfehler | Abbruch, der Rest bleibt für den nächsten Versuch |
| 4xx (Eintrag inzwischen gelöscht, ungültig) | verworfen **und gemeldet**: „1 Änderung von unterwegs ließ sich nicht mehr übernehmen (Eintrag inzwischen gelöscht oder geändert).“ – kein stilles Verschwinden, keine Endlosschleife |

Danach lädt der Reiter den aktuellen Stand vom Server. Ein zweites `online`-Ereignis während oder nach der
Übertragung sendet nichts doppelt (Test `e2e-fullstack/einkauf-phase05.spec.ts`).

## 5. Warum Abschließen online bleibt

Der Abschluss bucht unter Umständen Geld in die privaten Finanzen und entfernt Artikel für alle im Haushalt. Ein
später nachgeholter Abschluss könnte auf eine inzwischen geänderte Liste treffen (jemand hat Artikel entfernt oder
selbst abgeschlossen). Darum: sofort und bestätigt, oder gar nicht – mit klarer Meldung, und die Häkchen gehen nicht
verloren.

## 6. Tests

`offline-shopping.spec.ts` (Zusammenfassen, vorläufige IDs, Anlegen+Entfernen, 404, Netzfehler, fremde Person, alte
Warteschlange vor Phase 05, Abmelden), `e2e-fullstack/einkauf-phase05.spec.ts` (offline hinzufügen/abhaken/entfernen,
einmal übertragen, kein Doppel, Abschluss offline verweigert), `e2e-fullstack/offline.spec.ts` (Bestand: Abhaken,
Abmelden).
