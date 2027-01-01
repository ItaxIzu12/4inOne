# Lumiknot V3: Umsetzungsvorschlag

Stand 28.12.2026. **E1 bis E3 am 28.12.2026 freigegeben** (D42). E4: „Zifferblatt“ abgelehnt, Konzept B freigegeben am 29.12.2026. Stand der Stufen: § 5.
Entwurf dazu: `docs/prototypes/v3-zifferblatt.html` (Beispieldaten, eigenständige Datei).

## 1. Empfehlung

Navigation und Gestaltung getrennt freigeben und getrennt bauen. Zuerst kommt die neue Struktur (Heute, Plan, Alles, +)
mit dem heutigen Aussehen. Danach entscheidest du über das neue Aussehen. Beides zugleich würde jede Seite der App auf
einmal ändern, und bei Problemen wäre die Ursache schwer zu finden.

Die Bereiche, ihre Seiten, ihre Rechte und die Connection Engine bleiben. Neu sind die Hülle, drei Einstiegsseiten und
die Schnellerfassung. Für die Stufen 1 bis 4 reicht eine Migration mit einem zusätzlichen Feld.

## 2. Entscheidung (D42)

> **D42: Einstieg nach Tätigkeit statt nach Bereich.** Die Hauptnavigation besteht aus Heute, Plan, Alles und +.
> Finanzen, Haushalt, Organisation und Reisen bleiben die fachlichen Bereiche mit eigenen Daten, Rechten und Adressen,
> sind aber keine Navigationspunkte mehr. Eine Information wird einmal erfasst und dort gezeigt, wo sie gebraucht wird
> und freigegeben ist. Heute und Plan speichern nichts Eigenes.

Verbindlich ist der Eintrag in `docs/DECISIONS.md`.

## 3. Konflikte mit bisherigen Regeln

| Bisher | Konflikt | Vorschlag |
|---|---|---|
| D1: vier Bereiche, ein Produkt | Die Bereiche verschwinden aus der Navigation | D1 bleibt fachlich gültig, D42 ergänzt den Einstieg |
| D8: Heute ist fokussiert | Aufgaben, Geld und Reise auf einer Seite können zu viel werden | Termine und fällige Aufgaben zuerst, dann höchstens zwei Hinweise, dann Morgen |
| D13: keine unnötigen Umbauten | Die Hülle umgibt jede Seite | Bereichsseiten unverändert einhängen, alte Adressen behalten |
| D16, D34 und `docs/AUTH_AND_PERMISSIONS.md`: Sichtbarkeit je Objekt | „Überall nutzen“ kann als „allen zeigen“ missverstanden werden | Plan und Heute lesen nur über die vorhandenen Rechteprüfungen |
| D20: KI nur über den Personal AI Core | Die Eingabe in einem Satz wirkt wie KI | Feste Regeln im Browser, kein Modell. Das Ergebnis ist vor dem Speichern sichtbar und änderbar |
| `docs/DASHBOARD_V1.md`: Stand eingefroren | Heute wird umgebaut | Freeze mit D42 aufheben |
| `DESIGN.md`: untere Leiste mit fünf Punkten | Wird ersetzt | In Stufe 1 anpassen |
| `docs/SECTION_IDENTITY.md`: Hülle und Logo folgen dem Bereich | Heute und Plan gehören zu keinem Bereich | Dort das Logo ohne Betonung zeigen, auf Bereichsseiten wie bisher |
| `docs/BEREICHE_WAEHLBAR_PLAN.md`: Bereiche ein- und ausblenden | Zweites Mittel gegen dieselbe Komplexität | Zurückstellen. Favoriten übernehmen die Aufgabe |
| Marke, Stufe C (`docs/BRAND_GOVERNANCE.md` § 5) | Der Entwurf nutzt neue Farben, eine zweite Schrift und eine neue Bewegung | Eigene Freigabe in Stufe 5 |

## 4. Aufbau

**Heute** zeigt den Tag, fällige Aufgaben, das restliche Budget und eine Reise, sobald sie höchstens 14 Tage entfernt ist.
Statistiken und Vorschläge stehen hier nicht.

