"""Travel E3: gesetzliche Feiertage je Bundesland (core/holidays.py) und die Einstellung im Profil. Dieselben Zahlen
prüft das Frontend in core/region/holidays.spec.ts."""

from datetime import date

import pytest
from django.contrib.auth import get_user_model
from rest_framework.test import APIClient

from core.holidays import easter, holidays, workday_holidays

COUNT_2026 = {'BW': 12, 'BY': 12, 'BE': 10, 'BB': 10, 'HB': 10, 'HH': 10, 'HE': 10, 'MV': 11, 'NI': 10, 'NW': 11, 'RP': 11,
              'SL': 12, 'SN': 11, 'ST': 11, 'SH': 10, 'TH': 11}


@pytest.mark.parametrize('day', [date(2024, 3, 31), date(2025, 4, 20), date(2026, 4, 5), date(2027, 3, 28), date(2028, 4, 16),
                                 date(2029, 4, 1), date(2030, 4, 21), date(2038, 4, 25)])
def test_easter(day):
    assert easter(day.year) == day


def test_number_of_holidays_per_state():
    assert {state: len(holidays(2026, state)) for state in COUNT_2026} == COUNT_2026
    assert holidays(2026, '') == {} and holidays(2026, 'XX') == {}


@pytest.mark.parametrize('day, state, name', [
    (date(2027, 5, 6), 'NW', 'Christi Himmelfahrt'), (date(2027, 5, 17), 'NW', 'Pfingstmontag'),
    (date(2027, 5, 27), 'HE', 'Fronleichnam'), (date(2027, 5, 27), 'BE', None), (date(2026, 11, 18), 'SN', 'Buß- und Bettag'),
    (date(2023, 11, 22), 'SN', 'Buß- und Bettag'), (date(2018, 3, 8), 'BE', None), (date(2019, 3, 8), 'BE', 'Internationaler Frauentag'),
    (date(2022, 3, 8), 'MV', None), (date(2025, 5, 8), 'BE', 'Tag der Befreiung'), (date(2026, 5, 8), 'BE', None),
    (date(2017, 10, 31), 'BY', 'Reformationstag'), (date(2026, 10, 31), 'BY', None), (date(2026, 8, 15), 'BY', None),
])
def test_single_days(day, state, name):
    assert holidays(day.year, state).get(day) == name


def test_workday_holidays_skip_weekends_and_cross_the_year():
    assert list(workday_holidays(date(2026, 12, 24), date(2027, 1, 6), 'BY').values()) == ['1. Weihnachtstag', 'Neujahr', 'Heilige Drei Könige']
    assert list(workday_holidays(date(2026, 12, 24), date(2027, 1, 6), 'NW').values()) == ['1. Weihnachtstag', 'Neujahr']


@pytest.mark.django_db
def test_the_state_is_a_voluntary_personal_setting():
    user = get_user_model().objects.create_user(username='a@example.com', email='a@example.com', password='x')
    client = APIClient()
    client.force_authenticate(user)
    url = '/api/v1/auth/me/'
    assert client.get(url).json()['federal_state'] == ''
    assert client.patch(url, {'federal_state': 'NW'}, format='json').json()['federal_state'] == 'NW'
    assert client.patch(url, {'federal_state': 'XX'}, format='json').status_code == 400
    assert client.patch(url, {'home_currency': 'CHF'}, format='json').json()['federal_state'] == 'NW'
    assert client.patch(url, {'federal_state': ''}, format='json').json()['federal_state'] == ''
