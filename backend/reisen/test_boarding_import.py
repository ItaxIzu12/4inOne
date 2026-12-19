"""Original-Bordkarten importieren (docs/travel/TRAVEL_BOARDING_PASS_IMPORT.md): Vorschau speichert nichts, Import
speichert das Original unverändert und verschlüsselt, Dubletten und Versionen, Zuordnung nur zu eigenen sichtbaren
Flügen, Download nur für die eigene Person."""

import io
import json
import zipfile
from datetime import timedelta

import pytest
from django.core.cache import caches
from django.core.management import call_command
from django.utils import timezone

from reisen import boarding, boarding_import
from reisen.models import BoardingPass, BoardingPassFile, Trip, TripBooking, TripParticipant
from reisen.test_boarding import _client, _pdf_with, _user, bcbp, pkpass

pytestmark = pytest.mark.django_db
URL = '/api/v1/reisen/boarding-passes/'
PREVIEW = URL + 'preview/'
IMPORT = URL + 'import/'


@pytest.fixture(autouse=True)
def _private(settings, tmp_path):
    settings.PRIVATE_MEDIA_ROOT = tmp_path / 'private'
    caches['throttle'].clear()


def _day(offset=15):
    flight = timezone.localdate() + timedelta(days=offset)
    return flight, flight.timetuple().tm_yday


def _setup(owner_name='sophie'):
    owner = _user(owner_name)
    flight, _ = _day()
    trip = Trip.objects.create(owner=owner, title='Lissabon', start_date=flight - timedelta(days=1), end_date=flight + timedelta(days=6))
    return owner, trip


def _flight(trip, user, number='XY 1234', frm='DUS', to='LIS', offset=15, **extra):
    day = _day(offset)[0]
    starts = timezone.make_aware(timezone.datetime(day.year, day.month, day.day, 9, 0))
    return TripBooking.objects.create(trip=trip, kind='FLIGHT', from_place=frm, to_place=to, flight_number=number,
                                      start_date=day, starts_at=starts, created_by=user, **extra)


def _code(**kwargs):
    return bcbp(day=_day()[1], **kwargs)


def _file(data: bytes, name: str):
    buf = io.BytesIO(data)
    buf.name = name
    return buf


def _pdf(message=None):
    return _pdf_with('QR', message or _code())


def _text_pdf(text: str):
    """PDF nur mit Text, ohne Code (Buchungsbestätigung oder unlesbarer Scan)."""
    from reportlab.pdfgen import canvas

    buf = io.BytesIO()
    pdf = canvas.Canvas(buf)
    pdf.drawString(72, 750, text)
    pdf.showPage()
    pdf.save()
    buf.seek(0)
    buf.name = 'dokument.pdf'
    return buf


def _import(client, trip, upload, segments=None):
    payload = {'trip': trip.pk, 'file': upload}
    if segments is not None:
        payload['segments'] = json.dumps(segments)
    return client.post(IMPORT, payload, format='multipart')


def _multi_leg(day1, day2):
    """BCBP mit zwei Segmenten (DUS → MUC → LIS), bedingte Teile leer."""
    leg1 = f"M2{'MUSTER/SOPHIE MS':<20}E{'K7X2PQ':<7}DUSMUCXY 0101 {day1:03d}Y014C00067100"
    leg2 = f"{'K7X2PQ':<7}MUCLISXY 0202 {day2:03d}Y021A000681"
    return leg1 + leg2 + '00'


# --------------------------------------------------------------------------- Lesen


def test_multi_segment_codes_are_read_leg_by_leg():
    _, day = _day()
    legs = boarding.parse_bcbp_legs(_multi_leg(day, day))
    assert [(leg.from_code, leg.to_code, leg.flight_number, leg.seat) for leg in legs] == [
        ('DUS', 'MUC', 'XY 101', '14C'), ('MUC', 'LIS', 'XY 202', '21A')]
    assert legs[1].passenger_name == 'Sophie Muster'
    # Kaputtes zweites Segment: lieber nur das erste als ein falsches
    assert len(boarding.parse_bcbp_legs(_multi_leg(day, day)[:-20])) == 1


