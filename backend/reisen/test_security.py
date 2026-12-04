"""Sicherheit Reisen (docs/travel/TRAVEL_SECURITY_MODEL.md, TRAVEL_DOCUMENT_SECURITY.md, TRAVEL_THREAT_MODEL.md):
fremde Reisen und Bordkarten, manipulierte IDs, Dateityp, Größe, Dateinamen, unberechtigte Downloads, Löschen samt
Datei (auch mit dem Konto), Connection Engine und keine sensiblen Inhalte im Log.

Weitere Abdeckung: core/test_permission_matrix.py (jede Detail-Route, Listen-Sweep), reisen/test_access_crypto.py
(Sichtbarkeit, Schlüsselringe), reisen/test_boarding.py, reisen/test_documents.py."""

import io
import logging
import os
import zipfile
import zlib
from datetime import date, timedelta

import pytest
from django.contrib.auth import get_user_model
from django.core.files.uploadedfile import SimpleUploadedFile
from PIL import Image
from rest_framework.test import APIClient

from core import files as file_rules
from reisen import boarding
from reisen.models import BoardingPass, TravelDocument, Trip, TripExpense, TripIdea, TripParticipant

BASE = '/api/v1/reisen/'
PDF = b'%PDF-1.7\n%\xe2\xe3\xcf\xd3\n1 0 obj\n<< /Type /Catalog >>\nendobj\n' + b'x' * 200
pytestmark = pytest.mark.django_db


@pytest.fixture(autouse=True)
def private_media(tmp_path, settings):
    settings.PRIVATE_MEDIA_ROOT = tmp_path / 'private'


@pytest.fixture(autouse=True)
def no_throttle(settings):
    """Frische Caches je Test, ohne Redis (die CI hat keins): Standard-Cache im Speicher, Limits zurückgesetzt."""
    from django.core.cache import caches

    settings.CACHES = {**settings.CACHES, 'default': {'BACKEND': 'django.core.cache.backends.locmem.LocMemCache'}}
    for alias in settings.CACHES:
        caches[alias].clear()


def user(name):
    return get_user_model().objects.create_user(username=name, email=f'{name}@example.com', password='test-secret-234')


def api(u):
    client = APIClient(raise_request_exception=False)
    client.force_authenticate(u)
    return client


def trip_for(owner, title='Lissabon'):
    start = date.today() + timedelta(days=10)
    trip = Trip.objects.create(owner=owner, title=title, destination=title, start_date=start, end_date=start + timedelta(days=4))
    TripParticipant.objects.create(trip=trip, user=owner, role=TripParticipant.Role.OWNER)
    return trip


def bcbp(pnr='K7X2PQ'):
    return f"M1{'MUSTER/SOPHIE':<20}E{pnr:<7}DUSLISXY {'1234':<5}338Y014C00067100"


def png() -> bytes:
    out = io.BytesIO()
    Image.new('RGB', (20, 20), 'teal').save(out, 'PNG')
    return out.getvalue()


@pytest.fixture
def world():
    sophie, max_, eve = user('sophie'), user('max'), user('eve')
    trip = trip_for(sophie)
    TripParticipant.objects.create(trip=trip, user=max_, role=TripParticipant.Role.VIEWER)
    return {'sophie': sophie, 'max': max_, 'eve': eve, 'trip': trip}


def upload_doc(client, name='scan.pdf', data=PDF, **extra):
    body = {'category': 'OTHER', 'title': 'Scan', 'file': SimpleUploadedFile(name, data), **extra}
    return client.post(f'{BASE}documents/', body, format='multipart')


# ------------------------------------------------------------------ fremde Reisen
def test_foreign_trip_is_invisible_and_viewer_cannot_change(world):
    url = f"{BASE}trips/{world['trip'].pk}/"
    eve = api(world['eve'])
    assert eve.get(url).status_code == 404
    assert eve.patch(url, {'title': 'x'}, format='json').status_code == 404
    assert eve.delete(url).status_code == 404
    assert eve.get(f"{BASE}packing-items/?trip={world['trip'].pk}").json() == []
    viewer = api(world['max'])
    assert viewer.get(url).status_code == 200
    assert viewer.patch(url, {'title': 'x'}, format='json').status_code == 403
    assert Trip.objects.get(pk=world['trip'].pk).title == 'Lissabon'


