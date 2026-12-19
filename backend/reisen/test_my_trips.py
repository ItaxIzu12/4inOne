"""Meine Reisen (04.12.2026, docs/travel/TRAVEL_MY_TRIPS.md): weitere Orte, Duplizieren, Archiv, Titelbild."""

import io
from datetime import date, timedelta
from decimal import Decimal
from unittest import mock

import pytest
from django.contrib.auth import get_user_model
from django.core.files.uploadedfile import SimpleUploadedFile
from django.utils import timezone
from PIL import Image
from rest_framework.test import APIClient

from reisen import documents
from reisen.models import (
    PackingItem, Trip, TripBooking, TripBudgetCategory, TripEvent, TripExpense, TripParticipant, TripTask,
)

BASE = '/api/v1/reisen/'
pytestmark = pytest.mark.django_db


@pytest.fixture(autouse=True)
def private_media(tmp_path, settings):
    settings.PRIVATE_MEDIA_ROOT = tmp_path / 'private'


def user(name):
    return get_user_model().objects.create_user(username=name, email=f'{name}@example.com', password='test-secret-234')


def api(u):
    client = APIClient(raise_request_exception=False)
    client.force_authenticate(u)
    return client


def _photo():
    buffer = io.BytesIO()
    Image.new('RGB', (40, 30), 'teal').save(buffer, 'JPEG')
    return buffer.getvalue()


@pytest.fixture
def world():
    sophie, max_, lena, eve = (user(n) for n in ('sophie', 'max', 'lena', 'eve'))
    start = date.today() + timedelta(days=30)
    trip = Trip.objects.create(owner=sophie, title='Lissabon', destination='Lissabon', start_date=start,
                               end_date=start + timedelta(days=4), budget_amount=Decimal('900.00'), notes='Fado')
    TripParticipant.objects.create(trip=trip, user=sophie, role=TripParticipant.Role.OWNER)
    TripParticipant.objects.create(trip=trip, user=max_, role=TripParticipant.Role.EDITOR)
    TripParticipant.objects.create(trip=trip, user=lena, role=TripParticipant.Role.OWNER)
    return {'sophie': sophie, 'max': max_, 'lena': lena, 'eve': eve, 'trip': trip, 'start': start}


def test_places_are_trimmed_deduplicated_and_limited(world):
    client = api(world['sophie'])
    url = f"{BASE}trips/{world['trip'].pk}/"
    response = client.patch(url, {'places': ['  Porto ', 'porto', '', 'Sintra']}, format='json')
    assert response.status_code == 200 and response.json()['places'] == ['Porto', 'Sintra']
    too_many = client.patch(url, {'places': [f'Ort {i}' for i in range(13)]}, format='json')
    assert too_many.status_code == 400 and 'places' in too_many.json()
    too_long = client.patch(url, {'places': ['x' * 161]}, format='json')
    assert too_long.status_code == 400
    trip = client.get(url).json()
    assert trip['archived'] is False and trip['has_cover'] is False


def test_create_edit_delete_trip_without_flight_or_cover(world):
    client = api(world['eve'])
    start = date.today() + timedelta(days=10)
    created = client.post(f'{BASE}trips/', {'title': 'Harz', 'destination': 'Harz', 'start_date': start.isoformat(),
                                            'end_date': (start + timedelta(days=2)).isoformat()}, format='json')
    assert created.status_code == 201, created.content
    body = created.json()
    assert body['transport_type'] == '' and body['places'] == [] and body['has_cover'] is False and body['lifecycle'] == 'planned'
    edited = client.patch(f"{BASE}trips/{body['id']}/", {'title': 'Harz Wandern', 'places': ['Wernigerode']}, format='json')
    assert edited.json()['title'] == 'Harz Wandern'
    assert client.delete(f"{BASE}trips/{body['id']}/").status_code == 204
    assert client.get(f"{BASE}trips/{body['id']}/").status_code == 404


