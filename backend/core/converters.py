"""URL-Platzhalter für Datenbank-IDs (docs/travel/TRAVEL_SECURITY_MODEL.md § 3).

`<int:pk>` nimmt beliebig lange Ziffernfolgen an; eine 25-stellige „ID“ läuft in PostgreSQL über (bigint) und endet
als 500 statt 404. `<id:pk>` nimmt höchstens 18 Ziffern – jede solche Zahl passt in bigint –, alles andere ist
schlicht keine Adresse (404). Für DRF-Router dasselbe Muster: `ID_PATTERN` als `lookup_value_regex`.
"""

from django.urls import register_converter

ID_PATTERN = '[0-9]{1,18}'


class IdConverter:
    regex = ID_PATTERN

    def to_python(self, value: str) -> int:
        return int(value)

    def to_url(self, value) -> str:
        return str(int(value))


register_converter(IdConverter, 'id')
