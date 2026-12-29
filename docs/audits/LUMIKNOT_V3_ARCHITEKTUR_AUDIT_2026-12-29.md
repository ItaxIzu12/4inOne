# Lumiknot V3: Architektur- und Abhängigkeitsaudit

Stand 29.12.2026 · **Am 29.12.2026 von Richard freigegeben, Schritt 1 beauftragt.** Grundlage: D42 (`docs/DECISIONS.md`) und `docs/LUMIKNOT_V3_PLAN.md`.
Jeder weitere Schritt aus § 8 braucht seinen Auftrag. Keine bestehende Funktion wird ohne eigene Genehmigung
entfernt; Kandidaten dafür stehen gesammelt in § 7.

## 1. Ergebnis

Die Fachbereiche, das Rechtesystem und die Connection Engine tragen V3. Heute, Plan, Alles und + sind als Stufe 0 bis 4
gebaut und liegen hinter einem ausgeschalteten Schalter. Ein Neubau ist nicht nötig.

Vor dem Einschalten sind fünf Punkte zu klären:

1. **Heute und Plan widersprechen sich bei Reisen.** Ein Programmpunkt ohne Uhrzeit steht in Heute um 12:00 Uhr. Ein
   Termin um 20:00 Uhr in Tokio steht in Heute um 12:00 Uhr deutscher Zeit, in Plan um 20:00 Uhr Ortszeit (§ 4, D1).
2. **Fällt die Organisation aus, fällt Heute ganz aus.** Die Schnittstelle antwortet mit 500. Bei den anderen drei Bereichen
   bleibt der Rest stehen (§ 6, R1).
3. **V3 ist gesichert, aber noch nicht in der CI geprüft.** Der ganze Stand liegt seit 29.12.2026, 09:26 Uhr im Commit
   `90cbf7d7` („test“) auf dem schon gemergten Branch `ci/browsertests-aufteilen`, zusammen mit Skill-Dateien (§ 6, R2).
4. **In Heute kann man nichts abhaken.** Ein Tipp auf eine Aufgabe öffnet den Bereich (§ 5, F1).
5. **Zwei Links öffnen nicht, was sie versprechen,** unabhängig von V3: die Push-Nachricht zu einer Haushaltsaufgabe und
   der Suchtreffer zu einem Gerät. Beide landen nur im richtigen Reiter (§ 7, L1 und L2).

## 2. Umfang und Methode

Gelesen wurden Routen, Hülle, Navigation, Startseite, die vier Bereiche, gemeinsame Bausteine, Tokens, URL-Tabellen und
Rechteklassen des Backends, Connection Engine, Suche, Benachrichtigungen, Demo, Service Worker, Tests und CI. Befunde mit
**[Probe]** wurden zusätzlich nachgestellt: im Backend mit einem Wegwerf-Test gegen eine Testdatenbank, Links in der Demo. Die Entwicklungsdatenbank blieb
unberührt. Nicht geprüft: echte Geräte, Last im Betrieb, der Zielserver.

| Teil | Umfang |
|---|---|
| Frontend (TypeScript je Bereich) | Haushalt 14.208 Zeilen, Reisen 13.810, Organisation 11.597, Finanzen 7.395, Startseite 1.554, Erfassen 736, Plan 519 |
| Backend (Modelle) | Organisation 21, Haushalt 20, core 17, Reisen 17, Finanzen 12, Connections 12 |
| Tests | 28 Full-Stack-Specs, 90 E2E-Dateien mit axe-Prüfung, drei Browserteile in der CI |

## 3. Wiederverwendbare Bausteine und Abhängigkeiten

### Bausteine

| Baustein | Ort | Bewertung |
|---|---|---|
| Bereichsseiten mit `?tab=` und `?trip=` | `features/{finance,household,organization,travel}` | Beibehalten |
| Listen der Unterseiten | `features/*/shared/*-subpages.ts`, `travel-subnav.ts` | Wiederverwenden, Quelle für „Alles“ |
| Öffnen von Formularen über `?neu=` | alle Bereiche | Wiederverwenden für + |
| Tokens, Dunkelmodus, `app-icon`, Dialog, Rückgängig-Meldung | `shared/styles`, `shared/ui` | Beibehalten |
| Sichtbarkeitsregeln je Objektart | `backend/connections/registry.py` | Beibehalten, einzige Quelle für bereichsübergreifendes Lesen |
| Lesen mit Ausfallschutz | `section_reader` in `connections/today.py` | Wiederverwenden für alle vier Bereiche |
| Schutz vor doppeltem Speichern | `core/idempotency.py`, `shared/utils/idempotency.ts` | Wiederverwenden, Abdeckung erweitern |
| Anmeldepunkte zwischen Bereichen | `core/registry.py`, `*/public.py` | Beibehalten |
| Rechte-Matrix | `core/test_permission_matrix.py` | Beibehalten, um Plan ergänzen |

