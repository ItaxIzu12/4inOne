# Lumiknot Travel — Transport

Stand 05.12.2026 · verbindlich. Fahrten sind Buchungen (`TripBooking`). Flüge mit Bordkarten und Check-in:
`REISEN_PRODUCT_SPECIFICATION.md` § 4.4 und die Seite „Flüge & Bordkarten“. Ablauf: `TRAVEL_PLANNING_SYSTEM.md`.

---

## 1. Arten

| Art | `kind` | Pflicht (Backend `BOOKING_REQUIRED`) | Im Ablauf |
|---|---|---|---|
| Flug | `FLIGHT` | Abflughafen, Zielflughafen, Abflugzeit | ein Eintrag „FRA → HND“ |
| Zugfahrt | `TRAIN` | Von, Nach, Abfahrtszeit | ein Eintrag |
| Busfahrt | `BUS` (neu) | Von, Nach, Abfahrtszeit | ein Eintrag |
| Fähre | `FERRY` (neu) | Abfahrtshafen, Zielhafen, Abfahrtszeit | ein Eintrag |
| Transfer | `TRANSFER` | Von, Nach, Abholzeit | ein Eintrag |
| Mietwagen | `CAR_RENTAL` | Abholung (Ort, Zeit), Rückgabe (Datum, Zeit) | Abholung und Rückgabe |
| Sonstiges | `OTHER` | Titel | ein Eintrag |

## 2. Orte, Zeiten, Zeitzonen

- Abfahrt: `from_place`, `start_date`, `start_time`, `start_tz`; Ankunft: `to_place`, `end_date`, `end_time`, `end_tz`.
  Jede Seite hat **ihre eigene Zone** (Fähre Fukuoka → Busan, Flug Frankfurt → Tokio).
- Das Backend rechnet daraus `starts_at`/`ends_at` (UTC); Ankunft vor Abfahrt (über Zonen gerechnet) → `400`.
- Anzeige in Ortszeit („13:25 – 08:10 +1“) und **echte Dauer** aus den Zeitpunkten
  (`planning-logic.ts › travelDuration`: „11 Std. 45 Min.“). Ohne Ankunftszeit keine Dauer, sondern die Lücke
  „Ankunft fehlt“ (Flug, Zug, Bus, Fähre).
- Bei Flügen schlägt eine lokale Flughafenliste die Zone vor; sonst gilt die Zone der Reise oder des Geräts.

## 3. Buchungsinformationen und Dokumente

Anbieter, Status, verschlüsselte Buchungsnummer (gekürzt gezeigt), Kosten, Notiz, Kontakt (nicht bei Flug und Zug),
Sichtbarkeit (Flug und Zug standardmäßig „Nur ich“). Tickets und Bestätigungen hängen als Dokument an der Buchung
(`TravelDocument.booking`, siehe `TRAVEL_ACCOMMODATION_SYSTEM.md` § 3).

## 4. Konsistenz

- Eine Quelle: Ablauf, Kalender und „Heute“ lesen die Buchung, nichts wird kopiert.
- Überschneidende Fahrten und Programmpunkte werden als Hinweis gezeigt (`TRAVEL_PLANNING_SYSTEM.md` § 4).
- Ein früher als Programmpunkt eingetragener „ICE nach Berlin“ bleibt ein Programmpunkt; es gibt keine automatische
  Umwandlung (keine stillen Datenänderungen).

## 5. Bewusst nicht

Keine Fahrplan-, Verspätungs- oder Buchungs-APIs, keine Routenkarten, keine Preisabfragen.
