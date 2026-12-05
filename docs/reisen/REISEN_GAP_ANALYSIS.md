# Lumiknot Reisen — Gap-Analyse

Stand: 30.11.2026 · Vergleicht den gebauten Stand (`docs/reisen/REISEN_FEATURE_INVENTORY.md`) mit der Spezifikation
(`docs/reisen/REISEN_PRODUCT_SPECIFICATION.md`). **Keine Implementierung.**

Spalten:

- **Heute:** ✅ vorhanden · 🟡 teilweise · ⬜ fehlt · 🔴 fehlerhaft
- **Lücke:** was zur Spezifikation fehlt
- **Art:** FE Frontend · BE Backend · MIG Migration (additiv) · CON Connection Engine · MARKE Freigabe Stufe C · ENT
  offene Entscheidung (Spezifikation § 14)
- **Aufwand** [A]: S klein (≤ 1 Tag) · M mittel (2–4 Tage) · L groß (≥ 1 Woche)

---

## 0. Vorbedingungen aus der Bestandsanalyse (vor jedem Ausbau)

| # | Lücke | Heute | Art | Aufwand |
|---|---|---|---|---|
| V1 | Kontrast im dunklen Modus (3 E2E rot) | 🔴 | FE | S |
| V2 | `?trip=abc` → 500 | 🔴 | BE | S |
| V3 | `backfill_pending` bei jedem GET | 🟡 | BE | S |
| V4 | Schreib-Throttle `reisen_write`, Mengengrenzen | 🟡 | BE | S |
| V5 | Klartext-Bordkarte im `localStorage` | 🟡 | FE, ENT | S–M |
| V6 | `travel.ts` (1.641 Zeilen) zerlegen, bevor neue Dialoge dazukommen | 🟡 | FE | M |
| V7 | Feste Farbwerte → Tokens (Grundlage für die Farbwelt) | 🟡 | FE | S |

V1–V4 und V7 sind durch den bestehenden Freeze gedeckt (Bugfix, A11y, Sicherheit). V6 ist eine Umstrukturierung
**ohne** Verhaltensänderung und erleichtert jede weitere Stufe.

## 1. Navigation und Informationsarchitektur

| Spezifikation | Heute | Lücke | Art | Aufwand |
|---|---|---|---|---|
| Bereichs-Untermenü (5 Einträge) in Sidebar/Tablet/Handy | ⬜ `/reisen` = Meine Reisen, keine Unterseiten [G] | Unterrouten, Untermenü in der App-Shell (gilt dann für alle Bereiche als Muster, Stufe B) | FE | M |
| Alte Links kompatibel | ✅ heute `?trip=&tab=` [G] | Umleitungen auf neue Pfade, Tests | FE | S |
| Reise-Reiter: Übersicht · Ablauf · Buchungen · Vorbereitung · Budget · Dokumente | 🟡 Übersicht · Ablauf · Planung · Packliste · Budget [G] | „Buchungen“, „Dokumente“ neu. Planung+Packliste → „Vorbereitung“ mit alten Adressen. | FE | M |

## 2. Übersicht (Bereich)

| Spezifikation | Heute | Lücke | Art | Aufwand |
|---|---|---|---|---|
| Nächste Reise mit Titelbild | 🟡 Bordkarte „Als Nächstes“ auf Meine Reisen und Startseite, kein Bild [G] | Bereichs-Übersicht, Titelbild (siehe 3) | FE | M |
| Bevorstehende Flüge | ⬜ (nur Bordkarten je Reise) | hängt an Flug-Objekt (§ 5) | FE, BE | mit § 5 |
| Vorbereitungsstatus, offene Checklisten | 🟡 je Reise vorhanden [G] | reiseübergreifend bündeln | FE, BE | S |
| Anstehende Buchungen | ⬜ | hängt an Buchungen (§ 4) | FE | mit § 4 |
| Gespeicherte Reiseideen | ⬜ | hängt an Entdecken (§ 6) | FE | mit § 6 |
| Budget und Sparfortschritt getrennt | 🟡 Budget je Reise ✅, Sparfortschritt ⬜ (Relation `FUNDED_BY` vorhanden, keine Anzeige) [G] | Lesen des verknüpften Sparziels über `connections` | CON, FE | S–M |
| Schnellaktionen | ⬜ | Leiste mit fünf Aktionen | FE | S |
| Priorisierung nach Reisestatus | 🟡 Startseite/Today hat einfache Regeln (`connections/today.py`) [G] | Regelwerk § 4.1 (deterministisch), Endpunkt `overview/` | BE, FE | M |

