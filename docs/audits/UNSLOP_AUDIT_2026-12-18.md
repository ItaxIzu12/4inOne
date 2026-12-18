# Lumiknot — Unslop-Audit (KI-typische Inhalte)

Stand 18.12.2026. Methode: Skill „unslop“ (Damir Sokolovsky, @heydamir, CC BY 4.0) – Prüfliste `signs.md` auf das ganze
Frontend (`frontend/src`) angewendet, plus Rundgang im Browser (Landing, Login, Demo-Start, vier Bereiche).
**Nur Analyse, kein Code geändert.**

Wichtig: Ob ein Text oder Stil tatsächlich von einer KI stammt, lässt sich am Ergebnis nicht beweisen. Gelistet ist
alles, was **typisch nach KI-Vorlage aussieht oder klingt** – das ist es, was Nutzer als „generisch“ wahrnehmen.

## Urteil

**Leichte Slop-Spuren, kein Slop-Projekt.** Lumiknot hat eine echte Marke (Orbit-Zeichen, Midnight/Ivory, Manrope/Inter),
keine KI-Bilder, keine Emoji-Icons, keine Verlaufs-Texte, keine „Powered by AI“-Sprache. Die Spuren sitzen in Details:
einige Floskeln, gesperrte Großbuchstaben-Labels, ein Glas-Effekt-Stil im Finanzen-Dunkelmodus, ein paar Deko-Muster,
zentrierter Vorlagen-Hero. → **Polish-Modus**: nur die Fundstellen korrigieren, Richtung aus der bestehenden Marke.

## Richtung (für spätere Korrekturen)

- **Produkt:** Ein persönlicher Ort für Geld, Zuhause, Termine und Reisen, der verbindet, was im Alltag zusammengehört.
- **Charakter:** ruhig, genau, ein wenig warm.
- **Welt:** Papier und Tinte – ein gut geführtes Haushaltsbuch auf dem Küchentisch.
- **Momente:** die eine große Zahl (Finanzen „Im Budget übrig“), die Bordkarte der nächsten Reise.
- **Signatur:** die vier Orbit-Farben als kleine Punkte – nur dort, wo ein Eintrag zu einem Bereich gehört.

## Fundstellen

### Text (Copy)

| Fundstelle | Text | Warum generisch |
|---|---|---|
| `features/dashboard/dashboard.html:8`, `dashboard.ts:959` | „Guten Morgen/Tag/Abend, Sophie!“ | Begrüßungs-Überschrift mit Ausrufezeichen – das Standardmuster jeder KI-Dashboard-Vorlage; der Titel sagt nichts über den Tag |
| `features/login/login.html:159` | „Schön, dass du wieder da bist.“ | Floskel ohne Inhalt |
| `features/onboarding/onboarding-page.html:207` | „Alles bereit, {Name}“ | Assistenten-Ton |
| `features/travel/packing/trip-packing.html:44` | „Alles gepackt – gute Reise!“ | Ausrufezeichen, Jubel-Ton |
| `shared/features/beta-feedback/beta-feedback-dialog.html:15` | „Danke! Deine Rückmeldung ist angekommen.“ | Ausrufezeichen |
| `features/household/tasks/tasks-tab.ts:313` | „Nichts überfällig – alles im Griff.“ | Motivations-Floskel |
| `features/finance/private-finance.ts:96` | „Was diesen Monat noch übrig ist – auf einen Blick.“ | „auf einen Blick“ ist die KI-Standardfloskel |
| `features/travel/travel.html:42` | „Wohin, wann und was noch fehlt – jede Reise auf einen Blick.“ | dito |
| `features/travel/itinerary/trip-itinerary.html:9` | „Unterwegs hast du alles auf einen Blick.“ | dito |
| `features/sharing/sharing.html:3` | „Für jeden Bereich auf einen Blick, wer Zugriff hat.“ | dito (5× im Projekt) |
| `features/admin/admin.html:5` | „Anmeldungen und Fehler auf einen Blick.“ | dito |
| Landing Hero (`features/landing/landing.html`) | „Vier Bereiche für deinen Alltag – und was zusammengehört, ist verbunden.“ | Aufzählung statt Nutzen; passt mit anderem Namen auf jede „All-in-one“-App. Die zweite Überschrift „Vier Apps wissen nichts voneinander. Dein Alltag schon.“ ist deutlich stärker |
| Startseite Abschnitte (`dashboard.html`) | „Dein Fortschritt“, „Idee für heute“, „Für dich“ | typische KI-Dashboard-Rubriken (Coach-Ton); die Inhalte sind echt regelbasiert, die Namen klingen nach Vorlage |
| Gedankenstriche | 49× „ — “ in Vorlagen, viele Untertitel nach dem Muster „X – Y.“ | Satzbau-Muster, das KI-Texte verrät, wenn es überall gleich ist |
| Untertitel mit Punkt | z. B. „Was diesen Monat noch übrig ist – auf einen Blick.“ | Kurzzeilen enden mit Punkt (nur Absätze brauchen ihn) |
| `features/landing/landing.ts` (Privatsphäre-Beispiel) | „Alex“, „Ben“ | weicht von der festen Demo-Besetzung Sophie, Max, Lena, Jonas ab – wirkt wie Platzhalternamen |

