# Lumiknot Travel — Migrationslog

Stand 04.12.2026. Alle Schema-Änderungen des Bereichs Reisen (`backend/reisen/migrations/`) mit Datenschritten,
Auswirkung auf vorhandene Daten und Rückweg. Datenmodell: `docs/travel/TRAVEL_DATA_MODEL.md`.

Grundregeln (`AGENTS.md` § 2): Migrationen sind **hinzufügend**. Daten werden nur mit Freigabe umgeschrieben oder
gelöscht. Eine neue Datenbank-Regel prüft vorher die vorhandenen Zeilen und bricht bei Verstößen ab, ohne etwas zu
ändern. Migrationen laufen in Tests nur gegen Testdatenbanken.

---

## 1. Übersicht

| Nr. | Datum | Inhalt | Datenschritt | Rückweg |
|---|---|---|---|---|
| 0001 | 28.09.2026 | Reise, Packliste, Programm, Ausgaben, Aufgaben | – | Schema |
| 0002–0006 | 30.09.2026 | Zeitraum-Regel überarbeitet, Gepäck/Anreise, Packlisten-Kategorie und Notiz, Aufgaben-Notiz, Reisewährung + Budget-Kategorien | – | Schema |
| 0007 | 01.10.2026 | `TripParticipant` (Mitreisende) | Ersteller jeder Reise wird Teilnehmer `OWNER` | Rücklauf ohne Datenschritt (`noop`) |
| 0008 | 05.10.2026 | Status und Planungsdetails | – | Schema |
| 0009 | 09.10.2026 | Reisen V1 | Status `IDEA` → `PLANNED`, `ACTIVE` → `CONFIRMED` | `noop` (alte Status gibt es nicht mehr) |
| 0010 | 10.10.2026 | Klima „Winter“ | – | Schema |
| 0011 | 10.10.2026 | Ausgaben mit Währung und Kurs-Schnappschuss | vorhandene Ausgaben in Reisewährung, Kurs 1 | `noop` |
| 0012 | 10.10.2026 | Gepäck als Liste | Einzelwert → Liste | umkehrbar (`to_single`) |
| 0013 | 12.11.2026 | Art des Programmpunkts, Frist für kostenlose Stornierung | – | Schema |
| 0014 | 15.11.2026 | Kostenaufteilung, Ausgleiche | – | Schema |
| 0015 | 22.11.2026 | Bordkarten (verschlüsselt) | – | Schema |
| 0016–0017 | 30.11.–01.12.2026 | Zeitzonen, strukturierte Buchungen, Flugdetails | – | Schema |
| 0018 | 01.12.2026 | Reisedokumente, Checklisten-Vorlagen | – | Schema |
| 0019 | 02.12.2026 | Ideen | – | Schema |
| 0020 | 03.12.2026 | Entwürfe ohne Datum (E5) | – | Schema |
| 0021 | 03.12.2026 | Ideen im Haushalt teilen (E8) | – | Schema |
| **0022** | 04.12.2026 | Datenmodell-Härtung (§ 2) | `updated_at` = Anlagezeitpunkt; Vorprüfung | Schema rückwärts, Datenschritt `noop` |
| 0023–0029 | 04.–05.12.2026 | Meine Reisen, private Notiz, Planung, Entdecken, Flüge, Bordkarten-Import, Dokumente & Checklisten (siehe die jeweiligen `TRAVEL_*`-Dokumente) | – | Schema |
| 0030 | 05.12.2026 | Herkunft einer Ausgabe: `TripExpense.booking`/`event`, je Quelle eine Ausgabe (`TRAVEL_BUDGET.md`) | – (bestehende Ausgaben ohne Quelle) | Schema |
| 0031 | 08.12.2026 | Budget & Finanzen: Kategorien `FLUEGE`/`VERSICHERUNG`, `TripBooking.cancellation_fee`, `TripExpense.kind`/`refund_of`/`trip_rate_source`/`trip_rate_date` (`TRAVEL_BUDGET_SYSTEM.md`) | `trip_rate_source` gefüllt: gleiche Währung → `SAME`, fremd mit Wert → `ECB` + Kursdatum (`TRAVEL_CURRENCY_RULES.md` § 6); Rückweg `noop` | Schema + Daten |

