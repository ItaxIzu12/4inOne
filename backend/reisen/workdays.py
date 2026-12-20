"""Travel TC4 (20.12.2026, docs/travel/TRAVEL_CONNECTION_ENGINE.md § 4): Werktage im Reisezeitraum.

Gezählt werden Montag bis Freitag zwischen erstem und letztem Reisetag, beide eingeschlossen. Feiertage zählen nicht
(Entscheidung E3: zuerst nur Werktage; Feiertage brauchen Bundesland und Datenquelle, erst nach eigener Freigabe).
Die Zahl ist ein Anhaltspunkt für Urlaubstage, keine Urlaubsberechnung. Gegenstück im Frontend:
`features/travel/shared/travel-logic.ts` › `workdays`.
"""

from __future__ import annotations

from datetime import date, timedelta


def workdays(start: date | None, end: date | None) -> int:
    """Mo–Fr in [start, end]; 0 ohne Daten oder bei vertauschten Daten. Ohne Schleife über alle Tage."""
    if start is None or end is None or end < start:
        return 0
    days = (end - start).days + 1
    weeks, rest = divmod(days, 7)
    count = weeks * 5
    for offset in range(rest):
        if (start + timedelta(days=offset)).weekday() < 5:
            count += 1
    return count


def workdays_label(count: int) -> str:
    return '1 Werktag' if count == 1 else f'{count} Werktage'
