"""Regressionstests der Sicherheits- und Datenschutzprüfung vom 27.12.2026 (docs/travel/TRAVEL_SECURITY_FINDINGS.md):
beschädigte und absichtlich verformte Bordkarten-Dateien, NUL-Zeichen und übergroße Zahlen, Rechte nach dem Verlassen
einer Reise, Kontolöschung, Dateitausch ohne Datenverlust."""

import io
import json
import zipfile
from datetime import date
from decimal import Decimal

import pytest
from django.core.files.uploadedfile import SimpleUploadedFile
from django.utils import timezone

from reisen.models import BoardingPass, BoardingPassFile, TravelDocument, TripBooking, TripExpense, TripIdea, TripParticipant
from reisen.test_security import BASE, api, bcbp, no_throttle, png, private_media, upload_doc, world  # noqa: F401 (Fixtures)

pytestmark = pytest.mark.django_db
PASSES = f'{BASE}boarding-passes/'
CODE = {'barcodes': [{'format': 'PKBarcodeFormatAztec', 'message': bcbp()}]}


def wallet(content) -> bytes:
    out = io.BytesIO()
    with zipfile.ZipFile(out, 'w', zipfile.ZIP_DEFLATED) as archive:
        archive.writestr('pass.json', content if isinstance(content, str) else json.dumps(content))
    return out.getvalue()


def send(world, endpoint, name, data, segments='[{"leg":1}]'):
    return api(world['sophie']).post(PASSES + endpoint, {'trip': world['trip'].pk, 'segments': segments,
                                                         'file': SimpleUploadedFile(name, data)}, format='multipart')


BROKEN_WALLETS = {
    'keine Angaben': None, 'Liste': [], 'Zahl': 5, 'Text': 'x', 'barcodes Zahl': {'barcodes': 5},
    'barcodes Objekt': {'barcodes': {'a': 1}}, 'Format Liste': {'barcodes': [{'format': [], 'message': bcbp()}]},
    'Code halbes Zeichen': {'barcodes': [{'format': 'PKBarcodeFormatAztec', 'message': '\ud800'}]},
}
ODD_WALLETS = {
    'boardingPass Liste': {**CODE, 'boardingPass': [1]}, 'boardingPass Text': {**CODE, 'boardingPass': 'x'},
    'Felder Zahl': {**CODE, 'boardingPass': {'headerFields': 5}}, 'Felder Objekt': {**CODE, 'boardingPass': {'primaryFields': {'a': 1}}},
    'NUL im Feld': {**CODE, 'boardingPass': {'headerFields': [{'key': 'gate', 'value': 'B\u0000 4'}]}},
    'NUL im Namen': {**CODE, 'organizationName': 'a\u0000b'}, 'halbes Zeichen': {**CODE, 'organizationName': 'Air\ud800'},
    'NUL im Code': {'barcodes': [{'format': 'PKBarcodeFormatAztec', 'message': bcbp().replace('SOPHIE', 'SO\u0000HIE')}]},
}


@pytest.mark.parametrize('endpoint', ['', 'preview/', 'import/'])
@pytest.mark.parametrize('case', list(BROKEN_WALLETS))
def test_broken_wallet_files_get_a_clear_answer(world, endpoint, case):
    assert send(world, endpoint, 'a.pkpass', wallet(BROKEN_WALLETS[case])).status_code == 400
    assert not BoardingPass.objects.exists() and not BoardingPassFile.objects.exists()


@pytest.mark.parametrize('endpoint', ['', 'preview/', 'import/'])
@pytest.mark.parametrize('case', list(ODD_WALLETS))
def test_odd_wallet_fields_never_end_in_a_server_error(world, endpoint, case):
    assert send(world, endpoint, 'a.pkpass', wallet(ODD_WALLETS[case])).status_code in (200, 201, 400)


def test_control_characters_are_removed_from_wallet_texts(world):
    assert send(world, '', 'a.pkpass', wallet({**ODD_WALLETS['NUL im Feld'], 'organizationName': 'a\u0000b'})).status_code == 201
    saved = BoardingPass.objects.get()
    assert (saved.gate, saved.airline_name, saved.passenger_name) == ('B 4', 'ab', 'Sophie Muster')


def test_deeply_nested_json_is_refused():
    from reisen import boarding

    with pytest.raises(boarding.BoardingPassError):
        boarding.pkpass_payload(_stored('[' * 200_000))


def _stored(content: str) -> bytes:
    out = io.BytesIO()
    with zipfile.ZipFile(out, 'w') as archive:
        archive.writestr('pass.json', content)
    return out.getvalue()


NO_PAGE = (b'%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj 2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n'
           b'trailer<</Root 1 0 R>>\n%%EOF')
