# Lumiknot Reisen — Development Status

Stand: 04.12.2026 · Phase: **Reisen V2 Stufen 0–7 abgeschlossen (in `main`), Erweiterungen E5/E8/E9/E11 in `main` (PR #2,
gemergt 04.12.2026), Qualitätsstandards und Domänenarchitektur festgelegt.** Die nächste Phase beginnt erst nach Freigabe.

Verbindlich für alle weiteren Phasen (seit 04.12.2026):
`docs/travel/TRAVEL_ARCHITECTURE_PRINCIPLES.md`, `docs/travel/TRAVEL_QUALITY_STANDARDS.md`,
`docs/travel/TRAVEL_DEFINITION_OF_DONE.md`, `docs/travel/TRAVEL_DOMAIN_ARCHITECTURE.md`,
`docs/travel/TRAVEL_MODULE_BOUNDARIES.md`. Dieses Dokument bleibt der eine Entwicklungsstand für Reisen (ein zweites
`TRAVEL_DEVELOPMENT_STATUS.md` wird bewusst nicht angelegt – Single Source of Truth).

Grundlagen der Bestandsanalyse vom 30.11.2026: `docs/reisen/REISEN_CURRENT_STATE_AUDIT.md`,
`docs/reisen/REISEN_FEATURE_INVENTORY.md`. Abschnitte 1–7 geben den Stand vom 30.11.2026 wieder; der aktuelle
Fortschritt steht in § 8.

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