def test_duplicate_copies_planning_but_never_private_or_financial_data(world):
    trip, sophie, max_ = world['trip'], world['sophie'], world['max']
    trip.places = ['Sintra']
    trip.save()
    PackingItem.objects.create(trip=trip, title='Pass', is_packed=True, packed_at=timezone.now())
    TripTask.objects.create(trip=trip, title='Fado-Tickets', due_date=world['start'] - timedelta(days=3),
                            status=TripTask.Status.DONE, assignee=max_)
    TripEvent.objects.create(trip=trip, title='Tram 28', starts_at=timezone.now() + timedelta(days=31))
    TripBudgetCategory.objects.create(trip=trip, category='ESSEN', planned_amount=Decimal('200'))
    TripBooking.objects.create(trip=trip, kind='STAY', title='Hotel', start_date=trip.start_date, starts_at=timezone.now(),
                               created_by=sophie)
    TripExpense.objects.create(trip=trip, title='Essen', amount='40.00', currency='EUR', date=trip.start_date,
                               category='ESSEN', paid_by=sophie)

    new_start = world['start'] + timedelta(days=365)
    response = api(sophie).post(f'{BASE}trips/{trip.pk}/duplicate/', {'start_date': new_start.isoformat()}, format='json')
    assert response.status_code == 201, response.content
    body = response.json()
    copy = Trip.objects.get(pk=body['id'])
    assert body['title'] == 'Lissabon (Kopie)' and copy.owner == sophie and copy.status == Trip.Status.PLANNED
    assert copy.start_date == new_start and copy.end_date == new_start + timedelta(days=4)
    assert copy.places == ['Sintra'] and copy.notes == 'Fado' and copy.budget_amount == Decimal('900.00')
    item = copy.packingitems.get()
    assert item.title == 'Pass' and item.is_packed is False and item.packed_at is None
    task = copy.triptasks.get()
    assert task.status == TripTask.Status.OPEN and task.assignee is None and task.due_date == new_start - timedelta(days=3)
    assert copy.tripevents.get().starts_at.date() == (timezone.now() + timedelta(days=31 + 365)).date()
    assert copy.tripbudgetcategorys.get().planned_amount == Decimal('200')
    # Nie kopiert
    assert not copy.tripbookings.exists() and not copy.tripexpenses.exists() and not copy.tripsettlements.exists()
    assert not copy.cover and copy.archived_at is None
    assert list(copy.participants.values_list('user__username', 'role')) == [('sophie', 'OWNER')]
    # Das Original bleibt unverändert
    assert trip.packingitems.get().is_packed is True and trip.tripbookings.count() == 1


def test_duplicate_options_title_and_validation(world):
    client = api(world['sophie'])
    trip = world['trip']
    PackingItem.objects.create(trip=trip, title='Pass')
    TripBudgetCategory.objects.create(trip=trip, category='ESSEN', planned_amount=Decimal('200'))
    url = f'{BASE}trips/{trip.pk}/duplicate/'
    start = world['start'].isoformat()
    lean = client.post(url, {'start_date': start, 'title': ' Lissabon  2028 ', 'packing': False, 'budget': False}, format='json')
    copy = Trip.objects.get(pk=lean.json()['id'])
    assert copy.title == 'Lissabon 2028' and not copy.packingitems.exists() and copy.budget_amount is None
    assert not copy.tripbudgetcategorys.exists()
    assert client.post(url, {}, format='json').status_code == 400
    assert client.post(url, {'start_date': '2027-02-30'}, format='json').status_code == 400
    past = (date.today() - timedelta(days=2)).isoformat()
    assert client.post(url, {'start_date': past}, format='json').json()['start_date']
    assert client.post(url, {'start_date': start, 'title': 'x' * 121}, format='json').status_code == 400
    assert client.post(url, {'start_date': start, 'packing': 'vielleicht'}, format='json').status_code == 400


def test_duplicate_and_archive_need_edit_rights(world):
    trip = world['trip']
    url = f'{BASE}trips/{trip.pk}/'
    body = {'start_date': world['start'].isoformat()}
    # Mitreisende mit Bearbeitungsrecht für Inhalte (EDITOR) darf die Reise selbst nicht duplizieren
    assert api(world['max']).post(f'{url}duplicate/', body, format='json').status_code == 403
    assert api(world['max']).post(f'{url}archive/').status_code == 403
    # Fremde sehen die Reise nicht einmal
    assert api(world['eve']).post(f'{url}duplicate/', body, format='json').status_code == 404
    assert api(world['eve']).get(f'{url}cover/').status_code == 404
    # Teilnehmerin mit Rolle OWNER darf – die Kopie gehört dann ihr
    response = api(world['lena']).post(f'{url}duplicate/', body, format='json')
    assert response.status_code == 201 and Trip.objects.get(pk=response.json()['id']).owner == world['lena']


