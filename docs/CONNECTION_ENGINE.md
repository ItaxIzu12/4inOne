# Lumiknot — Connection Engine V1

## Purpose

A Connection expresses one idea:

> **These two existing things belong together.**

A connection is not the domain object itself, and it is not an automation.

## Why it exists

Without an explicit connection layer, cross-domain logic tends to become hard-coded foreign keys and hidden side effects.

The Connection Engine gives the product a controlled way to connect independently useful domain objects.

## V1 scope

Implement V1 only after the underlying domains involved are stable enough to trust.

V1 should support:

- create a supported connection;
- list connections for an object;
- show connected items in a simple UI;
- delete a connection;
- enforce permissions;
- prevent invalid/duplicate/self links.

Do not implement automations in V1.

## Recommended first connection types

Start small. Good candidates include:

- Task ↔ CalendarEvent
- SavingsGoal ↔ Task
- HouseholdTask ↔ CalendarEvent

If Reisen is stable:

- Trip ↔ Task
- Trip ↔ CalendarEvent
- Trip ↔ Budget/SavingsGoal where the existing finance model supports it safely

Do not create dozens of relation types at once.

## Data shape

Conceptual fields:

```text
id
source_domain
source_type
source_id
target_domain
target_type
target_id
relation_type
origin
created_by
created_at
```

`origin` may later support values such as:

- MANUAL
- SUGGESTED
- AUTOMATED

Use typed enums/choices rather than arbitrary strings.

The exact implementation must adapt to the current Django model structure.

## Validation

Reject:

- self-links;
- duplicates;
- nonexistent endpoints;
- unsupported type combinations;
- connections where the actor lacks required access.

Normalize direction if a relation is semantically symmetric, or explicitly document direction when it matters.

## Service layer

Prefer explicit cross-domain services/functions such as:

```text
create_connection(...)
delete_connection(...)
get_connections_for_object(...)
user_can_view_endpoint(...)
```

Do not spread permission and relation logic across random views/components.

## API direction

Conceptual endpoints:

```text
POST   /api/connections/
GET    /api/connections/?object_type=TASK&object_id=123
DELETE /api/connections/{id}/
```

Adapt to the existing API style instead of forcing these exact paths.

## UI

Use user language such as:

- “Verknüpft mit”
- “Verknüpfen”
- “Verbindung entfernen”

Avoid technical terms like source node/target node.

Do not build a huge graph visualization for V1. A compact connected-items list is usually better.

## Permission invariant

> **A connection never grants access.**

If the user cannot access the target object, the connection must not leak target details.

## Implementierter Stand (V1, 10.10.2026)

Code: `backend/connections/` (registry.py = einzige Stelle, die die Domains kennt; services.py = alle Regeln),
Frontend `shared/features/connections/` (`<app-connections>`).

- **Typen (Allowlist):** `TASK`, `CALENDAR_EVENT` (Organisation), `SAVINGS_GOAL` (Finanzen), `HOUSEHOLD_TASK`
  (Haushalt), `TRIP` (Reisen). `BUDGET` ist vorgesehen, aber in keinem Paar. Erlaubte Paare und Relationen nur in
  `registry.ALLOWED_PAIRS`; Standardrelation je Paar.
- **Ungerichtet:** Jedes Paar hat eine feste gespeicherte Richtung (`canonical_pair`), A↔B und B↔A sind dieselbe
  Zeile. Duplikate verhindert die Datenbank (`unique_connection_pair`), Selbstverbindungen ein Check-Constraint;
  gleichzeitige Anfragen enden als 409, nie als 500.
- **Sehen** = beide Seiten im Queryset `Kind.visible` (dieselbe Regel wie die Domain-API). Sonst taucht die
  Verbindung nirgends auf — kein Zähler, kein maskierter Eintrag. Fremd und nicht vorhanden sind identisch (404).
- **Verknüpfen** = beide Seiten im Queryset `Kind.editable` (Schreibrecht der Domain): Reise nur Ersteller:in und
  Teilnehmende mit Rolle OWNER/EDITOR, VIEWER nicht. Sichtbar, aber nur lesbar → 403.
- **Entfernen** = wer die Verbindung angelegt hat oder beide Seiten bearbeiten darf. Die Liste liefert dafür
  `can_delete`; das Frontend zeigt „Entfernen“ nur dann. Entfernen löst nur den Zusammenhang, beide Objekte bleiben.