**Plan** zeigt Termine, Aufgaben aus Organisation, Haushalt und Reisen sowie Reisezeiträume. Es gibt zwei Ansichten: Woche
und alle Aufgaben. Eine Haushaltsaufgabe bleibt eine Haushaltsaufgabe; Abhaken ruft die Schnittstelle des Haushalts auf.

**Alles** ist das Verzeichnis: Suche, Favoriten in groß, darunter alle Funktionen nach Geld, Zuhause, Unterwegs und Merken.
Selten Gebrauchtes schaltet man bei Bedarf ein. Die Suche bleibt die vorhandene.

**+** öffnet ein Feld. „Bäcker 4,50“ wird eine Ausgabe, „Zahnarzt morgen 10 Uhr“ ein Termin, „Milch“ ein Einkauf. Die
erkannte Art steht darunter und lässt sich mit einem Tipp ändern. Bei fehlenden Angaben fragt die App nach. Reisen gehen
weiter in das vorhandene Formular.

Am Rechner stehen dieselben drei Ziele und + in der Seitenleiste. Darunter folgen die Favoriten.

### Was schon da ist

| Bedarf | Vorhanden | Lücke |
|---|---|---|
| Heute | `GET /api/v1/today/` (`backend/connections/today.py`) liest alle Bereiche mit deren Rechten | keine für den Start |
| Plan | Termine und Aufgaben aus Organisation, `connections/auto/calendar/`, `connections/auto/household-tasks/` | Reiseaufgaben für einen Zeitraum. Haushaltsaufgaben kommen nur, wenn die Verbindung eingeschaltet ist |
| Suche | `backend/connections/search.py` | Funktionsnamen, im Frontend ergänzen |
| Erfassen | Schreib-Schnittstellen der Bereiche, Formulare über `?neu=` | Erkennung im Frontend, Schutz vor doppeltem Speichern je Art prüfen (`core/idempotency.py`) |
| Favoriten | `UserPreference` in `core` | ein Feld `favorites` (JSON, leer = Standard) |

Für Plan schlage ich einen lesenden Endpunkt `GET /api/v1/plan/?start=…&end=…` in `connections` vor, gebaut wie
`today.py`. Er nutzt die Sichtbarkeitsregeln der Bereiche und braucht keine Tabelle. Offen ist, ob Haushaltsaufgaben dort
auch ohne eingeschaltete Verbindung erscheinen (Frage E3).

### Unverändert

Django, Angular, PostgreSQL, Redis, die Fachmodule, Rechte, Geschäftslogik und alle Bereichsadressen. Landingpage,
Registrierung, Anmeldung, Onboarding, Passwortfunktionen und Authentifizierung bleiben, wie sie sind. Keine Microservices,
keine Unterapps, keine KI.

## 5. Stufen

Jede Stufe endet mit der vollen Testsuite und deiner Freigabe. Bis zum Ende von Stufe 4 liegt die neue Oberfläche hinter
einem Schalter. Ausschalten stellt den heutigen Stand wieder her.

| Stufe | Inhalt | Migration | Fertig, wenn |
|---|---|---|---|
| 0 Vorbereitung | D42 und Konflikte dokumentieren, Schalter, letzter CI-Lauf grün | nein | Lauf auf `main` ist grün |
| 1 Navigation und Alles | Leiste mit drei Zielen und +, Verzeichnis, Favoriten; + öffnet vorerst die heutige Auswahl | ja, ein Feld in `core` | Jede heutige Funktion ist in höchstens zwei Tipps ab Alles erreichbar |
| 2 Heute | Startseite auf Termine, Aufgaben und zwei Hinweise verkleinern | nein | Fällt ein Bereich aus, bleibt der Rest nutzbar |
| 3 Plan | Endpunkt, Woche, alle Aufgaben, Abhaken in der Quelle | nein | Rechte-Tests für fremde Haushalte, Mitreisende und Kind-Konten grün |
| 4 Schnellerfassung | Ein Feld mit fester Erkennung, Rückgängig | nein | Beispielsätze als Tests; nichts wird ohne sichtbares Ergebnis gespeichert |
| 5 Aussehen | Konzept B: neue Hülle und „Heute“ mit Karten; Farben und Schrift bleiben | nein | Markenfreigabe, Kontrast und axe hell und dunkel |

