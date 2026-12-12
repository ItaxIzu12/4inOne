"""Entdecken als persönlicher Inspirationsbereich (05.12.2026, docs/travel/TRAVEL_DISCOVERY_SYSTEM.md):
Favoriten, Tags, Suche/Filter, sichere Links und die kontrollierte Übernahme mit Herkunft und Dublettenschutz."""

from datetime import date, timedelta

import pytest
from django.contrib.auth import get_user_model
from rest_framework.test import APIClient

from reisen.models import Trip, TripBooking, TripEvent, TripIdea, TripParticipant

BASE = '/api/v1/reisen/'
pytestmark = pytest.mark.django_db


def user(name):
    return get_user_model().objects.create_user(username=name, email=f'{name}@example.com', password='test-secret-234')


@pytest.fixture
def people():
    return {name: user(name) for name in ('sophie', 'max', 'lena')}


def api(u):
    client = APIClient(raise_request_exception=False)
    client.force_authenticate(u)
    return client


def trip_for(owner, title='Portugal', tz='Europe/Lisbon', **members):
    start = date.today() + timedelta(days=30)
    trip = Trip.objects.create(owner=owner, title=title, destination='Porto', start_date=start, end_date=start + timedelta(days=5), timezone=tz)
    TripParticipant.objects.create(trip=trip, user=owner, role='OWNER')
    for role, member in members.items():
        TripParticipant.objects.create(trip=trip, user=member, role=role.upper())
    return trip


def idea(client, **data):
    response = client.post(f'{BASE}ideas/', {'kind': 'SIGHT', 'title': 'Livraria Lello', **data}, format='json')
    assert response.status_code == 201, response.content
    return response.json()


# ---------- CRUD, Kategorien, Favoriten, Tags ----------

def test_crud_with_new_categories_favorite_and_tags(people):
    client = api(people['sophie'])
    created = idea(client, category='FOOD', tags=['#Essen', 'essen', '  Porto  ', ''], favorite=True)
    assert created['category'] == 'FOOD' and created['favorite'] is True
    assert created['tags'] == ['Essen', 'Porto']  # ohne #, ohne Dublette, getrimmt
    changed = client.patch(f"{BASE}ideas/{created['id']}/", {'category': 'ADVENTURE', 'favorite': False, 'tags': []}, format='json').json()
    assert (changed['category'], changed['favorite'], changed['tags']) == ('ADVENTURE', False, [])
    assert client.delete(f"{BASE}ideas/{created['id']}/").status_code == 204
    assert not TripIdea.objects.exists()


@pytest.mark.parametrize('tags, message', [
    (['x' * 31], '30 Zeichen'),
    ([f't{i}' for i in range(9)], 'Höchstens 8'),
    ('Wandern', 'Liste'),
    ([1, 2], 'Liste'),
])
def test_tags_are_limited(people, tags, message):
    response = api(people['sophie']).post(f'{BASE}ideas/', {'title': 'X', 'tags': tags}, format='json')
    assert response.status_code == 400 and message in str(response.json()['tags'])


def test_favorite_and_tags_stay_private_when_shared(people, settings):
    from core.models import Household, HouseholdMembership

    household = Household.objects.create(name='WG')
    for name in ('sophie', 'max'):
        HouseholdMembership.objects.create(household=household, user=people[name])
    idea(api(people['sophie']), title='Madeira', favorite=True, tags=['Wandern'], shared_household=True)
    seen = api(people['max']).get(f'{BASE}ideas/').json()
    assert len(seen) == 1 and seen[0]['favorite'] is False and seen[0]['tags'] == ['Wandern'] and seen[0]['adoptions'] == []
    assert api(people['max']).get(f'{BASE}ideas/?favorite=true').json() == []


# ---------- Suche und Filter ----------

