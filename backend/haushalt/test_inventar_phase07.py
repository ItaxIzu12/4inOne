"""Home Phase 07 – Inventar: Gegenstände, Garantie/Gewährleistung, Wartung, Dokumente, Rechte, Aufräumen
(docs/home/HOME_INVENTORY_MANAGEMENT.md § 8)."""

import os
import time
import uuid
from datetime import date, datetime, timedelta
from decimal import Decimal
from io import StringIO

import pytest
from django.core.files.uploadedfile import SimpleUploadedFile
from django.core.management import call_command
from django.utils import timezone

from core.files import private_storage
from core.models import HouseholdMembership, PushSubscription, UserPreference
from haushalt import inventory, recurrence, reminders, services
from haushalt.models import AssetCoverage, FolderAttachment, FolderEntry, MaintenancePlan, MaintenanceRecord

pytestmark = pytest.mark.django_db

ORDNER = '/api/v1/haushalt/ordner/'
FRISTEN = '/api/v1/haushalt/inventar/fristen/'
WARTUNG = '/api/v1/haushalt/inventar/wartungen/'
NACHWEISE = '/api/v1/haushalt/inventar/wartungsnachweise/'
UEBERSICHT = '/api/v1/haushalt/inventar/'
PDF = b'%PDF-1.7\n%\xe2\xe3\xcf\xd3\n1 0 obj\n'


@pytest.fixture(autouse=True)
def private_media(tmp_path, settings):
    settings.PRIVATE_MEDIA_ROOT = tmp_path / 'private'


@pytest.fixture
def anna_client(anna, client_for):
    return client_for(anna)


def today():
    return timezone.localdate()


def iso(days: int) -> str:
    return (today() + timedelta(days=days)).isoformat()


def item(client, name='Waschmaschine', **extra):
    response = client.post(ORDNER, {'kind': 'geraet', 'name': name, **extra}, format='json')
    assert response.status_code == 201, response.data
    return response.data


def plan(client, entry_id, **extra):
    body = {'entry_id': entry_id, 'title': 'Flusensieb reinigen', 'mode': 'erledigung', 'interval_months': 3, **extra}
    response = client.post(WARTUNG, body, format='json')
    assert response.status_code == 201, response.data
    return response.data


def done(client, plan_id, **extra):
    return client.post(f'{WARTUNG}{plan_id}/erledigt/', {'request_id': str(uuid.uuid4()), **extra}, format='json')


def image() -> bytes:
    import io

    from PIL import Image

    out = io.BytesIO()
    Image.new('RGB', (30, 20), (90, 140, 200)).save(out, 'JPEG')
    return out.getvalue()


def upload(client, entry_id, name='rechnung.pdf', content=PDF, **meta):
    return client.post(f'{ORDNER}{entry_id}/anhaenge/', {'file': SimpleUploadedFile(name, content), **meta}, format='multipart')


# --------------------------------------------------------------------------- Gegenstände


def test_item_with_purchase_data_type_condition_and_retailer(anna_client):
    created = item(anna_client, item_type='moebel', purchase_price='899.00', purchase_currency='eur', retailer=' Möbelhaus ',
                   condition='gut', purchase_date=iso(-400), provider='Hersteller', model='Sofa X', serial_number='SN-1')
    assert created['item_type'] == 'moebel'
    assert created['purchase_price'] == '899.00'
    assert created['purchase_currency'] == 'EUR'
    assert created['retailer'] == 'Möbelhaus'
    assert created['condition'] == 'gut'
    assert created['inventory'] == {'next_maintenance': None, 'maintenance_count': 0, 'coverage': None, 'coverage_count': 0,
                                    'document_count': 0}
    changed = anna_client.patch(f'{ORDNER}{created["id"]}/', {'condition': 'defekt', 'item_type': 'elektronik'}, format='json')
    assert changed.status_code == 200
    assert (changed.data['condition'], changed.data['item_type']) == ('defekt', 'elektronik')


def test_price_without_currency_defaults_to_euro(anna_client):
    assert item(anna_client, purchase_price='12.50')['purchase_currency'] == 'EUR'


