"""Gesetzliche Feiertage in Deutschland nach Bundesland (Travel E3, 27.12.2026) – fest im Code berechnet, ohne
Außendienst und ohne Bibliothek. Gegenstück im Frontend: `core/region/holidays.ts`.

Enthalten ist nur, was im ganzen Bundesland gilt. Feiertage einzelner Gemeinden (Mariä Himmelfahrt in Teilen Bayerns,
Fronleichnam in Teilen Sachsens und Thüringens, das Augsburger Friedensfest) fehlen, weil sie sich aus dem Bundesland
nicht ableiten lassen. Oster- und Pfingstsonntag (Brandenburg) fehlen, weil sie nie auf einen Werktag fallen.
Ändert ein Land seine Feiertage, werden hier und im Frontend Tag und erstes Jahr ergänzt.
"""

from __future__ import annotations

from datetime import date, timedelta

FEDERAL_STATES: tuple[tuple[str, str], ...] = (
    ('BW', 'Baden-Württemberg'), ('BY', 'Bayern'), ('BE', 'Berlin'), ('BB', 'Brandenburg'), ('HB', 'Bremen'),
    ('HH', 'Hamburg'), ('HE', 'Hessen'), ('MV', 'Mecklenburg-Vorpommern'), ('NI', 'Niedersachsen'),
    ('NW', 'Nordrhein-Westfalen'), ('RP', 'Rheinland-Pfalz'), ('SL', 'Saarland'), ('SN', 'Sachsen'),
    ('ST', 'Sachsen-Anhalt'), ('SH', 'Schleswig-Holstein'), ('TH', 'Thüringen'),
)
STATE_CODES = frozenset(code for code, _ in FEDERAL_STATES)

EPIPHANY = {'BW', 'BY', 'ST'}
CORPUS_CHRISTI = {'BW', 'BY', 'HE', 'NW', 'RP', 'SL'}
ALL_SAINTS = {'BW', 'BY', 'NW', 'RP', 'SL'}
# Bundesland → erstes Jahr
WOMENS_DAY = {'BE': 2019, 'MV': 2023}
REFORMATION = {'BB': 1991, 'MV': 1991, 'SN': 1991, 'ST': 1991, 'TH': 1991, 'HB': 2018, 'HH': 2018, 'NI': 2018, 'SH': 2018}


def easter(year: int) -> date:
    """Ostersonntag (gregorianisch, Meeus/Jones/Butcher)."""
    a, (b, c) = year % 19, divmod(year, 100)
    (d, e), g = divmod(b, 4), (8 * b + 13) // 25
    h = (19 * a + b - d - g + 15) % 30
    i, k = divmod(c, 4)
    m = (32 + 2 * e + 2 * i - h - k) % 7
    n = (a + 11 * h + 22 * m) // 451
    month, day = divmod(h + m - 7 * n + 114, 31)
    return date(year, month, day + 1)


def holidays(year: int, state: str) -> dict[date, str]:
    """Tag → Name; leer ohne (oder mit unbekanntem) Bundesland."""
    if state not in STATE_CODES:
        return {}
    sunday = easter(year)
    days = {
        date(year, 1, 1): 'Neujahr',
        sunday - timedelta(days=2): 'Karfreitag',
        sunday + timedelta(days=1): 'Ostermontag',
        date(year, 5, 1): 'Tag der Arbeit',
        sunday + timedelta(days=39): 'Christi Himmelfahrt',
        sunday + timedelta(days=50): 'Pfingstmontag',
        date(year, 10, 3): 'Tag der Deutschen Einheit',
        date(year, 12, 25): '1. Weihnachtstag',
        date(year, 12, 26): '2. Weihnachtstag',
    }
    if state in EPIPHANY:
        days[date(year, 1, 6)] = 'Heilige Drei Könige'
    if year >= WOMENS_DAY.get(state, 9999):
        days[date(year, 3, 8)] = 'Internationaler Frauentag'
    if state == 'BE' and year in (2020, 2025):
        days[date(year, 5, 8)] = 'Tag der Befreiung'
    if state in CORPUS_CHRISTI:
        days[sunday + timedelta(days=60)] = 'Fronleichnam'
    if state == 'SL':
        days[date(year, 8, 15)] = 'Mariä Himmelfahrt'
    if state == 'TH' and year >= 2019:
        days[date(year, 9, 20)] = 'Weltkindertag'
    if year == 2017 or year >= REFORMATION.get(state, 9999):  # 2017 einmalig bundesweit
        days[date(year, 10, 31)] = 'Reformationstag'
    if state in ALL_SAINTS:
        days[date(year, 11, 1)] = 'Allerheiligen'
    if state == 'SN':  # Mittwoch vor dem 23. November
        days[date(year, 11, 22) - timedelta(days=(date(year, 11, 22).weekday() - 2) % 7)] = 'Buß- und Bettag'
    return days


def workday_holidays(start: date, end: date, state: str) -> dict[date, str]:
    """Feiertage in [start, end], die auf Montag bis Freitag fallen."""
    if state not in STATE_CODES:
        return {}
    return {day: name for year in range(start.year, end.year + 1) for day, name in holidays(year, state).items()
            if start <= day <= end and day.weekday() < 5}