def test_preview_marks_sources_suggests_the_flight_and_stores_nothing():
    sophie, trip = _setup()
    flight = _flight(trip, sophie)
    r = _client(sophie).post(PREVIEW, {'trip': trip.pk, 'file': pkpass(_code())}, format='multipart')
    assert r.status_code == 200, r.data
    assert r.data['kind'] == 'boarding_pass' and r.data['file']['content_type'] == 'application/vnd.apple.pkpass'
    seg = r.data['segments'][0]
    assert seg['fields']['flight_number'] == {'value': 'XY 1234', 'source': 'code', 'uncertain': False}
    assert seg['fields']['gate'] == {'value': 'B42', 'source': 'wallet', 'uncertain': True}  # Anzeigefeld, kann sich ändern
    assert seg['fields']['flight_date']['source'] == 'derived' and not seg['fields']['flight_date']['uncertain']
    assert seg['suggested_booking'] == flight.pk and seg['pnr_hint'] == 'K7••••'
    assert 'K7X2PQ' not in json.dumps(r.data)  # Buchungscode nie im Klartext
    assert not BoardingPass.objects.exists() and not BoardingPassFile.objects.exists()
    assert r['Cache-Control'] == 'no-store'


def test_preview_flags_missing_and_uncertain_fields():
    sophie, trip = _setup()
    far = Trip.objects.create(owner=sophie, title='Später', start_date=_day(90)[0], end_date=_day(95)[0])
    r = _client(sophie).post(PREVIEW, {'trip': far.pk, 'file': _pdf()}, format='multipart')
    seg = r.data['segments'][0]
    assert seg['fields']['flight_date']['uncertain'] is True  # Tag liegt nicht in der Reise → Jahr ungewiss
    assert seg['fields']['gate'] == {'value': '', 'source': 'missing', 'uncertain': False}
    assert seg['suggestion']['from_place'] == 'DUS'  # kein Flug in der Reise → Vorschlag


# --------------------------------------------------------------------------- Import


def test_valid_pdf_import_keeps_the_original_unchanged_and_encrypted():
    sophie, trip = _setup()
    flight = _flight(trip, sophie)
    upload = _pdf()
    raw = upload.getvalue()
    r = _import(_client(sophie), trip, upload, [{'leg': 1, 'booking': flight.pk}])
    assert r.status_code == 201, r.data
    created = r.data[0]
    assert created['booking'] == flight.pk and created['confirmed'] and created['original']['content_type'] == 'application/pdf'
    assert created['message'] == _code() and created['source'] == 'pdf'
    stored = BoardingPassFile.objects.get()
    with stored.file.open('rb') as handle:
        on_disk = handle.read()
    assert on_disk != raw and b'%PDF' not in on_disk  # verschlüsselt abgelegt
    download = _client(sophie).get(f'{URL}{created["id"]}/original/')
    assert download.status_code == 200 and download.content == raw  # Byte für Byte das Original
    assert download['X-Content-Type-Options'] == 'nosniff' and download['Cache-Control'] == 'no-store'
    assert 'sandbox' in download['Content-Security-Policy'] and download['Content-Disposition'].startswith('inline')
    listed = _client(sophie).get(URL, {'trip': trip.pk}).data
    assert listed[0]['booking'] == flight.pk and listed[0]['original']['name'] == 'bordkarte.pdf'


def test_corrections_are_saved_and_marked_without_touching_the_code():
    sophie, trip = _setup()
    r = _import(_client(sophie), trip, pkpass(_code()),
                [{'leg': 1, 'fields': {'gate': 'C7', 'seat': '14C', 'from_code': 'dus'}}])
    assert r.status_code == 201, r.data
    bp = BoardingPass.objects.get()
    assert bp.gate == 'C7' and bp.corrected_fields == ['gate']  # gleiche Werte gelten nicht als Korrektur
    assert boarding.decrypt(bp.barcode_ciphertext) == _code()
    bad = _import(_client(sophie), trip, _pdf(_code(seat='002B')), [{'leg': 1, 'fields': {'from_code': 'Düsseldorf', 'flight_date': 'morgen'}}])
    assert bad.status_code == 400 and set(bad.data['segments']['1']) == {'from_code', 'flight_date'}