@pytest.mark.parametrize('field,value', [
    ('purchase_price', '-1'),
    ('purchase_price', '100000000'),
    ('purchase_price', '1.234'),
    ('purchase_currency', 'XYZ'),
    ('item_type', 'auto'),
    ('condition', 'kaputtish'),
])
def test_invalid_purchase_data_is_rejected(anna_client, field, value):
    response = anna_client.post(ORDNER, {'kind': 'geraet', 'name': 'X', field: value}, format='json')
    assert response.status_code == 400
    assert field in response.data


def test_purchase_date_in_the_future_is_rejected(anna_client):
    response = anna_client.post(ORDNER, {'kind': 'geraet', 'name': 'X', 'purchase_date': iso(3)}, format='json')
    assert response.status_code == 400 and 'purchase_date' in response.data


def test_purchase_price_is_private_like_all_amounts(anna_client, ben, client_for):
    created = item(anna_client, purchase_price='450.00')
    seen = client_for(ben).get(f'{ORDNER}{created["id"]}/').data
    assert seen['purchase_price'] is None and seen['cost_visible'] is False
    # Ben kann den Preis auch nicht überschreiben
    client_for(ben).patch(f'{ORDNER}{created["id"]}/', {'purchase_price': '1.00'}, format='json')
    assert FolderEntry.objects.get(pk=created['id']).purchase_price == Decimal('450.00')


def test_contracts_do_not_get_inventory_fields(anna_client):
    contract = anna_client.post(ORDNER, {'kind': 'vertrag', 'name': 'Strom', 'retailer': 'x', 'purchase_price': '5'}, format='json')
    assert contract.status_code == 201
    assert 'inventory' not in contract.data and 'purchase_price' not in contract.data
    assert FolderEntry.objects.get(pk=contract.data['id']).retailer == ''


def test_archive_hides_item_from_list_and_deadlines_and_restores(anna_client, household):
    created = item(anna_client, warranty_end_date=iso(20))
    plan(anna_client, created['id'], next_due=iso(5))
    assert any(d['art'] == 'wartung' for d in services.upcoming_deadlines(household, today(), 30))
    archived = anna_client.patch(f'{ORDNER}{created["id"]}/', {'archived': True}, format='json')
    assert archived.data['is_archived'] is True and archived.data['deadlines'] == []
    assert created['id'] not in [e['id'] for e in anna_client.get(ORDNER).data]
    assert created['id'] in [e['id'] for e in anna_client.get(f'{ORDNER}?archiviert=1').data]
    assert services.upcoming_deadlines(household, today(), 30) == []
    # Archivierte Gegenstände: Wartung lässt sich nicht erledigen
    plan_id = MaintenancePlan.objects.get(entry_id=created['id'], legacy=False).pk
    assert done(anna_client, plan_id).status_code == 400
    restored = anna_client.patch(f'{ORDNER}{created["id"]}/', {'archived': False}, format='json')
    assert restored.data['is_archived'] is False and restored.data['deadlines']


# --------------------------------------------------------------------------- Garantie und Gewährleistung


def test_guarantee_statutory_and_custom_deadlines_are_kept_apart(anna_client):
    created = item(anna_client, purchase_date=iso(-30))
    for body in (
        {'kind': 'garantie', 'provider': 'Hersteller', 'start_date': iso(-30), 'end_date': iso(700), 'terms': 'Nur mit Registrierung'},
        {'kind': 'gewaehrleistung', 'provider': 'Händler', 'start_date': iso(-30), 'end_date': iso(40)},
        {'kind': 'eigene', 'title': 'Rückgabe', 'end_date': iso(-2)},
    ):
        assert anna_client.post(FRISTEN, {'entry_id': created['id'], **body}, format='json').status_code == 201
    rows = anna_client.get(f'{FRISTEN}?gegenstand={created["id"]}').data
    assert [(r['kind'], r['state']) for r in rows] == [('eigene', 'abgelaufen'), ('gewaehrleistung', 'bald'), ('garantie', 'aktiv')]
    assert rows[1]['days_left'] == 40
    entry = FolderEntry.objects.get(pk=created['id'])
    # Spiegel: nur die Herstellergarantie, keine ausgerechnete gesetzliche Frist
    assert entry.warranty_end_date == today() + timedelta(days=700)
    summary = anna_client.get(f'{ORDNER}{created["id"]}/').data['inventory']
    assert summary['coverage'] == {'kind': 'gewaehrleistung', 'end_date': iso(40), 'state': 'bald'}
    titles = [d['titel'] for d in anna_client.get(f'{ORDNER}{created["id"]}/').data['deadlines']]
    assert 'Gewährleistung endet: Waschmaschine' in titles and 'Rückgabe endet: Waschmaschine' in titles