### Farbe und Flächen

| Fundstelle | Befund |
|---|---|
| `features/finance/shared/finance-evergreen-theme.css:59–64, 110–115` | Finanzen dunkel: grün getönte Flächen, Panel mit **Verlauf 135°**, **Glas-Innenkante** (`inset 0 1px 0 rgb(255 255 255 / 0.08)`) und großem Schatten (14/36 px) – klassisches „Glass Card“-Muster; der ganze Bereich wirkt grün statt neutral |
| `features/invitation/invitation.css:8` | Seitenhintergrund als **Farbverlauf von Blau nach Grün** (`linear-gradient(160deg, …)`) |
| Bereichs-Kopfkarten (Haushalt orange, Organisation violett, Reisen blau) | vollflächig farbig – widerspricht der eigenen Regel „Bereichsfarben sind Akzente“ (`docs/SECTION_IDENTITY.md`) |
| `features/login/login.scss:37, 228, 673`, `shared/features/start-guide/start-overview.scss:13` | **Punktraster** als Hintergrund-Deko |
| `layout/header/header.css:6` | Kopfzeile mit `backdrop-filter: blur(10px)` (Glas) |

### Typografie

| Fundstelle | Befund |
|---|---|
| 17 Stellen, u. a. `organization/shared/planner-nav.scss:75`, `organization/tasks/org-tasks.scss:239`, `settings/settings-layout.scss:24`, `settings/settings.css:164`, `people/people-circle.scss:25`, `travel/home/travel-home.scss:160`, `travel/discover/discover-page.scss:188`, `travel/flights/flights-page.scss:104`, `travel/bookings/trip-bookings.scss:44`, `travel/planning/trip-planning.scss:315`, `travel/budget/trip-split.scss:15`, `travel/budget/trip-budget.scss:156`, `travel/itinerary/trip-itinerary.scss:47`, `shared/features/global-search/global-search.scss:89`, `shared/ui/form/time-picker.css:71` | **GROSSBUCHSTABEN-Labels mit Sperrung** – das häufigste KI-Vorlagen-Merkmal; Reisen allein 8× |
| `household/tasks/tasks-tab.scss:305`, `household/supplies/pantry-detail.scss:120`, `travel/shared/flight-card/flight-card.scss:113` | Kursiv – gegen die eigene Regel „keine Kursive“ |
| 197× `font-weight: 700` | viel Fettdruck; Hierarchie läuft oft über Gewicht statt über Größe und Farbe |

### Bausteine und Layout

| Fundstelle | Befund |
|---|---|
| Startseite, vier gleich große Bereichs-Kacheln | gleiche Karten nebeneinander mit gleichem Aufbau = Vorlagen-Raster |
| `features/dashboard/dash-progress.*`, `travel/overview/trip-overview.scss:173`, `travel/packing/trip-packing.scss:316` | **Fortschrittsringe** (conic-gradient) als Kennzahl-Deko – drei Ringstile im Projekt |
| 44 Radien ≥ 20 px (u. a. `area-deck.scss`, `home-tab.scss`, `dash-progress.scss`, `boarding-pass-view.scss`) | gegen die eigene Skala 8 · 12 · 16; Login-Karte 20, Handy-Blatt 24 |
| Landing-Hero | gestapelt und zentriert (Überschrift, Text, zwei Knöpfe, Bild darunter) = Standard-Vorlage; das Produktbild selbst ist echt und gut |