def test_multi_segment_import_creates_one_pass_per_leg_sharing_one_original():
    sophie, trip = _setup()
    _, day = _day()
    first = _flight(trip, sophie, number='XY 101', frm='DUS', to='MUC')
    r = _import(_client(sophie), trip, pkpass(_multi_leg(day, day)), [{'leg': 1, 'booking': first.pk}, {'leg': 2, 'booking': None}])
    assert r.status_code == 201, r.data
    assert [(p['leg'], p['legs'], p['from_code'], p['to_code'], p['booking']) for p in r.data] == [
        (1, 2, 'DUS', 'MUC', first.pk), (2, 2, 'MUC', 'LIS', None)]
    assert BoardingPassFile.objects.count() == 1
    # Ein Segment löschen: Original bleibt für das andere
    _client(sophie).delete(f'{URL}{r.data[0]["id"]}/')
    assert BoardingPassFile.objects.count() == 1
    _client(sophie).delete(f'{URL}{r.data[1]["id"]}/')
    assert not BoardingPassFile.objects.exists()


def test_segments_can_be_left_out():
    sophie, trip = _setup()
    _, day = _day()
    r = _import(_client(sophie), trip, pkpass(_multi_leg(day, day)), [{'leg': 1, 'add': False}])
    assert r.status_code == 201 and [p['leg'] for p in r.data] == [2]
    none = _import(_client(sophie), trip, _pdf(), [{'leg': 1, 'add': False}])
    assert none.status_code == 400


# --------------------------------------------------------------------------- Dubletten und Versionen


def test_same_file_twice_is_refused():
    sophie, trip = _setup()
    data = _pdf().getvalue()
    assert _import(_client(sophie), trip, _file(data, 'a.pdf'), []).status_code == 201
    preview = _client(sophie).post(PREVIEW, {'trip': trip.pk, 'file': _file(data, 'b.pdf')}, format='multipart')
    assert preview.data['duplicate_file'] is True and preview.data['segments'][0]['duplicate_of']
    again = _import(_client(sophie), trip, _file(data, 'b.pdf'), [])
    assert again.status_code == 409 and again.data['kind'] == 'duplicate_file'
    assert BoardingPassFile.objects.count() == 1


def test_same_code_in_another_file_needs_an_explicit_replacement():
    sophie, trip = _setup()
    first = _import(_client(sophie), trip, _pdf(), []).data[0]
    r = _import(_client(sophie), trip, pkpass(_code()), [])
    assert r.status_code == 409 and 'duplicate' in r.data['segments']['1']
    replaced = _import(_client(sophie), trip, pkpass(_code()), [{'leg': 1, 'replaces': first['id']}])
    assert replaced.status_code == 201 and replaced.data[0]['version'] == 2


def test_new_version_supersedes_the_old_pass():
    sophie, trip = _setup()
    flight = _flight(trip, sophie)
    old = _import(_client(sophie), trip, _pdf(), [{'leg': 1, 'booking': flight.pk}]).data[0]
    changed = _pdf(_code(seat='021A'))  # neuer Sitz → neuer Code, gleicher Flug
    preview = _client(sophie).post(PREVIEW, {'trip': trip.pk, 'file': changed}, format='multipart').data
    assert preview['segments'][0]['replaceable'] == [old['id']] and preview['segments'][0]['duplicate_of'] is None
    changed.seek(0)
    new = _import(_client(sophie), trip, changed, [{'leg': 1, 'booking': flight.pk, 'replaces': old['id']}]).data[0]
    listed = {p['id']: p for p in _client(sophie).get(URL, {'trip': trip.pk}).data}
    assert listed[old['id']]['superseded_by'] == new['id'] and listed[old['id']]['booking'] is None
    assert listed[new['id']]['booking'] == flight.pk and listed[new['id']]['seat'] == '21A'
    flights = _client(sophie).get('/api/v1/reisen/flights/').data
    assert flights[0]['boarding_passes'] == [new['id']]  # nur die aktuelle Version hängt am Flug
    # Beide Originale bleiben nachvollziehbar
    assert _client(sophie).get(f'{URL}{old["id"]}/original/').status_code == 200