def test_coverage_end_before_start_and_custom_without_title_are_rejected(anna_client):
    created = item(anna_client)
    bad = anna_client.post(FRISTEN, {'entry_id': created['id'], 'kind': 'garantie', 'start_date': iso(5), 'end_date': iso(1)}, format='json')
    assert bad.status_code == 400 and 'end_date' in bad.data
    untitled = anna_client.post(FRISTEN, {'entry_id': created['id'], 'kind': 'eigene', 'end_date': iso(1)}, format='json')
    assert untitled.status_code == 400 and 'title' in untitled.data


def test_no_statutory_period_is_calculated(anna_client):
    """Lumiknot rechnet keine Gewährleistung aus: ein Kaufdatum erzeugt keine Frist, eine Gewährleistung ohne Ende
    wird abgelehnt statt mit einer Standarddauer ergänzt."""
    created = item(anna_client, purchase_date=iso(-30))
    assert not AssetCoverage.objects.filter(entry_id=created['id']).exists()
    assert created['inventory']['coverage'] is None
    response = anna_client.post(FRISTEN, {'entry_id': created['id'], 'kind': 'gewaehrleistung'}, format='json')
    assert response.status_code == 400 and 'end_date' in response.data
    assert not AssetCoverage.objects.filter(entry_id=created['id']).exists()


def test_legacy_warranty_field_still_works(anna_client):
    created = item(anna_client, warranty_end_date=iso(100), purchase_date=iso(-10))
    coverage = AssetCoverage.objects.get(entry_id=created['id'])
    assert coverage.legacy and coverage.kind == 'garantie' and coverage.start_date == today() - timedelta(days=10)
    anna_client.patch(f'{ORDNER}{created["id"]}/', {'warranty_end_date': iso(200)}, format='json')
    assert AssetCoverage.objects.get(entry_id=created['id']).end_date == today() + timedelta(days=200)
    anna_client.patch(f'{ORDNER}{created["id"]}/', {'warranty_end_date': None}, format='json')
    assert not AssetCoverage.objects.filter(entry_id=created['id']).exists()


# --------------------------------------------------------------------------- Wartung


def test_completion_mode_moves_next_due_from_the_completion_day(anna_client):
    created = item(anna_client)
    p = plan(anna_client, created['id'], next_due=iso(-5))
    assert p['state'] == 'ueberfaellig'
    response = done(anna_client, p['id'], cost='49.90', performed_by='Kundendienst', note='Dichtung getauscht')
    assert response.status_code == 201, response.data
    assert response.data['plan']['next_due'] == recurrence.after_completion(today(), None, 3).isoformat()
    assert response.data['plan']['last_done'] == today().isoformat()
    record = response.data['record']
    assert (record['cost'], record['currency'], record['due_date']) == ('49.90', 'EUR', iso(-5))
    entry = FolderEntry.objects.get(pk=created['id'])
    assert entry.maintenance_due_date.isoformat() == response.data['plan']['next_due']
    assert entry.last_maintenance == today()


def test_calendar_mode_keeps_the_series_and_skips_missed_dates(anna_client):
    created = item(anna_client)
    start = today() - timedelta(days=70)
    p = plan(anna_client, created['id'], mode='kalender', interval_months=None, interval_days=30, next_due=start.isoformat())
    response = done(anna_client, p['id'])
    # Termine: start, +30, +60 (alle vorbei), +90 → nächster nach heute
    assert response.data['plan']['next_due'] == (start + timedelta(days=90)).isoformat()