def test_search_and_filters(people):
    client = api(people['sophie'])
    idea(client, title='Madeira', kind='DESTINATION', category='NATURE', note='Levada-Wanderungen', favorite=True, tags=['Wandern'])
    idea(client, title='Pastéis de Belém', category='FOOD', place='Lissabon', tags=['Süßes'])
    idea(client, title='Bergsteigen', category='ADVENTURE', custom_category='Klettern')
    idea(api(people['max']), title='Madeira von Max')  # fremd und nicht geteilt

    def titles(query):
        return sorted(i['title'] for i in client.get(f'{BASE}ideas/{query}').json())

    assert titles('?search=levada') == ['Madeira']  # Notiz
    assert titles('?search=lissabon') == ['Pastéis de Belém']  # Ort
    assert titles('?search=klettern') == ['Bergsteigen']  # eigene Kategorie
    assert titles('?search=wandern') == ['Madeira']  # Tag
    assert titles('?category=FOOD') == ['Pastéis de Belém']
    assert titles('?category=ADVENTURE') == ['Bergsteigen']
    assert titles('?favorite=true') == ['Madeira']
    assert titles('?tag=süßes') == ['Pastéis de Belém']
    assert titles('?kind=DESTINATION&favorite=1') == ['Madeira']
    assert titles('?category=UNBEKANNT') == ['Bergsteigen', 'Madeira', 'Pastéis de Belém']  # unbekannt = kein Filter


# ---------- Links als nicht vertrauenswürdige Eingabe ----------

@pytest.mark.parametrize('url', [
    'javascript:alert(1)', 'data:text/html,<script>alert(1)</script>', 'file:///etc/passwd', 'ftp://example.org/x',
    'https://nutzer:passwort@example.org/', 'https://exa mple.org/', 'https://example.org/\nSet-Cookie:x', 'https://',
    '//example.org/pfad',
])
def test_unsafe_links_are_rejected(people, url):
    response = api(people['sophie']).post(f'{BASE}ideas/', {'title': 'X', 'url': url}, format='json')
    assert response.status_code == 400, url
    assert 'url' in response.json()


def test_safe_link_is_stored_trimmed_and_never_fetched(people, monkeypatch):
    import socket
    import urllib.request

    def forbidden(*args, **kwargs):
        raise AssertionError('Links werden nie abgerufen')

    monkeypatch.setattr(urllib.request, 'urlopen', forbidden)
    monkeypatch.setattr(socket, 'create_connection', forbidden)
    created = idea(api(people['sophie']), kind='LINK', url='  https://example.org/porto?x=1#karte  ')
    assert created['url'] == 'https://example.org/porto?x=1#karte'


# ---------- Übernahme in Reisen ----------

def test_adopt_as_event_keeps_origin_and_blocks_duplicates(people):
    sophie, max_ = people['sophie'], people['max']
    trip = trip_for(sophie, editor=max_)
    client = api(sophie)
    sight = idea(client, note='Vorher Tickets online', url='https://example.org/lello', place='Porto')
    day = trip.start_date + timedelta(days=1)
    response = client.post(f"{BASE}ideas/{sight['id']}/adopt/", {'target': 'event', 'trip': trip.pk, 'date': day.isoformat(), 'time': '10:30'}, format='json')
    assert response.status_code == 201, response.content
    body = response.json()
    event = TripEvent.objects.get(pk=body['created']['id'])
    assert (event.trip_id, event.title, event.location, event.source_idea_id) == (trip.pk, 'Livraria Lello', 'Porto', sight['id'])
    assert event.note == 'Vorher Tickets online\nhttps://example.org/lello' and not event.untimed
    assert event.timezone == 'Europe/Lisbon'
    assert body['idea']['trip'] == trip.pk
    assert body['idea']['adoptions'] == [{'type': 'event', 'id': event.pk, 'trip': trip.pk, 'trip_title': 'Portugal', 'title': 'Livraria Lello'}]
    # Mitreisende sehen nur „aus Entdecken“, nicht die Idee
    shown = api(max_).get(f'{BASE}events/?trip={trip.pk}').json()
    assert shown[0]['from_idea'] is True and 'source_idea' not in shown[0]

    again = client.post(f"{BASE}ideas/{sight['id']}/adopt/", {'target': 'event', 'trip': trip.pk, 'date': day.isoformat()}, format='json')
    assert again.status_code == 409
    assert again.json()['existing'] == {'type': 'event', 'id': event.pk, 'trip': trip.pk, 'trip_title': 'Portugal', 'title': 'Livraria Lello', 'from_idea': True}
    assert TripEvent.objects.count() == 1
    forced = client.post(f"{BASE}ideas/{sight['id']}/adopt/", {'target': 'event', 'trip': trip.pk, 'date': day.isoformat(), 'force': True}, format='json')
    assert forced.status_code == 201
    second = TripEvent.objects.get(pk=forced.json()['created']['id'])
    assert second.untimed and second.ends_at is None  # ohne Uhrzeit → nur der Tag


