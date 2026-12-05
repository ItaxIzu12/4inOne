# Lumiknot Travel — Routing

Stand 04.12.2026 · verbindlich. Adressen, Parameter, Deep Links, Zurück-Taste, Neuladen und Berechtigungen von
Reisen. Navigationskarte: `TRAVEL_NAVIGATION_MAP.md`. Oberfläche: `TRAVEL_APP_SHELL.md`.

---

## 1. Routen

| Pfad (App) | Pfad (Demo) | Komponente | Titel |
|---|---|---|---|
| `/reisen` | `/demo/reisen` | `Reisen` (`features/travel/travel.ts`) | „Reisen“ |
| `/reisen/meine-reisen` | `/demo/reisen/meine-reisen` | `Reisen` mit `data.view = 'list'` | „Meine Reisen“ |
| `/reisen/entdecken` | `/demo/reisen/entdecken` | `DiscoverPage` | „Entdecken“ |
| `/reisen/fluege` | `/demo/reisen/fluege` | `FlightsPage` | „Flüge & Bordkarten“ |
| `/reisen/dokumente` | `/demo/reisen/dokumente` | `DocumentsPage` | „Dokumente & Checklisten“ |

Definiert in `app-area.routes.ts` (angemeldet, hinter `authGuard`) und `demo.routes.ts` (Demo-Daten, ohne Anmeldung).
Alle Komponenten werden erst beim Öffnen geladen (`loadComponent`). Die Unterseiten stehen vor `reisen`, damit sie
nicht verdeckt werden. Unbekannte Unterpfade fallen auf `**` → „Seite nicht gefunden“.

Die Testversion ohne Backend (GitHub Pages, `DEMO_ONLY`) leitet alle fünf App-Pfade mit Parametern auf die Demo um
(`app.routes.ts` › `DEMO_ONLY_REDIRECTS`). Alte Adressen `/app/reisen` leiten auf `/reisen` um, Parameter bleiben.

## 2. Parameter (die Adresse ist die Quelle)

| Parameter | Wo | Bedeutung |
|---|---|---|
| `trip=<id>` | `/reisen`, `/reisen/meine-reisen` | öffnet die Reise; unbekannt/fremd → neutrale Meldung „Reise nicht gefunden“ |
| `tab=ablauf\|buchungen\|planung\|packliste\|budget\|dokumente` | mit `trip` | Reiter; ohne = Übersicht. Alt: `packlisten` → `packliste`, `erinnerungen`/`vorbereitung` → `planung` |
| `neu=reise` | `/reisen` | Schnellerfassung von der Startseite: öffnet „Reise erstellen“, Parameter wird ersetzt |
| `idee=<id>` | `/reisen/entdecken` | öffnet eine Idee |
| `#archiv` | `/reisen/fluege` | Sprung zum Archiv |

**Bewusste Abweichung von der Spezifikation § 3.1:** Dort war `/reisen/meine-reisen/<id>` geplant. Gebaut ist
`?trip=<id>` auf beiden Seiten (seit V1, Stufe 6 übernommen). Ein Wechsel hätte alle Links aus Startseite, Kalender,
Suche, Verbindungen, Push und Lesezeichen umgestellt und beim Öffnen einer Reise aus der Übersicht die Seite neu
geladen; der Nutzen (schönere Adresse) rechtfertigt das nicht. Beide Formen `/reisen?trip=` und
`/reisen/meine-reisen?trip=` bleiben gültig und markieren „Meine Reisen“.

## 3. Gemeinsame Routen-Einstellungen

`TRAVEL_ROUTE_OPTIONS` (`features/travel/shared/travel-route-options.ts`) gilt für alle fünf Routen in App und Demo:

- `providers: [{ provide: CONFIRM_DISCARD, useValue: true }]` – Dialoge fragen vor dem Verwerfen von Eingaben nach;
- `canDeactivate: [unsavedChangesGuard]` – ein Seitenwechsel (Link, Untermenü, Zurück-Taste) wartet auf die Antwort.

Die Datei importiert keine Reise-Komponenten, damit die Routen-Dateien klein bleiben.