def test_once_plan_has_no_next_due_after_completion(anna_client):
    created = item(anna_client)
    p = plan(anna_client, created['id'], mode='einmalig', interval_months=None, next_due=iso(3), title='Erstinspektion')
    response = done(anna_client, p['id'])
    assert response.data['plan']['next_due'] is None and response.data['plan']['state'] == 'erledigt'


@pytest.mark.parametrize('body', [
    {'mode': 'erledigung', 'interval_months': None},
    {'mode': 'erledigung', 'interval_months': 121},
    {'mode': 'kalender', 'interval_months': None, 'interval_days': 731},
    {'mode': 'erledigung', 'interval_months': 3, 'interval_days': 10},
    {'mode': 'einmalig', 'interval_months': None},  # einmalig ohne Termin
])
def test_invalid_intervals_are_rejected(anna_client, body):
    created = item(anna_client)
    response = anna_client.post(WARTUNG, {'entry_id': created['id'], 'title': 'X', **body}, format='json')
    assert response.status_code == 400


def test_first_due_date_defaults_to_one_interval_after_last_done(anna_client):
    created = item(anna_client)
    p = plan(anna_client, created['id'], last_done=iso(-30), interval_months=12)
    assert p['next_due'] == recurrence.after_completion(today() - timedelta(days=30), None, 12).isoformat()
    assert len(p['preview']) == 3


def test_same_request_id_completes_only_once(anna_client):
    created = item(anna_client)
    p = plan(anna_client, created['id'], next_due=iso(0))
    request_id = str(uuid.uuid4())
    first = anna_client.post(f'{WARTUNG}{p["id"]}/erledigt/', {'request_id': request_id}, format='json')
    again = anna_client.post(f'{WARTUNG}{p["id"]}/erledigt/', {'request_id': request_id}, format='json')
    assert (first.status_code, again.status_code) == (201, 200)
    assert again.data['replayed'] is True
    assert MaintenanceRecord.objects.count() == 1


def test_completion_date_in_the_future_and_negative_cost_are_rejected(anna_client):
    created = item(anna_client)
    p = plan(anna_client, created['id'])
    assert done(anna_client, p['id'], done_on=iso(1)).status_code == 400
    assert done(anna_client, p['id'], cost='-3').status_code == 400
    assert MaintenanceRecord.objects.count() == 0


def test_undo_restores_the_previous_plan_state(anna_client):
    created = item(anna_client)
    p = plan(anna_client, created['id'], next_due=iso(2), last_done=iso(-88))
    record = done(anna_client, p['id']).data['record']
    assert anna_client.delete(f'{NACHWEISE}{record["id"]}/').status_code == 204
    restored = MaintenancePlan.objects.get(pk=p['id'])
    assert (restored.next_due, restored.last_done) == (today() + timedelta(days=2), today() - timedelta(days=88))
    assert FolderEntry.objects.get(pk=created['id']).maintenance_due_date == today() + timedelta(days=2)


def test_history_costs_are_private_to_whoever_recorded_them(anna_client, ben, client_for):
    created = item(anna_client)
    p = plan(anna_client, created['id'])
    done(anna_client, p['id'], cost='120.00')
    rows = client_for(ben).get(f'{NACHWEISE}?gegenstand={created["id"]}').data
    assert rows[0]['cost'] is None and rows[0]['cost_visible'] is False
    assert anna_client.get(f'{NACHWEISE}?gegenstand={created["id"]}').data[0]['cost'] == '120.00'


def test_plan_with_history_can_only_be_archived(anna_client):
    created = item(anna_client)
    p = plan(anna_client, created['id'])
    done(anna_client, p['id'])
    assert anna_client.delete(f'{WARTUNG}{p["id"]}/').status_code == 409
    current = anna_client.get(f'{WARTUNG}{p["id"]}/').data
    archived = anna_client.patch(f'{WARTUNG}{p["id"]}/', {'archived': True, 'version': current['version']}, format='json')
    assert archived.status_code == 200 and archived.data['is_archived'] is True
    assert FolderEntry.objects.get(pk=created['id']).maintenance_due_date is None