- **Server bestimmt** `origin` (MANUAL; SUGGESTED nur über angenommene Vorschläge), `created_by` (request.user),
  `created_at`. IDs 1 … 2⁶³−1, sonst 400 (Body) bzw. 404 (Pfad).
- **Limit** 50 je Objekt zählt nur die eigenen Verbindungen (sonst verriete die Meldung versteckte fremde).
- **Gelöschte Objekte:** `post_delete`-Signale entfernen die Verbindungen sofort; `prune_connections` räumt
  Waisen auf, die an Signalen vorbei entstanden sind. Nicht auflösbare Seiten werden nie angezeigt.
- **Ausgabe:** `id`, `can_delete`, `relation_type`/`relation_label`, `origin`, `created_at`, `source`/`target`/`other`
  als `{type, id, title, subtitle, domain}` — nur für sichtbare Objekte, keine verschachtelten Domain-Objekte.
- **Schreib-Drosselung:** `connections_write` (Standard 60/min pro Person). Antworten `Cache-Control: no-store`.
- **UI:** „Verknüpft mit“ in den Bearbeiten-Dialogen von Sparziel, Reise, Haushaltsaufgabe, Aufgabe und Termin;
  „+ Verknüpfen“ öffnet den Assistenten (Art → Objekt aus serverseitig gefilterten Kandidaten → bestätigen).
  Fehler (403/404/409/429/Netzwerk) als verständlicher Text, nie die Serverantwort.
- **Bereits vorhanden, nicht V1-Kern:** Reise-Vorschläge (`suggestions.py`) und „Heute“/Reise-Übersicht lesen nur
  eigene bzw. sichtbare Daten; angenommene Vorschläge verknüpfen nur, wenn die Person beide Seiten bearbeiten darf.

## Tests

At minimum test:

- user can connect two accessible own objects;
- user cannot connect to another user's inaccessible object;
- user cannot read a connection that would leak inaccessible data;
- user cannot delete unauthorized connections;
- duplicate rejected;
- self-link rejected;
- invalid relation type rejected;
- nonexistent target rejected.

## Suggestions V1 — Verknüpfungs-Vorschläge (11.10.2026)

Code: `backend/connections/link_suggestions.py`, API `/api/v1/connections/link-suggestions/` (`GET ?object_type=&object_id=`,
`POST accept/ {key}`, `POST dismiss/ {key}`), Frontend im Abschnitt „Verknüpft mit“ und eine Karte in „Für dich“.

- **Ablauf:** erkennen → erklären → vorschlagen → die Person entscheidet. Nichts wird automatisch verknüpft;
  „Verknüpfen“ ruft `services.create_connection(origin=SUGGESTED)` mit allen Prüfungen der Engine. Sonst ändert
  Annehmen nichts (kein Datum, Status, Betrag).
- **Nicht gespeichert:** Vorschläge werden bei jedem Aufruf aus den aktuellen Daten berechnet. Damit gibt es keine
  doppelten oder veralteten Einträge; gelöschte Objekte, entzogene Rechte, inzwischen bestehende Verbindungen
  und vorbei- oder abgesagte Reisen fallen automatisch weg. Gespeichert wird nur „Nicht relevant“
  (`SuggestionDismissal`, Schlüssel `link:<Quelle>:<id>:<Ziel>:<id>` in kanonischer Richtung) — dauerhaft für
  dieses Paar und diese Person. Status-Entsprechung: PENDING = berechnet, ACCEPTED = Verbindung existiert,
  DISMISSED = Ablehnung gespeichert, EXPIRED = Regel greift nicht mehr.
- **Nur Bearbeitbares:** Kandidaten kommen aus `Kind.editable` beider Seiten — was die Person nicht sehen oder nicht
  verknüpfen darf, kommt in keiner Rechnung vor (kein Titel, keine ID, kein Zähler).
