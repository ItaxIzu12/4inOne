# Lumiknot Reisen — Development Status

Stand: 30.11.2026 · Phase: **Bestandsanalyse abgeschlossen**. Die nächste Phase beginnt erst nach Freigabe. Grundlagen:
`docs/reisen/REISEN_CURRENT_STATE_AUDIT.md`, `docs/reisen/REISEN_FEATURE_INVENTORY.md`.

Kennzeichnung: **[G]** geprüft · **[D]** laut Doku · **[A]** Annahme.

## 1. Gesamtstand

| Thema | Stand |
|---|---|
| Reisen V1 (Reise, Übersicht, Planung, Packliste, Budget) | fertig, getestet [G] |
| Erweiterungen nach dem Freeze (Ablauf 12.11., Kalender 13.11., Aufteilung 15.11., Bordkarte Schritt 1 22.11.) | fertig, getestet [G] |
| Bordkarte Schritt 2 (Buchung übernehmen) / Schritt 3 (Live-Status) | nicht begonnen, Freigabe ausstehend [D] |
| Frontend-Verfeinerung (wie Finanzen Stufe 1, 29.11.) | nicht begonnen [G] |
| AI im Reisebereich | keine. Katalog-Einträge nur vorgeschlagen [D] |
| CI-Zustand der Reise-E2E | ~~rot: 3 von 37 wegen Kontrast~~ → **grün seit Stufe 0 (30.11.2026)**, 37/37 [G] |

Laut `docs/REISEN_V1.md` gilt ein Freeze: nur Bugfixes, Sicherheits-, A11y-, Performance- und UX-Korrekturen,
keine neuen Hauptreiter und keine externen APIs, bevor alle vier Bereiche getestet sind [D]. Die Erweiterungen nach
dem 09.10. sind jeweils dokumentiert und wurden einzeln beauftragt [D].

## 2. Zeitleiste (aus `docs/REISEN_V1.md` und Migrationen) [G/D]

| Datum | Schritt | Migration |
|---|---|---|
| bis 09.10.2026 | Reisen V1 und Freeze | `0001`–`0009` |
| 10.–11.10. | Design System V3, Datumsauswahl, Einladungen | – |
| Okt./Nov. | Klima/Wintersport, Ausgaben mit FX, Gepäck als Liste | `0010`–`0012` |
| 12.11. | Ablauf, Stornofrist | `0013` |
| 13.11. | Reise und Ablauf im Kalender, Stornofrist als Erinnerung | `connections/0005` |
| 15.11. | Wer schuldet wem | `0014` |
| 22.11. | Bordkarte Schritt 1, `TRIP_FINANCE` | `0015` |
| 24.11. | Hooks von `core` nach `reisen/core_hooks.py` verschoben | – |
| 30.11. | Bestandsanalyse (dieses Dokument) | – |

## 3. Teststatus vom 30.11.2026 [G]

| Ebene | Umfang | Ergebnis |
|---|---|---|
| Backend pytest (Reisen, Trip-Übersicht, Permission-Matrix, Datenexport) | 177 Tests | ✅ alle bestanden |
| Django `check`, `makemigrations --check` | – | ✅ keine Probleme, keine offenen Migrationen |
| Frontend Unit (Reisen) | 6 Dateien, 78 Tests | ✅ alle bestanden |
| `check:architecture`, `check:brand`, `check:docs` | – | ✅ grün |
| E2E Demo (`reisen.spec.ts`, `boarding-pass.spec.ts`) | 37 Tests | ❌ 34 bestanden, 3 fehlgeschlagen (`color-contrast`) |
| E2E Full-Stack (`bordkarte.spec.ts`) | 1 Test | ✅ bestanden |
| Volle Suiten, `ng build`, Sichtprüfung, echte Geräte | – | nicht ausgeführt |

## 4. Technische Schulden