**Stand 29.12.2026:** Stufe 0 bis 4 gebaut, Schalter aus. Ausprobieren in der Entwicklung: einmal
`http://localhost:4200/demo?navigation=v3` öffnen (gilt für das Gerät, zurück mit `?navigation=v2`). Abweichungen vom Plan:
die Gruppe „Merken“ heißt „Planen und merken“, dazu kommt „Personen“;
seltene Funktionen auszublenden entfällt vorerst, weil in „Alles“ jede Funktion erreichbar sein soll. „+“ öffnet Formulare
jetzt auch, wenn die Zielseite schon offen ist (vorher nur von der Startseite aus nötig).

Stufe 5, erster Teil (29.12.2026): waagerechte Hauptnavigation statt Seitenleiste, schwebende Handyleiste, „Heute“ mit Karten.
In der neuen Navigation fragt jetzt jeder Dialog und das Profil nach, bevor Eingaben verloren gehen, auch bei der
Zurück-Taste. Offen: Werte ohne Token je Bereich ersetzen.

„Alles“ und Personalisierung (29.12.2026):

- **Gruppen** Planung, Zuhause, Finanzen, Reisen, Gemeinsam. Keine Funktion ist entfallen; neu als eigene Einträge sind
  „Haushaltsverträge“ und „Geteilte Bereiche“ (die Seite „Wer sieht was“, nur mit Konto). „Inventar“ heißt hier „Geräte & Inventar“.
- **Suche** nach Namen und verwandten Wörtern („Termin“ findet Kalender), auch in der Suche der Leiste. Quelle bleibt
  `shared/features/navigation/directory.ts`.
- **Favoriten sortieren** mit Knöpfen; gespeichert wird die Reihenfolge in `UserPreference.favorites`.
- **Startansicht** in `UserPreference.start_view` (`today`, `plan`, `all`; Migration `core/0034`). Sie gilt beim Öffnen der App und
  nach der Anmeldung. Der Punkt „Heute“, Neuladen, Zurück und Links führen immer zu ihrer eigenen Seite (`start-view.guard.ts`).
- Beides ist Darstellung. Rechte prüft weiter der Server: Ein Kind-Konto sieht bei „Haushaltsverträge“ den bisherigen Hinweis.

Stufe 2 (Einzelheiten in `docs/DASHBOARD_V1.md`): Fehlt Budget oder Reise, rückt die nächste Haushaltsfrist als Hinweis nach.
`/today/` liefert auf Wunsch den morgigen Tag und meldet ausgefallene Bereiche, statt ganz zu scheitern. Richard hat
Stufe 2 direkt beauftragt; ein Ergebnis des Tests mit fünf Personen (§ 6) liegt hier nicht vor. Stufe 0 ist
abgeschlossen: Der Lauf auf `main` ist seit den aufgeteilten Browsertests grün (PR 24, 28.12.2026). Wie es weitergeht, steht in
`docs/audits/LUMIKNOT_V3_ARCHITEKTUR_AUDIT_2026-12-29.md` § 8.

Nachgebessert am 29.12.2026 (Audit § 8, Schritt 2): Heute und Plan lesen Reise- und Abo-Termine aus `connections/schedule.py`,
und ein Ausfall der Organisation legt Heute nicht mehr lahm. Aufgaben lassen sich in Heute abhaken, wie in Plan (Schritt 3).
Schritt 4 (Daten absichern) ist gebaut: Schutz vor doppeltem Senden, Plan in der Rechte-Matrix, Links aus Suche und Push.

Stufe 3: `GET /api/v1/plan/?start&end&timezone` (`backend/connections/plan.py`, höchstens 62 Tage, nur lesend) liefert Termine
und Reisen im Zeitraum und alle offenen Aufgaben. Die Seite (`frontend/src/app/features/plan`) zeigte zuerst Woche und Alle Aufgaben.

- **Termine:** eigene und geteilte, Abos, Programmpunkte, Buchungen und eigene Reise-Erinnerungen, dazu Fristen und
  Zahlungen, die jemand in den eigenen Kalender geholt hat. Uhrzeiten einer Reise stehen in der Ortszeit.
