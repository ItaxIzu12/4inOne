# Lumiknot — Humanizer- und Unslop-Notizen (vor der Umsetzung)

Stand 18.12.2026, Branch `reisen/verbindungen-analyse`. **Nur Notizen, nichts geändert.** Grundlage: Skill „humanizer“
(v5, Muster §1–§26; die Anleitung wurde direkt aus `frontend/.agents/skills/humanizer/SKILL.md` gelesen, weil der Skill
in dieser Sitzung nicht registriert war) und Skill „unslop“ (Damir Sokolovsky, @heydamir, CC BY 4.0).

Geprüft: **2 387 sichtbare Texte** aus allen Vorlagen und TypeScript-Dateien unter `frontend/src/app` (ohne Tests,
Kommentare und Code), dazu alle Stylesheets.

## Kurzurteil

Die Texte sind überwiegend schlicht und konkret: keine Ausrufezeichen mehr, keine Verkaufswörter („nahtlos“, „smart“),
keine Chatbot-Reste, keine geliehene Autorität. Was noch nach Vorlage klingt, sind **Muster im Satzbau**, nicht einzelne
Wörter:

| Muster (Humanizer) | Treffer | Gewicht |
|---|---|---|
| §8 Gedankenstrich als Allzweck-Verbinder („X – Y.“) | 183 Texte (Reisen 54, Haushalt 28, Organisation 25) | **hoch**, das auffälligste Merkmal |
| §6 Dreierlisten („A, B und C“) | 59 Texte | mittel, oft echt, aber als Untertitel-Formel wiederholt |
| §2 Schlusssatz, der nur bewertet („– alles erledigt“, „Das allein reicht nicht.“) | ca. 12 | mittel |
| §26 dieselbe Aussage mehrfach (Privatsphäre-Slogan, „ohne Konto“) | 6 Varianten des Slogans | mittel |
| §1 erfundener Gegensatz („…, statt am Monatsende zu rätseln“) | 2 | niedrig |
| §12 Füllwörter („rechtzeitig“, „im Blick“, „bewusst“) | 9 | niedrig |

## 1. Text-Vorschläge (Humanizer)

### a) Gedankenstriche auflösen (§8)

Nicht alle 183 ändern – nur dort, wo der Strich zwei Gedanken verklebt. Faustregel: Strich → Punkt, Komma oder „und/damit/
sobald“. Repräsentative Fälle:

| Datei | Jetzt | Vorschlag |
|---|---|---|
| `organization/organization.html:13` (Untertitel) | Dein Tag, deine Aufgaben, deine Notizen – nur für dich. | Termine, Aufgaben und Notizen, privat für dich |
| `travel/travel.ts:450` | Ziel und Zeitraum genügen – alles andere kannst du später ergänzen. | Ziel und Zeitraum genügen. Den Rest kannst du später ergänzen. |
| `travel/travel.ts:452` | Was die Reise kosten darf – Ausgaben unterwegs werden davon abgezogen. | Was die Reise kosten darf. Ausgaben unterwegs ziehen wir davon ab. |
| `travel/travel.html:312`, `planning/trip-planning.html:94` | Teilnehmer sehen nur diese Reise – nie deine Finanzen, deinen Haushalt … | Teilnehmer sehen nur diese Reise, nicht deine Finanzen, deinen Haushalt … |
| `travel/discover/discover-page.html:61` | Merke dir Ziele, Orte oder Links – ohne Datum, ganz für dich. | Merke dir Ziele, Orte oder Links, auch ohne Datum. |
| `household/today/today-tab.ts:77` | Die gemeinsame Liste – was jemand einträgt, sehen alle im Haushalt sofort. | Was jemand auf die Liste setzt, sehen alle im Haushalt sofort. |
| `household/today/today-tab.ts:78` | Garantie, Kündigungsfrist, Kosten – Lumiknot erinnert dich rechtzeitig. | Lumiknot erinnert dich vor Garantieende und Kündigungsfrist. |
| `household/shopping/shopping-checkout.html:4` | Tippe an, was fehlte – es bleibt auf der Liste. | Tippe an, was fehlte. Es bleibt auf der Liste. |
| `onboarding/onboarding-page.html:35` | Drei kurze Schritte – danach legst du direkt deinen ersten echten Eintrag an. | Drei kurze Schritte, dann legst du deinen ersten Eintrag an. |
| `onboarding/onboarding-page.html:59` | Teilen ist immer deine Entscheidung – nichts wird automatisch für andere sichtbar. | Andere sehen nur, was du teilst. |
| `login/login.html:8` | … an einem Ort – privat, bis du etwas teilst. | … an einem Ort. Privat, bis du etwas teilst. |
| `core/brand/brand.config.ts:85`, `app.routes.ts:24` (Beschreibung, SEO) | Was zusammengehört, verknüpfst du – und entscheidest selbst, was du teilst. | Was zusammengehört, verknüpfst du. Was du teilst, entscheidest du. |
| `shared/ui/form/place-input.ts:95` | … an die Ortssuche von OpenStreetMap (Photon) – ohne dein Konto und deine IP-Adresse. | … an die Ortssuche von OpenStreetMap (Photon), ohne dein Konto und ohne deine IP-Adresse. |

