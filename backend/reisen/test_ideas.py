"""Reisen V2 Stufe 5 (02.12.2026): Entdecken – persönliche Reiseideen."""

import io
import json
import zipfile
from datetime import date, timedelta
from unittest import mock

import pytest
from django.contrib.auth import get_user_model
from django.core.files.uploadedfile import SimpleUploadedFile
from PIL import Image
from rest_framework.test import APIClient

from reisen import documents
from reisen.models import Trip, TripIdea, TripParticipant

BASE = '/api/v1/reisen/'
pytestmark = pytest.mark.django_db


@pytest.fixture(autouse=True)
def private_media(tmp_path, settings):
    settings.PRIVATE_MEDIA_ROOT = tmp_path / 'private'


def user(name):
    return get_user_model().objects.create_user(username=name, email=f'{name}@example.com', password='test-secret-234')


@pytest.fixture
def people():
    return {name: user(name) for name in ('sophie', 'max')}


def api(u):
    client = APIClient(raise_request_exception=False)
    client.force_authenticate(u)
    return client


def _photo(fmt='JPEG'):
    buffer = io.BytesIO()
    image = Image.new('RGB', (40, 30), 'teal')
    exif = image.getexif()
    exif[0x0110] = 'Kamera-Modell'
    image.save(buffer, fmt, exif=exif)
    return buffer.getvalue()


def test_idea_is_private_and_filterable(people):
    client = api(people['sophie'])
    a = client.post(f'{BASE}ideas/', {'kind': 'DESTINATION', 'title': 'Madeira', 'country': 'Portugal', 'category': 'NATURE',
                                      'season': 'April bis Juni'}, format='json')
    assert a.status_code == 201, a.json()
    client.post(f'{BASE}ideas/', {'kind': 'SIGHT', 'title': 'Livraria Lello', 'place': 'Porto', 'category': 'CULTURE'}, format='json')
    assert [i['title'] for i in client.get(f'{BASE}ideas/?category=NATURE').json()] == ['Madeira']
    assert [i['title'] for i in client.get(f'{BASE}ideas/?kind=SIGHT').json()] == ['Livraria Lello']
    max_ = api(people['max'])
    assert max_.get(f'{BASE}ideas/').json() == []
    for method in ('get', 'patch', 'delete'):
        assert getattr(max_, method)(f"{BASE}ideas/{a.json()['id']}/").status_code == 404


def test_links_must_be_http_and_are_never_fetched(people):
    client = api(people['sophie'])
    for bad in ('javascript:alert(1)', 'file:///etc/passwd', 'data:text/html,hi'):
        response = client.post(f'{BASE}ideas/', {'kind': 'LINK', 'title': 'X', 'url': bad}, format='json')
        assert response.status_code == 400, bad
    # Kein Netzzugriff beim Speichern eines Links
    with mock.patch('urllib.request.urlopen') as urlopen, mock.patch('socket.create_connection') as connect:
        ok = client.post(f'{BASE}ideas/', {'kind': 'LINK', 'title': 'Wanderführer', 'url': 'https://example.org/madeira'}, format='json')
    assert ok.status_code == 201 and not urlopen.called and not connect.called


def test_own_photo_is_cleaned_private_and_counts_towards_quota(people):
    client = api(people['sophie'])
    created = client.post(f'{BASE}ideas/', {'kind': 'DESTINATION', 'title': 'Lofoten', 'image': SimpleUploadedFile('lofoten.jpg', _photo())},
                          format='multipart').json()
    assert created['has_image'] is True
    image = client.get(f"{BASE}ideas/{created['id']}/image/")
    assert image.status_code == 200 and image['Content-Type'] == 'image/jpeg' and image['Cache-Control'] == 'no-store'
    assert Image.open(io.BytesIO(image.content)).getexif().get(0x0110) is None  # Kameradaten entfernt
    assert api(people['max']).get(f"{BASE}ideas/{created['id']}/image/").status_code == 404
    pdf = client.post(f'{BASE}ideas/', {'kind': 'NOTE', 'title': 'PDF', 'image': SimpleUploadedFile('x.pdf', b'%PDF-1.7\n' + b'x' * 50)},
                      format='multipart')
    assert pdf.status_code == 400 and 'image' in pdf.json()
    assert documents.used_bytes(people['sophie']) == TripIdea.objects.get(pk=created['id']).image_size
    with mock.patch.object(documents, 'QUOTA', 10):
        full = client.post(f'{BASE}ideas/', {'kind': 'DESTINATION', 'title': 'Voll', 'image': SimpleUploadedFile('b.jpg', _photo())},
                           format='multipart')
    assert full.status_code == 400 and not TripIdea.objects.filter(title='Voll').exists()
    removed = client.patch(f"{BASE}ideas/{created['id']}/", {'remove_image': True}, format='json')
    assert removed.json()['has_image'] is False and documents.used_bytes(people['sophie']) == 0


def test_adopting_into_a_trip_only_remembers_the_trip(people):
    sophie = people['sophie']
    start = date.today() + timedelta(days=30)
    trip = Trip.objects.create(owner=sophie, title='Portugal', destination='Porto', start_date=start, end_date=start + timedelta(days=5))
    TripParticipant.objects.create(trip=trip, user=sophie, role='OWNER')
    foreign = Trip.objects.create(owner=people['max'], title='Fremd', destination='X', start_date=start, end_date=start)
    client = api(sophie)
    idea = client.post(f'{BASE}ideas/', {'kind': 'SIGHT', 'title': 'Livraria Lello'}, format='json').json()
    assert client.patch(f"{BASE}ideas/{idea['id']}/", {'trip': foreign.pk}, format='json').status_code == 400
    linked = client.patch(f"{BASE}ideas/{idea['id']}/", {'trip': trip.pk}, format='json').json()
    assert (linked['trip'], linked['trip_title']) == (trip.pk, 'Portugal')
    trip.delete()
    assert TripIdea.objects.get(pk=idea['id']).trip is None  # Idee bleibt


def test_export_contains_ideas_and_photos(people):
    from datenexport.export import build_export

    client = api(people['sophie'])
    client.post(f'{BASE}ideas/', {'kind': 'DESTINATION', 'title': 'Lofoten', 'image': SimpleUploadedFile('l.jpg', _photo())}, format='multipart')
    handle, _, _ = build_export(people['sophie'])
    handle.seek(0)
    archive = zipfile.ZipFile(handle)
    ideas = json.loads(archive.read('reisen.json'))['ideen']
    assert ideas[0]['title'] == 'Lofoten' and archive.read(ideas[0]['image'])[:2] == b'\xff\xd8'