# ------------------------------------------------------------------ fremde Bordkarten
def test_boarding_passes_belong_to_one_person_only(world):
    sophie = api(world['sophie'])
    created = sophie.post(f'{BASE}boarding-passes/', {'trip': world['trip'].pk, 'format': 'PDF417', 'message': bcbp()}, format='json')
    assert created.status_code == 201
    pass_id = created.json()['id']
    # Mitreisender sieht die Reise, aber nie Sophies Code; Fremde nicht einmal die Reise
    assert api(world['max']).get(f"{BASE}boarding-passes/?trip={world['trip'].pk}").json() == []
    assert api(world['eve']).get(f"{BASE}boarding-passes/?trip={world['trip'].pk}").status_code == 404
    for who in ('max', 'eve'):
        assert api(world[who]).delete(f'{BASE}boarding-passes/{pass_id}/').status_code == 404
    assert BoardingPass.objects.filter(pk=pass_id).exists()
    # verschlüsselt gespeichert: weder Code noch Buchungsnummer im Klartext in der Datenbank
    stored = BoardingPass.objects.get(pk=pass_id)
    assert b'K7X2PQ' not in bytes(stored.barcode_ciphertext, 'utf-8') if isinstance(stored.barcode_ciphertext, str) else b'K7X2PQ' not in bytes(stored.barcode_ciphertext)


# ------------------------------------------------------------------ manipulierte IDs
@pytest.mark.parametrize('raw', ['abc', '-1', '0', '1.5', '9' * 25, '1%20OR%201=1', '..%2F..%2Fetc'])
@pytest.mark.parametrize('route', ['trips/{}/', 'bookings/{}/', 'documents/{}/file/', 'ideas/{}/image/', 'boarding-passes/{}/'])
def test_manipulated_ids_never_cause_500(world, route, raw):
    client = api(world['sophie'])
    # Bordkarten haben kein Einzel-GET – dort löschen versuchen
    response = (client.delete if route.startswith('boarding') else client.get)(BASE + route.format(raw))
    assert response.status_code == 404


@pytest.mark.parametrize('raw', ['9' * 25, 'abc', '-3'])
def test_manipulated_ids_in_connection_bridges(world, raw):
    client = api(world['sophie'])
    assert client.get(f'/api/v1/connections/reisen/{raw}/erinnerungen/').status_code == 404
    assert client.post(f'/api/v1/connections/reisen/ausgaben/{raw}/finanzen/', {}, format='json').status_code == 404


@pytest.mark.parametrize('param', ['abc', '-1', '9' * 25, '1;DROP', '1e3'])
def test_manipulated_trip_query_parameter_gives_an_empty_list(world, param):
    response = api(world['sophie']).get(f'{BASE}bookings/?trip={param}')
    assert response.status_code == 200 and response.json() == []


# ------------------------------------------------------------------ Dateityp und Größe
@pytest.mark.parametrize('name,data', [
    ('rechnung.pdf', b'MZ\x90\x00' + b'\x00' * 100),                         # Programm mit PDF-Endung
    ('bild.png', b'%PDF-1.4\n' + b'x' * 50),                                  # Endung passt nicht zum Inhalt
    ('seite.txt', b'<html><script>alert(1)</script></html>'),                 # Markup
    ('logo.svg', b'<svg xmlns="http://www.w3.org/2000/svg"><script/></svg>'),
    ('notiz.txt', b'nur Text'),                                               # Text ist erlaubt, aber nicht für Reisedokumente
    ('leer.pdf', b''),
])
def test_disallowed_file_types_are_rejected_and_not_stored(world, name, data):
    response = upload_doc(api(world['sophie']), name, data)
    assert response.status_code == 400 and 'file' in response.json()
    assert not TravelDocument.objects.filter(file_name=name).exists()


def test_too_large_file_is_rejected(world):
    big = PDF + b'0' * (file_rules.MAX_FILE_SIZE + 1)
    response = upload_doc(api(world['sophie']), 'gross.pdf', big)
    assert response.status_code == 400 and '10 MB' in str(response.json()['file'])


@pytest.mark.parametrize('payload', [
    b'%PDF-1.7\n1 0 obj << /OpenAction << /S /JavaScript /JS (app.alert(1)) >> >>\nendobj',
    b'%PDF-1.7\n1 0 obj << /S /Launch /F (cmd.exe) >>\nendobj',
    b'%PDF-1.7\n1 0 obj << /Names << /EmbeddedFiles 2 0 R >> >>\nendobj',
    b'%PDF-1.7\n1 0 obj << /S /J#61vaScript >>\nendobj',                       # kodierter Name
    b'%PDF-1.7\n4 0 obj << /Type /ObjStm /N 1 /Filter /FlateDecode >> stream\n' + zlib.compress(b'<< /JS (x) >>') + b'\nendstream',
])
def test_pdf_with_active_content_is_rejected(world, payload):
    response = upload_doc(api(world['sophie']), 'boese.pdf', payload)
    assert response.status_code == 400 and 'aktive Inhalte' in str(response.json()['file'])
    assert not TravelDocument.objects.exists()