Behalten: Striche in Bereichsangaben („3.–5. November“), in Zahlen und in echten Einschüben mit Pause.

### b) Leerzustände ohne Bewertungs-Nachsatz (§2)

| Datei | Jetzt | Vorschlag |
|---|---|---|
| `organization/tasks/org-tasks.ts:600` | Die Inbox ist leer – alles einsortiert. | Die Inbox ist leer |
| `organization/tasks/org-tasks.ts:604` | Keine offenen Aufgaben – alles erledigt. | Keine offenen Aufgaben |
| `household/shopping/shopping-templates.html:56` | Die Liste ist leer – trage zuerst etwas ein. | Die Liste ist leer. Trag zuerst etwas ein. |
| `landing/landing.ts:171` | Gleicher Tag, aber kein Bezug zur Reise. Die Zeit allein reicht nie. | Gleicher Tag, aber kein Bezug zur Reise. |
| `landing/landing.ts:189` | Nur der Anbieter ist gleich. Das allein reicht nicht. | Nur der Anbieter ist gleich. |
| `landing/landing.html:274` | Das war ein Ausschnitt. | (streichen, der nächste Satz sagt es konkret) |

### c) Gleiche Aussage, sechs Fassungen (§26)

Der Privatsphäre-Satz steht in sechs Varianten: „Privat, bis du etwas teilst.“ (Fuß), „privat, bis du etwas teilst“
(Login), „Nur für dich – bis du etwas teilst.“ (Registrieren), „Privat als Standard. Geteilt wird nur, was du teilst.“
(Login-Band), „Privat ist die Grundeinstellung.“ (Landing), „… nur was du bewusst teilst, sehen andere.“ (Freigaben).
**Vorschlag:** eine Fassung festlegen – „Privat, bis du etwas teilst.“ – und überall gleich verwenden; Freigaben-Seite
sachlich: „Termine, Aufgaben und Notizen sind privat. Andere sehen nur, was du teilst.“

Ebenso „ohne Konto / ohne Anmeldung / ohne Registrierung / mit Beispieldaten“ fünfmal auf der Landing → im Hero einmal,
danach nur noch „Demo ansehen“.

### d) Bereichsbeschreibungen vereinheitlichen (§6)

Dieselben Bereiche haben verschiedene Dreierlisten: Haushalt „Aufgaben, Einkauf, Geräte und Verträge“ (Registry) vs.
„Aufgaben, Einkauf und Verträge“ (Onboarding); Organisation „Termine, Aufgaben und gemeinsame Kalender“ vs. „Termine,
To-dos und Notizen“. **Vorschlag:** Onboarding liest `BRAND.areas[…].description` aus der Brand-Registry, eine Quelle.

### e) Kleinere Stellen (§1, §12)

| Datei | Jetzt | Vorschlag |
|---|---|---|
| `landing/landing.ts:108` | Du sparst gezielt auf das, was dir wichtig ist, statt am Monatsende zu rätseln. | Du sparst gezielt auf das, was dir wichtig ist. |
| `landing/landing.ts:125` | Garantien, Wartungen und Kündigungsfristen rechtzeitig im Blick. | Garantien, Wartungen und Kündigungsfristen mit Erinnerung. |
| `finance/overview/finance-period.html:135` | Monat im Blick | Dieser Monat |
| `household/today/today-tab.html:25` | Dein Zuhause im Blick | Dein Zuhause heute |
| `sharing/sharing.html:47` | … nur was du bewusst teilst, sehen andere. | … Andere sehen nur, was du teilst. |

**Bewusst behalten:** „Vier Apps wissen nichts voneinander. Dein Alltag schon.“ (Landing) – formal ein Kontrast (§1),
aber er trägt die Positionierung und widerlegt eine echte Annahme. Ebenso „Termine im Kalender, Aufgaben im Kopf,
Notizen irgendwo.“ – Dreierliste mit Absicht und Rhythmus.

## 2. Gestaltung (Unslop) – Stand gegenüber `UNSLOP_AUDIT_2026-12-18.md`

