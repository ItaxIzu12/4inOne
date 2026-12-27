"""Travel TC4: Werktage Mo–Fr im Reisezeitraum (reisen/workdays.py) und ihre Anzeige im Kalendereintrag der Reise."""

from datetime import date

import pytest

from reisen.workdays import workdays, workdays_label


@pytest.mark.parametrize('start, end, expected', [
    (date(2027, 5, 7), date(2027, 5, 9), 1),     # Fr–So
    (date(2027, 5, 8), date(2027, 5, 9), 0),     # Sa–So: nur Wochenende
    (date(2027, 5, 10), date(2027, 5, 10), 1),   # ein Montag
    (date(2027, 5, 10), date(2027, 5, 23), 10),  # zwei volle Wochen
    (date(2026, 12, 31), date(2027, 1, 2), 2),   # Do–Sa über den Jahreswechsel; ohne Bundesland zählt Neujahr mit
    (date(2027, 2, 26), date(2027, 3, 3), 4),    # über das Monatsende Februar
    (date(2027, 5, 9), date(2027, 5, 8), 0),     # vertauscht
    (None, date(2027, 5, 8), 0),
])
def test_workdays_count_monday_to_friday_inclusive(start, end, expected):
    assert workdays(start, end) == expected


@pytest.mark.parametrize('start, end, state, expected', [
    (date(2026, 12, 31), date(2027, 1, 2), 'NW', 1),   # Neujahr fällt weg
    (date(2027, 5, 3), date(2027, 5, 9), 'NW', 4),     # Christi Himmelfahrt
    (date(2027, 5, 24), date(2027, 5, 30), 'NW', 4),   # Fronleichnam
    (date(2027, 5, 24), date(2027, 5, 30), 'BE', 5),   # … nicht in Berlin
    (date(2027, 1, 1), date(2027, 1, 3), 'BE', 0),     # nur Feiertag und Wochenende
    (date(2027, 5, 1), date(2027, 5, 2), 'BE', 0),     # Feiertag am Samstag zieht nichts ab
])
def test_public_holidays_of_the_chosen_state_do_not_count(start, end, state, expected):
    assert workdays(start, end, state) == expected


def test_label():
    assert workdays_label(1) == '1 Werktag'
    assert workdays_label(5) == '5 Werktage'


@pytest.mark.django_db
def test_calendar_entry_of_the_trip_names_the_workdays():
    from django.contrib.auth import get_user_model

    from rest_framework.test import APIClient

    from connections import auto_links
    from reisen.models import Trip

    anna = get_user_model().objects.create_user(username='anna@example.com', email='anna@example.com', password='irrelevant-1A')
    weekend = Trip.objects.create(owner=anna, title='Wochenende', start_date=date(2030, 6, 8), end_date=date(2030, 6, 9))
    week = Trip.objects.create(owner=anna, title='Woche', travel_type='CITY_TRIP', start_date=date(2030, 6, 10), end_date=date(2030, 6, 16))
    client = APIClient()
    client.force_authenticate(anna)
    for trip in (weekend, week):
        assert client.post('/api/v1/connections/auto/', {'kind': 'TRIP_CALENDAR', 'source_id': trip.pk}, format='json').status_code in (200, 201)
    rows = {i['key']: i['context'] for i in auto_links.calendar_items(anna, date(2030, 6, 1), date(2030, 6, 30))}
    assert rows[f'trip:{weekend.pk}'] == ''  # nur Wochenende: keine Zahl
    assert rows[f'trip:{week.pk}'] == 'Städtereise · 5 Werktage'
    # Mit Bundesland: Pfingstmontag (10.06.2030) zählt nicht; andere Personen bleiben unberührt
    client.patch('/api/v1/auth/me/', {'federal_state': 'BE'}, format='json')
    rows = {i['key']: i['context'] for i in auto_links.calendar_items(anna, date(2030, 6, 1), date(2030, 6, 30))}
    assert rows[f'trip:{week.pk}'] == 'Städtereise · 4 Werktage'