def _zip(entries: dict[str, bytes], compression=zipfile.ZIP_DEFLATED) -> bytes:
    out = io.BytesIO()
    with zipfile.ZipFile(out, 'w', compression) as archive:
        for name, data in entries.items():
            archive.writestr(name, data)
    return out.getvalue()


@pytest.mark.parametrize('entries', [
    {'word/document.xml': b'0' * (30 * 1024 * 1024)},                             # Zip-Bombe (Verhältnis)
    {'word/document.xml': b'<w/>', '../../evil.txt': b'x'},                       # Pfad aus dem Archiv
    {'word/document.xml': b'<w/>', **{f'f{i}': b'' for i in range(2001)}},        # zu viele Einträge
])
def test_manipulated_archives_are_rejected(entries):
    upload = SimpleUploadedFile('brief.docx', _zip(entries))
    with pytest.raises(file_rules.UploadRejected):
        file_rules.prepare_upload(upload)


def test_manipulated_wallet_file_is_rejected():
    data = _zip({'pass.json': b'{}', '../pass.json': b'{}'})
    with pytest.raises(boarding.BoardingPassError):
        boarding.parse_pkpass(data)


# ------------------------------------------------------------------ Dateinamen
@pytest.mark.parametrize('name', ['../../etc/passwd.pdf', '..\\..\\boot.pdf', '/abs/pfad.pdf', 'a"\r\nSet-Cookie: x=1.pdf', 'C:\\x\\y.pdf'])
def test_manipulated_filenames_never_reach_the_disk_or_headers(world, name):
    client = api(world['sophie'])
    created = upload_doc(client, name)
    if created.status_code == 400:  # Name so kaputt, dass keine Endung übrig bleibt: abgelehnt, nichts gespeichert
        assert not TravelDocument.objects.exists()
        return
    assert created.status_code == 201, created.json()
    doc = TravelDocument.objects.get(pk=created.json()['id'])
    # Speichername ist zufällig und liegt unter reisen/<Konto>/ – der Originalname ist nie Teil des Pfads
    assert doc.file.name.startswith(f"reisen/{world['sophie'].pk}/") and '..' not in doc.file.name
    assert os.path.realpath(doc.file.path).startswith(os.path.realpath(str(doc.file.storage.location)))
    assert '/' not in doc.file_name and '\\' not in doc.file_name and '\r' not in doc.file_name and '"' not in doc.file_name
    header = client.get(f'{BASE}documents/{doc.pk}/file/')['Content-Disposition']
    assert '\r' not in header and '\n' not in header and header.count('"') == 2


# ------------------------------------------------------------------ Downloads
def test_downloads_only_for_owner_or_shared_trip_documents(world):
    sophie = api(world['sophie'])
    private = upload_doc(sophie).json()['id']
    shared = upload_doc(sophie, trip=world['trip'].pk, visibility='TRIP').json()['id']
    passport = upload_doc(sophie, category='ID', trip=world['trip'].pk).json()['id']
    for doc_id in (private, shared, passport):
        assert api(world['eve']).get(f'{BASE}documents/{doc_id}/file/').status_code == 404
        assert api(world['eve']).get(f'{BASE}documents/{doc_id}/').status_code == 404
    viewer = api(world['max'])
    assert viewer.get(f'{BASE}documents/{shared}/file/').status_code == 200
    assert viewer.get(f'{BASE}documents/{private}/file/').status_code == 404
    assert viewer.get(f'{BASE}documents/{passport}/file/').status_code == 404
    # Ausweis darf nie geteilt werden – auch nicht nachträglich
    assert sophie.patch(f'{BASE}documents/{passport}/', {'visibility': 'TRIP'}, format='json').status_code == 400
    # Download ist privat und nicht im Browser-Cache
    response = sophie.get(f'{BASE}documents/{passport}/file/')
    assert response['Cache-Control'] == 'no-store' and response['X-Content-Type-Options'] == 'nosniff'
    # Ausweis verschlüsselt auf der Platte
    with open(TravelDocument.objects.get(pk=passport).file.path, 'rb') as handle:
        assert handle.read() != PDF


def test_idea_photo_only_for_owner(world):
    created = api(world['sophie']).post(f'{BASE}ideas/', {'kind': 'DESTINATION', 'title': 'Lofoten',
                                                          'image': SimpleUploadedFile('l.png', png())}, format='multipart')
    assert created.status_code == 201
    assert api(world['eve']).get(f"{BASE}ideas/{created.json()['id']}/image/").status_code == 404