def test_stale_version_is_a_conflict(anna_client):
    created = item(anna_client)
    p = plan(anna_client, created['id'])
    anna_client.patch(f'{WARTUNG}{p["id"]}/', {'title': 'Neu', 'version': p['version']}, format='json')
    stale = anna_client.patch(f'{WARTUNG}{p["id"]}/', {'title': 'Alt', 'version': p['version']}, format='json')
    assert stale.status_code == 409 and stale.data['current']['title'] == 'Neu'


def test_several_plans_mirror_the_earliest_and_old_action_completes_it(anna_client):
    created = item(anna_client)
    plan(anna_client, created['id'], title='Entkalken', next_due=iso(40))
    early = plan(anna_client, created['id'], title='Filter', next_due=iso(4))
    entry = FolderEntry.objects.get(pk=created['id'])
    assert entry.maintenance_due_date == today() + timedelta(days=4)
    summary = anna_client.get(f'{ORDNER}{created["id"]}/').data['inventory']
    assert summary['next_maintenance']['title'] == 'Filter' and summary['maintenance_count'] == 2
    # Alte Aktion „Wartung erledigt“ erledigt den frühesten Plan mit Historie
    assert anna_client.post(f'{ORDNER}{created["id"]}/wartung-erledigt/').status_code == 200
    assert MaintenanceRecord.objects.get().plan_id == early['id']


def test_legacy_maintenance_fields_become_a_plan(anna_client):
    created = item(anna_client, maintenance_interval_months=12, last_maintenance=iso(-100))
    legacy = MaintenancePlan.objects.get(entry_id=created['id'])
    assert legacy.legacy and legacy.mode == 'erledigung' and legacy.interval_months == 12
    assert legacy.next_due == FolderEntry.objects.get(pk=created['id']).maintenance_due_date


def test_overview_lists_upcoming_maintenance_and_ending_coverages(anna_client):
    created = item(anna_client)
    plan(anna_client, created['id'], next_due=iso(-1), title='Überfällig')
    plan(anna_client, created['id'], next_due=iso(200), title='Später')
    anna_client.post(FRISTEN, {'entry_id': created['id'], 'kind': 'garantie', 'end_date': iso(30)}, format='json')
    data = anna_client.get(UEBERSICHT).data
    assert [m['title'] for m in data['maintenance']] == ['Überfällig']
    assert data['coverages'][0]['days_left'] == 30
    assert [p['title'] for p in anna_client.get(f'{WARTUNG}?anstehend=30').data] == ['Überfällig']


# --------------------------------------------------------------------------- Erinnerungen


def _subscribe(user):
    PushSubscription.objects.create(user=user, endpoint=f'https://push.example/{user.pk}', p256dh='k', auth='a')


def test_maintenance_push_goes_to_adults_once_at_nine_minus_lead(anna_client, anna, ben, kind):
    for user in (anna, ben, kind):
        _subscribe(user)
    UserPreference.objects.update_or_create(user=ben, defaults={'push_household': False})
    created = item(anna_client)
    p = plan(anna_client, created['id'], next_due=iso(3), reminder_days=3)
    moment = reminders.maintenance_moment(MaintenancePlan.objects.get(pk=p['id']))
    assert moment.hour == 9 and moment.date() == today()
    due = reminders.maintenance_reminders(moment + timedelta(minutes=5))
    assert [d.user_id for d in due] == [anna.pk]  # Ben hat „Haushalt“ aus, Kind-Konten nie
    assert due[0].key.startswith(f'hhw:{p["id"]}:') and 'Waschmaschine' in due[0].body
    assert reminders.maintenance_reminders(moment + timedelta(minutes=45)) == []


def test_no_push_without_lead_or_for_archived_items(anna_client, anna):
    _subscribe(anna)
    created = item(anna_client)
    silent = plan(anna_client, created['id'], next_due=iso(0))
    assert silent['reminder_days'] is None
    p = plan(anna_client, created['id'], next_due=iso(0), reminder_days=0, title='Mit Erinnerung')
    moment = reminders.maintenance_moment(MaintenancePlan.objects.get(pk=p['id']))
    assert len(reminders.maintenance_reminders(moment + timedelta(minutes=1))) == 1
    FolderEntry.objects.filter(pk=created['id']).update(archived_at=timezone.now())
    assert reminders.maintenance_reminders(moment + timedelta(minutes=1)) == []