def test_a_fellow_travellers_pass_on_the_same_flight_is_no_new_version():
    sophie, trip = _setup()
    _import(_client(sophie), trip, _pdf(), [])
    other = _client(sophie).post(PREVIEW, {'trip': trip.pk, 'file': _pdf(_code(name='MUSTER/MAX MR', seq='0068'))}, format='multipart').data
    assert other['segments'][0]['replaceable'] == [] and other['segments'][0]['duplicate_of'] is None


# --------------------------------------------------------------------------- Unzulässige und beschädigte Dateien


@pytest.mark.parametrize('data,name,kind', [
    (b'\x89PNG\r\n\x1a\n' + b'0' * 50, 'bordkarte.png', 'type'),  # Screenshots: alter Weg, nur Code
    (b'MZ\x90\x00' + b'0' * 50, 'bordkarte.pdf', 'type'),  # Programm als PDF getarnt
    (b'%PDF-1.7\n' + b'0' * 50, 'bordkarte.pkpass', 'type'),  # Endung passt nicht zum Inhalt
    (b'<html><script>alert(1)</script>', 'bordkarte.pdf', 'type'),
    (b'%PDF-1.7 kaputt', 'bordkarte.pdf', 'damaged'),
    (b'PK\x03\x04kaputt', 'bordkarte.pkpass', 'damaged'),
    (b'', 'leer.pdf', 'invalid'),
])
def test_unsupported_and_damaged_files_are_refused(data, name, kind):
    sophie, trip = _setup()
    r = _client(sophie).post(PREVIEW, {'trip': trip.pk, 'file': _file(data, name)}, format='multipart')
    assert r.status_code == 400 and r.data['kind'] == kind, r.data
    assert _import(_client(sophie), trip, _file(data, name), []).status_code == 400
    assert not BoardingPassFile.objects.exists()


def test_pdf_with_active_content_is_refused():
    sophie, trip = _setup()
    data = _pdf().getvalue().replace(b'/Type /Catalog', b'/Type /Catalog /OpenAction << /S /JavaScript /JS (app.alert(1)) >>', 1)
    r = _client(sophie).post(PREVIEW, {'trip': trip.pk, 'file': _file(data, 'b.pdf')}, format='multipart')
    assert r.status_code == 400 and r.data['kind'] == 'active'


def test_too_large_files_are_refused():
    sophie, trip = _setup()
    data = b'%PDF-1.7\n' + b'0' * (boarding_import.MAX_ORIGINAL_BYTES + 1)
    r = _client(sophie).post(PREVIEW, {'trip': trip.pk, 'file': _file(data, 'gross.pdf')}, format='multipart')
    assert r.status_code == 400 and r.data['kind'] == 'size'


def test_zip_bombs_and_wallet_files_that_are_no_flight_boarding_pass():
    sophie, trip = _setup()
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, 'w', zipfile.ZIP_DEFLATED) as z:
        z.writestr('pass.json', '{}' + ' ' * 5_000_000)
    r = _client(sophie).post(PREVIEW, {'trip': trip.pk, 'file': _file(buf.getvalue(), 'x.pkpass')}, format='multipart')
    assert r.status_code == 400 and r.data['kind'] == 'damaged'

    def wallet(payload):
        out = io.BytesIO()
        with zipfile.ZipFile(out, 'w') as z:
            z.writestr('pass.json', json.dumps(payload))
        return _file(out.getvalue(), 'x.pkpass')

    ticket = {'eventTicket': {}, 'barcodes': [{'format': 'PKBarcodeFormatQR', 'message': 'x'}]}
    train = {'boardingPass': {'transitType': 'PKTransitTypeTrain'}, 'barcodes': [{'format': 'PKBarcodeFormatQR', 'message': 'x'}]}
    for payload in (ticket, train):
        r = _client(sophie).post(PREVIEW, {'trip': trip.pk, 'file': wallet(payload)}, format='multipart')
        assert r.status_code == 400 and r.data['kind'] == 'not_boarding_pass'


