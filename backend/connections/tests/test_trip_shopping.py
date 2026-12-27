"""Travel TC5 (20.12.2026, docs/travel/TRAVEL_CONNECTION_ENGINE.md § 4): Packlisten-Punkte „muss ich kaufen“ →
„Auf Einkaufsliste“ legt je Punkt einen Eintrag im eigenen Haushalt an, nie doppelt; abgehakt im Haushalt = gekauft."""

from datetime import timedelta

import pytest
from django.contrib.auth import get_user_model
from django.utils import timezone
from rest_framework.test import APIClient

from connections.models import HomeLinkEvent, TripShoppingItem
from core.models import Household, HouseholdMembership
from haushalt import services as home_services
from haushalt.models import ShoppingItem
from reisen.models import PackingItem, Trip, TripParticipant

pytestmark = pytest.mark.django_db


def _user(name):
    return get_user_model().objects.create_user(username=f'{name}@example.com', email=f'{name}@example.com',
                                                password='x', first_name=name.capitalize())


def _client(user):
    client = APIClient()
    client.force_authenticate(user)
    return client


def _url(trip):
    return f'/api/v1/connections/home/reisen/{trip.pk}/einkauf/'


@pytest.fixture
def w():
    sophie, max_, lena, eve, jonas = (_user(n) for n in ('sophie', 'max', 'lena', 'eve', 'jonas'))
    home = Household.objects.create(name='Zuhause')
    HouseholdMembership.objects.create(user=sophie, household=home, role=HouseholdMembership.Role.ADMIN)
    HouseholdMembership.objects.create(user=max_, household=home)
    other = Household.objects.create(name='Anderswo')
    HouseholdMembership.objects.create(user=lena, household=other, role=HouseholdMembership.Role.ADMIN)
    start = timezone.localdate() + timedelta(days=5)
    trip = Trip.objects.create(owner=sophie, title='Lissabon', start_date=start, end_date=start + timedelta(days=3), currency='EUR')
    TripParticipant.objects.create(trip=trip, user=sophie, role=TripParticipant.Role.OWNER)
    TripParticipant.objects.create(trip=trip, user=max_, role=TripParticipant.Role.EDITOR)
    TripParticipant.objects.create(trip=trip, user=lena, role=TripParticipant.Role.EDITOR)
    TripParticipant.objects.create(trip=trip, user=eve, role=TripParticipant.Role.VIEWER)
    sunscreen = PackingItem.objects.create(trip=trip, title='Sonnencreme', category='HYGIENE', to_buy=True)
    adapter = PackingItem.objects.create(trip=trip, title='Reiseadapter', quantity=2, category='TECHNIK', to_buy=True)
    passport = PackingItem.objects.create(trip=trip, title='Reisepass', category='DOKUMENTE')
    return {'sophie': sophie, 'max': max_, 'lena': lena, 'eve': eve, 'jonas': jonas, 'trip': trip, 'home': home,
            'sunscreen': sunscreen, 'adapter': adapter, 'passport': passport}


def test_marked_items_go_onto_the_default_list_of_the_own_household_once(w):
    client = _client(w['sophie'])
    state = client.get(_url(w['trip'])).data
    assert (state['available'], state['to_buy_open'], state['items']) == (True, 2, [])
    r = client.post(_url(w['trip']), {}, format='json')
    assert r.status_code == 201, r.data
    assert sorted(x['status'] for x in r.data['results']) == ['created', 'created']
    assert r.data['to_buy_open'] == 0
    assert {i['status'] for i in r.data['items']} == {'on_list'}
    assert r.data['items'][0]['list_name'] == home_services.active_shopping_list(w['home']).name
    items = {i.name: i for i in ShoppingItem.objects.filter(shopping_list__household=w['home'])}
    assert set(items) == {'Sonnencreme', 'Reiseadapter'}
    assert items['Reiseadapter'].quantity == '2'
    assert items['Sonnencreme'].notes == 'Für die Reise „Lissabon“'
    assert items['Sonnencreme'].added_by == w['sophie']
    # zweimal gedrückt und von Max (selber Haushalt): nichts Neues
    again = _client(w['max']).post(_url(w['trip']), {'packing_items': [w['sunscreen'].pk, w['adapter'].pk]}, format='json')
    assert again.status_code == 200 and {x['status'] for x in again.data['results']} == {'exists'}
    assert ShoppingItem.objects.count() == 2
    assert HomeLinkEvent.objects.filter(kind='TRIP_SHOPPING', action='CREATE').count() == 2