# --------------------------------------------------------------------------- Dokumente


def test_documents_with_type_and_assignment(anna_client):
    created = item(anna_client)
    coverage = anna_client.post(FRISTEN, {'entry_id': created['id'], 'kind': 'garantie', 'end_date': iso(300)}, format='json').data
    doc = upload(anna_client, created['id'], doc_type='garantie', coverage_id=coverage['id'])
    assert doc.status_code == 201, doc.data
    assert (doc.data['doc_type'], doc.data['coverage_id']) == ('garantie', coverage['id'])
    assert anna_client.get(f'{FRISTEN}{coverage["id"]}/').data['document_ids'] == [doc.data['id']]
    changed = anna_client.patch(f'{ORDNER}{created["id"]}/anhaenge/{doc.data["id"]}/', {'doc_type': 'rechnung', 'coverage_id': None,
                                                                                            'name': '../Rechnung 2026.pdf'}, format='json')
    assert changed.status_code == 200
    assert (changed.data['doc_type'], changed.data['coverage_id']) == ('rechnung', None)
    assert '/' not in changed.data['name']


def test_first_product_photo_becomes_the_cover(anna_client):
    created = item(anna_client)
    photo = upload(anna_client, created['id'], 'foto.jpg', image(), doc_type='bild')
    assert photo.status_code == 201
    assert anna_client.get(f'{ORDNER}{created["id"]}/').data['cover_id'] == photo.data['id']
    pdf = upload(anna_client, created['id']).data
    assert anna_client.patch(f'{ORDNER}{created["id"]}/', {'cover_id': pdf['id']}, format='json').status_code == 400


def test_maintenance_proof_is_linked_to_the_record(anna_client):
    created = item(anna_client)
    p = plan(anna_client, created['id'])
    record = done(anna_client, p['id']).data['record']
    doc = upload(anna_client, created['id'], 'nachweis.pdf', doc_type='wartung', record_id=record['id'])
    assert doc.status_code == 201 and doc.data['record_id'] == record['id']
    assert anna_client.get(f'{NACHWEISE}{record["id"]}/').data['document_ids'] == [doc.data['id']]


def test_unknown_type_and_foreign_assignment_are_rejected(anna_client):
    created = item(anna_client)
    other = item(anna_client, 'Kühlschrank')
    coverage = anna_client.post(FRISTEN, {'entry_id': other['id'], 'kind': 'garantie', 'end_date': iso(3)}, format='json').data
    assert upload(anna_client, created['id'], doc_type='geheim').status_code == 400
    assert upload(anna_client, created['id'], doc_type='garantie', coverage_id=coverage['id']).status_code == 400
    assert FolderAttachment.objects.count() == 0


def test_invalid_and_too_large_files_are_rejected(anna_client, settings, monkeypatch):
    created = item(anna_client)
    assert upload(anna_client, created['id'], 'virus.pdf', b'MZ\x90\x00not a pdf').status_code == 400
    assert upload(anna_client, created['id'], 'seite.html', b'<html><script>alert(1)</script>').status_code == 400
    from core import files

    monkeypatch.setattr(files, 'MAX_FILE_SIZE', 10)
    assert upload(anna_client, created['id'], 'gross.pdf', PDF + b'x' * 100).status_code == 400
    assert FolderAttachment.objects.count() == 0


def test_up_to_thirty_documents_per_item(anna_client, monkeypatch):
    monkeypatch.setattr(inventory, 'MAX_DOCUMENTS', 2)
    created = item(anna_client)
    assert upload(anna_client, created['id']).status_code == 201
    assert upload(anna_client, created['id']).status_code == 201
    assert upload(anna_client, created['id']).status_code == 400