## 4. Zurück-Taste und Verlauf

| Aktion | Verlauf | Zurück-Taste |
|---|---|---|
| Unterseite wechseln (Untermenü, Pfad, Seitenleiste) | neuer Eintrag | zur vorigen Unterseite |
| Reise öffnen | neuer Eintrag | zur Liste/Übersicht, von der sie geöffnet wurde |
| Reiter wechseln | **ersetzt** den Eintrag (`replaceUrl`) | verlässt die Reise; Neuladen behält den Reiter |
| `?neu=reise`, `?idee=` aufräumen | ersetzt | – |
| Dialog offen, nichts eingegeben | – | Seitenwechsel wie gewohnt |
| Dialog offen, Eingaben vorhanden | – | Rückfrage im Dialog. „Weiter bearbeiten“: Seite bleibt, Verlauf an der alten Stelle (`canceledNavigationResolution: 'computed'`, `app.config.ts`); „Verwerfen“: Seitenwechsel |

Reiterwechsel füllen den Verlauf bewusst nicht: Wer sechs Reiter ansieht, soll mit einem Zurück die Reise verlassen
können. Die Adresse enthält den Reiter trotzdem (Teilen, Lesezeichen, Neuladen).

Zurück-Taste, die nur Parameter ändert (z. B. von `?trip=5` zur Übersicht `/reisen`), bleibt in derselben Komponente;
ein offener Dialog bleibt dann offen, seine Eingaben gehen nicht verloren.

## 5. Deep Links, Neuladen, Anmeldung

- **Direkter Aufruf/Neuladen:** jede Adresse aus § 1–2 lädt die richtige Seite, Reise und den Reiter (Daten neu vom
  Server; offline aus der auf dem Gerät gespeicherten Kopie, Stufe 7).
- **Ohne Sitzung:** `authGuard` leitet zur Anmeldung und merkt das Ziel: `/login?weiter=%2Freisen%3Ftrip%3D5…`. Nach
  der Anmeldung mit Passwort (auch mit zweitem Faktor) und nach dem Verknüpfen eines Kontos geht es dorthin zurück.
  `safeReturnUrl()` lässt nur interne Pfade zu (kein `//…`, kein `https://…`, kein `\`, nicht `/login`, `/demo` …),
  sonst die Startseite. Ohne Netz bleibt es bei `/offline`. Anmeldung über Google/Apple und Registrierung führen wie
  bisher zur Startseite bzw. ins Onboarding (die Rückkehr vom Anbieter trägt kein Ziel).
- **Browsertitel:** Seiten über den Routentitel; eine geöffnete Reise „<Reise> · Reisen | Lumiknot“.

## 6. Berechtigungen

- Alle Reisen-Routen der App liegen hinter `authGuard`; die Demo braucht keine Anmeldung und zeigt nur Demo-Daten.
- Was eine Person sieht, entscheidet allein der Server (`reisen/access.py`, `TRAVEL_SECURITY_MODEL.md`). Eine
  fremde oder gelöschte Reise per Deep Link zeigt dieselbe neutrale Meldung wie eine unbekannte („Reise nicht gefunden
  … oder du hast keinen Zugriff“) – kein Hinweis, ob es sie gibt.
- Bearbeiten-Knöpfe erscheinen nur mit Recht (`isOwner()`); die Navigation selbst ist für alle Rollen gleich.

## 7. Tests

`e2e/reisen-navigation.spec.ts` (Handy 390, Tablet 820, Rechner 1440): direkte Adressen, eine aktive Seite,
Touch-Ziele, keine Überbreite, keine zusätzlichen Menüpunkte, unbekannter Pfad, Reise per Deep Link mit Pfad, Titel,
Neuladen und Zurück-Taste, Pfad am Handy, Rückfrage bei Abbrechen und Zurück-Taste, Schnellaktion und Blatt am Handy.
`e2e/auth-audit.spec.ts`: Ziel bleibt bei der Anmeldung erhalten. Unit: `travel-subnav.spec.ts`,
`auth.guard.spec.ts`, `login.spec.ts`, `modal-form.spec.ts`.