def test_archive_only_finished_trips_and_filter(world):
    client = api(world['sophie'])
    trip = world['trip']
    url = f'{BASE}trips/{trip.pk}/'
    assert client.post(f'{url}archive/').status_code == 400  # noch geplant
    Trip.objects.filter(pk=trip.pk).update(status=Trip.Status.CANCELLED)
    archived = client.post(f'{url}archive/')
    assert archived.status_code == 200 and archived.json()['archived'] is True and archived.json()['archived_at']
    assert [t['id'] for t in client.get(f'{BASE}trips/?archived=true').json()] == [trip.pk]
    assert client.get(f'{BASE}trips/?archived=false').json() == []
    assert client.get(f'{BASE}trips/?archived=ja').status_code == 400
    # Mitreisende sehen den Archiv-Zustand, ändern ihn aber nicht
    assert api(world['max']).get(url).json()['archived'] is True
    restored = client.post(f'{url}unarchive/')
    assert restored.json()['archived'] is False and restored.json()['archived_at'] is None
    # archived_at ist nicht direkt schreibbar
    client.patch(url, {'archived_at': timezone.now().isoformat()}, format='json')
    assert Trip.objects.get(pk=trip.pk).archived_at is None


def test_cover_upload_read_quota_and_cleanup(world, settings):
    client = api(world['sophie'])
    trip = world['trip']
    url = f'{BASE}trips/{trip.pk}/cover/'
    assert client.get(url).status_code == 404
    uploaded = client.post(url, {'image': SimpleUploadedFile('lissabon.jpg', _photo())}, format='multipart')
    assert uploaded.status_code == 200, uploaded.content
    assert uploaded.json()['has_cover'] is True
    trip.refresh_from_db()
    first_name = trip.cover.name
    assert first_name.startswith(f'reisen/{world["sophie"].pk}/titelbilder/') and trip.cover_type == 'image/webp'
    assert documents.used_bytes(world['sophie']) == trip.cover_size > 0
    # Mitreisende sehen das Bild, dürfen es aber weder ersetzen noch entfernen
    read = api(world['max']).get(url)
    assert read.status_code == 200 and read['Content-Type'] == 'image/webp' and read['X-Content-Type-Options'] == 'nosniff'
    assert api(world['max']).post(url, {'image': SimpleUploadedFile('x.jpg', _photo())}, format='multipart').status_code == 403
    assert api(world['max']).delete(url).status_code == 403
    # Nur Fotos; voller Speicher lehnt ab
    pdf = client.post(url, {'image': SimpleUploadedFile('x.pdf', b'%PDF-1.7\n' + b'x' * 50)}, format='multipart')
    assert pdf.status_code == 400 and 'image' in pdf.json()
    assert client.post(url, {}, format='multipart').status_code == 400
    with mock.patch.object(documents, 'QUOTA', 10):
        assert client.post(url, {'image': SimpleUploadedFile('y.jpg', _photo())}, format='multipart').status_code == 400
    # Ersetzen räumt die alte Datei weg
    storage = trip.cover.storage
    with mock.patch('django.db.transaction.on_commit', side_effect=lambda fn: fn()):
        client.post(url, {'image': SimpleUploadedFile('z.jpg', _photo())}, format='multipart')
        trip.refresh_from_db()
        assert trip.cover.name != first_name and not storage.exists(first_name)
        second = trip.cover.name
        removed = client.delete(url)
        assert removed.json()['has_cover'] is False and not storage.exists(second)
    assert documents.used_bytes(world['sophie']) == 0