### Abhängigkeiten

- **Backend:** Die Schichten sind sauber. `core` kennt keinen Bereich, nur `connections` kennt alle, und
  `core/test_architecture.py` erzwingt das.
- **Frontend:** Die Prüfung `check-architecture.mjs` überwacht nur Dateien unter `features/`. Neun Dateien in `shared/`, `core/` und
  `layout/` importieren trotzdem aus Bereichen: die Suche, das Verzeichnis, die Hülle, `auto-link-rules.ts` und fünf
  Demo-Dateien. Eine Änderung in einem Bereich kann dadurch die Hülle jeder Seite treffen.
- **Hülle:** Jede Seite bindet `app-shell` selbst ein. Die Hülle enthält alte und neue Navigation nebeneinander, solange der
  Schalter besteht.
- **Demo:** 7.775 Zeilen bilden Schnittstellen im Browser nach. Jede Regeländerung im Backend braucht dort ein Gegenstück.
- **Abfragen [Probe]:** Heute 69, Plan 34, Suche 9 Datenbankabfragen. Die Zahl bleibt mit 40-mal mehr Aufgaben gleich.

## 4. Doppelte Geschäftslogik

| Nr. | Befund | Folge | Einordnung |
|---|---|---|---|
| D1 | Reisetermine werden zweimal gelesen: `today.py › _trip_moments` und `plan.py › _trip_events` **[Probe]** | Heute zeigt falsche Uhrzeiten, siehe § 1 | Zusammenführen |
| D2 | Fällige Aufgaben werden in Heute und Plan getrennt zusammengestellt. Nur Plan weiß, ob jemand abhaken darf **[Probe: 403 für Mitreisende mit Leserecht]** | Abhaken in Heute wäre ohne diese Angabe fehlerhaft | Zusammenführen |
| D3 | Wiederholungen an vier Stellen im Backend: `core/recurrence.py`, `core/rrule.py`, `finanzen/recurrence.py`, `haushalt/recurrence.py`; `add_months` doppelt | Abweichung am Monatsende möglich, bisher keine gefunden | Zusammenführen, nur `add_months` |
| D4 | Datumshelfer (`isoDay`, `addDays`, `addMonths`) in über 20 Frontend-Dateien, 30 eigene Datumsformatierer in 14 Dateien | Gleiche Fehler müssen mehrfach behoben werden | Zusammenführen, je Bereich bei Gelegenheit |
| D5 | Einkaufsregeln in Python und TypeScript (`guess_section`, `normalize_quantity`) | Für die Offline-Liste nötig | Beibehalten, gemeinsame Beispielfälle testen |
| D6 | Zwei Eingabedeutungen: `parseCapture` bei Aufgaben, `interpret` bei + | „morgen“ kann je nach Ort anders wirken | Zurückstellen bis nach dem Test |
| D7 | Vier Übersichten (Heute, Organisation, Haushalt, Reisen) zeigen teils dieselben Aufgaben | Nutzer sehen Gleiches an mehreren Orten | Beibehalten, nach dem Test bewerten |
| D8 | Alte Finanz-Schnittstelle neben `/finanzen/private/`. Das Frontend nutzt sie nicht mehr; Änderungen an den alten Haushaltsfinanzen sind gesperrt | Zusätzliche Fläche für Fehler und Rechteprüfungen | Zurückstellen, § 7 |

## 5. Navigation, UX und fehlende Funktionen

### Navigation und UX

| Nr. | Befund | Einordnung |
|---|---|---|
| N1 | Zwei Navigationen in einer Hülle; jede Änderung muss beide bedienen | Überarbeiten, erst nach dem Einschalten |
| N2 | „Aufgaben“ steht unter Organisation, Haushalt und Reisen, dazu in Plan. In „Alles“ trennt nur der Bereichsname | Überarbeiten, Texte |
| N3 | Haushaltsverträge erreicht man über `?bereich=vertraege`, die Ansicht dazu liegt in Finanzen | Beibehalten (D27) |
| N4 | Rückmeldungen aus Plan und Alles landen als „GENERAL“, der Ort geht verloren (`feedbackArea`) | Überarbeiten |
| N5 | 38 verschiedene Umbruchbreiten, festgelegt sind vier; 269 feste Farbwerte außerhalb der Token-Dateien | Überarbeiten, je Bereich mit Bildvergleich |
| N6 | Mehrere Namensschemata für Knöpfe (`btn-primary`, `btn--primary`, `mf-btn--primary`, `primary`) | Zusammenführen, je Bereich |