- **Regeln** (Allowlist, je Paar eine Funktion, Schwelle 0,7):

  | Paar | Signale | reason_code |
  |---|---|---|
  | Reise ↔ Aufgabe | nennt das Reiseziel als ganzes Wort **und** (fällig 30 Tage vor bis Reiseende **oder** Reisewort wie Hotel, Zug, Visum); nur Wortanfang („Berliner …“) braucht beides. Ohne Ortsnennung: Reisewort **und** fällig in den 14 Tagen vor Reisebeginn **und** genau eine Reise kommt in Frage | DATE_AND_CONTEXT_MATCH / MATCHING_DESTINATION / TRAVEL_PREPARATION |
  | Reise ↔ Termin | im Reisezeitraum ±1 Tag **und** nennt das Ziel; nur ein Reisewort reicht nur am An-/Abreisetag | DATE_AND_CONTEXT_MATCH |
  | Reise ↔ Sparziel | nennt das Reiseziel als ganzes Wort **und** (Reisebezug wie Urlaub, Reisekasse **oder** Zieldatum bis 180 Tage vor der Reise) | MATCHING_TITLE |
  | Gerät ↔ Sparziel | Sparziel nennt den Gerätenamen | DEVICE_SAVINGS_GOAL_MATCH |
  | Vertrag ↔ Aufgabe | Vertragswort (kündigen, Tarif, Rechnung, Hotline …) **und** Anbieter oder Vertragsname — oder Anbieter **und** Vertragsname. Anbieter oder Name allein reichen nicht | CONTRACT_TASK_MATCH |

  Qualitätskatalog mit realistischen Fällen (hilfreich / möglich / falsch): `connections/tests/test_suggestion_quality.py`.
  Jede Regeländerung muss ihn bestehen.

  Textvergleich: Kleinschreibung, Umlaute gefaltet, Satzzeichen weg, Füllwörter und zu allgemeine Wörter
  (Reise, Urlaub, neu, prüfen …) gestrichen, Wörter ab 4 Buchstaben (Reiseziele ab 3, z. B. „Rom“); gleich oder
  gemeinsamer Wortanfang ab 5 Buchstaben (zählt schwächer). Gleiche Zeit allein reicht nie.
- **Reihenfolge:** Punktzahl, dann was zuerst ansteht (Reisebeginn, Fälligkeit), dann Schlüssel. Höchstens drei je
  Objekt; „Für dich“ zeigt höchstens einen mit Punktzahl ≥ 0,8 und nur, wenn sonst nichts ansteht.
- **Erklärung:** jeder Vorschlag hat `reason` in Alltagssprache („Die Aufgabe erwähnt „Berlin“ und ist kurz vor
  deiner Reise fällig.“). Keine Prozentzahlen; Regel und Punktzahl nur mit `DEBUG` im Feld `debug`.
- **Annehmen/Ablehnen** nimmt nur den Schlüssel an und berechnet den Vorschlag für die anfragende Person neu —
  gefälschte, fremde, abgelaufene oder schon abgelehnte Schlüssel → 404 ohne Details.
- **Neue Typen dafür:** `DEVICE` und `CONTRACT` (Haushaltsordner; sichtbar wie in der Haushalt-API: Mitglieder,
  keine Kind-Konten). Neue Paare: Reise↔Aufgabe, Reise↔Termin, Gerät↔Sparziel, Vertrag↔Aufgabe.
- **Getrennt davon** bleiben die älteren Reise-Hinweise (`suggestions.py`: Sparziel anlegen, Aufgabe verschieben/
  übergeben) — bewusst ausgelöste Aktionen, keine Verknüpfungs-Vorschläge.

## Sichtbar machen (31.10.2026)

Keine neuen Arten, Paare oder Regeln — die bestehenden Verknüpfungen erscheinen jetzt auf den Hauptansichten statt nur
in den Bearbeiten-Dialogen.

- **Sammel-Endpunkt (nur lesend):** `GET /api/v1/connections/summary/?object_type=CALENDAR_EVENT&ids=1,2,3` →
  `{"1": [{type, id, title, subtitle, domain}, …]}`. `services.get_connection_summary`: dieselbe Regel wie die Liste
  je Objekt (beide Seiten sichtbar, sonst taucht die Verbindung nicht auf); fremde/unbekannte IDs fehlen einfach —
  nicht von „nicht vorhanden“ zu unterscheiden, kein Zähler. 1 … 200 IDs (`SUMMARY_MAX_IDS`), jede 1 … 2⁶³−1, sonst
  400. Eine Abfrage für die Verbindungen plus eine je Objekttyp, unabhängig von der Anzahl. `Cache-Control: no-store`,
  nur eingeloggt; Lesen ist wie die übrigen GETs nicht gedrosselt. Tests: `connections/tests/test_connection_summary.py`
  (sichtbare Gegenstücke, private Seite der Mitreisenden bleibt verborgen, Fremde → leer, entzogener Reisezugriff
  blendet sofort aus, ungültige Abfragen → 400, anonym abgelehnt, feste Abfragezahl).
