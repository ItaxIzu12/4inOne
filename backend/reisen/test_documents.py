"""Reisen V2 Stufe 4 (01.12.2026): Reisedokumente und eigene Vorlagen (D32)."""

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
from reisen.models import ChecklistTemplate, PackingItem, TravelDocument, Trip, TripParticipant, TripTask

BASE = '/api/v1/reisen/'
PDF = b'%PDF-1.7\n%\xe2\xe3\xcf\xd3\n1 0 obj\n' + b'x' * 200
pytestmark = pytest.mark.django_db


@pytest.fixture(autouse=True)
def private_media(tmp_path, settings):
    settings.PRIVATE_MEDIA_ROOT = tmp_path / 'private'


def user(name):
    return get_user_model().objects.create_user(username=name, email=f'{name}@example.com', password='test-secret-234')


@pytest.fixture
def people():
    return {name: user(name) for name in ('sophie', 'max', 'eve')}


def api(u):
    client = APIClient(raise_request_exception=False)
    client.force_authenticate(u)
    return client


def trip_for(owner, **kwargs):
    start = date.today() + timedelta(days=20)
    trip = Trip.objects.create(owner=owner, title='Japan', destination='Tokio', start_date=start, end_date=start + timedelta(days=9), **kwargs)
    TripParticipant.objects.create(trip=trip, user=owner, role=TripParticipant.Role.OWNER)
    return trip


def _png():
    buffer = io.BytesIO()
    Image.new('RGB', (20, 20), 'white').save(buffer, 'PNG')
    return buffer.getvalue()


# ------------------------------------------------------------------ Dokumente
def test_document_without_file_is_enough_for_a_passport_reminder(people):
    response = api(people['sophie']).post(f'{BASE}documents/', {'category': 'ID', 'title': 'Reisepass', 'issuing_country': 'Deutschland',
                                                                 'valid_until': str(date.today() + timedelta(days=200))}, format='json')
    assert response.status_code == 201, response.json()
    assert response.json()['has_file'] is False and response.json()['visibility'] == 'PRIVATE'


def test_id_scan_is_encrypted_at_rest_and_readable_only_by_its_owner(people):
    trip = trip_for(people['sophie'])
    TripParticipant.objects.create(trip=trip, user=people['max'], role='EDITOR')
    created = api(people['sophie']).post(f'{BASE}documents/', {'category': 'ID', 'title': 'Reisepass', 'trip': trip.pk,
                                                                'file': SimpleUploadedFile('pass.pdf', PDF)}, format='multipart').json()
    doc = TravelDocument.objects.get(pk=created['id'])
    with doc.file.open('rb') as handle:
        stored = handle.read()
    assert doc.encrypted and b'%PDF' not in stored
    response = api(people['sophie']).get(f"{BASE}documents/{doc.pk}/file/")
    assert response.status_code == 200 and response.content == PDF
    assert response['Cache-Control'] == 'no-store' and response['X-Content-Type-Options'] == 'nosniff'
    assert api(people['max']).get(f"{BASE}documents/{doc.pk}/file/").status_code == 404
    assert api(people['eve']).get(f"{BASE}documents/{doc.pk}/").status_code == 404


def test_other_documents_are_plain_and_id_documents_never_shared(people):
    trip = trip_for(people['sophie'])
    client = api(people['sophie'])
    hotel = client.post(f'{BASE}documents/', {'category': 'HOTEL', 'title': 'Hotelbestätigung', 'trip': trip.pk,
                                               'file': SimpleUploadedFile('hotel.png', _png())}, format='multipart').json()
    assert TravelDocument.objects.get(pk=hotel['id']).encrypted is False
    shared_id = client.post(f'{BASE}documents/', {'category': 'ID', 'title': 'Pass', 'trip': trip.pk, 'visibility': 'TRIP'}, format='json')
    assert shared_id.status_code == 400 and 'visibility' in shared_id.json()
    no_trip = client.post(f'{BASE}documents/', {'category': 'INSURANCE', 'title': 'Police', 'visibility': 'TRIP'}, format='json')
    assert no_trip.status_code == 400


def test_shared_document_is_readable_by_fellow_travellers_but_not_changeable(people):
    trip = trip_for(people['sophie'])
    TripParticipant.objects.create(trip=trip, user=people['max'], role='EDITOR')
    doc = api(people['sophie']).post(f'{BASE}documents/', {'category': 'HOTEL', 'title': 'Hotel', 'trip': trip.pk, 'visibility': 'TRIP',
                                                            'file': SimpleUploadedFile('h.pdf', PDF)}, format='multipart').json()
    max_ = api(people['max'])
    assert [d['id'] for d in max_.get(f'{BASE}documents/?trip={trip.pk}').json()] == [doc['id']]
    assert max_.get(f'{BASE}documents/').json() == []  # ohne ?trip= nur die eigenen
    assert max_.get(f"{BASE}documents/{doc['id']}/file/").content == PDF
    assert max_.patch(f"{BASE}documents/{doc['id']}/", {'title': 'gekapert'}, format='json').status_code == 403
    assert max_.delete(f"{BASE}documents/{doc['id']}/").status_code == 403
    TripParticipant.objects.filter(trip=trip, user=people['max']).delete()
    assert max_.get(f"{BASE}documents/{doc['id']}/file/").status_code == 404