- **Aufgaben:** Haushaltsaufgaben für mich oder niemanden, auch ohne eingeschaltete Verbindung (E3).
- **Abhaken** läuft über die Schnittstelle des Bereichs, Rückgängig ebenso. `can_complete: false` sperrt den Haken, wo der
  Bereich ablehnen würde (Mitreisende, die nur ansehen dürfen). Routinen lassen sich wie im Haushalt nicht vorarbeiten.
- **Nicht in Plan:** eingeplante Zeitblöcke und Projektfristen; sie stehen weiter im Kalender („Zum Kalender“). Der Kalender
  gehört in der Navigation jetzt zu „Alles“. Ohne Verbindung gibt es Plan nicht; offline bleiben die gespeicherten Reisen.

Gemeinsame Planung (29.12.2026, Auftrag „Unified Planning Experience“): Plan zeigt zusätzlich Tag und Monat. Plan speichert
weiterhin nichts selbst, die Bereiche bleiben zuständig.

Schnellerfassung, Handlung zuerst (30.12.2026, Auftrag „Global Quick Capture“): „+“ beginnt mit sechs Handlungen, danach folgt
ein kurzes Formular; „Alle Angaben“ führt mit den Eingaben ins Formular des Bereichs. Der eine Satz aus Stufe 4 bleibt, einen
Tipp weiter. Gespeichert wird über die vorhandenen Schnittstellen, ohne Migration. Einnahmen gehen über den Satz oder „Alle Angaben“.

Finanzen (30.12.2026, Auftrag „Finance Experience“, Entwurf vom Nutzer freigegeben, Reiter oben): Die Übersicht beantwortet vier
Fragen (Was habe ich ausgegeben? Welches Budget ist noch frei? Was kommt noch? Wie weit ist mein Sparziel?). Berechnung,
Schnittstellen und Rechte sind unverändert, keine Migration. Ohne den Schalter bleibt die bisherige Übersicht.

Haushalt (31.12.2026, Entwurf Version A „Klappkarte“ vom Nutzer freigegeben): Die Übersicht zeigt Aufgaben und Einkauf auf
einer Karte, höchstens drei Erinnerungen und den Rest auf Wunsch. Der Einkaufsmodus bekommt die ganze Seite, der Abschluss beginnt
mit dem Betrag. Keine neuen Endpunkte, Rechte oder Funktionen. Aufbau: `docs/DESIGN_SYSTEM.md` „Haushalt in der neuen Navigation“.

Organisation (01.01.2027, Entwurf Version A „Kalenderblatt“ vom Nutzer freigegeben, samt Wegfall der Leiste „Schnell anlegen“ in
dieser Übersicht): Tag und Aufgaben auf einer Karte, ein kurzes Formular für Termin und Aufgabe, Serien in ganzen Worten. Plan bleibt
die Sicht über alle Bereiche und führt keine eigenen Termine. Keine neuen Endpunkte oder Rechte, keine Migration. Aufbau:
`docs/DESIGN_SYSTEM.md` „Organisation in der neuen Navigation“.

- **Persönlich oder geteilt:** Jeder Eintrag trägt `shared` und `shared_label`. Eine Haushaltsaufgabe gilt als geteilt, sobald der
  Haushalt mehr als ein Mitglied hat, eine Reise mit Mitreisenden ebenso. Fristen aus Finanzen und private Buchungen sind
  immer persönlich; Beträge liefert Plan nie.
- **Serien:** Ein einzeln geänderter Termin zeigt seinen eigenen Titel und Ort, auch in Heute.
- **Nicht doppelt:** Eine Wartung mit eigenem Termin im Kalender erscheint nur als dieser Termin.
- **Erledigt** (`done=1`): die letzten 30 Tage, im Haushalt nur selbst Erledigtes. Nur zum Nachsehen; Reiseaufgaben kennen kein
  Erledigungsdatum. Der Status filtert Aufgaben, keine Termine.
- **Neue Aufgabe:** „Wohin gehört sie?“ mit Nur für mich, Haushalt oder Reise. Gespeichert wird über die Schnittstelle des
  Bereichs, mit dessen Rechten; angeboten werden nur Reisen, die man ändern darf.