WRONG_COUNT = NO_PAGE.replace(b'[3 0 R]/Count 1>', b'[]/Count 99999>')
HUGE_PAGE = NO_PAGE.replace(b'trailer', b'3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 1e9 1e9]>>endobj\ntrailer')


@pytest.mark.parametrize('endpoint', ['', 'preview/', 'import/'])
@pytest.mark.parametrize('data', [NO_PAGE, WRONG_COUNT], ids=['Seite fehlt', 'falsche Seitenzahl'])
def test_broken_pdfs_get_a_clear_answer(world, endpoint, data):
    assert send(world, endpoint, 'a.pdf', data).status_code == 400
    assert not BoardingPassFile.objects.exists()


def test_huge_pdf_page_does_not_break_the_server(world):
    assert send(world, 'preview/', 'a.pdf', HUGE_PAGE).status_code in (200, 400)


@pytest.mark.parametrize('segments', ['null', '5', '[null]', '[' * 50_000, '[{"leg":1,"fields":{"gate":"\\u0000"}}]',
                                      '[{"leg":1,"fields":{"flight_date":"2027-02-30"}}]'])
def test_manipulated_import_choices(world, segments):
    assert send(world, 'import/', 'a.pkpass', wallet({**CODE, 'boardingPass': {}}), segments).status_code in (201, 400)


# ------------------------------------------------------------------ Adressen und Zahlen
@pytest.mark.parametrize('url', [
    '/api/v1/search/?q=a%00b', f'{BASE}ideas/?search=%00', f'{BASE}trips/?limit=²', f'{BASE}trips/?limit=5&offset={"9" * 5000}',
    f'{BASE}trips/?year={"9" * 5000}',
])
def test_odd_query_values_are_refused(world, url):
    assert api(world['sophie']).get(url).status_code == 400


@pytest.mark.parametrize('value', ['²', '9' * 25, '9' * 5000])
def test_odd_trip_ids_behave_like_unknown_trips(world, value):
    client = api(world['sophie'])
    assert client.get(f'{BASE}packing-items/?trip={value}').json() == []
    assert client.get(f'{BASE}trips/overlaps/?start_date=2020-01-01&end_date=2040-01-01&exclude={value}').status_code == 200


@pytest.mark.parametrize('amount', ['1e30', '1e999999', '100000000'])
def test_huge_amounts_are_refused_when_booking_into_finance(world, amount):
    expense = TripExpense.objects.create(trip=world['trip'], title='Essen', amount=5, currency='EUR', date=date.today(), paid_by=world['sophie'])
    response = api(world['sophie']).post(f'/api/v1/connections/reisen/ausgaben/{expense.pk}/finanzen/', {'amount': amount}, format='json')
    assert response.status_code == 400


@pytest.mark.parametrize('text', ['a\u0000b', 'a\ud800'])
def test_unstorable_text_is_a_request_error(world, text):
    client = api(world['sophie'])
    expense = TripExpense.objects.create(trip=world['trip'], title='Essen', amount=5, currency='EUR', date=date.today(), paid_by=world['sophie'])
    finance = client.post(f'/api/v1/connections/reisen/ausgaben/{expense.pk}/finanzen/', json.dumps({'amount': '5', 'description': text}),
                          content_type='application/json')
    copy = client.post(f"{BASE}trips/{world['trip'].pk}/duplicate/", json.dumps({'title': text, 'start_date': '2027-05-01'}),
                       content_type='application/json')
    assert (finance.status_code, copy.status_code) == (400, 400)


def test_hiding_a_calendar_item_with_nul_is_unknown(world):
    response = api(world['sophie']).post('/api/v1/connections/auto/hidden/', {'key': 'x\u0000', 'date': '2027-01-01'}, format='json')
    assert response.status_code == 404


# ------------------------------------------------------------------ Reise verlassen
def _shared_document(world):
    member = TripParticipant.objects.get(trip=world['trip'], user=world['max'])
    created = upload_doc(api(world['max']), trip=world['trip'].pk, visibility='TRIP')
    assert created.status_code == 201, created.content
    return member, created.json()['id']