- **Frontend:** `shared/features/connections/link-hints.ts` — `connectionHints(type, ids)` (ein Abruf je Liste, Fehler bleiben
  still) und `<app-link-hints>` (Marken in Bereichsfarbe mit Symbol, nicht klickbar, „verknüpft mit …“ für
  Screenreader, höchstens 2 + „+n“). Eingesetzt in Organisation (Heute: Tageslinie und Aufgaben; Kalender-Agenda;
  Aufgaben), Haushalt (Heute fällig; Aufgaben) und Finanzen (Sparziel-Karten).
- **Reise › Übersicht:** Karte „Gehört zu dieser Reise“ = `<app-connections variant="card" heading="…">` — dieselbe
  Komponente wie im Dialog (Liste, Vorschläge mit Begründung, „+ Verknüpfen“, „Verbindung entfernen“).
- **Demo:** `DemoConnectionsApi` (nur unter `/demo`, im Browser): Berlin-Reise ↔ Termin „Museumsinsel-Führung“ und ↔
  Haushaltsaufgabe „Pflanzen gießen“, Sparziel „Badmintonschuhe“ ↔ Aufgabe „Badmintonschuhe vergleichen“, Vorschlag
  Reise ↔ „Bahn-Tickets ausdrucken“. Paare spiegeln `ALLOWED_PAIRS`. Links aus „Verknüpft mit“ führen in der Demo nach
  `/demo/…`.

## V2 — abgeleitete Verbindungen (01.11.2026)

Siehe `CONNECTION_ENGINE_V2_AUDIT.md` (Architektur, Regeln, API), `CONNECTION_ENGINE_V2_TEST_REPORT.md` (QA-01 … QA-14).
Kurz: `connections/auto_links.py` + `AutoLink`/`AutoLinkEvent`. Eine Quelle (Vertrag, Gerät, Reise, Sparziel, Haushalt),
Anzeige in Finanzen („Geplant“) und Organisation (Kalender, Aufgaben) wird bei jedem Lesen berechnet — keine Kopien,
keine Buchungen, keine Zahlungen. V1-Verbindungen bleiben unverändert.

## Auswahl nach Sinn, Demo aus echten Daten, Testmatrix (13./14.11.2026)

- **Auswahl beim manuellen Verknüpfen:** `connections/relevance.py` bewertet je Arten-Paar, ob ein Eintrag erkennbar
  passt (gleiches Stichwort, Reise-/Vertragswort, Datum in oder kurz vor der Reise, Haushaltsaufgaben, die zuhause
  weiterlaufen). `candidates` liefert `fits`, Passendes zuerst; ohne Suche zeigt die Oberfläche nur Passendes, der Rest
  bleibt über die Suche erreichbar. Grenze: Wörter zählen nur als ganzes Wort bzw. als Wortanfang ab 5 Buchstaben –
  „Stromtarif“ enthält für die Regel kein „Tarif“.
- **Demo = Backend:** `frontend/src/app/shared/features/connections/demo-connections-api.ts` baut den Bestand live aus den
  Demo-Bereichen (Reisen, Termine, Aufgaben, Sparziele, Haushaltsaufgaben, Geräte, Verträge), kennt alle 9 Paare und
  nutzt `connection-relevance.ts` (Spiegel von `relevance.py`). Gelöschte Demo-Einträge nehmen ihre Verknüpfungen mit,
  neue sind sofort verknüpfbar. In der Demo zeigen jetzt auch Haushaltsaufgaben, Geräte und Verträge (Text-IDs) ihren
  Abschnitt „Verknüpft mit“.
- **Tests:** `tests/test_matrix.py` – jedes erlaubte Paar (anlegen auch „falsch herum“, beidseitig sichtbar, kein
  Duplikat, Auswahl mit `fits`, Fremde 404, Quelle gelöscht → nur die Verknüpfung weg) und jede automatische Verbindung
  (erscheint, Pause blendet aus, Fortsetzen zeigt wieder, Fremde 404, Quelle gelöscht → Verbindung weg); eine neue Art
  ohne Eintrag in der Matrix lässt den Test scheitern. `tests/test_demo_mirror.py` liest den Demo-Code und prüft Paare,
  Bezeichnungen, Wortlisten und Fristen gegen das Backend. `tests/test_relevance.py` und
  `connection-relevance.spec.ts` prüfen dieselben Fälle.