def test_booking_confirmations_are_told_apart():
    sophie, trip = _setup()
    r = _client(sophie).post(PREVIEW, {'trip': trip.pk, 'file': _text_pdf('Ihre Buchungsbestätigung – Flug XY 1234')}, format='multipart')
    assert r.status_code == 400 and r.data['kind'] == 'booking_confirmation'
    assert _import(_client(sophie), trip, _text_pdf('Booking confirmation XY 1234'), []).status_code == 400


def test_unreadable_boarding_pass_needs_a_manual_assignment():
    sophie, trip = _setup()
    flight = _flight(trip, sophie)
    preview = _client(sophie).post(PREVIEW, {'trip': trip.pk, 'file': _text_pdf('Bordkarte (Scan ohne Code)')}, format='multipart')
    assert preview.status_code == 200 and preview.data['kind'] == 'unreadable' and preview.data['notes']
    assert preview.data['segments'][0]['suggested_booking'] is None
    missing = _import(_client(sophie), trip, _text_pdf('Bordkarte (Scan ohne Code)'), [{'leg': 1}])
    assert missing.status_code == 400 and 'booking' in missing.data['segments']['1']
    r = _import(_client(sophie), trip, _text_pdf('Bordkarte (Scan ohne Code)'), [{'leg': 1, 'booking': flight.pk}])
    assert r.status_code == 201 and r.data[0]['message'] is None and r.data[0]['format'] is None
    assert r.data[0]['booking'] == flight.pk and r.data[0]['original']


# --------------------------------------------------------------------------- Zuordnung


def test_wrong_assignments_are_refused():
    sophie, trip = _setup()
    other = Trip.objects.create(owner=sophie, title='Andere', start_date=trip.start_date, end_date=trip.end_date)
    foreign = _flight(other, sophie)
    cancelled = _flight(trip, sophie, status='CANCELLED')
    max_ = _user('max')
    TripParticipant.objects.create(trip=trip, user=max_, role=TripParticipant.Role.EDITOR)
    private = _flight(trip, max_, visibility='PRIVATE')  # „Nur ich“ von Max: für Sophie unsichtbar
    for booking in (foreign.pk, cancelled.pk, private.pk, 999_999):
        r = _import(_client(sophie), trip, _pdf(), [{'leg': 1, 'booking': booking}])
        assert r.status_code == 400 and 'booking' in r.data['segments']['1'], booking
    assert not BoardingPassFile.objects.exists()
    bad = _import(_client(sophie), trip, _pdf(), [{'leg': 7}])
    assert bad.status_code == 400
    garbage = _client(sophie).post(IMPORT, {'trip': trip.pk, 'file': _pdf(), 'segments': '{kaputt'}, format='multipart')
    assert garbage.status_code == 400


def test_assignment_can_be_confirmed_and_released():
    sophie, trip = _setup()
    a, b = _flight(trip, sophie), _flight(trip, sophie, number='XY 9')
    pass_id = _import(_client(sophie), trip, _pdf(), [{'leg': 1}]).data[0]['id']
    r = _client(sophie).patch(f'{URL}{pass_id}/', {'booking': b.pk}, format='json')
    assert r.status_code == 200 and r.data['booking'] == b.pk  # bestätigt gilt, auch gegen die Flugnummer
    assert _client(sophie).get(URL, {'trip': trip.pk}).data[0]['booking'] == b.pk
    r = _client(sophie).patch(f'{URL}{pass_id}/', {'booking': None}, format='json')
    assert r.status_code == 200 and r.data['booking'] is None and r.data['confirmed']
    other = Trip.objects.create(owner=sophie, title='Andere', start_date=trip.start_date, end_date=trip.end_date)
    assert _client(sophie).patch(f'{URL}{pass_id}/', {'booking': _flight(other, sophie).pk}, format='json').status_code == 400
    assert a.pk  # a bleibt unberührt


# --------------------------------------------------------------------------- Zugriff