## 3. Meine Reisen, Status, Detail

| Spezifikation | Heute | Lücke | Art | Aufwand |
|---|---|---|---|---|
| Status `draft` | ⬜ „Kein Entwurf“ (`REISEN_V1.md`) [G] | Wert `DRAFT`, Ausschluss aus Kalender/Heute/Finanzen/Überschneidung | BE, MIG, CON, ENT (E5) | M |
| `planned` / `completed` / `cancelled` | ✅ PLANNED/CONFIRMED/DONE/CANCELLED [G] | Anzeige „Geplant · bestätigt“ für CONFIRMED, keine Datenänderung | FE | S |
| `ongoing` abgeleitet | ✅ aus Zeitraum [G] | künftig mit Zielzeitzone | BE, FE | S |
| Titelbild | ⬜, ausdrücklich „keine Coverbilder“ (`DESIGN.md`) [G] | Upload über `core/files.py`, Anzeige, Fallback | BE, MIG, FE, MARKE (E3) | M |
| Tagesplanung, Aktivitäten | ✅ Ablauf/`TripEvent` [G] | Buchungen abgeleitet einblenden, Zeitzone | FE, BE | M |
| Unterkünfte (mehrere) | 🟡 eine, Freitext [G] | `TripBooking` Art Unterkunft | BE, MIG, FE, ENT (E4) | L (mit § 4) |
| Flüge, Zug, Mietwagen, Transfers | 🟡 nur `transport_type` + Notiz [G] | `TripBooking` + `FlightDetail` | BE, MIG, FE | L |
| Reisebudget | ✅ | Sparziel-Anzeige | CON | S |
| Dokumente in der Reise | ⬜ | Reiter Dokumente (§ 7) | – | mit § 7 |
| Persönliche Notizen | ✅ `TripPrivateNote` „Meine Notiz“ (05.12.2026, `TRAVEL_TRIP_DETAIL.md`) | `TripPersonalNote` | BE, MIG, FE | S |
| Listen: Entwürfe, Suche, Jahr-Filter | 🟡 Bevorstehend/Vergangen/Abgesagt [G] | Entwürfe, Suche, Jahr | FE, BE | S |

## 4. Buchungen

| Spezifikation | Heute | Lücke | Art | Aufwand |
|---|---|---|---|---|
| Gemeinsames Buchungsmodell mit Art und Status | ⬜ | `TripBooking` (TripScoped), Serializer, Rechte, Matrix-Einträge | BE, MIG | L |
| Buchungsnummer verschlüsselt, gekürzt, nur Ersteller:in | 🟡 Muster in `reisen/boarding.py` [G] | Wiederverwendung der Verschlüsselung, eigener Abruf-Endpunkt | BE | S |
| Sichtbarkeit „nur ich / Mitreisende“ | ⬜ (alles Reise-Rolle) [G] | Feld + Filter in Queryset und Rechten | BE | M |
| Fehlend/unbestätigt sichtbar | 🟡 Bordkarte zeigt Leeres als leer [A] | Anzeige-Regeln, Texte | FE | S |
| Buchung im Ablauf (abgeleitet) | ⬜ | Zusammenführung Events + Buchungen im Ablauf | FE (oder BE-Lesesicht) | M |
| Kosten → Reiseausgabe (mit Bestätigung) | ⬜ | Aktion „als Ausgabe übernehmen“ | FE, BE | S |
| Bestehende Unterkunft/Stornofrist weiter nutzbar | ✅ [G] | Doppelanzeige vermeiden, „in Buchung umwandeln“ | FE, ENT (E4) | S |

## 5. Flüge & Bordkarten

| Spezifikation | Heute | Lücke | Art | Aufwand |
|---|---|---|---|---|
| Manuelle Flugerfassung | ⬜ | `FlightDetail`, Formular (Bottom Sheet) | BE, MIG, FE | M |
| Flughäfen IATA + Zeitzone | ⬜ | Flughafenliste lokal oder manuelle Zeitzone | BE, ENT (E7) | S–M |
| Lokale Zeiten + Zeitzonen, „+1“ | ⬜ (Zeiten ohne Ortszeitzone) [G] | § 9 Zeitzonen | BE, FE | M |
| Flugnummer, Airline, Klasse, Sitz, Status | 🟡 aus Bordkarte (Text) [G] | strukturierte Felder | BE | mit Flugerfassung |
| Check-in-Fristen + Erinnerungen | ⬜ | Felder, `core.Notification`, Kalenderableitung, E-Mail-Digest | BE, CON | M |
| PDF- und PKPASS-Import | ✅ Bordkarte Schritt 1 [G] | Flug-Vorschlag aus BCBP (deterministisch) | BE, FE | S–M |
| Original-Bordkartenverwaltung | ✅ je Reise [G] | Verbindung Bordkarte ↔ Flug, Übersicht auf der Flugseite | BE, MIG, FE | S |
| Persönliches Flugarchiv | ⬜ (Bordkarten werden gelöscht) [G] | Flugdaten bleiben, Archiv-Ansicht | FE, BE | S |
| Seite „Flüge & Bordkarten“ (Figma 9:329) | ⬜ | neue Unterseite | FE | M |
| Keine künstlichen Bordkarten | ✅ nur Originalcode [G] | beibehalten, Test | – | – |