### Bewegung

| Fundstelle | Befund |
|---|---|
| `features/organization/notes/org-notes.scss:363` | Punkt pulsiert dauerhaft (`infinite alternate`) – nur in Ordnung, wenn er wirklich „wird gespeichert“ anzeigt; sonst gegen `docs/MOTION_GUIDELINES.md` |
| `shared/ui/area-deck/area-deck.scss` | Hover vergrößert die Karte (`scale`) |
| `shared/ui/data/state-block.ts:94` | Lade-Skelett pulsiert – vertretbar, solange wirklich geladen wird |
| Landing: Animated Beam (`shared/ui/animated-beam`) | Effekt aus „Magic UI“ – typisch für KI-Landingpages; hier auf 2 Durchläufe begrenzt, also mild |

### Bilder und Icons

- **Keine KI-Bilder:** `public/images/landing` enthält nur echte Demo-Screenshots und ein Demo-Video. Gut so.
- **Keine Emoji als Icons.** Einzige Ausnahme: „✈ Berlin Wochenende“ als Text-Marke für Reise-Zugehörigkeit
  (`shared/features/connections/link-hints.ts` und vier weitere Stellen) – Zeichen statt Icon aus `app-icon`.
- Eine Icon-Familie (`app-icon`, Linie 1,8) – sauber.

## Was nicht generisch ist (behalten)

Orbit-Logo und Bereichsfarben, Ivory/Midnight, echte Produktansichten statt Stock, die Bordkarte als Moment, konkrete
Alltagsbeispiele auf der Landing („Die alte Waschmaschine“, „Eine Reise nach Berlin“), die Privatsphäre-Tabelle „Wer
sieht was“, Fehlertexte ohne Ausrufezeichen, keine Hype-Wörter, keine unbelegten Zahlen („10.000 Nutzer“).

## Empfehlung (Reihenfolge, nach Freigabe)

1. Copy: Begrüßung zu „Samstag, 12. Dezember“ + Zeile „5 Punkte heute, 2 überfällig“; „auf einen Blick“ und Floskeln
   ersetzen; Ausrufezeichen und Punkte in Kurzzeilen entfernen; Rubriken „Idee für heute“/„Für dich“ sachlich benennen;
   Alex/Ben → Max/Lena.
2. Typografie: 17 Großbuchstaben-Labels auf Satzschreibung, 3× Kursiv entfernen.
3. Finanzen-Dunkelmodus: neutrale Flächen wie die anderen Bereiche, kein Verlauf, keine Glas-Kante.
4. Einladung: Verlauf → Ivory/Nacht; Punktraster prüfen.
5. Kopfkarten der Bereiche: weiß mit Akzent statt vollflächig farbig.
6. Radien auf 8 · 12 · 16; Hover-Scale entfernen; Puls nur bei echtem Live-Zustand.
7. Landing-Hero: Nutzen-Überschrift, links Text, rechts das Produktbild (asymmetrisch).

Alles verfeinert Bestehendes (`docs/BRAND_GOVERNANCE.md` Stufe A/B); keine Identitätsänderung.

## Umsetzungsstand

**18.12.2026 – Text (Empfehlung 1) umgesetzt:** alle Fundstellen der Tabelle „Text“ außer den Gedankenstrichen und
den Punkten in übrigen Kurzzeilen (bewusst nicht pauschal). Zusätzlich blendet die Kopfzeile auf der Startseite ihr
Datum aus, weil der Tag jetzt der Seitentitel ist. **Offen:** Landing-Screenshots (`public/images/landing`) zeigen noch
„Guten Morgen, Sophie!“ und müssen neu aufgenommen werden; Empfehlungen 2–7.