def test_only_the_owner_reaches_the_original():
    sophie, trip = _setup()
    max_, eve = _user('max'), _user('eve')
    TripParticipant.objects.create(trip=trip, user=max_, role=TripParticipant.Role.EDITOR)
    flight = _flight(trip, sophie)
    pass_id = _import(_client(sophie), trip, _pdf(), []).data[0]['id']
    for user in (max_, eve):
        assert _client(user).get(f'{URL}{pass_id}/original/').status_code == 404
        assert _client(user).patch(f'{URL}{pass_id}/', {'booking': flight.pk}, format='json').status_code == 404
        assert _client(user).delete(f'{URL}{pass_id}/').status_code == 404
    from rest_framework.test import APIClient

    assert APIClient().get(f'{URL}{pass_id}/original/').status_code in (401, 403)
    assert APIClient().post(PREVIEW, {'trip': trip.pk, 'file': _pdf()}, format='multipart').status_code in (401, 403)
    # Fremde können nicht in Sophies Reise importieren
    assert _import(_client(eve), trip, _pdf(), []).status_code == 404
    assert _client(eve).post(PREVIEW, {'trip': trip.pk, 'file': _pdf()}, format='multipart').status_code == 404
    # Nach dem Verlassen der Reise: auch die eigene Karte ist nicht mehr erreichbar (Reise unsichtbar)
    max_pass = _import(_client(max_), trip, _pdf(_code(name='MUSTER/MAX MR')), []).data[0]['id']
    TripParticipant.objects.filter(user=max_).delete()
    assert _client(max_).get(f'{URL}{max_pass}/original/').status_code == 404


def test_tampered_original_is_not_served():
    sophie, trip = _setup()
    pass_id = _import(_client(sophie), trip, _pdf(), []).data[0]['id']
    stored = BoardingPassFile.objects.get()
    with stored.file.open('wb') as handle:
        handle.write(boarding.crypto.BOARDING.encrypt_bytes(b'%PDF-1.7 anderes Dokument'))
    assert _client(sophie).get(f'{URL}{pass_id}/original/').status_code == 410


# --------------------------------------------------------------------------- Aufräumen, Kontingent, Export


def test_cleanup_and_deletion_remove_the_original_file(settings):
    sophie, trip = _setup()
    _import(_client(sophie), trip, _pdf(), [])
    stored = BoardingPassFile.objects.get()
    path = stored.file.path
    Trip.objects.filter(pk=trip.pk).update(start_date=timezone.localdate() - timedelta(days=10),
                                           end_date=timezone.localdate() - timedelta(days=5))
    BoardingPass.objects.update(flight_date=timezone.localdate() - timedelta(days=6))
    from django.db import connection
    from django.test import TestCase

    with TestCase.captureOnCommitCallbacks(using=connection.alias, execute=True):
        call_command('cleanup_expired')
    assert not BoardingPass.objects.exists() and not BoardingPassFile.objects.exists()
    import os

    assert not os.path.exists(path)


def test_originals_count_towards_the_travel_quota(monkeypatch):
    from reisen import documents

    sophie, trip = _setup()
    monkeypatch.setattr(documents, 'QUOTA', 10)
    r = _import(_client(sophie), trip, _pdf(), [])
    assert r.status_code == 400 and 'Speicher' in r.data['detail']
    monkeypatch.setattr(documents, 'QUOTA', 250 * 1024 * 1024)
    _import(_client(sophie), trip, _pdf(), [])
    assert documents.used_bytes(sophie) == BoardingPassFile.objects.get().size


def test_export_lists_originals_without_file_or_code():
    from datenexport.export import _Export

    sophie, trip = _setup()
    _import(_client(sophie), trip, _pdf(), [])
    export = _Export(sophie)
    data = json.dumps(export.rows(BoardingPassFile._base_manager.filter(owner=sophie), exclude=('file', 'file_hash')), default=str)
    assert 'bordkarte.pdf' in data and 'file_hash' not in data


def test_legacy_code_import_still_works_and_old_passes_match_automatically():
    sophie, trip = _setup()
    flight = _flight(trip, sophie)
    r = _client(sophie).post(URL, {'trip': trip.pk, 'format': 'QR', 'message': _code()}, format='json')
    assert r.status_code == 201 and r.data['booking'] == flight.pk and r.data['original'] is None and not r.data['confirmed']
    # Gleicher Code danach als Original: gilt als Dublette der alten Karte
    preview = _client(sophie).post(PREVIEW, {'trip': trip.pk, 'file': _pdf()}, format='multipart').data
    assert preview['segments'][0]['duplicate_of'] == r.data['id']