## Neue Paare und Vorschläge (14.11.2026, Nutzerentscheidung)

- **Paare (jetzt 12):** Gerät ↔ Haushaltsaufgabe („Aufgabe für“, z. B. Flusensieb reinigen), Gerät ↔ Aufgabe
  („Aufgabe für“, z. B. Reparatur anfragen), Reise ↔ Vertrag („Gehört zusammen“, z. B. Reiseversicherung).
  Bewusst nicht: Haushaltsaufgabe ↔ Aufgabe (dieselbe Sache doppelt), Vertrag ↔ Termin.
- **„Passt dazu“ für die neuen Paare:** Gerät ↔ (Haushalts-)Aufgabe bei gleichem Stichwort oder Pflegewort
  (reinigen, entkalken, Reparatur, Filter …) – ein Pflegewort zählt nicht, wenn die Aufgabe ein ANDERES Gerät nennt
  („Kühlschrank reinigen“ passt nicht zur Waschmaschine). Reise ↔ Vertrag, wenn der Vertragsname auf Reise hindeutet
  (auch als Wortteil: Reise-, Urlaubs-, Auslands-, Mietwagen-, Roaming-).
- **Vorschläge (jetzt 7 Regeln):**
  - Sparziel ↔ Aufgabe: dasselbe Stichwort („Badmintonschuhe“ ↔ „Badmintonschuhe vergleichen“), Begründung „Beide
    erwähnen …“; genau gleiches Wort 0,8, Wortanfang 0,7.
  - Reise ↔ Haushaltsaufgabe: nur, was während der Reise **nicht warten kann** – alle 1–3 Tage (Pflanzen, Haustier) oder
    einmalig genau in der Reisezeit; „Fällig am …, während du unterwegs bist – kläre, wer sich darum kümmert.“
    Wöchentliches Putzen wartet; ohne diese Grenze verdrängte eine Flut solcher Vorschläge die wichtigen (beim Testen
    für die Demo-Reise Berlin: Bad putzen, Wäsche, Küche …).
- Demo rechnet dieselben zwei Vorschläge selbst (connection-relevance.ts `dueDuring`, `URGENT_EVERY_DAYS`);
  test_demo_mirror.py prüft auch Pflegewörter, Reise-Vertrags-Wortteile und die 3-Tage-Grenze.

## Reisebudget in Finanzen – TRIP_FINANCE (22.11.2026, R3 aus dem UX-Audit)

Neue abgeleitete Verbindung an der Reise: „Reisebudget in Finanzen als geplant zeigen“. Das eingetragene Reisebudget
erscheint im Abreisemonat unter Finanzen › Geplant (`planned_items` mit `kind: 'TRIP'`, Marke „aus Reisen › Budget“)
und mindert „Noch verfügbar“ wie jeder andere geplante Posten. Regeln (`connections/auto_links.trip_finance_problem`,
gespiegelt in `shared/features/connections/auto-link-rules.ts › tripFinance`):

- nur die Person, die die Reise angelegt hat (das Budget gilt der ganzen Gruppe; ihr eigener Anteil wäre geraten);
- nur mit Budget > 0 und in Euro (Finanzen rechnet in Euro); abgesagte Reisen nie;
- nur laufender und künftige Monate; eine Ausgabe mit dem Reisenamen als Notiz im Abreisemonat ersetzt den Planwert.

Reiseausgaben (Reisen › Budget) werden weiterhin nicht in Finanzen gebucht. Migration `connections 0006` erweitert
die erlaubten Arten (Constraint `auto_link_kind_valid`). Tests: `test_auto_links.py` (R3) und die Matrix.

## Finance V1 — Finanzen ↔ Reisen, Haushalt, Organisation (29.11.2026)

Alle Verbindungen sind freiwillig: Nichts verknüpft sich von selbst, jede Verbindung lässt sich lösen, ohne dass ein
Datensatz verschwindet. Bestehende Mechanismen, keine neuen Tabellen:

| Bereich | Was | Mechanismus | Quelle des Datensatzes |
|---|---|---|---|
| Reisen | Reisekosten, zugeordnete Erstattungen | manuelles Paar `TRIP`–`TRANSACTION` („Finanziert durch“) | Transaktion in Finanzen |
| Reisen | Reiseausgabe übernehmen (E11, 03.12.2026, D36) | `connections/trip_finance.py`: nur wer bezahlt hat, neue Ausgabe in Euro (Kategorie „Reisen“, `source='TRIP'`) oder Verknüpfung mit vorhandener Buchung; je Ausgabe/Buchung höchstens einmal (`TripExpenseBooking`); legt die Verbindung `TRIP`–`TRANSACTION` automatisch an (`services.ensure_automated_connection`, ohne Limit). Seit TC1 (18.12.2026) wird eine Reise-Erstattung eine Erstattung (`REFUND`, `finanzen.public.book_trip_refund`, bezogen auf die gebuchte Ausgabe; `docs/travel/TRAVEL_FINANCE_INTEGRATION.md` § 3) | Transaktion in Finanzen |
| Reisen | Reisebudget | `TRIP_FINANCE` (R3): geplant ist nur noch **Budget − verknüpfte Ausgaben + verknüpfte Erstattungen**, nie unter 0 | Reise |
| Reisen | reisebezogenes Sparziel | bestehend `TRIP`–`SAVINGS_GOAL` | Sparziel in Finanzen |
| Haushalt | Anschaffung (Kauf eines Geräts) | manuelles Paar `DEVICE`–`TRANSACTION` („Finanziert durch“) | Transaktion; Gerät im Haushaltsordner |
| Haushalt | anschaffungsbezogenes Sparziel | bestehend `DEVICE`–`SAVINGS_GOAL` | Sparziel |
| Haushalt | Haushaltseinkäufe | bestehend `book_shopping_expense`, jetzt mit `source='SHOPPING'` | Transaktion (einmal je Einkauf) |
| Haushalt | Haushaltsbudget | Budget der Kategorie „Haushalt“ bzw. Budget mit Zeitraum in Finanzen | Finanzen |
| Organisation | Zahlungstermine | abgeleitet `PAYMENT_CALENDAR` an einer wiederkehrenden Zahlung: „Zahlung: …“ an jedem offenen Fälligkeitstag, „Bezahlt: …“ nach dem Bestätigen; ausgesetzte/stornierte nie | Regel in Finanzen |
| Organisation | Vertragslaufzeit, Kündigungsfrist, Erinnerung | `CONTRACT_REMINDER`: zusätzlich „Vertragsende: …“ für auslaufende Verträge (ohne Verlängerung, gekündigt oder beendet) | Vertrag im Haushaltsordner |

**Eine Quelle je Datensatz, keine Kopien.** Kalender- und Planeinträge werden bei jedem Lesen berechnet
(`auto_links.calendar_items`, `trip_planned`), nie gespeichert. Ein abgeleiteter Eintrag legt nie selbst etwas an —
damit sind Zyklen ausgeschlossen (Kalender → Finanzen → Kalender gibt es nicht). Eine Zahlung wird nur über
„Bestätigen“ in Finanzen gebucht (eine Buchung je Regel und Tag, DB-Constraint).

**Abfragen:** die verknüpften Reisekosten aller Reisen eines Monats entstehen in zwei Abfragen
(`auto_links.linked_trip_spending_map`), nie je Reise; `finanzen/tests/test_query_counts_v1.py` sichert das.

**Keine Doppelzählung.** Eine mit der Reise verknüpfte Ausgabe ist Wirklichkeit und mindert den Planwert der Reise;
mehrfaches Verknüpfen desselben Paars verhindert die bestehende Eindeutigkeit (beide Richtungen). Erstattungen
mindern die Reisekosten (FCS § 6.5). Es zählen nur eigene Transaktionen in Euro — die Ausgaben einer anderen
Person an derselben Reise ändern die eigene Planung nicht.

**Anlegen, Ändern, Löschen, Lösen.**

- Anlegen: Verknüpfen im Transaktionsdialog („Gehört zu“) oder an Reise/Gerät; Kalender-Hinweis im Dialog der
  wiederkehrenden Zahlung („Mit anderen Bereichen verbinden“), wirksam erst beim Speichern.