| Punkt | Stand heute | Vorschlag |
|---|---|---|
| Text (Empfehlung 1) | **erledigt** (Commit `4915c0f5`, Screenshots `f0d00a5a`); keine Ausrufezeichen mehr in Vorlagen | – |
| Großbuchstaben-Labels mit Sperrung | **17** Stellen, davon 8 in Reisen | Satzschreibung, Sperrung 0 |
| Kursiv | **3** (Haushalt Aufgaben, Vorräte, Flugkarte) | entfernen, Farbe `--text-secondary` statt Kursiv |
| Finanzen dunkel: Verlauf 135° + Glas-Innenkante + großer Schatten | unverändert (`finance-evergreen-theme.css:61, 112`) | neutrale Fläche, Linie statt Schatten |
| Einladung: Verlauf Blau → Grün | unverändert (`invitation.css:8`) | Ivory/Nacht-Fläche |
| Bereichs-Kopfkarten vollflächig farbig | unverändert (Haushalt, Organisation, Reisen) | weiß mit Akzent (eigene Regel `SECTION_IDENTITY.md`) – Design-Entscheidung, siehe unten |
| Radien ≥ 20 px | **44** Stellen | auf 8 · 12 · 16 |
| Hover vergrößert Karte | 1 (`area-deck.scss`) | Flächenwechsel statt Skalierung |
| Glas-Kopfzeile (`backdrop-filter`) | 2 (Kopfzeile, Dialog-Hintergrund) | Kopfzeile deckend; Dialog-Abdunklung ohne Blur |
| Dauer-Animationen | 12 Treffer, davon Lade-Kreise (in Ordnung), Notizen-Punkt (`org-notes.scss:363`, prüfen), Skelett-Puls (in Ordnung) | Notizen-Punkt nur bei echtem Speichern |
| Fettdruck 700 | 197 Stellen | Überschriften behalten (Markenregel Manrope 700); in Fließtext und Labels auf 600 |
| Landing-Hero gestapelt und zentriert | unverändert | Text links, Produktbild rechts (asymmetrisch) |
| Bordkarten-Streifen (`trip-pass.scss:26`) | Ticket-Textur | **behalten** – gehört zur Welt „Reise“, kein Deko-Slop |

## 3. Was ich vorschlage, in welcher Reihenfolge

1. **Texte §8/§2/§26/§6/§12** (oben 1a–1e): reine Textänderungen, keine Logik; etwa 40 Stellen plus Tests, die Texte
   prüfen. Freigabestufe A (`BRAND_GOVERNANCE.md`).
2. **Typo-Kleinigkeiten:** 17 Großbuchstaben-Labels, 3× Kursiv, Hover-Skalierung, Notizen-Puls.
3. **Flächen:** Finanzen-Dunkelmodus ohne Verlauf/Glas, Einladung ohne Verlauf, Kopfzeile ohne Blur.
4. **Radien** auf die Skala 8 · 12 · 16.
5. **Design-Entscheidungen, nur mit deiner Freigabe:** Bereichs-Kopfkarten weiß statt farbig, Landing-Hero asymmetrisch.
   Beides verändert das Gesamtbild sichtbar; du magst das bestehende Design – deshalb erst Vorschau, dann umsetzen.

Nach jedem Schritt: betroffene Unit-, Playwright- und axe-Tests, Browser hell/dunkel bei 390 px und Desktop,
`DESIGN_SYSTEM.md`/`DESIGN.md` nachziehen.

## Umsetzungsstand

**18.12.2026 – Texte 1a–1e umgesetzt**, außer den drei Fundstellen in `travel/travel.ts:450, 452` und
`travel/travel.html:312`: Diese Dateien hatte eine andere Sitzung gerade offen; sie folgen, sobald deren Arbeit
committet ist. Die Gestaltungspunkte (Abschnitt 2 und 3, Schritte 2–5) sind offen.

**18.12.2026 – Schritt 2 umgesetzt:** 15 Großbuchstaben-Labels, 3× Kursiv. Hover-Vergrößerung war keine (Seitenpunkt in
`area-deck`), Notizen-Puls nur beim Speichern – beide unverändert. Offen: `trip-bookings.scss` (Reisen-Sitzung),
Schritte 3–5.

**18.12.2026 – Schritt 3 umgesetzt:** Finanzen dunkel ohne Verlauf/Glas-Kante/Schatten, Einladung ohne Verlauf,
Kopfzeile und Dialog ohne `backdrop-filter`. Offen: Punktraster `login.scss:37, 228, 673`,
`start-overview.scss:13` (Deko, Entscheidung offen); Schritte 4–5.

**18.12.2026 – Schritt 4 umgesetzt:** 46 Radien über 16 px auf 16 (Kopfkarten 16/8), Landing-Bild verschachtelt 8.
Behalten: Handyrahmen, Bordkarte, `area-deck`. Offen: Schritt 5 (nur mit Freigabe), Punktraster.

**18.12.2026 – Schritt 5 entschieden: bleibt.** Vorschau im Browser (Haushalt-Kopfkarte weiß mit Akzentband;
Landing-Hero Text links, Bild rechts). Entscheidung der Produktverantwortung: beides so lassen. Begründung: Die farbige
Kopfkarte ist der eine starke Moment je Bereich (`SECTION_IDENTITY.md`); der Hero „Text über großem Produktbild“ ist
kein Slop, die geteilte Variante machte das Produktbild klein. Kein Code geändert.

**18.12.2026 – Punktraster entfernt:** `login.scss` (3×) und `start-overview.scss` (1×). Dabei gefunden und behoben:
„Privat, bis du etwas teilst.“ stand im Anmelde-Band doppelt (Einleitung und Schloss-Zeile; Folge von 1a–1e).