### Fehlende Funktionen

| Nr. | Ziel | Lücke | Einordnung |
|---|---|---|---|
| F1 | Heute | Aufgaben abhaken, mit Rückgängig | Wiederverwenden (Logik aus Plan) |
| F2 | Heute | Termine aus abonnierten Kalendern fehlen, Plan zeigt sie | Zusammenführen mit D1 |
| F3 | Plan | Eingeplante Zeitblöcke und Projektfristen fehlen | Zurückstellen |
| F4 | Plan | Ohne Netz nicht verfügbar | Zurückstellen |
| F5 | Plan | Höchstens 200 Aufgaben je Bereich; die Seite weist darauf hin | Beibehalten |
| F6 | Alles, Suche | Einkaufsartikel, Vorräte, Reisebuchungen, Reisedokumente und Personen werden nicht gefunden | Überarbeiten, je Art mit Rechtetest |
| F7 | Glocke | Zeigt nur Reise-Erinnerungen. Organisation und Haushalt melden sich nur per Push oder E-Mail | Überarbeiten (`reminder_notices` ist vorhanden) |
| F8 | + | Haushaltsaufgaben und Reiseausgaben nur über die Formulare | Zurückstellen |

## 6. Sicherheit und Datenintegrität

Im Rechtesystem habe ich keine Lücke gefunden. Die Suche, Heute und Plan lesen über die Regeln der Bereiche. Listen und
Einzelobjekte prüft die Rechte-Matrix, Plan hat 21 eigene Tests.

| Nr. | Schwere | Befund | Einordnung |
|---|---|---|---|
| R1 | hoch | `today_data` läuft außerhalb des Ausfallschutzes: Fehler in der Organisation, Antwort 500 für ganz Heute **[Probe]**. Plan antwortet im selben Fall mit 200 | Überarbeiten |
| R2 | mittel | V3 steckt als ein Commit mit Skill-Dateien und `skills-lock.json` auf einem gemergten Branch; ohne offenen PR prüft die CI ihn nicht | Eigener Branch und PR, braucht Richards Auftrag |
| R3 | mittel | Migration `core/0033` (Favoriten) fehlt in der Entwicklungsdatenbank. Ohne sie scheitert der Zugriff auf die Einstellungen | Vor dem Ausprobieren mit Konto anwenden, vorher Sicherung |
| R4 | mittel | Anlegen ohne Schutz vor doppeltem Senden: Haushaltsaufgaben, Inventar und Verträge, Vorratsprodukte, Einkaufslisten, Reisedokumente, Reiseideen, Meilensteine, Zeitblöcke | Wiederverwenden (`@idempotent`) |
| R5 | mittel | Versionsprüfung gegen gleichzeitiges Überschreiben gibt es in der Organisation und in Teilen des Haushalts, nicht bei Haushaltsaufgaben, Finanzen und Reisen. Bei geteilten Objekten gewinnt die letzte Änderung | Überarbeiten, zuerst Haushaltsaufgaben und Reiseprogramm; braucht Migrationen |
| R6 | niedrig | Die allgemeine Matrix prüft Heute, aber nicht Plan. Neue Personas würden dort Plan nicht mitprüfen | Überarbeiten |
| R7 | niedrig | Offline liegen Bordkarten und Reisedokumente auf dem Gerät. Beim Abmelden werden sie gelöscht | Beibehalten |

## 7. Routen und Deep Links

Keine Adresse entfällt. Damit L1 und L2 auch für schon zugestellte Nachrichten wirken, lernt die Seite den zweiten Namen; der
Server muss nichts ändern. Neu sind nur `/plan` und `/alles`; ohne Schalter führen sie auf „Seite nicht gefunden“.