def test_upload_rules_and_quota(people):
    client = api(people['sophie'])
    bad = client.post(f'{BASE}documents/', {'category': 'OTHER', 'title': 'X', 'file': SimpleUploadedFile('x.txt', b'hello')}, format='multipart')
    assert bad.status_code == 400 and 'file' in bad.json()
    assert TravelDocument.objects.count() == 0  # atomar: kein Dokument ohne gültige Datei
    with mock.patch.object(documents, 'QUOTA', len(PDF) + 10):
        assert client.post(f'{BASE}documents/', {'category': 'OTHER', 'title': 'A', 'file': SimpleUploadedFile('a.pdf', PDF)}, format='multipart').status_code == 201
        full = client.post(f'{BASE}documents/', {'category': 'OTHER', 'title': 'B', 'file': SimpleUploadedFile('b.pdf', PDF)}, format='multipart')
    assert full.status_code == 400 and '250 MB' in str(full.json()['file'])
    assert client.get(f'{BASE}documents/usage/').json()['used'] == len(PDF)


def test_changing_category_reencrypts_and_delete_removes_the_file(people, django_capture_on_commit_callbacks):
    client = api(people['sophie'])
    doc_id = client.post(f'{BASE}documents/', {'category': 'OTHER', 'title': 'Scan', 'file': SimpleUploadedFile('s.pdf', PDF)}, format='multipart').json()['id']
    assert client.patch(f'{BASE}documents/{doc_id}/', {'category': 'VISA'}, format='json').status_code == 200
    doc = TravelDocument.objects.get(pk=doc_id)
    assert doc.encrypted and client.get(f'{BASE}documents/{doc_id}/file/').content == PDF
    path = doc.file.path
    with django_capture_on_commit_callbacks(execute=True):  # Datei wird nach dem Commit gelöscht (file_cleanup)
        assert client.delete(f'{BASE}documents/{doc_id}/').status_code == 204
    import os
    assert not os.path.exists(path)


def test_export_contains_documents_with_decrypted_files(people):
    from datenexport.export import build_export

    client = api(people['sophie'])
    client.post(f'{BASE}documents/', {'category': 'ID', 'title': 'Reisepass', 'file': SimpleUploadedFile('pass.pdf', PDF)}, format='multipart')
    client.post(f'{BASE}checklist-templates/', {'kind': 'TASKS', 'title': 'Städtetrip', 'items': [{'title': 'Tickets'}]}, format='json')
    handle, _, _ = build_export(people['sophie'])
    handle.seek(0)
    archive = zipfile.ZipFile(handle)
    reisen = json.loads(archive.read('reisen.json'))
    assert reisen['dokumente'][0]['title'] == 'Reisepass' and reisen['vorlagen'][0]['title'] == 'Städtetrip'
    path = reisen['dokumente'][0]['file']
    assert archive.read(path) == PDF


# ------------------------------------------------------------------ Vorlagen
def test_template_from_trip_copies_current_list_and_stays_private(people):
    trip = trip_for(people['sophie'])
    PackingItem.objects.create(trip=trip, title='Reisepass', category='DOKUMENTE')
    PackingItem.objects.create(trip=trip, title='Ladekabel', category='TECHNIK', quantity=2)
    TripTask.objects.create(trip=trip, title='Online Check-in')
    client = api(people['sophie'])
    packing = client.post(f'{BASE}checklist-templates/', {'kind': 'PACKING', 'title': 'Städtetrip', 'from_trip': trip.pk}, format='json').json()
    assert [i['title'] for i in packing['items']] == ['Reisepass', 'Ladekabel']
    assert packing['items'][1] == {'title': 'Ladekabel', 'category': 'TECHNIK', 'quantity': 2}
    tasks = client.post(f'{BASE}checklist-templates/', {'kind': 'TASKS', 'title': 'Vorbereitung', 'from_trip': trip.pk}, format='json').json()
    assert tasks['items'] == [{'title': 'Online Check-in'}]
    assert [t['id'] for t in client.get(f'{BASE}checklist-templates/?kind=PACKING').json()] == [packing['id']]
    assert api(people['max']).get(f'{BASE}checklist-templates/').json() == []
    assert api(people['max']).post(f'{BASE}checklist-templates/', {'kind': 'PACKING', 'title': 'X', 'from_trip': trip.pk}, format='json').status_code == 400


def test_template_items_are_cleaned_and_limited(people):
    client = api(people['sophie'])
    empty = client.post(f'{BASE}checklist-templates/', {'kind': 'PACKING', 'title': 'Leer', 'items': [{'title': '  '}]}, format='json')
    assert empty.status_code == 400
    ok = client.post(f'{BASE}checklist-templates/', {'kind': 'PACKING', 'title': 'Strand', 'items': [
        {'title': 'Sonnencreme', 'category': 'HYGIENE', 'quantity': 1}, {'title': 'Hut', 'category': 'ERFUNDEN', 'evil': '<script>'}]}, format='json').json()
    assert ok['items'] == [{'title': 'Sonnencreme', 'category': 'HYGIENE', 'quantity': 1}, {'title': 'Hut'}]
    assert ChecklistTemplate.objects.count() == 1