## 6. Entdecken

| Spezifikation | Heute | Lücke | Art | Aufwand |
|---|---|---|---|---|
| Wunschliste/Ideen (Ziel, Sehenswürdigkeit, Unterkunft, Link, Notiz) | ⬜ „Reiseideen: kein vorhandener Code“ [G/D] | `TripIdea`, API, Seite | BE, MIG, FE | M |
| Kategorien inkl. eigener | ⬜ | Enum + eigener Text | BE | S |
| Eigenes Foto | ⬜ | `core/files.py` | BE, FE | S |
| Übernahme in Reise | ⬜ | Aktionen „Reise daraus planen“, „als Programmpunkt“, „als Unterkunft“ mit Bestätigung | FE, BE | M |
| Kein Katalog, kein Link-Abruf | – | Regel festschreiben, Test, dass Links nie serverseitig geladen werden | BE | S |

## 7. Dokumente & Checklisten

| Spezifikation | Heute | Lücke | Art | Aufwand |
|---|---|---|---|---|
| Dokumente mit Kategorien (inkl. eigener) | ⬜ [G] | `TravelDocument`, Upload, Download, Rechte | BE, MIG, FE | L |
| Gültigkeitserinnerungen | ⬜ | `valid_until`, Benachrichtigung, Übersicht | BE, FE | S–M |
| Keine Pflicht für Ausweis-Scans | – | Ausweis ohne Datei möglich, Hinweis bei Scan | FE | S |
| Sichere Ablage | 🟡 `core/files.py`, private Ablage vorhanden [G]. Verschlüsselung der Dateien ⬜ | Download-Endpunkt, Kontingent, ggf. Verschlüsselung | BE, ENT (E10) | M |
| Offline je Dokument | ✅ Stufe 7 | – | FE | – |
| Packliste, Vorbereitungsliste | ✅ [G] | in „Vorbereitung“ zusammenführen | FE | S |
| Wiederverwendbare eigene Vorlagen | ⬜ (nur feste Regeln) [G] | `ChecklistTemplate` | BE, MIG, FE | M |
| Seite „Dokumente & Checklisten“ | ⬜ | reiseübergreifende Ansicht | FE | M |

## 8. Zeitzonen

| Spezifikation | Heute | Lücke | Art | Aufwand |
|---|---|---|---|---|
| Lokale Zeit + IANA-Zone je Termin | ⬜ `TripEvent.starts_at` als Zeitpunkt aus der Gerätezeit (`toISOString` in `travel.ts`) [G] | Feld `timezone`, Umrechnung, Anzeige | BE, MIG, FE | M |
| Zielzeitzone der Reise | ⬜ | `Trip.timezone` | BE, MIG | S |
| „Unterwegs“/„Tag x“ in Zielzeit | 🟡 Server-Zeitzone `Europe/Berlin` (`TIME_ZONE`) [G] | Berechnung mit Zielzone | BE, FE | S |
| Altdaten ohne stille Umrechnung | – | „Zeiten prüfen“-Hinweis | FE | S |

## 9. Responsive, Offline, PWA

| Spezifikation | Heute | Lücke | Art | Aufwand |
|---|---|---|---|---|
| Globale Sidebar / untere Navigation | ✅ [G] | Untermenü (§ 1) | FE | – |
| Bottom Sheets | ✅ `shared/ui/modal` ≤ 640 px [G] | nutzen | – | – |
| Mehrspaltige Planung am Desktop | 🟡 Ablauf einspaltig [A] | Layout Ablauf + Buchungen | FE | M |
| Bordkarte in ≤ 2 Tipps | 🟡 Übersicht › Karte Bordkarten [G] | Schnellzugriff in Übersicht und Flugseite | FE | S |
| Reiseinhalte offline | ✅ Stufe 7 (Reise, Ablauf, Buchungen, Dokumente) | – | FE | – |
| Touch ≥ 44/48 px, 320 px – Desktop, AA hell/dunkel | ✅ Stufe 7 geprüft (`e2e/reisen-a11y.spec.ts`) | – | FE | – |

