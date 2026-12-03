"""Flughäfen (IATA → Name, Stadt, Land, Zeitzone) aus dem Paket `airportsdata` (MIT, D30/E7) – lokal, ohne Abruf von
außen. Laut Paket ist die Genauigkeit nicht garantiert: die Oberfläche übernimmt die Zeitzone nur als Vorschlag."""

from __future__ import annotations

from functools import lru_cache

MAX_RESULTS = 8


@lru_cache(maxsize=1)
def _data() -> dict[str, dict]:
    import airportsdata

    return {code: row for code, row in airportsdata.load('IATA').items() if row.get('tz')}


def _present(row: dict) -> dict:
    return {'iata': row['iata'], 'name': row['name'], 'city': row['city'], 'country': row['country'], 'tz': row['tz']}


def lookup(code: str) -> dict | None:
    row = _data().get((code or '').strip().upper())
    return _present(row) if row else None


def search(query: str) -> list[dict]:
    """Genauer IATA-Code zuerst, dann Treffer am Anfang von Stadt/Name, dann irgendwo darin."""
    q = (query or '').strip()
    if len(q) < 2:
        return []
    exact = lookup(q) if len(q) == 3 else None
    needle = q.casefold()
    starts, contains = [], []
    for row in _data().values():
        if exact and row['iata'] == exact['iata']:
            continue
        city, name = row['city'].casefold(), row['name'].casefold()
        if city.startswith(needle) or name.startswith(needle):
            starts.append(row)
        elif needle in city or needle in name:
            contains.append(row)
        if len(starts) >= MAX_RESULTS:
            break
    results = ([exact] if exact else []) + [_present(r) for r in starts + contains]
    return results[:MAX_RESULTS]
