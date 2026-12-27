"""Dokumente & Checklisten (05.12.2026, docs/travel/TRAVEL_DOCUMENT_MANAGEMENT.md, TRAVEL_CHECKLIST_SYSTEM.md,
TRAVEL_CHECKLIST_TEMPLATES.md): neue Kategorien, Erinnerung vorbereitet, Datei sicher entfernen, Vorschau-Header,
Vorlagen mit Fälligkeit und Menge, Kopien, Unabhängigkeit von Reisen."""

import os
from datetime import timedelta

import pytest
from django.core.files.uploadedfile import SimpleUploadedFile

from reisen.models import ChecklistTemplate, PackingItem, TravelDocument, TripBooking, TripParticipant, TripTask
from reisen.test_documents import BASE, PDF, api, people, private_media, trip_for  # noqa: F401  (Fixtures)

pytestmark = pytest.mark.django_db


# ------------------------------------------------------------------ Dokumente
@pytest.mark.parametrize('category', ['FLIGHT', 'HOTEL', 'INSURANCE', 'TRANSPORT', 'RESERVATION', 'OTHER'])
def test_all_travel_document_categories_with_trip_and_booking(people, category):
    client = api(people['sophie'])
    trip = trip_for(people['sophie'])
    booking = TripBooking.objects.create(trip=trip, kind='TRAIN', title='ICE', start_date=trip.start_date,
                                         starts_at=f'{trip.start_date}T09:00:00Z', created_by=people['sophie'])
    r = client.post(f'{BASE}documents/', {'category': category, 'title': 'Unterlage', 'trip': trip.pk, 'booking': booking.pk,
                                          'note': 'Gleis 7', 'file': SimpleUploadedFile('u.pdf', PDF)}, format='multipart')
    assert r.status_code == 201, r.json()
    assert (r.json()['category'], r.json()['booking'], r.json()['note'], r.json()['has_file']) == (category, booking.pk, 'Gleis 7', True)


def test_custom_category_and_unknown_category(people):
    client = api(people['sophie'])
    r = client.post(f'{BASE}documents/', {'category': 'OTHER', 'custom_category': 'Skipass', 'title': 'Saisonkarte'}, format='json')
    assert r.status_code == 201 and r.json()['custom_category'] == 'Skipass'
    assert client.post(f'{BASE}documents/', {'category': 'PASSPORT_SCAN', 'title': 'x'}, format='json').status_code == 400


def test_reminder_is_prepared_only_with_an_expiry_date(people):
    client = api(people['sophie'])
    trip = trip_for(people['sophie'])
    assert client.post(f'{BASE}documents/', {'category': 'ID', 'title': 'Reisepass', 'remind_days_before': 30}, format='json').status_code == 400
    r = client.post(f'{BASE}documents/', {'category': 'ID', 'title': 'Reisepass', 'valid_until': str(trip.end_date + timedelta(days=400)),
                                          'remind_days_before': 90}, format='json')
    assert r.status_code == 201 and r.json()['remind_days_before'] == 90
    doc_id = r.json()['id']
    for bad in (0, 366, -1):
        assert client.patch(f'{BASE}documents/{doc_id}/', {'remind_days_before': bad}, format='json').status_code == 400
    # Ablaufdatum entfernt → Erinnerung entfällt mit
    r = client.patch(f'{BASE}documents/{doc_id}/', {'valid_until': None}, format='json')
    assert r.status_code == 200 and r.json()['remind_days_before'] is None


def test_remove_file_keeps_the_details_and_deletes_the_file(people, django_capture_on_commit_callbacks):
    client = api(people['sophie'])
    doc_id = client.post(f'{BASE}documents/', {'category': 'ID', 'title': 'Ausweis', 'valid_until': '2030-01-01',
                                               'file': SimpleUploadedFile('a.pdf', PDF)}, format='multipart').json()['id']
    path = TravelDocument.objects.get(pk=doc_id).file.path
    assert os.path.exists(path)
    # Fremde und Mitreisende können die Datei nicht entfernen
    assert api(people['eve']).patch(f'{BASE}documents/{doc_id}/', {'remove_file': True}, format='json').status_code == 404
    with django_capture_on_commit_callbacks(execute=True):
        r = client.patch(f'{BASE}documents/{doc_id}/', {'remove_file': True}, format='json')
    assert r.status_code == 200 and not r.json()['has_file'] and r.json()['valid_until'] == '2030-01-01'
    assert not os.path.exists(path) and client.get(f'{BASE}documents/{doc_id}/file/').status_code == 404
    doc = TravelDocument.objects.get(pk=doc_id)
    assert (doc.file_name, doc.size, doc.encrypted) == ('', 0, False)