Offen nur `reisen/0022` (04.12.2026, hinzufügend, Vorprüfung – `docs/travel/TRAVEL_MIGRATION_LOG.md` § 2); sonst keiner (`makemigrations --check`: No changes detected) [G]. Stufe A kommt ohne Migration aus [A]. Stufe C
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
| 03.12.2026 | **Erweiterungen E5, E8, E9, E11** (D36, ersetzt D35) | gebaut, Branch `reisen/v2-erweiterungen`, PR #2 offen: Entwürfe ohne Datum, Web Push (Check-in, Abflug, Reisebeginn), Ideen im Haushalt teilen, Reiseausgabe in Finanzen übernehmen. Migrationen `reisen/0020`, `reisen/0021`, `connections/0009`, `core/0024` (nur hinzufügend). Tests: Backend 1607 ✅, Frontend Unit 660 ✅, `ng build` ✅, E2E `reisen-erweiterungen` 7/7 ✅, übrige Reisen-E2E ✅ (nach zwei erwarteten Anpassungen). Nicht gelaufen: Push im echten Browser, Full-Stack-E2E, `check-deploy.sh`. Details `docs/REISEN_V1.md` › „Reisen V2 Erweiterungen“. |
| 04.12.2026 | **Qualitäts- und Architekturstandards** | festgelegt, ohne Funktionsänderung: `docs/travel/TRAVEL_ARCHITECTURE_PRINCIPLES.md` (elf Prinzipien, fünf Unterbereiche, Vermeidungen, Freigabepflichten), `docs/travel/TRAVEL_QUALITY_STANDARDS.md` (Marke, Eigenständigkeit, Bildquellen-Register – derzeit keine fremden Bilder –, Datenintegrität mit Lösch-/Archivregeln, sechs UI-Zustände, WCAG 2.2 AA und ältere Nutzer), `docs/travel/TRAVEL_DEFINITION_OF_DONE.md` (Checklisten, Testumfang, Abschlussbericht). |
| 04.12.2026 | **CI-Korrekturen PR #2** | Push-Limits im `throttle`-Cache statt Redis (CI ohne Redis: 500er), `requests`/`idna` in `requirements.txt` (Full-Stack-Server startete nicht), Wetter-E2E-Test datumsunabhängig (Demo-Reise „Davos“ am 6. Februar). Der Browser-Job war schon auf `main` mit 32 Fehlern rot (vor allem Finanzen, seit PR #1) – nicht Teil von Reisen. |
| 04.12.2026 | **Domänenarchitektur** | `docs/travel/TRAVEL_DOMAIN_ARCHITECTURE.md` (14 Verantwortlichkeiten → Module, Schichten, Entscheidungen A1–A8, bekannte Schwächen), `docs/travel/TRAVEL_MODULE_BOUNDARIES.md` (Ebenen, erlaubte Importe, interne Schnittstellen, Grenzen nach außen). Umgesetzt, verhaltensgleich: `reisen/access.py` (Sichtbarkeit an einer Stelle statt siebenmal), `reisen/crypto.py` (ein Schlüsselring-Muster statt zwei Kopien; alte Werte lesbar), `reisen/view_mixins.py` (keine View importiert mehr eine andere View-Datei), `core/push_delivery.py` (Zustellung nicht mehr im View-Modul), Frontend-Typ `TripTab` in die Logik-Schicht. Keine Migration. Tests: Backend 1617 ✅ (ohne Redis, +10 neu in `reisen/test_access_crypto.py`), `manage.py check` ✅, `makemigrations --check` ✅, `check:architecture/brand/docs` ✅, Frontend Unit 660 ✅, `ng build` ✅, Reisen-E2E 45/45 ✅, Full-Stack `bordkarte`/`buchungen`/`reise-offline` 3/3 ✅. |
| 04.12.2026 | **Datenmodell und API-Verträge** | PR #3 (Domänenarchitektur) gemergt. Neu: `docs/travel/TRAVEL_DATA_MODEL.md` (15 fachliche Einheiten → bestehende Modelle, keine neue Tabelle), `docs/travel/TRAVEL_API_REFERENCE.md`, `docs/travel/TRAVEL_MIGRATION_LOG.md`. Migration `reisen/0022` (nur hinzufügend): `updated_at` für alle Reiseinhalte und Teilnahmen, acht Datenbank-Regeln (ISO-Währung, Betrag nur mit Währung, Check-in-Reihenfolge, Kurse > 0) mit Vorprüfung, die ohne Datenänderung abbricht. API: optionale Pagination (`limit`/`offset`), Sortierung mit Whitelist, Filter je Liste mit klaren 400ern, unmögliche Daten nie mehr 500, Idempotenz auch beim Anlegen von Reisen, Packstücken, Aufgaben und Programmpunkten, Dublettenprüfung `bookings/duplicates/` mit Hinweis im Buchungsdialog („Trotzdem speichern“). Ohne neue Parameter unverändert. Tests: Backend 1641 ✅ (+24 in `reisen/test_api_contract.py`, `reisen/test_migration_0022.py`), `manage.py check` ✅, `makemigrations --check` ✅, `check:architecture/brand` ✅, Frontend Unit 660 ✅, `ng build` ✅, Reisen-E2E 52/52 ✅, Full-Stack 17/17 ✅. |
| 04.12.2026 | **Lebenszyklus** | PR #4 (Datenmodell/API) gemergt. Neu: `docs/travel/TRAVEL_LIFECYCLE_SYSTEM.md`, `docs/travel/TRAVEL_STATUS_TRANSITIONS.md`. Fünf Zustände (Entwurf, geplant, unterwegs, abgeschlossen, abgesagt) zentral in `reisen/lifecycle.py` und `shared/trip-lifecycle.ts`: gespeichert nur die Entscheidung, „unterwegs“ und „vorbei“ aus dem Zeitraum (beide Zeitzonen), kein Job schreibt Status. Übergänge geprüft (abschließen erst ab dem ersten Tag, Wiederaufnahme nur, wenn nicht vorbei, keine abgeschlossene Reise in der Zukunft); API liefert `lifecycle`, `lifecycle_manual`, `allowed_statuses`. Erinnerungen: Push, „Heute“, E-Mail-Zusammenfassung, Vorschläge, Abwesenheit und Offline nur für offene Reisen – vergangene Reisen melden keine überfälligen Vorbereitungsaufgaben mehr, vorzeitig beendete keine Check-ins. Übersicht je Zustand: vorher Vorbereitung, unterwegs „Heute unterwegs“ mit Unterkunft und Bordkarten oben, danach Rückblick mit tatsächlichen Ausgaben und Notiz; Aktion „Reise beenden“ / „Abschluss zurücknehmen“ / „Wieder aufnehmen“. Keine Migration. Tests: Backend 1742 ✅ (+101 in `reisen/test_lifecycle.py`), `manage.py check` ✅, `makemigrations --check` ✅, `check:architecture/brand/docs` ✅, Frontend Unit 716 ✅ (+56 in `trip-lifecycle.spec.ts`), `ng build` ✅, Reisen-E2E 53/53 ✅ (neu „Lebenszyklus …“ mit axe und 390 px), Full-Stack 17/17 ✅; Vorschau unterwegs/Rückblick hell und dunkel, Desktop und 390 px geprüft. |
| 04.12.2026 | **Sicherheit und Datenschutz** (D40) | Neu: `docs/travel/TRAVEL_SECURITY_MODEL.md`, `TRAVEL_PRIVACY_CONCEPT.md`, `TRAVEL_DOCUMENT_SECURITY.md`, `TRAVEL_THREAT_MODEL.md` – nicht vollständige Maßnahmen mit ⚠️/❌ gekennzeichnet. Geschlossen: Kontolöschung ließ Reisedateien liegen (jetzt `reisen/file_cleanup.py`, Löschen nach dem Commit), PDFs mit aktiven Inhalten werden abgelehnt, Zip-Bomben und Pfad-Tricks in Office- und Wallet-Dateien begrenzt, 25-stellige IDs ergaben auf PostgreSQL einen 500er (jetzt `core/converters.py`, 1–18 Ziffern), Tests schrieben in den echten privaten Speicher (`PrivateStorage` liest den Ort dynamisch). Keine Migration, Frontend unverändert. Tests: Backend 1815 ✅ (+73 in `reisen/test_security.py`: fremde Reisen/Bordkarten, manipulierte IDs, Dateitypen, Größe, Dateinamen, Downloads, Löschen, Connections, Logs), `manage.py check` ✅, `makemigrations --check` ✅. |
| 04.12.2026 | **Ortssuche nur mit Zustimmung** (D41) | Die weltweite Ortssuche (Photon/OpenStreetMap) sendet Suchtext nur noch mit ausdrücklicher Zustimmung der Person: Standard aus, das Ort-Feld fragt einmal ab 3 Zeichen („Orte weltweit vorschlagen“ / „Nur meine Orte“, per Tastatur wählbar), Widerruf unter Einstellungen › Profil. Eigene Orte und Freitext bleiben immer. Migration `core/0025` (nur hinzufügend, neues Feld `UserPreference.external_places`, leer = noch nicht gefragt). Tests: Backend `core/test_places.py` 11 ✅ (+4), Auth/Profil ✅, Frontend Unit 721 ✅ (+5), Full-Stack `ortssuche` 1/1 ✅ mit axe; Sichtprüfung Desktop und 390 px, hell und dunkel. |
| 04.12.2026 | **Designsystem und Bildregeln** | Neu: `docs/travel/TRAVEL_DESIGN_SYSTEM.md` (Token-Ebenen, semantische Travel-Tokens, Kontrasttabelle), `TRAVEL_COMPONENT_LIBRARY.md` (14 Bausteine → bestehende/neue Umsetzung), `TRAVEL_IMAGE_GUIDELINES.md`, `TRAVEL_IMAGE_SOURCES.md` (Register: keine fremden Bilder). Umgesetzt: semantische `--travel-*`-Tokens hell/dunkel (Optik gleich), Status überall über globales `app-status-label` mit Hooks (vier Reise-Kopien entfernt), `app-progress-meter` für Budget/Gespart, neue Bildfläche `app-travel-media` in Entdecken, Travel-Kontrastprüfung in `check:brand` (21 Paare, Accent nie als Text). Keine Migration, keine Markenänderung (Stufe B). Tests: Unit 721/721, Reisen-E2E inkl. axe hell/dunkel 117/117, `ng build`, `check:brand`/`check:docs`/`check:architecture` grün. |
| 04.12.2026 | **Navigation & App Shell** | Neu: `docs/travel/TRAVEL_NAVIGATION_MAP.md`, `TRAVEL_ROUTING.md`, `TRAVEL_APP_SHELL.md`. Fünf globale Unterseiten verbindlich (`TRAVEL_SUBPAGES`, Unit-Test), geöffnete Reise markiert immer „Meine Reisen“ (`travelSectionFor`, Seitenleiste und Reiterleiste), Pfad „Reisen › Meine Reisen › Reise“ statt Zurück-Knopf (Handy „‹ Meine Reisen“), einheitlicher Seitenkopf `app-travel-page-header` mit Schnellaktion (am Handy unten, jetzt auch Entdecken und Dokumente), Untermenü 44 px, Browsertitel mit Reisename, Rückfrage „Änderungen verwerfen?“ in Reise-Dialogen (Abbrechen, Escape, Zurück-Taste, Neuladen; `CONFIRM_DISCARD`, `unsavedChangesGuard`), Deep Link bleibt über die Anmeldung erhalten (`?weiter=`, nur interne Pfade). Adressen unverändert; `/reisen/meine-reisen/<id>` der Spezifikation bewusst nicht gebaut (Begründung `TRAVEL_ROUTING.md` § 2). Keine Migration. Tests: Unit 740/740, Reisen-/A11y-/Dunkelmodus-/Mobil-/Anmelde-E2E 144/144 (neu `reisen-navigation.spec.ts` Handy/Tablet/Rechner), Full-Stack Reisen 15/15, `ng build`, `check:architecture`/`check:brand`/`check:docs` grün. |
| 05.12.2026 | **Meine Reisen** | Neu: `docs/travel/TRAVEL_MY_TRIPS.md`. Werkzeugleiste mit Suche (Name, Ziel, weitere Orte, Beschreibung), Statusfilter nach Lebenszyklus inkl. Entwürfe und Archiv, Sortierung, Karten/Liste (auf dem Gerät gemerkt); Standard bleibt die redaktionelle Gliederung. Aktionsmenü je Reise (nur mit Recht): Bearbeiten, Duplizieren (neues Startdatum, Packliste ungepackt, Aufgaben offen ohne Zuständige, Ablauf verschoben, Budget; nie Buchungen, Ausgaben, Dokumente, Bordkarten, Mitreisende, Titelbild), Archivieren/Zurückholen (nur erledigte), Löschen mit Rückfrage. Weitere Orte (`places`) und optionales eigenes Titelbild (privat, Kontingent, Aufräumen, Datenexport). API: `trips/<id>/duplicate|archive|unarchive|cover/`, `?archived=`. `app-row-menu` nach `shared/ui/data` gehoben (Dunkelmodus-Hover korrigiert). Nebenbei: `reisen.spec.ts` legte am 05.12. eine Reise über „Skifahren Schweiz“ an (datumsabhängig) → Tage 20–23. Migration `reisen/0023_my_trips` (nur hinzufügend). Tests: Backend 1827 ✅ (neu `test_my_trips.py` 8), Unit 744 ✅, E2E Reisen/Haushalt/Anmeldung 86 ✅ (neu `reisen-meine-reisen.spec.ts` 5 inkl. axe hell/dunkel und 390 px), Full-Stack Reisen 15 ✅ (neu `meine-reisen.spec.ts`), `ng build`, `check:architecture`/`check:brand`/`check:docs` grün. |
| 05.12.2026 | **Reise-Detail › Übersicht** | Neu: `docs/travel/TRAVEL_TRIP_DETAIL.md`. Eigenes Titelbild über der Bordkarte (nur wenn vorhanden). „Noch zu klären“ bei geplanter Reise ≤ 14 Tage vorher: Stornofristen, ablaufende Dokumente, Check-in, Buchungen mit Status „Geplant“ – je ein Knopf in den Reiter (`tripOpenPoints`). „Meine Notiz“: privat je Person und Reise, direkt in der Karte bearbeitbar, auch mit Rolle Ansehen (`TripPrivateNote`, `GET|PUT trips/<id>/my-note/`, Datenexport `meine_notizen`). Rückblick: „Ins Archiv“/„Aus dem Archiv holen“, „Ausgleich prüfen“ bei mehreren Personen mit Ausgaben. Reisedetails: weitere Orte; gemeinsame Notiz heißt „Reisenotiz · für alle Mitreisenden“. Migration `reisen/0024_trip_private_note` (nur hinzufügend). `trip-cover-image` und `canArchive` nach `travel/shared/` (Reitergrenzen). Tests: Backend 1829 ✅ (neu 2 in `test_my_trips.py`), Unit 745 ✅ (neu `tripOpenPoints`), E2E Reisen 91 ✅ (neu `reisen-reise-detail.spec.ts` 3 inkl. axe hell/dunkel und 390 px; `landing`/`phase1` warten auf den Merge von #8), Full-Stack Reisen 3/3 ✅ (neu `reise-detail.spec.ts`), `ng build`, `check:architecture`/`check:brand`/`check:docs` grün. |
| 05.12.2026 | **Planung, Unterkünfte, Transport** | Neu: `docs/travel/TRAVEL_PLANNING_SYSTEM.md`, `TRAVEL_ACCOMMODATION_SYSTEM.md`, `TRAVEL_TRANSPORT_SYSTEM.md`. Programmpunkte ohne feste Uhrzeit (oben im Tag, Reihenfolge per Knopf, `position`), Dauer, Adresse, Reservierung, optionale Kosten, Notiz bis 500 Zeichen; Überschneidungen von Punkten und Fahrten mit Uhrzeit nur als Hinweis (`planning-logic.ts`). Unterkünfte mit Art (Hotel, Ferienwohnung, Hostel, Ryokan, privat, sonstige), Nächten, Telefon/E-Mail; neue Fahrtarten Bus und Fähre (Symbol `ship`), Fahrtdauer über Zeitzonen. Dokumente lassen sich einer Buchung derselben Reise zuordnen (`TravelDocument.booking`, `SET_NULL`), Chips + „Dokument“ in der Buchung. Ein Ablauf aus Programmpunkten und abgeleiteten Buchungsmomenten, nichts doppelt gespeichert. Demo: zwei Punkte ohne Uhrzeit in Berlin, Fähre Malcesine → Limone mit Ticket in Italien (zwei ältere E2E-Erwartungen nachgezogen; Backend-Test der Notizgrenze 240 → 500). Migration `reisen/0025_planning` (nur hinzufügend, `note` 240 → 500). Tests: Backend 1840 ✅ (neu `test_planning.py` 11), Unit 754 ✅ (neu `planning-logic.spec.ts`), E2E Reisen 77 ✅ (neu `reisen-planung.spec.ts` 3 inkl. axe hell/dunkel und 390 px), Full-Stack Reisen 4/4 ✅ (neu `planung.spec.ts`), `ng build` (Warnbudget initial um 77 Byte überschritten), `check:architecture`/`check:brand`/`check:docs` grün. Ein eigenes `TRAVEL_DEVELOPMENT_STATUS.md` wird bewusst nicht angelegt (siehe oben). |
| 05.12.2026 | **Entdecken als persönliche Sammlung** | Neu: `docs/travel/TRAVEL_DISCOVERY_SYSTEM.md`, `docs/travel/TRAVEL_DISCOVERY_UX.md`. Kategorien Kulinarik und Abenteuer, Favoriten (privat, eigene Sammlung oben), freie Tags (8 × 30), Suche (ohne Akzente) und Filter nach Ansicht, Kategorie/eigener Kategorie, Art, Tag, Herkunft; API `?favorite=`, `?tag=`, `?search=`. Strengere Link-Prüfung (nur http/https, keine Zugangsdaten, keine Leer-/Steuerzeichen; nie abgerufen; SSRF-Regeln für spätere Vorschauen dokumentiert). Kontrollierte Übernahme `POST ideas/<id>/adopt/` als Programmpunkt (Uhrzeit optional), geplante Unterkunft oder Entwurf – in einer Transaktion, mit Herkunft (`source_idea`, Mitreisende sehen nur „aus Entdecken“) und Dublettenschutz (409 + „Trotzdem übernehmen“); Herkunfts-Links an der Idee. Demo: acht Ideen inkl. Kulinarik/Abenteuer/eigener Kategorie, Reichstagskuppel als übernommen. Migration `reisen/0026_discovery` (nur hinzufügend; `category` 7 → 10 Zeichen). Tests: Backend `test_discovery.py` 25 + Ideen 35 ✅, Unit 764 ✅ (`idea-logic.spec.ts` 12), E2E Reisen 81 ✅ (neu `reisen-entdecken.spec.ts` 4 inkl. axe hell/dunkel und 390 px), Backend gesamt 1865 ✅, Full-Stack Reisen 5/5 ✅ (neu `entdecken.spec.ts`), `ng build` (Warnbudget initial +77 Byte), `check:architecture`/`check:brand`/`check:docs` grün. Ein eigenes `TRAVEL_DEVELOPMENT_STATUS.md` wird bewusst nicht angelegt. |
| 05.12.2026 | **Flight Management** | Neu: `docs/travel/TRAVEL_FLIGHT_SYSTEM.md`, `docs/travel/TRAVEL_FLIGHT_TIMEZONE_RULES.md`, `docs/travel/TRAVEL_FLIGHT_UX.md`. Flugfelder `flight_leg` (Hin-/Rückflug), `baggage`, `checkin_source` (laut Airline/eigene Erinnerung, nie geraten), `checked_in_at` („Eingecheckt“, Zeitpunkt vom Server; Erinnerung entfällt danach), `start_fold`/`end_fold`, `duration_minutes`; Migration `reisen/0027_flight_system` (nur hinzufügend). Ortszeiten in Zeitumstellungslücken abgelehnt, doppelte Ortszeiten nur mit Wahl; Ankunft vor Abflug und Check-in-Schluss nach Abflug abgelehnt. Anschlussflüge als abgeleitete Verbindungen mit Umstiegszeit; Flugkarte neu (Ortszeit + Zone + Tag, Dauer, „+1 Tag“, nur vorhandene Angaben, Check-in-Leiste, „kein Live-Status“), Hinweis „meist 24–48 Stunden“ entfernt; Flugarchiv mit Kennzahlen. Bordkarten nur bei eindeutigem Flug (verschiedene Flugnummern passen nie, Nummer vor Strecke, Stornierte ausgenommen); Dubletten mit normalisierter Flugnummer. Geprüft: Backend 1883 ✅ (neu `test_flight_system.py`, 18), `check`/`makemigrations --check` ohne Befund, Unit 771 ✅, E2E Reisen 136 ✅ (neu `reisen-fluege.spec.ts`), Full-Stack Reisen 7/7 ✅ (neu `fluege.spec.ts`), `check:architecture`/`brand`/`docs` grün, `ng build` ✅ (bekannte Budget-Warnung +77 B), Browser Desktop und 390 px hell/dunkel. | Branch `reisen/fluege` |
| 05.12.2026 | **Original-Bordkarten importieren** | Neu: `docs/travel/TRAVEL_BOARDING_PASS_IMPORT.md`, `docs/travel/TRAVEL_DOCUMENT_IMPORT_FLOW.md`, `docs/travel/TRAVEL_BOARDING_PASS_SECURITY.md`. PDF und Wallet-Datei: serverseitig geprüft (Typ am Inhalt + Endung, Größe, aktive PDF-Inhalte, Archiv-Regeln), deterministisch gelesen (BCBP auch mit mehreren Segmenten), Vorschau mit Herkunft je Angabe und Kennzeichnung unsicherer/fehlender Felder, Korrektur, Flugvorschlag, bestätigte Zuordnung; danach Original unverändert und verschlüsselt (`BoardingPassFile`, Migration `0028`). Buchungsbestätigungen erkannt und abgelehnt, Dubletten (Datei, Code), neue Versionen (`superseded_by`), unlesbare Originale mit Zuordnung von Hand. „Original öffnen“ in der Vollbild-Ansicht, nur mit Netz; offline weiter nur der Code. Geschützter Download (nur Besitzer, `no-store`, `nosniff`, CSP `sandbox`, Prüfsumme). Screenshots unverändert (nur Code). 31 neue Backend-Tests, Full-Stack-Test erweitert. Kein KI, keine externen Dienste. | 
| 05.12.2026 | **Dokumente & Checklisten** | Neu: `docs/travel/TRAVEL_DOCUMENT_MANAGEMENT.md`, `docs/travel/TRAVEL_CHECKLIST_SYSTEM.md`, `docs/travel/TRAVEL_CHECKLIST_TEMPLATES.md`. Dokumentarten Transportbuchung und Reservierung, Erinnerung vor Ablauf (`remind_days_before`, nur Anzeige – Benachrichtigungen vorbereitet, nicht gebaut), „Datei entfernen“ ohne das Dokument zu löschen, Herunterladen, Suche und Filter (Art, Bitte prüfen, mit/ohne Datei), CSP und `Referrer-Policy` beim Abruf. Vorlagen: bearbeiten (Einträge mit Kategorie/Menge bzw. „Tage vor Reisebeginn“), neu anlegen, duplizieren (`duplicate/`), Art unveränderlich, Felder je Art gefiltert; beim Anwenden wird aus „Tage vorher“ ein Datum der Reise; Vorlagen bleiben Kopien. Fortschrittsbalken für die Vorbereitung, Packkategorie „Reiseapotheke“. Kein Ausweis-Scan nötig. Connections (Einkaufsliste, Aufgaben, Haushalt) bewusst nicht gebaut (Bereiche vor Connections). Migration `reisen/0029_documents_checklists` (nur hinzufügend). | Branch `reisen/dokumente` |
| 05.12.2026 | **Übersicht** | Neu: `docs/travel/TRAVEL_OVERVIEW.md`. Abgleich mit der Produktspezifikation (nächste Reise, Flüge, Vorbereitung, offene Checklisten, anstehende Buchungen, Ideen, Budget/Sparen, Schnellaktionen, Priorisierung nach Status). Neu: Reihenfolge der Bausteine nach Reisestatus (unterwegs/bald ≤ 14 Tage/später/keine Reise, feste Regeln), „Anstehende Buchungen“ der Fokus-Reise (ohne Flüge, „jetzt“, „noch nicht gebucht“), Hinweis „Aufgabe überfällig/bald fällig“ (früheste offene Fälligkeit, auch in „Noch zu klären“), Entwürfe ohne Termin in der Karte ohne Reise. API: `tasks_next_due` im Reiseobjekt (Subquery, keine Abfrage je Reise). Keine Migration. | Branch `reisen/uebersicht` |

## 9. Offene Punkte nach Stand 04.12.2026

| # | Punkt | Art |
|---|---|---|
| O1 | PR #2 bis #7 gemergt (04.12.2026); auf dem Server noch `migrate` (inkl. `reisen/0022` und `core/0025`), optional VAPID-Schlüssel und Timer `4inone-push` | Nutzer |
| O2 | Push auf echten Geräten prüfen (Produktionsbuild, HTTPS; iPhone nur als Home-Bildschirm-App) | Test nach Deploy |
| O3 | TS6: `travel.ts` weiter aufteilen (Formular-Dialoge in eigene Komponenten, Reise-Zustand in einen Store) – Weg in `docs/travel/TRAVEL_DOMAIN_ARCHITECTURE.md` § 5 | Schuld, Architekturschritt mit Freigabe |
| O4 | ~~TS10~~ erledigt 04.12.2026: Sichtbarkeit zentral in `reisen/access.py`; `reisen/public.py` bewusst erst, wenn ein zweiter Bereich Reisen braucht (Entscheidung A7) | erledigt |
| O5 | Titelbild einer Reise aus eigenem Foto (Spezifikation § 4.5/§ 11) – Bilder nur nach `TRAVEL_QUALITY_STANDARDS.md` § 2.1 | Funktion, Freigabe |
| O6 | ~~Ortssuche ohne Zustimmung~~ erledigt 04.12.2026: Opt-in je Person (D41) | erledigt |
| O7 | eigene Schlüssel `TRAVEL_DOCUMENT_KEYS`, `BOARDING_PASS_KEYS` in `deploy/docker/env.example` und auf dem Server setzen | Betrieb, Freigabe `deploy/` |
| O8 | verwaiste Dateien aus Kontolöschungen vor dem 04.12.2026 und alte Testordner in `backend/private_media` aufräumen (Probelauf, dann Löschen) | Datenlöschung, Freigabe |
| O9 | Virenscanner/Quarantäne, echter PDF-Parser, Verschlüsselung aller Dokumente, Plattenverschlüsselung prüfen (`TRAVEL_THREAT_MODEL.md` § 4) | Infrastruktur/Migration, Freigabe |