Verwandt: `connections/0009_trip_expense_booking` (03.12.2026, Ausgabe ↔ Finanzen-Buchung, E11) und
`core/0024_web_push` (Push-Abos, E9).

## 2. 0022 – Datenmodell-Härtung (04.12.2026)

### 2.1 Inhalt

1. `updated_at` (`auto_now`) für Packstück, Aufgabe, Programmpunkt, Buchung, Ausgabe, Ausgleich, Budget-Kategorie und
   Teilnahme. Bordkarten bleiben ohne, weil sie nie geändert werden.
2. Datenbank-Regeln:

| Regel | Tabelle | Bedingung |
|---|---|---|
| `trip_currency_iso` | Reise | Währung `^[A-Z]{3}$` |
| `trip_booking_currency_iso` | Buchung | Währung leer oder `^[A-Z]{3}$` |
| `trip_booking_cost_has_currency` | Buchung | Betrag nur mit Währung |
| `trip_booking_checkin_order` | Buchung | Check-in schließt nicht vor dem Öffnen |
| `trip_expense_currency_iso`, `trip_expense_home_currency_iso` | Ausgabe | ISO-Code (Heimatwährung darf leer sein) |
| `trip_expense_rates_positive` | Ausgabe | Kurse > 0 |
| `trip_expense_converted_not_negative` | Ausgabe | umgerechnete Beträge ≥ 0 |

Die API prüft diese Regeln seit ihrer Einführung (Serializer). Die Datenbank-Regeln sichern sie zusätzlich gegen
Admin, Skripte und künftige Fehler ab.

### 2.2 Auswirkung auf vorhandene Daten

- `updated_at`: Spalte wird mit `now()` angelegt und sofort auf `created_at` (Teilnahmen: `added_at`) gesetzt.
  Keine Zeile verliert Daten. Die Dauer wächst linear mit der Zeilenzahl (ein `UPDATE` je Tabelle).
- Regeln: `check_existing_rows` zählt vorher alle Verstöße. Bei null läuft die Migration durch. Sonst bricht sie mit
  einer Meldung wie dieser ab:

  ```
  reisen 0022: vorhandene Daten verletzen neue Regeln. Es wurde nichts geändert. …
  - Buchung mit Betrag ohne Währung: 2
  ```

  PostgreSQL rollt die ganze Migration zurück, also auch die neuen Spalten. Getestet in
  `reisen/test_migration_0022.py`: Daten bleiben erhalten, und 0022 gilt danach als nicht angewendet.
- Erwartung: keine Verstöße, weil alle Schreibwege über die geprüfte API laufen. Geprüft gegen Testdaten und die
  volle Test-Suite.

### 2.3 Wenn die Vorprüfung abbricht (Server)

1. Nichts erzwingen und keine Regel auskommentieren.
2. Betroffene Zeilen ansehen, z. B. in `manage.py shell`:
   `TripBooking.objects.filter(cost_amount__isnull=False, cost_currency='')`.
3. Mit dir klären, wie korrigiert wird (z. B. Reisewährung eintragen). Das ist eine Datenänderung und braucht
   Freigabe.
4. `manage.py migrate reisen` erneut ausführen.

### 2.4 Rückweg

`manage.py migrate reisen 0021` entfernt die Regeln und die `updated_at`-Spalten. Die Datenschritte sind `noop`, es
gehen nur die Änderungszeitpunkte verloren. Der Code ab 04.12.2026 erwartet `updated_at` und gehört dann ebenfalls
zurückgesetzt.

## 3. Bewusst nicht migriert

- Zeitzonen als Datenbank-Regel: die IANA-Liste ändert sich, darum prüft weiterhin der Serializer
  (`reisen/timezones.py`).
- Menge ≥ 1 bei Packstücken und neue Tabellen für Notizen oder Ziele: kein Bedarf, siehe
  `TRAVEL_DATA_MODEL.md` § 9.
- Umschreiben alter Daten: nicht nötig und ohne Freigabe nicht erlaubt.