- Ändern: Betrag, Datum oder Art der Transaktion wirken beim nächsten Lesen; ebenso Rhythmus, Pause oder Ende einer Regel.
- Lösen: entfernt nur die Verbindung; Transaktion, Reise, Gerät und Regel bleiben.
- Löschen: Transaktionen werden weich gelöscht — sie zählen sofort nicht mehr und sind in Verbindungslisten unsichtbar,
  die Verbindung bleibt für „Wiederherstellen“ erhalten (`Kind.base()` nutzt dafür den Basis-Manager, damit
  `prune_orphans` sie nicht als Waise löscht). Endgültiges Löschen von Transaktion, Reise, Gerät, Vertrag oder Regel
  entfernt Verbindungen und abgeleitete Verbindungen per `post_delete` — keine Waisen.

**Berechtigungen** serverseitig über `registry.KINDS` (`visible`/`editable`): Transaktionen und Regeln nur der eigenen
Person; Reisen nur mit Schreibrecht (OWNER/EDITOR); Geräte/Verträge nur für erwachsene Haushaltsmitglieder. Fremdes
ist 404, nie ein Hinweis auf seine Existenz.

**Nicht gebaut (fehlende Abhängigkeiten, bewusst nicht vorgetäuscht).** (1) Reiseausgaben aus Reisen › Budget
(`TripExpense`) werden nicht automatisch zu privaten Transaktionen — dafür fehlt eine Regel, welcher Anteil einer
Gruppenausgabe der Person gehört. (2) Gruppenausgleich und geteilte Kosten über Personen. (3) Einkäufe lassen sich
nicht einzeln mit Geräten verknüpfen (Einkaufslisten sind kein Objekttyp der Engine). (4) Kein Vorschlag „Diese
Ausgabe gehört wohl zur Reise“ — Vorschläge bleiben regelbasiert und kommen erst nach Freigabe dazu; keine KI.

Migration `connections 0007_finance_v1_object_types` (Auswahl und Check-Constraints, keine Daten). Demo spiegelt alles
(`demo-connections-api.ts`, `demo-auto-links-api.ts`; `test_demo_mirror.py` prüft die Paare). Tests:
`connections/tests/test_finance_integration.py` (10 bereichsübergreifende Szenarien), `test_matrix.py`,
`test_registry_contract.py`.

## Later: Automations

Automations may act on connected objects only when the behavior is transparent, permission-safe and user-controlled.

## Beta gate — final hardening (15.10.2026)

Re-validated without code changes to the engine; four tests added to `backend/core/test_permission_matrix.py`:
`test_shared_trip_never_reveals_a_participants_private_organisation_task` (trip ↔ participant's private task and
trip ↔ owner's private task stay invisible to the other side in connections, reminders, today, suggestions, link
suggestions and every list endpoint with `?q=`), `test_revoked_trip_access_hides_the_connection_immediately`
(own connection disappears with the trip access — no title, no "hidden" counter; both objects stay),
`test_reverse_concurrent_create_ends_in_one_connection_without_500` (A→B racing B→A → one row, 409), and
`test_connections_are_only_ever_created_through_the_engine` (static check: outside `connections/services.py` no
product code creates a `Connection`, so suggestions cannot bypass the checks).

Listing performance (15.10.2026): `GET /connections/?object_type=&object_id=` runs exactly 1 query for the
connections plus 1 per involved object type (`services._resolve_with_rights`). The focus object's visibility, both
sides' visibility and the delete right (edit right via an `EXISTS` subquery for kinds with their own write rule,
e.g. trips) come from the same query — before: separate focus lookup and a second editable round (10 → 5 queries in
the test case). Regression: `test_connection_listing_needs_one_query_per_object_type_regardless_of_count`.

## Abwesenheit im Haushalt – TRIP_ABSENCE (02.12.2026, Reisen V2 Stufe 6)

Quelle: Reise (`ObjectType.TRIP`). Ziel: Haushalt › Heute, Karte „Unterwegs“. Anders als die übrigen Arten erscheint
das Abgeleitete nicht nur bei der Person selbst, sondern bei allen Mitgliedern ihres aktiven Haushalts – deshalb nur
Name und Zeitraum (D34). Lesen: `auto_links.household_absences(user)` bzw. `GET /api/v1/connections/auto/household-absences/`
(laufend oder Beginn in 30 Tagen, nicht abgesagt, Reise für die einschaltende Person sichtbar, gleicher aktiver
Haushalt). Ohne Haushalt: Vorschau erklärt, warum nichts erscheint; Anlegen bleibt erlaubt. Löschen der Reise entfernt
die Verbindung (`connections/signals.py`). Migration `connections/0008_trip_absence_auto_link` (nur Auswahlwerte).