def test_cover_is_shrunk_to_webp_without_metadata(world):
    """O16 (18.12.2026): große Titelbilder werden auf 1600 px an der langen Seite verkleinert und als WebP ohne
    Kameradaten gespeichert; kleine bleiben in ihrer Größe, Transparenz bleibt erhalten."""
    client = api(world['sophie'])
    trip = world['trip']
    url = f'{BASE}trips/{trip.pk}/cover/'
    exif = Image.Exif()
    exif[0x010F] = 'Kamera'  # Hersteller
    big = io.BytesIO()
    Image.new('RGB', (4000, 3000), 'teal').save(big, 'JPEG', quality=95, exif=exif)
    assert client.post(url, {'image': SimpleUploadedFile('gross.jpg', big.getvalue())}, format='multipart').status_code == 200
    trip.refresh_from_db()
    with trip.cover.open('rb') as handle, Image.open(handle) as stored:
        assert stored.format == 'WEBP' and stored.size == (1600, 1200)
        assert not stored.getexif() and 'exif' not in stored.info
    assert trip.cover_type == 'image/webp' and trip.cover_size < len(big.getvalue())

    clear = io.BytesIO()
    Image.new('RGBA', (300, 200), (0, 0, 0, 0)).save(clear, 'PNG')
    assert client.post(url, {'image': SimpleUploadedFile('klar.png', clear.getvalue())}, format='multipart').status_code == 200
    trip.refresh_from_db()
    with trip.cover.open('rb') as handle, Image.open(handle) as stored:
        assert stored.size == (300, 200) and stored.mode == 'RGBA'


def test_deleting_a_trip_removes_its_cover(world, django_capture_on_commit_callbacks):
    client = api(world['sophie'])
    trip = world['trip']
    client.post(f'{BASE}trips/{trip.pk}/cover/', {'image': SimpleUploadedFile('l.jpg', _photo())}, format='multipart')
    trip.refresh_from_db()
    storage, name = trip.cover.storage, trip.cover.name
    with django_capture_on_commit_callbacks(execute=True):
        assert client.delete(f'{BASE}trips/{trip.pk}/').status_code == 204
    assert not storage.exists(name)


# ── Reise-Detail: „Meine Notiz“ (05.12.2026, docs/travel/TRAVEL_TRIP_DETAIL.md) ──────────────────────────────────

def test_private_note_is_per_person_and_never_visible_to_others(world):
    from reisen.models import TripPrivateNote

    url = f"{BASE}trips/{world['trip'].pk}/my-note/"
    assert api(world['sophie']).get(url).json() == {'text': '', 'updated_at': None}
    saved = api(world['sophie']).put(url, {'text': '  Geschenk für Max besorgen  '}, format='json')
    assert saved.status_code == 200 and saved.json()['text'] == 'Geschenk für Max besorgen' and saved.json()['updated_at']
    # Max (EDITOR) und Lena (OWNER-Rolle) sehen Sophies Notiz nicht, haben ihre eigene
    assert api(world['max']).get(url).json()['text'] == ''
    assert api(world['lena']).get(url).json()['text'] == ''
    assert api(world['max']).put(url, {'text': 'Sonnencreme'}, format='json').json()['text'] == 'Sonnencreme'
    assert api(world['sophie']).get(url).json()['text'] == 'Geschenk für Max besorgen'
    # Nicht in der Reise selbst
    assert 'Geschenk' not in api(world['max']).get(f"{BASE}trips/{world['trip'].pk}/").content.decode()
    # Fremde: 404 wie beim Lesen
    assert api(world['eve']).get(url).status_code == 404
    assert api(world['eve']).put(url, {'text': 'x'}, format='json').status_code == 404
    # Leer = gelöscht; Grenzen
    assert api(world['sophie']).put(url, {'text': '   '}, format='json').json() == {'text': '', 'updated_at': None}
    assert not TripPrivateNote.objects.filter(user=world['sophie']).exists()
    assert api(world['sophie']).put(url, {'text': 'x' * 5001}, format='json').status_code == 400
    assert api(world['sophie']).put(url, {'text': 5}, format='json').status_code == 400


def test_private_note_for_viewer_and_cascade(world):
    from reisen.models import TripPrivateNote

    viewer = user('jonas')
    TripParticipant.objects.create(trip=world['trip'], user=viewer, role=TripParticipant.Role.VIEWER)
    url = f"{BASE}trips/{world['trip'].pk}/my-note/"
    assert api(viewer).put(url, {'text': 'Nur für mich'}, format='json').status_code == 200
    # Die Reise selbst darf die Ansehen-Rolle weiterhin nicht ändern
    assert api(viewer).patch(f"{BASE}trips/{world['trip'].pk}/", {'title': 'X'}, format='json').status_code == 403
    world['trip'].delete()
    assert not TripPrivateNote.objects.exists()