def test_preview_and_download_headers(people):
    client = api(people['sophie'])
    doc_id = client.post(f'{BASE}documents/', {'category': 'HOTEL', 'title': 'Hotel', 'file': SimpleUploadedFile('h.pdf', PDF)},
                         format='multipart').json()['id']
    preview = client.get(f'{BASE}documents/{doc_id}/file/')
    assert preview['Content-Disposition'].startswith('inline') and 'sandbox' in preview['Content-Security-Policy']
    assert preview['X-Content-Type-Options'] == 'nosniff' and preview['Referrer-Policy'] == 'no-referrer'
    assert 'no-store' in preview['Cache-Control']
    download = client.get(f'{BASE}documents/{doc_id}/file/', {'download': '1'})
    assert download['Content-Disposition'].startswith('attachment') and download.content == PDF


def test_permissions_on_documents(people):
    sophie, max_, eve = people['sophie'], people['max'], people['eve']
    trip = trip_for(sophie)
    TripParticipant.objects.create(trip=trip, user=max_, role=TripParticipant.Role.EDITOR)
    private = api(sophie).post(f'{BASE}documents/', {'category': 'INSURANCE', 'title': 'Police', 'trip': trip.pk,
                                                     'file': SimpleUploadedFile('p.pdf', PDF)}, format='multipart').json()['id']
    shared = api(sophie).post(f'{BASE}documents/', {'category': 'TRANSPORT', 'title': 'Fähre', 'trip': trip.pk, 'visibility': 'TRIP',
                                                    'file': SimpleUploadedFile('f.pdf', PDF)}, format='multipart').json()['id']
    # Mitreisender: sieht nur das geteilte, liest es, ändert und löscht nicht
    seen = {d['id'] for d in api(max_).get(f'{BASE}documents/', {'trip': trip.pk}).json()}
    assert seen == {shared}
    assert api(max_).get(f'{BASE}documents/{shared}/file/').status_code == 200
    assert api(max_).get(f'{BASE}documents/{private}/file/').status_code == 404
    assert api(max_).patch(f'{BASE}documents/{shared}/', {'title': 'x'}, format='json').status_code == 403
    assert api(max_).delete(f'{BASE}documents/{shared}/').status_code == 403
    # Fremde: nichts
    assert api(eve).get(f'{BASE}documents/{shared}/').status_code == 404
    assert api(eve).get(f'{BASE}documents/{shared}/file/').status_code == 404
    # Eigenes Dokument einer fremden Reise zuordnen: abgelehnt
    other = trip_for(eve)
    assert api(sophie).patch(f'{BASE}documents/{private}/', {'trip': other.pk}, format='json').status_code == 400


def test_booking_of_another_trip_is_refused(people):
    sophie = people['sophie']
    a, b = trip_for(sophie), trip_for(sophie)
    booking = TripBooking.objects.create(trip=b, kind='STAY', title='Hotel', start_date=b.start_date,
                                         starts_at=f'{b.start_date}T15:00:00Z', created_by=sophie)
    r = api(sophie).post(f'{BASE}documents/', {'category': 'HOTEL', 'title': 'Hotel', 'trip': a.pk, 'booking': booking.pk}, format='json')
    assert r.status_code == 400 and 'booking' in r.json()


# ------------------------------------------------------------------ Vorlagen
def test_task_template_remembers_due_dates_relative_to_the_trip(people):
    sophie = people['sophie']
    trip = trip_for(sophie)
    TripTask.objects.create(trip=trip, title='Visum beantragen', due_date=trip.start_date - timedelta(days=30))
    TripTask.objects.create(trip=trip, title='Koffer packen')
    TripTask.objects.create(trip=trip, title='Postkarten', due_date=trip.start_date + timedelta(days=2))
    r = api(sophie).post(f'{BASE}checklist-templates/', {'kind': 'TASKS', 'title': 'Fernreise', 'from_trip': trip.pk}, format='json')
    assert r.status_code == 201
    assert r.json()['items'] == [{'title': 'Visum beantragen', 'days_before': 30}, {'title': 'Koffer packen'}, {'title': 'Postkarten'}]