def test_a_chosen_item_counts_as_to_buy_and_nothing_marked_means_a_clear_message(w):
    client = _client(w['sophie'])
    PackingItem.objects.filter(trip=w['trip']).update(to_buy=False)
    r = client.post(_url(w['trip']), {}, format='json')
    assert r.status_code == 400 and r.data['detail'] == 'Markiere erst, was du noch kaufen musst.'
    r = client.post(_url(w['trip']), {'packing_items': [w['passport'].pk]}, format='json')
    assert r.status_code == 201
    w['passport'].refresh_from_db()
    assert w['passport'].to_buy is True


def test_checked_in_the_household_means_bought_and_stays_bought_after_the_purchase_is_completed(w):
    client = _client(w['sophie'])
    client.post(_url(w['trip']), {'packing_items': [w['sunscreen'].pk]}, format='json')
    item = ShoppingItem.objects.get(name='Sonnencreme')
    item.is_checked, item.checked_at = True, timezone.now()
    item.save()
    assert client.get(_url(w['trip'])).data['items'][0]['status'] == 'bought'
    item.is_checked, item.checked_at = False, None
    item.save()
    assert client.get(_url(w['trip'])).data['items'][0]['status'] == 'on_list'
    item.is_checked, item.checked_at = True, timezone.now()
    item.save()
    item.delete()  # Einkauf abgeschlossen: abgehakte Einträge werden entfernt
    row = client.get(_url(w['trip'])).data['items'][0]
    assert row['status'] == 'bought' and row['list_name'] == ''
    assert TripShoppingItem.objects.get().shopping_item_id is None


def test_open_entry_deleted_frees_the_item_packing_item_deleted_keeps_the_entry(w):
    client = _client(w['sophie'])
    client.post(_url(w['trip']), {}, format='json')
    ShoppingItem.objects.get(name='Sonnencreme').delete()
    state = client.get(_url(w['trip'])).data
    assert state['to_buy_open'] == 1 and len(state['items']) == 1
    w['adapter'].delete()
    assert not TripShoppingItem.objects.exists()
    assert ShoppingItem.objects.filter(name='Reiseadapter').exists()  # Haushaltsdaten bleiben
    assert set(HomeLinkEvent.objects.filter(kind='TRIP_SHOPPING').values_list('action', flat=True)) == {'CREATE', 'TARGET_GONE', 'SOURCE_GONE'}


def test_permissions_viewer_strangers_no_household_and_foreign_households(w):
    assert _client(w['eve']).get(_url(w['trip'])).data['available'] is False
    assert _client(w['eve']).post(_url(w['trip']), {}, format='json').status_code == 403
    assert _client(w['jonas']).get(_url(w['trip'])).status_code == 404  # keine Teilnahme: wie nicht vorhanden
    stranger_trip = Trip.objects.create(owner=w['lena'], title='Privat', status='DRAFT', currency='EUR')
    assert _client(w['sophie']).post(_url(stranger_trip), {}, format='json').status_code == 404
    # Lena (anderer Haushalt) sieht „gekauft/auf der Liste“, aber nicht den Namen der fremden Liste
    _client(w['sophie']).post(_url(w['trip']), {'packing_items': [w['sunscreen'].pk]}, format='json')
    row = _client(w['lena']).get(_url(w['trip'])).data['items'][0]
    assert row == {'packing_item': w['sunscreen'].pk, 'status': 'on_list', 'list_name': ''}
    # Punkte anderer Reisen lassen sich nicht unterschieben
    foreign = PackingItem.objects.create(trip=stranger_trip, title='Fremd', to_buy=True)
    assert _client(w['sophie']).post(_url(w['trip']), {'packing_items': [foreign.pk]}, format='json').status_code == 404
    # ohne Haushalt
    TripParticipant.objects.create(trip=w['trip'], user=w['jonas'], role=TripParticipant.Role.EDITOR)
    state = _client(w['jonas']).get(_url(w['trip'])).data
    assert state['available'] is False and 'keinem Haushalt' in state['problem']
    assert _client(w['jonas']).post(_url(w['trip']), {}, format='json').status_code == 400


def test_invalid_input_is_refused(w):
    client = _client(w['sophie'])
    assert client.post(_url(w['trip']), {'packing_items': 'alle'}, format='json').status_code == 400
    assert client.post(_url(w['trip']), {'packing_items': [True]}, format='json').status_code == 400
    assert client.post(_url(w['trip']), {'packing_items': list(range(1, 102))}, format='json').status_code == 400


def test_to_buy_is_part_of_the_packing_item_api(w):
    client = _client(w['sophie'])
    url = f'/api/v1/reisen/packing-items/{w["passport"].pk}/'
    r = client.patch(url, {'to_buy': True}, format='json')
    assert r.status_code == 200, r.data
    assert r.data['to_buy'] is True