Stufe 4 (`frontend/src/app/features/capture`): „+“ öffnet ein Feld. Die Regeln stehen in `capture-logic.ts`, die Wortlisten in
`capture-words.ts`, die Beispielsätze in `capture-logic.spec.ts`. Kein Modell; der Satz verlässt das Gerät erst beim Eintragen.

- **Reihenfolge:** Vorsilbe („Notiz: …“), ein Betrag, „bis …“ oder eine Tätigkeit am Ende (Aufgabe), Uhrzeit oder Tag mit
  Terminwort (Termin), bekannte Lebensmittel und Drogerieartikel oder eine Menge mit Einheit (Einkauf), sonst Aufgabe.
- **Betrag** heißt zwei Nachkommastellen oder „€“. Mit künftigem Tag oder „überweisen“ bleibt er Text einer Aufgabe, weil
  noch nichts ausgegeben ist. Mehrere Beträge oder Tage und „jeden Montag“ deutet die App nicht, sie bleiben im Titel.
- **Nachfragen:** nur Betrag oder Tag. Die Kategorie kommt aus früheren Buchungen mit ähnlichem Text, sonst „Sonstiges“. Über
  dem Monatsbudget fragt der Dialog nach, wie das Buchungsformular.
- **Rückgängig** löscht genau das neu Entstandene. Stand ein Artikel schon auf der Liste, kehrt nur die alte Menge zurück. Die
  Meldung gilt für die geöffnete Seite; danach löscht man wie bisher im Bereich.
- **Doppelt senden:** Termine, Aufgaben und Notizen nehmen jetzt auch einen `Idempotency-Key` an.
- **Grenzen:** eigener Kalender, Standard-Einkaufsliste. Ort, Wiederholung, Zuständige und neue Reisen gehen über die
  sechs Formulare, die bei leerem Feld darunter stehen. Ohne Verbindung bleibt der Satz stehen, bis man abbricht.

Demo, Offline-Ansicht, Hilfe und Anleitung ziehen in jeder Stufe mit.

## 6. Risiken

- **Gewohnte Wege fallen weg.** Alte Adressen bleiben, und die Bereichsseiten öffnen sich weiter direkt. Vor Stufe 2
  testen fünf Personen den Entwurf mit den sechs Testaufgaben.
- **Private Daten im falschen Blick.** Plan bekommt eigene Tests: Niemand sieht dort mehr als im jeweiligen Bereich.
- **Falsch erkannte Eingaben.** Im Zweifel wird es eine Aufgabe. Art und Inhalt stehen vor dem Speichern da.
- **Viele Browsertests hängen an der Navigation.** Stufe 1 passt sie an und ist deshalb größer, als sie aussieht.
- **Das Zifferblatt ist ungewohnt.** Jeder Termin steht auch als Zeile darunter, und Pfeiltasten funktionieren. Niemand
  muss drehen.

## 7. Gestaltung des Entwurfs

Der Tag ist ein großes 24-Stunden-Zifferblatt. Termine sind Bögen auf dem Rand, die Farbe folgt der Uhrzeit: Violett am
Morgen, Blau am Tag, Rot am Abend, fast Schwarz in der Nacht. Plan rollt dasselbe Blatt zu sieben Zeilen ab. Budget und
Reise nutzen die Form für ihre eine wichtige Zahl. Sonst gibt es nur Schrift und Abstand, keine Karten und keine Verläufe.

Freigabepflichtig sind die Zifferblattfarben, die Schrift Mona Sans für Zahlen und Titel, die Bewegung des Blatts und das
Logo in einfarbigem Weiß auf der App-Startseite. Name, Wortmarke und Bildmarke bleiben.

## 8. Deine Entscheidungen

| | Frage | Empfehlung |
|---|---|---|
| E1 | D42 und die neue Navigation freigeben? | ja |
| E2 | Plan für wählbare Bereiche zurückstellen? | ja, Favoriten reichen |
| E3 | Haushaltsaufgaben immer in Plan zeigen? | ja, aber nur eigene und nicht zugeteilte, wie heute in Heute |
| E4 | Aussehen „Zifferblatt“ übernehmen? | abgelehnt; stattdessen Konzept B „Karten“, freigegeben am 29.12.2026 |