def test_template_items_keep_only_fields_of_their_kind(people):
    client = api(people['sophie'])
    packing = client.post(f'{BASE}checklist-templates/', {'kind': 'PACKING', 'title': 'Strand', 'items': [
        {'title': 'Sonnencreme', 'category': 'GESUNDHEIT', 'quantity': 2, 'days_before': 3},
        {'title': 'Badehose', 'category': 'UNBEKANNT', 'quantity': True},
    ]}, format='json').json()
    assert packing['items'] == [{'title': 'Sonnencreme', 'category': 'GESUNDHEIT', 'quantity': 2}, {'title': 'Badehose'}]
    tasks = client.post(f'{BASE}checklist-templates/', {'kind': 'TASKS', 'title': 'Vorbereitung', 'items': [
        {'title': 'Impfung prüfen', 'days_before': 60, 'category': 'KLEIDUNG', 'quantity': 3},
        {'title': 'Zu spät', 'days_before': 400}, {'title': 'Negativ', 'days_before': -2},
    ]}, format='json').json()
    assert tasks['items'] == [{'title': 'Impfung prüfen', 'days_before': 60}, {'title': 'Zu spät'}, {'title': 'Negativ'}]
    r = client.patch(f'{BASE}checklist-templates/{tasks["id"]}/', {'kind': 'PACKING'}, format='json')
    assert r.status_code == 400


def test_editing_a_template_never_changes_existing_trips(people):
    sophie = people['sophie']
    trip = trip_for(sophie)
    PackingItem.objects.create(trip=trip, title='Reisepass', category='DOKUMENTE')
    client = api(sophie)
    tpl = client.post(f'{BASE}checklist-templates/', {'kind': 'PACKING', 'title': 'Basis', 'from_trip': trip.pk}, format='json').json()
    # Übernahme = eigenständige Einträge (so legt die Oberfläche sie an)
    assert client.post(f'{BASE}packing-items/', {'trip': trip.pk, 'title': 'Ladekabel', 'category': 'TECHNIK'}, format='json').status_code == 201
    client.patch(f'{BASE}checklist-templates/{tpl["id"]}/', {'items': [{'title': 'Nur noch das'}]}, format='json')
    client.delete(f'{BASE}checklist-templates/{tpl["id"]}/')
    assert sorted(PackingItem.objects.filter(trip=trip).values_list('title', flat=True)) == ['Ladekabel', 'Reisepass']


def test_duplicate_template_is_independent_and_private(people):
    client = api(people['sophie'])
    tpl = client.post(f'{BASE}checklist-templates/', {'kind': 'PACKING', 'title': 'Winter', 'items': [{'title': 'Mütze', 'category': 'KLEIDUNG'}]},
                      format='json').json()
    r = client.post(f'{BASE}checklist-templates/{tpl["id"]}/duplicate/')
    assert r.status_code == 201 and r.json()['title'] == 'Winter (Kopie)' and r.json()['items'] == tpl['items']
    client.patch(f'{BASE}checklist-templates/{r.json()["id"]}/', {'items': [{'title': 'Schal'}]}, format='json')
    assert ChecklistTemplate.objects.get(pk=tpl['id']).items == [{'title': 'Mütze', 'category': 'KLEIDUNG'}]
    # Fremde: weder sehen noch kopieren
    assert api(people['eve']).post(f'{BASE}checklist-templates/{tpl["id"]}/duplicate/').status_code == 404
    assert api(people['eve']).get(f'{BASE}checklist-templates/').json() in ([], {'results': [], 'count': 0, 'next': None, 'previous': None})


def test_template_limit_also_applies_to_copies(people, monkeypatch):
    from reisen import document_views

    monkeypatch.setattr(document_views, 'MAX_TEMPLATES', 1)
    client = api(people['sophie'])
    tpl = client.post(f'{BASE}checklist-templates/', {'kind': 'TASKS', 'title': 'A', 'items': [{'title': 'x'}]}, format='json').json()
    assert client.post(f'{BASE}checklist-templates/{tpl["id"]}/duplicate/').status_code == 400


def test_packing_category_label_is_reiseapotheke():
    assert PackingItem.Category('GESUNDHEIT').label == 'Reiseapotheke'