@pytest.mark.parametrize('by', ['max', 'sophie'])  # selbst verlassen oder entfernt werden
def test_leaving_a_trip_takes_the_own_documents_along(world, by):
    member, doc_id = _shared_document(world)
    idea = TripIdea.objects.create(owner=world['max'], title='Fado', trip=world['trip'])
    url = f'{BASE}documents/{doc_id}/'
    assert api(world['sophie']).get(f'{url}file/').status_code == 200
    assert api(world[by]).delete(f'{BASE}participants/{member.pk}/').status_code == 204
    # Die anderen sehen es nicht mehr, die Datei selbst bleibt bei Max – ohne Verweis auf die Reise
    assert api(world['sophie']).get(f'{url}file/').status_code == 404
    assert api(world['sophie']).get(f"{BASE}documents/?trip={world['trip'].pk}").json() == []
    mine = api(world['max']).get(url).json()
    assert (mine['trip'], mine['trip_title'], mine['visibility']) == (None, '', 'PRIVATE')
    assert api(world['max']).get(f'{url}file/').status_code == 200
    # … und lässt sich nicht wieder in die Reise stellen
    assert api(world['max']).patch(url, {'visibility': 'TRIP'}, format='json').status_code == 400
    assert api(world['max']).patch(url, {'trip': world['trip'].pk}, format='json').status_code == 400
    idea.refresh_from_db()
    assert idea.trip_id is None


def test_documents_of_former_members_are_never_shared(world):
    """Altbestand: Wer die Reise vor der Korrektur verlassen hat, teilt seine Dokumente ebenfalls nicht mehr."""
    member, doc_id = _shared_document(world)
    TripParticipant.objects.filter(pk=member.pk).delete()  # wie früher: Dokument bleibt verknüpft
    assert TravelDocument.objects.get(pk=doc_id).visibility == 'TRIP'
    assert api(world['sophie']).get(f'{BASE}documents/{doc_id}/file/').status_code == 404


def test_organiser_without_participation_keeps_documents_in_the_trip(world):
    doc_id = upload_doc(api(world['sophie']), trip=world['trip'].pk, visibility='TRIP').json()['id']
    own = TripParticipant.objects.get(trip=world['trip'], user=world['sophie'])
    assert api(world['sophie']).delete(f'{BASE}participants/{own.pk}/').status_code == 204
    assert TravelDocument.objects.get(pk=doc_id).trip_id == world['trip'].pk
    assert api(world['max']).get(f'{BASE}documents/{doc_id}/file/').status_code == 200


# ------------------------------------------------------------------ Konto löschen, Datei tauschen
def test_deleting_an_account_removes_private_bookings_in_shared_trips(world):
    trip = world['trip']
    for title, visibility in (('Privat', 'PRIVATE'), ('Gemeinsam', 'TRIP')):
        TripBooking.objects.create(trip=trip, created_by=world['max'], kind='OTHER', title=title, visibility=visibility,
                                   start_date=trip.start_date, starts_at=timezone.now())
    world['max'].delete()
    assert list(TripBooking.objects.values_list('title', flat=True)) == ['Gemeinsam']


def test_failed_replacement_keeps_the_old_file(world, monkeypatch, django_capture_on_commit_callbacks):
    client = api(world['sophie'])
    doc = TravelDocument.objects.get(pk=upload_doc(client).json()['id'])
    old = doc.file.name

    def broken(self, *args, **kwargs):
        raise RuntimeError('Datenbank weg')

    with monkeypatch.context() as patch:
        patch.setattr(TravelDocument, 'save', broken)
        response = client.patch(f'{BASE}documents/{doc.pk}/', {'file': SimpleUploadedFile('neu.png', png())}, format='multipart')
    assert response.status_code == 500
    assert doc.file.storage.exists(old)
    with django_capture_on_commit_callbacks(execute=True):
        assert client.patch(f'{BASE}documents/{doc.pk}/', {'file': SimpleUploadedFile('neu.png', png())}, format='multipart').status_code == 200
    assert not doc.file.storage.exists(old)
    doc.refresh_from_db()
    assert doc.file.storage.exists(doc.file.name)


# ------------------------------------------------------------------ Export
def test_export_hides_what_the_api_hides_in_shared_expenses(world):
    from datenexport.export import build_export

    trip = world['trip']
    private = TripBooking.objects.create(trip=trip, created_by=world['sophie'], kind='OTHER', title='Überraschung', visibility='PRIVATE',
                                         start_date=trip.start_date, starts_at=timezone.now())
    TripExpense.objects.create(trip=trip, title='Essen', amount=5, currency='EUR', date=date.today(), paid_by=world['sophie'],
                               booking=private, home_currency='CHF', amount_home=Decimal('4.70'))

    def expense(who):
        with zipfile.ZipFile(build_export(world[who])[0]) as archive:
            return json.loads(archive.read('reisen.json'))['ausgaben'][0]

    foreign = expense('max')
    assert foreign['title'] == 'Essen' and foreign['amount'] == '5.00'
    assert (foreign['home_currency'], foreign['amount_home'], foreign['rate_to_home'], foreign['rate_date'], foreign['booking_id']) == ('', None, None, None, None)
    assert expense('sophie')['booking_id'] == private.pk
