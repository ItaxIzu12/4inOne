# Wählbare Bereiche: Plan

> **Zurückgestellt am 28.12.2026** (D42): Favoriten in der neuen Navigation übernehmen die Aufgabe, siehe `docs/LUMIKNOT_V3_PLAN.md`.

**Stand:** 28.12.2026 · **Status:** Vorschlag, noch nicht freigegeben, kein Code geändert.

## 1. Ziel

Jede Person sieht nur die Bereiche, die sie nutzen will. Wer nur Finanzen wählt, bekommt praktisch eine Finanz-App; wer
Haushalt, Organisation und Reisen wählt, einen Familienplaner. Konto, Datenbank und Code bleiben eins.

**Nicht Teil dieses Plans:** zweite App, neue Funktionen, weniger Reiter je Bereich, Änderungen an Landingpage, Demo oder
Marke.

## 2. Ausgangslage

- Das Onboarding fragt die Bereiche schon ab und speichert sie im Konto (`OnboardingProfile.domains`). Danach bestimmt
  die Auswahl nur noch den ersten Eintrag. Navigation und Startseite lesen sie nicht.
- Die Navigation entsteht für Rechner und Handy an einer Stelle: `links` in `frontend/src/app/layout/app-shell.ts`.
- Die Startseite lädt immer alle vier Bereiche und wartet bei den vier Antworten auf alle.

## 3. Regeln

1. **Ausblenden löscht und sperrt nichts.** Daten, Rechte, Links und Datenexport bleiben unverändert.
2. **Mindestens ein Bereich** bleibt sichtbar. Start, Personen und Einstellungen sind immer da.
3. **Bestehende Konten sehen weiter alle vier.** Die alte Onboarding-Auswahl wird nicht nachträglich angewendet: Damals
   wusste niemand, dass sie Bereiche ausblendet.
4. **Der geöffnete Bereich steht immer in der Navigation**, auch wenn er ausgeblendet ist (Link, Suche, Verknüpfung).
5. **Angenommene Einladung blendet den Bereich ein** (Haushalt oder Reisen).
6. **Die Suche findet weiter alles** (D9). Die Demo zeigt immer alle vier.

## 4. Was sich wo ändert

| Stelle | Verhalten bei ausgeblendetem Bereich |
|---|---|
| Seitenleiste, Handy-Navigation, Untermenüs | fehlt, außer er ist gerade geöffnet |
| Startseite: Antworten, Finanzkarte, Fortschritt, Demnächst, Hinzufügen, Startübersicht | fehlt; seine Karten-Daten werden nicht geladen |
| Startseite: „Heute“ | Fälliges bleibt sichtbar (Entscheidung E1) |
| Push, E-Mail, Glocke | unverändert, eigene Schalter bleiben (E1) |
| Verknüpfungs-Vorschläge | nur, wenn beide Bereiche sichtbar sind |
| Bestehende Verknüpfungen und abgeleitete Einträge | unverändert |
| Suche, direkte Links, Datenexport | unverändert |

## 5. Technik

- Neues Feld `UserPreference.visible_areas` (JSON, leer = alle vier), eine additive Migration in `core`. Ein eigenes Feld
  statt `OnboardingProfile.domains`, wegen Regel 3.
- Ausgeliefert und gespeichert über das vorhandene Nutzerprofil, wie Heimatwährung und Wochenbeginn. Die Auswahl ist damit
  vor dem ersten Seitenaufbau bekannt, die Navigation springt nicht.
- Ein kleiner Frontend-Dienst in `core/` liefert die sichtbaren Bereiche. Shell, Startseite und Einstellungen lesen nur ihn.
- Keine Prüfung in den Bereichs-APIs: Es ist eine Anzeige-Einstellung, keine Berechtigung.

## 6. Etappen

| Etappe | Inhalt | Fertig, wenn |
|---|---|---|
| 1 Grundlage | Feld, Migration, Profil lesen/speichern, Prüfung (gültig, ohne Doppelte, mindestens einer), Einladungen, Datenexport | Backend-Tests grün; ohne Auswahl ist alles wie heute |
| 2 Navigation | Dienst, Shell (Rechner und Handy), Abschnitt „Bereiche“ in den Einstellungen mit vier Schaltern, Link dorthin im Profilmenü | Ausblenden wirkt sofort und auf allen Geräten; Direktlinks funktionieren |
| 3 Startseite | Karten, Hinzufügen und Startübersicht filtern, Ausgeblendetes nicht laden, Raster ohne Lücken | mit 1, 2, 3 und 4 Bereichen geprüft |
| 4 Onboarding und Vorschläge | Auswahl setzt die Sichtbarkeit, Hinweis „Später in den Einstellungen änderbar“, Vorschläge filtern | neues Konto mit nur Finanzen sieht nur Finanzen |

Nach Etappe 2 ist der Nutzen schon spürbar. Jede Etappe ist einzeln auslieferbar.

## 7. Tests

- **Backend:** Speichern und Prüfen, fremdes Konto unberührt, Einladung blendet ein, ausgeblendeter Bereich bleibt per API
  erreichbar, Vorschläge gefiltert.
- **Frontend:** Dienst, Shell und Startseite je Auswahl; letzter Schalter lässt sich nicht ausschalten.
- **Browser:** nur Finanzen; Haushalt + Organisation + Reisen; Direktlink auf Ausgeblendetes. Handy (390 px) und Rechner,
  hell und dunkel, axe. Volle Suite nach jeder Etappe.

## 8. Risiken

- **„Meine Daten sind weg“:** Hinweis direkt am Schalter: „Deine Einträge bleiben erhalten.“
- **Startseite wirkt mit einem Bereich leer:** eigener Prüfpunkt in Etappe 3, keine neuen Karten als Füllung.
- **Komplexität innerhalb der Bereiche bleibt:** Reisen verschlanken und drei Aufgaben-Orte zusammenführen ist ein eigener
  Schritt.

## 9. Entscheidungen

| Nr. | Frage | Empfehlung |
|---|---|---|
| E1 | Fälliges und Erinnerungen aus ausgeblendeten Bereichen? | **Weiter zeigen.** Sonst verpasst jemand still eine Kündigungsfrist |
| E2 | Vorauswahl im Onboarding? | **Keine**, wie heute: bewusst wählen, mindestens einer |

Bei Freigabe: Eintrag als D42 in `docs/DECISIONS.md`; danach `docs/PROFILE_AND_SETTINGS.md`,
`docs/DEMO_AND_ONBOARDING.md`, `docs/DASHBOARD_V1.md` und die Design-Dokumente je Etappe nachziehen.

## 10. Was der Betatest danach zeigen soll

Welche Kombinationen gewählt werden, ob ausgeblendete Bereiche später dazukommen und ob Verknüpfungen zu Finanzen genutzt
werden. Wählen die meisten nur Finanzen oder nur den Rest, spricht das für zwei Apps. Wählen sie beides, spricht es dagegen.