def test_download_is_protected_and_has_safe_headers(anna_client, fremd, client_for, kind):
    created = item(anna_client)
    doc = upload(anna_client, created['id']).data
    url = f'{ORDNER}{created["id"]}/anhaenge/{doc["id"]}/'
    response = anna_client.get(f'{url}?download=1')
    assert response.status_code == 200
    assert response['X-Content-Type-Options'] == 'nosniff'
    assert 'attachment' in response['Content-Disposition']
    assert b''.join(response.streaming_content).startswith(b'%PDF')
    assert client_for(fremd).get(url).status_code == 404
    assert client_for(kind).get(url).status_code == 403
    from rest_framework.test import APIClient

    assert APIClient().get(url).status_code in (401, 403)
    stored = FolderAttachment.objects.get(pk=doc['id']).file
    # Liegt außerhalb von MEDIA_ROOT: eine direkte /media/-Adresse liefert nichts, nur dieser Endpunkt
    from pathlib import Path

    from django.conf import settings

    assert not Path(stored.path).resolve().is_relative_to(Path(settings.MEDIA_ROOT).resolve())
    assert Path(stored.path).resolve().is_relative_to(Path(settings.PRIVATE_MEDIA_ROOT).resolve())


def test_deleting_document_item_and_records_removes_files(anna_client, django_capture_on_commit_callbacks):
    created = item(anna_client)
    first = upload(anna_client, created['id']).data
    second = upload(anna_client, created['id']).data
    paths = [FolderAttachment.objects.get(pk=d['id']).file.path for d in (first, second)]
    assert all(os.path.exists(p) for p in paths)
    with django_capture_on_commit_callbacks(execute=True):
        assert anna_client.delete(f'{ORDNER}{created["id"]}/anhaenge/{first["id"]}/').status_code == 204
    assert not os.path.exists(paths[0])
    with django_capture_on_commit_callbacks(execute=True):
        assert anna_client.delete(f'{ORDNER}{created["id"]}/').status_code == 204
    assert not os.path.exists(paths[1])
    assert not AssetCoverage.objects.exists() and not MaintenancePlan.objects.exists()


def test_orphan_scan_removes_old_files_without_record_and_keeps_fresh_ones(anna_client, household):
    created = item(anna_client)
    kept = FolderAttachment.objects.get(pk=upload(anna_client, created['id']).data['id']).file.path
    storage = private_storage()
    orphan = storage.save(f'haushalt/{household.pk}/{uuid.uuid4().hex}', SimpleUploadedFile('x', b'old'))
    fresh = storage.save(f'haushalt/{household.pk}/{uuid.uuid4().hex}', SimpleUploadedFile('x', b'new'))
    old = time.time() - 2 * inventory.ORPHAN_MIN_AGE_SECONDS
    os.utime(storage.path(orphan), (old, old))
    os.utime(kept, (old, old))
    out = StringIO()
    call_command('cleanup_expired', '--dry-run', stdout=out)
    assert 'verwaiste Haushaltsdokumente (Dateien): 1 (nur gezählt)' in out.getvalue()
    assert storage.exists(orphan)
    call_command('cleanup_expired', stdout=StringIO())
    assert not storage.exists(orphan)
    assert storage.exists(fresh) and os.path.exists(kept)


# --------------------------------------------------------------------------- Rechte und Trennung