| # | Schuld | Ort | Aufwand [A] | Gewicht |
|---|---|---|---|---|
| TS1 | Kontrast und feste Farbwerte (`#fff`, rund 15 Werte in `travel-late.scss`, `BUDGET_COLOR`) | `travel.scss`, `travel-late.scss`, `shared/travel-logic.ts` | klein | hoch (CI rot, WCAG) |
| TS2 | 500 bei ungültigem `?trip=` | `reisen/views.py` | klein | mittel |
| TS3 | `backfill_pending` bei jedem GET | `reisen/views.py` | klein | mittel |
| TS4 | Kein `reisen_write`-Throttle, keine Mengengrenzen | `config/settings.py`, Serializer | klein | niedrig–mittel |
| TS5 | Klartext-Bordkarte im `localStorage` | `shared/boarding-offline.ts` | klein–mittel, mit Entscheidung | mittel |
| TS6 | `travel.ts` 1.641 Zeilen, alle Dialoge in einer Komponente | `features/travel/travel.ts/html` | mittel | mittel |
| TS7 | Stilbudget per `travel-late.scss` umgangen | `features/travel/` | mit TS6 | niedrig |
| TS8 | Rechtelogik viermal formuliert (permissions, `reset`, `core_hooks`, `connections/registry`) | Backend | klein | niedrig |
| TS9 | Demo spiegelt Backend-Logik (Aufteilung, FX-Vorschau) | `demo-travel-api.ts`, `travel-logic.ts` | – | niedrig, bewusst |
| TS10 | Kein `reisen/public.py`. Andere nutzen `reisen.views.trips_visible_to` | Backend | klein | niedrig |
| TS11 | Zeiten ohne Zeitzone, Bordkarten-Zeiten als Text | `models.py` | mittel | niedrig, wächst mit Flügen |
| TS12 | Doku-Drift (`e2e/travel.spec.ts`, Freeze-Kopf, `docs/BETA_TEST_PLAN.md`) | Doku | klein | niedrig |

## 5. Empfohlene nächste Schritte (nicht begonnen)

Freigabestufen nach `AGENTS.md` § 1 und `docs/BRAND_GOVERNANCE.md` § 5.

| Stufe | Inhalt | Freigabe |
|---|---|---|
| **A · Korrekturen** | TS1 Kontrast/Tokens, TS2 Parameterprüfung, TS3 Backfill, TS4 Throttle/Grenzen, TS12 Doku | durch den Freeze gedeckt (Bugfix, A11y, Sicherheit). Kurzes Okay genügt. |
| **A′ · Bordkarte offline** | TS5: lokale Kopie nach Flugtag löschen, Hinweis, Umfang prüfen | **Entscheidung nötig**, weil es das Offline-Verhalten ändert |
| **B · Frontend-Verfeinerung** | Vorgehen wie Finanzen: Ist-Screenshots, Audit, Plan, Umsetzung Handy/iPad. TS6/TS7 dabei. | Freigabe des Plans. Eine eigene Reise-Identität wäre Stufe C (Marke). |
| **C · Fachliche Erweiterungen** | Reiseinhalte offline, mehrere Unterkünfte, Flug als Objekt mit Bordkarte, Reisedokumente mit Ablaufwarnung, `TRIP_FINANCE` in Heimatwährung | je einzeln: neue Modelle (additive Migrationen), Finanzen betroffen |
| **D · Zurückgestellt** | Bordkarte Schritt 2 (AI `extract_document`), Schritt 3 (externer Flugdienst) | ausdrücklich nur nach Freigabe, Kosten und Anbieter offen |

## 6. Offene Entscheidungen für dich

> Stand 30.11.2026: Punkt 1 entschieden (Freeze aufgehoben, D29); Marke E1–E3 freigegeben; E4 und E7 freigegeben (D30); E10 freigegeben (D32); E6 freigegeben und umgesetzt (D33). Weitere offene
> Entscheidungen: `docs/reisen/REISEN_PRODUCT_SPECIFICATION.md` § 14.

1. Gilt der Freeze aus `docs/REISEN_V1.md` weiter, oder ist Reisen jetzt (nach Finanzen) der nächste Bereich für
   Verfeinerung und Erweiterung?
2. Offline-Bordkarte: Bequemlichkeit am Gate gegen Klartext-Buchungscode auf dem Gerät. Wie streng?
3. Soll `TRIP_FINANCE` die Heimatwährung unterstützen? Das betrifft Finanzen.
4. Welche fachlichen Erweiterungen aus Stufe C haben Vorrang?

## 7. Migrationsbedarf

Heute **keiner** (`makemigrations --check`: No changes detected) [G]. Stufe A kommt ohne Migration aus [A]. Stufe C
bräuchte nur zusätzliche Modelle oder Felder. Eine Übernahme der bisherigen Unterkunftsfelder in ein neues Modell wäre
eine Datenmigration und braucht deine Freigabe (`AGENTS.md` § 2.7).