# ------------------------------------------------------------------ Löschen
def test_deleting_a_document_or_idea_removes_the_file(world, django_capture_on_commit_callbacks):
    client = api(world['sophie'])
    doc = TravelDocument.objects.get(pk=upload_doc(client, category='ID').json()['id'])
    idea_id = client.post(f'{BASE}ideas/', {'kind': 'DESTINATION', 'title': 'X', 'image': SimpleUploadedFile('x.png', png())},
                          format='multipart').json()['id']
    doc_path, img_path = doc.file.path, TripIdea.objects.get(pk=idea_id).image.path
    assert api(world['max']).delete(f'{BASE}documents/{doc.pk}/').status_code == 404  # nur die Eigentümerin
    with django_capture_on_commit_callbacks(execute=True):
        assert client.delete(f'{BASE}documents/{doc.pk}/').status_code == 204
        assert client.delete(f'{BASE}ideas/{idea_id}/').status_code == 204
    assert not os.path.exists(doc_path) and not os.path.exists(img_path)


def test_account_deletion_removes_travel_files(world, django_capture_on_commit_callbacks):
    client = api(world['sophie'])
    doc = TravelDocument.objects.get(pk=upload_doc(client, category='ID').json()['id'])
    path = doc.file.path
    with django_capture_on_commit_callbacks(execute=True):
        response = client.delete('/api/v1/auth/me/', {'password': 'test-secret-234'}, format='json')
    assert response.status_code == 204
    assert not TravelDocument.objects.filter(pk=doc.pk).exists() and not os.path.exists(path)


def test_failed_database_delete_keeps_the_file(world):
    # ohne Commit (Rollback) läuft der Aufräum-Handler nicht – die Datei bleibt
    from django.db import transaction

    doc = TravelDocument.objects.get(pk=upload_doc(api(world['sophie'])).json()['id'])
    path, pk = doc.file.path, doc.pk
    with pytest.raises(RuntimeError), transaction.atomic():
        doc.delete()
        raise RuntimeError('Abbruch')
    assert os.path.exists(path) and TravelDocument.objects.filter(pk=pk).exists()


# ------------------------------------------------------------------ Connection Engine
def test_connection_engine_rejects_foreign_trip_and_expense(world):
    eve = api(world['eve'])
    expense = TripExpense.objects.create(trip=world['trip'], title='Hotel', amount='80.00', currency='EUR',
                                         date=world['trip'].start_date, category='UNTERKUNFT', paid_by=world['sophie'])
    assert eve.get(f"/api/v1/connections/reisen/{world['trip'].pk}/erinnerungen/").status_code == 404
    assert eve.get(f"/api/v1/connections/reisen/{world['trip'].pk}/finanzen/").status_code == 404
    assert eve.post(f'/api/v1/connections/reisen/ausgaben/{expense.pk}/finanzen/', {'amount': '80.00'}, format='json').status_code == 404
    linked = eve.post('/api/v1/connections/', {'source_type': 'TRIP', 'source_id': world['trip'].pk,
                                               'target_type': 'TRIP', 'target_id': trip_for(world['eve'], 'Eigene').pk}, format='json')
    assert linked.status_code in (400, 403, 404)
    # Mitreisende ohne Schreibrecht verknüpfen nichts an Sophies Reise
    viewer = api(world['max']).post('/api/v1/connections/', {'source_type': 'TRIP', 'source_id': world['trip'].pk,
                                                             'target_type': 'TRIP', 'target_id': trip_for(world['max'], 'Max').pk}, format='json')
    assert viewer.status_code in (400, 403, 404)


# ------------------------------------------------------------------ Logs
def test_sensitive_values_never_reach_the_log(world, caplog):
    caplog.set_level(logging.DEBUG)
    client = api(world['sophie'])
    client.post(f'{BASE}boarding-passes/', {'trip': world['trip'].pk, 'format': 'PDF417', 'message': bcbp('ZZ9QQ8')}, format='json')
    client.post(f'{BASE}bookings/', {'trip': world['trip'].pk, 'kind': 'STAY', 'title': 'Hotel', 'start_date': str(world['trip'].start_date),
                                     'booking_reference': 'GEHEIM42'}, format='json')
    upload_doc(client, 'pass-mueller.pdf', category='ID')
    upload_doc(client, 'boese.pdf', b'%PDF-1.7 << /JS (x) >>')
    text = caplog.text
    for secret in ('ZZ9QQ8', 'MUSTER/SOPHIE', 'GEHEIM42', 'pass-mueller'):
        assert secret not in text