## Projekte & Ziele in der Zeit – Planner Phase 09 (11.12.2026)

Keine neuen Paare. Projekt ↔ Reise und Projekt ↔ Sparziel (seit Planner Phase 02) bekommen „passt dazu“ in
`relevance.py`: Projekt ↔ Reise wie Aufgaben (Reisebezug wie bei Sparzielen oder Zieldatum bis 30 Tage vor der Reise),
Projekt ↔ Sparziel bei gleichem Stichwort oder Zieldaten höchstens `PROJECT_GOAL_DAYS = 30` Tage auseinander; die Demo
spiegelt das (`connection-relevance.ts`, `test_demo_mirror.py`). Projekte stehen jetzt im Demo-Katalog. Projektkarte und
Übersicht zeigen verknüpfte Reise/Sparziel über `summary/` (`connectionHints` mit `refresh`). Fristen der Projekte im
Kalender sind wie V2 berechnet, nicht gespeichert, liegen aber in Organisation (`GET organisation/deadlines/`), nicht in
`auto_links.py`: sie haben keine fremde Quelle und nichts zum Pausieren. Doku: `docs/planner/09-time-coordination.md`.

## Lumiknot Home – Home Phase 08 (13.12.2026)

Ein neues Paar: **Gerät ↔ Termin** (`DEVICE` → `CALENDAR_EVENT`, `SCHEDULED_AS` „Eingeplant als“), automatisch angelegt,
wenn eine Wartung als echter Termin im eigenen Planner steht (Demo-Spiegel `DEMO_PAIRS`). Dazu sechs freiwillige
Verbindungen aus dem Haushalt – Einkauf → Finanzen, Einkauf → Vorräte, knapp → Einkaufsliste, Anschaffung → Finanzen
(`AssetPurchaseBooking` nach dem Muster von `TripExpenseBooking`, automatische `FUNDED_BY`-Verbindung), Wartung →
Planner (`MaintenanceEventLink` mit Status), Reise → Haushaltsvorbereitung (`TripHomeTask`, `AFFECTS`) – mit Verlauf
ohne Inhalte (`HomeLinkEvent`). Keine Ereignis-Infrastruktur; Nachziehen über `signals.py`. Doku:
`docs/home/HOME_CONNECTION_ENGINE.md` (+ Ereigniskatalog, Lebenszyklus, Integrationstests).

## Projekte & Ziele – Termine und Haushaltsaufgaben (Planner Phase 08, Ausbau, 14.12.2026)

Zwei neue Paare (jetzt 25): **Projekt ↔ Termin** (`RELATED_TO`, „relevante Termine“ eines Vorhabens) und
**Projekt ↔ Haushaltsaufgabe** (`RELATED_TO`, z. B. Wartungsaufgaben eines Haushaltsprojekts). Termin und
Haushaltsaufgabe bleiben in ihrem Bereich, das Projekt verweist nur darauf; Rechte und Sichtbarkeit wie bei allen Paaren
(`tests/test_matrix.py` prüft beide automatisch, `test_demo_mirror.py` die Demo). Keine Vorschlagsregel („passt dazu“)
für die neuen Paare. Doku: `docs/planner/08-projects.md` § 9.


## Cross-Domain im Planner – Planner Phase 09 (17.12.2026)

Keine zweite Engine, keine neuen Paare (bleibt 25), keine neue Art abgeleiteter Verbindung. Erweitert wurde
`auto_links.py`: Vertragsverlängerung (`contract-renew`), Garantieende (`warranty`), Ablauf und Erinnerung von
Reisedokumenten (`document`, `document-remind`), Tag in Ortszeit plus `timezone` je Eintrag (Buchungen,
Programmpunkte; `reisen/booking_moments.place_day`). Neu: **Ausblenden** einzelner abgeleiteter Einträge im eigenen
Kalender (`HiddenDerivedItem`, Migration `0013`; `GET auto/calendar/?hidden=1`, `POST/DELETE auto/hidden/`) – Quelle
und Verbindung bleiben – und die **Konsistenzprüfung** `manage.py check_connections [--fix]` (`consistency.py`:
Verbindungen, abgeleitete Verbindungen und Ausgeblendetes ohne Quelle, Wartungstermine ohne Termin). Datenverantwortung,
Ereignisflüsse, Referenzmodell und Grenzen: `docs/planner/09-cross-domain.md`.