## 8. Fortschritt

| Datum | Stufe | Ergebnis |
|---|---|---|
| 30.11.2026 | **Stufe 0 · Fundament** | erledigt: TS1 (Kontrast, Tokens), TS2 (`?trip=`), TS3 (Nachrechnen gezielt), TS4 (Throttle, Obergrenzen), TS5 (Offline-Bordkarte läuft ab), TS6 teilweise (Vorschläge, Teilnehmer, Optionen aus `travel.ts` gelöst; Formular-Dialoge folgen mit Stufe 1/2), TS12 (Testdateinamen). Details `docs/REISEN_V1.md` › „Reisen V2 Stufe 0“. |
| 30.11.2026 | **Stufe 1 · Marke und Navigation** | erledigt: Travel-Farbwelt (E1), Bereichsflächen Travel Editorial hell/dunkel (E2), Bordkarte in Deep Ocean, Reiter „Vorbereitung“ (Aufgaben + Packliste). Verschoben: Untermenü und Unterrouten bis zur ersten neuen Unterseite. Details `docs/REISEN_V1.md` › „Reisen V2 Stufe 1“. |
| 01.12.2026 | **Stufe 2 · Zeitzonen und Buchungen** | erledigt: Zielzeitzone, Programmpunkte in Ortszeit, Buchungsmodell mit verschlüsselter Nummer und Sichtbarkeit, Reiter Buchungen, Ablauf mit Buchungen, Unterkunft umwandeln. Details `docs/REISEN_V1.md` › „Reisen V2 Stufe 2“. Finanz-Kategoriefarbe „Reisen“ folgt der neuen Reisefarbe (`#126f9c`, Migration `finanzen/0028`, Umfärben freigegeben 01.12.2026). |
| 01.12.2026 | **Stufe 3 · Flüge & Bordkarten** | erledigt: Flugfelder, Flughäfen lokal (`airportsdata`), Seite „Flüge & Bordkarten“ mit Flugkarten und Archiv, Untermenü, Bordkarte ↔ Flug und Vorschlag, Buchungen und Check-in im Kalender/Heute, Stornofrist aus Unterkunftsbuchungen. Details `docs/REISEN_V1.md` › „Reisen V2 Stufe 3“. |
| 02.12.2026 | **Stufe 4 · Dokumente & Checklisten** | erledigt: Reisedokumente mit optionaler Datei (Ausweis/Visum verschlüsselt, 250 MB), Gültigkeitshinweise, eigene Vorlagen, Reiter und Seite. Offline-Dokumente → Stufe 7. Details `docs/REISEN_V1.md` › „Reisen V2 Stufe 4“. |
| 02.12.2026 | **Stufe 5 · Entdecken** | erledigt: Reiseideen (Ziel, Ort, Unterkunft, Link, Notiz) mit Kategorien und eigenem Foto, Links nie abgerufen, Übernahme in Reisen mit Bestätigung, Seite „Entdecken“. Details `docs/REISEN_V1.md` › „Reisen V2 Stufe 5“. |
| 02.12.2026 | **Stufe 6 · Übersicht und Verbindungen** | erledigt: Übersicht unter `/reisen` (Fokus-Reise, Hinweise nach festen Regeln, Vorbereitung, Budget und Sparen getrennt, Flüge, Ideen, Schnellzugriff), Meine Reisen unter `/reisen/meine-reisen`, Sparfortschritt, Abwesenheit im Haushalt (opt-in, D34), E6. Details `docs/REISEN_V1.md` › „Reisen V2 Stufe 6“. |
| 03.12.2026 | **Stufe 7 · Offline und Feinschliff** | erledigt: Reise und markierte Dokumente offline auf Wunsch je Gerät (IndexedDB, 50 MB Dokumente, Stand-Anzeige, keine Buchungsnummer, Löschen nach der Reise und beim Abmelden), `/offline` mit Reisen und Dokumenten, A11y-Gesamtprüfung aller Reise-Ansichten (axe hell/dunkel, 320 px – Desktop, Touch ≥ 44 px). Details `docs/REISEN_V1.md` › „Reisen V2 Stufe 7“. |