| Adresse | Genutzt von | Nach dem Einschalten | Einordnung |
|---|---|---|---|
| `/` | Lesezeichen, installierte App | Angemeldet: neues Heute. Sonst Landingpage, unverändert | Beibehalten |
| `/plan`, `/alles` | Navigation | Neu, brauchen die Hülle ohne Marketing-Kopfzeile (`shell: 'bare'`) | Beibehalten |
| `/finanzen`, `/haushalt`, `/organisation`, `/reisen/…` mit Parametern | Push, E-Mail, Suche, Glocke, rund 65 Stellen im Frontend | Unverändert, in der Navigation unter „Alles“ | Beibehalten |
| `/organisation?kind=task&id=…`, `…kind=event&id=…` | Push, Suche | Unverändert | Beibehalten |
| **L1** `/haushalt?tab=aufgaben&aufgabe=…` | Push | **Schon heute fehlerhaft [Probe]:** Die Seite kennt nur `task=`, die Aufgabe öffnet sich nicht | Überarbeiten: Seite versteht beide Namen |
| **L2** `/haushalt?tab=inventar&entry=…` | Suche, auch in der Demo | **Schon heute fehlerhaft [Probe]:** Das Inventar kennt nur `gegenstand=`, das Gerät öffnet sich nicht | Überarbeiten: Seite versteht beide Namen |
| `/haushalt?bereich=vertraege&entry=…` | Suche | Unverändert | Beibehalten |
| `/app/*`, `/haushaltsfinanzen` | alte Links | Weiterleitungen bleiben samt Parametern | Beibehalten |
| `/demo/*` | Landingpage, Demo-Version auf Pages | Spiegelt alle Adressen | Beibehalten |
| `/offline` | Service Worker | Unverändert: Einkaufsliste und Bordkarten | Beibehalten |

**Kandidaten zum Entfernen, jeweils nur mit eigener Genehmigung:** die ungenutzten Bausteine `area-deck`, `area-preview`,
`date-time-picker`, `icon-document` und `illustration-home`; die alte Finanz-Schnittstelle (enthält noch lesbare Daten);
die alte Navigation nach dem Einschalten. Bis dahin gilt: Zurückstellen.

## 8. Refactoring-Plan

Jeder Schritt ist ein eigener Commit und endet mit allen Tests. Zurück geht es bis Schritt 6 über den Schalter oder das
Zurücknehmen des Commits.

| Schritt | Inhalt | Hängt ab von | Risiko | Abnahme |
|---|---|---|---|---|
| **1 Eigener Branch** | V3 aus `90cbf7d7` auf einen eigenen Branch übernehmen, PR gegen `main` (R2) | Auftrag zum Committen und Pushen | Skill-Dateien geraten mit in den PR | Nur V3-Dateien im PR, CI grün, Schalter aus, alte Navigation unverändert |
| **2 Heute richtigstellen** | Organisation in den Ausfallschutz (R1), Reisetermine aus einer Quelle (D1), abonnierte Kalender (F2) | 1 | Die Antwort von `/today/` nutzen auch Startseite, Demo und E-Mail | Ausfall jedes Bereichs ergibt 200 mit Hinweis; Termin ohne Uhrzeit ohne 12:00; Tokio 20:00 in Heute und Plan gleich |
| **3 Abhaken in Heute** | Aufgabenliste und `can_complete` gemeinsam mit Plan (D2, F1) | 2 | Doppeltes Abhaken bei Routinen | Abhaken und Rückgängig in allen drei Bereichen; gesperrt für Leserecht; axe grün |
| **4 Daten absichern** | Schutz vor doppeltem Senden (R4), Plan in die Rechte-Matrix (R6), Links L1 und L2, Test für alle vom Server erzeugten Links, zwei zeitabhängige Tests (§ 9) | 1 | Gering, keine Migration | Gleicher Schlüssel zweimal gesendet ergibt ein Objekt, je Endpunkt getestet; jeder Link aus Push, Suche und Glocke öffnet den Eintrag |
| **5 Test mit fünf Personen** | Sechs Testaufgaben aus dem V3-Plan, neue Navigation auf Testgeräten | 2, 3 | Ergebnis kann die Struktur in Frage stellen | Mindestens vier von fünf lösen jede Aufgabe ohne Hilfe |
| **6 Einschalten** | `navigationV3` in allen Umgebungen an, Migration `core/0033`, Texte (N2, N4) | 4, 5 und Freigabe | Gewohnte Wege ändern sich für alle | Alle alten Adressen öffnen dasselbe wie vorher; Demo und Pages mitgezogen; Rückweg über den Schalter geprobt |
| **7 Hülle aufräumen** | Verzeichnis und Suche von den Bereichen lösen, Architekturprüfung auf `shared`, `core`, `layout` ausweiten; alte Navigation entfernen | 6, vier Wochen Betrieb, Genehmigung | Trifft jede Seite | Prüfung verbietet neue Importe aus Bereichen; Startpaket nicht größer |
| **8 Lücken schließen** | Suche (F6), Glocke (F7), Versionsprüfung (R5) | 6 | Migrationen für R5; mehr Treffer bedeuten mehr Rechtefälle | Je neue Art ein Rechtetest mit fremdem Haushalt, Mitreisenden und Kind-Konto |
| **9 Gestaltung vereinheitlichen** | Umbruchbreiten, Farben, Knöpfe (N5, N6), Datumshelfer (D3, D4), ein Bereich je Schritt | 7 | Kleine sichtbare Verschiebungen | Bildvergleich hell und dunkel, 390 px und Rechner |