## 10. Connection Engine

| Spezifikation | Heute | Lücke | Art | Aufwand |
|---|---|---|---|---|
| Budget → Finanzen | 🟡 `TRIP_FINANCE` nur EUR, nur Ersteller:in [G] | Heimatwährung | CON, ENT (E6) | M |
| Sparziel-Fortschritt | 🟡 Relation ✅, Anzeige ⬜ | Lesesicht | CON | S |
| Ausgaben ↔ Transaktion | 🟡 Relation ✅ [G] | Oberfläche „mit Transaktion verknüpfen“ | FE | S |
| Urlaubstage | 🟡 Zeitraum im Kalender ✅. Urlaubskonto in Organisation ⬜ [G] | nicht in V2 | – | – |
| Aktivitäten im Kalender | ✅ `TRIP_ITINERARY` [G] | Zeitzone beachten | CON | S |
| Flüge, Check-in im Kalender | ⬜ | `TRIP_BOOKINGS_CALENDAR` (abgeleitet aus Buchungen) | CON, MIG | M |
| Reisevorbereitung ↔ Haushaltsaufgabe | ✅ Relation `AFFECTS` [G] | – | – | – |
| Geplante Abwesenheit im Haushalt | ⬜ (kein Abwesenheitskonzept in Haushalt) [G] | `TRIP_ABSENCE` opt-in, Anzeige im Haushalt über Hook | CON, MIG, FE | M |

## 11. Gestaltung und Marke

| Spezifikation | Heute | Lücke | Art | Aufwand |
|---|---|---|---|---|
| Travel-Farbwelt | 🟡 eigene Reise-Primitiven (`#197390`, `#2197be`, `#e4f3f7`) [G] | neue Werte, Dunkelvarianten ableiten und messen | MARKE (E1) | S |
| Cloud/Text/Border/Deep Ocean als Bereichsflächen | ⬜, verboten außer Finance-Ausnahme [G] | Ausnahme „Travel Editorial“ | MARKE (E2) | M |
| Eigene Fotos, Bildsprache | ⬜, „keine Coverbilder“ [G] | Regel in `SECTION_IDENTITY.md`/`DESIGN.md` ändern | MARKE (E3) | S |
| Mehrschichtige Schatten, Flugkarten | 🟡 Bordkarte `app-trip-pass` [G] | Komponenten-Tokens, Flugkarte | FE (Stufe B) | M |
| Frontend-Verfeinerung Handy/iPad wie Finanzen | ⬜ [G] | mit dem Ausbau | FE | M |

## 12. Sicherheit, Datenschutz, Betrieb

| Spezifikation | Heute | Lücke | Art | Aufwand |
|---|---|---|---|---|
| Objekt-Sichtbarkeit „nur ich“ | 🟡 nur Bordkarten [G] | Buchungen, Dokumente, Flüge | BE | M |
| Permission-Matrix für neue Endpunkte | ✅ Muster [G] | neue Einträge | BE | S |
| Datenexport neue Modelle | ✅ Muster [G] | Erweiterung, Vollständigkeitstest | BE | S |
| `cleanup_expired` für Offline-/Code-Daten | ✅ Bordkarten [G] | Buchungsnummern nach Reiseende? (nur bei „nach Reise löschen“) | BE | S |
| Kein externer Abruf | ✅ heute keiner außer EZB [G] | Regel für Links/Flughafendaten | – | – |
| Speicherkontingent | ⬜ | Kontingent je Person | BE, ENT (E10) | S |

## 13. Größte Lücken (zusammengefasst)

1. **Buchungen und Flüge als Objekte** fehlen. Sie tragen Übersicht, Ablauf, Flugseite, Kalender und Archiv. Das ist
   der zentrale Baustein.
2. **Zeitzonen** fehlen und sind heute fehleranfällig. Sie sind Voraussetzung für Flüge.
3. **Dokumente** fehlen ganz, dazu gehören sichere Ablage, Gültigkeit und offline.
4. **Entdecken** fehlt ganz, ist aber fachlich klein und unabhängig.
5. **Bereichsnavigation und Übersicht** verlangen einen neuen Aufbau der Seiten, nicht nur neue Reiter.
6. **Marke** (Farbwelt, Fotos, Bereichs-Ausnahme) braucht drei Freigaben, bevor gestaltet wird.
7. **Offline** gilt heute nur für Bordkarten, der Nutzen am Flughafen und im Hotel hängt daran.