def test_foreign_household_and_children_cannot_reach_inventory(anna_client, fremd, kind, client_for):
    created = item(anna_client)
    p = plan(anna_client, created['id'])
    coverage = anna_client.post(FRISTEN, {'entry_id': created['id'], 'kind': 'garantie', 'end_date': iso(9)}, format='json').data
    record = done(anna_client, p['id']).data['record']
    other = client_for(fremd)
    assert other.get(f'{WARTUNG}{p["id"]}/').status_code == 404
    assert other.patch(f'{WARTUNG}{p["id"]}/', {'title': 'x', 'version': 1}, format='json').status_code == 404
    assert done(other, p['id']).status_code == 404
    assert other.delete(f'{WARTUNG}{p["id"]}/').status_code == 404
    assert other.get(f'{FRISTEN}{coverage["id"]}/').status_code == 404
    assert other.delete(f'{FRISTEN}{coverage["id"]}/').status_code == 404
    assert other.get(f'{NACHWEISE}{record["id"]}/').status_code == 404
    assert other.delete(f'{NACHWEISE}{record["id"]}/').status_code == 404
    assert other.get(WARTUNG).data == [] and other.get(FRISTEN).data == [] and other.get(NACHWEISE).data == []
    assert other.get(f'{WARTUNG}?gegenstand={created["id"]}').status_code == 404
    assert other.post(WARTUNG, {'entry_id': created['id'], 'title': 'x', 'interval_months': 1}, format='json').status_code == 404
    assert other.post(FRISTEN, {'entry_id': created['id'], 'kind': 'garantie', 'end_date': iso(1)}, format='json').status_code == 404
    assert other.get(UEBERSICHT).data['maintenance'] == []
    kid = client_for(kind)
    for url in (WARTUNG, FRISTEN, NACHWEISE, UEBERSICHT, f'{WARTUNG}{p["id"]}/'):
        assert kid.get(url).status_code == 403
    assert done(kid, p['id']).status_code == 403
    assert MaintenanceRecord.objects.count() == 1


def test_contract_cannot_get_maintenance_plans(anna_client):
    contract = anna_client.post(ORDNER, {'kind': 'vertrag', 'name': 'Strom'}, format='json').data
    response = anna_client.post(WARTUNG, {'entry_id': contract['id'], 'title': 'x', 'interval_months': 1}, format='json')
    assert response.status_code == 404


def test_list_does_not_query_per_item(anna_client, django_assert_max_num_queries):
    for n in range(6):
        created = item(anna_client, f'Gerät {n}')
        plan(anna_client, created['id'])
        anna_client.post(FRISTEN, {'entry_id': created['id'], 'kind': 'garantie', 'end_date': iso(50)}, format='json')
    with django_assert_max_num_queries(14):
        assert len(anna_client.get(ORDNER).data) == 6


# --------------------------------------------------------------------------- Datenübernahme


def test_data_migration_converts_legacy_fields(household, anna):
    from importlib import import_module

    from django.apps import apps

    migration = import_module('haushalt.migrations.0020_inventar_bestand')
    entry = FolderEntry.objects.create(household=household, kind='geraet', name='Alt', created_by=anna,
                                       purchase_date=date(2025, 1, 10), warranty_end_date=date(2027, 1, 10),
                                       maintenance_interval_months=6, maintenance_due_date=date(2027, 2, 1),
                                       last_maintenance=date(2026, 8, 1))
    migration.forwards(apps, None)
    migration.forwards(apps, None)  # zweimal ausführen legt nichts doppelt an
    coverage = AssetCoverage.objects.get(entry=entry)
    assert (coverage.kind, coverage.start_date, coverage.end_date, coverage.legacy) == ('garantie', date(2025, 1, 10), date(2027, 1, 10), True)
    plan_row = MaintenancePlan.objects.get(entry=entry)
    assert (plan_row.mode, plan_row.interval_months, plan_row.next_due, plan_row.last_done) == (
        'erledigung', 6, date(2027, 2, 1), date(2026, 8, 1))


def test_export_contains_inventory_but_not_other_peoples_costs(anna_client, anna, ben, client_for):
    from datenexport.export import _Export

    created = item(anna_client)
    plan_id = plan(anna_client, created['id'])['id']
    assert done(anna_client, plan_id, done_on=iso(-1), cost='80.00', currency='EUR').status_code == 201
    anna_client.post(FRISTEN, {'entry_id': created['id'], 'kind': 'garantie', 'end_date': iso(300)}, format='json')

    mine = _Export(anna).build()['haushalt.json']
    assert len(mine['inventar_fristen']) == 1 and len(mine['inventar_wartungen']) == 1
    assert mine['inventar_wartungsnachweise'][0]['cost'] in ('80.00', Decimal('80.00'), 80.0)

    theirs = _Export(ben).build()['haushalt.json']
    assert len(theirs['inventar_wartungsnachweise']) == 1
    assert 'cost' not in theirs['inventar_wartungsnachweise'][0]