def test_same_title_in_trip_counts_as_duplicate(people):
    sophie = people['sophie']
    trip = trip_for(sophie)
    TripEvent.objects.create(trip=trip, title='livraria lello', starts_at='2030-01-01T10:00:00Z')
    sight = idea(api(sophie))
    response = api(sophie).post(f"{BASE}ideas/{sight['id']}/adopt/", {'target': 'event', 'trip': trip.pk, 'date': trip.start_date.isoformat()}, format='json')
    assert response.status_code == 409 and response.json()['existing']['from_idea'] is False


def test_adopt_as_planned_stay_and_food_category(people):
    sophie = people['sophie']
    trip = trip_for(sophie)
    client = api(sophie)
    stay = idea(client, kind='STAY', title='Casa do Rio', place='Porto', country='Portugal')
    response = client.post(f"{BASE}ideas/{stay['id']}/adopt/", {'target': 'stay', 'trip': trip.pk}, format='json')
    assert response.status_code == 201, response.content
    booking = TripBooking.objects.get(pk=response.json()['created']['id'])
    assert (booking.kind, booking.status, booking.address, booking.source_idea_id) == ('STAY', 'PLANNED', 'Porto, Portugal', stay['id'])
    assert (booking.start_date, booking.end_date, booking.created_by_id) == (trip.start_date, trip.end_date, sophie.pk)
    assert client.post(f"{BASE}ideas/{stay['id']}/adopt/", {'target': 'stay', 'trip': trip.pk}, format='json').status_code == 409
    # Storniert zählt nicht als Dublette
    booking.status = 'CANCELLED'
    booking.save()
    assert client.post(f"{BASE}ideas/{stay['id']}/adopt/", {'target': 'stay', 'trip': trip.pk}, format='json').status_code == 201
    food = idea(client, title='Francesinha', category='FOOD')
    made = client.post(f"{BASE}ideas/{food['id']}/adopt/", {'target': 'event', 'trip': trip.pk, 'date': trip.start_date.isoformat(), 'time': '19:00'}, format='json')
    assert TripEvent.objects.get(pk=made.json()['created']['id']).kind == 'FOOD'


def test_adopt_as_draft_once(people):
    client = api(people['sophie'])
    madeira = idea(client, kind='DESTINATION', title='Madeira', country='Portugal', season='April bis Juni', note='Levadas')
    response = client.post(f"{BASE}ideas/{madeira['id']}/adopt/", {'target': 'draft'}, format='json')
    assert response.status_code == 201, response.content
    draft = Trip.with_drafts.get(pk=response.json()['created']['id'])
    assert (draft.status, draft.title, draft.destination, draft.start_date) == ('DRAFT', 'Madeira', 'Portugal', None)
    assert draft.notes == 'Levadas\nReisezeit: April bis Juni'
    assert response.json()['idea']['trip_is_draft'] is True
    again = client.post(f"{BASE}ideas/{madeira['id']}/adopt/", {'target': 'draft'}, format='json')
    assert again.status_code == 409 and again.json()['existing']['type'] == 'draft'
    assert Trip.with_drafts.filter(status='DRAFT').count() == 1


