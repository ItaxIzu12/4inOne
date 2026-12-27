"""Listen-Abfragen der Reisen-API: optionale Pagination, Sortierung und Filter mit verständlichen 400-Antworten
(docs/travel/TRAVEL_API_REFERENCE.md § 2).

Kompatibilität: Ohne die neuen Parameter antwortet jeder Endpunkt wie bisher mit einer einfachen Liste in der
gewohnten Reihenfolge. Erst `?limit=` schaltet die Seitenform `{count, next, previous, results}` ein.
"""

from __future__ import annotations

from datetime import date

from django.utils.dateparse import parse_date
from rest_framework.exceptions import ValidationError
from rest_framework.filters import OrderingFilter
from rest_framework.pagination import LimitOffsetPagination

MAX_LIMIT = 200


def whole_number(raw: str) -> bool:
    """Nur Ziffern und kurz genug für `int()` und die Datenbank („²“ besteht `isdigit()`, aber nicht `int()`)."""
    return raw.isdecimal() and len(raw) <= 18


class OptionalPagination(LimitOffsetPagination):
    """`?limit=` (1–200) und `?offset=` (ab 0); ohne `limit` keine Pagination."""

    max_limit = MAX_LIMIT

    def get_limit(self, request):
        raw = request.query_params.get(self.limit_query_param)
        if raw is None:
            return None
        if not whole_number(raw) or not 1 <= int(raw) <= MAX_LIMIT:
            raise ValidationError({'limit': f'Bitte eine ganze Zahl von 1 bis {MAX_LIMIT}.'})
        return int(raw)

    def get_offset(self, request):
        raw = request.query_params.get(self.offset_query_param)
        if raw is None:
            return 0
        if not whole_number(raw):
            raise ValidationError({'offset': 'Bitte eine ganze Zahl ab 0.'})
        return int(raw)


class StrictOrderingFilter(OrderingFilter):
    """`?ordering=feld,-feld` nur mit den Feldern aus `view.ordering_fields`; Unbekanntes ergibt 400 statt still
    ignoriert zu werden. Die ID kommt immer als letzter Schlüssel dazu, damit Seiten stabil bleiben."""

    def get_ordering(self, request, queryset, view):
        raw = request.query_params.get(self.ordering_param)
        if raw is None:
            return self.get_default_ordering(view)
        fields = [part.strip() for part in raw.split(',') if part.strip()]
        allowed = list(getattr(view, 'ordering_fields', None) or [])
        unknown = [f for f in fields if f.lstrip('-') not in allowed]
        if not fields or unknown:
            raise ValidationError({'ordering': f'Unbekannte Sortierung. Erlaubt: {", ".join(allowed)} (mit „-“ absteigend).'})
        if not any(f.lstrip('-') == 'id' for f in fields):
            fields.append('id')
        return fields


def choice_param(params, name: str, choices) -> str | None:
    """Ein Wert aus `choices` oder None (Parameter fehlt); alles andere ist 400."""
    raw = params.get(name)
    if raw is None:
        return None
    if raw not in choices:
        raise ValidationError({name: f'Erlaubt: {", ".join(choices)}.'})
    return raw


def bool_param(params, name: str) -> bool | None:
    raw = params.get(name)
    if raw is None:
        return None
    if raw not in ('true', 'false'):
        raise ValidationError({name: 'Bitte true oder false.'})
    return raw == 'true'


def safe_date(raw: str | None) -> date | None:
    """`JJJJ-MM-TT` oder None – auch für formal richtige, aber unmögliche Tage wie 2027-02-30 (sonst HTTP 500)."""
    if not raw or len(raw) != 10:
        return None
    try:
        return parse_date(raw)
    except ValueError:
        return None


def date_param(params, name: str) -> date | None:
    raw = params.get(name)
    if raw is None:
        return None
    value = safe_date(raw)
    if value is None:
        raise ValidationError({name: 'Bitte ein Datum im Format JJJJ-MM-TT.'})
    return value


def year_param(params, name: str = 'year') -> int | None:
    raw = params.get(name)
    if raw is None:
        return None
    if not whole_number(raw) or not 1900 <= int(raw) <= 2200:
        raise ValidationError({name: 'Bitte ein Jahr wie 2027.'})
    return int(raw)


def date_range(params, start: str = 'date_from', end: str = 'date_to') -> tuple[date | None, date | None]:
    first, last = date_param(params, start), date_param(params, end)
    if first and last and last < first:
        raise ValidationError({end: 'Das Ende darf nicht vor dem Beginn liegen.'})
    return first, last