**Stand 29.12.2026:** Schritt 1 steht in PR 25. Schritt 2 ist auf dem Branch `navigation/v3-heute-korrekturen` gebaut: R1, D1
und F2 sind behoben, die Abnahme steht als Test in `connections/tests/test_today.py`. Einzelheiten in `docs/DASHBOARD_V1.md`.
Schritt 3 liegt auf demselben Branch: D2 und F1 sind erledigt, Heute hakt mit derselben Logik ab wie Plan (nur mit Schalter).
Schritt 4 ist gebaut: R4, R6, L1 und L2 sind behoben. Die Abnahme steht in `core/test_idempotency.py` (je Endpunkt),
`core/test_permission_matrix.py`, `connections/tests/test_server_links.py` und `frontend/e2e/server-links.spec.ts`. Dabei
zusätzlich behoben: Treffer zu archivierten Aufgaben, Treffer bei schon geöffneter Seite, Links auf Haushaltsaufgaben in der Demo.
Die Befunde oben beschreiben den Stand vor den Schritten.

Schritt 2 und 4 sind voneinander unabhängig. Das neue Aussehen (E4) ist nicht Teil dieses Plans und braucht eine eigene
Freigabe. Zurückgestellt bleiben D6, D8, F3, F4 und F8.

## 9. Baseline der Tests

Gemessen am 29.12.2026 auf dem Arbeitsstand mit Stufe 0 bis 4, Schalter aus.

| Prüfung | Ergebnis |
|---|---|
| Backend (`pytest`, PostgreSQL 16, sechs Teile) | **2795 bestanden** |
| Unit-Tests (`ng test`) | **1199 bestanden** in 163 Dateien |
| Browsertests Chromium (1142) | **1125 bestanden, 16 übersprungen, 1 rot** |
| Full-Stack, 1. Lauf (42) | **41 bestanden, 1 rot** |
| Full-Stack, 2. Lauf auf ruhigem Rechner | **42 bestanden** |
| `manage.py check`, `makemigrations --check` | ohne Befund, keine offenen Modelländerungen |
| `ng build` | erfolgreich, Startpaket 437 kB |
| `check:architecture`, `check:brand`, `check:docs` | ohne Befund |

**Die beiden roten Tests** liefen, während der Rechner stark ausgelastet war (Last um 30 bei 10 Kernen, auch durch ein
anderes Projekt). Beide bestanden danach einzeln dreimal hintereinander:

- `e2e/save-feedback.spec.ts` (1440 px): Die Meldung schließt nach rund 5 Sekunden von selbst. Der Test fand ihren
  Schließen-Knopf nach der axe-Prüfung nicht mehr. Wahrscheinliche Ursache ist die langsame Prüfung unter Last. Der ganze
  Browserlauf wurde danach nicht wiederholt.
- `e2e-fullstack/planner-phase11.spec.ts`: Die Zeitgrenze von 60 Sekunden lief beim Neuladen ab. Notiz und Termin hatte der
  Server da schon angenommen (201).

Beide Tests hängen an festen Zeiten und können in der CI wieder ausfallen. Einordnung: Überarbeiten, in Schritt 4.
Seit Schritt 4 hält der erste die Meldung mit dem Mauszeiger offen, der zweite hat 150 Sekunden Zeit.

**Nicht gelaufen:** WebKit (`mobile-safari`), `build:pages`, `pip-audit`, die Prüfungen in `deploy/` und Tests auf echten Geräten.
Der letzte CI-Lauf auf `main` (PR 24, 28.12.2026) ist grün, enthält V3 aber nicht.