def test_adopt_needs_edit_rights_and_own_idea(people, settings):
    from core.models import Household, HouseholdMembership

    sophie, max_, lena = people['sophie'], people['max'], people['lena']
    viewer_trip = trip_for(max_, viewer=sophie)
    own = idea(api(sophie))
    denied = api(sophie).post(f"{BASE}ideas/{own['id']}/adopt/", {'target': 'event', 'trip': viewer_trip.pk, 'date': viewer_trip.start_date.isoformat()}, format='json')
    assert denied.status_code == 400 and 'trip' in denied.json()
    cancelled = trip_for(sophie, title='Abgesagt')
    cancelled.status = 'CANCELLED'
    cancelled.save()
    assert api(sophie).post(f"{BASE}ideas/{own['id']}/adopt/", {'target': 'stay', 'trip': cancelled.pk}, format='json').status_code == 400
    missing_day = api(sophie).post(f"{BASE}ideas/{own['id']}/adopt/", {'target': 'event', 'trip': trip_for(sophie).pk}, format='json')
    assert missing_day.status_code == 400 and 'date' in missing_day.json()
    # Eine im Haushalt geteilte Idee darf Lena nicht direkt übernehmen – erst „Zu meinen Ideen“
    household = Household.objects.create(name='WG')
    for person in (sophie, lena):
        HouseholdMembership.objects.create(household=household, user=person)
    TripIdea.objects.filter(pk=own['id']).update(shared_household=True)
    lena_trip = trip_for(lena)
    assert api(lena).post(f"{BASE}ideas/{own['id']}/adopt/", {'target': 'stay', 'trip': lena_trip.pk}, format='json').status_code == 403
    assert not TripEvent.objects.exists() and not TripBooking.objects.exists()


def test_origin_survives_but_idea_deletion_keeps_entries(people):
    sophie = people['sophie']
    trip = trip_for(sophie)
    client = api(sophie)
    sight = idea(client)
    client.post(f"{BASE}ideas/{sight['id']}/adopt/", {'target': 'event', 'trip': trip.pk, 'date': trip.start_date.isoformat()}, format='json')
    client.delete(f"{BASE}ideas/{sight['id']}/")
    event = TripEvent.objects.get()
    assert event.source_idea_id is None  # Programmpunkt bleibt, nur die Herkunft entfällt
    assert client.get(f'{BASE}events/?trip={trip.pk}').json()[0]['from_idea'] is False


def test_adoptions_hide_trips_i_no_longer_see(people):
    sophie, max_ = people['sophie'], people['max']
    trip = trip_for(max_, editor=sophie)
    client = api(sophie)
    sight = idea(client)
    client.post(f"{BASE}ideas/{sight['id']}/adopt/", {'target': 'event', 'trip': trip.pk, 'date': trip.start_date.isoformat()}, format='json')
    TripParticipant.objects.filter(trip=trip, user=sophie).delete()
    assert client.get(f"{BASE}ideas/{sight['id']}/").json()['adoptions'] == []


def test_export_contains_favorite_and_tags(people):
    import json
    import zipfile

    from datenexport.export import build_export

    idea(api(people['sophie']), favorite=True, tags=['Bücher'])
    handle, _, _ = build_export(people['sophie'])
    handle.seek(0)
    row = json.loads(zipfile.ZipFile(handle).read('reisen.json'))['ideen'][0]
    assert row['favorite'] is True and row['tags'] == ['Bücher']


def test_viewer_cannot_adopt_an_idea_into_a_shared_trip(people):
    """Gesamtprüfung 07.12.2026: nur Bearbeitungsrecht (OWNER/EDITOR) darf eine Idee in eine Reise übernehmen."""
    sophie, lena = people['sophie'], people['lena']
    trip = trip_for(sophie, viewer=lena)
    for target, extra in (('event', {'date': trip.start_date.isoformat()}), ('stay', {})):
        sight = idea(api(lena), kind='SIGHT' if target == 'event' else 'STAY', title=f'Idee {target}')
        response = api(lena).post(f"{BASE}ideas/{sight['id']}/adopt/", {'target': target, 'trip': trip.pk, **extra}, format='json')
        assert response.status_code == 400 and 'trip' in response.json(), response.content
    assert not TripEvent.objects.filter(trip=trip).exists() and not TripBooking.objects.filter(trip=trip).exists()
