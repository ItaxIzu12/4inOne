"""Reisen V2 E9 (03.12.2026, docs/DECISIONS.md D36): Ideen im Haushalt teilen – nur lesen, nur der aktive Haushalt."""

import io

import pytest
from django.contrib.auth import get_user_model
from django.core.files.uploadedfile import SimpleUploadedFile
from PIL import Image
from rest_framework.test import APIClient

from core.models import Household, HouseholdMembership
from reisen.models import Trip, TripIdea

BASE = '/api/v1/reisen/ideas/'
pytestmark = pytest.mark.django_db


@pytest.fixture(autouse=True)
def private_media(tmp_path, settings):
    settings.PRIVATE_MEDIA_ROOT = tmp_path / 'private'


def person(name, household=None):
    user = get_user_model().objects.create_user(username=name, email=f'{name}@example.com', password='test-secret-234', first_name=name.title())
    own = Household.objects.create(name=f'Zuhause {name}')
    HouseholdMembership.objects.create(user=user, household=own, role=HouseholdMembership.Role.ADMIN)
    if household is not None:
        HouseholdMembership.objects.create(user=user, household=household, role=HouseholdMembership.Role.MEMBER)
    return user


def api(u):
    client = APIClient(raise_request_exception=False)
    client.force_authenticate(u)
    return client


@pytest.fixture
def home():
    sophie = person('sophie')
    household = HouseholdMembership.objects.get(user=sophie).household
    return {'sophie': sophie, 'max': person('max', household), 'eve': person('eve')}


def _photo():
    buffer = io.BytesIO()
    Image.new('RGB', (20, 20), 'teal').save(buffer, 'JPEG')
    return SimpleUploadedFile('foto.jpg', buffer.getvalue(), content_type='image/jpeg')


def test_sharing_is_off_until_switched_on_and_read_only(home):
    sophie, max_ = api(home['sophie']), api(home['max'])
    idea = sophie.post(BASE, {'title': 'Lofoten', 'kind': 'DESTINATION', 'note': 'Polarlicht'}, format='json').json()
    assert idea['shared_household'] is False and idea['mine'] is True
    assert max_.get(BASE).json() == []

    sophie.patch(f'{BASE}{idea["id"]}/', {'shared_household': True}, format='json')
    seen = max_.get(BASE).json()
    assert [(i['title'], i['mine'], i['owner_name']) for i in seen] == [('Lofoten', False, 'Sophie')]
    assert max_.get(f'{BASE}{idea["id"]}/').status_code == 200
    # nur lesen
    assert max_.patch(f'{BASE}{idea["id"]}/', {'title': 'Meins'}, format='json').status_code == 403
    assert max_.delete(f'{BASE}{idea["id"]}/').status_code == 403
    assert TripIdea.objects.get(pk=idea['id']).title == 'Lofoten'
    # Filter
    assert max_.get(f'{BASE}?from=me').json() == []
    assert [i['title'] for i in max_.get(f'{BASE}?from=household').json()] == ['Lofoten']


def test_people_outside_the_household_never_see_it(home):
    sophie, eve = api(home['sophie']), api(home['eve'])
    idea = sophie.post(BASE, {'title': 'Lofoten', 'shared_household': True}, format='json').json()
    assert eve.get(BASE).json() == []
    for method in ('get', 'patch', 'delete'):
        assert getattr(eve, method)(f'{BASE}{idea["id"]}/', {}, format='json').status_code == 404
    assert eve.post(f'{BASE}{idea["id"]}/copy/').status_code == 404


def test_leaving_the_household_ends_sharing_immediately(home):
    sophie, max_ = api(home['sophie']), api(home['max'])
    sophie.post(BASE, {'title': 'Lofoten', 'shared_household': True}, format='json')
    assert len(max_.get(BASE).json()) == 1
    household = HouseholdMembership.objects.filter(user=home['sophie']).first().household
    HouseholdMembership.objects.filter(user=home['max'], household=household).delete()
    assert max_.get(BASE).json() == []


def test_trip_and_photo_stay_private_unless_photo_is_shared(home):
    sophie, max_ = api(home['sophie']), api(home['max'])
    draft = Trip.with_drafts.create(owner=home['sophie'], title='Geheimer Entwurf', status=Trip.Status.DRAFT)
    response = sophie.post(BASE, {'title': 'Lofoten', 'shared_household': 'true', 'trip': draft.pk, 'image': _photo()}, format='multipart')
    assert response.status_code == 201, response.content
    idea = response.json()
    seen = max_.get(f'{BASE}{idea["id"]}/').json()
    assert (seen['trip'], seen['trip_title'], seen['has_image']) == (None, '', False)
    assert max_.get(f'{BASE}{idea["id"]}/image/').status_code == 404
    sophie.patch(f'{BASE}{idea["id"]}/', {'share_image': True}, format='json')
    assert max_.get(f'{BASE}{idea["id"]}/').json()['has_image'] is True
    assert max_.get(f'{BASE}{idea["id"]}/image/').status_code == 200


def test_copy_makes_an_own_idea_without_photo_or_trip(home):
    sophie, max_ = api(home['sophie']), api(home['max'])
    idea = sophie.post(BASE, {'title': 'Lofoten', 'place': 'Reine', 'country': 'Norwegen', 'category': 'NATURE', 'note': 'Polarlicht',
                              'shared_household': True}, format='json').json()
    copy = max_.post(f'{BASE}{idea["id"]}/copy/')
    assert copy.status_code == 201
    data = copy.json()
    assert (data['title'], data['place'], data['mine'], data['shared_household'], data['trip'], data['has_image']) == ('Lofoten', 'Reine', True, False, None, False)
    assert TripIdea.objects.get(pk=data['id']).owner == home['max']
    assert sophie.post(f'{BASE}{idea["id"]}/copy/').status_code == 400
